const COACH_TEXT = /* @coach-text */{};
const COACH_CSS = /* @coach-css */"";

// ── 对话底栏的短引导 ── 装上新版以后，第一次进聊天时出现一次：教亲密档位怎么用，日常为什么要关着。以后可在「系统」页重看。
const heminiBarGuide = (() => {
  const SEEN = 'hemini-guide-bar-v1'; let live = null, host = null, watch = 0, before = 0;
  const seen = () => { try { return W.localStorage.getItem(SEEN) === '1'; } catch { return true; } }, bar = () => D.getElementById(QUICKBAR_HOST_ID), $ = s => bar()?.shadowRoot?.querySelector(s), level = () => Number($('.qb-lv[aria-checked=true]')?.dataset.n ?? NaN);
  const inChat = () => { const h = D.documentElement; return !!D.querySelector('#chat>.mes[mesid]') && !D.querySelector('#chat>.welcomePanel') && !D.getElementById('fort-enter') && !['start', 'hold', 'arrive', 'diving', 'menu', 'over'].some(k => h.hasAttribute('data-fort-' + k)); }, shown = () => { const r = bar()?.getBoundingClientRect(); return !!r && r.width > 40 && r.height > 8 && r.bottom <= W.innerHeight + 4; };
  function start() {
    if (live || !inChat() || !shown()) return false; host = D.createElement('div'); host.id = 'hemini-coach-host'; const root = host.attachShadow({ mode: 'open' }), st = D.createElement('style'), all = D.createElement('div'); st.textContent = WINDOW_CSS + '\n' + COACH_CSS; all.className = 'coach'; root.append(st, all); applyTheme(host); heminiLayer().append(host); try { all.setAttribute('popover', 'manual'); all.showPopover(); } catch { all.removeAttribute('popover'); } before = NaN;
    const open = () => { if ($('[data-qb=unfold]')) $('[data-qb=unfold]').click(); }, set = n => { if (level() !== n) $('[data-qb="lv|' + n + '"]')?.click(); };
    live = heminiCoach.run({ root: all, words: COACH_TEXT.bar, steps: [
      { at: () => bar(), side: 'top', enter() { open(); if (Number.isNaN(before)) before = level(); } }, { at: () => $('.qb-seg'), tap: () => $('[data-qb="lv|1"]'), ok: () => level() === 1, side: 'top', enter: open }, { at: () => $('.qb-seg'), tap: () => $('[data-qb="lv|0"]'), ok: () => level() === 0, side: 'top' },
      { at: () => [$('[data-qb=summary]'), $('[data-qb=kit]')], side: 'top', enter() { if (before !== 1 && level() === 1) set(before || 0); } }, { at: () => $('.qb-right'), side: 'top' }],
      onEnd(done, i) { live = null; host?.remove(); host = null; D.removeEventListener('keydown', keys, true); try { W.localStorage.setItem(SEEN, '1'); } catch { } if (level() === 1 && before !== 1) set(before || 0); } });
    D.addEventListener('keydown', keys, true); heminiSound.play('open'); return true;
  }
  const keys = e => { if (e.key !== 'Escape' || !live) return; e.preventDefault(); e.stopImmediatePropagation(); live.stop(); };
  // 等聊天安静下来再出现：没有别的窗、没在生成、落地动画走完。聊天关掉了就重新等
  function schedule() {
    if (seen() || watch) return; let calm = 0;
    watch = W.setInterval(() => { if (runtimeDisposed || seen() || live) return halt(); if (!inChat() || !shown() || guide.busy() || heminiCoachBusy()) { calm = 0; return; } if (++calm >= 3 && start()) halt(); }, 700);
  }
  const halt = () => { W.clearInterval(watch); watch = 0; }; cleanupFns.push(() => { halt(); live?.stop(); host?.remove(); });
  return { start, schedule, get live() { return !!live; } };
})();
// 设置面板的第一次引导还没看过的，先让它走完；老玩家的升级提示也排在前面
const heminiCoachBusy = () => heminiPack.waiting || !!activeTeardown || !!D.getElementById('fort-tour-host') || !!D.getElementById('hemini-shop-host') || heminiNews.due() || heminiNews.live || !guideSeen(GUIDE_REVISION) && !usedBefore();
