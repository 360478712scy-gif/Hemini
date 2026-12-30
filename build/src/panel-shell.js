// ── 深浅：默认跟随酒馆，所有 Hemini 窗口共用 ──
let themeMode = 'auto';
function readSavedTheme() {
  themeMode = 'auto';
  try {
    const savedT = W.localStorage.getItem(THEME_KEY);
    if (savedT === 'auto' || savedT === 'dark' || savedT === 'light') themeMode = savedT;
  } catch { }
}
readSavedTheme();

function detectHostLight() {
  try {
    const el = D.getElementById('chat') || D.body || D.documentElement;
    const cs = W.getComputedStyle(el).color || '';
    const nums = cs.match(/[\d.]+/g);
    if (!nums || nums.length < 3) return false;
    const scale = cs.startsWith('color(') ? 255 : 1;
    return (Number(nums[0]) * 0.213 + Number(nums[1]) * 0.715 + Number(nums[2]) * 0.072) * scale < 136;
  } catch {
    return false;
  }
}

function applyTheme(hostEl) {
  const isLight = themeMode === 'light' ? true : themeMode === 'dark' ? false : detectHostLight();
  hostEl.classList.toggle('light-ink', isLight);
  // 清理早期版本遗留的正文主题样式节点
  try {
    const stale = D.getElementById('hemini-prose-theme');
    if (stale) stale.remove();
  } catch { }
}
// 主按钮那一圈金环要靠一个能平滑变化的角度。只能登记在整页上，重复登记会报错，忽略即可。
try { W.CSS?.registerProperty?.({ name: '--hm-arc', syntax: '<angle>', inherits: false, initialValue: '0deg' }); } catch { }
// 开窗时光圈走到哪儿，内容就露到哪儿：圈的大小也要能平滑变化
// 窗跟着鼠标微微偏一点：这两个数只写在那几扇窗上，不往下传，不然鼠标每动一下整块面板都要重算
for (const name of ['--mx', '--my']) try { W.CSS?.registerProperty?.({ name, syntax: '<number>', inherits: false, initialValue: '0' }); } catch { }

// 数字和字母的字体只能登记在整页上，影子结构里的 @font-face 浏览器不认
try { if (![...D.fonts].some(f => /Hemini Num/.test(f.family))) { const f = new W.FontFace('Hemini Num', 'url(' + NUM_FONT + ')', { weight: '100 900' }); D.fonts.add(f); f.load().catch(() => {}); } } catch { }

const adapter = createAdapter();
const GUIDE_REVISION = 'hemini-guide-seen-v5';
const guideSeen = key => { try { return W.localStorage.getItem(key) === '1'; } catch { return true; } };
const usedBefore = () => ['v1', 'v2', 'v3', 'v4'].some(v => guideSeen('hemini-guide-seen-' + v));
function markGuideSeen() {
  try { for (const v of ['v1', 'v2', 'v4', 'v5']) W.localStorage.setItem('hemini-guide-seen-' + v, '1'); } catch { }
}
let lastPanelTab = 'write';

// 样式只解析一次，每次开窗直接拿来用
let panelSheet = null;
function dress(root, css) {
  try { if (!panelSheet) { panelSheet = new W.CSSStyleSheet(); panelSheet.replaceSync(css()); } root.adoptedStyleSheets = [panelSheet]; }
  catch { panelSheet = null; const st = D.createElement('style'); st.textContent = css(); root.appendChild(st); }
}
// 面板是一套浮在当前这个世界上的系统菜单：左边是你正在玩的这一局，中间一列圆钮，右边是清单和它的说明。
// 新手引导是同一套菜单上的一条任务线，用的是同一份设置和同一条样稿。
async function openPanel(opts = {}) {
if (activeTeardown) {
  try { activeTeardown(true); } catch { }
}
await heminiWorks.ready();
// 连点入口可能同时等工坊就绪。共用先打开的窗口，避免两个面板互相抢焦点。
if (runtimeDisposed || activeTeardown) return;
const TABS=heminiWorkLayer.tabs(), workLabels=new Map(), workDetail=new Map();
const titleOf=key=>(workLabels.get(key)||PANEL_TEXT[key])?.[0]||key;
const hintOf=key=>(workLabels.get(key)||PANEL_TEXT[key])?.[1]||'';
if (!TABS.some(t=>t.key===lastPanelTab)) lastPanelTab='write';
readSavedTheme();
// 先让光从点的地方走出去，再搭窗：搭窗要占住主线程一两百毫秒，慢电脑上更久
{ const tap = tapNow(), pale = tap && (themeMode === 'light' || themeMode !== 'dark' && detectHostLight()); if (tap) heminiForm.spark({ from: tap, light: pale, hoop: pale ? [236, 146, 24] : [240, 176, 83] }); }
const prevFocus = seatNow();
const host = D.createElement('div');
host.id = HOST_ID;
const root = host.attachShadow({ mode: 'open' });
dress(root, () => WINDOW_CSS + '\n' + SAMPLE_CSS + '\n' + PANEL_CSS);
applyTheme(host);
const workSkin=D.createElement('style');
workSkin.textContent=heminiWorkLayer.skin;
root.append(workSkin);

const dlg = D.createElement('dialog');
dlg.className = 'hub';
dlg.setAttribute('aria-label', 'Hemini 设置');
dlg.innerHTML =
  '<div class="world" aria-hidden="true"><div class="fx"></div></div>' +
  '<div class="deck">' +
    '<aside class="win self" id="hm-self" aria-label="当前游戏"></aside>' +
    '<nav class="rail" aria-label="设置分区"><div class="tabs" id="hm-tabs"></div></nav>' +
    '<section class="win list"><header class="win-hd"><h2 id="hm-heading" tabindex="-1">Hemini</h2><div class="state" id="hm-state" role="status"></div></header><div class="list-in" id="hm-list"></div></section>' +
    '<div class="sheet-dim" data-act="side"></div>' +
    '<section class="win card" id="hm-side" aria-label="设置说明与预览"><button type="button" class="sheet-x" data-act="side" aria-label="收起说明"></button><main class="detail" id="hm-detail" tabindex="-1"></main><header class="side-top" id="hm-side-top"></header><div class="side-body"></div></section>' +
    '<svg class="wires" aria-hidden="true"><path/><circle r="3.2"/><path class="run"/></svg>' +
  '</div>' +
  '<div class="brand" aria-hidden="true">' + svgIcon('emblem') + '<b>HEMINI</b></div>' +
  '<div class="top-tools"><div class="tools" id="hm-tools"></div><button type="button" class="close-btn" data-act="close" aria-label="关闭"></button></div>' +
  '<div class="spot" hidden></div><svg class="lead" aria-hidden="true"><path/><circle r="3.6"/></svg><i class="ring" hidden></i><i class="tap" hidden></i><section class="bub" id="hm-foot" role="dialog" aria-label="新手引导" hidden></section>' +
  '<div class="keys" aria-hidden="true">' + [[['num', '1 – 5'], '分类'], [['ArrowUp', '↑'], ['ArrowDown', '↓'], '选择'], [['ArrowLeft', '←'], ['ArrowRight', '→'], '调整'], [['/', '/'], '搜索'], [['z', /Mac/.test(W.navigator.platform) ? '⌘Z' : 'Ctrl Z'], '撤销'], [['Escape', 'Esc'], '关闭']].map(r => '<span>' + r.map(x => Array.isArray(x) ? '<kbd data-k="' + x[0] + '">' + x[1] + '</kbd>' : x).join('') + '</span>').join('') + '</div>' +
  '<button type="button" class="peek" id="hm-peek" data-act="side" hidden></button>';

const confirmDlg = D.createElement('dialog');
confirmDlg.className = 'confirm-dlg';
confirmDlg.setAttribute('aria-label', '确认操作');

const toastEl = D.createElement('div');
toastEl.className = 'hm-toast';
toastEl.setAttribute('role', 'status');
toastEl.setAttribute('aria-live', 'polite');
try { toastEl.setAttribute('popover', 'manual'); } catch { }
toastEl.hidden = true;

root.append(dlg, confirmDlg, toastEl);
heminiLayer().appendChild(host);

const $ = id => root.getElementById(id);
const headingEl = $('hm-heading'), stateEl = $('hm-state'), tabsEl = $('hm-tabs'), toolsEl = $('hm-tools');
const spotEl = dlg.querySelector('.spot'), ringEl = dlg.querySelector('.ring'), leadEl = dlg.querySelector('.lead'), tapEl = dlg.querySelector('.tap'), listEl = $('hm-list'), selfEl = $('hm-self'), wiresEl = dlg.querySelector('.wires'), deckEl = dlg.querySelector('.deck'), detailEl = $('hm-detail'), sideEl = $('hm-side'), sideTop = $('hm-side-top'), footEl = $('hm-foot'), peekEl = $('hm-peek');
const sideBody = sideEl.querySelector('.side-body'), fxEl = dlg.querySelector('.fx');
// 新版 Chromium 的 zoom 不影响位置换算，才用两倍精度排版（见 system.css）。
if ('currentCSSZoom' in W.Element.prototype && /Chrome\//.test(W.navigator.userAgent)) deckEl.setAttribute('data-fine', '');
let fx = null;

// ── 运行态 ── saved 是已经写进预设的，draft 是眼前选的。两边不一样就自动写过去。
let env = null, saved = null, draft = null;
const styles = heminiKits.styles;
const ui = { tab: TABS.some(t => t.key === roomOf(opts.tab)) ? roomOf(opts.tab) : lastPanelTab, at: opts.at && opts.tab ? { [roomOf(opts.tab)]: opts.at } : {}, folds: new Set(), more: new Set(), scrolls: {}, find: false, query: '',
  side: false, kit: '', styleEdit:null, styleQuery:'', step: opts.guide ? 0 : -1, lastEffort: 'auto', shown: '' };
const past = [];
let opened = null, sample = null, disposed = false, toastTimer = null, confirmAction = null, noteTimer = null, untilt = null;
let writing = null, writeTimer = 0, trouble = '', touched = false, stopFade = null, sizeWatch = null, peekTimer = 0;
const guiding = () => ui.step >= 0;
const calmNow = () => !!W.matchMedia?.('(prefers-reduced-motion: reduce)').matches || !!D.body?.classList.contains('reduced-motion');      // 酒馆自己的「减少动态效果」也算
let holo = null, lower = null;

function setSafeTimeout(fn, ms) { return typeof setTimeoutSafe === 'function' ? setTimeoutSafe(fn, ms) : setTimeout(fn, ms); }

function showToast(msg, isErr) {
  if (disposed) return;
  if (toastTimer) { try { clearTimeout(toastTimer); } catch { } toastTimer = null; }
  toastEl.textContent = String(msg || '');
  toastEl.classList.toggle('err', !!isErr); if (isErr) heminiSound.play('bad');
  toastEl.hidden = false;
  try { toastEl.showPopover?.(); } catch { }
  toastEl.classList.add('show');
  toastTimer = setSafeTimeout(() => {
    toastEl.classList.remove('show');
    toastTimer = setSafeTimeout(() => {
      try { toastEl.hidePopover?.(); } catch { }
      toastEl.hidden = true;
    }, 220);
  }, isErr ? 3600 : 2400);
}

function teardown(byCleanup) {
  if (disposed) return;
  // 刚改完就关窗口也不会丢：窗口先收走，写入在后面做完，写不上再提醒。
  if (pending()) flush(true);
  disposed = true; untilt?.(); unwatchTheme(); unkit(); if (heminiKits.hands.open === kitHand) heminiKits.hands.open = null;
  if (guiding()) markGuideSeen();
  if (!guiding()) lastPanelTab = ui.tab;
  if (activeTeardown === closeSelf) { activeTeardown = null; activePanelRefresh = null; activePanelToast = null; }
  for (const t of [toastTimer, noteTimer, peekTimer]) if (t) try { clearTimeout(t); } catch { }
  sample?.stop(); stopFade?.(); sizeWatch?.disconnect(); if (tour.raf) W.cancelAnimationFrame(tour.raf); if (buildRaf) W.cancelAnimationFrame(buildRaf);
  W.removeEventListener('pagehide', leave);
  try { if (confirmDlg.open) confirmDlg.close(); } catch { }
  lower?.(); heminiForm.stop(); const out = () => { fx?.stop(); holo?.stop(); try { host.remove(); } catch { } };
  // 收场：三扇窗、圆钮、关闭键在同一刻碎开，字、背景的暗色和模糊跟着一起退，全部赶在碎片散完之前走完。这时已经可以接着用酒馆
  let rest = 0; if (!byCleanup && dlg.open && !calmNow()) try {
    const box = q => [...dlg.querySelectorAll(q)].map(x => x.getBoundingClientRect()).filter(r => r.width > 9 && r.height > 9 && r.top < W.innerHeight), gone = box('.win'), bits = box('.orb-i,.close-btn').map(r => ({ left: r.left, top: r.top, width: r.width, height: r.width, round: true })), look = { light: host.classList.contains('light-ink'), hoop: W.getComputedStyle(host).getPropertyValue('--hoop').trim() || '240,176,83' };
    host.id = HOST_ID + '-out'; dlg.style.pointerEvents = 'none'; dlg.removeAttribute('data-form'); dlg.removeAttribute('data-opening'); rest = 400;
    heminiFx.shatter([...gone, ...bits], host, breakAt || { x: Math.max(...gone.map(r => r.right)), y: Math.min(...gone.map(r => r.top)) }, look).then(() => dlg.setAttribute('data-leave', ''));
  } catch { }
  try { tavernLook.cancel(); } catch { }
  if (rest) setTimeout(out, rest); else out();
  stateGuard.closedByCleanup = !!byCleanup && !!stateGuard.open;
  stateGuard.open = false;
  stateGuard.closedAt = Date.now();
  if (!byCleanup) sitBack(prevFocus);
}
const closeSelf = byCleanup => teardown(byCleanup);
// 面板开着时换方案，走面板这边：能撤销，画面跟着变
const kitHand = k => { if (disposed || !env || !draft) return; const s = kitState(); remember(); const to = heminiCompat.mask(heminiKits.onto(k.state, s)); if (k.id) heminiKits.mind(s); restore({ ...snapshot(), draft: { style:to.style, prompts: to.prompts, params: env.canWriteParams ? to.params : draft.params, regexes: env.canWriteRegex ? to.regexes : draft.regexes, bdsmPref: to.bdsmPref, words: HeminiWords.fields(to.protocol || externalProtocol?.getConfig()) }, protocol: to.protocol, native: to.native ?? nativeReasoningView.isHidden() }); };
heminiKits.hands.open = kitHand; const unkit = heminiKits.onChange(remote => {
  if (disposed || !env || !draft) return;
  if (remote && styles.same(saved.style,draft.style)) draft.style=saved.style=styles.active();
  if (ui.tab === 'write') render();
});
const leave = () => { if (pending()) flush(true); };
activeTeardown = closeSelf;
activePanelRefresh = scope => {
  if (disposed || !env || !draft) return;
  if (scope === 'archive' && ui.tab !== 'memory' && !guiding()) return;
  render();
};
activePanelToast = (msg, isErr) => { if (!disposed) showToast(msg, !!isErr); };
const unwatchTheme = heminiTheme.watch(() => themeMoved());

function openConfirm(o) {
  confirmAction = o;
  confirmDlg.classList.remove('offer'); confirmDlg.setAttribute('aria-label', '确认操作');
  confirmDlg.innerHTML =
    '<div class="dialogue"><header><div class="hd-title"><h2>' + esc(o.title) + '</h2></div></header>' +
      '<div class="detail"><p class="confirm-copy">' + esc(o.text) + '</p></div>' +
      '<footer class="modal-foot"><button type="button" class="verdict yes' + (o.danger ? ' danger' : '') + '" data-cact="ok"><i></i>' + esc(o.okText || '确认') + '</button>' +
        '<button type="button" class="verdict no" data-cact="cancel"><i></i>' + esc(o.cancelText || '取消') + '</button></footer></div>';
  if (!confirmDlg.open) heminiForm.sheet(confirmDlg);
  confirmDlg.querySelector('[data-cact=cancel]')?.focus();
}
function closeConfirm() {
  const was = confirmAction;
  confirmAction = null;
  try { if (confirmDlg.open) { heminiForm.unsheet(confirmDlg); confirmDlg.close(); } } catch { }
  try { was?.onClose?.(); } catch { }
}

// ── 自动保存 ── 选完就算数，不用再点保存。连着改会并成一次写入，同一时刻只写一次。
const copyState = s => ({ style:s.style ?? null, prompts: { ...s.prompts }, params: { ...s.params }, regexes: { ...s.regexes }, bdsmPref: s.bdsmPref, words: { ...s.words }, own: s.own ?? null });
// 手改过的篇幅要交给面板时，等填的数字有效了再换，免得原来的内容先没了
const ownMoves = s => !same(saved.own, s.own) && !(s.own === null && wordStatus(s).error);
const canEdit = () => !!env?.isHemini && !!env.canWritePrompts;
function pending() {
  if (!env || !saved || !draft || !canEdit()) return false;
  const diff = computeDiff(saved, draft, env);
  return !styles.same(saved.style,draft.style) || ownMoves(draft) || diff.count - (diff.wordsChanged && wordStatus().error ? 1 : 0) > 0;
}
function flush(quiet = false) {
  if (writeTimer) { clearTimeout(writeTimer); writeTimer = 0; }
  if (writing) return writing;
  if (!pending()) {
    // 自动保存开始前改回原值，仍要清掉“正在保存”。
    if (!quiet && !disposed) renderState();
    return Promise.resolve(true);
  }
  writing = (async () => {
    // 先让一步：有的改动不用写预设，一口气就做完了，不让这一步，下面清掉的“正在保存”会被外面这句赋值又盖回去
    await null;
    try {
      while (pending()) {
        const diff = computeDiff(saved, draft, env), next = copyState(draft);
        const inPreset = Object.keys(diff.prompts).length || Object.keys(diff.params).length || Object.keys(diff.regexes).length;
        const res = inPreset ? await adapter.save(env, diff.prompts, diff.params, diff.regexes) : null;
        if (Object.keys(diff.regexes).length) nativeReasoningView.sync();
        heminiCompat.touched(diff.prompts, diff.regexes); heminiChatCss.sync(); heminiCast.sync();
        const changeOwner = ownMoves(next);
        if (changeOwner) await HeminiWords.store(adapter.getST(), next.own); else next.own = saved.own;
        if (diff.wordsChanged) {
          const patch = HeminiWords.inspect(next.words, wordCap()).patch;
          if (patch) next.words = HeminiWords.fields(externalProtocol.setConfig(patch));
          else next.words = { ...saved.words };
        }
        if (diff.wordsChanged || changeOwner || inPreset) externalProtocol?.syncWords?.(adapter.getST()?.chatCompletionSettings);
        if (diff.bdsmPrefChanged) writeBdsmPref(next.bdsmPref);
        if (!styles.same(saved.style,next.style)) styles.select(next.style);
        saved = next;
        trouble = res?.note?.includes('手动') ? res.note : '';
      }
      try { quickBar.sync(); } catch { }
      return true;
    } catch (err) {
      trouble = String(err?.message || err || '未知错误');
      if (quiet && disposed) try { W.toastr?.error('保存失败：' + trouble, 'Hemini'); } catch { }
      return false;
    } finally {
      writing = null;
      if (!disposed) { renderState(); if (pending() && !trouble) queue(); }
    }
  })();
  if (!quiet) renderState();
  return writing;
}
function queue() {
  if (writeTimer) clearTimeout(writeTimer);
  writeTimer = setTimeout(() => { writeTimer = 0; flush(); }, 650);
  renderState();   // 还没写进去之前如实显示「正在保存」
}

// ── 撤销 ── 不管改的是预设、消息整理、归档还是外观，都能一步一步退回去。
function snapshot() {
  return { draft: copyState(draft), protocol: externalProtocol?.getConfig?.() || null, archive: summaryEngine.readCfg(),
    tone: themeMode, look: tavernLook.read(), doors: Object.fromEntries(heminiEntrances.ids.map(id => [id, heminiEntrances.has(id)])),
    native: nativeReasoningView.isHidden(), auto: externalUpdater?.readAutoUpdate?.(), sound: heminiSound.isOn(), type: heminiType.all(), card: heminiCompat.save() };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function remember(slot = '') { holo?.pop(.8);
  const last = past.at(-1);
  // 拖滑杆、连点加减算一步。
  if (slot && last?.slot === slot && Date.now() - last.at < 1600) { last.at = Date.now(); return; }
  past.push({ slot, at: Date.now(), state: snapshot() });
  if (past.length > 60) past.shift();
  touched = true;
}
function restore(s) {
  if (canEdit()) draft = copyState('own' in s.draft ? s.draft : { ...s.draft, own: draft.own });
  if (s.protocol && !same(s.protocol, externalProtocol.getConfig())) {
    externalProtocol.setConfig(s.protocol);
    if (!HeminiWords.changed(saved.words, s.draft.words)) saved.words = { ...s.draft.words };
  }
  if (!same(s.archive, summaryEngine.readCfg())) summaryEngine.updateCfg(s.archive);
  if (s.tone !== themeMode || s.look !== tavernLook.read()) tavernLook.commit(s.tone, s.look);
  // 先开后关，免得碰上“至少留一个入口”的限制。
  for (const on of [true, false]) for (const id of heminiEntrances.ids) if (s.doors[id] === on && heminiEntrances.has(id) !== on) heminiEntrances.toggle(id);
  if (nativeReasoningView.available() && s.native !== nativeReasoningView.isHidden()) nativeReasoningView.toggle();
  if (s.auto != null && s.auto !== externalUpdater?.readAutoUpdate?.()) externalUpdater.setAutoUpdate(s.auto);
  if (s.sound !== heminiSound.isOn()) heminiSound.set(s.sound);
  for (const k of ['font', 'line']) if (s.type) heminiType.set(k, s.type[k]);
  heminiCompat.load(s.card);
  changed();
}
function undo() {
  heminiSound.play('undo'); let step = past.pop();
  while (step && same(step.state, snapshot())) step = past.pop();
  if (!step) { render(); return; }
  restore(step.state);
  showToast('已撤销上一步修改');
}
function changed() {
  pulse = true;
  trouble = '';
  touched = true;
  render();
  if (pending()) queue();
}

let breakAt = null, pulse = false;
function requestClose(e) {
  if (e && Number.isFinite(e.clientX) && (e.clientX || e.clientY)) breakAt = { x: e.clientX, y: e.clientY };
  heminiSound.play('close');
  teardown(false);
}

// ── 开窗 ── 内容先按最后的样子摆好，再由一圈光从点的地方荡出去，走到哪儿，那儿的晶片就落位、冷却、透出内容。
// 窗是斜着放的，四个角要靠四枚看不见的小点去量。几扇窗的点一起放、一起量、一起拿走，浏览器只算一遍
function corners(wins, o) {
  const put = win => [[0, 0], [1, 0], [1, 1], [0, 1]].map(([x, y]) => { const i = D.createElement('i'); i.style.cssText = 'position:absolute;width:0;height:0;' + (x ? 'right:0;' : 'left:0;') + (y ? 'bottom:0' : 'top:0'); win.append(i); return i; }), all = wins.map(put), q = all.map(at => at.map(i => { const r = i.getBoundingClientRect(); return [r.left - o.left, r.top - o.top]; })); all.flat().forEach(i => i.remove()); return q;
}
let entered = false, aloft = null;
function enter(tap) {
  if (entered || disposed) return; entered = true;
  const done = () => { if (disposed) return; dlg.removeAttribute('data-opening'); if (sample) drawWire(); };
  try { fx = heminiFx.motes(fxEl, host); } catch { }
  heminiSound.play('open');
  if (calmNow()) return done();
  const o = dlg.getBoundingClientRect(), from = tap ? { x: tap.x - o.left, y: tap.y - o.top } : { x: o.width * .5, y: o.height * .5 }, seen = [...dlg.querySelectorAll('.win')].filter(w => { const r = w.getBoundingClientRect(); return r.width > 9 && r.height > 9 && r.top < o.bottom - 9 && W.getComputedStyle(w).visibility !== 'hidden'; });
  const where = seen.map(w => w.getBoundingClientRect()), orbs = [...tabsEl.querySelectorAll('.orb-i')].map(x => x.getBoundingClientRect()), panes = corners(seen, o), hoop = W.getComputedStyle(host).getPropertyValue('--hoop').split(',').map(Number);
  dlg.style.setProperty('--ox', from.x + 'px'); dlg.style.setProperty('--oy', from.y + 'px');
  for (const [i, w] of seen.entries()) { const r = where[i]; w.style.setProperty('--ox', (from.x - r.left + o.left).toFixed(1) + 'px'); w.style.setProperty('--oy', (from.y - r.top + o.top).toFixed(1) + 'px'); }
  const tall = orbs.length > 1 && orbs.at(-1).top > orbs[0].bottom, thread = tall ? { x: orbs[0].left + orbs[0].width / 2 - o.left, top: Math.max(0, orbs[0].top - o.top - 90), bottom: orbs.at(-1).bottom - o.top + 26 } : null;
  // 光从上往下落，走到哪颗圆钮，哪颗才亮。圆钮等距排着，只记头一颗的时刻和每颗差多少，写在外框上，清单重画时不会丢
  if (thread) { const lit = i => .012 + .228 * (orbs[i].top + orbs[i].height / 2 - o.top - thread.top) / (thread.bottom - thread.top); tabsEl.style.setProperty('--l0', lit(0).toFixed(3) + 's'); tabsEl.style.setProperty('--l1', (lit(1) - lit(0)).toFixed(3) + 's'); }
  dlg.setAttribute('data-form', ''); fx?.more(900, 10); setSafeTimeout(() => { if (!disposed) holo?.replay(); }, 360);
  heminiForm.settle(dlg, 1300, () => { if (disposed) return; dlg.removeAttribute('data-form'); done(); });
  aloft = heminiForm.along(dlg.querySelector('.world')?.getAnimations?.().find(a => a.animationName === 'hm-dim'), { panes, from, thread, light: host.classList.contains('light-ink'), hoop }, dlg);
}

/* @panel-room */
/* @panel-pages */
/* @panel-sides */
/* @panel-guide */
/* @panel-events */

// ── 读入设置并打开 ──
const tap = tapNow();
detailEl.innerHTML = '<p class="sec-note">正在读取当前预设…</p>';
dlg.setAttribute('data-opening', '');
lower = heminiForm.raise(dlg);
W.addEventListener('pagehide', leave);
stateGuard.open = true;
headingEl.focus({ preventScroll: true });
renderTabs(); enter(tap);

try {
  // 窗先飞起来，里面的内容等晶片上路了再填：晶片在后台线程里飞，这边再忙也不会让它卡一下
  const shown = () => new Promise(r => { const go = () => { clearTimeout(t); setTimeout(r, 0); }, t = setTimeout(r, 160); W.requestAnimationFrame(go); });
  await shown(); if (aloft) { await Promise.race([aloft, new Promise(r => setTimeout(r, 400))]); await shown(); }      // 最后这一帧，是等画布重新升到窗的上面
  if (disposed) return;
  await HeminiWords.heal(adapter.getST()).catch(err => console.warn('Hemini 更新篇幅条目', err));
  if (disposed) return;
  env = await adapter.load();
  if (disposed) return;
  const start = { style:styles.active(), prompts: env.prompts, params: env.params, regexes: env.regexes, bdsmPref: readBdsmPref(), words: HeminiWords.fields(externalProtocol?.getConfig()), own: env.kind === 'st' ? HeminiWords.own(adapter.getST()?.chatCompletionSettings) : null };
  saved = copyState(start);
  draft = copyState(start);
  opened = snapshot();
  sample = createSample(sideBody.appendChild(D.createElement('div')), { badge: () => summaryEngine.getBadge(), scroller: () => sideBody });
  if (W.ResizeObserver) {
    // 手机弹出键盘，窗口一下子矮了：正在填的那一格滚到看得见的地方
    let tall = W.innerHeight;
    sizeWatch = new W.ResizeObserver(() => {
      if (disposed) return; settle(); const shorter = W.innerHeight < tall; tall = W.innerHeight;
      if (shorter && root.activeElement?.matches?.('input:not([type=range]), textarea')) W.requestAnimationFrame(() => root.activeElement?.scrollIntoView?.({ block: 'nearest' }));
    });
    sizeWatch.observe(dlg);
    sizeWatch.observe(detailEl);
  }
  render({ fresh: true });
  if (guiding()) setSafeTimeout(() => { if (!disposed) startTour(tourLeft()); }, 1080);
  // 开窗的动画走完再问要不要装配套主题；正在引导的，引导里有专门的一步
  heminiTheme.look().then(st => setSafeTimeout(() => { if (!disposed && !guiding() && !ui.find && (opts.offer || (st === 'none' && !heminiTheme.asked()))) offerTheme(); }, 1500));
} catch (err) {
  if (disposed) return;
  console.warn('Hemini', err);
  detailEl.innerHTML = '<div class="banner warn">预设读取失败。<small>' + esc(err?.message || err || '未知错误') + '</small></div>';
}
} // end openPanel
