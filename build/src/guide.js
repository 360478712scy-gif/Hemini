// ── 新手引导 · 并肩标注（潮痕 v3）──────────────────────────────────────────
// 模块登记（对应 astra/UI_LANGUAGE.md §16 五个旋钮）：
// · Hemini 新手引导  主角物 引导票卡（编号票头 + 撕票虚线 + 底部潮位刻度）
//                    舞台图 无（复用设置面板的离屏织纹纸底；轻遮罩下保留酒馆原画面）
//                    主色线 黄铜 --brass（取景框四角、指引线、当前刻度）
//                    节奏   安静克制（框与卡 0.45s 滑移，线条 0.5s 描出，响应 prefers-reduced-motion）
//                    专属记号 取景框四角括号 + 从票卡描向目标的一笔指引线
// 文案来自《新手引导文案与接入说明.md》（Gemini 定稿）。
// 本段由 build.mjs 拼进设置面板脚本尾部，直接复用面板里的 W / D / cleanupFns / quickBar / summaryEngine 等。
// 原则：任何一步找不到目标就退成居中票卡；任何异常都只会让引导提前收起，绝不卡住酒馆。
const GUIDE_HOST_ID = 'hemini-guide-host';
const GUIDE_SEEN_KEY = 'hemini-guide-seen-v1';

const GUIDE_CSS = `
:host {
  all: initial;
  display: contents;
  color-scheme: dark;
  --surface: #141b1d;
  --raise: #1b2426;
  --sunk: #0a0f10;
  --ink: #ece7da;
  --ink2: #c2c6ba;
  --ink3: #a1a89d;
  --line: rgba(236, 231, 218, .11);
  --line2: rgba(236, 231, 218, .22);
  --line3: rgba(236, 231, 218, .42);
  --brass: #dba85c;
  --rose: #f0758a;
  --brass-wash: rgba(219, 168, 92, .13);
  --fill: #dba85c;
  --on-fill: #17110a;
  --shade: rgba(4, 7, 8, .52);
  --drop: rgba(0, 0, 0, .5);
  --serif: "Songti SC", "Source Han Serif SC", "Noto Serif CJK SC", "Noto Serif SC", "STZhongsong", "STSong", "SimSun", serif;
  --sans: "PingFang SC", "HarmonyOS Sans SC", "MiSans", "Microsoft YaHei UI", "Microsoft YaHei", system-ui, sans-serif;
  --num: "Didot", "Bodoni 72", "Bodoni MT", "Palatino Linotype", "Book Antiqua", "Noto Serif", Georgia, "Songti SC", serif;
  --ease: cubic-bezier(.2, .7, .2, 1);
  --ft: 56px;
}
:host(.light-ink) {
  color-scheme: light;
  --surface: #f6f1e6;
  --raise: #fffaf0;
  --sunk: #ebe4d3;
  --ink: #27231c;
  --ink2: #4e493d;
  --ink3: #615b4c;
  --line: rgba(39, 35, 28, .13);
  --line2: rgba(39, 35, 28, .27);
  --line3: rgba(39, 35, 28, .48);
  --brass: #7d5010;
  --rose: #a3203f;
  --brass-wash: rgba(125, 80, 16, .1);
  --fill: #d9a44c;
  --on-fill: #1c1408;
  --shade: rgba(52, 42, 24, .3);
  --drop: rgba(60, 46, 20, .26);
}
* { box-sizing: border-box; min-width: 0; }
[hidden] { display: none !important; }
dialog.g {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  height: 100dvh;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  border: 0;
  background: transparent;
  overflow: hidden;
  color: var(--ink);
  font: 14px/1.7 var(--sans);
  letter-spacing: .02em;
  outline: none;
  -webkit-font-smoothing: antialiased;
  -webkit-tap-highlight-color: transparent;
  transition: opacity .18s;
}
:host(.light-ink) dialog.g { -webkit-font-smoothing: auto; }
dialog.g[open] { display: block; animation: g-show .22s ease-out both; }
dialog.g.leaving { opacity: 0; }
dialog.g::backdrop { background: transparent; }
@keyframes g-show { from { opacity: 0; } }

/* 轻遮罩：整屏一层半透明，挖掉目标那一块（SVG 奇偶填充），酒馆画面仍看得见。
   不用“超大阴影”的写法：高分屏手机上那种阴影会超出可绘制尺寸被整块丢掉。 */
.g-shade {
  position: absolute;
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.g-shade path { fill: var(--shade); fill-rule: evenodd; }
.g.tracking .g-card { transition-duration: .12s; }
.g.instant .g-card { transition: none; }

/* 取景框与指引线 */
.g-ink {
  position: absolute;
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  overflow: visible;
}
.g-ink path { fill: none; vector-effect: non-scaling-stroke; }
.g-hair {
  stroke: var(--brass);
  stroke-width: 1;
  opacity: .5;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  animation: g-draw .6s .12s var(--ease) forwards;
}
.g-corners {
  transform-box: fill-box;
  transform-origin: center;
  opacity: 0;
  animation: g-pop .38s .08s var(--ease) forwards, g-breath 2.6s 1.2s ease-in-out infinite;
}
.g-corners path { stroke: var(--brass); stroke-width: 2; stroke-linecap: square; }
.g-ring.sub .g-hair { opacity: .32; }
.g-ring.sub .g-corners { animation-delay: .5s, 1.6s; }
.g-ring.sub .g-hair { animation-delay: .55s; }
.g-line {
  stroke: var(--brass);
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-dasharray: 1;
  stroke-dashoffset: 1;
  animation: g-draw .55s .32s var(--ease) forwards;
}
.g-head {
  stroke: var(--brass);
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: 0;
  animation: g-fade .2s .8s forwards;
}
.g-pin { fill: var(--brass); opacity: 0; animation: g-fade .2s .3s forwards; }
@keyframes g-draw { to { stroke-dashoffset: 0; } }
@keyframes g-pop { from { opacity: 0; transform: scale(1.14); } to { opacity: 1; transform: none; } }
@keyframes g-breath { 0%, 100% { opacity: 1; } 50% { opacity: .45; } }
@keyframes g-fade { to { opacity: 1; } }

/* 引导票卡 */
.g-card {
  position: absolute;
  left: 0;
  top: 0;
  width: 380px;
  display: flex;
  flex-direction: column;
  pointer-events: auto;
  filter: drop-shadow(0 20px 34px var(--drop));
  transition: transform .45s var(--ease);
}
.g-sheet {
  display: flex;
  flex-direction: column;
  min-height: 0;
  flex: 1 1 auto;
  background: var(--surface) var(--grain, none) 0 0/192px 192px;
  background-blend-mode: soft-light;
  box-shadow: inset 0 0 0 1px var(--line2);
  -webkit-mask:
    radial-gradient(circle 7px at 0 calc(100% - var(--ft)), transparent 6.5px, #000 7px) 0 0/51% 100% no-repeat,
    radial-gradient(circle 7px at 100% calc(100% - var(--ft)), transparent 6.5px, #000 7px) 100% 0/51% 100% no-repeat;
  mask:
    radial-gradient(circle 7px at 0 calc(100% - var(--ft)), transparent 6.5px, #000 7px) 0 0/51% 100% no-repeat,
    radial-gradient(circle 7px at 100% calc(100% - var(--ft)), transparent 6.5px, #000 7px) 100% 0/51% 100% no-repeat;
}
.g-sheet::before {
  content: "";
  display: block;
  flex: none;
  height: 2px;
  background: var(--brass);
  opacity: .85;
}
.g-hd {
  flex: none;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 12px 0 22px;
}
.g-no {
  display: inline-flex;
  align-items: baseline;
  gap: 3px;
  font: 400 13px/1 var(--num);
  letter-spacing: .06em;
  color: var(--ink3);
  font-variant-numeric: lining-nums tabular-nums;
}
.g-no b { font-size: 24px; font-weight: 400; color: var(--brass); letter-spacing: .02em; }
.g-tag {
  padding-left: 12px;
  border-left: 1px solid var(--line2);
  font: 600 12.5px/1.3 var(--serif);
  letter-spacing: .16em;
  color: var(--ink2);
  white-space: nowrap;
}
.g-skip {
  margin-left: auto;
  min-height: 32px;
  padding: 0 8px;
  font-size: 12.5px;
  letter-spacing: .08em;
  color: var(--ink3);
}
.g-skip:hover { color: var(--brass); }
.g-title {
  flex: none;
  margin: 12px 22px 0;
  font: 600 19px/1.45 var(--serif);
  letter-spacing: .06em;
  color: var(--ink);
}
.g-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  margin-top: 8px;
  padding: 0 22px 16px;
  font-size: 13.5px;
  line-height: 1.78;
  color: var(--ink2);
  scrollbar-width: thin;
  scrollbar-color: var(--line2) transparent;
}
.g-body p { margin: 0; text-wrap: pretty; }
.g-body p + p, .g-body p + ul, .g-body ul + p, .g-body .g-mock + p, .g-body p + .g-mock { margin-top: .65em; }
.g-body b { color: var(--ink); font-weight: 600; }
.g-body ul { list-style: none; margin: .5em 0 0; padding: 0; display: grid; gap: .3em; }
.g-body li { position: relative; padding-left: 1.15em; }
.g-body li::before {
  content: "";
  position: absolute;
  left: 0;
  top: .9em;
  width: .6em;
  height: 1px;
  background: var(--brass);
}
.g-body .rose { color: var(--rose); }
.k {
  display: inline-block;
  padding: 0 .45em;
  border: 1px solid var(--line2);
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--ink);
  white-space: nowrap;
}
.g-hint {
  font-size: 12.5px;
  color: var(--ink3);
}
.g-swap { animation: g-in .3s var(--ease) both; }
@keyframes g-in { from { opacity: 0; transform: translateY(4px); } }

/* 位置示意（找不到真实底栏时） */
.g-mock {
  padding: 10px 12px 9px;
  border: 1px dashed var(--line2);
  background: var(--sunk);
}
.g-mock-cap { font-size: 12px; line-height: 1.55; color: var(--ink3); margin-bottom: 8px; }
.g-mock-prose { display: grid; gap: 5px; margin-bottom: 8px; }
.g-mock-prose i { display: block; height: 4px; background: var(--line); }
.g-mock-prose i:nth-child(2) { width: 82%; }
.g-mock-prose i:nth-child(3) { width: 64%; }
.m-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 6px;
  padding-top: 6px;
  border-top: 1px solid var(--line);
  font-size: 11px;
  line-height: 1.4;
  color: var(--ink2);
}
.m-lbl { font-family: var(--serif); font-weight: 600; letter-spacing: .08em; color: var(--ink3); }
.m-seg { display: inline-flex; border: 1px solid var(--line2); }
.m-seg span { min-width: 18px; padding: 0 4px; text-align: center; border-right: 1px solid var(--line); }
.m-seg span:last-child { border-right: 0; }
.m-seg span.on { color: var(--ink); background: rgba(128, 128, 128, .14); font-weight: 600; }
.m-btn { padding: 0 5px; border: 1px solid var(--line2); }
.m-sep { width: 1px; height: 10px; background: var(--line2); }
.m-right { margin-left: auto; display: inline-flex; align-items: center; gap: 7px; color: var(--ink3); }
.m-right svg, .k.ico svg { width: 12px; height: 12px; fill: none; stroke: currentColor; stroke-width: 1.3; stroke-linecap: round; stroke-linejoin: round; }
.k.ico svg { width: 13px; height: 13px; vertical-align: -2px; }
.m-hl { outline: 1.5px solid var(--brass); outline-offset: 2px; }

/* 第 7 步 · 自动总结配置 */
.f-row {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 0;
  border-top: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
  margin-top: .8em;
}
.f-copy { flex: 1; display: grid; gap: 2px; }
.f-copy b { font-size: 14px; }
.tag {
  display: inline-block;
  margin-left: 8px;
  padding: 0 6px;
  font-size: 11.5px;
  line-height: 1.6;
  font-weight: 400;
  letter-spacing: .06em;
  vertical-align: 1px;
  background: var(--brass-wash);
  color: var(--brass);
}
.f-note {
  margin-top: .7em;
  padding: 8px 10px;
  border-left: 2px solid var(--brass);
  background: var(--brass-wash);
  font-size: 12.5px;
  line-height: 1.7;
  color: var(--ink2);
}
.f-sec {
  margin: 1.1em 0 .45em;
  font: 600 13px/1.4 var(--serif);
  letter-spacing: .14em;
  color: var(--ink);
}
.f-opts { display: grid; border-top: 1px solid var(--line); }
.f-opt {
  display: grid;
  grid-template-columns: 2em 1fr;
  align-items: start;
  gap: 4px;
  min-height: 0;
  padding: 8px 6px 8px 0;
  border-bottom: 1px solid var(--line);
  text-align: left;
  justify-content: stretch;
  color: var(--ink2);
  box-shadow: inset 0 0 0 transparent;
}
.f-opt .f-n { font: 400 17px/1.2 var(--num); color: var(--ink3); text-align: center; padding-top: 1px; }
.f-opt .f-t { display: grid; gap: 1px; }
.f-opt .f-t b { font-weight: 600; color: var(--ink2); }
.f-opt .f-t small { font-size: 12px; line-height: 1.5; color: var(--ink3); }
.f-opt:hover .f-t b { color: var(--ink); }
.f-opt[aria-checked="true"] { box-shadow: inset 2px 0 0 var(--brass); background: var(--brass-wash); }
.f-opt[aria-checked="true"] .f-n { color: var(--brass); }
.f-opt[aria-checked="true"] .f-t b { color: var(--ink); }
.f-extra { margin-top: 8px; }
.f-extra input, .f-extra select {
  width: 100%;
  height: 36px;
  padding: 0 10px;
  border: 1px solid var(--line2);
  border-radius: 0;
  background: var(--sunk);
  color: var(--ink);
  font: 13px/1.4 var(--sans);
  outline: none;
}
.f-extra input:focus, .f-extra select:focus { border-color: var(--brass); }
.f-extra small { display: block; margin-top: 4px; font-size: 12px; line-height: 1.55; color: var(--ink3); }

/* 底栏：撕票虚线 + 潮位刻度 + 按钮 */
.g-ft {
  position: relative;
  flex: none;
  height: var(--ft);
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 14px 0 22px;
}
.g-ft::before {
  content: "";
  position: absolute;
  left: 12px;
  right: 12px;
  top: 0;
  height: 1px;
  background: repeating-linear-gradient(90deg, var(--line3) 0 5px, transparent 5px 10px);
}
.g-tide { flex: 1; display: flex; align-items: flex-end; gap: 7px; height: 16px; }
.g-tide i { display: block; width: 1px; height: 6px; background: var(--line3); transition: height .25s var(--ease), background-color .25s; }
.g-tide i.past { background: var(--ink3); }
.g-tide i.on { width: 2px; height: 16px; background: var(--brass); }
.g-acts { display: flex; align-items: center; gap: 8px; flex: none; }

button {
  appearance: none;
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: .4em;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: none;
  color: inherit;
  font: inherit;
  letter-spacing: inherit;
  cursor: pointer;
  transition: color .18s, background-color .18s, border-color .18s, filter .18s, box-shadow .18s;
}
button:active { transform: translateY(1px); }
:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }
.primary, .plain {
  min-height: 34px;
  padding: 0 14px;
  border: 1px solid transparent;
  font-size: 13px;
  letter-spacing: .06em;
  white-space: nowrap;
}
.primary { background: var(--fill); color: var(--on-fill); font-weight: 600; }
.primary:hover { filter: brightness(1.08); }
.plain { border-color: var(--line3); color: var(--ink); }
.plain:hover { border-color: var(--ink); background: var(--line); }

.sw-btn { width: 44px; min-height: 36px; justify-content: flex-end; flex: none; }
.sw-knob { position: relative; display: block; width: 38px; height: 20px; border: 1px solid var(--line3); background: var(--sunk); transition: border-color .18s, background-color .18s; }
.sw-knob::after { content: ""; position: absolute; top: 3px; left: 3px; width: 12px; height: 12px; background: var(--ink3); transition: transform .18s var(--ease), background-color .18s; }
.sw-btn:hover .sw-knob { border-color: var(--ink2); }
.sw-btn[aria-checked="true"] .sw-knob { border-color: var(--fill); background: var(--fill); }
.sw-btn[aria-checked="true"] .sw-knob::after { transform: translateX(18px); background: var(--on-fill); }

@media (max-width: 639px) {
  .g-hd { padding-left: 18px; }
  .g-title { margin: 10px 18px 0; font-size: 17px; }
  .g-body { padding: 0 18px 14px; font-size: 13px; }
  .g-ft { padding: 0 10px 0 18px; gap: 8px; }
  .g-tide { gap: 5px; }
  .primary, .plain { padding: 0 11px; }
}
@media (prefers-reduced-motion: reduce) {
  dialog.g, .g-card, .g-tide i { transition: none !important; }
  dialog.g[open] { animation: none; }
  .g-hair, .g-line { animation: none; stroke-dashoffset: 0; }
  .g-corners, .g-head, .g-pin { animation: none; opacity: 1; }
  .g-swap { animation: none; }
}
`;

const guide = (() => {
  const SVGNS = 'http://www.w3.org/2000/svg';
  const STEP_COUNT = 7;
  let host = null;
  let gRoot = null;
  let dlg = null;
  let cardEl = null;
  let shadeEl = null;
  let shadeCur = null;
  let shadeFrom = null;
  let shadeTo = null;
  let shadeT0 = 0;
  let shadeDur = 0;
  let shadeRaf = 0;
  let inkEl = null;
  let step = 0;
  let mode = '';
  let inkKey = '';
  let grainUrl = '';
  let prevFocus = null;
  let rafId = 0;
  let pollId = 0;
  let followUntil = 0;
  let followToken = null;
  let lastSig = '';
  let foldRestore = false;
  let autoId = 0;
  let firstPlace = true;
  let unbinders = [];
  let profiles = [];
  let batchSize = 12;
  const form = { autoEnabled: false, modelMode: 'main', customModel: '', profileId: '' };

  const vw = () => W.innerWidth || D.documentElement.clientWidth || 1024;
  const vh = () => W.innerHeight || D.documentElement.clientHeight || 768;
  const narrow = () => vw() < 640;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const reduced = () => {
    try { return !!(W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch { return false; }
  };

  function isSeen() {
    try { return W.localStorage.getItem(GUIDE_SEEN_KEY) === '1'; } catch { return true; }
  }
  function markSeen() {
    try { W.localStorage.setItem(GUIDE_SEEN_KEY, '1'); } catch { }
  }

  // 量一个真实元素；不可见、零尺寸或已脱离页面都返回 null
  function box(el) {
    try {
      if (!el || !el.isConnected) return null;
      const r = el.getBoundingClientRect();
      if (!r || r.width < 2 || r.height < 2) return null;
      const cs = W.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return null;
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    } catch { return null; }
  }
  function union(list) {
    const rs = list.filter(Boolean);
    if (!rs.length) return null;
    const left = Math.min(...rs.map(r => r.left));
    const top = Math.min(...rs.map(r => r.top));
    const right = Math.max(...rs.map(r => r.right));
    const bottom = Math.max(...rs.map(r => r.bottom));
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  }
  const grow = (r, p) => ({ left: r.left - p, top: r.top - p, right: r.right + p, bottom: r.bottom + p, width: r.width + p * 2, height: r.height + p * 2 });
  const onScreen = r => r.top >= 4 && r.left >= 0 && r.bottom <= vh() - 4 && r.right <= vw();

  // ── 目标查找（每次现找，底栏重绘或换楼层也跟得上） ──
  function wandButton() {
    const el = D.getElementById('extensionsMenuButton');
    return box(el) ? el : null;
  }
  function qbHost() {
    const h = D.getElementById(QUICKBAR_HOST_ID);
    return h && h.shadowRoot ? h : null;
  }
  function qbPart(sel) {
    const h = qbHost();
    try { return h ? h.shadowRoot.querySelector(sel) : null; } catch { return null; }
  }
  function gearButton() {
    const el = qbPart('[data-qb="panel"]');
    return box(el) ? el : null;
  }

  // 每一步：hole = 要露出来的范围；rings = 主取景框；sub = 次要框；aim = 指引线对准的范围
  function targetsFor(i) {
    if (i === 1) {
      const e = gearButton();
      const w = wandButton();
      if (e) return { hole: [e], rings: [e], sub: w ? [w] : [], aim: [e], scroll: qbHost() };
      if (w) return { hole: [w], rings: [w], sub: [], aim: [w], scroll: null };
      return null;
    }
    if (i === 2) {
      const bar = qbPart('.qb-bar');
      const h = qbHost();
      return bar && h ? { hole: [h], rings: [h], sub: [], aim: [h], scroll: h } : null;
    }
    if (i === 3) {
      const seg = qbPart('.qb-seg');
      const bd = qbPart('[data-qb="bdsm"]');
      return seg ? { hole: [seg, bd], rings: [seg], sub: bd ? [bd] : [], aim: [seg, bd], scroll: qbHost() } : null;
    }
    if (i === 4) {
      const sum = qbPart('[data-qb="summary"]');
      return sum ? { hole: [sum], rings: [sum], sub: [], aim: [sum], scroll: qbHost() } : null;
    }
    return null;
  }

  // ── 文案（定稿见《新手引导文案与接入说明.md》） ──
  const STEPS = [
    {
      tag: '欢迎',
      title: '欢迎使用 Hemini',
      center: true,
      body: () =>
        '<p>这是一套主打<b>活人感、去八股、稳节奏</b>的现代叙事预设，已内置正文美化、时间栏、行动选项与剧情总结，启用酒馆助手即可开箱即用。</p>' +
        '<p>接下来花 30 秒，带你认一下界面上的几个顺手入口。</p>' +
        '<p class="g-hint">随时可以点右上角跳过，日后在「Hemini 设置 → 辅助」里能随时重看。</p>',
    },
    {
      tag: '总控入口',
      title: '所有玩法开关，都在这里调',
      body: () =>
        '<p>平时聊天画面保持干净，想调整预设时有 3 个入口：</p>' +
        '<ul>' +
          '<li>点正文底栏最右边的 <span class="k ico">' + QB_ICON_GEAR + '</span> 齿轮（最顺手）</li>' +
          '<li>打开输入框左侧<b>魔法棒扩展菜单</b> → <span class="k">Hemini 设置</span></li>' +
          '<li>在输入框直接发 <span class="k">/hemini</span></li>' +
        '</ul>' +
        '<p>面板里内置 4 套<b>一键方案</b>（推荐默认 / 硬核扮演 / 省流极速 / 涩涩模式），也能细调<b>玩家控制权</b>（防抢话 / 半抢话 / 抢话）、<b>剧情推进速度</b>（极慢～快速）、<b>五选一文风</b>与<b>人物内心</b>。</p>' +
        '<p>另有两项常用自由开关：<b>「叙事视角」默认关闭</b>（避免和角色卡自带视角打架，需要再开）；<b>「引导行动选项」可随时关掉</b>，关掉后纯出正文。</p>',
    },
    {
      tag: '快捷底栏',
      title: '回复底部这条细线，就是你的随手控制台',
      mock: 'bar',
      body: () =>
        '<p>最新一条 AI 回复的正文（或选项）正下方，会自动挂出这条细线快捷条，<b>只跟着最新一楼走，不会在历史楼层刷屏</b>。</p>' +
        '<p>日常最常动的<b>亲密挡位</b>和<b>剧情总结</b>都在这里一键直达，不用反复打开大面板。</p>' +
        '<p>嫌占地方就点最右侧的 <span class="k ico">' + QB_ICON_EYE + '</span> 小眼睛收起，整行只剩齿轮和一只闭上的 <span class="k ico">' + QB_ICON_EYE_SHUT + '</span> 眼睛；再点一下眼睛就展开。</p>',
    },
    {
      tag: '亲密切档',
      title: '想涩涩时，直接在这里切档就行',
      mock: 'gear',
      body: () =>
        '<p>平时默认停在 <span class="k">0 档</span>，日常剧情完全不受亲密词库干扰；气氛到了直接点下面的数字，<b>自动保存，下一轮立刻生效</b>，完事点回 <span class="k">0</span> 即可：</p>' +
        '<ul>' +
          '<li><b>点 0 全部关闭。</b>在「设置 → 亲密」里单开底座时，底栏也亮 0。</li>' +
          '<li><b class="rose">1 档 · 慢火温存</b>：开启 R18 底座（直白词库 + 动作实写防拉远镜头），按前戏、触感、深入与余韵逐阶段细磨。</li>' +
          '<li><b class="rose">2 档 · 强势征服</b>：干柴烈火快节奏切入高张力交锋、羞耻直视破防、极限体位、高潮连干与潮吹灌精。</li>' +
          '<li><b class="rose">3 档 · 狂野极限</b>：在 2 档基础上叠加按头深喉口爆、淫具玩弄与双穴填满。</li>' +
          '<li><b>BDSM 开关</b>：专管 3 档里的捆绑蒙眼、掐脖掌掴痛感与主奴调教；<b>关掉后会从 3 档彻底剔除 BDSM 内容，不发给模型</b>。</li>' +
        '</ul>',
    },
    {
      tag: '防超限与防失忆',
      title: '长对话不爆上下文，也不容易失忆',
      mock: 'summary',
      body: () =>
        '<p>聊久了对话太长、怕超出上下文或模型忘设定时，点底栏的 <span class="k">总结</span> 打开剧情档案。</p>' +
        '<p>它会自动把过时的旧楼整理成<b>两份记录</b>：一份<b>永不被二次洗稿的分卷纪要</b>，加一份<b>5 栏长期状态账本</b>（时间地点、人物关系、关键物品、未决约定、限知秘密）。</p>' +
        '<p>归档成功后，系统会把已汇总的旧楼<b>真正隐藏（不再发给 AI，实打实省上下文）</b>，同时<b>永久保留第 0 楼开场白和最近几楼原文</b>不断片。所有记录只存在当前聊天内部（零孤儿世界书、开分支不串档），写偏了随时能<b>手动改字</b>或<b>一键撤销并还原旧楼</b>。</p>',
    },
    {
      tag: '进阶能力',
      title: '日常直接聊，需要时再调',
      center: true,
      body: () =>
        '<p>默认开启<b>满血模式</b>。普通卡沿用酒馆世界书，适配卡可按场景和本地检索结果选取公开资料。检查发现异常只作提示，随时可以继续发言。</p>' +
        '<p>如果正文看起来少了一段，打开<b>设置 → 思考 → 本轮诊断</b>。遇到插件冲突，可以试试兼容模式，或切到原生模式。</p>' +
        '<p class="g-hint"><b>实验室</b>里可以调整常规功能。重排资料、指定格式和断流续写等实验功能默认关闭，按需开启。部分功能可能影响卡片格式或产生额外费用，随时可以恢复推荐配置。</p>',
    },
    {
      tag: '自动总结配置',
      title: '要不要开启自动总结？',
      center: true,
      wide: true,
      body: () =>
        '<p>手动总结之外，Hemini 也内置了<b>自动总结</b>：每累积一定数量的旧楼，会在回复结束后自动归档并隐藏旧上下文，长线跑团更省心。</p>' +
        '<div class="f-row">' +
          '<div class="f-copy"><b>开启自动总结<span class="tag">推荐开启</span></b></div>' +
          '<button type="button" class="sw-btn" role="switch" aria-checked="' + (form.autoEnabled ? 'true' : 'false') + '" aria-label="开启自动总结" data-g="auto"><span class="sw-knob" aria-hidden="true"></span></button>' +
        '</div>' +
        '<p class="f-note"><b>提示</b>：开启后每累积 <b>' + batchSize + '</b> 条可归档旧楼会自动多发起一次总结请求，<b>会额外消耗一定 Token</b>；如果你额度较紧、想完全自己掌握节奏，保持关闭即可，随时点底栏「总结」手动跑。</p>' +
        '<div class="f-sec" id="g-model-h">总结所用模型</div>' +
        '<div class="f-opts" role="radiogroup" aria-labelledby="g-model-h">' +
          modelOpt('main', '1', '跟随当前主模型（默认）', '零配置，直接用当前 API') +
          modelOpt('custom', '2', '同渠道自定义轻量模型 ID', '沿用当前主渠道的 Key 与地址，省钱提速') +
          modelOpt('profile', '3', 'Connection Manager 独立连接', '用你在酒馆「连接配置」里建好的副模型') +
        '</div>' +
        '<div class="f-extra" id="g-extra">' + extraHtml() + '</div>',
    },
  ];

  function modelOpt(val, n, title, sub) {
    const on = form.modelMode === val;
    return '<button type="button" class="f-opt" role="radio" aria-checked="' + (on ? 'true' : 'false') + '" tabindex="' + (on ? '0' : '-1') + '" data-g="mode|' + val + '">' +
      '<span class="f-n">' + n + '</span><span class="f-t"><b>' + esc(title) + '</b><small>' + esc(sub) + '</small></span></button>';
  }

  function extraHtml() {
    if (form.modelMode === 'custom') {
      return '<input type="text" data-g="custom" value="' + esc(form.customModel) + '" placeholder="填模型 ID，如 gemini-helium / gemini-3.5-flash" aria-label="自定义总结模型 ID" autocomplete="off" spellcheck="false">' +
        '<small>留空则仍跟随当前主模型。</small>';
    }
    if (form.modelMode === 'profile') {
      if (!profiles.length) {
        return '<small>还没有可用的独立连接。可以先在酒馆的「连接配置」里建一个副模型，之后在底栏「总结」的档案里再选；现在保存会先跟随当前主模型。</small>';
      }
      const cur = profiles.some(p => p.id === form.profileId) ? form.profileId : profiles[0].id;
      form.profileId = cur;
      return '<select data-g="profile" aria-label="选择独立连接">' +
        profiles.map(p => '<option value="' + esc(p.id) + '"' + (p.id === cur ? ' selected' : '') + '>' + esc(p.name + (p.model ? '（' + p.model + '）' : '')) + '</option>').join('') +
        '</select>';
    }
    return '';
  }

  function mockHtml(kind) {
    const cap = '现在还没有可指的回复，先看示意：进入聊天后，它挂在<b>最新一条 AI 回复</b>的正文下方。';
    const hl = k => (kind === k ? ' m-hl' : '');
    return '<div class="g-mock" aria-hidden="true">' +
      '<div class="g-mock-cap">' + cap + '</div>' +
      '<div class="g-mock-prose"><i></i><i></i><i></i></div>' +
      '<div class="m-bar' + hl('bar') + '">' +
        '<span class="m-lbl">亲密挡位</span>' +
        '<span class="m-seg' + hl('gear') + '"><span class="on">0</span><span>1</span><span>2</span><span>3</span></span>' +
        '<span class="m-sep"></span>' +
        '<span class="m-btn' + hl('gear') + '">BDSM</span>' +
        '<span class="m-sep"></span>' +
        '<span class="m-btn' + hl('summary') + '">总结</span>' +
        '<span class="m-right">' + QB_ICON_GEAR + QB_ICON_EYE + '</span>' +
      '</div>' +
    '</div>';
  }

  // ── 渲染票卡 ──
  function renderCard() {
    if (!cardEl) return;
    const st = STEPS[step];
    const n = String(step + 1).padStart(2, '0');
    const isFirst = step === 0;
    const isLast = step === STEP_COUNT - 1;
    const body = (mode === 'mock' && st.mock ? mockHtml(st.mock) : '') + st.body();
    const ticks = Array.from({ length: STEP_COUNT }, (_, i) => '<i class="' + (i < step ? 'past' : (i === step ? 'on' : '')) + '"></i>').join('');
    cardEl.innerHTML =
      '<div class="g-sheet">' +
        '<header class="g-hd">' +
          '<span class="g-no"><b>' + n + '</b>/ 0' + STEP_COUNT + '</span>' +
          '<span class="g-tag">' + esc(st.tag) + '</span>' +
          '<button type="button" class="g-skip" data-g="skip">跳过</button>' +
        '</header>' +
        '<h2 class="g-title g-swap" id="g-title">' + esc(st.title) + '</h2>' +
        '<div class="g-body g-swap">' + body + '</div>' +
        '<footer class="g-ft">' +
          '<span class="g-tide" aria-label="第 ' + (step + 1) + ' 步，共 ' + STEP_COUNT + ' 步">' + ticks + '</span>' +
          '<span class="g-acts">' +
            (isFirst
              ? '<button type="button" class="plain" data-g="skip">跳过</button><button type="button" class="primary" data-g="next">开始导览</button>'
              : '<button type="button" class="plain" data-g="prev">上一步</button>' +
                (isLast
                  ? '<button type="button" class="primary" data-g="finish">完成配置，开始游玩</button>'
                  : '<button type="button" class="primary" data-g="next">下一步</button>')) +
          '</span>' +
        '</footer>' +
      '</div>';
    dlg.setAttribute('aria-labelledby', 'g-title');
  }

  function focusPrimary() {
    try {
      const b = cardEl && cardEl.querySelector('.primary');
      if (b) b.focus({ preventScroll: true });
    } catch { }
  }

  // ── 取景框与指引线（SVG） ──
  function svgEl(tag, attrs) {
    const el = D.createElementNS(SVGNS, tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    return el;
  }
  function rectPath(r) {
    return 'M' + r.left + ' ' + r.top + 'H' + r.right + 'V' + r.bottom + 'H' + r.left + 'Z';
  }
  function cornerPath(r) {
    const L = Math.max(5, Math.min(12, r.width / 3, r.height / 3));
    const { left: x1, top: y1, right: x2, bottom: y2 } = r;
    return 'M' + x1 + ' ' + (y1 + L) + 'V' + y1 + 'H' + (x1 + L) +
      'M' + (x2 - L) + ' ' + y1 + 'H' + x2 + 'V' + (y1 + L) +
      'M' + x2 + ' ' + (y2 - L) + 'V' + y2 + 'H' + (x2 - L) +
      'M' + (x1 + L) + ' ' + y2 + 'H' + x1 + 'V' + (y2 - L);
  }
  function ensureInk(key, ringCount, subCount, wantArrow) {
    if (inkKey === key) return;
    inkKey = key;
    while (inkEl.firstChild) inkEl.removeChild(inkEl.firstChild);
    const mk = sub => {
      const g = svgEl('g', { class: 'g-ring' + (sub ? ' sub' : '') });
      g.appendChild(svgEl('path', { class: 'g-hair', pathLength: '1' }));
      const c = svgEl('g', { class: 'g-corners' });
      c.appendChild(svgEl('path', {}));
      g.appendChild(c);
      inkEl.appendChild(g);
    };
    for (let i = 0; i < ringCount; i++) mk(false);
    for (let i = 0; i < subCount; i++) mk(true);
    if (wantArrow) {
      const a = svgEl('g', { class: 'g-arrow' });
      a.appendChild(svgEl('path', { class: 'g-line', pathLength: '1' }));
      a.appendChild(svgEl('path', { class: 'g-head' }));
      a.appendChild(svgEl('circle', { class: 'g-pin', r: '2.5', cx: '0', cy: '0' }));
      inkEl.appendChild(a);
    }
  }
  function drawRings(list) {
    const rings = inkEl.querySelectorAll('.g-ring');
    list.forEach((r, i) => {
      const g = rings[i];
      if (!g || !r) return;
      g.querySelector('.g-hair').setAttribute('d', rectPath(r));
      g.querySelector('.g-corners path').setAttribute('d', cornerPath(r));
    });
  }
  function drawArrow(card, ring) {
    const a = inkEl.querySelector('.g-arrow');
    if (!a) return;
    const geo = ring && arrowGeo(card, ring);
    a.style.display = geo ? '' : 'none';
    if (!geo) return;
    a.querySelector('.g-line').setAttribute('d', geo.line);
    a.querySelector('.g-head').setAttribute('d', geo.head);
    const pin = a.querySelector('.g-pin');
    pin.setAttribute('cx', String(geo.sx));
    pin.setAttribute('cy', String(geo.sy));
  }
  function arrowGeo(c, r) {
    const cx = (r.left + r.right) / 2;
    const cy = (r.top + r.bottom) / 2;
    const cMid = c.x + c.w / 2;
    let S;
    let n1;
    if (r.top >= c.y + c.h - 1 || r.bottom <= c.y + 1) {
      const below = r.top >= c.y + c.h - 1;
      let sx = clamp(cx, c.x + 40, c.x + c.w - 40);
      if (Math.abs(sx - cx) < 48) sx = clamp(cx + (cx <= cMid ? 72 : -72), c.x + 40, c.x + c.w - 40);
      S = { x: sx, y: below ? c.y + c.h + 4 : c.y - 4 };
      n1 = { x: 0, y: below ? 1 : -1 };
    } else {
      const right = r.left >= c.x + c.w - 1;
      S = { x: right ? c.x + c.w + 4 : c.x - 4, y: clamp(cy, c.y + 34, c.y + c.h - 34 - 56) };
      n1 = { x: right ? 1 : -1, y: 0 };
    }
    let E;
    let n2;
    const ex = clamp(cx, r.left + 8, r.right - 8);
    if (S.y <= r.top) { E = { x: ex, y: r.top - 4 }; n2 = { x: 0, y: -1 }; }
    else if (S.y >= r.bottom) { E = { x: ex, y: r.bottom + 4 }; n2 = { x: 0, y: 1 }; }
    else if (S.x <= r.left) { E = { x: r.left - 4, y: cy }; n2 = { x: -1, y: 0 }; }
    else { E = { x: r.right + 4, y: cy }; n2 = { x: 1, y: 0 }; }
    const d = Math.hypot(E.x - S.x, E.y - S.y);
    if (d < 22) return null;
    const k = Math.min(120, d * .55);
    const c1 = { x: S.x + n1.x * k, y: S.y + n1.y * k };
    const c2 = { x: E.x + n2.x * k, y: E.y + n2.y * k };
    const f = v => Math.round(v * 10) / 10;
    let dx = E.x - c2.x;
    let dy = E.y - c2.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const h = 8;
    const ang = .5;
    const p1 = { x: E.x - h * (dx * Math.cos(ang) - dy * Math.sin(ang)), y: E.y - h * (dy * Math.cos(ang) + dx * Math.sin(ang)) };
    const p2 = { x: E.x - h * (dx * Math.cos(-ang) - dy * Math.sin(-ang)), y: E.y - h * (dy * Math.cos(-ang) + dx * Math.sin(-ang)) };
    return {
      sx: f(S.x), sy: f(S.y),
      line: 'M' + f(S.x) + ' ' + f(S.y) + 'C' + f(c1.x) + ' ' + f(c1.y) + ' ' + f(c2.x) + ' ' + f(c2.y) + ' ' + f(E.x) + ' ' + f(E.y),
      head: 'M' + f(p1.x) + ' ' + f(p1.y) + 'L' + f(E.x) + ' ' + f(E.y) + 'L' + f(p2.x) + ' ' + f(p2.y),
    };
  }

  // ── 摆位：洞、框、票卡、指引线 ──
  function placeCard(hole) {
    const W0 = vw();
    const H0 = vh();
    const M = narrow() ? 10 : 14;
    const st = STEPS[step];
    const cw = Math.min(narrow() ? W0 - M * 2 : (st.wide ? 448 : (hole ? 384 : 428)), W0 - M * 2);
    cardEl.style.width = cw + 'px';
    cardEl.style.maxHeight = (H0 - M * 2) + 'px';
    let ch = cardEl.offsetHeight;
    let x;
    let y;
    if (!hole) {
      x = (W0 - cw) / 2;
      y = Math.max(M, (H0 - ch) / 2 - (narrow() ? 0 : H0 * .03));
      return { x, y, w: cw, h: ch };
    }
    const G = 54;
    const above = hole.top - G - M;
    const below = H0 - hole.bottom - G - M;
    const left = hole.left - G - M;
    const right = W0 - hole.right - G - M;
    const hcx = (hole.left + hole.right) / 2;
    const hcy = (hole.top + hole.bottom) / 2;
    let side;
    if (narrow()) side = hcy > H0 / 2 ? 'above' : 'below';
    else if (above >= ch) side = 'above';
    else if (below >= ch) side = 'below';
    else if (right >= cw) side = 'right';
    else if (left >= cw) side = 'left';
    else side = above >= below ? 'above' : 'below';
    if (side === 'above' || side === 'below') {
      const room = Math.max(180, side === 'above' ? above : below);
      if (ch > room) {
        cardEl.style.maxHeight = room + 'px';
        ch = cardEl.offsetHeight;
      }
      x = narrow() ? M : clamp(hcx - cw / 2, M, W0 - cw - M);
      y = side === 'above' ? Math.max(M, hole.top - G - ch) : Math.min(H0 - ch - M, hole.bottom + G);
    } else {
      x = side === 'right' ? hole.right + G : hole.left - G - cw;
      y = clamp(hcy - ch / 2, M, H0 - ch - M);
    }
    return { x, y, w: cw, h: ch };
  }

  // 遮罩上的洞：从旧位置缓动到新位置（0.45s，跟随滚动时 0.12s）；没有目标时收拢成一点再消失
  function paintShade() {
    if (!shadeEl) return;
    const W0 = Math.ceil(vw());
    const H0 = Math.ceil(vh());
    let d = 'M0 0H' + W0 + 'V' + H0 + 'H0Z';
    const c = shadeCur;
    if (c && c.w > .5 && c.h > .5) {
      const f = v => Math.round(v * 10) / 10;
      d += 'M' + f(c.x) + ' ' + f(c.y) + 'V' + f(c.y + c.h) + 'H' + f(c.x + c.w) + 'V' + f(c.y) + 'Z';
    }
    shadeEl.setAttribute('d', d);
  }
  function stepShade(now) {
    shadeRaf = 0;
    if (!dlg || !shadeTo) return;
    const k = shadeDur > 0 ? Math.min(1, (now - shadeT0) / shadeDur) : 1;
    const e = 1 - Math.pow(1 - k, 3);
    const a = shadeFrom;
    const b = shadeTo;
    shadeCur = { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, w: a.w + (b.w - a.w) * e, h: a.h + (b.h - a.h) * e };
    paintShade();
    if (k < 1) shadeRaf = W.requestAnimationFrame(stepShade);
  }
  function setHole(r) {
    const cur = shadeCur;
    const to = r
      ? { x: r.left, y: r.top, w: r.width, h: r.height }
      : (cur && cur.w > .5 ? { x: cur.x + cur.w / 2, y: cur.y + cur.h / 2, w: 0, h: 0 } : { x: vw() / 2, y: vh() / 2, w: 0, h: 0 });
    if (!r && (!cur || cur.w <= .5)) {
      shadeCur = to;
      shadeTo = to;
      paintShade();
      return;
    }
    const prev = shadeTo;
    if (prev && Math.abs(prev.x - to.x) < .5 && Math.abs(prev.y - to.y) < .5 && Math.abs(prev.w - to.w) < .5 && Math.abs(prev.h - to.h) < .5) {
      if (!shadeRaf) paintShade();
      return;
    }
    const instant = reduced() || dlg.classList.contains('instant');
    // 从“没有洞”展开时，从目标中心一点张开
    shadeFrom = cur && cur.w > .5 ? { ...cur } : { x: to.x + to.w / 2, y: to.y + to.h / 2, w: 0, h: 0 };
    shadeTo = to;
    shadeT0 = performance.now();
    shadeDur = instant ? 0 : (dlg.classList.contains('tracking') ? 120 : 450);
    if (shadeDur === 0) {
      shadeCur = { ...to };
      paintShade();
      return;
    }
    if (!shadeRaf) shadeRaf = W.requestAnimationFrame(stepShade);
  }

  function layout() {
    if (!dlg) return;
    try {
      const st = STEPS[step];
      let t = null;
      if (!st.center) t = targetsFor(step);
      let holeR = t ? union(t.hole.map(box)) : null;
      const ringRs = t ? t.rings.map(box) : [];
      const subRs = t ? t.sub.map(box) : [];
      if (holeR && !onScreen(holeR) && performance.now() > followUntil) holeR = null;
      const nextMode = st.center ? 'center' : (holeR && ringRs[0] ? 'spot' : 'mock');
      if (nextMode !== mode) {
        const hadFocus = !!(cardEl.contains(gRoot.activeElement));
        mode = nextMode;
        renderCard();
        if (hadFocus) focusPrimary();
      }
      if (mode !== 'spot') {
        setHole(null);
        ensureInk(step + ':' + mode, 0, 0, false);
        const c = placeCard(null);
        moveCard(c);
        return;
      }
      const hole = grow(holeR, 6);
      setHole(hole);
      const rings = ringRs.map(r => r && grow(r, 4));
      const subs = subRs.filter(Boolean).map(r => grow(r, 4));
      ensureInk(step + ':spot:' + rings.length + ':' + subs.length, rings.length, subs.length, true);
      drawRings(rings.concat(subs));
      const aimR = union(t.aim.map(box));
      const c = placeCard(hole);
      moveCard(c);
      drawArrow(c, aimR ? grow(aimR, 5) : rings[0]);
    } catch (err) {
      // 摆位出错就退成居中票卡，绝不让遮罩卡住
      try {
        if (mode !== 'center-fallback') { mode = 'center-fallback'; renderCard(); }
        setHole(null);
        ensureInk('err', 0, 0, false);
        moveCard(placeCard(null));
      } catch { }
    }
  }

  function moveCard(c) {
    cardEl.style.transform = 'translate(' + Math.round(c.x) + 'px,' + Math.round(c.y) + 'px)';
    if (firstPlace) {
      firstPlace = false;
      // 首次落位不滑移，下一帧再打开过渡
      W.requestAnimationFrame(() => { if (dlg) dlg.classList.remove('instant'); });
    }
  }

  function schedule() {
    if (rafId || !dlg) return;
    rafId = W.requestAnimationFrame(() => {
      rafId = 0;
      layout();
      paintShade();
    });
  }

  // 目标在聊天里被滚出屏幕时，先平滑滚到中间，期间逐帧跟随
  function follow(el) {
    if (!el) return;
    const r = box(el);
    if (!r || onScreen(r)) return;
    const token = {};
    followToken = token;
    followUntil = performance.now() + 900;
    dlg.classList.add('tracking');
    try { el.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' }); } catch { }
    const tick = () => {
      if (!dlg || followToken !== token) return;
      layout();
      if (performance.now() < followUntil) W.requestAnimationFrame(tick);
      else { dlg.classList.remove('tracking'); layout(); }
    };
    W.requestAnimationFrame(tick);
  }

  function signature() {
    try {
      const t = STEPS[step].center ? null : targetsFor(step);
      if (!t) return 'none:' + vw() + 'x' + vh();
      return t.hole.concat(t.sub).map(el => {
        const r = box(el);
        return r ? (Math.round(r.left) + ',' + Math.round(r.top) + ',' + Math.round(r.width) + ',' + Math.round(r.height)) : '-';
      }).join('|') + ':' + vw() + 'x' + vh();
    } catch { return 'err'; }
  }

  // 底栏收起（只剩齿轮和闭眼）时，第 3～5 步临时展开，引导结束再收回去
  function prepareQuickBar() {
    try {
      if (step < 2 || step > 4) return;
      if (readQuickBarFold()) {
        writeQuickBarFold(false);
        foldRestore = true;
        quickBar.renderOnly();
      }
      if (!qbHost()) quickBar.sync();
    } catch { }
  }

  function go(i) {
    if (!dlg) return;
    step = clamp(i, 0, STEP_COUNT - 1);
    mode = '';
    inkKey = '';
    followUntil = 0;
    followToken = null;
    dlg.classList.remove('tracking');
    prepareQuickBar();
    // 目标在屏幕外就先开始滚动，再摆第一帧，避免先闪一下“位置示意”
    try {
      const t = STEPS[step].center ? null : targetsFor(step);
      if (t && t.scroll) follow(t.scroll);
    } catch { }
    layout();
    focusPrimary();
    lastSig = signature();
  }

  // ── 第 7 步表单 ──
  function refreshModelArea() {
    const opts = cardEl.querySelectorAll('.f-opt');
    opts.forEach(b => {
      const on = b.getAttribute('data-g') === 'mode|' + form.modelMode;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.setAttribute('tabindex', on ? '0' : '-1');
    });
    const ex = cardEl.querySelector('#g-extra');
    if (ex) ex.innerHTML = extraHtml();
    schedule();
  }

  function finish() {
    const patch = { autoEnabled: !!form.autoEnabled, modelMode: 'main' };
    const cm = String(form.customModel || '').trim();
    if (form.modelMode === 'custom' && cm) { patch.modelMode = 'custom'; patch.customModel = cm; }
    else if (form.modelMode === 'profile' && profiles.some(p => p.id === form.profileId)) { patch.modelMode = 'profile'; patch.profileId = form.profileId; }
    let ok = true;
    try { summaryEngine.updateCfg(patch); } catch { ok = false; }
    close('finish');
    try {
      const modelTxt = patch.modelMode === 'custom' ? ('自定义 ' + patch.customModel)
        : patch.modelMode === 'profile' ? ('独立连接 ' + ((profiles.find(p => p.id === patch.profileId) || {}).name || ''))
          : '跟随主模型';
      if (W.toastr) {
        if (ok) W.toastr.success('自动总结' + (patch.autoEnabled ? '已开启' : '保持关闭') + ' · 总结模型：' + modelTxt, 'Hemini');
        else W.toastr.warning('总结设置没能保存，可以稍后在底栏「总结」里再调', 'Hemini');
      }
    } catch { }
  }

  function onClick(e) {
    const btn = e.target && e.target.closest ? e.target.closest('[data-g]') : null;
    if (!btn) return;
    const act = btn.getAttribute('data-g') || '';
    if (act === 'skip') { close('skip'); return; }
    if (act === 'next') { go(step + 1); return; }
    if (act === 'prev') { go(step - 1); return; }
    if (act === 'finish') { finish(); return; }
    if (act === 'auto') {
      form.autoEnabled = !form.autoEnabled;
      btn.setAttribute('aria-checked', form.autoEnabled ? 'true' : 'false');
      return;
    }
    if (act.startsWith('mode|')) {
      const m = act.slice(5);
      if (m === form.modelMode) return;
      form.modelMode = m;
      refreshModelArea();
      const inp = cardEl.querySelector('[data-g="custom"]');
      if (inp) try { inp.focus({ preventScroll: true }); } catch { }
    }
  }

  function onInput(e) {
    const el = e.target;
    if (!el || !el.getAttribute) return;
    const g = el.getAttribute('data-g');
    if (g === 'custom') form.customModel = String(el.value || '');
    if (g === 'profile') form.profileId = String(el.value || '');
  }

  function onKey(e) {
    const tag = (e.target && e.target.tagName) || '';
    const typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
    if (e.key === 'Escape') { e.preventDefault(); close('skip'); return; }
    if (typing) return;
    if (e.key === 'ArrowRight' && step < STEP_COUNT - 1) { e.preventDefault(); go(step + 1); return; }
    if (e.key === 'ArrowLeft' && step > 0) { e.preventDefault(); go(step - 1); return; }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && e.target && e.target.classList && e.target.classList.contains('f-opt')) {
      e.preventDefault();
      const order = ['main', 'custom', 'profile'];
      const i = order.indexOf(form.modelMode);
      form.modelMode = order[(i + (e.key === 'ArrowDown' ? 1 : 2)) % 3];
      refreshModelArea();
      const cur = cardEl.querySelector('.f-opt[aria-checked="true"]');
      if (cur) try { cur.focus({ preventScroll: true }); } catch { }
    }
  }

  function bind(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    unbinders.push(() => { try { target.removeEventListener(type, fn, opts); } catch { } });
  }

  function open() {
    if (runtimeDisposed) return;
    if (dlg) { go(0); return; }
    stopAuto();
    try { if (activeTeardown) activeTeardown(false); } catch { }
    try { summaryEngine.closeModal(); } catch { }
    try {
      const stale = D.getElementById(GUIDE_HOST_ID);
      if (stale) stale.remove();
    } catch { }

    try {
      const cfg = summaryEngine.readCfg();
      form.autoEnabled = !!cfg.autoEnabled;
      form.modelMode = cfg.modelMode === 'custom' || cfg.modelMode === 'profile' ? cfg.modelMode : 'main';
      form.customModel = cfg.customModel || '';
      form.profileId = cfg.profileId || '';
      batchSize = cfg.batchSize || 12;
    } catch { }
    try { profiles = summaryEngine.listProfiles() || []; } catch { profiles = []; }

    prevFocus = D.activeElement;
    host = D.createElement('div');
    host.id = GUIDE_HOST_ID;
    gRoot = host.attachShadow({ mode: 'open' });
    const styleEl = D.createElement('style');
    styleEl.textContent = GUIDE_CSS;
    gRoot.appendChild(styleEl);
    try {
      readSavedTheme();
      const light = themeMode === 'light' ? true : themeMode === 'dark' ? false : detectHostLight();
      host.classList.toggle('light-ink', light);
    } catch { }
    try {
      const gr = makeGrain();
      if (gr && gr.url) {
        host.style.setProperty('--grain', 'url("' + gr.url + '")');
        grainUrl = gr.isBlob ? gr.url : '';
      }
    } catch { }

    dlg = D.createElement('dialog');
    dlg.className = 'g instant';
    dlg.setAttribute('aria-label', 'Hemini 新手引导');
    const shadeSvg = svgEl('svg', { class: 'g-shade', 'aria-hidden': 'true' });
    shadeEl = svgEl('path', {});
    shadeSvg.appendChild(shadeEl);
    shadeCur = null;
    shadeTo = null;
    inkEl = svgEl('svg', { class: 'g-ink', 'aria-hidden': 'true' });
    cardEl = D.createElement('section');
    cardEl.className = 'g-card';
    dlg.append(shadeSvg, inkEl, cardEl);
    paintShade();
    gRoot.appendChild(dlg);
    D.body.appendChild(host);

    bind(dlg, 'click', onClick);
    bind(dlg, 'input', onInput);
    bind(dlg, 'change', onInput);
    bind(dlg, 'keydown', onKey);
    bind(dlg, 'cancel', e => { e.preventDefault(); close('skip'); });
    bind(dlg, 'close', () => { if (dlg) close('external'); });
    bind(W, 'resize', schedule);
    bind(D, 'scroll', schedule, true);

    try { dlg.showModal(); } catch { try { dlg.show(); } catch { } }
    firstPlace = true;
    step = 0;
    mode = '';
    inkKey = '';
    go(0);

    // 安全网：底栏重绘、换楼层、窗口变化都可能挪动目标，低频比对一次即可
    pollId = W.setInterval(() => {
      if (!dlg) return;
      const sig = signature();
      if (sig !== lastSig) { lastSig = sig; schedule(); }
    }, 450);
  }

  function close(reason) {
    if (!dlg) return;
    const d = dlg;
    const h = host;
    const url = grainUrl;
    dlg = null;
    host = null;
    gRoot = null;
    cardEl = null;
    shadeEl = null;
    shadeCur = null;
    shadeTo = null;
    inkEl = null;
    grainUrl = '';
    mode = '';
    inkKey = '';
    if (rafId) { try { W.cancelAnimationFrame(rafId); } catch { } rafId = 0; }
    if (shadeRaf) { try { W.cancelAnimationFrame(shadeRaf); } catch { } shadeRaf = 0; }
    if (pollId) { try { W.clearInterval(pollId); } catch { } pollId = 0; }
    followUntil = 0;
    followToken = null;
    while (unbinders.length) { try { unbinders.pop()(); } catch { } }
    if (reason !== 'dispose') markSeen();
    if (foldRestore) {
      foldRestore = false;
      try { writeQuickBarFold(true); quickBar.renderOnly(); } catch { }
    }
    const finalize = () => {
      try { if (d.open) d.close(); } catch { }
      try { h && h.remove(); } catch { }
      if (url) { try { (W.URL || URL).revokeObjectURL(url); } catch { } }
    };
    if (reason === 'dispose' || reason === 'external' || reduced()) finalize();
    else {
      try { d.classList.add('leaving'); } catch { }
      W.setTimeout(finalize, 200);
    }
    try {
      const pf = prevFocus;
      prevFocus = null;
      if (reason !== 'dispose' && !narrow() && pf && pf !== D.body && pf.isConnected && typeof pf.focus === 'function') {
        pf.focus({ preventScroll: true });
      }
    } catch { }
  }

  // ── 首次自动播放：等酒馆加载完、没有别的弹窗、没在生成时，连续几次都安静才开 ──
  function pageBusy() {
    if (D.readyState !== 'complete' || D.hidden) return true;
    if (!D.getElementById('send_form') || !D.getElementById('chat')) return true;
    const pre = D.getElementById('preloader');
    if (pre && box(pre)) return true;
    if (D.querySelector('dialog[open]')) return true;
    // 酒馆助手自己的弹窗（如“是否启用嵌入式脚本”）不是 <dialog>，单独看一眼
    for (const el of D.querySelectorAll('.TH-popup, .vfm__content, [aria-modal="true"]')) {
      if (box(el)) return true;
    }
    if (D.getElementById(HOST_ID) || D.getElementById(SUMMARY_HOST_ID)) return true;
    const stop = D.getElementById('mes_stop');
    if (stop && box(stop)) return true;
    return false;
  }
  function stopAuto() {
    if (autoId) { try { W.clearInterval(autoId); } catch { } autoId = 0; }
  }
  function scheduleAuto() {
    if (isSeen() || autoId) return;
    let calm = 0;
    let tries = 0;
    autoId = W.setInterval(() => {
      if (runtimeDisposed || dlg || isSeen()) { stopAuto(); return; }
      if (++tries > 600) { stopAuto(); return; }
      if (pageBusy()) { calm = 0; return; }
      if (++calm >= 3) { stopAuto(); open(); }
    }, 800);
  }

  return { open, close, scheduleAuto, stopAuto, isOpen: () => !!dlg };
})();

try { runtimeHandle.registerGuideLauncher(() => guide.open()); } catch { }
runtimeHandle.openGuide = () => guide.open();
cleanupFns.push(() => {
  guide.stopAuto();
  guide.close('dispose');
  try { runtimeHandle.registerGuideLauncher(null); } catch { }
});
guide.scheduleAuto();
