// 报错日志。只旁听酒馆发往聊天接口的请求，出问题时把输入、原始返回和判断依据写成一份能直接看懂的文本。
// 不改请求，不改返回，不上传。只存在本机，留最近 10 份，密钥在保存前去掉。
const heminiErrorLog = (() => {
  const KEEP = 10, LIGHT = 4, RAW_KEEP = 500000, RAW_MAX = 4000000, TEXT_KEEP = 200000;
  const GONE = '[已去掉]';
  const mains = { normal:'普通发言', swipe:'重抽', regenerate:'重新生成', continue:'继续', impersonate:'代写玩家' };
  const titles = {
    http:'接口报错', network:'没有连上接口', service:'服务返回错误', blocked:'内容被服务商拦截', length:'回复被截断，达到输出上限',
    cut:'回复没收完就断了', empty:'没有返回正文', refusal:'模型道歉或拒答', lost:'正文收到了，但没有显示出来',
    malformed:'回复格式不完整', format:'回复少了原有的格式', timeout:'等待太久，已自动取消', slow:'一直没有出字，玩家点了停止', unsent:'请求没有发出去就失败了',
  };
  const hints = {
    network:'酒馆后端没有响应，或请求途中网络断开。先看酒馆的命令行窗口是否还在运行。',
    service:'服务商返回了错误说明，见下方「服务说明」和原始返回。',
    blocked:'服务商的安全过滤拦下了输入或输出。看结束标记和原始返回里的拦截类别。',
    length:'模型写到了输出上限。对照输出上限、输出 Token 和思考用量，思考可能占掉了额度。',
    cut:'没有收到结束标记，连接就结束了。常见于反代超时、网络切换、手机切到后台。',
    empty:'请求成功，但里面没有正文。看结束标记、思考内容和原始返回。',
    refusal:'模型只给了道歉或拒答说明。看输入末尾几条和拒答原文。',
    lost:'正文已经写进聊天，页面上却是空的。多半是某条正则或其他扩展把它藏掉了，看正则和扩展列表。',
    malformed:'思考块或界面标签没有正常闭合，正文可能显示不全。看写进聊天的内容。',
    format:'前几条回复一直带着的格式，这一条没有写。对照下面「缺少的格式」、发送的内容和模型输出，看是没发给模型，还是模型没写。',
    timeout:'在限定时间内没有等到可用的内容。看首字时间和最长停顿。',
    slow:'请求发出后长时间没有内容。多半是渠道排队或模型思考太久。',
    unsent:'酒馆在组装请求时就出错了，看弹窗记录和脚本错误。常见于上下文超限、扩展报错。',
  };
  const status = {
    400:'请求参数不被接受，可能是内容过长或模型不支持某个参数。', 401:'密钥无效或没有填写。', 403:'没有权限，或账号被限制。',
    404:'接口地址或模型名不对。', 408:'接口等待超时。', 413:'请求内容过大。', 422:'请求参数不被接受。', 429:'请求太频繁，或额度已用完。',
    500:'服务商或反代内部出错。', 502:'反代没有连上上游。', 503:'服务商暂时不可用或过载。', 504:'上游响应超时。', 524:'上游响应超时。',
  };
  const pageEvents = [], notices = [], faults = [], saved = new Map();
  let main = null, index = [], db = null, chain = Promise.resolve(), serial = 0, tell = null;

  const push = (list, item, max) => { list.push({ at: Date.now(), ...item }); if (list.length > max) list.shift(); };
  const two = n => String(n).padStart(2, '0');
  const clock = t => { const d = new Date(t); return two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds()); };
  const day = t => { const d = new Date(t); return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' + clock(t); };
  const secs = ms => ms == null ? '无' : (ms / 1000).toFixed(1) + ' 秒';
  const count = s => s.length.toLocaleString('en-US') + ' 字符';
  const clip = (s, max) => s.length <= max ? s :
    s.slice(0, Math.floor(max / 2)) + '\n…… 中间省略 ' + (s.length - max).toLocaleString('en-US') + ' 字符 ……\n' + s.slice(-Math.ceil(max / 2));

  // 去掉密钥、口令和图片原始数据。先按字段名处理，再对整份文本按常见密钥形状兜底。
  const secretKey = /passw|secret|api_?key|authorization|cookie|credential|access_?token|csrf|service_?account/i;
  function strip(value, secrets) {
    return JSON.parse(JSON.stringify(value, (key, v) => {
      if (key === 'custom_include_headers' && typeof v === 'string')
        return v.replace(/^(\s*["']?[\w-]+["']?\s*:\s*)(.+)$/gm, (_, name, rest) => { secrets.add(rest.trim().replace(/^["']|["'],?$/g, '')); return name + GONE; });
      if (key && secretKey.test(key) && v) { if (typeof v === 'string') secrets.add(v); return GONE; }
      return v;
    }));
  }
  function clean(text, secrets) {
    let s = text;
    for (const v of secrets) {
      if (v.length < 6) continue;
      s = s.split(v).join(GONE);
      const bare = v.replace(/^(?:Bearer|Basic)\s+/i, '');
      if (bare !== v && bare.length >= 6) s = s.split(bare).join(GONE);
    }
    return s.replace(/data:([\w/+.-]+);base64,[A-Za-z0-9+/=\\]{64,}/g, (m, type) => '[' + type + ' 数据，' + Math.round(m.length * .75 / 1024) + ' KB]')
      .replace(/\b(Bearer|Basic)\s+[\w.~+/=-]{8,}/gi, '$1 ' + GONE)
      .replace(/\b(?:sk|pk|rk|gsk|xai|sess)-[\w-]{12,}/g, GONE).replace(/\bAIza[\w-]{20,}/g, GONE)
      .replace(/\beyJ[\w-]{10,}\.[\w-]{10,}(?:\.[\w-]+)?/g, GONE)
      .replace(/(https?:\/\/)[^\s/@"'<>]+:[^\s/@"'<>]+@/gi, '$1' + GONE + '@')
      .replace(/([?&](?:key|token|api_?key|access_?token|password|sig|signature)=)[^&\s"'<>\\]+/gi, '$1' + GONE);
  }

  // 从已复制的回包中读取日志和结束标记，不修改返回给酒馆的内容。
  function readRaw(raw) {
    const o = { text:'', thought:'', tool:'', finish:'', native:'', usage:null, model:'', error:'', block:'', frames:0, broken:0, done:false, sse:false };
    const tools = new Map();
    const note = e => { if (e && !o.error) o.error = typeof e === 'string' ? e : [e.code ?? e.status, e.type, e.message || (e.message == null ? JSON.stringify(e) : '')].filter(Boolean).join(' · '); };
    const words = v => typeof v === 'string' ? v : Array.isArray(v) ? v.map(x => x?.type === 'thinking' ? '' : x?.text || '').join('') : '';
    function take(j) {
      if (!j || typeof j !== 'object') return;
      o.frames++;
      note(j.error); note(j.detail?.error);
      if (j.quota_error) note('额度不足（quota_error）');
      if (j.type === 'error' && !j.error) note(j.message);
      if (typeof j.model === 'string' && j.model) o.model = j.model;
      if (typeof j.modelVersion === 'string' && j.modelVersion) o.version = j.modelVersion;
      const provider = j.provider_name || j.provider;
      if (typeof provider === 'string' && provider) o.provider = provider;
      const use = j.usage || j.usageMetadata || j.message?.usage;
      if (use) o.usage = { ...o.usage, ...use };
      const c = Array.isArray(j.choices) ? j.choices[0] : null;
      if (j.choices?.length > 1 || c?.index > 0 || j.candidates?.length > 1 || j.candidates?.[0]?.index > 0) o.multiple = true;
      if (c && !(c.index>0)) {
        const part = c.delta || c.message || {};
        if (part.images?.length || part.audio || part.function_call || part.refusal ||
            (Array.isArray(part.content) && part.content.some(x=>x?.type!=='text'))) o.nonText=true;
        o.text += words(part.content) || (typeof c.text === 'string' ? c.text : '');
        o.thought += words(part.reasoning_content ?? part.reasoning);
        const calls = Array.isArray(part.tool_calls) ? part.tool_calls :
          part.tool_calls?.function ? [part.tool_calls] : part.function_call ? [{function:part.function_call}] : [];
        for (const [index,call] of calls.entries()) {
          if (!call) continue;
          const n = call.index ?? index, old = tools.get(n) || { name:'', args:'' };
          old.name ||= call.function?.name || '';
          old.args += typeof call.function?.arguments === 'string' ? call.function.arguments : call.function?.arguments ? JSON.stringify(call.function.arguments) : '';
          tools.set(n, old);
        }
        if (part.refusal) { o.text += part.refusal; if (typeof part.refusal === 'string' && part.refusal.trim()) o.refused = true; }
        if (c.finish_reason) o.finish = String(c.finish_reason);
        if (c.native_finish_reason) o.native = String(c.native_finish_reason);
        note(c.error);
      }
      const g = Array.isArray(j.candidates) ? j.candidates[0] : null;
      if (g) {
        for (const p of g.content?.parts || []) if (typeof p?.text === 'string') o[p.thought ? 'thought' : 'text'] += p.text;
        if (g.finishReason) o.native = String(g.finishReason);
      }
      // 插件工具只记为中间步骤，不把它的参数算作正文。
      if (!c?.message?.tool_calls?.length && !c?.delta?.tool_calls?.length) {
        const blocks = j.responseContent?.parts ?? g?.content?.parts ?? j.content ?? j.output ??
          (j.content_block ? [j.content_block] : []);
        if (Array.isArray(blocks)) for (const block of blocks) {
          const call = block?.functionCall || block?.function_call ||
            (block?.type === 'tool_use' || block?.type === 'function_call' ? block : null);
          if (!call) continue;
          const args = call.args ?? call.input ?? call.arguments;
          tools.set(tools.size, { name:call.name || '', args:typeof args === 'string' ? args : JSON.stringify(args ?? {}) });
        }
      }
      if (j.message?.function_call || j.message?.tool_calls?.length || j.message?.tool_calls?.function ||
          j.function_call || j.tool_calls?.length || j.tool_calls?.function || j.delta?.partial_json != null) o.hasTool = true;
      if (j.promptFeedback?.blockReason) o.block = [j.promptFeedback.blockReason, j.promptFeedback.blockReasonMessage].filter(Boolean).join(' · ');
      if (j.delta) { o.text += typeof j.delta.text === 'string' ? j.delta.text : ''; o.thought += typeof j.delta.thinking === 'string' ? j.delta.thinking : ''; }
      const stop = j.delta?.stop_reason || j.stop_reason;
      if (stop) o.finish = String(stop);
      if (Array.isArray(j.content)) { o.text += words(j.content); o.thought += j.content.map(x => x?.thinking || '').join(''); }
      if (j.type === 'message_stop') o.done = true;
      if (!c && !g && typeof j.message === 'string') note(j.message);
    }
    const s = raw.trim();
    o.sse = /^(?:data|event|id|retry|:)/m.test(s) && !/^[[{]/.test(s);
    if (o.sse) {
      for (const block of raw.split(/\r?\n\r?\n/)) {
        const data = block.split(/\r?\n/).filter(x => x.startsWith('data:')).map(x => x.slice(5).trimStart()).join('\n').trim();
        if (!data) continue;
        if (data === '[DONE]') { o.done = true; continue; }
        try { take(JSON.parse(data)); } catch { o.broken++; }
      }
    } else if (s) {
      try { take(JSON.parse(s)); o.done = true; } catch { o.broken++; }
    }
    o.tool = [...tools.values()].map(t => (t.name ? '工具 ' + t.name + '\n' : '') + t.args).join('\n');
    o.hasTool ||= !!tools.size || /^(?:tool_calls|function_call|tool_use)$/i.test(o.finish || o.native);
    o.story = o.text;
    return o;
  }

  const blockedCode = /^(?:safety|refusal|content_filter|blocked|blocklist|recitation|prohibited_content|spii|image_safety)$/i;
  const lengthCode = /^(?:length|max_tokens|max_output_tokens|model_length|model_context_window_exceeded)$/i;
  function judge(q) {
    const o = q.out;
    // 宿主读完后也会取消信号，保留已收到的结束原因。手动停止仍由回合事件剔除。
    const closed = o.done || o.finish || o.native || o.block;
    if (/^TimeoutError/.test(q.failed || '')) return 'timeout';
    if (q.aborted && !closed) return q.mark?.why === 'timeout' || (q.label === 'summary' && q.end - q.at >= 170000) ? 'timeout' : 'stopped';
    if (q.failed && q.status == null) return 'network';
    if (q.status >= 400) return 'http';
    if (o.error) return 'service';
    if (o.block || [o.finish, o.native].some(x => blockedCode.test(x))) return 'blocked';
    if ([o.finish, o.native].some(x => lengthCode.test(x))) return 'length';
    if ((q.failed && !(q.aborted && closed)) || (o.sse && !closed)) return 'cut';
    if (o.hasTool) return '';
    if (!o.story.trim()) return 'empty';
    const r = HeminiResponse.inspect(o.story.slice(0, 5000), { pg: true });
    if (o.story.length < 5000) o.hasBody = r.bodyPresent;
    if (o.story.length < 5000 && (r.apologyOnly || r.explanationOnly || r.pgNotice || r.possibleRefusal)) return 'refusal';
    return '';
  }
  const turnKinds = { provider_blocked:'blocked', length_limit:'length', transport_error:'cut', possible_refusal:'refusal',
    render_loss:'lost', malformed_output:'malformed' };
  function judgeTurn(t) {
    const o = t?.result;
    if (!o || !o.ended || o.stopped) return '';
    return turnKinds[o.classification] || (o.received && !o.bodyPresent && !o.tool && o.classification !== 'tool' ? 'empty' : '');
  }

  // 正常回合也计入分母。只在当前聊天的内存里留 30 轮回执，不引用请求、响应或聊天对象。
  const deliveries = new Map();
  let epoch = 0, onDelivery;
  function resetDeliveries() { epoch++; deliveries.clear(); }
  function modelLabel(value) {
    if (typeof value !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N} ._:/@+-]{0,95}$/u.test(value) ||
        value.includes('://') || secretKey.test(value) || clean(value, []) !== value) return '';
    return value;
  }
  function resultOf(q) {
    if (q.out.refused && (!q.kind || q.kind === 'refusal')) return 'refusal';
    if (q.kind) return q.kind;
    const o = q.out;
    if (o.hasTool) return 'tool';
    if (!o.story.trim() || o.hasBody === false) return 'empty';
    if (o.broken || !/^(stop|end_turn|stop_sequence)$/i.test(o.finish || o.native)) return 'unknown';
    return 'ok';
  }
  function recordDelivery(c, stopped, final) {
    if (c.epoch !== epoch || c.reportId == null || !c.requests.length || c.type === 'impersonate') return;
    if (stopped || c.turn?.result?.stopped) { deliveries.delete(c.id); return; }
    const first = c.requests[0], last = c.requests.at(-1);
    const a = resultOf(first), b = resultOf(last);
    const detail = q => ({ requested: modelLabel(q.data?.model), model: modelLabel(q.out.model) || modelLabel(q.out.version), version: modelLabel(q.out.version), provider: modelLabel(q.out.provider) });
    // 原始请求的结束标记优先。界面层还能识别正文丢失和结构残缺。
    const outcome = final && ['ok','unknown','empty','tool'].includes(b) ? final : b;
    const emptyStop = last.kind==='empty' && last.status===200 && !last.failed && !last.out.broken && !last.out.nonText &&
      /^stop$/i.test(last.out.finish) && (!last.out.native || /^stop$/i.test(last.out.native));
    deliveries.set(c.id, { id:c.reportId, count:c.requests.length, first:a, last:emptyStop ? 'empty' : outcome, emptyStop,
      start:detail(first), end:detail(last) });
    if (deliveries.size > 30) deliveries.delete(deliveries.keys().next().value);
    onDelivery?.();
  }
  function stats(reportId) {
    const rows = [...deliveries.values()];
    const row = rows.find(x => x.id === reportId);
    const counts = { total:rows.length, requests:0, ok:0, blocked:0, refusal:0, errors:0, other:0, final:0 };
    for (const x of rows) {
      counts.requests += x.count;
      if (x.last === 'ok') counts.final++;
      if (['ok','blocked','refusal'].includes(x.first)) counts[x.first]++;
      else if (['http','service','network','timeout','cut','length'].includes(x.first)) counts.errors++;
      else counts.other++;
    }
    // 仅比较同一请求模型的两次首次回执。没有回传字段时不从输出速度、长度或别名推断节点。
    const changed = [];
    if (row?.start.requested) {
      const prev = rows.slice(0, rows.indexOf(row)).findLast(x => x.start.requested === row.start.requested);
      if (prev) for (const key of ['model', 'version', 'provider']) {
        const a = prev.start[key], b = row.start[key];
        if (a && b && a !== b && !(key === 'version' && a === prev.start.model && b === row.start.model)) changed.push({ key, a, b });
      }
    }
    return { row, counts, changed };
  }

  // ── 掉格式 ── 时间栏、选项开着却没写，或者前几条都有的标签（状态栏、变量更新……不管是哪张卡的）这条突然没了，留一份现场。
  // 只认“一直都有”的：前四条角色回复里至少三条带着。按楼层原文数，被总结收起的楼也算
  const HTML = new Set('a b i u s p q br hr em li ol ul td th tr h1 h2 h3 h4 h5 h6 div img pre sub sup big del ins font span code small strong center table tbody thead style script details summary button input label audio video svg path section article option options blockquote ruby rt rb say clock think thinking mind mind_veil mind_log lang_draft reasoning html head body meta link title'.split(' '));
  const NAMES = { clock:'时间栏', options:'行动选项' };
  function tagsOf(text) {
    const out = new Set(), body = String(text || '').slice(0, 200000).replace(/<(think(?:ing)?|reasoning|lang_draft)\b[^<>]*>[\s\S]*?<\/\1\s*>/gi, '');
    for (const m of body.matchAll(/<([\p{L}_][\p{L}\p{N}_:-]{0,40})(?=[\s>/])[^<>]{0,400}>/gu)) { const n = m[1].toLowerCase(); if (!HTML.has(n)) out.add(n); }
    return out;
  }
  function lostFormats(t) {
    const o = t?.result, reply = t?.reply, chat = adapter.getST?.()?.chat; if (!o?.bodyPresent || typeof reply?.mes !== 'string' || !Array.isArray(chat)) return [];
    const at = chat.indexOf(reply); if (at < 1) return []; const past = [];
    for (let i = at - 1; i > 0 && past.length < 4; i--) if (chat[i] && !chat[i].is_user && typeof chat[i].mes === 'string' && (!chat[i].is_system || chat[i].extra?.hemini_archive)) past.push(tagsOf(chat[i].mes));
    const now = tagsOf(reply.mes), count = new Map(); for (const set of past) for (const n of set) count.set(n, (count.get(n) || 0) + 1);
    return [...(o.missing || []).map(n => NAMES[n] || n), ...[...count].filter(([n, k]) => k >= 3 && !now.has(n)).map(([n]) => '<' + n + '>')];
  }

  // 副本只读到底，不把错误抛回去。原返回和原来的取消方式都不变。
  async function follow(q, promise) {
    try {
      const res = await promise;
      q.status = res.status; q.statusText = res.statusText; q.headMs = Date.now() - q.at;
      try { q.headers = [...res.headers].filter(([k]) => /^(?:content-type|x-request-id|request-id|cf-ray|retry-after|server|via)$|ratelimit/i.test(k)); } catch { }
      const reader = q.copy?.body?.getReader?.();
      if (!reader) q.raw = q.copy ? await q.copy.text() : '';
      else {
        const decoder = new TextDecoder();
        let last = Date.now();
        for (;;) {
          const { value, done } = await reader.read();
          const now = Date.now();
          q.gap = Math.max(q.gap, now - last); last = now;
          if (done) { q.raw += decoder.decode(); break; }
          q.firstMs ??= now - q.at; q.chunks++; q.bytes += value.byteLength;
          if (q.raw.length < RAW_MAX) q.raw += decoder.decode(value, { stream: true });
        }
      }
    } catch (error) {
      q.failed = [error?.name, error?.message].filter(Boolean).join(': ') || '未知错误';
    }
    q.copy = null; q.end = Date.now(); q.aborted = !!q.signal?.aborted || /^AbortError/.test(q.failed || '');
    try { settle(q); } catch { }
  }
  // 只认领本轮已登记的正文请求。
  // 身份仅由本次 fetch 的闭包传给日志，不写入请求。重发沿用身份，其他 fetch 无法复用。
  const receipts = new WeakMap();
  function claim(t, data, processor) {
    if (!main || main.closed || main.stopped || main.type !== t.type) return;
    main.reportId = t.report?.id;
    main.pending = { t, data, at: Date.now(), signal: data.stream ? processor?.abortController?.signal : null };
  }
  // 插件后启用时会在本层外面重新封装消息。本轮用量仍跟随原来的取消信号；
  // 普通非流式没有公开信号，另核对插件格式、连接和原始玩家发言。只用于统计。
  function pluginReceipt(pending, init) {
    if (!heminiWire.managedByPlugin(pending.t) || init.method !== 'POST') return false;
    const data = pending.data, sent = JSON.parse(init.body);
    if (['type','model','chat_completion_source','custom_url','reverse_proxy','stream'].some(k => sent[k] !== data[k])) return false;
    if (pending.signal) return true; // identify 已核对为同一条流
    if (data.stream || !Array.isArray(sent.messages) ||
        !/(?:xml_curtain_staging_contract|staged_json_segments_contract|json_stream_delivery_contract|\[TT-layout:)/.test(init.body)) return false;
    const text = pending.t.scope.chat[pending.t.floor]?.mes?.trim();
    return !!text && sent.messages.some(m => m.role === 'user' && typeof m.content === 'string' && m.content.includes(text));
  }
  function identify(input, init) {
    const pending = main?.pending;
    if (!pending || init.hemini?.label || typeof init.body !== 'string' ||
        !String(input?.url || input).includes(heminiWire.endpoint)) return;
    if (main.closed || main.stopped || pending.signal?.aborted || Date.now() - pending.at > 120000) {
      main.pending = null;
      return;
    }
    if (!pending.data.type) main.implicit = true;
    if (pending.signal && pending.signal !== init.signal) return;
    if (JSON.stringify(pending.data) !== init.body && !pluginReceipt(pending, init)) return;
    main.pending = null;
    return { owner:main, t:pending.t, data:pending.data };
  }
  function onFetch(input, init, promise, identified) {
    const url = typeof input === 'string' ? input : input?.url || String(input);
    if (!url.includes(heminiWire.endpoint) || typeof init?.body !== 'string') return;
    const q = { at: Date.now(), body: init.body, signal: init.signal, mark: init.hemini, label: init.hemini?.label || '', raw: '', bytes: 0, chunks: 0, gap: 0, owner: null };
    try { q.data = JSON.parse(q.body) || {}; } catch { q.data = {}; }
    const lead = q.data.messages?.[0]?.content;
    if (typeof lead === 'string' && lead.startsWith('你是严谨的小说剧情档案员')) q.label = 'summary';
    const owner = identified?.owner || (!main?.implicit && main);
    // 后台请求不计入正文在途数，避免一个慢总结拖住已经结束的主轮日志。
    if (owner && !owner.closed && q.at - owner.at < 1800000 &&
        (q.label === 'retry' || (!q.label && (identified || Object.hasOwn(mains, q.data.type))))) {
      q.owner = owner; owner.open++; q.order = ++serial;
      // 只有同一份请求及其内部重试能向本轮回填。按发送顺序覆盖，不能让慢到的早期回包盖过最终结果。
      if (identified) receipts.set(identified.t, { data:identified.data, q });
    }
    // 必须赶在酒馆读取之前复制，所以在交还返回值前就登记。
    promise.then(res => { try { q.copy = res.clone(); } catch { } }, () => { });
    void follow(q, promise);
  }
  // 主轮结束和只读副本结算可能先后到达。只转交服务端实际给出的结束标记和用量。
  function publishReceipt(c) {
    if (runtimeDisposed || c !== main || c.closed || c.stopped || c.epoch !== epoch || !c.turn?.result?.ended || c.turn.result.stopped) return;
    const receipt = receipts.get(c.turn), q = receipt?.q, o = q?.out;
    if (!o || q.owner !== c) return;
    receipts.delete(c.turn);
    if (q.status < 200 || q.status >= 300 || q.data.n > 1 || o.multiple || o.hasTool || o.error || o.broken ||
        ['stopped','cut','network','timeout'].includes(q.kind)) return;
    const reason = HeminiResponse.finishReason(o.finish, o.native);
    if (reason || o.usage) protocolEngine.reportTransport(receipt.data, { reason, usage:o.usage });
  }
  function settle(q) {
    const owner = q.owner;
    if (owner) owner.open--;
    q.out = readRaw(q.raw);
    q.kind = judge(q);
    if (q.status >= 200 && q.status < 300) try {
      q.mark?.settle?.({ kind:q.kind, finish:q.out.finish, usage:q.out.usage, native:q.out.native, done:q.out.done });
    } catch { }
    if (owner) {
      owner.requests.push(q); owner.requests.sort((a, b) => a.at - b.at || a.order - b.order);
      // 接口直接报错的，后面不会再有转机，先告诉玩家，不等日志写完
      if (['http', 'network'].includes(q.kind) && !q.label) setTimeout(() => { if (main === owner && !owner.open && owner.requests.at(-1) === q) speak(owner, q.kind, q); }, 350);
      schedule(owner);
      try { publishReceipt(owner); } catch { }
    } else if (q.kind && q.kind !== 'stopped') {
      void write({ id: newId(q.at), at: q.at, requests: [q], source: q.label === 'summary' ? '自动总结' : '后台请求（其他扩展或脚本）', light: q.label !== 'summary' });
    }
  }

  // 日志认出的原因交给输入框上面那条提示。弹窗里那句英文是服务商的原话，请求里没写清楚时拿它补上
  // 只说正在进行的这一次，同一个原因只说一遍；上一轮的记录晚些才写完，不能又冒出来
  function speak(c, kind, q) { if (c !== main || c.told === kind) return; c.told = kind; try { tell?.({ kind, type: c.type, status: q?.status, words: q?.out?.error || notices.findLast(n => n.level === 'error' && n.at >= c.at)?.text || (q?.status >= 400 ? q.raw?.slice(0, 600) : '') }); } catch { } }
  const newId = at => at + '-' + (++serial);
  function begin(type, args, dry) {
    if (dry) return;
    if (!Object.hasOwn(mains, type || 'normal')) return;
    if (main) { clearTimeout(main.timer); main.told = 'over'; }
    if (main && !main.closed && !main.open && main.requests.length) void finalize(main);
    main = { id: newId(Date.now()), at: Date.now(), epoch, type: type || 'normal', requests: [], open: 0, turn: null, timer: null };
  }
  function schedule(c, wait = 1500) {
    clearTimeout(c.timer);
    c.timer = setTimeout(() => { if (!runtimeDisposed) void finalize(c); }, wait);
  }
  // 自动重抽会另开一轮。同一次发言的几轮合成一份，方便对照每次收到了什么。
  function turn(t) {
    const c = main;
    // 结束半分钟后再有改楼、删楼之类的变动，不重写已经存好的日志。
    if (!c || c.closed || t.at < c.at - 5000 || !t.result?.ended || c.doneAt && Date.now() - c.doneAt > 30000) return;
    c.turn = t;
    c.reportId = t.report?.id;
    const source = t.retrySource;
    if (source) {
      const first = saved.get(source);
      if (first && first !== c && !c.joined) { c.id = first.id; c.at = first.at; c.type = first.type; c.requests.unshift(...first.requests); c.joined = true; first.closed = true; clearTimeout(first.timer); }
      saved.clear(); saved.set(source, c);
    }
    schedule(c);
    try { publishReceipt(c); } catch { }
  }
  async function finalize(c) {
    if (c.closed || c.open > 0) return;
    c.doneAt ||= Date.now();
    if (c.turn?.result && !c.stopped) try { c.lost = lostFormats(c.turn); } catch { c.lost = []; }
    const last = c.requests.at(-1), bad = c.requests.filter(q => q.kind && q.kind !== 'stopped'), final = judgeTurn(c.turn);
    const stopped = c.stopped || last?.kind === 'stopped';
    try { recordDelivery(c, stopped, final); } catch { }
    if (!c.requests.length) {
      if (!notices.some(n => n.level === 'error' && n.at >= c.at) && !faults.some(f => f.at >= c.at)) return;
      if (stopped || !(c.failedEarly || c.ended)) return;
      c.kind = 'unsent';
    } else if (stopped && !last?.out.story.trim() && last.end - last.at >= 45000 && last.kind === 'stopped') c.kind = 'slow';
    // 请求那一层看到的原因更具体，回合只知道断了或没有正文。
    else if (final) c.kind = ['cut', 'empty'].includes(final) && last?.kind && last.kind !== 'stopped' ? last.kind : final;
    else if (bad.length) { c.kind = bad.at(-1).kind; c.recovered = !stopped && !last.kind; }
    else if (c.lost?.length && c.turn.result.ended && !c.turn.result.stopped) c.kind = 'format';
    else return;
    c.source = '正文'; c.light = !!c.recovered || ['malformed', 'format'].includes(c.kind);
    if (!c.recovered && !['slow', 'malformed', 'format', 'stopped'].includes(c.kind)) speak(c, c.kind, c.requests.findLast(q => q.kind === c.kind) || last);
    await write(c);
  }

  function surroundings() {
    const lines = [], add = (k, v) => { if (v !== '' && v != null) lines.push(k + '：' + v); };
    const ctx = adapter.getST?.(), s = ctx?.chatCompletionSettings || {};
    const safe = fn => { try { return fn(); } catch { return ''; } };
    add('Hemini', PRESET_VER + '（面板 ' + PANEL_VER + '）');
    add('酒馆', safe(() => D.getElementById('version_display')?.textContent?.trim()));
    add('酒馆助手', safe(() => { const v = (W.TavernHelper || SCRIPT_W?.TavernHelper)?.getTavernHelperVersion?.(); return typeof v === 'string' ? v : ''; }));
    add('浏览器', safe(() => W.navigator.userAgent));
    add('窗口', safe(() => W.innerWidth + '×' + W.innerHeight + (W.navigator.maxTouchPoints ? '，触屏' : '') + '，' + W.navigator.language));
    add('当前预设', s.preset_settings_openai);
    add('角色与聊天', safe(() => [ctx.groupId ? '群聊' : ctx.characters?.[ctx.characterId]?.name, '共 ' + ctx.chat.length + ' 楼'].filter(Boolean).join('，')));
    add('上下文与输出上限', s.openai_max_context + ' / ' + s.openai_max_tokens);
    add('Hemini 开关', safe(() => Object.entries(protocolEngine.getConfig()).map(([k, v]) => k + '=' + v).join('  ')));
    add('自动总结', safe(() => Object.entries(summaryEngine.readCfg()).filter(([k]) => k !== 'profileId').map(([k, v]) => k + '=' + v).join('  ')));
    add('已开启的预设条目', safe(() => {
      const order = (s.prompt_order.find(x => String(x.character_id) === '100001') || s.prompt_order[0]).order;
      const names = new Map(s.prompts.map(p => [p.identifier, p.name]));
      return order.filter(x => x.enabled).map(x => names.get(x.identifier) || x.identifier).join('、');
    }));
    add('第三方扩展', safe(() => [...new Set([...D.querySelectorAll('script[src*="/third-party/"]')].map(x => decodeURIComponent(/third-party\/([^/]+)/.exec(x.src)?.[1] || '')))].filter(Boolean).join('、')));
    const names = list => (Array.isArray(list) ? list : []).filter(r => r && !r.disabled).map(r => r.scriptName || '未命名').slice(0, 60).join('、');
    add('全局正则', safe(() => names(ctx.extensionSettings.regex)));
    add('角色卡正则', safe(() => names(ctx.characters[ctx.characterId].data.extensions.regex_scripts)));
    return lines.join('\n');
  }
  function describe(q, n, total, prior, secrets) {
    const o = q.out, use = o.usage, lines = [];
    const code = [o.finish && 'finish_reason=' + o.finish, o.native && '原生=' + o.native, o.block && '输入拦截=' + o.block].filter(Boolean).join('，');
    lines.push('【第 ' + n + ' 次请求，共 ' + total + ' 次】' + (q.label === 'retry' ? '（Hemini 后台自动重试）' : ''),
      '判断：' + (q.kind === 'stopped' ? '被停止或取消' : q.kind ? titles[q.kind] : '正常'),
      '发出：' + clock(q.at) + '，共用 ' + secs(q.end - q.at) + '，首个数据 ' + secs(q.firstMs) + '，最长停顿 ' + secs(q.gap),
      'HTTP 状态：' + (q.status == null ? '没有收到返回' : q.status + ' ' + (q.statusText || '')),
      '结束标记：' + (code || '没有') + (o.sse ? '，' + (o.done ? '收到 [DONE]' : '没有收到 [DONE]') : ''),
      '收到：' + q.bytes.toLocaleString('en-US') + ' 字节，' + q.chunks + ' 段，' + o.frames + ' 帧' + (o.broken ? '，其中 ' + o.broken + ' 帧读不出来' : '') +
        '，正文 ' + count(o.story) + '，思考 ' + count(o.thought));
    if (q.failed) lines.push('连接错误：' + q.failed);
    if (o.error) lines.push('服务说明：' + o.error);
    if (use) lines.push('用量：' + JSON.stringify(use));
    if (o.model && o.model !== q.data.model) lines.push('返回的模型名：' + o.model);
    if (q.headers?.length) lines.push('返回头：' + q.headers.map(h => h.join('=')).join('  '));
    lines.push('', '── 模型输出 ──', o.story ? clip(o.story, TEXT_KEEP) : '（没有正文）');
    if (o.thought) lines.push('', '── 模型思考 ──', clip(o.thought, TEXT_KEEP));
    if (o.tool) lines.push('', '── 工具参数原文 ──', clip(o.tool, TEXT_KEEP));
    lines.push('', '── 原始返回 ──', q.raw ? clip(q.raw, RAW_KEEP) : '（空）');
    lines.push('', '── 发送的内容 ──');
    const same = (a, b) => { try { return JSON.stringify({ ...a.data, type: '' }) === JSON.stringify({ ...b.data, type: '' }); } catch { return false; } };
    if (prior && same(prior, q)) lines.push('与上一次请求完全相同。');
    else {
      const { messages, ...params } = strip(q.data, secrets);
      lines.push('参数：' + JSON.stringify(params));
      const list = Array.isArray(messages) ? messages : [];
      lines.push('共 ' + list.length + ' 条消息，' + count(JSON.stringify(list)));
      const before = new Set((prior?.data.messages || []).map(m => JSON.stringify(m)));
      list.forEach((m, i) => {
        const body = typeof m.content === 'string' ? m.content : m.content == null ? '' : JSON.stringify(m.content);
        const { role, content, ...rest } = m, extra = Object.keys(rest).length ? '\n' + JSON.stringify(rest) : '';
        lines.push('', '#' + (i + 1) + ' ' + role + ' · ' + count(body), before.has(JSON.stringify(q.data.messages[i])) ? '（与上一次请求相同）' : clip(body + extra, TEXT_KEEP));
      });
    }
    return lines.join('\n');
  }
  function compose(c) {
    const secrets = new Set(), key = c.requests.findLast(q => q.kind === c.kind) || c.requests.at(-1), o = key?.out, t = c.turn, r = t?.report;
    const s = adapter.getST?.()?.chatCompletionSettings || {};
    if (typeof s.proxy_password === 'string') secrets.add(s.proxy_password);
    const end = Date.now(), within = list => list.filter(x => x.at >= c.at - 3000 && x.at <= end);
    let away = 0, left = 0;
    for (const e of pageEvents) if (e.at >= c.at) { if (e.text === '页面切到后台') left = e.at; else if (left && e.text === '页面回到前台') { away += e.at - left; left = 0; } }
    const lines = [], section = name => lines.push('', '════════ ' + name + ' ════════');
    const max = key?.data.max_tokens ?? key?.data.max_completion_tokens;
    lines.push('Hemini 错误日志', '内容包含本次对话和角色设定原文，密钥已移除。请仅发送给可信任的人。');
    section('一、结论');
    lines.push('问题：' + c.title, '结果：' + (c.recovered ? '自动重试后已恢复，玩家看到的是正常回复' : c.source === '正文' ? '玩家没有得到完整的正常回复' : '后台任务失败，不影响已有正文'),
      '时间：' + day(c.at) + '（时区 UTC' + (n => (n >= 0 ? '+' : '') + n)(-new Date(c.at).getTimezoneOffset() / 60) + '）',
      '类型：' + c.source + (c.type ? ' · ' + (mains[c.type] || c.type) : ''));
    if (key) lines.push('连接：' + [key.data.chat_completion_source, key.data.model, key.data.stream ? '流式' : '非流式'].filter(Boolean).join(' · '));
    if (key?.data.custom_url || key?.data.reverse_proxy) lines.push('接口地址：' + (key.data.custom_url || key.data.reverse_proxy));
    // 有些中转把“密钥无效”也报成 400，光看状态码会说错
    const why = ['http', 'service'].includes(c.kind) ? heminiCare.reason(c.kind, key?.status, o?.error || key?.raw?.slice(0, 600)) : 'param', said = !['param', 'service'].includes(why) && CARE_TEXT.fail[why];
    lines.push('说明：' + (said ? said[0] + '。' + said[1] : (c.kind === 'http' && status[key?.status]) || hints[c.kind] || ''));
    if (o?.error) lines.push('服务说明：' + clip(o.error, 2000));
    if (c.lost?.length) lines.push('缺少的格式：' + c.lost.join('、'));
    if (c.kind === 'format' || c.kind === 'malformed') try {
      const chat = adapter.getST().chat, vol = adapter.getST().chatMetadata?.hemini_summary?.volumes?.filter(v => !v.invalid).at(-1);
      lines.push('自动总结：' + (vol ? '最近一次在 ' + day(vol.createdAt) + '，收起第 ' + vol.from + '～' + vol.to + ' 楼' : '这份聊天没有总结过') + '；当前共 ' + chat.length + ' 楼，发给模型的 ' + chat.filter(m => !m.is_system).length + ' 楼');
    } catch { }
    if (c.kind === 'length') lines.push('输出上限：' + (max ?? '未设置'));
    if (away || left) lines.push('注意：生成期间页面切到过后台，约 ' + secs(away + (left ? end - left : 0)) + '。手机浏览器可能因此断开连接。');
    if (c.requests.length > 1) lines.push('各次结果：' + c.requests.map((q, i) => (i + 1) + '. ' + (q.kind === 'stopped' ? '被取消' : q.kind ? titles[q.kind] : '正常')).join('；'));
    section('二、环境'); lines.push(surroundings());
    section('三、时间线');
    const line = [[c.at, '开始生成'], ...c.requests.flatMap((q, i) => [[q.at, '发出第 ' + (i + 1) + ' 次请求'], q.firstMs != null && [q.at + q.firstMs, '收到首个数据'], [q.end, '第 ' + (i + 1) + ' 次请求结束，' + (q.kind === 'stopped' ? '被停止或取消' : q.kind ? titles[q.kind] : '正常')]].filter(Boolean)),
      ...within(pageEvents).map(e => [e.at, e.text]), ...within(notices).map(e => [e.at, '弹窗（' + e.level + '）' + [e.title, e.text].filter(Boolean).join('：')]),
      ...within(faults).map(e => [e.at, '脚本错误 ' + e.text])];
    lines.push(...line.sort((a, b) => a[0] - b[0]).map(([at, text]) => clock(at) + '  ' + text));
    if (r) {
      const info = { ...t.result };
      section('四、Hemini 的判断');
      lines.push('接收情况：' + JSON.stringify(info), '传输方式：' + JSON.stringify(r.channel || null),
        '重试：' + JSON.stringify({ retry: r.retry, first: r.retryFirst, cause: r.retryCause, skip: r.retrySkip, attempts: r.attempts }),
        ...(r.notes || []).map(n => '备注：' + n));
      const reply = t.reply;
      if (reply?.mes != null) lines.push('', '── 写进聊天的内容（' + count(reply.mes) + '）──', clip(reply.mes, TEXT_KEEP));
    }
    section('五、请求与返回');
    if (!c.requests.length) lines.push('没有发出请求。');
    c.requests.forEach((q, i) => lines.push('', describe(q, i + 1, c.requests.length, c.requests[i - 1], secrets)));
    return clean(lines.join('\n'), secrets) + '\n';
  }

  function open() {
    if (db) return db;
    const lib = W.localforage || W.SillyTavern?.libs?.localforage;
    if (!lib?.createInstance) return null;
    try { db = lib.createInstance({ name: 'hemini-error-log' }); } catch { db = null; }
    return db;
  }
  const memory = new Map();
  const queue = fn => (chain = chain.then(fn, fn));
  // 只留 10 份。已自动恢复的、格式小问题和其他扩展的后台失败最多占 4 份，免得挤掉真正要修的那次。
  function trim(list) {
    const out = list.slice().sort((a, b) => a.at - b.at), drop = [];
    while (out.length > KEEP) {
      const light = out.filter(x => x.light);
      const [gone] = out.splice(light.length > LIGHT ? out.indexOf(light[0]) : 0, 1);
      drop.push(gone);
    }
    const light = out.filter(x => x.light);
    for (const x of light.slice(0, Math.max(0, light.length - LIGHT))) { out.splice(out.indexOf(x), 1); drop.push(x); }
    return [out, drop];
  }
  function write(c) {
    c.kind ||= c.requests.at(-1)?.kind || 'unsent';
    const key = c.requests.findLast(q => q.kind === c.kind);
    c.title = titles[c.kind] + (c.kind === 'http' && key?.status ? ' ' + key.status : '');
    const text = compose(c), item = { id: c.id, at: c.at, title: c.title, source: c.source, light: !!c.light, recovered: !!c.recovered, size: text.length };
    return queue(async () => {
      const store = open();
      let list = index;
      try { if (store) list = (await store.getItem('index')) || []; } catch { }
      const [next, drop] = trim([...list.filter(x => x.id !== item.id), item]);
      if (drop.some(x => x.id === item.id)) return;
      try {
        if (!store) throw Error('no store');
        for (const x of drop) await store.removeItem(x.id);
        await store.setItem(item.id, text);
        await store.setItem('index', next);
      } catch { memory.set(item.id, text); }
      for (const x of drop) memory.delete(x.id);
      index = next;
      notifyPanelRefresh();
    });
  }
  async function text(id) {
    if (memory.has(id)) return memory.get(id);
    try { return (await open()?.getItem(id)) || ''; } catch { return ''; }
  }
  function download(name, body) {
    const url = W.URL.createObjectURL(new W.Blob(['\ufeff' + body], { type: 'text/plain;charset=utf-8' }));
    const a = D.createElement('a');
    a.href = url; a.download = name; a.style.display = 'none';
    D.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => { try { W.URL.revokeObjectURL(url); } catch { } }, 60000);
  }
  const stampName = at => { const d = new Date(at); return two(d.getMonth() + 1) + two(d.getDate()) + '-' + two(d.getHours()) + two(d.getMinutes()); };
  // id 为空时导出最近一份，为 all 时合成一个文件。
  async function save(id) {
    await chain;
    const list = id === 'all' ? index.slice().reverse() : [id ? index.find(x => x.id === id) : index.at(-1)].filter(Boolean);
    if (!list.length) return false;
    const parts = [];
    for (const x of list) parts.push(await text(x.id));
    const body = parts.filter(Boolean).join('\n\n' + '█'.repeat(40) + '\n\n');
    if (!body) return false;
    const name = list.length > 1 ? stampName(Date.now()) + '_共' + list.length + '份' : stampName(list[0].at) + '_' + list[0].title.replace(/[^\p{L}\p{N}]+/gu, '');
    download('Hemini错误日志_' + name + '.txt', body);
    return true;
  }
  async function copy(id) {
    const body = await text(id);
    if (!body) return false;
    try { await W.navigator.clipboard.writeText(body); return true; } catch { return false; }
  }
  function clear() {
    resetDeliveries();
    if (main && !main.open) main.closed = true;
    return queue(async () => {
      const store = open();
      try { for (const x of index) await store?.removeItem(x.id); await store?.setItem('index', []); } catch { }
      memory.clear(); index = []; notifyPanelRefresh();
    });
  }

  function watchToasts() {
    if (typeof W.MutationObserver !== 'function' || !D.body) return;
    const level = node => /toast-(error|warning|info|success)/.exec(node.className || '')?.[1];
    const inner = new W.MutationObserver(list => {
      for (const { addedNodes } of list) for (const node of addedNodes) {
        const kind = node.nodeType === 1 && level(node);
        if (!kind) continue;
        push(notices, { level: kind, title: node.querySelector('.toast-title')?.textContent?.slice(0, 200) || '', text: node.querySelector('.toast-message')?.textContent?.slice(0, 1500) || '' }, 20);
        if (kind === 'error' && main && !main.closed && !main.requests.length && !main.open && Date.now() - main.at < 120000) { main.failedEarly = true; schedule(main); }
      }
    });
    let box;
    const attach = () => { const now = D.getElementById('toast-container'); if (now && now !== box) { box = now; inner.disconnect(); inner.observe(box, { childList: true }); for (const node of box.children) if (level(node)) push(notices, { level: level(node), title: node.querySelector('.toast-title')?.textContent || '', text: node.querySelector('.toast-message')?.textContent?.slice(0, 1500) || '' }, 20); } };
    const outer = new W.MutationObserver(attach);
    outer.observe(D.body, { childList: true }); attach();
    cleanupFns.push(() => { inner.disconnect(); outer.disconnect(); });
  }
  function on(target, name, fn) {
    if (!target?.addEventListener) return;
    target.addEventListener(name, fn);
    cleanupFns.push(() => target.removeEventListener(name, fn));
  }
  function start() {
    const ctx = adapter.getST?.();
    if (!heminiWire.ready) return;
    heminiWire.hook.identify = identify;
    heminiWire.hook.see = onFetch;
    const es = ctx?.eventSource, types = ctx?.eventTypes || {};
    const listen = (name, fn) => {
      if (!types[name] || !es?.on || !(es.removeListener || es.off)) return;
      const safe = (...args) => { try { fn(...args); } catch { } };
      es.on(types[name], safe);
      cleanupFns.push(() => { try { (es.removeListener || es.off).call(es, types[name], safe); } catch { } });
    };
    listen('GENERATION_STARTED', begin);
    listen('GENERATION_STOPPED', () => { if (main) { main.stopped = true; main.pending = null; } });
    listen('GENERATION_ENDED', () => { if (main) { main.ended = true; main.pending = null; if (!main.requests.length && !main.open) schedule(main); } });
    listen('CHAT_CHANGED', () => { resetDeliveries(); if (main && !main.open) main = null; });
    watchToasts();
    on(D, 'visibilitychange', () => push(pageEvents, { text: D.visibilityState === 'hidden' ? '页面切到后台' : '页面回到前台' }, 40));
    on(W, 'offline', () => push(pageEvents, { text: '设备断网' }, 40));
    on(W, 'online', () => push(pageEvents, { text: '设备恢复联网' }, 40));
    on(W, 'error', e => { if (e.message) push(faults, { text: [e.message, e.filename && e.filename + ':' + e.lineno, e.error?.stack].filter(Boolean).join('\n').slice(0, 1200) }, 12); });
    on(W, 'unhandledrejection', e => push(faults, { text: String(e.reason?.stack || e.reason?.message || e.reason).slice(0, 1200) }, 12));
    void queue(async () => { try { index = (await open()?.getItem('index')) || []; notifyPanelRefresh(); } catch { } });
  }
  return { start, claim, onFail: fn => { tell = fn; }, stats, onDelivery: fn => { onDelivery = fn; },
    turn, save, copy, clear, text, list: () => index.slice().reverse(), when: day, ready: () => chain, readRaw, trim, clean, strip };
})();
try {
  heminiErrorLog.start();
  const { list, text, save, clear, ready } = heminiErrorLog;
  if (typeof runtimeHandle === 'object' && runtimeHandle) runtimeHandle.errorLog = { list, text, save, clear, ready };
} catch { /* 日志不可用时不影响生成。 */ }
