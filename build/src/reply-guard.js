// 静默重试。正文请求的回包先在这里过一眼，整条是道歉或拒答就用同一份内容重发，酒馆只会收到最后那次。
// 还没有任何字进入聊天，所以不影响变量、候选和存档，也不挑模型、卡片和生成方式。
// 正常工具流仍按增量放行。已要求正文工具却只收到文字时，等结束码确认后再决定是否补发。
const heminiWire = (() => {
  // 外壳属于酒馆页面，换预设后清空入口，只剩原样转交。
  const hook = { see: null, take: null, identify: null };
  let active;
  function start() {
    if (typeof W.fetch !== 'function' || !W.Response?.prototype?.clone || typeof W.Function !== 'function') return false;
    const original = W.fetch;
    const link = { hook };
    const shell = W.Function('original', 'link', 'return function fetch(input, init) {' +
      ' const hook = link.hook;' +
      ' if (!hook) return original.apply(this || window, arguments);' +
      ' const self = this || window;' +
      ' let owner; try { if (init && hook.identify) owner = hook.identify(input, init); } catch (e) { }' +
      ' const send = (a, b) => { const p = b === undefined ? original.call(self, a) : original.call(self, a, b);' +
      ' try { if (hook.see && b) hook.see(a, b, p, owner); } catch (e) { } return p; };' +
      ' let taken; try { taken = hook.take && init && hook.take(input, init, send); } catch (e) { }' +
      ' return taken || send(input, init); };')(original, link);
    W.fetch = shell;
    if (W.fetch !== shell) return false;
    if (active) active.link.hook = null;
    active = { original, shell, link };
    return true;
  }
  let ready = false;
  try { ready = !!adapter.getST?.() && start(); } catch { ready = false; }
  if (ready) cleanupFns.push(() => {
    hook.see = hook.take = hook.identify = active.link.hook = null;
    if (W.fetch === active.shell) W.fetch = active.original;
  });
  // TT 可能在初始化完成时再次安装自己的请求分发器。仅识别 TT 原生分发器，不按机型或模型名猜。
  // 不碰其他插件的包装；旧入口即便仍在调用链里，也只转交原请求。
  function reconnectTauri() {
    try {
      if (!active || W.fetch === active.shell || !W.__TAURITAVERN__ || !W.__TAURITAVERN_HOST__) return;
      const after = W.fetch;
      if (after?.name !== 'patchedFetch') return;
      const code = Function.prototype.toString.call(after);
      if (code.includes('canHandleRequest(') && code.includes('routedResponse(')) start();
    } catch { /* 只读宿主仍由原路径处理，发送状态以本轮回执为准。 */ }
  }
  // 只在新一轮正文开始时重接宿主替换的 fetch。原包装作为下游保留，旧的 Hemini 入口自动失效。
  function ensure() {
    try { return active && (W.fetch === active.shell || start()); } catch { return false; }
  }
  return { hook, ready, ensure, reconnectTauri, endpoint: '/api/backends/chat-completions/generate' };
})();

const heminiGuard = (() => {
  // 按次数重试，空正文只补一次。手动停止随时生效。
  const LIMIT = 5, GAP_MS = 300, HOLD = 6000;
  const live = new Set();
  let waiting = null, byTurn = new WeakMap();

  // 只取能看见的正文。别的工具、图片、报错和多候选一律放行。
  function pick(j, state) {
    if (!j || typeof j !== 'object') return false;
    if (j.error || j.detail || Array.isArray(j.choices) && j.choices.length > 1 || Array.isArray(j.candidates) && j.candidates.length > 1) return false;
    const c = j.choices?.[0];
    const google = j.candidates?.[0];
    if (state.replacing && (j.promptFeedback?.blockReason || c?.delta?.refusal || c?.message?.refusal)) {
      state.refused = true;
      return true;
    }
    if (j.promptFeedback?.blockReason || google?.index > 0) return false;
    if (google || (c && (c.delta || c.message || c.finish_reason))) state.choice = true;
    if (c?.finish_reason) state.finish = String(c.finish_reason);
    if (c?.native_finish_reason || j.candidates?.[0]?.finishReason || j.stop_reason)
      state.native = c?.native_finish_reason || j.candidates?.[0]?.finishReason || j.stop_reason;
    const part = c?.delta || c?.message;
    state.thinking = !!(part?.reasoning_content || part?.reasoning || j.delta?.thinking || j.candidates?.[0]?.content?.parts?.some(p => p?.thought));
    const legacy = !part?.tool_calls?.length && part?.function_call?.name==='hemini_reply';
    if (c?.index > 0 || part?.images?.length || part?.refusal || (part?.function_call && !legacy) || part?.audio) return false;
    // 酒馆的 Google 非流式响应只保留 responseContent 与文字副本，流式则把结束码单独放在候选里。
    const native = j.responseContent?.parts ?? google?.content?.parts;
    if (Array.isArray(j.responseContent?.parts)) state.wholeGoogle = true;
    if (j.content_block?.type === 'tool_use' || j.delta?.partial_json != null ||
        (Array.isArray(j.content) && j.content.some(p=>p?.type==='tool_use' || p?.functionCall))) {
      state.tool = true;
      return false;
    }
    if (typeof part?.content === 'string') state.text += part.content;
    else if (Array.isArray(part?.content)) for (const x of part.content) { if (typeof x?.text === 'string') state.text += x.text; else if (x?.type !== 'thinking') return false; }
    for (const call of legacy ? [{function:part.function_call}] : part?.tool_calls || []) {
      if (state.scene && call.function?.name===state.scene) continue;
      state.tool = true;
      if (call.index > 0 || call.function?.name && call.function.name !== 'hemini_reply') return false;
      if (call.function?.name) state.named = true;
      const arg = call.function?.arguments;
      if (typeof arg === 'string') state.args += arg;
      else if (arg && typeof arg === 'object') state.args = JSON.stringify(arg);
    }
    for (const p of native || []) {
      if (p?.functionCall) {
        state.tool = true;
        const fn = p.functionCall;
        // 原生工具调用是完整参数。不重放已有内容的工具，也不干预插件调用。
        if (fn.name !== 'hemini_reply' || !state.required || !HeminiToolBody ||
            !HeminiResponse.emptyBody(HeminiToolBody.reader().read(fn.args),false,state.leads)) return false;
        state.named = true;
      } else if (typeof p?.text === 'string') {
        if (!p.thought && !(state.wholeGoogle && part?.content)) state.text += p.text;
      } else if (p && Object.keys(p).some(k => !/^thought/.test(k))) return false;
    }
    if (typeof j.delta?.text === 'string') state.text += j.delta.text;
    if (typeof j.content_block?.text === 'string') state.text += j.content_block.text;
    if (Array.isArray(j.content)) for (const x of j.content) { if (typeof x?.text === 'string') state.text += x.text; else if (x?.type !== 'thinking' && x?.type !== 'redacted_thinking') return false; }
    return true;
  }
  function story(state, final=false) {
    // 工具参数里可能先来别的字段，也可能嵌着同名字段。和正文通道共用一个读取器，边收边读。
    if (!state.args || !HeminiToolBody) return state.text;
    state.reader ||= HeminiToolBody.reader();
    const body = state.reader.read(state.args) || '';
    if (final && HeminiResponse.emptyBody(body) && HeminiToolBody.decodeReplies)
      return state.text + HeminiToolBody.decodeReplies([state.args]).body;
    return state.text + body;
  }
  // 开头还可能是拒答就先扣着。预设自带的时间栏和正文标签先略过，工具正文连同思考块一起等。
  function undecided(value, wait) {
    if (value.length > HOLD) return false;
    let s = value.trimStart();
    for (;;) {
      const next = s.replace(/^【reply】\s*/i, '').replace(/^<(think|thinking|reasoning)>[\s\S]*?<\/\1>\s*/i, wait ? '' : '$&').replace(/^<lang_draft(?:\s[^>]*)?>[\s\S]*?<\/lang_draft>\s*/i, wait ? '' : '$&')
        .replace(/^<clock>[^<>]{0,200}<\/clock>\s*/i, '').replace(/^<(?:game|story_body|content)>\s*/i, '');
      if (next === s) break;
      s = next;
    }
    if (!s || '【reply】'.startsWith(s.toLowerCase())) return true;
    if (s[0] === '<') {
      // 思考里已经写到五栏，就是正经回复，不用再扣着：思维链这才能边写边亮
      if (/^<(?:think|thinking|reasoning)>|^<lang_draft(?:\s[^>]*)?>/i.test(s)) return wait && !/^<(?:think|thinking|reasoning)>\s*【局势】/i.test(s);
      return /^<[a-z_]{0,16}$/i.test(s) || /^<clock>[^<>]{0,200}(?:<\/?[a-z]{0,6})?$/i.test(s);
    }
    const tag = s.indexOf('<'), head = tag < 0 ? s : s.slice(0, tag);
    if (tag < 0) return HeminiResponse.mayRefuse(head);
    return !!reasonOf(head);
  }
  function reasonOf(value) {
    const o = HeminiResponse.inspect(value, { pg: true });
    return o.apologyOnly ? 'apology' : o.explanationOnly ? 'explanation' : o.pgNotice ? 'notice' : '';
  }
  function verdict(t, state) {
    const text = story(state);
    if (!text || text.length > HOLD || HeminiResponse.quoted(t.scope.chat[t.floor]?.mes, text)) return '';
    const reason = reasonOf(text);
    return reason === 'notice' && /^content_filter$/i.test(state.finish) ? 'filter' : reason;
  }

  // 本轮正文的发包参数刚组装好。工具流按回合识别，未绑定的普通请求仍只匹配相邻一次。
  function expect(t, options) {
    waiting = null;
    if (!heminiWire.ready || !options.enabled() || t.automatic) return false;
    waiting = { t, at: Date.now(), ...options };
    byTurn.set(t,waiting);
    return true;
  }
  function take(input, init, send, turn, toolActive) {
    // 工具通道已经确认了本次请求的归属，同类型生成交错发出时仍按原回合结算。
    let job = turn ? byTurn.get(turn) : waiting;
    // 正文工具漏调的补发独立于文字识别。关掉静默重试时不额外重试普通请求。
    if (!job && toolActive && turn?.mainTools) job = {
      t: turn, at: Date.now(), toolsOnly: true, enabled: toolActive, refresh() {}, usage() {},
    };
    if (!job || job.t.result?.stopped || (!turn && Date.now() - job.at > 15000) || typeof init.body !== 'string' ||
        !String(input?.url || input).includes(heminiWire.endpoint)) return;
    let data;
    try { data = JSON.parse(init.body); } catch { return; }
    if ((data.type || 'normal') !== job.t.type || data.n > 1 || !Array.isArray(data.messages) ||
        data.tools?.some?.(t=>t?.function?.name==='hemini_archive')) return;
    byTurn.delete(job.t);
    if (job === waiting) waiting = null;
    // 重发内容不变，只标明是重抽，方便中转按不同请求处理。续写仍按续写发。
    const again = data.type === 'continue' ? init : { ...init, body: JSON.stringify({ ...data, type: 'swipe' }) };
    const requireTool = turn?.mainTools && toolActive && data.tools?.some?.(x=>x.function?.name==='hemini_reply');
    return run(job, input, init, again, send, data.stream === true, requireTool ? toolActive : null);
  }
  async function run(job, input, init, next, send, streaming, toolActive) {
    const first = await send(input, init, job.t);
    if (!first.ok || !first.body || runtimeDisposed) return first;
    const state = { job, n: 0, trace: [], toolActive, off: false,
      again: () => again(state, input, next, send, streaming), host: init.signal };
    try { return streaming ? guardStream(state, first) : await guardWhole(state, first); }
    catch { return first; }
  }
  const pause = (ms, signal) => new Promise(done => {
    const timer = setTimeout(end, ms);
    function end() { clearTimeout(timer); signal?.removeEventListener?.('abort', end); done(); }
    signal?.addEventListener?.('abort', end, { once: true });
  });
  function note(state, reason, usage, finish) {
    const r = state.job.t.report;
    const row = { reason, usage: usage && state.job.usage(usage) || undefined, finish: finish || 'unknown' };
    state.trace.push(row);
    r.attempts = state.trace;
    return row;
  }
  function finish(state, status, cause) {
    const { t, refresh } = state.job, r = t.report;
    if (!state.n) return;
    r.retry = status;
    if (cause) r.retryCause = cause;
    refresh();
  }
  // 决定放行开头和确认结束分开记。复用日志已在读的那份回包，不再复制流或等待正文。
  function received(state, usage, early, pipe) {
    const row = note(state, pipe ? 'streaming' : 'received', usage, pipe ? 'pending' : early);
    let observed = false;
    const close = ({ kind, finish: primary, native, done, usage: total } = {}) => {
      const code = HeminiResponse.finishReason(primary, native) || early;
      const evidence = { upstream: 'unknown' };
      HeminiResponse.evidence(evidence, { reason: code });
      const stopped = (kind === 'stopped' || state.host?.aborted) && !done && !code;
      const reason = stopped ? 'interrupted'
        : kind === 'blocked' || evidence.upstream === 'blocked' ? 'filter'
        : kind === 'length' || evidence.upstream === 'length' ? 'length'
        : ['cut','service','network'].includes(kind) || ['error','disconnect'].includes(evidence.upstream) ? 'connection'
        : 'received';
      row.reason = reason;
      row.finish = code || (done ? 'done' : reason === 'connection' ? 'transport_error' : 'unknown');
      if (total) row.usage = state.job.usage({ usage: total }) || row.usage;
      if (observed && reason === 'received') delete state.job.t.report.retryCause;
      finish(state, stopped ? 'interrupted' : reason === 'received' ? 'received' : 'failed', reason === 'received' ? '' : reason);
    };
    // 旁听副本和宿主读取可能先后完成。副本给出的最终标记与用量优先。
    state.outcome?.then(meta => { observed = true; close(meta); }).catch(() => {});
    if (!pipe) close();
    else pipe.then(() => { if (!observed) close(); }, () => {
      if (!observed) close({ kind: state.host?.aborted ? 'stopped' : 'cut' });
    }).catch(() => {});
  }
  function checkResult(state, seen) {
    const end = HeminiResponse.finishReason(seen.finish, seen.native);
    // 第一次正常结束、仅缺工具时已有可交付的原稿。补发有文字也可能被拦截或截断。
    if (seen.replacing) {
      const result = {upstream:'unknown'};
      HeminiResponse.evidence(result, {reason:end});
      if (seen.refused || result.upstream === 'blocked') return 'filter';
      if (result.upstream === 'length') return 'length';
      if ((!end && !seen.done && !seen.whole) ||
          ['error','disconnect'].includes(result.upstream)) return 'connection';
      if (seen.named) {
        const reply = HeminiToolBody.decodeReplies([seen.args]);
        if (!reply.complete) return reply.body ? 'connection' : 'empty';
        if (HeminiResponse.emptyBody(reply.body,false,seen.leads)) return 'empty';
      }
    }
    const reason = verdict(state.job.t, seen);
    if (reason) return state.job.toolsOnly && !state.repairing ? '' : reason;
    if (seen.replacing && !seen.tool) return HeminiResponse.emptyBody(seen.text,false,seen.leads) ? 'empty' : 'missingTool';
    if (!state.toolActive || (!seen.choice && !seen.done)) return '';
    // 只在本轮正常结束后补一次。停止、截断、过滤和插件工具仍按原流程处理。
    if (!(/^(stop|end_turn|tool_calls|function_call)$/i.test(end) || (!end && (seen.done || seen.whole)))) {
      if (state.repairing && HeminiResponse.emptyBody(story(seen,true),false,seen.leads)) {
        const result={upstream:'unknown'};
        HeminiResponse.evidence(result,{reason:end});
        return result.upstream==='length' ? 'length' : result.upstream==='blocked' ? 'filter' : 'empty';
      }
      return '';
    }
    if (seen.tool && !seen.named) return '';
    if (HeminiResponse.emptyBody(story(seen,true),false,seen.leads)) return 'empty';
    // 插件已执行且续轮已有可用文字时，直接交给酒馆。空回仍按上面的逻辑补发。
    if (state.job.t.pluginFollowup) return '';
    return !seen.tool && /^(stop|end_turn)$/i.test(end) ? 'missingTool' : '';
  }
  // 返回下一次的回包。次数用完或玩家点停时交还保留的回复。
  async function again(state, input, init, send, streaming) {
    const { t, enabled, refresh } = state.job, r = t.report;
    for (;;) {
      const why = state.trace.at(-1)?.reason;
      const repair = why === 'missingTool' || (why === 'empty' && !!state.toolActive && !state.n);
      if (state.host?.aborted || state.off || !enabled() || (state.toolActive && !state.toolActive())) {
        finish(state, 'interrupted'); return null;
      }
      if (state.repairing) {
        if (state.repairing === 'missingTool' || why === 'missingTool') r.channel.missingTool = true;
        if (state.repairing === 'missingTool') {
          r.channel.keptOriginal = true;
          r.notes.push('补发未成功，已保留先前正常结束的回复。');
        }
        finish(state, 'failed', state.trace.at(-1)?.reason);
        return null;
      }
      if (state.n >= LIMIT) { finish(state, 'repeat', state.trace.at(-1)?.reason); return null; }
      state.n++;
      t.retryChecked = true;
      Object.assign(r, { retry: 'running', background: true, retryAttempt: state.n, retryLimit: repair ? state.n : LIMIT });
      refresh();
      await pause(state.trace.at(-1)?.reason === 'connection' ? 1500 : GAP_MS, state.host);
      if (state.host?.aborted || state.off) continue;
      if (repair) {
        if (!state.toolActive()) { finish(state, 'interrupted'); return null; }
        state.repairing = why;
        r.notes.push(why === 'empty' ? '服务已结束回复但没有正文，已保留工具定义并补发一次。'
          : '本轮只收到普通文字，已保留工具定义并补发一次。');
      }
      const mark = { label: 'retry', why: '' };
      if (repair) Object.defineProperty(mark, 'missingTool', { value:true });
      // 仅本次补发有效，隐藏回执入口，避免宿主序列化原生请求时带上函数。
      state.outcome = streaming && heminiWire.hook.see
        ? new Promise(resolve => Object.defineProperty(mark, 'settle', { value: resolve })) : null;
      try {
        const res = await send(input, { ...init, signal: state.host, hemini: mark }, t);
        if (res.ok && res.body) return res;
        res.body?.cancel?.()?.catch?.(()=>{});
      } catch { }
      if (!state.host?.aborted) note(state, mark.why || 'connection');
    }
  }

  async function guardWhole(state, first) {
    let res = first, kept = first;
    const entry = { release() { state.off = true; } };
    live.add(entry);
    try {
      for (;;) {
        const seen = { text: '', args: '', tool: false, required:!!state.toolActive, scene:state.job.t.sceneTool, leads:state.job.t.expected?.cardLead, replacing:state.repairing==='missingTool' };
        let j = null, reason = '';
        try { j = JSON.parse(await res.clone().text()); } catch { if (res === first) return res; reason = 'connection'; }
        if (j && pick(j, seen)) {
          seen.whole = !!j.choices?.[0]?.message || seen.wholeGoogle;
          reason = checkResult(state, seen);
        }
        // 已经在重试时，报错和空回复也算没成，接着试。首次则照常交给酒馆提示。
        if (state.n && !reason) reason = !j || j.error ? 'connection' : seen.text.trim() || seen.tool ? '' : 'empty';
        if (!reason) {
          if (state.n) received(state, j, HeminiResponse.finishReason(seen.finish || j.stop_reason,
            j.choices?.[0]?.native_finish_reason || j.candidates?.[0]?.finishReason));
          return res;
        }
        if ((!state.repairing || (state.repairing === 'empty' && reason === 'missingTool')) &&
            reason !== 'connection' && reason !== 'empty') kept = res;
        note(state, reason, j, HeminiResponse.finishReason(seen.finish, seen.native));
        res = await state.again();
        if (!res) return kept;
      }
    } finally { live.delete(entry); }
  }

  function guardStream(state, first) {
    const pipe = new W.TransformStream();
    void pump(state, first, pipe.writable);
    return new W.Response(pipe.readable, { status: first.status, statusText: first.statusText, headers: first.headers });
  }
  // 按完整的一帧转交，重发后酒馆收到的仍是格式完好的数据流。
  function frames(buf) {
    const list = [];
    let from = 0;
    for (let i = 1; i < buf.length; i++) {
      if (buf[i] !== 10 || !(buf[i - 1] === 10 || buf[i - 1] === 13 && i > 2 && buf[i - 2] === 10)) continue;
      if (i + 1 > from + 2) list.push(buf.slice(from, i + 1));
      from = i + 1;
    }
    return [list, buf.slice(from)];
  }
  // 主生成在工具到达前已暂存普通文字。只在工具正文确认完整时移除这些帧里的残损前导，
  // 以免它先闪到页面上。保留同帧的工具、用量、结束码和其他字段，原始日志不改。
  function cleanLead(held, seen, decoder) {
    if (!seen.mixed) return held;
    const reply=HeminiToolBody.decodeReplies([seen.args]);
    if (!reply.complete || !HeminiToolBody.usableReply(reply.body)) return held;
    const encoder=new TextEncoder();
    let removed='';
    const cleaned=held.map(frame=>{
      const raw=decoder.decode(frame), lines=raw.match(/^data:[^\r\n]*/gm);
      if (lines?.length!==1) return frame;
      let j;
      try { j=JSON.parse(lines[0].slice(5)); } catch { return frame; }
      const d=j?.choices?.[0]?.delta;
      if (typeof d?.content!=='string' || !d.content) return frame;
      removed+=d.content;
      d.content='';
      return encoder.encode(raw.replace(lines[0],()=> 'data: '+JSON.stringify(j)));
    });
    return removed===seen.text ? cleaned : held;
  }
  async function pump(state, first, writable) {
    const { t } = state.job, decoder = new TextDecoder();
    const writer = writable.getWriter();
    writer.closed.catch(() => { });
    const put = chunk => { writer.write(chunk).catch(() => { }); };
    let res = first, reader, kept = null, held = [], rest = new Uint8Array(0), done = false;
    // 放行之后由浏览器直接接管，脚本页面被拆掉也不会断。
    const pass = () => {
      done = true; live.delete(entry);
      for (const x of held) put(x);
      if (rest.length) put(rest);
      reader.releaseLock(); writer.releaseLock();
      const pipe = res.body.pipeTo(writable);
      pipe.catch(() => { });
      return pipe;
    };
    const entry = { release() { if (done) return; state.off = true; if (reader) try { pass(); } catch { } } };
    live.add(entry);
    try {
      for (;;) {
        const seen = { text: '', args: '', tool: false, required:!!state.toolActive, leads:t.expected?.cardLead, replacing:state.repairing==='missingTool' };
        let usage = null, broke = null;
        held = []; rest = new Uint8Array(0);
        reader = res.body.getReader();
        try {
          for (;;) {
            const { value, done: end } = await reader.read();
            if (done) return;
            if (end) break;
            const joined = new Uint8Array(rest.length + value.length);
            joined.set(rest); joined.set(value, rest.length);
            const [list, tail] = frames(joined);
            rest = tail;
            let go = false;
            for (const frame of list) {
              seen.thinking = false;
              const data = decoder.decode(frame).split(/\r?\n/).filter(x => x.startsWith('data:')).map(x => x.slice(5).trimStart()).join('\n').trim();
              if (data === '[DONE]') seen.done = true;
              if (data && data !== '[DONE]' && !go) {
                let j;
                try { j = JSON.parse(data); } catch { go = true; }
                if (state.n && (!j || j.error)) throw Error('重试回包无法读取');
                if (j?.usage || j?.usageMetadata) usage = j;
                if (j && !pick(j, seen)) go = true;
              }
              // 还没有正文的帧先交给酒馆，思考过程照常实时显示。重发时只补思考，不重复开场帧。
              // 结束包必须和正文一起交付，不能让空包的 [DONE] 抢先关闭酒馆的读取器。
              if (go || seen.replacing || seen.text || seen.tool || (state.toolActive && (seen.finish || seen.native || seen.done || held.length))) held.push(frame);
              else if (!state.n || seen.thinking) put(frame);
            }
            if (!go && state.toolActive && seen.named && seen.text && seen.checkedLead!==seen.text) {
              seen.checkedLead=seen.text;
              seen.mixed=HeminiToolBody.brokenLead(seen.text);
            }
            // 只有拿着原稿的这一次补发要核对结束码。提前交给宿主后，残缺片段就不能撤回了。
            if (!go && !seen.replacing && (seen.tool || (seen.text && !state.toolActive))) {
              const body = story(seen);
              go = (!seen.mixed || seen.reader?.complete()) &&
                !(state.toolActive && HeminiResponse.emptyBody(body, true,seen.leads)) &&
                (state.job.toolsOnly || !undecided(body, t.report.channel?.path === 'pending'));
            }
            // 只有真正的 SSE 结束事件才是终点。中间的 stop 后面还可能有续传、用量或正文。
            if (seen.done && !go) {
              reader.cancel().catch(() => {});
              break;
            }
            if (go) {
              held=cleanLead(held,seen,decoder);
              const pipe = pass();
              if (state.n) received(state, usage, seen.finish, pipe);
              return;
            }
          }
        } catch (error) { if (done) return; broke = error; }
        if (state.host?.aborted) { finish(state, 'interrupted'); throw broke || new W.DOMException('Aborted', 'AbortError'); }
        if (broke && !state.n) { for (const x of held) put(x); throw broke; }
        const reason = broke ? 'connection' : checkResult(state, seen) ||
          (state.n && HeminiResponse.emptyBody(story(seen,true),false,seen.leads) ? 'empty' : '');
        if (!reason) {
          held=cleanLead(held,seen,decoder);
          if (state.n) received(state, usage, seen.finish);
          break;
        }
        if (!broke && ((!state.repairing && (!kept || reason !== 'empty')) ||
            (state.repairing === 'empty' && reason === 'missingTool'))) kept = held.concat(rest.length ? [rest] : []);
        note(state, reason, usage, HeminiResponse.finishReason(seen.finish, seen.native));
        reader = null;
        res = await state.again();
        if (!res) { if (state.host?.aborted) throw new W.DOMException('Aborted', 'AbortError'); held = kept || []; rest = new Uint8Array(0); break; }
      }
      for (const x of held) put(x);
      if (rest.length) put(rest);
      await writer.close();
    } catch (error) {
      if (!done) writer.abort(error).catch(() => { });
    } finally { done = true; live.delete(entry); }
  }

  if (heminiWire.ready) {
    heminiWire.hook.take = take;
    cleanupFns.unshift(() => { waiting = null; byTurn = new WeakMap(); for (const x of [...live]) x.release(); });
  }
  return { expect, undecided, reasonOf, limit: LIMIT };
})();
