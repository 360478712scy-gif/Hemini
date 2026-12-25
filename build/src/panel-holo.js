// ── 全息投影 ── 你正在玩的那张卡，被投成一尊由光线织成的像：一行行扫描线顺着起伏走，明暗分成三层前后错开，底下是发光的投影盘。
// 封面是人、是风景、是标题都行；没有封面就投一枚晶石。鼠标移上去，会有一小块扫描窗把原图照清楚。
// 只用显卡画，不下载任何东西；画不出来就直接放原图。
const heminiHolo = (() => {
  const pool = new Map();   // keep 相同的，关掉时只是歇着，下次开窗接着用：显卡程序和封面都不用重新准备
  const calm = () => !!W.matchMedia?.('(prefers-reduced-motion: reduce)').matches, full = u => { try { return new URL(u, W.location.href).href; } catch { return u; } };
  // 新建一块显卡画布要主线程点头才行，建的那一刻画面线程整个停住。晶片正拼着就先别建，说过的话记在 line 里，等它落定再一起补上
  function build(one, m) {
    one.line = []; const go = () => { if (!one.live || one.age !== heminiStage.age) return; if (heminiForm.busy) return void W.setTimeout(go, 60); heminiStage.give({ t: 'holo', id: one.id, ...m }, one.c); const l = one.line; one.line = null; for (const x of l) heminiStage.tell(x); };
    if (heminiForm.busy) W.setTimeout(go, 60); else go();
  }
  // 趁页面空闲先建好一块歇着，第一次开窗就不用现建
  function prime(keep) { const old = pool.get(keep); if (old && old.age === heminiStage.age || calm()) return; const c = D.createElement('canvas'), one = { id: heminiStage.id(), c, age: heminiStage.age, live: true, color: null }; c.setAttribute('aria-hidden', 'true'); pool.set(keep, one); build(one, { w: 2, h: 2, pale: false, calm: false, lay: 1 }); heminiStage.tell({ t: 'rest', id: one.id, v: true }); }
  // Safari 的毛病：交给后台线程的画布，第一次出画面之前要是没重新挂过，就一直不露面。画面来了以后关一下再开，它就认了
  const nudge = /Apple/.test(W.navigator?.vendor || '') ? c => { for (const t of [90, 500]) W.setTimeout(() => { if (!c.isConnected) return; c.style.display = 'none'; void c.offsetWidth; W.requestAnimationFrame(() => { c.style.display = ''; }); }, t); } : () => {};
  function create(mount, { onColor, pale = () => false, lay = 1, keep = '' } = {}) {
    let one = keep && pool.get(keep); if (one && one.age !== heminiStage.age) one = null; let url, gone = false, resting = false, box = [0, 0];
    const tell = (t, o) => { if (!one?.live) return; const m = { t, id: one.id, ...o }; one.line ? one.line.push(m) : heminiStage.tell(m); }, plain = u => { if (one) one.live = false; const i = D.createElement('img'); i.alt = ''; if (u) i.src = u; mount.replaceChildren(...(u ? [i] : [])); };
    function fresh() { const c = D.createElement('canvas'), r = [mount.clientWidth, mount.clientHeight]; c.setAttribute('aria-hidden', 'true'); one = { id: heminiStage.id(), c, age: heminiStage.age, live: true, color: null }; mount.replaceChildren(c); box = r; build(one, { w: r[0], h: r[1], pale: !!pale(), calm: calm(), lay }); if (keep) pool.set(keep, one); }
    if (one) { mount.replaceChildren(one.c); box = [mount.clientWidth, mount.clientHeight]; tell('size', { w: box[0], h: box[1] }); tell('tone', { v: !!pale() }); tell('calm', { v: calm() }); tell('rest', { v: false }); tell('leave'); url = one.url; if (one.color) onColor?.(one.color); } else fresh();
    const off = heminiStage.listen(m => {
      if (gone) return; if (m.t === 'again') { if (keep) pool.delete(keep); fresh(); const u = url; url = undefined; api.set(u); return; } if (m.id !== one?.id) return;
      if (m.t === 'color') { if (!one.color) nudge(one.c); one.color = m.c; onColor?.(m.c); } else if (m.t === 'plain') { if (keep) pool.delete(keep); plain(url); if (m.msg) console.warn('Hemini 全息像', m.msg); }
      // 后台线程解不开的图（矢量图、别处的图），在页面里用图片标签解一次再交回去
      else if (m.t === 'help') { const p = new W.Image(), bad = () => tell('none', { url: m.url }); p.onerror = bad; p.onload = () => { const k = Math.min(1, 900 / Math.max(p.naturalWidth || 900, p.naturalHeight || 900)); W.createImageBitmap(p, { resizeWidth: Math.max(1, Math.round((p.naturalWidth || 600) * k)), resizeHeight: Math.max(1, Math.round((p.naturalHeight || 900) * k)) }).then(b => { if (one?.live) heminiStage.tell({ t: 'set', id: one.id, url: m.url, bmp: b }, heminiStage.inPage ? undefined : [b]); }).catch(bad); }; p.src = m.url; }
    });
    const fit = new W.ResizeObserver(() => { const w = mount.clientWidth, h = mount.clientHeight; if (w && h && (w !== box[0] || h !== box[1])) { box = [w, h]; tell('size', { w, h }); } }); fit.observe(mount);
    const spot = e => { const r = mount.getBoundingClientRect(); tell('spot', { x: (e.clientX - r.left) / r.width * mount.clientWidth, y: (e.clientY - r.top) / r.height * mount.clientHeight }); }, leave = () => tell('leave'), again = () => tell('again'); mount.addEventListener('pointermove', spot, { passive: true }); mount.addEventListener('pointerleave', leave); mount.addEventListener('click', again);
    const api = { set(u) { u = u ? full(u) : ''; if (u === url) return; url = u; if (one) one.url = u; if (one?.live) tell('set', { url: u }); else plain(u); }, replay: at => tell('replay', { at: at || 0 }), point: (x, y) => tell('point', { x, y }), spread: v => tell('spread', { v }), tone: () => tell('tone', { v: !!pale() }), pop: (v = 1) => tell('pop', { v }), rest(v) { if (v !== resting) { resting = v; tell('rest', { v }); } },
      stop() { if (gone) return; gone = true; off(); fit.disconnect(); mount.removeEventListener('pointermove', spot); mount.removeEventListener('pointerleave', leave); mount.removeEventListener('click', again); if (keep && one?.live) tell('rest', { v: true }); else tell('hend'); } };
    return api;
  }
  return { create, prime };
})();
