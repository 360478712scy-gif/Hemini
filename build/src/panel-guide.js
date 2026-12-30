// ── 新手引导 ── 圈住界面上真正的那一处，旁边冒一个气泡，讲一两句，给一个小动作；做完了夸一句，再往下走。
// 圈外暂时点不动，圈里和平时一样能用，改了就算数。随时能停，下次从停的地方接着来。
const TOUR_TEXT = /* @tour-copy */{};
const itemAt = key => listEl.querySelector('.item[data-setting="' + key + '"]');
const boxOf = keys => () => { const r = keys.map(itemAt).filter(Boolean).map(x => x.getBoundingClientRect()); return r.length ? { left: Math.min(...r.map(x => x.left)), top: Math.min(...r.map(x => x.top)), right: Math.max(...r.map(x => x.right)), bottom: Math.max(...r.map(x => x.bottom)) } : null; };
const optBox = () => detailEl.querySelector('.opts');
// 选项连同底下的样稿一起圈进来，换了哪一种一眼就能看到
const bothBox = () => { const a = optBox()?.getBoundingClientRect(), b = sideEl.getBoundingClientRect(); return a && b.width ? { left: a.left - 8, top: a.top, right: a.right + 8, bottom: b.bottom - 14 } : null; };
const linkedUp = () => !!externalProtocol?.retrievalState?.().embed;
// want：看到哪个动作算做完；done：不看动作，看现在的状态
const TOUR = [
  { id: 'hello' },
  { id: 'orbs', room: 'write', at: () => tabsEl, tap: () => tabsEl.querySelector('[data-act="tab|reader"]'), side: 'right', want: e => /^act tab\|reader/.test(e) },
  { id: 'row', room: 'reader', key: 'mind', at: () => itemAt('mind'), tap: () => itemAt('mind')?.querySelector('[data-act$="|1"]'), want: e => /^act (nudge\|mind|mindmode)/.test(e) },
  { id: 'sample', room: 'reader', key: 'mind', sheet: true, at: () => sideBody, side: 'left' },
  { id: 'agency', room: 'write', key: 'agency', sheet: true, at: optBox, side: 'left', want: e => /^act (agency\||nudge\|agency)/.test(e) },
  { id: 'style', room: 'write', key: 'style', sheet: true, at: bothBox, tap: () => detailEl.querySelector('.opts [aria-checked=false], .opts [aria-pressed=false]'), side: 'left', want: e => /^(try|act) (style\||nudge\|style)/.test(e) },
  { id: 'radar', room: 'write', key: 'style', at: () => selfEl.querySelector('.self-b'), side: 'right' },
  { id: 'pace', room: 'write', key: 'pace', at: () => itemAt('pace'), keys: true, want: e => /^act (pace\||nudge\|pace)/.test(e) },
  { id: 'undo', at: () => toolsEl.querySelector('[data-act=undo]'), tap: () => toolsEl.querySelector('[data-act=undo]'), side: 'bottom', when: () => past.length > 0, want: e => e === 'act undo' },
  { id: 'intimate', room: 'write', key: 'intimate', at: () => itemAt('intimate') },
  { id: 'archive', room: 'memory', key: 'auto', at: () => itemAt('auto'), tap: () => itemAt('auto')?.querySelector('[role=switch]'), done: () => summaryEngine.readCfg().autoEnabled },
  { id: 'vector', room: 'memory', key: 'semantic', at: () => itemAt('semantic'), done: linkedUp, want: e => e === 'copied' },
  { id: 'pluginEntry', room: 'engine', key: 'pluginEntry', at: () => itemAt('pluginEntry'), tap: () => itemAt('pluginEntry')?.querySelector('.item-b') },
  { id: 'rescue', room: 'engine', key: 'retry', at: boxOf(['retry', 'formatRepair', 'reconnect', 'errorLog']) },
  { id: 'find', at: () => ui.find ? listEl.closest('.win') : toolsEl.querySelector('[data-act=find]'), tap: () => ui.find ? null : toolsEl.querySelector('[data-act=find]'), side: 'right', want: e => /^find .+/.test(e) },
  { id: 'doors', room: 'wake', key: 'bar', at: boxOf(['wand', 'bar', 'float', 'top']), want: e => /^act entry\|/.test(e) },
  { id: 'skin', room: 'wake', key: 'tavernLook', sheet: true, at: () => sideBody.querySelector('.skin'), side: 'left', when: () => !heminiPack.fresh && !['na', 'on'].includes(heminiTheme.status()) || stepNow()?.id === 'skin', done: () => heminiTheme.status() === 'on' },
  { id: 'bye' },
];
const TOUR_KEY = 'hemini-tour-v1', tour = { i: -1, done: false, was: false, copied: false, chose: [], raf: 0, box: null };
const tourRead = () => { try { return Number(W.localStorage.getItem(TOUR_KEY)) || 0; } catch { return 0; } };
const tourSave = v => { try { W.localStorage.setItem(TOUR_KEY, String(v)); } catch { } };
const tourLeft = () => { const n = tourRead(); return n > 0 && n < TOUR.length - 1 ? n : 0; };
const stepNow = () => TOUR[tour.i], wordsOf = s => { const t = TOUR_TEXT[s.id] || {}; return t.touch && !canHover ? { ...t, ...t.touch } : t; };
const canStep = s => { if (s.when && !s.when()) return false; if (!s.key) return true; return rowsOf(PAGES[s.room](isLocked())).some(g => g.keys.includes(s.key)); };
function startTour(from = 0) { markGuideSeen(); ui.find = false; ui.side = false; goStep(from, 1); }
function goStep(i, dir = 1) {
  while (i > 0 && i < TOUR.length - 1 && !canStep(TOUR[i])) i += dir; i = Math.min(TOUR.length - 1, Math.max(0, i)); const s = TOUR[i];
  if (tour.i >= 0 && tour.i !== i) heminiSound.play('page');
  tour.i = i; tour.copied = false; ui.step = i; tourSave(i === TOUR.length - 1 ? 99 : i); if (s.room) { ui.find = false; ui.tab = s.room; const g = s.key && rowsOf(PAGES[s.room](isLocked())).find(x => x.keys.includes(s.key)); if (g?.fold) ui.folds.add(g.fold); if (s.key) ui.at[s.room] = s.key; } else if (s.id !== 'find') ui.find = false;
  tour.was = !!s.done?.(); tour.done = tour.was; ui.side = narrowNow() && !!s.sheet; render(); const seen = s.at?.(); if (s.at && !(seen && (seen.getBoundingClientRect ? seen.getBoundingClientRect().width : seen.right - seen.left))) return goStep(i + dir, dir); { const e = s.at?.(); if (e?.scrollIntoView) e.scrollIntoView({ block: W.innerHeight <= 480 && e.offsetHeight < 90 ? 'center' : 'nearest' }); } renderTour(true); trackTour();
  if (s.id === 'vector') heminiVectorOffer.mark();
  if (s.keys) itemAt(s.key)?.querySelector('.item-b')?.focus({ preventScroll: true }); else footEl.querySelector('.b-go')?.focus({ preventScroll: true });
}
function stopTour(keep = true) { const s = stepNow(); ui.side = false; if (!keep || s?.id === 'bye') tourSave(99); tour.i = -1; ui.step = -1; ui.find = false; if (tour.raf) W.cancelAnimationFrame(tour.raf); tour.raf = 0; tour.box = null; spotEl.hidden = ringEl.hidden = tapEl.hidden = true; leadEl.removeAttribute('data-on'); footEl.hidden = true; footEl.innerHTML = ''; render(); }
// 面板里发生了什么，都来这里报一声
function tourSees(what) {
  if (tour.i < 0) return; const s = stepNow(); if (!tour.done && s.want?.(what)) { if (what === 'copied') tour.copied = true; W.setTimeout(() => tourWin(s), what.startsWith('try') ? 900 : what.startsWith('find') ? 700 : 260); }
}
function tourWin(s) { if (tour.i < 0 || stepNow() !== s || tour.done) return; tour.done = true; tour.was = false; heminiSound.play('win'); renderTour(); const r = tour.box; if (r) heminiFx.burst(r, host); footEl.querySelector('.b-go')?.focus({ preventScroll: true }); }
function tourCheck() { if (tour.i < 0) return; const s = stepNow(); if (!tour.done && s.done?.()) tourWin(s); }
// 刚才定下了什么，最后念一遍
function tourPicks() { const p = draft.prompts, name = (items, id) => items.find(x => x.id === id)?.label; return [['主角代笔', name(AGENCY_ITEMS, getAgency(p))], ['故事节奏', name(PACE_ITEMS, getPace(p))], ['文风', draft.style?.name || name(STYLE_ITEMS, getStyle(p))], ['自动归档', summaryEngine.readCfg().autoEnabled ? '开' : '关']].filter(x => x[1]); }
function renderTour(fresh = false) {
  const s = stepNow(); if (!s) return; const t = wordsOf(s), b = t.buttons || [], mid = !s.at, n = TOUR.length - 2, btn = (act, label, cls) => '<button type="button" class="' + cls + '" data-act="tour|' + act + '">' + esc(label) + '</button>'; spotEl.hidden = false; footEl.hidden = false; footEl.toggleAttribute('data-mid', mid); footEl.toggleAttribute('data-won', tour.done && !tour.was);
  const num = String(tour.i).padStart(2, '0'), done = tour.done, skin = s.id === 'skin' ? heminiTheme.status() : '', bars = '<div class="b-bar" data-key="bar" aria-hidden="true">' + Array.from({ length: n }, (_, k) => '<i' + (k + 1 < tour.i || (k + 1 === tour.i && (done || !t.task)) ? ' data-ok' : k + 1 === tour.i ? ' data-now' : '') + '></i>').join('') + '</div>';
  const task = t.task && !mid && skin !== 'busy' ? '<div class="b-task" data-key="task"' + (done ? ' data-ok' : '') + '><i aria-hidden="true"></i><p>' + esc(done ? (tour.was ? t.already || t.task : tour.copied ? t.copied : t.praise) : t.task) + '</p></div>' : '';
  const more = s.id === 'vector' && !done ? '<div class="b-ways" data-key="ways">' + btn('copy', b[0], 'b-way main') + btn('models', b[1], 'b-way') + btn('next', b[2], 'b-way') + '</div>' : s.id === 'doors' && !done ? '<div class="b-ways" data-key="ways">' + btn('win', b[0], 'b-way') + '</div>' : s.id === 'skin' && !done && skin !== 'busy' ? '<div class="b-ways" data-key="ways">' + btn('skinGo', SKIN_SAY[skin][1], 'b-way main') + btn('skinNo', GUIDE_TEXT.offerNo, 'b-way') + '</div>' : '';
  const foot = s.id === 'hello' ? btn('later', b[1], 'b-b') + btn('next', b[0], 'b-go') : s.id === 'bye' ? btn('stay', b[1], 'b-b') + btn('play', b[0], 'b-go') :
    (tour.i > 1 ? btn('back', '上一步', 'b-b') : '<span></span>') + (t.task && !done && skin !== 'busy' ? (['vector', 'skin'].includes(s.id) ? '' : btn('next', '跳过', 'b-b')) : btn('next', '下一步', 'b-go'));
  const head = mid ? '<div class="b-disc" data-key="disc" aria-hidden="true"><i></i><i></i><i></i>' + svgIcon('emblem') + '</div><h3>' + esc(t.title || '') + '</h3>' : '<div class="b-hd" data-key="hd"><b>' + num + '</b><h3>' + esc(t.title || '') + '</h3></div>' + bars;
  heminiMorph(footEl, '<div class="b-in" data-key="b-' + s.id + '">' + head + '<p class="b-t">' + esc(skin === 'busy' ? t.busy : skin === 'failed' ? GUIDE_TEXT.skinFail : t.text || '') + '</p>' + (s.id === 'bye' ? '<dl class="b-list">' + tourPicks().map(([k, v]) => '<div><dt>' + k + '</dt><dd>' + esc(v) + '</dd></div>').join('') + '</dl>' : '') + task + more + '</div><div class="b-foot" data-key="foot">' + foot + '</div>' + (mid ? '' : '<button type="button" class="b-x" data-act="tour|stop" aria-label="暂停引导" title="暂停引导，下次可继续"></button>'));
  if (fresh && s.id === 'bye') setSafeTimeout(() => { if (stepNow()?.id !== 'bye') return; const r = footEl.getBoundingClientRect(); heminiFx.burst(r, host); setSafeTimeout(() => heminiFx.burst(r, host), 260); holo?.pop(1); }, 240);
  if (fresh) { for (const el of [footEl, ringEl]) { el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); } } placeTour();
}
// 圈和气泡跟着目标走，目标动它们也动
function trackTour() { if (tour.raf) return; const step = () => { tour.raf = 0; if (tour.i < 0 || disposed) return; placeTour(); tour.raf = W.requestAnimationFrame(step); }; tour.raf = W.requestAnimationFrame(step); }
function placeTour() {
  const s = stepNow(); if (!s) return; const VW = dlg.clientWidth, VH = dlg.clientHeight, spot = s.at?.(), raw = spot && (spot.getBoundingClientRect ? spot.getBoundingClientRect() : spot), pad = 8;
  if (!raw || !(raw.right - raw.left)) { spotEl.style.clipPath = ''; ringEl.hidden = tapEl.hidden = true; leadEl.removeAttribute('data-on'); tour.box = null; footEl.style.transform = 'translate(' + Math.round((VW - footEl.offsetWidth) / 2) + 'px,' + Math.round((VH - footEl.offsetHeight) / 2) + 'px)'; return; }
  const goal = { left: Math.max(4, raw.left - pad), top: Math.max(4, raw.top - pad), right: Math.min(VW - 4, raw.right + pad), bottom: Math.min(VH - 4, raw.bottom + pad) }, was = tour.box, k = was && !calmNow() ? .2 : 1, r = {}; for (const n of ['left', 'top', 'right', 'bottom']) r[n] = was ? was[n] + (goal[n] - was[n]) * k : goal[n]; tour.box = r; ringEl.hidden = false;
  const f = v => v.toFixed(1); spotEl.style.clipPath = 'path(evenodd,"M0 0H' + VW + 'V' + VH + 'H0ZM' + f(r.left) + ' ' + f(r.top) + 'H' + f(r.right) + 'V' + f(r.bottom) + 'H' + f(r.left) + 'Z")'; ringEl.style.cssText = 'left:' + f(r.left) + 'px;top:' + f(r.top) + 'px;width:' + f(r.right - r.left) + 'px;height:' + f(r.bottom - r.top) + 'px';
  const hot = !tour.done && s.tap?.()?.getBoundingClientRect?.(); tapEl.hidden = !hot?.width; if (hot?.width) tapEl.style.transform = 'translate(' + Math.round(hot.left + hot.width / 2) + 'px,' + Math.round(hot.top + hot.height / 2) + 'px)';
  // 气泡放哪边：先看指定的，再挑放得下的
  const w = footEl.offsetWidth, h = footEl.offsetHeight, gap = VH <= 480 ? 14 : VW < 760 ? 22 : 40, room = { right: VW - goal.right - gap - w, left: goal.left - gap - w, bottom: VH - goal.bottom - gap - h, top: goal.top - gap - h }, side = [s.side, 'right', 'left', 'bottom', 'top'].find(x => x && room[x] >= 8) || (VH <= 480 ? (room.right > room.left ? 'right' : 'left') : 'bottom'), cx = (goal.left + goal.right) / 2, cy = (goal.top + goal.bottom) / 2, hold = (v, a, b) => Math.min(b, Math.max(a, v));
  const edge = VH <= 480 ? 8 : 12, x = hold(side === 'right' ? goal.right + gap : side === 'left' ? goal.left - gap - w : cx - w / 2, edge, VW - w - edge), y = hold(side === 'bottom' ? goal.bottom + gap : side === 'top' ? goal.top - gap - h : cy - Math.min(h / 2, 84), edge, VH - h - edge);
  footEl.dataset.side = side; footEl.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
  const flat = side === 'left' || side === 'right', ex = side === 'right' ? x : side === 'left' ? x + w : hold(cx, x + 24, x + w - 24), ey = side === 'bottom' ? y : side === 'top' ? y + h : y + 37, sx = flat ? (side === 'right' ? r.right + 5 : r.left - 5) : ex, sy = flat ? hold(ey, r.top + 10, r.bottom - 10) : side === 'bottom' ? r.bottom + 5 : r.top - 5, half = (sx + ex) / 2;
  leadEl.toggleAttribute('data-on', Math.abs(side === 'right' ? ex - sx : side === 'left' ? sx - ex : ey - sy) > 6); leadEl.firstElementChild.setAttribute('d', 'M' + f(sx) + ' ' + f(sy) + (flat ? 'H' + f(half) + 'V' + f(ey) + 'H' + f(ex) : 'V' + f(ey))); const dot = leadEl.lastElementChild; dot.setAttribute('cx', f(sx)); dot.setAttribute('cy', f(sy));
}
async function tourAct(act) {
  const s = stepNow(); if (!s) return;
  if (act === 'next') return s.id === 'bye' ? stopTour(false) : goStep(tour.i + 1, 1); if (act === 'back') return goStep(tour.i - 1, -1); if (act === 'later') { stopTour(); return; } if (act === 'stop') { stopTour(); showToast('引导已暂停，可从右上角继续'); return; } if (act === 'stay') return stopTour(false);
  if (act === 'skinGo') { skinAct('go'); return; } if (act === 'skinNo') { heminiTheme.answer(); return goStep(tour.i + 1, 1); }
  if (act === 'win') return tourWin(s); if (act === 'models') { externalProtocol?.action('models'); return; }
  if (act === 'copy') { try { await W.navigator.clipboard.writeText(GUIDE_TEXT.agentPrompt); } catch { const a = D.createElement('textarea'); a.value = GUIDE_TEXT.agentPrompt; a.style.cssText = 'position:fixed;opacity:0'; dlg.append(a); a.select(); let ok = false; try { ok = D.execCommand('copy'); } catch { } a.remove(); if (!ok) { showToast(GUIDE_TEXT.select, true); externalProtocol?.action('models'); return; } } return tourSees('copied'); }
  if (act === 'play') { tourSave(99); const how = heminiEntrances.has('bar') ? '最新回复下方的齿轮按钮' : '输入框左侧的魔法棒菜单'; ui.step = -1; teardown(false); try { W.toastr?.info('可通过' + how + '打开设置。', 'Hemini'); } catch { } }
}
