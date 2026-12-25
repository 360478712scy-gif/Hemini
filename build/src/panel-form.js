// ── 成形 ── 开窗时，一圈光从你点的地方荡开，空气跟着结成一层晶面；晶片从四面八方飞过来，一片咬住一片，拼成窗，冷却之后内容才透出来。
// 和关窗的碎裂是同一种材料，走的是反方向。画在单独的画布上（panel-stage.js），不挡操作，约一秒后自己收走。
let lastTap = null;
const tapNow = (within = 900) => lastTap && Date.now() - lastTap.at < within ? lastTap : null;
// 鼠标点按钮，焦点会跟到按钮上。关窗时要还给点之前的地方：打着字的接着打，在标题画面按回车还是“继续”，不会把刚关的窗又打开。
// 键盘自己走到按钮上打开的，就还给那颗按钮。手指点的不还，免得屏幕键盘又弹出来
const led = a => !!a && a !== D.body && !!lastTap?.path.includes(a) && !a.matches?.('input,textarea,select,[contenteditable="true"]');
const seatNow = () => { const a = D.activeElement; return led(a) || (!a || a === D.body) && tapNow() ? lastTap.seat : a; };
const sitBack = seat => { const a = D.activeElement; if (lastTap) lastTap.path = []; try { if (seat && seat !== D.body && seat.isConnected) seat.focus({ preventScroll: true }); else a?.blur?.(); } catch { } };
const heminiForm = (() => {
  const box = r => [[r.left, r.top], [r.right, r.top], [r.right, r.bottom], [r.left, r.bottom]];
  let warmed = false, top = null, live = null, broken = false, standing = false, stood = 0, lifted = 0; heminiStage.listen(m => { if (m.t === 'formed' && live?.n === m.n) live.end(); if (m.t === 'noform') { broken = true; console.warn('Hemini 开窗动画', m.msg); } if (m.t === 'again') broken = false; });
  const canvas = () => { if (!top || top.age !== heminiStage.age || !top.c.isConnected) { top?.c.remove(); top = heminiStage.sheet('formcanvas'); } return top.c; };
  // 一直等不到“拼好了”，就自己收走，不能让晶片盖在窗上
  // at：约好的开始时刻。正常不到两秒就拼完，三秒多还没好就先淡掉；慢手机会画得久一点，所以再等一阵才算停住了
  const guard = (n, c, at = 0) => { const ms = 3400 + Math.max(0, Math.min(6000, at ? at - W.performance.timeOrigin - W.performance.now() : 0)); heminiStage.expire(c, ms); W.setTimeout(() => { if (live?.n !== n) return; live.end(true); heminiStage.stall('开窗动画停住了'); }, ms + 1600); };
  // 按下时铺好的画布压在刚打开的窗底下，重新升到最上面；开机时铺的本来就在最上面
  // panes：每扇窗的四个角；thread：圆钮那一列的位置；space：要不要让整个屏幕跟着荡一圈
  // 画布铺在最上层，不受窗口边界限制，晶片才能从窗外飞进来
  function play({ panes, from, thread, light, hoop = [240, 176, 83], space = true, cell = 66, pace = 1, at = 0, done }) {
    const joins = space && live?.spark ? live.n : 0; if (joins) live = null; else live?.end(true); if (broken || !panes.length) { done?.(); return null; } const c = canvas(), n = heminiStage.id(); if (standing !== 'top' && !(W.performance.now() - lifted < 1500)) heminiStage.show(c); standing = false; lifted = 0; heminiStage.tell({ t: 'form', n, joins, panes, from: { x: from.x, y: from.y }, thread: thread || null, light: !!light, hoop, space, cell, pace, at, w: W.innerWidth, h: W.innerHeight, dpr: W.devicePixelRatio || 1 });
    live = { n, end(cut) { if (live?.n !== n) return; live = null; if (cut) heminiStage.tell({ t: 'unform' }); heminiStage.hide(c); done?.(); } }; guard(n, c, at); return () => live?.n === n && live.end(true);
  }
  // 点下去的那一刻，先让光从点的地方走出去。窗还在搭，主线程会停一两百毫秒（慢电脑上能到一秒）；光在后台线程里画，照走不误。窗搭好以后 play 接着这圈光往下拼
  function spark({ from, light, hoop = [240, 176, 83] }) {
    // 画布要先铺好、至少露过一帧，光才能马上看见；没铺好就算了，等窗搭好再一起走
    if (broken || live || !standing || W.performance.now() - stood < 14 || heminiFx.calm()) return false; const n = heminiStage.id(), c = canvas(); standing = false; heminiStage.tell({ t: 'form', n, spark: true, panes: [], from: { x: from.x, y: from.y }, thread: null, light: !!light, hoop, space: true, cell: 66, pace: 1, at: 0, w: W.innerWidth, h: W.innerHeight, dpr: W.devicePixelRatio || 1 });
    live = { n, spark: true, end(cut) { if (live?.n !== n) return; live = null; if (cut) heminiStage.tell({ t: 'unform' }); heminiStage.hide(c); } }; guard(n, c); return true;
  }
  // 窗什么时候真的开始淡入，晶片就从什么时候起飞：窗的动画要等主线程忙完这一阵才会开始，谁也不抢跑。lead 是窗上正在走的那个动画。
  // 慢电脑上，等到这里动画可能已经走了一截，直接接上就会跳过开头。所以把 d（一个或几个元素）里还没开始的那些一起往后挪，从头拼起；已经开始的（窗后面变暗）照走
  function along(lead, o, d) {
    const go = () => {
      if (runtimeDisposed) return; let at = lead?.startTime ?? null; const now = W.performance.now(), late = at == null ? 0 : now - at;
      if (late > 34 && d) try { for (const e of [].concat(d)) for (const a of e.getAnimations({ subtree: true })) if (a.animationName && a.startTime != null && Math.abs(a.startTime - at) < 2 && a.effect.getTiming().delay > late) a.startTime = now; at = now; } catch { }
      play({ ...o, at: at != null ? W.performance.timeOrigin + at : 0 });
    }; return lead?.ready ? lead.ready.then(go, go) : Promise.resolve(go());      // 晶片起飞了才算完，之后再做重活就不会拖住它
  }
  // 提前把画布铺好、开到该有的大小。画布换尺寸要等主线程点头，开机时主线程正忙，等到要用才铺，玻璃就赶不上了
  function stand(top) { if (live || standing || broken || heminiFx.calm()) return; warmed = true; standing = top ? 'top' : true; stood = W.performance.now(); heminiStage.show(canvas()); heminiStage.tell({ t: 'stand', w: W.innerWidth, h: W.innerHeight, dpr: W.devicePixelRatio || 1 }); }
  // ── 整屏的大窗 ── 设置面板和创意工坊不用浏览器的“模态窗”。模态窗一开一关，浏览器都要把后面整页标成“不可用”再标回来，
  // 聊天里上万个元素跟着全算一遍，正好卡在动画的第一帧。这里改用弹层：后面什么都不用动。焦点圈在窗里、Esc 关窗这两件事自己来管。
  const FIELD = 'button,input,select,textarea,summary,a[href],[tabindex]';
  function raise(d) {
    d.toggleAttribute('data-plain', broken);      // 没有显卡加速的电脑：窗后面不做模糊，换成实一点的底色
    const root = d.getRootNode(), host = root.host || d; let low = false; try { d.setAttribute('popover', 'manual'); d.showPopover(); d.setAttribute('open', ''); low = W.getComputedStyle(d).overlay === 'none'; if (low) d.hidePopover(); } catch { low = true; }
    // 老一点的浏览器内核（Chrome 125 以前，不少手机上的酒馆壳子还是它）：对话框一加上 open，就从最上层掉下来，被酒馆的界面压着点不动。那就改用普通的模态方式打开
    if (low) { d.removeAttribute('popover'); d.removeAttribute('open'); d.showModal(); return () => {}; }
    // 晶片的画布要压在这扇窗上面。趁开窗这一步一起升上去：升过之后要等主线程交几帧才接得上，留到后面再升，正好撞上填内容的重活，晶片会停住不动
    if (top?.c.isConnected && (live || standing)) { heminiStage.show(top.c); lifted = W.performance.now(); }
    d.setAttribute('aria-modal', 'true'); let last = null;
    // 上面又开了别的窗（酒馆的弹窗、我们自己的小窗、剧情档案这些各有外壳的窗），就轮到它管
    const picking = () => { try { return !!root.querySelector('select:open'); } catch { return false; } }, above = () => [...heminiLayer().children].some(h => h !== host && h.shadowRoot?.querySelector('dialog:modal')), other = () => { const t = D.querySelector('dialog[open]'); return heminiPick.open || picking() || !!root.querySelector('dialog:modal') || !!t && t !== d || above(); }, inside = n => n === host || host.contains(n), seen = e => { last = e.target; };
    const back = e => { if (inside(e.target) || other() || e.target.closest?.('[popover],.select2-container,#toast-container')) return; (last?.isConnected ? last : d).focus({ preventScroll: true }); };
    const keys = e => {
      if (other() || e.isComposing) return; if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); d.dispatchEvent(new W.Event('cancel', { cancelable: true })); return; } if (e.key !== 'Tab') return;
      const l = [...d.querySelectorAll(FIELD)].filter(x => x.tabIndex >= 0 && !x.disabled && (x.checkVisibility?.({ visibilityProperty: true }) ?? x.getClientRects().length)), i = l.indexOf(root.activeElement); if (!l.length) return; if (e.shiftKey ? i <= 0 : i === l.length - 1) { e.preventDefault(); l.at(e.shiftKey ? -1 : 0).focus(); }
    };
    // 焦点掉到页面上时（原来的按钮被换掉了），按键也不许漏给后面的酒馆
    const stray = e => { if (inside(e.target) || other()) return; if (e.key === 'Escape') return keys(e); if (e.target === D.body || e.target === D.documentElement) { e.stopPropagation(); (last?.isConnected ? last : d).focus({ preventScroll: true }); } };
    const lists = heminiPick.watch(root, { look: heminiPick.tint }); root.addEventListener('focusin', seen); root.addEventListener('keydown', keys); D.addEventListener('focusin', back, true); D.addEventListener('keydown', stray, true);
    return () => { lists(); root.removeEventListener('focusin', seen); root.removeEventListener('keydown', keys); D.removeEventListener('focusin', back, true); D.removeEventListener('keydown', stray, true); };
  }
  // 开场的标记等动画真放完再撤。掐表的话，慢电脑上会撤早了，画面猛地跳一下
  function settle(d, min, then) {
    const end = W.performance.now() + 6000, look = () => { if (runtimeDisposed) return; const left = W.performance.now() < end ? (d.getAnimations?.({ subtree: true }) || []).filter(a => a.animationName && a.playState === 'running' && a.effect?.getComputedTiming?.().iterations !== Infinity) : []; if (!left.length) return void then(); Promise.allSettled(left.map(a => a.finished)).then(() => W.requestAnimationFrame(look)); };
    W.setTimeout(look, min);
  }
  // 小窗也是同一套动作：从点的地方拼起来，关的时候碎开
  const toneOf = host => ({ light: host.classList.contains('light-ink'), hoop: W.getComputedStyle(host).getPropertyValue('--hoop').split(',').map(Number) });
  function sheet(d) {
    lifted = 0;
    if (!d.open) d.showModal(); if (d.getRootNode() !== D && !d.dataset.lists) { d.dataset.lists = '1'; const off = heminiPick.watch(d, { look: heminiPick.tint }); d.addEventListener('close', () => { off(); delete d.dataset.lists; }, { once: true }); } const host = d.getRootNode().host || D.documentElement; if (heminiFx.calm()) return; const r = d.getBoundingClientRect(), tap = tapNow(), from = tap ? { x: tap.x, y: tap.y } : { x: r.left + r.width / 2, y: r.top + r.height / 2 }; if (broken) { d.setAttribute('data-roll', ''); return; }
    d.style.setProperty('--ox', (from.x - r.left).toFixed(1) + 'px'); d.style.setProperty('--oy', (from.y - r.top).toFixed(1) + 'px'); d.setAttribute('data-form', ''); settle(d, 500, () => d.removeAttribute('data-form'));
    const parts = [...d.querySelectorAll(d.matches('.fw') ? '.fw-win' : d.matches('.confirm-dlg') ? '.dialogue>header,.cp-r,.dialogue>.detail:not(:has(.cp-r))' : 'nope')].map(e => e.getBoundingClientRect()); play({ panes: (parts.length ? parts : [r]).map(box), from, space: false, cell: Math.max(38, Math.min(62, Math.sqrt(r.width * r.height) / 10)), pace: 1.18, ...toneOf(host) });
  }
  function unsheet(d) {
    if (!d?.open || runtimeDisposed) return; live?.end(true); const r = d.getBoundingClientRect(), tap = tapNow(420), host = d.getRootNode().host || D.documentElement; heminiSound.play('shut'); const parts = [...d.querySelectorAll(d.matches('.fw') ? '.fw-win' : d.matches('.confirm-dlg') ? '.dialogue>header,.cp-r,.dialogue>.detail:not(:has(.cp-r))' : 'nope')].map(e => e.getBoundingClientRect()); if (r.width > 9) heminiFx.shatter(parts.length ? parts : [r], host, tap && tap.x > r.left - 40 && tap.x < r.right + 40 ? tap : { x: r.right - 32, y: r.top + 28 });
  }
  // 声音设备和显卡程序都要花点时间才能就绪：趁页面闲着先备好，点下去就不用等
  function start({ near: gate, ready } = {}) {
    const idle = (fn, wait) => W.requestIdleCallback ? W.requestIdleCallback(fn, { timeout: wait }) : W.setTimeout(fn, 400), sound = () => { if (!runtimeDisposed) heminiSound.arm(); }; let first = true;
    // 晶片自己的先备好，再轮到别的（ready）；正拼着就不去打扰
    const more = () => { if (runtimeDisposed || !ready) return; if (live) return void W.setTimeout(more, 400); idle(() => { if (!runtimeDisposed && !live) ready(); else more(); }, 1200); };
    // 手指刚按下、还没松开的这几十毫秒，把画布铺好：等点击算数时，光立刻就能走
    const tap = e => { const path = e.composedPath?.() || [], a = D.activeElement; lastTap = { x: e.clientX, y: e.clientY, at: Date.now(), path, seat: e.pointerType === 'mouse' ? led(a) ? lastTap.seat : a : null }; heminiSound.wake(); if (path.some(q => gate ? q.matches?.(gate) : /^hemini-/.test(q.id || ''))) { stand(); W.setTimeout(() => { if (standing && !live) { standing = false; heminiStage.hide(canvas()); } }, 1500); } if (first) { first = false; idle(sound, 2500); } }, near = e => { if (gate ? !e.target?.closest?.(gate) : !/^hemini-/.test(e.target?.id || '')) return; D.removeEventListener('pointerover', near, true); W.setTimeout(sound, 0); W.setTimeout(() => { if (!runtimeDisposed) warm(); }, 30); if (ready) W.setTimeout(more, 260); };
    D.addEventListener('pointerdown', tap, { capture: true, passive: true }); D.addEventListener('pointerover', near, { capture: true, passive: true }); const later = W.setTimeout(() => { if (!runtimeDisposed && W.matchMedia?.('(hover: hover)').matches) idle(() => { warm(); more(); }, 8000); }, 3000);
    // 从旧版升级上来：旧脚本没来得及收的画布（没有记号）过一会儿还亮着，就替它收走
    W.setTimeout(() => { for (const c of D.querySelectorAll('#hemini-layer>canvas[popover]:not([data-hm-sheet])')) c.remove(); }, 2600);
    return () => { D.removeEventListener('pointerdown', tap, true); D.removeEventListener('pointerover', near, true); W.clearTimeout(later); live?.end(true); heminiStage.end(); top?.c.remove(); top = null; warmed = false; };
  }
  function warm() { if (warmed || live || heminiFx.calm()) return; warmed = true; canvas(); heminiStage.tell({ t: 'warm' }); }
  return { play, along, spark, raise, settle, sheet, unsheet, start, warm, stand, get busy() { return !!live; }, stop: () => live?.end(true) };
})();
