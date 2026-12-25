// ── 第一次用时自己打开引导 ── 等酒馆安静下来再开，不打断加载、生成和别的弹窗。用过旧版的人先看升级提示（news.js），由他自己决定看不看。
const GUIDE_HOST_ID = 'hemini-guide-host';
const guide = (() => {
  let watch = 0;
  function box(el) {
    if (!el?.isConnected) return false;
    const r = el.getBoundingClientRect(), cs = W.getComputedStyle(el);
    return r.width > 2 && r.height > 2 && cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) !== 0;
  }
  function busy() {
    if (['diving', 'arrive', 'hold', 'menu'].some(k => D.documentElement.hasAttribute('data-fort-' + k))) return true;      // 浮城主题的加载动画还在放，或者酒馆菜单开着
    if (D.readyState !== 'complete' || D.hidden || !D.body || !D.getElementById('send_form') || !D.getElementById('chat')) return true;
    if (box(D.getElementById('preloader')) || box(D.getElementById('mes_stop')) ||
      D.querySelector('dialog[open],#' + HOST_ID + ',#' + SUMMARY_HOST_ID + ',#hemini-models-host,#hemini-protocol-host,#fort-tour-host')) return true;
    if (D.activeElement?.matches?.('input:not([type=button]),textarea,[contenteditable=true]') &&
      (D.activeElement.id !== 'send_textarea' || D.activeElement.value)) return true;
    // 我们自己的窗都在各自的壳里，从外面查不到，逐个看一眼
    return [...heminiLayer().children].some(h => h.shadowRoot?.querySelector('dialog[open]')) || [...D.querySelectorAll('.TH-popup,.vfm__content,[aria-modal=true]')].some(box);
  }
  function stop() { if (watch) W.clearInterval(watch); watch = 0; }
  function schedule() {
    if (guideSeen(GUIDE_REVISION) || usedBefore() || watch) return;
    let calm = 0, tries = 0;
    watch = W.setInterval(() => {
      if (runtimeDisposed || activeTeardown || guideSeen(GUIDE_REVISION) || ++tries > 600) return stop();
      if (heminiPack.waiting || busy()) { calm = 0; return; }      // 拓展包先问完，再开引导
      if (++calm >= 3) { stop(); openPanel({ guide: true }); }
    }, 800);
  }
  return { open: () => { stop(); return openPanel({ guide: true }); }, schedule, stop, busy };
})();
runtimeHandle.openGuide = () => guide.open();
cleanupFns.push(guide.stop);
guide.schedule();
