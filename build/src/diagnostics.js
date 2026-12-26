// 只比较酒馆 SETTINGS_READY 时刻的消息。后续插件和服务端转换仍可能改变实际入模内容。
const HeminiDiagnostics = (() => {
  const native = new Set(['main', 'personaDescription', 'worldInfoBefore', 'charDescription', 'charPersonality',
    'scenario', 'worldInfoAfter', 'dialogueExamples', 'chatHistory', 'newMainChat', 'newChat', SUMMARY_EXT_KEY]);
  const roleOf = m => ['user', 'system', 'assistant', 'tool'].includes(m.role) ? m.role : 'other';
  const isHistory = r => /^chatHistory(?:-\d+)?$/.test(r.id);
  const source = r => r.owner || r.layer || (isHistory(r) ? '历史对话' : native.has(r.id) ? r.id :
    /^worldInfo(Before|After)\/active$/.test(r.id) ? '触发世界书' : r.id === '@card' ? '分级资料' : r.id === '@astra_wb' ? '世界书补漏召回' :
      r.id === '@echo_radar' ? '跨轮词频雷达' : r.id === '@recall' ? '旧卷召回' : '其他来源');
  const tagOf = r => AstraContext.sourceTag(r.id, r.msg.content);
  const encoder = typeof TextEncoder === 'undefined' ? null : new TextEncoder();
  const simpleKeys = new Set(['role', 'content', 'name']);
  // 只接受本轮转交的原始计数字段。不补零，不从字节相似度或显示长度推算实际缓存。
  function usage(value) {
    if (!value || typeof value !== 'object') return null;
    const v = value.usage ?? value.usageMetadata ?? value;
    const count = n => Number.isSafeInteger(n) && n >= 0 ? n : undefined;
    const input = count(v.prompt_tokens ?? v.promptTokenCount ?? v.input_tokens);
    const output = count(v.completion_tokens ?? v.candidatesTokenCount ?? v.output_tokens);
    const cached = count(v.prompt_tokens_details?.cached_tokens ?? v.cachedContentTokenCount ?? v.input_tokens_details?.cached_tokens);
    if (input == null && output == null) return null;
    const result = {};
    if (input != null) result.input = input;
    if (output != null) result.output = output;
    if (cached != null && input != null && cached <= input) result.cached = cached;
    return result;
  }
  const category = (r, lastInput) => r.owner ? 'preset' : r.category ? r.category :
    r.world ? 'lore' :
    r.id === '@recall' || r.id === SUMMARY_EXT_KEY ? 'memory' :
    r.id === '@card' || r.id === '@astra_wb' || /^worldInfo/.test(r.id) ? 'lore' :
    isHistory(r) ? r === lastInput ? 'turn' : 'history' :
    native.has(r.id) ? 'card' : 'other';
  const safeText = s => s
    .replace(/(?:https?:\/\/|data:|blob:)[^\s"'<>]*/gi, '〔链接已省略〕')
    .replace(/(?:bearer\s+|sk-|AIza)[\w./+=-]{6,}/gi, '〔已遮蔽〕')
    .replace(/(?:api[_-]?key|authorization|token|password|cookie|secret|密码|密钥)["'\s]*[:=：][^\r\n]*/gi, '〔已遮蔽〕')
    .replace(/<(?:think(?:ing)?|reasoning)\b[^>]*>[\s\S]*?(?:<\/(?:think(?:ing)?|reasoning)\s*>|$)/gi, '〔思考已省略〕');
  function preview(msg, remaining) {
    const role = roleOf(msg);
    if (role === 'tool' || msg.tool_calls) return { role, content: '〔工具内容已省略〕' };
    const take = s => {
      if (remaining.n <= 0 || typeof s !== 'string') return '〔省略〕';
      const t = s.slice(0, Math.min(8192, remaining.n)); remaining.n -= t.length;
      return safeText(t) + (t.length < s.length ? '〔截短〕' : '');
    };
    const content = Array.isArray(msg.content) ? msg.content.slice(0, 32).map(p =>
      p?.type === 'text' ? { type: 'text', text: take(p.text) } : { type: 'media', omitted: true }) : take(msg.content);
    return { role, content };
  }
  function describe(rows, data, report, capture, capacity) {
    const layout = [], view = [], markers = new Set(), parts = [], used = { n: 64000 };
    let zone = 1, total = 2, prefixCount = 0, exact = report.mode === 'full', chars = 0, media = 0, estimate = 0;
    let tools = 0, latestUser = null, lastHistory = rows.findLastIndex(isHistory);
    const dynamic = new Map(), seen = new Set();
    const lastInput = rows.findLast(r => isHistory(r) && !r.world && r.msg.role === 'user');
    const breakdown = {};
    for (let i = 0; i < rows.length; ++i) {
      const r = rows[i], m = r.msg, role = roleOf(m), id = source(r);
      const t = typeof m.content === 'string' ? m.content : '';
      if (isHistory(r)) zone = 2;
      if (r.tail || (lastHistory >= 0 && i > lastHistory)) zone = 3;
      if (zone === 1) prefixCount++;
      let n = t.length, tokens = r.estimate ?? AstraContext.cost(t);
      if (Array.isArray(m.content)) {
        for (const part of m.content) {
          if (part?.type === 'text' && typeof part.text === 'string') { n += part.text.length; tokens += AstraContext.cost(part.text); }
          else media++;
        }
      }
      if (m.tool_calls || role === 'tool') tools++;
      if (role === 'user') latestUser = n || (Array.isArray(m.content) && m.content.length);
      chars += n;
      estimate += tokens;
      const key = category(r, lastInput);
      if (tokens) breakdown[key] = (breakdown[key] || 0) + tokens;
      const marker = r.owner || role === 'user' ? '' : tagOf(r);
      if (marker) markers.add(marker);
      if (r.owner && seen.has(r.owner)) markers.add('重复规则');
      if (r.owner) seen.add(r.owner);
      if (r.owner || r.tail || r.id === SUMMARY_EXT_KEY || /^worldInfo/.test(r.id)) {
        // 宏替换或卡片补充后必须按最终文字重新计算。同名来源可能有多条，按发送顺序合并。
        const stamp = r.factory?.text === t ? r.factory.stamp : heminiStamp(t);
        dynamic.set(id, dynamic.has(id) ? dynamic.get(id) + '|' + stamp : stamp);
      }
      layout.push({ zone, role, source: id, chars: n, category: key, tokens });
      if (capture) {
        if (i === report.mergedForm) view.push({ role, content:'〔表单内容已省略〕' });
        else if (report.floor === 1 && report.mergedForm === i - 1) view.push({ role, content:'〔玩家提交已省略〕' });
        else view.push(preview(m, used));
      }
      // 含媒体、签名、工具参数、未知对象时只统计形状。不缓存原对象或媒体的任何片段。
      if (!exact || typeof m.content !== 'string' || chars > 256000 || Object.keys(m).some(k => !simpleKeys.has(k))
        || (m.name != null && typeof m.name !== 'string') || /data:[^\s,]{1,128};base64,/i.test(t)) {
        exact = false; continue;
      }
      const item = JSON.stringify(m);
      parts.push(item);
      total += item.length + (i ? 1 : 0);
    }
    if (latestUser === 0) report.notes.push('最近一条用户消息为空。');
    const limit = AstraContext.outputLimit(data);
    if (limit > 0 && limit < 512) report.notes.push('输出上限较低，本轮可能写不完。');
    else if (limit >= 512 && limit <= 4096 && rows.some(r => r.owner === 'hemini_word_count_2000'))
      report.notes.push(report.words ?
        '本轮正文目标为 ' + report.words.min + '～' + report.words.max + ' 字。如经常截断，请在「模型」中提高「最大输出长度」。' :
        '当前输出上限可能容不下约 2000 字正文和附加内容。若经常截断，可在酒馆把回复上限调到 8192 或更高。');
    if (data.stop?.length) report.notes.push('当前渠道设置了停止词。');
    if (markers.has('重复规则')) report.notes.push('检查到重复的 Hemini 条目，建议核对预设。');
    if (data.tools || tools || media) report.notes.push('估算仅含可见文本，未计媒体、工具定义和非文本开销。');
    report.layout = layout;
    report.metrics = { chars, estimate, media, tools, prefixCount, markers: [...markers], breakdown,
      capacity: Number.isSafeInteger(capacity) && capacity > 0 ? capacity : null,
      outputLimit: Number.isSafeInteger(limit) && limit > 0 ? limit : null };
    if (capture) report.preview = { type: report.type, stream: !!data.stream, messages: view };
    if (report.mode !== 'full') return { dynamic, wire: null };
    if (!exact || total > 320000 || !encoder) {
      report.notes.push('本轮有非纯文本、超大内容或编码能力不足，跳过字节比较。');
      return { dynamic, wire: null };
    }
    const wire = encoder.encode('[' + parts.join(',') + ']');
    const provider = heminiStamp([data.chat_completion_source, data.model, data.use_sysprompt,
      data.custom_prompt_post_processing, data.reasoning_effort, !!data.tools, !!data.json_schema].join('\n'));
    return { dynamic, wire, prefixCount, provider, layout };
  }

  function compare(prev, curr, report) {
    if (!curr.wire) return;
    report.bytes = curr.wire.length;
    if (!prev?.wire) return;
    const a = prev.wire, b = curr.wire;
    // 编码结果按四字节比较，遇到不同再回到字节定位。视图与原数组共用内存。
    const length = Math.min(a.length, b.length), blocks = Math.floor(length / 4);
    const left = new Uint32Array(a.buffer, a.byteOffset, blocks), right = new Uint32Array(b.buffer, b.byteOffset, blocks);
    let i = 0, index = 0;
    while (i < blocks && left[i] === right[i]) i++;
    let offset = i * 4;
    while (offset < length && a[offset] === b[offset]) offset++;
    const same = a.length === b.length && offset === b.length;
    if (!same) {
      let quoted = false, escaped = false, depth = 0;
      for (let i = 0; i < offset; i++) {
        const c = a[i];
        if (quoted) { if (escaped) escaped = false; else if (c === 92) escaped = true; else if (c === 34) quoted = false; }
        else if (c === 34) quoted = true;
        else if (c === 123 || c === 91) depth++;
        else if (c === 125 || c === 93) depth--;
        else if (c === 44 && depth === 1) index++;
      }
      if (!quoted && depth === 1 && (a[offset] === 93 || b[offset] === 93)) index++;
    }
    // 历史起点相同且差异落在历史区或之后，前部即稳定。不再把整个设定区编码第二遍。
    const stable = !!prev.prefixCount && prev.prefixCount === curr.prefixCount && (same || index >= prev.prefixCount);
    const entry = curr.layout[index] || prev.layout[index];
    report.lcp = { bytes: offset, previous: a.length, percent: Math.floor(1000 * offset / a.length) / 10,
      stable, first: same ? null : { index: index + 1, source: entry?.source || '消息数量', role: entry?.role || '' },
      providerChanged: prev.provider !== curr.provider };
    if (report.lcp.providerChanged) report.notes.push('渠道、模型或转换配置已变，不能据此前缀推算缓存。');
  }

  function delta(prev, current) {
    const added = [], changed = [], removed = [];
    for (const [k, v] of current) {
      if (!prev?.has(k)) added.push(k);
      else if (prev.get(k) !== v) changed.push(k);
    }
    if (prev) for (const k of prev.keys()) if (!current.has(k)) removed.push(k);
    return { added, changed, removed };
  }
  return { describe, compare, delta, isHistory, safeText, usage };
})();
