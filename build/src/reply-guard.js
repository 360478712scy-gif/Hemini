// 静默重试。正文请求的回包先在这里过一眼，整条是道歉或拒答就用同一份内容重发，酒馆只会收到最后那次。
// 还没有任何字进入聊天，所以不影响变量、候选和存档，也不挑模型、卡片和生成方式。
// 只判断普通文字。插件工具由酒馆处理，首次空回不触发额外请求。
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
      ' let taken; try { if (hook.take && init) taken = hook.take(input, init, send); } catch (e) { }' +
      ' return taken || send(input, init); };')(original, link);
    W.fetch = shell;
    if (W.fetch !== shell) return false;
    active = { original, shell, link };
    return true;
  }
  let ready = false;
  try { ready = !!adapter.getST?.() && start(); } catch { ready = false; }
  if (ready) cleanupFns.push(() => {
    hook.see = hook.take = hook.identify = active.link.hook = null;
    if (W.fetch === active.shell) W.fetch = active.original;
  });
  // 0.18.1 仅在酒馆发起生成时配对一次请求和解码器。直接补发 fetch 会漏掉配对。
  // 这几种生成由酒馆本身重抽，继续沿用用户的重试开关。
  function managedByPlugin(t) {
    return ['normal','regenerate','swipe'].includes(t.type) &&
      typeof W[Symbol.for('tt-repro.instance')] === 'function' &&
      adapter.getST()?.extensionSettings?.['tt-repro']?.pluginEnabled !== false;
  }
  return { hook, ready, managedByPlugin, endpoint: '/api/backends/chat-completions/generate' };
})();

const heminiGuard = (() => {
  // 按次数重试，手动停止随时生效。
  const LIMIT = 5, GAP_MS = 300, HOLD = 6000;
  const live = new Set();
  let waiting = null, byTurn = new WeakMap();

  function observe(state) {
    const t=state.job.t, expected=t.expected;
    return { text:'', tool:false,
      empty:(value,partial=false)=>HeminiResponse.emptyBody(value,partial,expected?.cardLead,expected?.slate) };
  }
  // 只取能看见的正文。别的工具、图片、报错和多候选一律放行。
  function pick(j, state) {
    if (!j || typeof j !== 'object') return false;
    if (j.error || j.detail || Array.isArray(j.choices) && j.choices.length > 1 || Array.isArray(j.candidates) && j.candidates.length > 1) return false;
    const c = j.choices?.[0], google = j.candidates?.[0];
    if (j.promptFeedback?.blockReason || google?.index > 0) return false;
    if (c?.finish_reason) state.finish = String(c.finish_reason);
    if (c?.native_finish_reason || j.candidates?.[0]?.finishReason || j.stop_reason)
      state.native = c?.native_finish_reason || j.candidates?.[0]?.finishReason || j.stop_reason;
    const part = c?.delta || c?.message;
    state.thinking = !!(part?.reasoning_content || part?.reasoning || j.delta?.thinking || j.candidates?.[0]?.content?.parts?.some(p => p?.thought));
    // 只识别工具事件，不解读参数。无论返回的是整段消息还是流式增量，都交还酒馆。
    const native = j.responseContent?.parts ?? google?.content?.parts;
    const hasCall = p => p?.function_call || p?.tool_calls?.length || p?.tool_calls?.function;
    const hasBlock = p => p?.type === 'tool_use' || p?.type === 'function_call' || p?.functionCall || p?.function_call;
    if (hasCall(part) || hasCall(j.message) || hasCall(j) || hasBlock(j.content_block) ||
        j.delta?.partial_json != null || [j.content, part?.content, native, j.output].some(x => Array.isArray(x) && x.some(hasBlock)) ||
        /^(?:tool_calls|tool_use|function_call)$/i.test(state.finish || state.native || j.delta?.stop_reason)) {
      state.tool = true;
      return false;
    }
    if (c?.index > 0 || part?.images?.length || part?.refusal || part?.audio) return false;
    if (Array.isArray(j.responseContent?.parts)) state.wholeGoogle = true;
    if (typeof part?.content === 'string') state.text += part.content;
    else if (Array.isArray(part?.content)) for (const x of part.content) { if (typeof x?.text === 'string') state.text += x.text; else if (x?.type !== 'thinking') return false; }
    for (const p of native || []) {
      if (typeof p?.text === 'string') {
        if (!p.thought && !(state.wholeGoogle && part?.content)) state.text += p.text;
      } else if (p && Object.keys(p).some(k => !/^thought/.test(k))) return false;
    }
    if (typeof j.delta?.text === 'string') state.text += j.delta.text;
    if (typeof j.content_block?.text === 'string') state.text += j.content_block.text;
    if (Array.isArray(j.content)) for (const x of j.content) { if (typeof x?.text === 'string') state.text += x.text; else if (x?.type !== 'thinking' && x?.type !== 'redacted_thinking') return false; }
    return true;
  }
  // 还无法确定开头是不是完整的服务提示时，先等下一个片段。
  function undecided(value) {
    if (value.length > HOLD) return false;
    let s = value.trimStart();
    for (;;) {
      const next = s.replace(/^【reply】\s*/i, '')
        .replace(/^<clock>[^<>]{0,200}<\/clock>\s*/i, '').replace(/^<(?:game|story_body|content)>\s*/i, '');
      if (next === s) break;
      s = next;
    }
    if (!s || '【reply】'.startsWith(s.toLowerCase())) return true;
    if (s[0] === '<') {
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
    const text = state.text;
    if (!text || text.length > HOLD || HeminiResponse.quoted(t.scope.chat[t.floor]?.mes, text)) return '';
    const reason = reasonOf(text);
    return reason === 'notice' && /^content_filter$/i.test(state.finish) ? 'filter' : reason;
  }

  // 仅对用户启用重试的正文登记，插件和后台请求走酒馆原路径。
  function expect(t, options) {
    waiting = null;
    if (!heminiWire.ready || !options.enabled() || t.automatic || heminiWire.managedByPlugin(t)) return false;
    waiting = { t, at: Date.now(), ...options };
    byTurn.set(t,waiting);
    return true;
  }
  function take(input, init, send, turn) {
    const job = turn ? byTurn.get(turn) : waiting;
    if (!job || job.t.result?.stopped || (!turn && Date.now() - job.at > 15000) || typeof init.body !== 'string' ||
        !String(input?.url || input).includes(heminiWire.endpoint)) return;
    let data;
    try { data = JSON.parse(init.body); } catch { return; }
    if ((data.type || 'normal') !== job.t.type || !Array.isArray(data.messages) ||
        init.hemini?.label ||
        data.messages[0]?.content?.startsWith?.('你是严谨的小说剧情档案员')) return;
    byTurn.delete(job.t);
    if (job === waiting) waiting = null;
    // 这次登记已经被使用。插件工具和多候选请求仍由宿主自行处理。
    if (data.n > 1 || data.tools?.length || data.functions?.length) return;
    // 重发内容不变，只标明是重抽，方便中转按不同请求处理。续写仍按续写发。
    const again = data.type === 'continue' ? init : { ...init, body: JSON.stringify({ ...data, type: 'swipe' }) };
    return run(job, input, init, again, send, data.stream === true);
  }
  async function run(job, input, init, next, send, streaming) {
    const first = await send(input, init, job.t);
    if (!first.ok || !first.body || runtimeDisposed) return first;
    const state = { job, n: 0, trace: [], off: false,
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
  // 返回下一次的回包。次数用完或玩家点停时交还保留的回复。
  async function again(state, input, init, send, streaming) {
    const { t, enabled, refresh } = state.job, r = t.report;
    const interrupted = () => {
      if (state.host?.aborted || state.off || t.result?.stopped || !enabled()) return true;
      // 只给原聊天重发。
      const ctx = adapter.getST();
      return !ctx || ctx.chat !== t.scope.chat || (t.scope.key &&
        JSON.stringify([ctx.chatId ?? ctx.getCurrentChatId?.(),ctx.characterId,ctx.groupId]) !== t.scope.key);
    };
    for (;;) {
      if (interrupted()) {
        finish(state, 'interrupted'); return null;
      }
      if (state.n >= LIMIT) { finish(state, 'repeat', state.trace.at(-1)?.reason); return null; }
      state.n++;
      t.retryChecked = true;
      Object.assign(r, { retry: 'running', background: true, retryAttempt: state.n, retryLimit: LIMIT });
      refresh();
      await pause(state.trace.at(-1)?.reason === 'connection' ? 1500 : GAP_MS, state.host);
      // 间隔内可能已切换聊天、停止本轮或关闭重试。发出前再核对同一轮。
      if (interrupted()) { finish(state, 'interrupted'); return null; }
      const mark = { label: 'retry', why: '' };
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
        const seen = observe(state);
        let j = null, reason = '';
        try { j = JSON.parse(await res.clone().text()); } catch { if (res === first) return res; reason = 'connection'; }
        if (j && pick(j, seen)) reason = verdict(state.job.t, seen);
        // 已经在重试时，报错和空回复也算没成，接着试。首次则照常交给酒馆提示。
        if (state.n && !reason) reason = !j || j.error ? 'connection' : seen.text.trim() || seen.tool ? '' : 'empty';
        if (!reason) {
          if (state.n) received(state, j, HeminiResponse.finishReason(seen.finish || j.stop_reason,
            j.choices?.[0]?.native_finish_reason || j.candidates?.[0]?.finishReason));
          return res;
        }
        if (reason !== 'connection' && reason !== 'empty') kept = res;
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
        const seen = observe(state);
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
              if (go || seen.text) held.push(frame);
              else if (!state.n || seen.thinking) put(frame);
            }
            if (!go && seen.text) go = !undecided(seen.text);
            // 只有真正的 SSE 结束事件才是终点。中间的 stop 后面还可能有续传、用量或正文。
            if (seen.done && !go) {
              reader.cancel().catch(() => {});
              break;
            }
            if (go) {
              const pipe = pass();
              if (state.n) received(state, usage, seen.finish, pipe);
              return;
            }
          }
        } catch (error) { if (done) return; broke = error; }
        if (state.host?.aborted) { finish(state, 'interrupted'); throw broke || new W.DOMException('Aborted', 'AbortError'); }
        if (broke && !state.n) { for (const x of held) put(x); throw broke; }
        const reason = broke ? 'connection' : verdict(t, seen) ||
          (state.n && seen.empty(seen.text) ? 'empty' : '');
        if (!reason) {
          if (state.n) received(state, usage, seen.finish);
          break;
        }
        if (!broke && (!kept || reason !== 'empty')) kept = held.concat(rest.length ? [rest] : []);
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
