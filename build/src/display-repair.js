// 显示使用完整修复，其他模块只复用确定的缺尾边界。没有写入、生成或网络接口，原消息和候选均不动。
const HeminiDisplay = (() => {
  const owned = new WeakSet();
  const clock = /^<clock>[ \t]*[^|｜<>\n]{1,128}(?:[|｜][^|｜<>\n]{1,128}){3}[ \t]*$/i;
  const head = /^(\s*(?:【reply】\s*)?)<(think|thinking)>/i;
  const marker = /<\/?(?:now_plot|story_body|game|clock|scene_time|options|mind_log|action|think|thinking)>|<\/?lang_draft\b/i;
  const unsafe = /<%|%>|{{|<\s*(?:!doctype|html|script|iframe|svg|style|pre|code|object|embed|textarea|details)\b|<!--|\x60{3}|~{3}/i;

  // 双语写作：外文底稿忘了收尾，后面整段中文会跟着一起被收起来。找到第一段中文正文，在它前面补上。
  // 一段中文都没有的，把开头的标签去掉，让人看得到写了什么
  function closeDraft(text) {
    const open = /<lang_draft(?:\s[^<>]*)?>/i.exec(text);
    if (!open || /<\/lang_draft\s*>/i.test(text)) return text;
    const from = open.index + open[0].length, rest = text.slice(from);
    let at = -1, pos = 0;
    for (const line of rest.split('\n')) {
      const s = line.trim(), han = (s.match(/[\u4e00-\u9fff]/g) || []).length, other = (s.match(/[\u3040-\u30ff\uac00-\ud7afA-Za-z\u00c0-\u017f]/g) || []).length;
      if (s && (/^<(?:clock|options|mind_log|mind|mind_veil|UpdateVariable|StatusPlaceHolderImpl|now_plot|story_body|game)\b/i.test(s) || han >= 6 && other < han * .12)) { at = pos; break; }
      pos += line.length + 1;
    }
    if (at < 0) return text.slice(0, open.index) + rest.trimStart();
    return rest.slice(0, at).trim() ? text.slice(0, from + at) + '</lang_draft>\n' + text.slice(from + at) : text.slice(0, open.index) + rest.slice(at);
  }

  // 只解开整个结构块外的一对纯文本围栏。真实代码、示例和卡片自己的 HTML 不动。
  function unwrap(s) {
    const match = /^\s*\x60{3}(?:txt|text|plain(?:text)?|md|markdown)?[ \t]*\r?\n([\s\S]+)\r?\n\x60{3}\s*$/i.exec(s);
    if (!match) return s;
    const inner = match[1].trim(), tag = /^<(now_plot|story_body|game|clock|options|action)>/i.exec(inner)?.[1];
    if (!tag || !inner.toLowerCase().endsWith('</'+tag.toLowerCase()+'>') ||
        unsafe.test(inner) || /<(?!\/?(?:now_plot|story_body|game|clock|options|option|action)>)/i.test(inner)) return s;
    return inner;
  }

  // 流结束后才处理没有收尾的选项/独白。只解开独立成段的普通文字，
  // 不把半截选项做成可发送的操作。其他块、代码和思考内容不参与推断。
  function tailProse(story) {
    const tags = [...story.matchAll(/<(\/?)(options|mind_log)>/gi)];
    const open = tags.at(-1);
    if (!open || open[1]) return story;
    const pos = open.index + open[0].length;
    const text = story.slice(pos);
    if (!text.includes('\n')) return story;
    const options = open[2].toLowerCase() === 'options';
    let previous = '', gap = false;
    for (const match of text.matchAll(/[^\n]*\n|[^\n]+$/g)) {
      const line = match[0].trim();
      if (!line) { if (previous) gap = true; continue; }
      if (previous && !/[<>{}]/.test(line) && !/^(?:[-*•·]|[\dA-F一二三四五六七八九十]+[.、)）:：]|[^\n:：]{1,16}[：:])/.test(line) &&
          (/[。！？!?…][」』”’"]?$/.test(line) || gap && line.length >= 16)) {
        const block = text.slice(0,match.index).trimEnd();
        const rest = text.slice(match.index);
        if (/[<>]/.test(rest)) return story;
        if (options && /^(?:\s*<option>[^<>]{1,1024}<\/option>){1,12}$/i.test(block))
          return story.slice(0,pos) + block + '</options>\n' + rest;
        if (/[<>]/.test(block)) return story;
        // 整段已看起来像一组选项或独白时，保留在原文查看入口。
        if (!gap && options && /^(?:[-*•·]|[\dA-F一二三四五六七八九十]+[.、)）:：])/.test(previous)) return story;
        return story.slice(0,open.index) + '\n' + rest;
      }
      if (/<(?!\/?option>)/i.test(line)) return story;
      previous = line;
      gap = false;
    }
    return story;
  }

  function repair(raw, wrap = false) {
    if (typeof raw !== 'string' || !raw || raw.length > 96000 || !marker.test(raw)) return raw;
    let text = closeDraft(unwrap(raw));
    if (unsafe.test(text)) return raw;
    let prefix = '';
    const start = head.exec(text);
    if (start) {
      const rest = text.slice(start[0].length);
      const close = /<\/(?:think|thinking)>/i.exec(rest);
      if (close) {
        if (close[0].toLowerCase() !== '</'+start[2].toLowerCase()+'>') return raw;
        const end = start[0].length + close.index + close[0].length;
        prefix = text.slice(0,end); text = text.slice(end);
      } else {
        // 仅以独立行、成对的正文标记或四字段时间为界。无可靠锚点时留给原文查看。
        const m = /^[ \t]*(?:<(now_plot|story_body|game)>|<(clock|scene_time)>[^<>\r\n|｜]+(?:[|｜][^<>\r\n|｜]+){3}<\/\2>|<lang_draft(?:\s[^<>]*)?>)/im.exec(rest);
        if (!m?.index || m.index>24000 || /<\/?(?:think|thinking|clock|scene_time|now_plot|story_body|game)>/i.test(rest.slice(0,m.index))) return raw;
        const boundary = m.index, after = rest.slice(boundary+m[0].length);
        if (!after.trim() || !/lang_draft/i.test(m[0]) && /<(?:clock|scene_time)>/i.test(after)) return raw;
        if (m[1]) {
          const end = /<\/(now_plot|story_body|game)>/i.exec(after);
          if (!end || end[1].toLowerCase()!==m[1].toLowerCase() || !after.slice(0,end.index).trim() ||
              /<(now_plot|story_body|game)>/i.test(after) ||
              !/^\s*(?:$|<(?:action|options|mind(?:_veil|_log)?|UpdateVariable|StatusPlaceHolderImpl|events|update|summary|status)(?=[\s/>]))/i.test(after.slice(end.index+end[0].length))) return raw;
        }
        prefix = start[0]+rest.slice(0,boundary)+'</'+start[2]+'>\n';
        text = rest.slice(boundary);
      }
    }
    if (/<\/?think(?:ing)?>/i.test(text)) return raw;
    const draft = /^\s*<lang_draft(?:\s[^<>]*)?>[\s\S]*?<\/lang_draft\s*>\s*/i.exec(text);
    if (draft) { prefix += draft[0]; text = text.slice(draft[0].length); }
    // 尾部资料整段原样保留，不进入变量、状态栏和摘要内部做替换。
    const at = text.search(/<(?:UpdateVariable|StatusPlaceHolderImpl|events|update|summary|status)(?=[\s/>])/i);
    const tail = at < 0 ? '' : text.slice(at);
    if (/<\/(?:options|action|now_plot|story_body|game)>/i.test(tail)) return raw;
    let story = tailProse(at < 0 ? text : text.slice(0,at));
    const first = /^(\s*)(<clock>[^\r\n<]{1,520})(?=\r?\n)/i.exec(story);
    if (first && clock.test(first[2]) && !/<\/clock>/i.test(story) && story.slice(first[0].length).trim())
      story = first[0]+'</clock>'+story.slice(first[0].length);

    const frames = [...story.matchAll(/<(\/?)(now_plot|game|story_body)>/gi)];
    const actions = [...story.matchAll(/<(\/?)(options|action)>/gi)];
    const lead = /^(\s*(?:<(clock|scene_time)>[^<>\r\n]{1,520}<\/\2>\s*)?)/i.exec(story)[0];
    const opt = actions[0];
    if (opt && !opt[1] && opt.index > 0 && actions.length === 1 && opt[2].toLowerCase()==='options') {
      const rest = story.slice(opt.index+opt[0].length);
      if (/^(?:\s*<option>[^<>]{1,1024}<\/option>){1,12}\s*$/i.test(rest))
        story = story.trimEnd()+'\n</options>'+story.slice(story.trimEnd().length);
    }
    // 如果卡片声明了 now_plot，时间栏和行动块同时给出边界时也能恢复整对缺失的外框。
    if (!frames.length && wrap && /<scene_time>/i.test(lead) && actions.length===2 &&
        !opt[1] && actions[1][1] && opt[2].toLowerCase()==='action' && actions[1][2].toLowerCase()==='action' &&
        !story.slice(actions[1].index+actions[1][0].length).trim()) {
      const body = story.slice(lead.length,opt.index);
      if (body.trim() && !/[<>]/.test(body))
        story = lead+'<now_plot>\n'+body.trim()+'\n</now_plot>\n'+story.slice(opt.index);
    } else if (frames.length && frames.length<=2) {
      const [open,close] = frames;
      const tag = open[2];
      const end = opt && !opt[1] ? opt.index : story.length;
      if (!open[1] && open.index===lead.length && open.index+open[0].length < end &&
          (!close || (close[1] && close[2].toLowerCase()===tag.toLowerCase() &&
            (opt?.[2].toLowerCase()==='options' || (wrap && tag.toLowerCase()==='now_plot')) &&
            close.index > end && !story.slice(close.index+close[0].length).trim() &&
            actions.length===2 && actions[1][1] && actions[1][2].toLowerCase()===opt[2].toLowerCase() &&
            !story.slice(actions[1].index+actions[1][0].length,close.index).trim()))) {
        const suffix = close ? story.slice(end,close.index)+story.slice(close.index+close[0].length) : story.slice(end);
        if (story.slice(open.index+open[0].length,end).trim())
          story = story.slice(0,end)+'</'+tag+'>'+(suffix || tail ? '\n':'')+suffix;
      } else if (frames.length===1 && open[1] && open.index>lead.length &&
          (wrap && tag.toLowerCase()==='now_plot' || lead.trim()) && !/[<>]/.test(story.slice(lead.length,open.index)))
        story = lead+'<'+tag+'>\n'+story.slice(lead.length);
    }
    return prefix+story+tail;
  }

  // 没有明确分隔时不推测哪一段是正文。只有原本整段被折叠时才给出手动查看入口。
  function offerOriginal(id, msg, text, enabled, tail) {
    queueMicrotask(()=>{
      const same = () => !runtimeDisposed && enabled() && adapter.getST()?.chat?.[id]===msg && msg.mes===text;
      if (!same()) return;
      const root = D.querySelector('#chat .mes[mesid="'+id+'"] .mes_text');
      const box = tail ? root : root?.querySelector('.custom-hm-slate-live');
      if (!box || root.querySelector('[data-hm-original]') || root.querySelector('.edit_textarea')) return;
      const fold = D.createElement('details'), label = D.createElement('summary'), body = D.createElement('div');
      owned.add(fold);
      fold.dataset.hmOriginal='1';
      label.textContent=tail ? '末尾标签未闭合 · 查看原文' : '正文边界不明 · 展开核对原文';
      body.style.whiteSpace='pre-wrap';
      fold.append(label,body);
      fold.addEventListener('toggle',()=>{ body.textContent=fold.open && same() ? tail || text : ''; });
      if (tail) root.appendChild(fold);
      else box.after(fold);
    });
  }

  function install(ctx, enabled) {
    const fmt = ctx?.messageFormatter, stage = fmt?.stage?.BEFORE_REGEX;
    if (!stage || typeof fmt.addHook !== 'function') return false;
    // ST 1.19 只提供 addHook。父页面仅登记一次，卸载时释放当前实例的处理函数。
    const key = Symbol.for('hemini.display.beforeRegex.v1');
    let slot = W[key];
    if (slot?.formatter !== fmt) {
      const bridge = { formatter:fmt, current:null };
      fmt.addHook((text, meta) => bridge.current?.(text,meta) ?? text, {stage});
      W[key] = slot = bridge;
    }
    function display(text, meta = {}) {
      if (!enabled() || runtimeDisposed || meta.isReasoning || meta.isSystem || meta.isUser ||
          typeof text !== 'string' || text.length>96000 || !marker.test(text)) return text;
      const live = adapter.getST(), id = Number(meta.messageId), msg = live?.chat?.[id], sp = live?.streamingProcessor;
      if (!Number.isInteger(id) || id<1 || !msg || msg.is_user || msg.is_system || msg.mes !== text ||
          msg.extra?.display_text || msg.extra?.tool_invocations || msg.extra?.media?.length ||
          (sp && (sp.messageId===id || sp.messageId===-1) && !sp.isFinished) || live?.mainApi!=='openai') return text;
      const prompts = live.chatCompletionSettings?.prompts;
      if (!Array.isArray(prompts) || !CORE_SIGNATURE_IDS.every(k=>prompts.some(p=>p?.identifier===k))) return text;
      const card = live.characters?.[live.characterId], ext = live.extensionSettings;
      if (ext?.disabledExtensions?.includes('regex') ||
          !ext?.preset_allowed_regex?.openai?.includes(live.chatCompletionSettings.preset_settings_openai)) return text;
      const scripts = ext.character_allowed_regex?.includes(card?.avatar) && card?.data?.extensions?.regex_scripts;
      const wrap = Array.isArray(scripts) && scripts.some(r=>r?.markdownOnly && !r.disabled && r.enabled!==false &&
        Array.isArray(r.placement) && r.placement.includes(2) && typeof r.findRegex==='string' && r.findRegex.includes('<now_plot>'));
      const result = repair(text, wrap);
      if (!unsafe.test(text)) {
        const last = [...text.matchAll(/<(\/?)(options|mind_log|think|thinking)>/gi)].at(-1);
        if (last && !last[1] && /^(options|mind_log)$/i.test(last[2]) &&
            !/<\/(?:options|mind_log)>/i.test(result.slice(last.index))) {
          const suffix = text.slice(last.index + last[0].length).trim();
          if (suffix && !/<(?!\/?option>)/i.test(suffix)) offerOriginal(id,msg,text,enabled,suffix);
        }
      }
      if (result===text && head.test(text) && !/<\/think(?:ing)?>/i.test(text) && !unsafe.test(text)) {
        // 把首个换行只找一次，避免连续空行时反复扫描剩余全文。
        const line = text.indexOf('\n');
        if (line>=0 && /\S/.test(text.slice(line+1))) offerOriginal(id,msg,text,enabled);
      }
      return result;
    }
    slot.current = display;
    cleanupFns.push(()=>{
      if (slot.current===display) slot.current=null;
      D.querySelectorAll('#chat [data-hm-original]').forEach(el=>{ if (owned.has(el)) el.remove(); });
    });
    return true;
  }
  // 发包副本仅接受已有边界的缺尾，不解开代码围栏、不调整排版、不凭空补出正文。
  function boundaries(raw) {
    if (typeof raw!=='string' || raw.length>96000) return raw;
    const thought=head.test(raw) && !/<\/think(?:ing)?>/i.test(raw);
    const options=/<\/option>\s*$/i.test(raw) && /<options>/i.test(raw);
    if ((!thought && !options) || unsafe.test(raw)) return raw;
    const fixed=repair(raw);
    if (fixed===raw) return raw;
    let before=fixed;
    if (thought) before=before.replace(/<\/think(?:ing)?>\n/i,'');
    if (options) before=before.replace(/<\/options>(?=\s*$)/i,'').trimEnd();
    return before===raw.trimEnd() || before===raw ? fixed : raw;
  }
  return { repair, boundaries, install };
})();
