// 静默重试。正文请求的回包先在这里过一眼，整条是道歉或拒答就用同一份内容重发，酒馆只会收到最后那次。
// 还没有任何字进入聊天，所以不影响变量、候选和存档，也不挑模型、卡片和生成方式。
// 正常工具流仍按增量放行。已要求正文工具却只收到文字时，等结束码确认后再决定是否补发。
const heminiWire = (() => {
  // 每个玩家回合从第一次实际发包开始计时。只关注正文增长，心跳与思考帧不续时。
  const firstMs = 180000, idleMs = 75000;
  const clocks = new WeakMap();
  const deadline = t => t.replyDeadline ??= Date.now() + firstMs;
  function progress(t, text) {
    const clock=clocks.get(t);
    if (clock && typeof text==='string' && text.length>clock.length && /\S/.test(text.slice(clock.length))) {
      clock.length=text.length;
      clock.grow();
    }
  }
  function timed(start, init, t) {
    const outer=init.signal;
    if (!W.AbortController || !W.TransformStream || outer?.aborted) return start(init);
    const controller=new W.AbortController(), limit=deadline(t);
    const channel=t.report.channel;
    const clock={length:0,last:null,grow() {
      if (closed) return;
      const first=clock.last==null;
      clock.last=Date.now();
      if (first && endAt==null) schedule(idleMs);
    }};
    clocks.set(t,clock);
    let timer, fail, sink, closed=false, endAt;
    const detach=()=>{
      closed=true;
      clearTimeout(timer);
      outer?.removeEventListener?.('abort',cancel);
      if (clocks.get(t)===clock) clocks.delete(t);
    };
    function close(error) {
      if (closed) return;
      detach();
      if (!sink) fail(error);
      else if (error) sink.error(error);
      else sink.terminate();
      controller.abort(error);
    }
    function cancel() { close(outer.reason || new W.DOMException('Aborted','AbortError')); }
    function schedule(ms) { clearTimeout(timer); timer=setTimeout(check,ms); }
    function check() {
      if (closed) return;
      const now=Date.now();
      const left=(endAt ?? (clock.last==null ? limit : clock.last+idleMs))-now;
      if (left>0) { schedule(left); return; }
      if (endAt!=null) { close(); return; }
      const partial=clock.last!=null;
      t.retryChecked=true;
      t.result.failed=true;
      t.result.waitTimeout=partial ? 'idle' : 'first';
      if (channel) channel.incomplete=true;
      if (init.hemini?.label==='retry') init.hemini.why='timeout';
      t.report.notes?.push(partial ? '正文停止增长 75 秒，已保留收到的部分。' : '本轮等待正文已满 ' + firstMs / 1000 + ' 秒，已结束请求。');
      // 部分正文要走完宿主原有的收尾和保存流程。
      close(partial ? null : new W.DOMException('等待正文超时','TimeoutError'));
    }
    const timeout=new Promise((_,reject)=>{ fail=reject; });
    outer?.addEventListener?.('abort',cancel,{once:true});
    check();
    if (closed) return timeout;
    let raw;
    try { raw=start({...init,signal:controller.signal}); }
    catch (e) { detach(); throw e; }
    return Promise.race([raw,timeout]).then(res=>{
      if (closed) throw controller.signal.reason;
      if (!res.body?.pipeTo) { detach(); return res; }
      const dec=new TextDecoder();
      let tail='',doneSeen=false;
      function endFrame(line) {
        if (doneSeen || !line.startsWith('data:')) return;
        const data=line.slice(5).trim();
        if (data==='[DONE]') {
          doneSeen=true; endAt=Date.now()+350; schedule(350);
          return;
        }
        if (endAt==null && !/"(?:finish_reason|finishReason)"\s*:\s*"(?:STOP|tool_calls|end_turn)"/i.test(data)) return;
        let j;
        try { j=JSON.parse(data); } catch { return; }
        const c=j?.choices?.[0], g=j?.candidates?.[0];
        if (!c && !g) return;
        const ended=/^(?:stop|tool_calls|end_turn)$/i.test(c?.finish_reason || g?.finishReason);
        // 网关续传可能在中间给一次结束码。后续有内容时恢复原有等待，尾随用量和空帧不续时。
        if (ended && endAt==null) { endAt=Date.now()+5000; schedule(5000); }
        else if (endAt!=null && !ended && (c?.delta?.content || c?.delta?.tool_calls?.length || g?.content?.parts?.length)) {
          endAt=null;
          schedule(clock.last==null ? Math.max(1,limit-Date.now()) : idleMs);
        }
      }
      const stream=new W.TransformStream({
        start(c) { sink=c; },
        transform(bytes,c) {
          c.enqueue(bytes);
          if (!res.ok || doneSeen) return;
          // 识别已经完整的结束帧，只保留短行的分段，不拷贝整份响应。
          const lines=(tail+dec.decode(bytes,{stream:true})).split('\n');
          const rest=lines.pop();
          tail=rest.length>16384 ? ' ' : rest;
          for (const line of lines) endFrame(line);
        },
      });
      res.body.pipeTo(stream.writable).then(detach,detach);
      return new W.Response(stream.readable,{status:res.status,statusText:res.statusText,headers:res.headers});
    },err=>{ detach(); throw err; });
  }
  // 外壳属于酒馆页面，换预设后清空入口，只剩原样转交。
  const hook = { see: null, take: null, identify: null, timed };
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
      ' const send = (a, b, turn) => { const start = opts => opts === undefined ? original.call(self, a) : original.call(self, a, opts);' +
      ' const p = turn && hook.timed ? hook.timed(start,b,turn) : start(b);' +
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
    hook.timed = hook.see = hook.take = hook.identify = active.link.hook = null;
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
  return { hook, ready, deadline, progress, firstMs, ensure, reconnectTauri, endpoint: '/api/backends/chat-completions/generate' };
})();

const heminiGuard = (() => {
  // 最多重试 5 次。从第一包算起共享等待正文的时间，正常出字时不限制总时长。
  const LIMIT = 5, GAP_MS = 300, HOLD = 6000;
  const live = new Set();
  let waiting = null, byTurn = new WeakMap();

  // 只取能看见的正文。别的工具、图片、报错和多候选一律放行。
  function pick(j, state) {
    if (!j || typeof j !== 'object') return false;
    if (j.error || j.detail || Array.isArray(j.choices) && j.choices.length > 1 || Array.isArray(j.candidates) && j.candidates.length > 1) return false;
    const c = j.choices?.[0];
    if (c?.finish_reason) state.finish = String(c.finish_reason);
    if (c?.native_finish_reason || j.candidates?.[0]?.finishReason || j.stop_reason)
      state.native = c?.native_finish_reason || j.candidates?.[0]?.finishReason || j.stop_reason;
    const part = c?.delta || c?.message;
    state.thinking = !!(part?.reasoning_content || part?.reasoning || j.delta?.thinking || j.candidates?.[0]?.content?.parts?.some(p => p?.thought));
    if (c?.index > 0 || part?.images?.length || part?.refusal || part?.function_call || part?.audio) return false;
    // 原生工具交给宿主解包。重试时也要记下工具，避免误判为空回复再发一次。
    const native = j.responseContent?.parts ?? j.candidates?.[0]?.content?.parts ?? j.content;
    if ((Array.isArray(native) && native.some(p => p?.functionCall || p?.type === 'tool_use')) ||
        j.content_block?.type === 'tool_use' || j.delta?.partial_json != null) {
      state.tool = true;
      return false;
    }
    if (typeof part?.content === 'string') state.text += part.content;
    else if (Array.isArray(part?.content)) for (const x of part.content) { if (typeof x?.text === 'string') state.text += x.text; else if (x?.type !== 'thinking') return false; }
    for (const call of part?.tool_calls || []) {
      state.tool = true;
      if (call.index > 0 || call.function?.name && call.function.name !== 'hemini_reply') return false;
      if (typeof call.function?.arguments === 'string') state.args += call.function.arguments;
    }
    for (const p of j.candidates?.[0]?.content?.parts || []) {
      if (typeof p?.text === 'string') { if (!p.thought) state.text += p.text; }
      else if (p && Object.keys(p).some(k => !/^thought/.test(k))) return false;
    }
    if (typeof j.delta?.text === 'string') state.text += j.delta.text;
    if (typeof j.content_block?.text === 'string') state.text += j.content_block.text;
    if (Array.isArray(j.content)) for (const x of j.content) { if (typeof x?.text === 'string') state.text += x.text; else if (x?.type !== 'thinking' && x?.type !== 'redacted_thinking') return false; }
    return true;
  }
  function story(state) {
    // 工具参数里可能先来别的字段，也可能嵌着同名字段。和正文通道共用一个读取器，边收边读。
    if (!state.args || !HeminiToolBody) return state.text;
    state.reader ||= HeminiToolBody.reader();
    return state.text + (state.reader.read(state.args) || '');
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

  // 本轮正文的发包参数刚组装好。紧接着发出的同类请求就是它，超时未发就作废。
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
    if (!job || job.t.result?.stopped || Date.now() - job.at > 15000 || typeof init.body !== 'string' ||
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
    const until=heminiWire.deadline(job.t);
    const first = await send(input, init, job.t);
    if (!first.ok || !first.body || runtimeDisposed) return first;
    const state = { job, n: 0, trace: [], until, toolActive, off: false,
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
    const reason = verdict(state.job.t, seen);
    if (reason) return state.job.toolsOnly && !state.repairing ? '' : reason;
    if (!state.toolActive || seen.tool || !seen.text.trim()) return '';
    const end = HeminiResponse.finishReason(seen.finish, seen.native);
    return /^(stop|end_turn)$/i.test(end) ? 'missingTool' : '';
  }
  // 返回下一次的回包。次数、时间用完或玩家点停时返回空，交还手里那条原回复。
  async function again(state, input, init, send, streaming) {
    const { t, enabled, refresh } = state.job, r = t.report;
    for (;;) {
      const repair = state.trace.at(-1)?.reason === 'missingTool';
      if (state.host?.aborted || state.off || !enabled() || (state.toolActive && !state.toolActive())) {
        finish(state, 'interrupted'); return null;
      }
      if (state.repairing) {
        r.channel.missingTool = true;
        finish(state, 'failed', state.trace.at(-1)?.reason);
        return null;
      }
      if (state.n >= LIMIT) { finish(state, 'repeat', state.trace.at(-1)?.reason); return null; }
      if (t.result?.waitTimeout || Date.now() >= state.until) { finish(state, 'budget', 'budget'); return null; }
      state.n++;
      t.retryChecked = true;
      Object.assign(r, { retry: 'running', background: true, retryAttempt: state.n, retryLimit: LIMIT });
      refresh();
      await pause(state.trace.at(-1)?.reason === 'connection' ? 1500 : GAP_MS, state.host);
      if (state.host?.aborted || state.off || Date.now() >= state.until) continue;
      if (repair) {
        if (!state.toolActive()) { finish(state, 'interrupted'); return null; }
        state.repairing = true;
        r.notes.push('本轮只收到普通文字，已保留工具定义并补发一次。');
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
        const seen = { text: '', args: '', tool: false };
        let j = null, reason = '';
        try { j = JSON.parse(await res.clone().text()); } catch { if (res === first) return res; reason = 'connection'; }
        if (j && pick(j, seen)) reason = checkResult(state, seen);
        // 已经在重试时，报错和空回复也算没成，接着试。首次则照常交给酒馆提示。
        if (state.n && !reason) reason = !j || j.error ? 'connection' : seen.text.trim() || seen.tool ? '' : 'empty';
        if (!reason) {
          if (state.n) received(state, j, HeminiResponse.finishReason(seen.finish || j.stop_reason,
            j.choices?.[0]?.native_finish_reason || j.candidates?.[0]?.finishReason));
          return res;
        }
        if (!state.repairing && reason !== 'connection' && reason !== 'empty') kept = res;
        note(state, reason, j, seen.finish);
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
        const seen = { text: '', args: '', tool: false };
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
              if (data && data !== '[DONE]' && !go) {
                let j;
                try { j = JSON.parse(data); } catch { go = true; }
                if (state.n && (!j || j.error)) throw Error('重试回包无法读取');
                if (j?.usage || j?.usageMetadata) usage = j;
                if (j && !pick(j, seen)) go = true;
              }
              // 还没有正文的帧先交给酒馆，思考过程照常实时显示。重发时只补思考，不重复开场帧。
              if (go || seen.text || seen.tool) held.push(frame);
              else if (!state.n || seen.thinking) put(frame);
            }
            // 工具可能晚于文字到达，只有完全没有工具的文字响应才等到结尾。
            if (!go && (seen.tool || (seen.text && !state.toolActive)))
              go = state.job.toolsOnly || !undecided(story(seen), t.report.channel?.path === 'pending');
            if (go) {
              const pipe = pass();
              if (state.n) received(state, usage, seen.finish, pipe);
              return;
            }
          }
        } catch (error) { if (done) return; broke = error; }
        if (state.host?.aborted) { finish(state, 'interrupted'); throw broke || new W.DOMException('Aborted', 'AbortError'); }
        if (broke && !state.n) { for (const x of held) put(x); throw broke; }
        const reason = broke ? 'connection' : checkResult(state, seen) || (state.n && !story(seen).trim() ? 'empty' : '');
        if (!reason) {
          if (state.n) received(state, usage, seen.finish);
          break;
        }
        if (!state.repairing && !broke && reason !== 'empty') kept = held.concat(rest.length ? [rest] : []);
        note(state, reason, usage, seen.finish);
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
