// 仅处理明确属于酒馆历史区的旧助手消息。既不遍历 chat 原文做替换，也不更改插件提供的对象。
const HeminiHistory = (() => {
  const originals = /* @history-rules */{};
  const codes = { think: '001', thinking: '001', options: '002', mind: '012', mind_veil: '012', mind_log: '012' };
  const clocks = /<clock>\s*[^|｜<>\r\n]+(?:[|｜][^|｜<>\r\n]+){3}\s*<\/clock>/i;
  const textParts = msg => Array.isArray(msg.content) ? msg.content.filter(p => p?.type === 'text').map(p => p.text) : [msg.content];

  function cleanText(original, removeClock, enabled, deep, safeState) {
    if (typeof original !== 'string' || original.length > 96000 || !original.includes('<') ||
        /<%|\x60\x60\x60|<script\b|<pre\b|<code\b/i.test(original)) return original;
    // 同名嵌套、跨段、缺尾、标签互相交错都放过。一次扫描，以免残缺标签造成大量回溯。
    // 单词边界也会命中 options-menu、mind地图 等卡片自定义名称。只认完整的标签名。
    const re = /<(\/?)(think(?:ing)?|options|mind(?:_veil|_log)?|clock|UpdateVariable|summary|comment|events|game|story_body|tool_call|tool_result|StatusPlaceHolderImpl)(?=[\s>]|\/\s*>)[^<>]*>/gi;
    const stack = [], remove = [];
    for (const match of original.matchAll(re)) {
      const name = match[2].toLowerCase();
      const outer = stack.at(-1)?.name;
      if ((outer === 'think' || outer === 'thinking') && name !== outer) continue;
      if (/\/\s*>$/.test(match[0])) {
        if (!stack.length && safeState && name === 'statusplaceholderimpl') remove.push([match.index, match.index + match[0].length]);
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
    }
    if (stack.length) return original;
    let start = 0, value = '';
    for (const [l, r] of remove) { value += original.slice(start, l); start = r; }
    value += original.slice(start);
    if (deep) value = value.replace(/<!--\s*-->/g, '').replace(/\n{4,}/g, '\n\n');
    // 不能清空消息，也不在历史中补写占位台词。
    return value.trim() && value.length < original.length ? value : original;
  }

  function clean(rows, cfg, settings, report, stateReady, extensions, draft) {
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
    const history = rows.filter(r => HeminiDiagnostics.isHistory(r) && r.msg.role === 'assistant');
    let hasClock = false;
    for (let i = history.length - 1; i >= 0; --i) {
      const r = history[i], m = r.msg;
      if (m.tool_calls || m.tool_call_id || m.signature || m.reasoning || m.extra || m.function_call) continue;
      const hasCurrent = textParts(m).some(s => typeof s === 'string' && clocks.test(s));
      const oldClock = hasClock;
      if (hasCurrent) hasClock = true;
      const latest = i === history.length - 1;
      let repaired=false;
      const clean = s => {
        const fixed=cfg.formatRepair && !Array.isArray(m.content) ? HeminiDisplay.boundaries(s) : s;
        repaired ||= fixed!==s;
        if (latest && !repaired) return s;
        // 最新楼仅在补全后处理原本授权清理的思考和选项。状态、时间和其他结构不动。
        return latest ? cleanText(fixed,false,new Set([...enabled].filter(k=>k==='001'||k==='002')),false,false)
          : cleanText(fixed,standard && oldClock,enabled,deep,standard && stateReady);
      };
      const parts = Array.isArray(m.content);
      let saved = 0;
      const content = parts ? m.content.map(p => {
        if (p?.type !== 'text' || typeof p.text !== 'string') return p;
        const text = clean(p.text);
        saved += p.text.length - text.length;
        return text === p.text ? p : { ...p, text };
      }) : clean(m.content);
      if (!parts && typeof content === 'string') saved = m.content.length - content.length;
      if (saved > 0 || repaired) {
        r.msg = { ...m, content };
        // 给本次清理产生的历史副本单独留来源。插件之后再改过的副本不能沿用。
        const pin = draft?.pins?.get(m);
        if (!parts && pin && pin.id === r.id && pin.role === m.role && pin.text === m.content) {
          (draft.cleaned ??= new WeakMap()).set(r.msg, { id:r.id, role:m.role, text:content });
        }
        report.saved += Math.max(0,saved); report.cleaned++;
      }
    }
    return true;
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
  return { clean, compactState };
})();
