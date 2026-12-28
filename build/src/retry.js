// 仅处理完整、独立的服务提示。PG 还可识别纯拒答说明与手动重新生成。
// 酒馆已经显示回复后，只在确认原消息及状态都没变时使用原生同楼重抽。
function createApologyRetry({ read, active, ctxNow, refresh }) {
  // 让酒馆先完成上一轮收尾。等待回包期间不按时间点停。
  const delay = 350;
  const spent = new WeakSet();
  const quiet=createRetryStream(), view=createRetryView(ctxNow);
  let pending, job;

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
    if ((!fresh && t.type !== 'normal') || !(t.allowSwipe || t.pgStateOnly) || t.automatic || !t.report.trusted ||
        !read().enabled || t.floor < 0 || !user?.is_user || (!fresh && spent.has(user))) return;
    try {
      t.retrySource = { user, route: route(ctx), pg: t.pg, limit: heminiGuard.limit,
        stamps: [], reports: [t.report] };
      if (fresh) spent.delete(user);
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
    const s = t.retrySource, index = s.stamps.length;
    const completion = o.upstream;
    const filtered = t.pg && completion === 'blocked' && o.contentFilter && !o.otherBlock;
    const reasons = [extra?.finish_reason, extra?.finishReason, extra?.stop_reason];
    return !HeminiTurnState.engineBits(m,t.stateKeys) && !HeminiTurnState.engineBits(user,t.stateKeys) &&
      s.pg === t.pg && index < s.limit && read().enabled && t.ticket === read().ticket && t === active() &&
      t.report.trusted && (t.allowSwipe || t.pgStateOnly && (filtered || Array.isArray(m?.variables))) &&
      serviceReply(o) && o.rendered && o.ended && !o.stopped && !o.conflict && !o.failed && !o.tool &&
      !o.malformed.length && !o.suspectedLoss && !o.recoveredChars &&
      (filtered || ['unknown', 'stop'].includes(completion)) &&
      reasons.every(r => !r || /^(stop|end_turn)$/i.test(r) ||
        (filtered && /^content_filter$/i.test(r))) &&
      !extra?.refusal && !extra?.blocked && !m?.refusal &&
      !HeminiResponse.quoted(user?.mes, m?.mes || '') &&
      !ctx.groupId && ctx.mainApi === 'openai' && ctx.onlineStatus !== 'no_connection' &&
      ctx.powerUserSettings?.auto_swipe === false && ctx.powerUserSettings?.auto_continue?.enabled === false &&
      typeof ctx.swipe?.to === 'function' &&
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
    else skipped(pending.turn, '已取消，楼层或生成状态有变化');
    pending = null;
  }
  function skipped(t, message) {
    if (t.report.retry || t.report.retrySkip) return;
    view.clear();
    t.report.retrySkip = message;
    view.update(t);
    refresh();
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
    job = null;
    mark(j.origin.retrySource, status);
    if (status !== 'pending') view.update(j.turn?.reply ? j.turn : j.origin);
  }
  function cancel() {
    view.clear();
    cancelPending();
    finish(job, 'interrupted');
  }

  // 只认领同一消息的原生右滑生成，手动切楼或切换聊天时结束原重试。
  function sameSwipe(j, ctx) {
    const t = j.origin, m = t.reply;
    return ctx?.chat === t.scope.chat && ctx.chat.at(-1) === m && ctx.chat[t.floor] === t.retrySource.user &&
      ctx.swipe?.state?.() === 'swiping' && m.swipe_id === t.retrySource.stamps.length && matches(t.retrySource, m);
  }
  function invalidate(event, id) {
    cancelPending();
    if (!job) { view.clear(); return; }
    if (event === 'MESSAGE_SWIPED' && !job.swiped && id === job.origin.floor + 1 && sameSwipe(job, ctxNow())) {
      job.swiped = true;
    } else finish(job, 'interrupted');
  }
  function started(req, ctx) {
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
      const possible=quiet.maybe(text);
      const item=possible && HeminiResponse.inspect(text,t.expected);
      view.beforePaint(t,read().enabled && !!item && !!serviceReply(item));
      if (!possible) t.paintDone=true;
    }
  }
  async function launch(p) {
    if (p !== pending) return;
    pending = null;
    const t = p.turn, s = t.retrySource;
    let j;
    try {
      const c = ctxNow();
      if (job || !c || !eligible(t, c)) {
        if (s.stamps.length) mark(s, 'interrupted');
        else skipped(t, '酒馆暂时无法安全切换候选，保留原回复');
        return;
      }
      s.first ??= view.reason(t.result);
      t.report.retryFirst=s.first;
      spent.add(s.user);
      s.stamps.push(t.replyStamp);
      j = job = { origin: t, swiped: false };
      mark(s, 'running');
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
    if (t.result.received && (t.retrySource || job?.turn===t || t.report.background || t.result.ended)) {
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
    const p = pending = { turn: t };
    p.timer = setTimeout(() => launch(p), delay);
  }
  return { review, started, bound, progress, cancel, cancelPending, invalidate };
}
