// 仅在一条新发言收到完整、独立的模板式短答后，走酒馆的同楼重抽。
// 不持有请求副本，不接管 fetch，不直接改聊天、候选或正文。
function createApologyRetry({ read, active, ctxNow, refresh }) {
  // PG 流式请求可能先返回一段没有文字的数据。每次限制首帧和首字，另设共享预算，空数据不续期。
  const delay = 350, firstTextMs = 12000, pgSilentMs = 20000, pgFirstTextMs = 40000, pgBudgetMs = 120000;
  const spent = new WeakSet();
  let pending, job;

  function route(ctx) {
    const s = ctx.chatCompletionSettings;
    return heminiStamp(JSON.stringify([ctx.mainApi, s.preset_settings_openai, s.chat_completion_source,
      ctx.getChatCompletionModel?.(s), s.reverse_proxy, s.custom_url, s.stream_openai]));
  }
  function armed(t, ctx) {
    if (t.type !== 'normal' || !(t.allowSwipe || t.pgStateOnly) || t.automatic || !t.report.trusted || !read().enabled ||
        t.floor < 0 || !ctx.chat[t.floor]?.is_user || spent.has(ctx.chat[t.floor])) return;
    try {
      t.retrySource = { user: ctx.chat[t.floor], route: route(ctx), pg: t.pg, limit: t.pg ? 2 : 1,
        stamps: [], reports: [t.report] };
    } catch { /* 老版本缺少必要信息时，只显示原回复。 */ }
  }

  const short = t => t.result.apologyOnly || (t.pg && t.result.pgNotice);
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
    return s.pg === t.pg && index < s.limit && read().enabled && t.ticket === read().ticket && t === active() &&
      t.report.trusted && (t.allowSwipe || t.pgStateOnly && (channel.form || filtered || Array.isArray(m?.variables))) &&
      short(t) && o.rendered && o.ended && !o.stopped && !o.conflict && !o.failed && !o.tool &&
      !o.malformed.length && !o.suspectedLoss && !o.recoveredChars && !channel.external && !channel.incomplete &&
      (filtered || ['unknown', 'stop'].includes(completion)) &&
      reasons.every(r => !r || /^(stop|end_turn)$/i.test(r) || (ownReply && /^(tool_calls|tool_use)$/i.test(r)) ||
        (filtered && /^content_filter$/i.test(r))) &&
      !extra?.refusal && !extra?.blocked && !m?.refusal &&
      !user?.mes?.includes(t.pg ? m?.mes?.replace(/<StatusPlaceHolderImpl\s*\/>\s*$/i, '').trim() : m?.mes) &&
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

  function cancelPending() {
    if (!pending) return;
    clearTimeout(pending.timer);
    if (pending.turn.retrySource.stamps.length) mark(pending.turn.retrySource, 'interrupted');
    pending = null;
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
  }
  function cancel() {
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
    cancelPending();
    if (!job) return;
    if (event === 'MESSAGE_SWIPED' && !job.swiped && id === job.origin.floor + 1 && sameSwipe(job, ctxNow())) {
      job.swiped = true;
    } else finish(job, 'interrupted');
  }
  function started(req, ctx) {
    cancelPending();
    if (!job) return;
    if (job.swiped && !job.ticket && req.type === 'swipe' && req.ticket === job.origin.ticket + 1 && sameSwipe(job, ctx)) {
      job.ticket = req.ticket;
    } else finish(job, 'interrupted');
  }
  function bound(t, ctx) {
    if (job && t.ticket === job.ticket && t.type === 'swipe' && sameSwipe(job, ctx)) {
      job.turn = t;
      job.buffered = t.report.channel?.path === 'pending';
      job.origin.retrySource.reports.push(t.report);
      mark(job.origin.retrySource, 'running');
      t.automatic = true;
    } else {
      if (job) finish(job, 'interrupted');
      armed(t, ctx);
    }
  }
  function progress(t, text) {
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
    // 只限真正接管且已有回传的工具正文。普通 PG 及中途让给其他工具的请求仍用原上限。
    const channel = j.turn?.report.channel;
    if (allowBuffered && j.buffered && channel?.path === 'pending' && channel.frames > 0) return;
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
        return;
      }
      // 两次重试共享首字预算。首轮原始生成不计时，已开始输出的正文不截断。
      if (s.deadline == null) s.deadline = now + pgBudgetMs;
      const remaining = Math.min(pgBudgetMs, s.deadline - now);
      if (remaining < pgSilentMs) { mark(s, 'budget'); return; }
      spent.add(s.user);
      s.stamps.push(t.replyStamp);
      j = job = { origin: t, swiped: false, receiving: false };
      mark(s, 'running');
      const limit = t.pgStream ? pgFirstTextMs : firstTextMs;
      j.timer = setTimeout(() => timeout(j, limit, t.pgStream), limit);
      if (t.pgStream) {
        j.silent = setTimeout(() => timeout(j, pgSilentMs), pgSilentMs);
        // 与 20 / 40 秒计时一起开始，不按空帧重置，也不接管玩家手动生成的时限。
        j.toolTimer = setTimeout(() => timeout(j, remaining), remaining);
      }
      await c.swipe.to(null, 'right', { message: t.reply, forceDuration: 0 });
      if (job !== j) return;
      const next = j.turn, result = next?.result;
      if (next && short(next)) {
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
    if (t.retryChecked || !t.retrySource || !t.result.ended || !t.result.rendered || !short(t)) return;
    t.retryChecked = true;
    if (job || pending || !read().enabled || t.ticket !== read().ticket) return;
    const p = pending = { turn: t, at: Date.now() };
    p.timer = setTimeout(() => launch(p), delay);
  }
  return { review, started, bound, progress, cancel, cancelPending, invalidate };
}
