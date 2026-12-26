// 已入楼的残篇交给酒馆续写。来不及入楼的片段仅在本楼旁显示，玩家可以放进原生编辑框。
function createStreamRecovery(ctxNow, current) {
  const streams = new WeakMap();
  let mounted, waiting;
  function clearWait(t) {
    if (!waiting || (t && waiting.turn !== t)) return;
    const old = waiting;
    waiting = null;
    clearTimeout(old.timer);
    old.signal?.removeEventListener?.('abort', old.abort);
    old.node.remove();
  }
  // 仅在本楼旁显示实际接收次数与经过时间。没有预计百分比，也不向消息或存档写入占位文。
  function wait(t, ctx) {
    const s = ctx?.streamingProcessor, status = t.report.channel;
    if (!s || streams.get(s) !== t.report.id || !status.frames || t.result.stopped || t.result.ended ||
        s.abortController?.signal?.aborted || t.scope.chat !== ctx.chat || s.messageId !== ctx.chat.length - 1 ||
        s.messageId <= t.floor || ctx.chat[s.messageId]?.is_user) return;
    if (waiting?.turn === t && waiting.node.isConnected) { waiting.tick(); return; }
    clearWait();
    const anchor = D.querySelector('#chat .mes[mesid="' + s.messageId + '"] > .mes_block > .mes_text');
    if (!anchor?.isConnected || anchor.parentElement?.querySelector('.edit_textarea')) return;
    const node = D.createElement('aside'), title = D.createElement('span'), count = D.createElement('span');
    const hint = D.createElement('small');
    node.setAttribute('data-hemini-wait', '');
    node.setAttribute('role', 'status');
    node.style.cssText = 'display:flex;flex-wrap:wrap;align-items:baseline;gap:.3em 1em;margin:.5em 0 1em;padding:.7em 1em;border-inline-start:2px solid color-mix(in srgb,currentColor 36%,transparent);font-size:.92em;line-height:1.55;color:inherit;background:color-mix(in srgb,currentColor 4%,transparent);pointer-events:none';
    title.style.fontWeight = '600';
    title.textContent = '等待正文';
    count.style.cssText = 'font-variant-numeric:tabular-nums;opacity:.8';
    count.setAttribute('aria-live', 'off');
    hint.style.cssText = 'flex-basis:100%;opacity:.78;font-size:.9em';
    hint.textContent = '已连接，暂时还没有正文。';
    node.append(title, count, hint);
    anchor.before(node);
    const state = waiting = { node, turn: t, signal: s.abortController?.signal, abort: () => clearWait(t) };
    state.signal?.addEventListener?.('abort', state.abort, { once: true });
    state.tick = () => {
      if (state !== waiting) return;
      if (!node.isConnected || status.path !== 'pending' || t.result.stopped || t.result.ended ||
          t.result.firstTextMs != null || s.isStopped || s.isFinished || state.signal?.aborted) return clearWait(t);
      const seconds = Math.max(0, Math.floor((Date.now() - t.at) / 1000));
      const pad = n => String(n).padStart(2, '0');
      const retry = t.report.retry === 'running' && t.report.retryAttempt;
      const label = retry ? '正在重试（第 ' + retry + ' 次）' : '等待正文';
      const detail = status.waitingFor === 'body' ? '正在接收工具参数，正文还没开始。' :
        status.waitingFor === 'reasoning' ? '已收到模型的思考数据，正文还没开始。' : '已连接，暂时还没有正文。';
      const clock = pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60);
      if (title.textContent !== label) title.textContent = label;
      if (hint.textContent !== detail) hint.textContent = detail;
      if (count.textContent !== clock) count.textContent = clock;
      if (!state.timer) state.timer = setTimeout(() => { state.timer = null; state.tick(); }, 1000);
    };
    state.tick();
  }
  function clear() {
    clearWait();
    if (!mounted) return;
    mounted.node.remove();
    delete mounted.result.recoveredChars;
    mounted = null;
  }
  function bind(turn, ctx, data) {
    const stream = ctx.streamingProcessor;
    if (data.stream === true && stream && stream.type === turn.type && stream.messageId === -1 &&
        stream.isFinished === false && stream.isStopped === false) streams.set(stream, turn.report.id);
  }
  function observe(turn, ctx) {
    const stream = ctx?.streamingProcessor;
    if (!stream || streams.get(stream) !== turn.report.id || stream.type !== turn.type ||
        stream.messageId !== ctx.chat.length - 1 || stream.messageId <= turn.floor ||
        stream.abortController?.signal?.aborted !== true) return;
    if (stream.isStopped === true && stream.isFinished === false) turn.result.failed = true;
    // 酒馆点停时先标记 isFinished，再发 GENERATION_STOPPED。不能当作网络中断。
    if (stream.isFinished === true && stream.isStopped === false) turn.result.stopped = true;
  }

  function prose(value) {
    if (typeof value !== 'string' || value.length > 64000) return '';
    return value.trim().replace(/^【reply】\s*/i, '')
      .replace(/^<(think|thinking|reasoning)>[^<>]*<\/\1>\s*/i, '')
      .replace(/^【reply】\s*/i, '')
      .replace(/^<clock>[^|｜<>\r\n]+(?:[|｜][^|｜<>\r\n]+){3}<\/clock>\s*/i, '').trim();
  }
  function remainder(full, stored) {
    if (typeof stored !== 'string' || stored.length > 64000) return '';
    const before = prose(stored), body = prose(full);
    if (!body || /[<>{}\x60]|【(?:局势|因果|黑箱|活人|镜头)】|(?:^|\n)\s*(?:analysis|reasoning|thinking|思考|分析|error)\s*[:：]/i.test(body)) return '';
    const prefix = /^(?:\.\.\.|…)$/.test(before) ? '' : before;
    if (!body.startsWith(prefix)) return '';
    const text = body.slice(prefix.length);
    if (!text || !/[\p{L}\p{N}]/u.test(text)) return '';
    const check = HeminiResponse.inspect(body);
    return check.bodyPresent && !check.possibleRefusal ? text : '';
  }

  function visible(ctx, m, id, text) {
    // 有写回型正则、停止词、推理分隔符或其他转换时，不用接收缓存绕开用户规则。
    const scripts = [ctx.extensionSettings?.regex, ctx.chatCompletionSettings?.extensions?.regex_scripts,
      ctx.characters?.[ctx.characterId]?.data?.extensions?.regex_scripts];
    if (scripts.some(list => list != null && (!Array.isArray(list) || list.some(r =>
      !r.disabled && !r.promptOnly && !r.markdownOnly && r.placement?.includes(2))))) return false;
    const reasoning = ctx.powerUserSettings?.reasoning;
    if (ctx.powerUserSettings?.user_prompt_bias) return false;
    const stop = ctx.streamingProcessor.stoppingStrings;
    if (!Array.isArray(stop) || [...stop, reasoning?.prefix, reasoning?.suffix].some(s => s && text.includes(s))) return false;
    if (typeof ctx.messageFormatting !== 'function') return false;
    // 只比较显示结果。酒馆返回的 HTML 绝不写入 DOM。
    const html = ctx.messageFormatting(text, m.name, false, false, id, {}, false);
    return typeof html === 'string' && html.replace(/<div hidden(?:="")?><style>[^<]*<\/style><\/div>/gi, '')
      .replace(/<\/?(?:p|br|em|strong|q|b|i)\s*\/?>/gi, '').replace(/\s/g, '') === text.replace(/\s/g, '');
  }

  function action(text, run) {
    const button = D.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.style.cssText = 'display:inline-flex;align-items:center;padding:.28em .7em;margin:.25em .3em;min-height:2.1em;border:1px solid color-mix(in srgb,currentColor 36%,transparent);font:inherit;font-size:.9em;color:inherit;background:transparent;cursor:pointer';
    button.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); run(button); });
    return button;
  }
  function canUse(t, ctx, m) {
    return mounted?.result === t.result && mounted.node.isConnected && current(t) && ctx?.chat === t.scope.chat &&
      ctx.chat.at(-1) === m && (m.swipe_id ?? 0) === t.replySwipe && heminiStamp(m.mes) === t.replyStamp &&
      !D.querySelector('#chat .edit_textarea, #chat .reasoning_edit_textarea') && !D.getElementById('mes_stop')?.offsetParent;
  }
  function offerContinue(t, ctx, m) {
    if (mounted || !t.pgStream || !m || !t.report.trusted || t.report.mode !== 'full' ||
        !HeminiAdvanced.canContinue(t, ctx, m, true)) return;
    const anchor = D.querySelector('#chat .mes[mesid="' + (ctx.chat.length-1) + '"] > .mes_block > .mes_text');
    if (!anchor?.isConnected) return;
    const node = D.createElement('aside'), label = D.createElement('small');
    node.setAttribute('data-hemini-continue','');
    label.textContent = t.result.upstream === 'length' ? '已达到输出上限' : '本轮回复未收全';
    const button = action('续写', async button => {
      const live = ctxNow();
      if (!canUse(t,live,m) || !HeminiAdvanced.canContinue(t,live,m,true)) {
        label.textContent = current(t) ? '请先退出编辑并清空输入框，再续写' : '按钮已过期，请用酒馆菜单里的「继续」';
        return;
      }
      t.retried = button.disabled = true;
      try { await live.generate('continue'); }
      catch { label.textContent = '续写未完成，已保留原文'; }
      finally {
        if (mounted?.node === node) t.retried = button.disabled = false;
      }
    });
    button.title = '用酒馆的续写功能再生成一次';
    node.append(label,button);
    anchor.appendChild(node);
    mounted = { node, result: t.result };
  }
  function show(t, ctx) {
    const o = t.result;
    if (mounted && (mounted.result !== o || o.stopped || o.conflict ||
        !['transport_error','length_limit'].includes(o.classification))) clear();
    if (!ctx || !o.rendered || !o.ended || o.stopped || o.conflict || o.tool || o.possibleRefusal) return;
    fragment(t,ctx);
    if (!o.recoveredChars && (o.storedChars >= o.streamChars || !o.failed)) offerContinue(t,ctx,t.reply);
  }
  function fragment(t, ctx) {
    const o = t.result, m = t.reply, stream = ctx?.streamingProcessor;
    if (!o.failed || t.checkedFragment ||
        !['error', 'disconnect', 'unknown'].includes(o.upstream) || t.report.mode !== 'full' || !t.report.trusted ||
        t.type !== 'normal' || !t.allowSwipe || t.automatic || !m || m.is_user || m.is_system || m.swipe_id > 0 ||
        m.swipes?.length > 1 || m.variables || m.extra?.variables || m.extra?.media?.length || m.extra?.image ||
        m.refusal || m.extra?.refusal || m.extra?.blocked || ctx?.mainApi !== 'openai' || ctx.groupId ||
        !stream || streams.get(stream) !== t.report.id || ctx.chat[stream.messageId] !== m || ctx.chat.at(-1) !== m ||
        stream.result?.length !== o.streamChars || m.mes?.length !== o.storedChars || heminiStamp(m.mes) !== t.replyStamp) return;
    t.checkedFragment = true;
    try {
      const id = stream.messageId;
      const anchor = D.querySelector('#chat .mes[mesid="' + id + '"] > .mes_block > .mes_text');
      if (!anchor?.isConnected || anchor.parentElement?.querySelector('.edit_textarea')) return;
      const text = remainder(stream.result, m.mes);
      if (!text || !visible(ctx, m, id, text)) return;
      const node = D.createElement('aside'), label = D.createElement('small'), content = D.createElement('div');
      node.setAttribute('data-hemini-recovered', '');
      node.style.marginBlock = '.4em .6em';
      node.style.paddingInlineEnd = '1.5em';
      label.style.opacity = '.76';
      content.style.whiteSpace = 'pre-wrap';
      content.style.overflowWrap = 'anywhere';
      content.style.lineHeight = '1.9';
      content.style.userSelect = 'text';
      label.textContent = '中断前收到 · 仅临时显示，未写入聊天';
      content.textContent = text;
      const copy = action('复制片段', async button => {
        try {
          await W.navigator.clipboard.writeText(text);
          button.textContent = '已复制';
        } catch {
          W.getSelection?.()?.selectAllChildren(content);
          button.textContent = '请手动复制';
        }
      });
      node.append(label, copy);
      const edit = anchor.closest?.('.mes_block')?.querySelector('.mes_buttons .mes_edit');
      if (edit) node.append(action('放入编辑框', () => {
        if (!canUse(t,ctxNow(),m) || !edit.isConnected) { label.textContent = '现在放不进编辑框，请用「复制片段」'; return; }
        const before = m.mes;
        edit.click();
        const input = anchor.querySelector('textarea.edit_textarea');
        if (!input || input.value.trim() !== before.trim()) return;
        // 与原文一起交给玩家确认。触发 input 会使启用自动保存的酒馆立即落盘。
        const start = /^(?:\.\.\.|…)$/.test(before.trim()) ? '' : before.trimEnd();
        input.value = start + text;
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
        clear();
      }));
      node.append(content);
      // 底栏也会插在 mes_text 后面。放进正文末尾，避免临时片段落到底栏下面。
      anchor.appendChild(node);
      mounted = { node, result: o };
      o.recoveredChars = text.length;
    } catch { /* 附加显示失败不影响原生消息。 */ }
  }
  return { bind, observe, show, wait, clearWait, clear };
}
