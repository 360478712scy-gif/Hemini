// ── 光效 ── 开窗时从窗口底下升起来的光屑，关窗时整块窗碎成光片散掉。怎么画在 panel-stage.js，这里只管画什么、画在哪。
// 不挡任何操作；没有东西可画时立刻停笔。系统里关了动画的人一概不画。
const heminiFx = (() => {
  const calm = () => !W.requestAnimationFrame || W.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !!D.body?.classList.contains('reduced-motion'), k = () => Math.min(1.5, W.devicePixelRatio || 1);
  function tone(host) {
    const s = W.getComputedStyle(host), pick = (name, or) => s.getPropertyValue(name).trim() || or;
    return { hoop: pick('--hoop', '240,176,83'), light: host.classList.contains('light-ink') };
  }
  // 碎片都画在同一张画布上，几拨可以同时在画
  // 画完了后台会说一声，这时把画布藏起来。万一它一直不说（线程停了、软件切到后台），到点就由这里收走，碎片绝不能留在屏幕上
  let top = null, last = 0, due = 0; const drop = () => { clearTimeout(due); due = 0; D.removeEventListener('visibilitychange', away); top?.c.remove(); top = null; }, away = () => { if (D.hidden) drop(); };
  heminiStage.listen(m => { if (m.t === 'again') drop(); if (m.t !== 'shards-end' || m.n !== last || !top) return; clearTimeout(due); due = 0; D.removeEventListener('visibilitychange', away); heminiStage.hide(top.c); });
  const draw = m => { if (!top || top.age !== heminiStage.age || !top.c.isConnected) { top?.c.remove(); top = heminiStage.sheet('shards'); } heminiStage.show(top.c); heminiStage.expire(top.c, 2200); const n = last = heminiStage.id(); clearTimeout(due); due = setTimeout(() => { drop(); heminiStage.stall('碎片停住了'); }, 2400); D.addEventListener('visibilitychange', away); heminiStage.tell({ ...m, n, w: W.innerWidth, h: W.innerHeight, k: k() }); return heminiStage.lit(n); };
  // 碎裂：从 from 那一角裂开，散成光。画上第一笔就回话，这时再把窗收走，中间不会空一下
  function shatter(rects, host, from, as) { if (calm() || !rects.length) return Promise.resolve(); const { hoop, light } = as || tone(host); return draw({ t: 'shatter', rects: rects.map(r => ({ left: r.left, top: r.top, width: r.width, height: r.height, round: !!r.round })), from: { x: from.x, y: from.y }, hoop: String(hoop), light: !!light }); }
  function burst(r, host) { if (calm()) return; draw({ t: 'burst', r: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, hoop: tone(host).hoop }); }
  // 光屑：小方点慢慢往上飘。layer 要铺在窗口后面
  function motes(layer, host) {
    if (calm()) return { more() { }, stop() { } }; const id = heminiStage.id(), c = D.createElement('canvas'), r = layer.getBoundingClientRect(); c.setAttribute('aria-hidden', 'true'); c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none'; layer.appendChild(c); let timer = 0, over = false;
    const walls = () => { if (over) return; const o = layer.getBoundingClientRect(); heminiStage.tell({ t: 'walls', id, l: [...layer.getRootNode().querySelectorAll('.win, .orb, .keys, .top-tools')].map(w => { const q = w.getBoundingClientRect(); return [q.left - o.left - 4, q.top - o.top - 4, q.right - o.left + 4, q.bottom - o.top + 4]; }) }); };
    heminiStage.give({ t: 'motes', id, w: r.width, h: r.height, k: k(), ...tone(host) }, c); const fit = new W.ResizeObserver(() => { heminiStage.tell({ t: 'msize', id, w: layer.clientWidth, h: layer.clientHeight }); }); fit.observe(layer);
    return { more(ms = 5200, n = 14) { heminiStage.tell({ t: 'more', id, ms, n }); clearTimeout(timer); timer = setTimeout(walls, 700); }, stop() { if (over) return; over = true; clearTimeout(timer); fit.disconnect(); heminiStage.tell({ t: 'mend', id }); c.remove(); } };
  }
  return { burst, motes, shatter, calm, tone };
})();
