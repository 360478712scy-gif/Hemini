// 仅处理明确属于酒馆历史区的旧助手消息。既不遍历 chat 原文做替换，也不更改插件提供的对象。
const HeminiHistory = (() => {
  const originals = /* @history-rules */{};
  const codes = { think: '001', thinking: '001', options: '002', mind: '012', mind_veil: '012', mind_log: '012' };
  const clocks = /<clock>\s*[^|｜<>\r\n]+(?:[|｜][^|｜<>\r\n]+){3}\s*<\/clock>/i;
  const textParts = msg => Array.isArray(msg.content) ? msg.content.filter(p => p?.type === 'text').map(p => p.text) : [msg.content];

  // 只读出完整网页面板的可见内容，不创建 DOM、不运行卡片代码。普通代码示例保持原样。
  const webPart = /<(style|script|template|svg)\b[^<>]*>[\s\S]*?<\/\1\s*>|<!--[\s\S]*?-->/gi;
  const layout = /<\/?(?:html|head|body|title|meta|link|base|div|span|main|nav|section|article|footer|header|aside|details|summary|b|i|strong|em|small|label|a|button|ol|ul|li|dl|dt|dd|p|br|hr|time|h[1-6]|table|thead|tbody|tr|th|td|figure|figcaption|form|input|textarea|select|option|output|progress|canvas)(?=[\s/>])(?:[^<>"']|"[^"]*"|'[^']*')*>/gi;
  // 有些 GAL 卡只有空对白框和按钮，台词在 JSON 数据块或内联脚本里。
  // 仅收集对白字段、台词数组、直接写入画面的字符串。不求值，也不把事件处理和资源地址带回历史。
  const storyKey = /^(?:(?:current|scene|story|dialogue|dialog|line|game)[_-]?)?(?:lines?|texts?|dialogues?|dialogs?|narration|narrative|story|speaker|say|content|message|innerText|textContent|innerHTML|对白|台词|旁白|剧情|说话人|文本)$/i;
  const sceneKey = /^(?:current|scene|currentScene|currentLine|dialogue|dialog|story|selected|chosen|当前|当前场景|已选)$/i;
  const lineList = /^(?:(?:current|scene|story|game)[_-]?)?(?:lines?|dialogues?|dialogs?|narration|对白|台词|旁白)$/i;
  function panelLines(source, out) {
    const tokens = /\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\x60(?:\\[\s\S]|[^\x60\\])*\x60|[\w$\u4e00-\u9fff]+|[^\s]/g;
    // 记录数据来源。只读当前场景、明确的台词列表和直接写入画面的文本。
    // 未选路线等普通对象数组里的 text、say 和 speaker 不代表本轮已经演出。
    const stack = [], lines = [], displayed = new Set();
    let prev='', key='';
    for (const [token] of source.matchAll(tokens)) {
      if (token.startsWith('//') || token.startsWith('/*')) continue;
      const parent=stack.at(-1);
      const assigned=prev===':' || prev==='=';
      const active=!parent || parent.active;
      // 对象名由卡片作者决定。若明确写入屏幕（如 stage.textContent=beat.say），也收录该对象。
      if (active && prev==='=' && /^(?:textContent|innerText|innerHTML)$/i.test(key)) displayed.add(token);
      const field=assigned && (active || parent?.owner) && storyKey.test(key);
      if (token==='[' || token==='{') {
        const list=token==='[' && assigned && lineList.test(key);
        const object=token==='{' && (!prev || parent?.list || assigned && sceneKey.test(key));
        const owner=active && token==='{' && prev==='=' && !object ? key : null;
        stack.push({list,owner,active:active && (list || object)});
      } else if (token===']' || token==='}') stack.pop();
      let value=token;
      if (/^["'\x60]/.test(token)) {
        value=token.slice(1,-1);
        if (field || (active && parent?.list && (prev==='[' || prev===','))) {
          if (token[0]==='"') {
            try { value=JSON.parse(token); } catch { /* JS 允许单独的转义字符 */ }
          } else value=value.replace(/\\(['"\\\x60])/g,'$1').replace(/\\n/g,'\n');
          const line=value.replace(webPart,' ').replace(/<[^<>\n]+>/g,' ').trim();
          if (line && !/^(?:data:|https?:\/\/)|\$\{|<\/?(?:script|style)\b/i.test(line)) lines.push({line,owner:parent?.owner});
        }
      }
      key=prev;
      prev=value;
    }
    for (const {line,owner} of lines) if (!owner || displayed.has(owner)) out.push(line);
  }
  function visiblePage(page, fallback) {
    if (!/<(?:style|script|html|body)\b/i.test(page) || /<%|<pre\b|<code\b/i.test(page)) return fallback;
    const lines=[];
    const body = page.replace(webPart, (block,tag) => {
      if (tag?.toLowerCase()==='script') panelLines(block.slice(block.indexOf('>')+1,block.lastIndexOf('<')),lines);
      return '\n';
    });
    if (/<\/?(?:style|script|template|svg)\b/i.test(body) || !/<(?:html|body|div|section|details|article|table|p|main|span|button|figure|canvas)\b/i.test(body)) return fallback;
    const text = body.replace(/<!doctype\s+html\s*>|<head\b[^<>]*>[\s\S]*?<\/head\s*>/gi, '\n')
      .replace(layout, tag => /^<\/?(?:span|b|i|strong|em|small|a)\b/i.test(tag) ? '' : '\n')
      .replace(/\r?\n(?:[ \t]*\r?\n)*[ \t]*/g, '\n').trim();
    if (!lines.length) return '\n' + text + '\n';
    const shown=new Set(text.split('\n').map(s=>s.trim()));
    const story=[text,...lines.filter(line => !shown.has(line))].filter(Boolean).join('\n');
    return '\n' + story + '\n';
  }
  function panels(text) {
    if (typeof text !== 'string' || !/<(?:script|style|html|body)\b/i.test(text) || /<%/.test(text)) return text;
    // 按行配对围栏，不能跨过其他语言的代码块。也接受没有围栏的独立网页。
    const fence = /^[ \t]{0,3}(\x60{3,}|~{3,})([^\r\n]*)/gm;
    let open, last=0, result='';
    for (const m of text.matchAll(fence)) {
      if (!open) { open=m; continue; }
      if (m[1][0]!==open[1][0] || m[1].length<open[1].length || m[2].trim()) continue;
      if (/^(?:html5?)?$/i.test(open[2].trim())) {
        const end=m.index+m[0].length;
        result+=text.slice(last,open.index)+visiblePage(text.slice(open.index+open[0].length,m.index),text.slice(open.index,end));
        last=end;
      }
      open=null;
    }
    if (!last && !open && !/\x60{3}|~~~|<(?:pre|code)\b/i.test(text)) {
      result=text.replace(/(?:<!doctype\s+html\s*>\s*)?<html\b[^<>]*>[\s\S]*?<\/html\s*>/gi, page=>visiblePage(page,page));
      if (result===text && /<\/(?:game|story_body)>/i.test(text)) {
        // 部分状态栏直接附在正文之后，没有 html 外壳。
        const end=/<\/(?:game|story_body)>/i.exec(text);
        const at=end.index+end[0].length, tail=text.slice(at);
        if (/^\s*<(?:style|div|section|details|article|body)\b/i.test(tail) && /<(?:script|style)\b/i.test(tail))
          result=text.slice(0,at)+visiblePage(tail,tail);
      }
      last=text.length;
    }
    result+=text.slice(last);
    return result.trim() && result.length<text.length ? result : text;
  }
  function snapshots(rows, ctx) {
    const states = [];
    const complete = /^\s*<status_current_variables>\s*(\{[\s\S]*\})\s*<\/status_current_variables>\s*$/;
    function collect(match) {
      if (!match) return;
      try {
        const value = JSON.parse(match[1]);
        if (Object.keys(value).length) states.push(value);
      } catch { /* 非 JSON 说明或模板不充当当前变量 */ }
    }
    for (const {msg:m} of rows) {
      if (m?.role!=='system' || typeof m.content!=='string' || !m.content.includes('<status_current_variables>')) continue;
      const block=complete.exec(m.content);
      if (block) { collect(block); continue; }
      // 合并消息仅使用本次请求里原样出现的插件快照。
      for (const p of Object.values(ctx?.extensionPrompts || {})) {
        if (+p?.role===0 && typeof p.value==='string' && p.value.trim() && m.content.includes(p.value.trim()))
          collect(complete.exec(p.value));
      }
    }
    return states;
  }
  // 按 JSON Pointer 查本次请求里的实际字段，不跨快照拼凑。旧值可以已经发生变化。
  function covers(state, op) {
    if ((op.op!=='add' && op.op!=='replace') || !Object.hasOwn(op,'value') ||
        !op.path.startsWith('/') || /~(?![01])/.test(op.path)) return false;
    for (const segment of op.path.slice(1).split('/')) {
      const key=segment.replace(/~1/g,'/').replace(/~0/g,'~');
      if (!state || typeof state!=='object' || !Object.hasOwn(state,key) ||
          (Array.isArray(state) && !/^(?:0|[1-9]\d*)$/.test(key))) return false;
      state=state[key];
    }
    // 写入整组对象时，只有父级同名不足以证明里面各项均已覆盖。
    const pending=[[op.value,state]];
    while (pending.length) {
      const [prior,now]=pending.pop();
      if (!prior || typeof prior!=='object') continue;
      if (!now || typeof now!=='object' || Array.isArray(prior)!==Array.isArray(now)) return false;
      for (const key of Object.keys(prior)) {
        if (!Object.hasOwn(now,key)) return false;
        pending.push([prior[key],now[key]]);
      }
    }
    return true;
  }
  // 没有当前快照时仍保留变量补丁本身，只去掉已完成结算的推演。
  function pastState(block, states) {
    const parts=/^<UpdateVariable>\s*(?:<Analysis>[\s\S]*?<\/Analysis>\s*)?(<JSONPatch>\s*(\[[\s\S]*\])\s*<\/JSONPatch>)\s*<\/UpdateVariable>$/i.exec(block);
    if (!parts) return block;
    try {
      const ops=JSON.parse(parts[2]);
      if (!ops.every(op=>typeof op?.op==='string' && typeof op.path==='string')) return block;
      // 有一项未覆盖就保留整组原始操作，避免改变顺序、数字精度和数组下标。
      if (states?.some(state=>ops.every(op=>covers(state,op)))) return '';
    } catch { return block; }
    return '<UpdateVariable>'+parts[1]+'</UpdateVariable>';
  }

  function cleanText(original, removeClock, enabled, deep, safeState, standard=false, states=null) {
    if (typeof original !== 'string' || original.length > 96000 || !original.includes('<') ||
        /<%|\x60\x60\x60|<script\b|<pre\b|<code\b/i.test(original)) return original;
    // 同名嵌套、跨段、缺尾、标签互相交错都放过。一次扫描，以免残缺标签造成大量回溯。
    // 单词边界也会命中 options-menu、mind地图 等卡片自定义名称。只认完整的标签名。
    const re = /<(\/?)(think(?:ing)?|options|mind(?:_veil|_log)?|clock|UpdateVariable|summary|comment|events|game|story_body|tool_call|tool_result|StatusPlaceHolderImpl)(?=[\s>]|\/\s*>)[^<>]*>/gi;
    const stack = [], remove = [];
    let structured=false;
    for (const match of original.matchAll(re)) {
      const name = match[2].toLowerCase();
      const outer = stack.at(-1)?.name;
      if ((outer === 'think' || outer === 'thinking') && name !== outer) continue;
      if (/\/\s*>$/.test(match[0])) {
        if (!stack.length && (safeState || structured) && name === 'statusplaceholderimpl') remove.push([match.index, match.index + match[0].length]);
        continue;
      }
      if (!match[1]) {
        if (stack.length > 32) return original;
        stack.push({ name, start: match.index, nested: stack.length > 0 });
        if (stack.length > 1) stack[0].nested = true;
        continue;
      }
      const open = stack.pop();
      if (!open || open.name !== name) return original;
      if (open.nested) continue;
      const right = match.index + match[0].length;
      const eligible = (codes[name] && enabled.has(codes[name])) ||
        (name === 'clock' && removeClock && clocks.test(original.slice(open.start, right))) ||
        (name === 'updatevariable' && safeState) || (deep && (name === 'summary' || name === 'comment'));
      if (eligible) remove.push([open.start, right]);
      else if (standard && name==='updatevariable') {
        const raw=original.slice(open.start,right), compact=pastState(raw,states);
        if (compact.length<raw.length) { structured=true; remove.push([open.start,right,compact]); }
      }
    }
    if (stack.length) return original;
    let start = 0, value = '';
    for (const [l, r, replacement=''] of remove) { value += original.slice(start, l)+replacement; start = r; }
    value += original.slice(start);
    if (deep) value = value.replace(/<!--\s*-->/g, '').replace(/\n{4,}/g, '\n\n');
    // 不能清空消息，也不在历史中补写占位台词。
    return value.trim() && value.length < original.length ? value : original;
  }

  // 插件、深度助手注入或系统合并会丢失来源标记。只认得与本聊天旧回复逐字对上的内容。
  // 对比时允许酒馆先去掉开头的思考和单独的选项，实际修改仍作用于最终请求副本。
  function verifiedHistory(rows,ctx,draft,settings,checklist) {
    const candidate=checklist || (s=>typeof s==='string' && /<(?:html|style|script|UpdateVariable|mind(?:_veil|_log)?)\b/i.test(s));
    const key=s=>s.replace(HeminiDisplay.planPattern,'')
      .replace(/^\s*<think(?:ing)?>[\s\S]*?<\/think(?:ing)?\s*>/i,'')
      .replace(/<options>[\s\S]*?<\/options\s*>/gi,'').replace(/\r?\n(?:[ \t]*\r?\n)+/g,'\n').trim();
    const pool=new Map(), protectedText=new Set();
    const protect=s=>{ if (candidate(s)) protectedText.add(key(s)); };
    for (const p of settings.prompts || []) if (p?.role==='assistant') protect(p.content);
    for (const p of Object.values(ctx.extensionPrompts || {})) if (+p?.role===2) protect(p.value);
    for (const p of draft?.worlds || []) if (+p?.role===2) protect(p.content);
    for (const r of rows) {
      const m=r.msg;
      if (m.role!=='assistant' || r.owner || r.world || r.tail || !candidate(m.content)) continue;
      const k=key(m.content);
      if (!k || protectedText.has(k)) continue;
      if (!pool.has(k)) pool.set(k,[]);
      pool.get(k).push(r);
    }
    if (!pool.size) return [];
    const verified=new Set(), chat=ctx.chat || [];
    for (let i=chat.length-1;i>=(checklist ? 1 : 0) && pool.size;i--) {
      const m=chat[i];
      if (!m || m.is_user || m.is_system || !m.mes || m.mes==='...') continue;
      if (checklist && (m.extra?.display_text || m.extra?.type==='narrator')) continue;
      if (candidate(m.mes)) {
        const k=key(m.mes), matches=pool.get(k);
        if (matches?.length) {
          const r=matches.pop();
          verified.add(r);
          if (!matches.length) pool.delete(k);
        }
      }
    }
    return rows.filter(r=>verified.has(r));
  }

  function clean(rows, cfg, settings, report, stateReady, extensions, draft, verify) {
    if (cfg.clean === 'off') return;
    const allowed = extensions?.preset_allowed_regex, name = settings.preset_settings_openai;
    if (extensions?.disabledExtensions?.includes('regex') ||
        (name && extensions && !allowed?.openai?.includes(name))) {
      report.notes.push('酒馆未启用本预设正则，保留旧楼原文。');
      return;
    }
    const list = settings.extensions?.regex_scripts;
    const enabled = new Set();
    if (Array.isArray(list)) for (const rx of list) {
      if (!rx || !Object.hasOwn(originals, rx.id) || !rx.promptOnly || rx.disabled || rx.enabled === false) continue;
      const stamp = heminiStamp(JSON.stringify([rx.findRegex, rx.replaceString, rx.placement, rx.minDepth, rx.maxDepth, rx.trimStrings]));
      if (stamp === originals[rx.id]) enabled.add(rx.id.slice(-3));
    }
    const standard = cfg.clean === 'standard' || cfg.clean === 'deep';
    const deep = cfg.mode === 'full' && cfg.clean === 'deep';
    if (!standard) enabled.delete('012');
    if (verify && !standard) return;
    const history = verify ? verifiedHistory(rows,verify,draft,settings) :
      rows.filter(r => HeminiDiagnostics.isHistory(r) && r.msg.role === 'assistant');
    // 仅核对实际聊过的助手消息。不要因检测到清单就允许旧网页精简触及另一条注入。
    const check = s => typeof s==='string' && (s.includes('弱副词拐杖') && s.includes('高频生理零件') ||
      enabled.has('001') && !!HeminiDisplay.slateBlock(s));
    const protectedMessage = m => m.tool_calls || m.tool_call_id || m.signature || m.thoughtSignature ||
      m.thought_signature || m.reasoning || m.extra || m.function_call;
    const copies = new Map();
    if (cfg.formatRepair && rows.some(r => r.msg.role==='assistant' && check(r.msg.content))) {
      const ctx = verify || adapter.getST();
      if (ctx?.chat) for (const r of verifiedHistory(rows,ctx,draft,settings,check)) {
        const m = r.msg;
        if (protectedMessage(m) || !HeminiDiagnostics.isHistory(r)) continue;
        const checked = heminiChecklistCopy(m.content,settings);
        const copy = enabled.has('001') ? HeminiDisplay.slateBlock(checked)?.rest ?? checked : checked;
        if (copy !== m.content) copies.set(r,copy);
      }
    }
    const states=standard ? snapshots(rows,verify) : null;
    let hasClock = false;
    for (let i = history.length - 1; i >= 0; --i) {
      const r = history[i], m = r.msg;
      if (protectedMessage(m)) continue;
      const hasCurrent = textParts(m).some(s => typeof s === 'string' && clocks.test(s));
      const oldClock = hasClock;
      if (hasCurrent) hasClock = true;
      const latest = i === history.length - 1;
      let repaired=false;
      const clean = s => {
        const fixed=cfg.formatRepair && !Array.isArray(m.content) ? HeminiDisplay.boundaries(s) : s;
        repaired ||= fixed!==s;
        const stripLatestMind = cfg.mindShield !== false && enabled.has('012') && /<mind(?:_veil|_log)?\b/i.test(fixed);
        if (latest && (verify || !repaired) && !stripLatestMind) return s;
        // 最新楼仅清理补全后的思考/选项，或在开启心声物理隔离时剥离上楼心声（012）。状态、时间和其他结构不动。
        const latestCodes = new Set([...enabled].filter(k => (repaired && !verify && (k === '001' || k === '002')) || (stripLatestMind && k === '012')));
        return latest ? cleanText(verify ? s : fixed,false,latestCodes,false,false)
          : cleanText(standard ? panels(fixed) : fixed,standard && oldClock,enabled,deep,standard && stateReady,standard,states);
      };
      const parts = Array.isArray(m.content);
      let saved = 0;
      const content = parts ? m.content.map(p => {
        if (p?.type !== 'text' || typeof p.text !== 'string') return p;
        const text = clean(p.text);
        saved += p.text.length - text.length;
        return text === p.text ? p : { ...p, text };
      }) : clean(copies.get(r) ?? m.content);
      if (!parts && typeof content === 'string') saved = m.content.length - content.length;
      if (saved > 0 || repaired) record(r,content,saved);
      copies.delete(r);
    }
    for (const [r,content] of copies) record(r,content,r.msg.content.length-content.length);
    function record(r,content,saved) {
      const m=r.msg;
      r.msg = { ...m, content };
      // 给本次清理产生的历史副本单独留来源。插件之后再改过的副本不能沿用。
      const pin = draft?.pins?.get(m);
      if (!Array.isArray(content) && pin && pin.id === r.id && pin.role === m.role && pin.text === m.content) {
        (draft.cleaned ??= new WeakMap()).set(r.msg, { id:r.id, role:m.role, text:content });
      }
      report.saved += Math.max(0,saved); report.cleaned++;
    }
    return !verify;
  }
  // 仅精简展开后的当前变量快照。JSON.parse 只验证，不能重新序列化：
  // 大整数、重复键、数字写法、字符串转义和空格都要保留原样。
  function compactState(rows, report) {
    const open = '<status_current_variables>', close = '</status_current_variables>';
    let saved = 0;
    for (const row of rows) {
      const m = row.msg, text = m.content;
      if (row.owner || row.tail || !HeminiAdvanced.plain(m) || text.length > 256000) continue;
      const at = text.indexOf(open);
      if (at < 0 || text.indexOf(open, at + 1) >= 0 || /<%|%>|\x60\x60\x60|~~~|<\s*(?:pre|code|script|template)\b/i.test(text)) continue;
      const end = text.indexOf(close);
      if (end < at || text.indexOf(close, end + 1) >= 0 ||
          text.lastIndexOf('<!--', at) > text.lastIndexOf('-->', at)) continue;
      const body = text.slice(at + open.length, end);
      const raw = body.trim();
      if (!raw.startsWith('{') || !raw.endsWith('}') || !raw.includes('\n')) continue;
      try { JSON.parse(raw); } catch { continue; }
      const compact = raw.replace(/"(?:[^"\\]|\\.)*"|[ \t\r\n]+/g, s => s[0] === '"' ? s : '');
      if (compact.length >= raw.length) continue;
      const start = at + open.length + body.indexOf(raw);
      row.msg = { ...m, content: text.slice(0, start) + compact + text.slice(start + raw.length) };
      delete row.estimate;
      saved += raw.length - compact.length;
    }
    if (saved) {
      report.saved += saved;
      report.stateCompact = saved;
      report.notes.push('本轮变量快照省去 ' + saved + ' 个排版空白，保留字段和值。');
    }
  }
  // 旧版有些回复只留在未注册工具的参数里。只读完整的可见正文，不修补残缺的 JSON。
  function oldReply(raw) {
    let value;
    try { value = (typeof raw === 'string' ? JSON.parse(raw) : raw)?.reply_text; }
    catch { return ''; }
    if (Array.isArray(value) && value.every(p => (p?.type === 'text' || p?.type === 'output_text') &&
        !p.thought && typeof p.text === 'string')) value = value.map(p => p.text).join('');
    return typeof value === 'string' && value.trim() ? value : '';
  }
  function restoreHistory(messages, chat, pluginActive = false) {
    const name = 'hemini_reply', failure = 'Error: No tool with the name "' + name + '" has been registered.';
    if (!Array.isArray(chat) || !Array.isArray(messages) ||
        !messages.some(m => m?.role === 'tool' && m.content === failure)) return messages;
    const ids = new Set();
    function collect(list) {
      if (!Array.isArray(list)) return;
      for (const t of list) if (t?.id && t.name === name && t.error === true && t.result === failure) ids.add(t.id);
    }
    for (const m of chat) {
      if (m?.is_system) collect(m.extra?.tool_invocations);
      if (Array.isArray(m?.extra?.swipe_tool_calls))
        for (const swipe of m.extra.swipe_tool_calls) collect(swipe?.tool_invocations);
    }
    if (!ids.size) return messages;

    // 同一轮只取最后一份完整候选，后面已有正常回复时优先保留正常回复。
    const out = [];
    let saved, changed = false;
    function flush() {
      if (saved) out.splice(saved.at, saved.replace, saved.message);
      saved = null;
    }
    for (let i = 0; i < messages.length; i++) {
      const m = messages[i], calls = m?.tool_calls;
      if (m?.role === 'user') flush();
      if (m?.role !== 'assistant') { out.push(m); continue; }
      const content = typeof m.content === 'string' ? m.content.trim() : m.content;
      if (content) saved = null;
      if (!Array.isArray(calls) || !calls.some(c => ids.has(c?.id) && c.function?.name === name)) {
        out.push(m); continue;
      }
      let end = i + 1;
      while (messages[end]?.role === 'tool') end++;
      const replies = messages.slice(i + 1, end);
      const failed = calls.filter(c => ids.has(c?.id) && c.function?.name === name);
      // 调用、回执和存档编号必须一一对应。混有插件调用时，保留插件原有的调用和回执顺序。
      if (!failed.every(c => {
        const matches = replies.filter(r => r.tool_call_id === c.id), r = matches[0];
        return calls.filter(t => t?.id === c.id).length === 1 && matches.length === 1 &&
          (!r.name || r.name === name) && r.content === failure;
      })) { out.push(m); continue; }
      const parts = failed.map(c => oldReply(c.function.arguments));
      // 分段插件会把残缺的旧调用报错转成玩家发言。只在上面的调用、回执和
      // 存档已一一对上时，略去无法读取的失败记录。原始楼层保持不变。
      if (!pluginActive && parts.some(p => !p)) { out.push(m); continue; }
      let body = '', last = '';
      for (const part of parts) {
        if (part === last || body.startsWith(part)) continue;
        body = part.startsWith(body) ? part : body + part;
        last = part;
      }
      const removed = new Set(failed.map(c => c.id));
      const keep = calls.filter(c => !removed.has(c?.id));
      const copy = { ...m };
      if (keep.length) copy.tool_calls = keep;
      else delete copy.tool_calls;
      const at = out.length;
      if (keep.length || content) out.push(copy);
      out.push(...replies.filter(r => !removed.has(r.tool_call_id)));
      const clock = typeof content === 'string' && /^<clock>[^<>]*<\/clock>$/i.test(content);
      if (body && (!content || clock)) {
        if (keep.length) saved = { at:out.length, replace:0, message:{ role:'assistant', content:body } };
        else {
          if (clock && !body.startsWith(content)) body = content + '\n' + body;
          saved = { at, replace:clock ? 1 : 0, message:{ ...copy, content:body } };
        }
      }
      changed = true;
      i = end - 1;
    }
    flush();
    return changed ? out : messages;
  }
  return { clean, compactState, panels, restoreHistory };
})();
