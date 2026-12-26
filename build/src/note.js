// ── 输入框上方的提示条 ── 出了事、少了东西，就在这里说一句，旁边直接给能点的按钮。一次只说一件，要紧的先说；关掉要紧的，下一件再露面
const CARE_TEXT = /* @care-text */{}, NOTE_CSS = /* @note-css */"";
const heminiNote = (() => {
  const RANK = { fail: 5, link: 4, carry: 3, off: 2, own: 2, fit: 1 }, items = new Map(), HOST = 'hemini-note-host', X = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2 12 12M12 2 2 12"/></svg>'; let host = null, live = '', timer = 0;
  function mount() {
    const form = D.getElementById('send_form')?.parentElement; if (!form) return null; if (!host) { D.getElementById(HOST)?.remove(); host = D.createElement('div'); host.id = HOST; const root = host.attachShadow({ mode: 'open' }), st = D.createElement('style'); st.textContent = NOTE_CSS; root.append(st); root.addEventListener('click', press); }
    if (host.parentElement !== form) form.prepend(host); host.classList.toggle('light-ink', detectHostLight()); return host.shadowRoot;
  }
  function press(e) { const b = e.target.closest('button'), it = items.get(live); if (!b || b.disabled || !it) return; if (b.dataset.n === 'x') { it.shut?.(); return hide(live); } const a = it.acts[+b.dataset.n]; if (!a) return; if (!a.stay) hide(live); try { a.run(b); } catch (err) { console.warn('Hemini', err); } }
  function draw() {
    if (runtimeDisposed) return; const [id, it] = [...items].sort((a, b) => (RANK[b[0]] || 0) - (RANK[a[0]] || 0))[0] || []; clearTimeout(timer); if (!id) { const old = host?.shadowRoot.querySelector('.n'); live = ''; if (!old) return host?.remove(); const drop = () => { if (!live) { old.remove(); host?.remove(); } }; if (heminiFx.calm()) return drop(); old.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(6px)' }], { duration: 130, fill: 'both' }).finished.then(drop, drop); return; }
    const root = mount(); if (!root) return; const same = live === id && root.querySelector('.n'); live = id; root.querySelectorAll('.n').forEach(n => n.remove()); const box = D.createElement('section'); box.className = 'n'; box.dataset.tone = it.tone || ''; box.setAttribute('role', it.tone === 'bad' ? 'alert' : 'status');
    box.innerHTML = '<i aria-hidden="true"></i><p><b>' + esc(it.text) + '</b>' + (it.sub ? '<small title="' + esc(it.sub) + '">' + esc(it.sub) + '</small>' : '') + '</p><div>' + it.acts.map((a, n) => '<button type="button" data-n="' + n + '"' + (n ? '' : ' class="main"') + (a.tip ? ' title="' + esc(a.tip) + '"' : '') + (a.off ? ' disabled' : '') + '>' + esc(a.t) + '</button>').join('') + '</div><button type="button" class="x" data-n="x" aria-label="' + esc(CARE_TEXT.close) + '">' + X + '</button>'; root.append(box);
    if (!same && !heminiFx.calm()) box.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.22,1,.36,1)' }); if (it.till) timer = setTimeout(() => hide(id), Math.max(0, it.till - Date.now()));
  }
  function show(id, it) { items.set(id, { acts: [], ...it, till: it.ttl ? Date.now() + it.ttl : 0 }); draw(); }
  function hide(id) { if (items.delete(id)) draw(); }
  cleanupFns.push(() => { clearTimeout(timer); items.clear(); host?.remove(); host = null; }, heminiTone.watch(light => host?.classList.toggle('light-ink', light)));
  return { show, hide, has: id => items.has(id), get live() { return live; } };
})();

// ── 问一句 ── 和「角色卡自带美化」是同一种窗：标题、一句说明、几行可勾的、两颗圆钮。返回勾了哪几行；没答应就是 null
function heminiAsk({ title, lead = '', rows = [], note = '', yes, no, need = !!rows.length, onShown }) {
  return new Promise(end => {
    const host = D.createElement('div'); host.id = 'hemini-ask-host'; const root = host.attachShadow({ mode: 'open' }), css = D.createElement('style'), dlg = D.createElement('dialog'); css.textContent = WINDOW_CSS + '\n' + /* @compat-css */"" + '\n.compat>.dialogue>.detail{max-height:min(46vh,420px)!important;overflow:hidden auto!important;overscroll-behavior:contain;scrollbar-width:thin;padding:0 9px!important;margin:0 -9px}'; applyTheme(host); dlg.className = 'confirm-dlg compat'; dlg.setAttribute('aria-labelledby', 'hm-ask');
    dlg.innerHTML = '<div class="dialogue"><header><h2 id="hm-ask">' + esc(title) + '</h2><p class="confirm-copy">' + esc(lead) + '</p></header>' + (rows.length ? '<div class="detail">' + rows.map(r => '<button type="button" class="cp-r" role="checkbox" aria-checked="' + (r.on !== false) + '" data-k="' + esc(r.k) + '"><i aria-hidden="true"></i><b>' + esc(r.t) + '</b><span>' + esc(r.d || '') + '</span></button>').join('') + '</div>' : '') + '<footer class="modal-foot"><button type="button" class="verdict yes" data-a="yes"><i></i>' + esc(yes) + '</button><button type="button" class="verdict no" data-a="no"><i></i>' + esc(no) + '</button></footer>' + (note ? '<p class="cp-n">' + esc(note) + '</p>' : '') + '</div>';
    if (onShown) {
      dlg.querySelector('.confirm-copy').id = 'hm-ask-lead';
      dlg.setAttribute('aria-describedby', 'hm-ask-lead');
    }
    let open = true; const picked = () => [...dlg.querySelectorAll('.cp-r[aria-checked=true]')].map(b => b.dataset.k), check = () => { if (need) dlg.querySelector('[data-a=yes]').disabled = !picked().length; }, done = v => { if (!open) return; open = false; if (dlg.open) { try { heminiForm.unsheet(dlg); } catch { } dlg.close(); } host.remove(); end(v); };
    root.append(css, dlg); heminiLayer().append(host); check(); cleanupFns.push(() => done(null)); dlg.addEventListener('cancel', e => { e.preventDefault(); done(null); });
    dlg.addEventListener('click', e => { const r = e.target.closest('.cp-r'), a = e.target.closest('[data-a]'); if (r) { r.setAttribute('aria-checked', String(r.getAttribute('aria-checked') !== 'true')); heminiSound.play('pick'); check(); } else if (a && !a.disabled) done(a.dataset.a === 'yes' ? { yes: true, picked: picked() } : need ? null : { yes: false, picked: [] }); });
    heminiSound.play('window'); heminiForm.sheet(dlg); dlg.querySelector('.yes').focus({ preventScroll: true });
    if (dlg.open && host.isConnected) onShown?.();
  });
}
