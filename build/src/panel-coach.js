// ── 气泡引导 ── 圈住界面上的一处，讲一两句，带着做一个小动作，做完肯定一句，再往下走。
// 设置面板自己的引导步骤多、还要改设置，单独写在 panel-guide.js；聊天底栏和创意工坊用这一份，外观是同一套（coach.css）。酒馆拓展包第一次使用的小教程也用它。
const heminiCoach = (() => {
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]), LOGO = '<svg class="glyph" viewBox="0 0 32 32" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M16 3 27 16 16 29 5 16ZM16 9.5 21.5 16 16 22.5 10.5 16Z"/></svg>';
  const near = r => r && r.width > 4 && r.height > 4 ? r : null, rectOf = x => { const l = (Array.isArray(x) ? x : [x]).map(e => near(e?.getBoundingClientRect ? e.getBoundingClientRect() : e)).filter(Boolean); return l.length ? { left: Math.min(...l.map(r => r.left)), top: Math.min(...l.map(r => r.top)), right: Math.max(...l.map(r => r.right)), bottom: Math.max(...l.map(r => r.bottom)) } : null; };
  // root：铺满屏幕的一层。steps：和 words.steps 一一对应，at 圈哪里、tap 点哪里、ok 做到了没有、enter 进到这一步先准备什么
  function run({ root, steps, words, onEnd }) {
    const mk = c => { const e = D.createElement('div'); e.className = c; root.append(e); return e; }, spot = mk('co-spot'), ring = mk('co-ring'), tap = mk('co-tap'), bub = mk('co-bub'), all = [spot, ring, tap, bub], n = steps.length;
    const seat = D.activeElement; let i = 0, won = false, box = null, raf = 0, timer = 0, over = false; bub.setAttribute('role', 'dialog'); bub.tabIndex = -1; ring.setAttribute('aria-hidden', 'true'); tap.setAttribute('aria-hidden', 'true');
    const btn = (a, t, c) => '<button type="button" class="' + c + '" data-coach="' + a + '">' + t + '</button>';
    function go(k) { clearTimeout(timer); i = Math.max(0, k); won = false; if (i < n) try { steps[i].enter?.(); } catch { } draw(true); }
    function draw(fresh) {
      const last = i >= n, t = last ? words.done : words.steps[i], bars = '<div class="co-b-bar" aria-hidden="true">' + steps.map((_, k) => '<i' + (k < i || (k === i && (won || !t.task)) ? ' data-ok' : k === i ? ' data-now' : '') + '></i>').join('') + '</div>'; bub.toggleAttribute('data-mid', last); bub.toggleAttribute('data-won', won); bub.setAttribute('aria-label', t.title);
      bub.innerHTML = '<div class="co-b-in">' + (last ? '<div class="co-b-disc" aria-hidden="true"><i></i><i></i><i></i>' + LOGO + '</div><h3>' + esc(t.title) + '</h3>' : '<div class="co-b-hd"><b>' + String(i + 1).padStart(2, '0') + '</b><h3>' + esc(t.title) + '</h3></div>' + bars) + '<p class="co-b-t">' + esc(t.text) + '</p>' + (!last && t.task ? '<div class="co-b-task"' + (won ? ' data-ok' : '') + '><i aria-hidden="true"></i><p>' + esc(won ? t.good : t.task) + '</p></div>' : '') + '</div><div class="co-b-foot">' +
        (last ? btn('end', '完成', 'co-b-go') : (i ? btn('back', '上一步', 'co-b-b') : '<span></span>') + (t.task && !won ? btn('next', '跳过', 'co-b-b') : btn('next', '下一步', 'co-b-go'))) + '</div>' + (last ? '' : '<button type="button" class="co-b-x" data-coach="stop" aria-label="退出引导" title="退出引导"></button>');
      if (fresh && !heminiFx.calm()) for (const e of [bub, ring]) { e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop'); } place();
      // 键盘跟到气泡上：不然按回车，按的是后面那一页，会直接进存档，甚至发一条空消息出去
      (bub.querySelector('.co-b-go') || bub).focus({ preventScroll: true });
    }
    function check() { const s = steps[i]; if (won || !s?.ok || !words.steps[i]?.task) return; let v = false; try { v = !!s.ok(); } catch { } if (!v) return; won = true; heminiSound.play('win'); draw(); timer = setTimeout(() => { if (!over && won) go(i + 1); }, 1500); }
    function place() {
      const VW = root.clientWidth || W.innerWidth, VH = root.clientHeight || W.innerHeight, s = steps[i]; let raw = null; try { raw = s && rectOf(s.at?.()); } catch { }
      const w = bub.offsetWidth, h = bub.offsetHeight, hold = (v, a, b) => Math.min(b, Math.max(a, v)); if (!raw) { spot.style.clipPath = ''; ring.hidden = tap.hidden = true; box = null; bub.style.transform = 'translate(' + Math.round((VW - w) / 2) + 'px,' + Math.round((VH - h) / 2) + 'px)'; return; }
      const pad = s.pad ?? 8, goal = { left: Math.max(4, raw.left - pad), top: Math.max(4, raw.top - pad), right: Math.min(VW - 4, raw.right + pad), bottom: Math.min(VH - 4, raw.bottom + pad) }, k = box && !heminiFx.calm() ? .22 : 1, r = {}; for (const q of ['left', 'top', 'right', 'bottom']) r[q] = box ? box[q] + (goal[q] - box[q]) * k : goal[q]; box = r;
      const f = v => v.toFixed(1); ring.hidden = false; spot.style.clipPath = 'path(evenodd,"M0 0H' + VW + 'V' + VH + 'H0ZM' + f(r.left) + ' ' + f(r.top) + 'H' + f(r.right) + 'V' + f(r.bottom) + 'H' + f(r.left) + 'Z")'; ring.style.cssText = 'left:' + f(r.left) + 'px;top:' + f(r.top) + 'px;width:' + f(r.right - r.left) + 'px;height:' + f(r.bottom - r.top) + 'px';
      const hot = !won && near(s.tap?.()?.getBoundingClientRect?.()); tap.hidden = !hot; if (hot) tap.style.transform = 'translate(' + Math.round(hot.left + hot.width / 2) + 'px,' + Math.round(hot.top + hot.height / 2) + 'px)';
      const gap = VH <= 480 ? 14 : VW < 760 ? 18 : 30, room = { right: VW - goal.right - gap - w, left: goal.left - gap - w, bottom: VH - goal.bottom - gap - h, top: goal.top - gap - h }, side = [s.side, 'top', 'bottom', 'right', 'left'].find(x => x && room[x] >= 8) || (VH <= 480 ? (room.right > room.left ? 'right' : 'left') : 'top'), cx = (goal.left + goal.right) / 2, cy = (goal.top + goal.bottom) / 2;
      bub.style.transform = 'translate(' + Math.round(hold(side === 'right' ? goal.right + gap : side === 'left' ? goal.left - gap - w : cx - w / 2, VH <= 480 ? 8 : 12, VW - w - (VH <= 480 ? 8 : 12))) + 'px,' + Math.round(hold(side === 'bottom' ? goal.bottom + gap : side === 'top' ? goal.top - gap - h : cy - Math.min(h / 2, 84), VH <= 480 ? 8 : 12, VH - h - (VH <= 480 ? 8 : 12))) + 'px)';
    }
    let beat = 0; const loop = () => { if (over) return; if (!(beat++ % 6)) check(); place(); raf = W.requestAnimationFrame(loop); };
    function stop(done) { if (over) return; over = true; clearTimeout(timer); W.cancelAnimationFrame(raf); const mine = all.some(e => e.contains(root.getRootNode().activeElement)); all.forEach(e => e.remove()); if (mine && seat?.isConnected && seat !== D.body) seat.focus({ preventScroll: true }); onEnd?.(!!done, i); }
    bub.addEventListener('click', e => { const a = e.target.closest('[data-coach]')?.dataset.coach; if (!a) return; e.stopPropagation(); if (a === 'stop') { heminiSound.play('pick'); return stop(); } if (a === 'end') { heminiSound.play('win'); return stop(true); } heminiSound.play('page'); go(a === 'back' ? i - 1 : i + 1); });
    spot.addEventListener('click', e => e.stopPropagation()); go(0); raf = W.requestAnimationFrame(loop);
    return { stop, get step() { return i; } };
  }
  return { run };
})();
