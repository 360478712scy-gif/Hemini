// ── 酒馆拓展包 ── 装上新版预设后，问一次要不要一并装上。不放在引导里：引导可以跳过，这一问照样会出现，而且排在升级提示和引导前面，装好了再看引导，看到的就是装好后的样子。
// 已经装过的人不问；问过一次就不再自己弹出来，之后在「系统」页随时能装。以后拓展包有大变化时，把 MARK 往上加
const heminiPack = (() => {
  const KEY = 'hemini-pack-ask-v1', MARK = '1.2', T = /* @pack-text */{}, ICON = ['M5 6H11V26H5Z M21 6H27V26H21Z', 'M16 4A7 7 0 0 1 23 11V21A7 7 0 0 1 9 21V11A7 7 0 0 1 16 4Z M16 4V13 M16 13H23', 'M4 6H28V22H4Z M11 27H21 M16 22V27', 'M12.5 9A3.5 3.5 0 1 1 5.5 9A3.5 3.5 0 1 1 12.5 9 M3.5 23C3.5 17 14.5 17 14.5 23 M19 8H28 M19 15H28 M19 22H25'],
    // 手机上没有右键，信息栏也不在两侧，头两条换成手机的说法
    HAND = ['M11 6H21V26H11Z M7 12L3 16L7 20 M25 12L29 16L25 20', 'M21 14A5 5 0 1 1 11 14A5 5 0 1 1 21 14 M2.5 22Q5 17.5 8 16 M24 16Q27 17.5 29.5 22'], small = () => !!W.matchMedia?.('(pointer: coarse) and (max-width: 760px), (pointer: coarse) and (max-height: 480px)').matches, items = () => T.items.map((x, i) => small() && T.phone?.[i] ? { ...T.phone[i], icon: HAND[i] } : { ...x, icon: ICON[i] }); let host = null, dlg = null, watch = 0, wait = false, busy = false, fresh = false, tone = 'night';
  const asked = () => { try { return W.localStorage.getItem(KEY) === MARK; } catch { return true; } }, done = () => { try { W.localStorage.setItem(KEY, MARK); } catch { } };
  function draw(state = '') {
    busy = state === 'busy'; const right = dlg.querySelector('.pk-r');
    for (const b of dlg.querySelectorAll('[data-k^="tone|"]')) b.setAttribute('aria-checked', b.dataset.k === 'tone|' + tone); for (const i of dlg.querySelectorAll('.pk-pic img')) i.toggleAttribute('data-on', i.dataset.v === tone); if (!state && right.childElementCount) return;
    right.innerHTML = '<header class="fw-hd"><h2 id="hm-pack" tabindex="-1">' + esc(T.title) + '</h2></header><div class="pk-in"><p class="pk-lead">' + esc(T.lead) + '</p><ul class="nw">' + items().map(x => '<li>' + '<svg class="glyph" viewBox="0 0 32 32" aria-hidden="true"><path d="' + x.icon + '"/></svg>' + '<b>' + esc(x.t) + '</b><span>' + esc(x.d) + '</span></li>').join('') + '</ul><p class="pk-note">' + esc(T.note) + '</p>' + (state && !busy ? '<p class="pk-bad" role="status">' + esc(state) + '</p>' : '') + '</div>' +
      (busy ? '<div class="pk-run" role="status"><i></i><span>' + esc(GUIDE_TEXT.skinBusy) + '</span></div>' : '<footer class="modal-foot"><button type="button" class="verdict yes" data-k="yes"><i></i>' + esc(state ? GUIDE_TEXT.skinRetry : T.yes) + '</button><button type="button" class="verdict no" data-k="no"><i></i>' + esc(T.no) + '</button></footer>');
  }
  function open() {
    if (host || runtimeDisposed) return false; tone = heminiTheme.toneNow(); host = D.createElement('div'); host.id = 'hemini-pack-host'; const root = host.attachShadow({ mode: 'open' }), st = D.createElement('style'); st.textContent = WINDOW_CSS + '\n' + /* @pack-css */""; applyTheme(host);
    dlg = D.createElement('dialog'); dlg.className = 'fw pack'; dlg.setAttribute('aria-labelledby', 'hm-pack');
    dlg.innerHTML = '<div class="fw-deck"><section class="fw-win pk-l" data-side="l"><div class="pk-pic">' + Object.entries(SKIN_ART).map(([v, u]) => '<img src="' + u + '" data-v="' + v + '" alt="">').join('') + '</div><div class="pk-tone" role="radiogroup" aria-label="' + esc(T.tone) + '">' + Object.entries(heminiTheme.names).map(([v, n]) => '<button type="button" role="radio" data-k="tone|' + v + '">' + esc(n) + '</button>').join('') + '</div></section><section class="fw-win pk-r confirm-dlg" data-side="r"></section></div>';
    root.append(st, dlg); heminiLayer().append(host); draw();
    dlg.addEventListener('cancel', e => { e.preventDefault(); shut(); }); dlg.addEventListener('click', e => { const k = e.target.closest('[data-k]')?.dataset.k; if (!k) return; if (k.startsWith('tone|')) { tone = k.slice(5); heminiSound.play('move'); draw(); } else if (k === 'no') shut(); else void go(); });
    fresh = true; heminiTheme.answer(); heminiSound.play('window'); heminiForm.sheet(dlg); dlg.querySelector('.yes').focus({ preventScroll: true }); return true;
  }
  // 装的时候窗留着，说清楚正在做什么；中途关掉也照常装完，酒馆自己的提示条会报结果
  async function go() { if (busy) return; draw('busy'); const now = await heminiTheme.install(tone); if (!dlg) return; if (now === 'failed') return draw(heminiTheme.trouble); shut(); }
  function shut() { if (!dlg) return; const h = host, d = dlg, left = !busy && heminiTheme.status() !== 'on'; host = dlg = null; if (d.open) { heminiForm.unsheet(d); d.close(); } h.remove(); wait = false; if (left && heminiTheme.status() === 'none') try { W.toastr?.info(T.skipped, 'Hemini'); } catch { } }
  // 等酒馆安静下来再问。没装、或上次没装成的才问；查不出来（不是酒馆、版本太老）就当不用问
  async function schedule() {
    if (asked() || watch) return; wait = true; let s = 'na'; try { s = await Promise.race([heminiTheme.look(), new Promise(r => W.setTimeout(() => r('na'), 15000))]); } catch { } if (runtimeDisposed || !['none', 'failed'].includes(s)) { wait = false; if (['on', 'off', 'reload', 'old'].includes(s)) done(); return; } let calm = 0, tries = 0;
    watch = W.setInterval(() => { if (runtimeDisposed || asked() || ++tries > 900) { wait = false; return halt(); } if (guide.busy() || activeTeardown || D.getElementById('hemini-shop-host')) { calm = 0; return; } if (++calm >= 2) { halt(); open(); } }, 800);
  }
  const halt = () => { W.clearInterval(watch); watch = 0; }; cleanupFns.push(() => { halt(); const h = host; host = dlg = null; h?.remove(); });
  return { open, schedule, answered: done, get fresh() { return fresh; }, get waiting() { return wait || !!host; } };
})();
runtimeHandle.asking = () => heminiPack.waiting;      // 拓展包的小教程看见这个就先等着
heminiPack.schedule();
