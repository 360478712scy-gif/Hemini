// 仅处理完整、独立的服务提示。PG 还可识别纯拒答说明与手动重新生成。
// PG 工具流在入楼前静默处理，其余路径保留原生同楼重抽。不接管全局网络接口，不直接改聊天。
function createApologyRetry({ read, active, ctxNow, refresh }) {
  // PG 流式请求可能先返回一段没有文字的数据。每次限制首帧和首字，另设共享预算，空数据不续期。
  const delay = 350, firstTextMs = 12000, pgSilentMs = 20000, pgFirstTextMs = 40000, pgBudgetMs = heminiWire.firstMs || 150000;
  const spent = new WeakSet();
  const quiet=createRetryStream(), view=createRetryView(ctxNow);
  let pending, job, abortBackground;

  function route(ctx) {
    const s = ctx.chatCompletionSettings;
    return heminiStamp(JSON.stringify([ctx.mainApi, s.preset_settings_openai, s.chat_completion_source,
      ctx.getChatCompletionModel?.(s), s.reverse_proxy, s.custom_url, s.stream_openai]));
  }
  function armed(t, ctx) {
    // 酒馆重新生成时会删掉旧助手楼，保留原来的玩家消息对象。只在已回到该玩家楼时开新一组。
    // 自动重试走 swipe，不经过这个入口。切换已有候选、插件自动生成和重复渲染不能重置次数。
    const user = ctx.chat[t.floor];
    const fresh = t.pg && t.type === 'regenerate' && t.floor === ctx.chat.length - 1;
    if ((!fresh && t.type !== 'normal') || !(t.allowSwipe || t.pgStateOnly || (t.pgDisplayOnly && t.pgStream && t.report.channel?.path==='pending')) || t.automatic || !t.report.trusted ||
        !read().enabled || t.floor < 0 || !user?.is_user || (!fresh && spent.has(user))) return;
    try {
      t.retrySource = { user, route: route(ctx), pg: t.pg, limit: heminiGuard.limit,
        stamps: [], reports: [t.report] };
      if (fresh) spent.delete(user);
      // 回包已经由 reply-guard 把关时，不再叠一层工具流重试。
      if (!t.guarded && t.pgStream && t.report.channel?.path==='pending' && typeof ctx.getRequestHeaders==='function' &&
          typeof W.fetch==='function' && W.TextDecoder && W.AbortController && W.URL &&
          /^https?:$/.test(W.location?.protocol || '')) t.background=options=>background(t,options);
    } catch { /* 老版本缺少必要信息时，只显示原回复。 */ }
  }

  const serviceReply = o => o.apologyOnly || o.pgNotice || o.explanationOnly;
  const matches = (s, m) => s.stamps.every((stamp, i) => typeof m?.swipes?.[i] === 'string' &&
    heminiStamp(m.swipes[i]) === stamp);
  // 部分卡会给空结果附上玩家楼原封不动的变量。只读核对每个候选，绝不复制、恢复或改写状态。
  function unchanged(user, m, pg, index) {
    if (m.extra?.variables) return false;
    if (m.variables == null) return !m.variables_initialized?.length && !(pg && user.variables?.length);
    if (!pg || !Array.isArray(m.variables) || m.variables.length !== index + 1 ||
        !Array.isArray(user.variables) || user.extra?.variables) return false;
    const slot = user.swipe_id ?? 0, source = user.variables[slot];
    if (!source || typeof source !== 'object' || Array.isArray(source) ||
        user.variables_initialized?.[slot] !== true) return false;
    const text = JSON.stringify(source);
    if (!text || text.length > 262144) return false;
    for (let i = 0; i <= index; ++i) {
      if (m.variables_initialized?.[i] !== true || JSON.stringify(m.variables[i]) !== text) return false;
    }
    return true;
  }
  function eligible(t, ctx) {
    const m = t.reply, o = t.result, extra = m?.extra, user = ctx.chat[t.floor];
    const s = t.retrySource, index = s.stamps.length, channel = t.report.channel;
    const completion = HeminiResponse.completion(o, t.report.channel);
    const ownReply = o.upstream === 'tool' && completion === 'stop';
    const filtered = t.pg && completion === 'blocked' && o.contentFilter && !o.otherBlock &&
      (channel.path === 'text' || channel.path === 'direct');
    const reasons = [extra?.finish_reason, extra?.finishReason, extra?.stop_reason];
    return !HeminiTurnState.engineBits(m,t.stateKeys) && !HeminiTurnState.engineBits(user,t.stateKeys) &&
      s.pg === t.pg && index < s.limit && read().enabled && t.ticket === read().ticket && t === active() &&
      t.report.trusted && (t.allowSwipe || t.pgStateOnly && (channel.form || filtered || Array.isArray(m?.variables))) &&
      serviceReply(o) && o.rendered && o.ended && !o.stopped && !o.conflict && !o.failed && !o.tool &&
      !o.malformed.length && !o.suspectedLoss && !o.recoveredChars && !channel.external && !channel.incomplete &&
      (filtered || ['unknown', 'stop'].includes(completion)) &&
      reasons.every(r => !r || /^(stop|end_turn)$/i.test(r) || (ownReply && /^(tool_calls|tool_use)$/i.test(r)) ||
        (filtered && /^content_filter$/i.test(r))) &&
      !extra?.refusal && !extra?.blocked && !m?.refusal &&
      !HeminiResponse.quoted(user?.mes, m?.mes || '') &&
      !ctx.groupId && ctx.mainApi === 'openai' && ctx.onlineStatus !== 'no_connection' &&
      ctx.powerUserSettings?.auto_swipe === false && ctx.powerUserSettings?.auto_continue?.enabled === false &&
      typeof ctx.swipe?.to === 'function' && typeof ctx.stopGeneration === 'function' &&
      ctx.swipe.state?.() === 'none' && ctx.swipe.isAllowed?.() === true &&
      user === s.user && spent.has(user) === (index > 0) && route(ctx) === s.route &&
      m && m === ctx.chat.at(-1) && ctx.chat.length === t.floor + 2 && !m.is_user && !m.is_system &&
      m.swipe_id === index && m.swipes?.length === index + 1 && m.swipes[index] === m.mes &&
      heminiStamp(m.mes) === t.replyStamp && matches(s, m) && unchanged(user, m, t.pg, index) &&
      !extra?.isSmallSys && !extra?.tool_calls && !extra?.tool_invocations &&
      !extra?.image && !extra?.media?.length && extra?.swipeable !== false && extra?.overswipe_behavior == null &&
      !D.querySelector('#send_textarea')?.value?.trim() && !D.getElementById('mes_stop')?.offsetParent &&
      !D.querySelector('.mes .edit_textarea, .mes .reasoning_edit_textarea, dialog[open]') &&
      !D.activeElement?.shadowRoot?.querySelector?.('dialog[open]');
  }

  // 不重放任务事件，只在当前助手占位还属于本轮时重放相同的 PG 请求。
  // 在回包还没进入酒馆之前排除变量变动、聊天切换和后台任务。
  function canRepeat(t, c, stream, reply, signal) {
    const s=t.retrySource, user=s.user;
    if (HeminiTurnState.engineBits(user,t.stateKeys) || HeminiTurnState.engineBits(reply,t.stateKeys)) return false;
    if (t.pgDisplayOnly && (user.variables || user.extra?.variables || reply?.variables ||
        HeminiTurnState.hasRecord(t.scope.chat[t.floor-1]))) return false;
    return !signal.aborted && !stream.isStopped && !stream.isFinished && t.ticket===read().ticket &&
      read().enabled && active()===t && c && c.chat===t.scope.chat && c.streamingProcessor===stream &&
      c.chat[t.floor]===user && c.chat.at(-1)===reply && c.chat.length===t.floor+2 &&
      stream.messageId===t.floor+1 && reply && !reply.is_user && !reply.is_system && !(reply.swipe_id>0) &&
      !(reply.swipes?.length>1) && !reply.extra?.variables && !reply.extra?.media?.length &&
      (!reply.variables && !reply.variables_initialized?.length || unchanged(user,reply,true,0)) &&
      !c.groupId && c.mainApi==='openai' && c.onlineStatus!=='no_connection' &&
      c.powerUserSettings?.auto_swipe===false && c.powerUserSettings?.auto_continue?.enabled===false &&
      !D.querySelector('#send_textarea')?.value?.trim() && !D.querySelector('.mes .edit_textarea,.mes .reasoning_edit_textarea') &&
      route(c)===s.route;
  }
  async function* background(t,{source,decode,stream,signal,data,clearWait,toolName,canReplay}) {
    const s=t.retrySource, r=t.report, ch=r.channel, o=t.result;
    const reply=t.scope.chat[t.floor+1];
    let current=source, last, timer, controller, deadline, why, interrupted=false;
    const clear=()=>clearTimeout(timer);
    const stop=()=>{ interrupted=true; controller?.abort(); };
    const timed=()=>{ why='timeout'; controller?.abort(); };
    const allowed=()=>{ try { return !interrupted && !o.waitTimeout && canRepeat(t,ctxNow(),stream,reply,signal); } catch { return false; } };
    const trace=[];
    const save=(reason)=>{
      trace.push({ reason, usage:r.usage, finish:o.contentFilter?'content_filter':o.upstream });
      r.attempts=trace;
    };
    const end=(status,reason)=>{
      clear();
      r.retry=status;
      if (reason) r.retryCause=reason;
      refresh();
    };
    signal.addEventListener('abort',stop,{once:true});
    try {
      for (let n=0;n<=s.limit;n++) {
        let held, visible=false;
        try {
          for await (const frame of decode(current,n===0)) {
            if (interrupted || signal.aborted) return;
            const text=frame.text || '';
            if (!visible && !frame.toolCalls?.length && !frame.swipes?.length && !frame.state?.images?.length &&
                !frame.state?.signature && quiet.maybe(text)) {
              held=frame;
              continue;
            }
            if (text.trim() || frame.toolCalls?.length || frame.swipes?.length || frame.state?.images?.length) {
              visible=true;
              clear();
              if (abortBackground===stop) abortBackground=null;
            }
            if (!held || visible) {
              if (visible) held=null;
              yield frame;
            }
          }
        } catch (err) {
          if (signal.aborted || interrupted) return;
          if (!n || visible || held) {
            if (held) yield held;
            if (n) { save('connection'); end('failed','connection'); }
            throw err;
          }
          why=why || 'connection';
        } finally { clear(); }
        if (interrupted || signal.aborted) return;
        const reason=!visible && !why && quiet.brief(held?.text,o,ch,true);
        if (!reason) {
          if (n) {
            const failure=why || (!visible && !held ? 'empty' : '');
            save(failure || (o.contentFilter ? 'filter' : 'received'));
            end(failure ? why==='timeout'?'timeout':'failed' : (o.contentFilter||o.failed?'failed':'received'),failure);
          }
          if (held) yield held;
          else if (!visible && n && last) yield last;
          return;
        }
        const quoted=HeminiResponse.quoted(s.user.mes, held.text);
        if (n===s.limit || !allowed() || quoted || (t.pgStateOnly && !ch.form && !o.contentFilter && !reply?.variables)) {
          if (n) { save(reason); end(n===s.limit?'repeat':'interrupted',reason); }
          else { t.retryChecked=true; skipped(t,'当前楼层或输入状态不适合重试，已保留原回复'); }
          yield held;
          return;
        }
        let packet;
        try {
          if (!canReplay() || !data.stream || data.chat_completion_source!=='custom') throw Error();
          packet=JSON.stringify({...data,type:'swipe'});
        } catch {
          t.retryChecked=true;
          if (n) end('interrupted',reason);
          yield held; return;
        }
        const now=Date.now();
        deadline??=t.replyDeadline ?? now+pgBudgetMs;
        const remain=Math.min(pgBudgetMs,deadline-now);
        save(reason);
        if (remain<pgSilentMs) { end('budget','budget'); yield held; return; }
        t.retryChecked=true; spent.add(s.user);
        r.retry='running'; r.background=true; r.retryAttempt=n+1; r.retryLimit=s.limit;
        last=held;
        // 每个尝试的结束证据和计数分开保存。保留从原始发送开始的耗时。
        for (const k of ['contentFilter','otherBlock','conflict','failed','tool']) delete o[k];
        o.upstream='unknown';
        for (const k of ['filtered','external','incomplete','repaired']) delete ch[k];
        ch.path='pending'; delete r.usage;
        refresh();
        controller=new W.AbortController();
        abortBackground=stop;
        // PG 可能在整个工具结果就绪前不发送任何帧。两次重试共享绝对截止时间，入正文后撤销。
        timer=setTimeout(timed,remain);
        current=quiet.receive(ctxNow(),packet,toolName,controller.signal,
          parsed=>protocolEngine.reportUsage(data,parsed),t);
      }
    } finally {
      clear();
      if (abortBackground===stop) abortBackground=null;
      signal.removeEventListener('abort',stop);
      if (r.retry==='running') end('interrupted');
      clearWait(t);
    }
  }
  function cancelPending() {
    if (!pending) return;
    clearTimeout(pending.timer);
    if (pending.turn.retrySource.stamps.length) mark(pending.turn.retrySource, 'interrupted');
    else skipped(pending.turn, '已取消，楼层或生成状态有变化');
    pending = null;
  }
  function skipped(t, message) {
    view.clear();
    if (t.report.retry || t.report.retrySkip) return;
    t.report.retrySkip = message;
    refresh();
  }
  function clearTimers(j) {
    clearTimeout(j.silent);
    clearTimeout(j.timer);
    clearTimeout(j.toolTimer);
  }
  function mark(s, status) {
    for (const r of s.reports) {
      r.retry = status;
      r.retryAttempt = s.stamps.length;
      r.retryLimit = s.limit;
    }
    refresh();
  }
  function finish(j, status) {
    if (!j || j !== job) return;
    clearTimers(j);
    job = null;
    mark(j.origin.retrySource, status);
    if (status !== 'pending') view.update(j.turn?.reply ? j.turn : j.origin);
  }
  function cancel() {
    abortBackground?.();
    view.clear();
    cancelPending();
    finish(job, 'interrupted');
  }

  // 只有同一消息进入原生右滑流程、随后出现唯一一次 swipe 生成，才取得等待计时权。
  function sameSwipe(j, ctx) {
    const t = j.origin, m = t.reply;
    return ctx?.chat === t.scope.chat && ctx.chat.at(-1) === m && ctx.chat[t.floor] === t.retrySource.user &&
      ctx.swipe?.state?.() === 'swiping' && m.swipe_id === t.retrySource.stamps.length && matches(t.retrySource, m);
  }
  function invalidate(event, id) {
    abortBackground?.();
    cancelPending();
    if (!job) { view.clear(); return; }
    if (event === 'MESSAGE_SWIPED' && !job.swiped && id === job.origin.floor + 1 && sameSwipe(job, ctxNow())) {
      job.swiped = true;
    } else finish(job, 'interrupted');
  }
  function started(req, ctx) {
    abortBackground?.();
    cancelPending();
    // GENERATION_STARTED 先于酒馆移除旧楼。等 MESSAGE_DELETED 再撤诊断，避免旧提示闪回。
    if (!job) { if (req.type!=='regenerate' && req.type!=='quiet') view.clear(); return; }
    if (job.swiped && !job.ticket && req.type === 'swipe' && req.ticket === job.origin.ticket + 1 && sameSwipe(job, ctx)) {
      job.ticket = req.ticket;
    } else finish(job, 'interrupted');
  }
  function bound(t, ctx) {
    if (job && t.ticket === job.ticket && t.type === 'swipe' && sameSwipe(job, ctx)) {
      job.turn = t;
      t.replyDeadline = job.origin.retrySource.deadline;
      job.buffered = t.report.channel?.path === 'pending';
      job.origin.retrySource.reports.push(t.report);
      t.report.retryFirst=job.origin.retrySource.first;
      mark(job.origin.retrySource, 'running');
      t.automatic = true;
    } else {
      if (job) finish(job, 'interrupted');
      armed(t, ctx);
    }
  }
  function progress(t, text) {
    if (typeof text==='string' && text.trim() && (t.retrySource || job?.turn===t) && !t.paintDone) {
      // 首轮工具流已在入楼前分流，常规长文不逐帧重扫全文。
      const possible=quiet.maybe(text);
      const item=possible && HeminiResponse.inspect(text,t.expected);
      view.beforePaint(t,read().enabled && !!item && !!serviceReply(item));
      if (!possible) t.paintDone=true;
    }
    if (!job || job.receiving || job.turn !== t) return;
    if (text !== undefined && !text.trim()) {
      if (job.silent != null && t.pgStream && !t.result.stopped && !t.result.ended) {
        clearTimeout(job.silent);
        job.silent = null;
      }
      return;
    }
    job.receiving = true;
    clearTimers(job);
  }
  function timeout(j, ms, allowBuffered = false) {
    if (j !== job || j.receiving) return;
    // 已接管的工具正文可能只在结束时一次返回。普通 PG 和外部工具仍走原上限。
    const channel = j.turn?.report.channel;
    if (allowBuffered && j.buffered && channel?.path === 'pending') return;
    try {
      const c = ctxNow(), t = j.turn;
      // stopGeneration 是宿主级接口。换聊天、新任务、进入编辑或已经收到文字，均不可代替用户点停。
      if (!t || t !== active() || j !== job || j.ticket !== read().ticket || !sameSwipe(j, c) ||
          t.result.ended || t.result.received || t.result.stopped || !D.getElementById('mes_stop')?.offsetParent) {
        finish(j, 'interrupted'); return;
      }
      t.result.retryTimeout = true;
      for (const r of j.origin.retrySource.reports) r.retryWait = Math.ceil(ms / 1000);
      finish(j, 'timeout');
      c.stopGeneration();
    } catch { finish(j, 'interrupted'); }
  }
  async function launch(p) {
    if (p !== pending) return;
    pending = null;
    const t = p.turn, s = t.retrySource;
    let j;
    try {
      const c = ctxNow(), now = Date.now();
      if (job || now - p.at > 1800 || !c || !eligible(t, c)) {
        if (s.stamps.length) mark(s, 'interrupted');
        else skipped(t, now - p.at > 1800 ? '等待过久，已取消' : '酒馆暂时无法安全切换候选，保留原回复');
        return;
      }
      // 首次发送和同轮重试共用首字预算。正常增长的正文继续接收。
      if (s.deadline == null) s.deadline = t.replyDeadline ?? now + pgBudgetMs;
      const remaining = Math.min(pgBudgetMs, s.deadline - now);
      if (remaining < pgSilentMs) { mark(s, 'budget'); t.report.retryCause='budget'; view.update(t); return; }
      s.first ??= view.reason(t.result);
      t.report.retryFirst=s.first;
      spent.add(s.user);
      s.stamps.push(t.replyStamp);
      j = job = { origin: t, swiped: false, receiving: false };
      mark(s, 'running');
      const limit = t.pgStream ? pgFirstTextMs : firstTextMs;
      j.timer = setTimeout(() => timeout(j, limit, t.pgStream), limit);
      if (t.pgStream) {
        j.silent = setTimeout(() => timeout(j, pgSilentMs, true), pgSilentMs);
        // 与 20 / 40 秒计时一起开始，不按空帧重置，也不接管玩家手动生成的时限。
        j.toolTimer = setTimeout(() => timeout(j, remaining), remaining);
      }
      await c.swipe.to(null, 'right', { message: t.reply, forceDuration: 0 });
      if (job !== j) return;
      const next = j.turn, result = next?.result;
      if (next && serviceReply(next.result)) {
        // 必须等酒馆完成本次右滑并退出 swiping，下一次才重新检查楼层、变量和用户操作。
        if (s.stamps.length < s.limit && next === active() && next.reply === t.reply &&
            next.ticket === read().ticket && read().enabled && result.ended && result.rendered) {
          finish(j, 'pending');
          next.retrySource = s;
          review(next);
        } else finish(j, 'repeat');
      } else finish(j, result?.bodyPresent && !result.failed && result.upstream !== 'blocked' ? 'received' : 'failed');
    } catch {
      if (j) finish(j, 'failed');
      else if (s.stamps.length) mark(s, 'interrupted');
    }
  }
  function review(t) {
    if (job?.turn === t && t.result.received) progress(t);
    if (t.result.received && (t.retrySource || job?.turn===t || t.report.background)) {
      view.update(t, !t.report.background && !t.report.retrySkip &&
        (!t.retryChecked || pending?.turn===t || job?.turn===t) && read().enabled);
    }
    if (t.retryChecked || !t.result.ended || !t.result.rendered || !serviceReply(t.result)) return;
    if (!t.retrySource) {
      if (!t.automatic) skipped(t, !read().enabled ? '本轮未开启' : t.type === 'swipe' ? '手动切换候选时不自动重试' :
        '本轮不满足自动重试条件，保留原回复');
      return;
    }
    t.retryChecked = true;
    if (job || pending || !read().enabled || t.ticket !== read().ticket) {
      skipped(t, '设置或生成任务已变化，保留原回复');
      return;
    }
    const p = pending = { turn: t, at: Date.now() };
    p.timer = setTimeout(() => launch(p), delay);
  }
  return { review, started, bound, progress, cancel, cancelPending, invalidate };
}
