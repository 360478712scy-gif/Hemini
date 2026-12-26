// ── 换连接配置 ── 聊天底栏里写着眼下用的是哪一条，点开换一条，不用去翻「API 连接」。
// 酒馆存连接配置时，会把当时的预设和正则也记进去，一换就连 Hemini 一起换掉。第一次遇到这种，问一句，按玩家说的办，以后不再问
const heminiLines = (() => {
  const T = CARE_TEXT.line, { st, box, keep, text, say, until } = heminiCare, cm = () => st()?.extensionSettings?.connectionManager, sel = () => D.getElementById('connection_profiles'); let busy = false;
  const list = () => { const c = cm(); return !sel() || !Array.isArray(c?.profiles) || st().extensionSettings.disabledExtensions?.includes('connection-manager') ? [] : c.profiles.filter(p => p?.id && p.name && p.mode !== 'tc' && (!p.kind || /^(?:default|normal|chat)$/i.test(p.kind))); };
  const now = () => list().find(p => p.id === cm().selectedProfile) || null, mine = () => st()?.chatCompletionSettings?.preset_settings_openai;
  // 只有一条、而且正在用，就没有可换的，不占地方
  const status = () => { const l = list(), on = now(); return l.length > 1 || l.length && !on ? { on: on?.id || '', name: on?.name || T.head } : null; };
  async function use(id) {
    if (busy) return; if (heminiCare.writing()) return say(CARE_TEXT.leave.generating); const p = list().find(x => x.id === id); if (!p) return say(T.gone); if (id === cm().selectedProfile && st().onlineStatus !== 'no_connection') return; busy = true;
    try {
      const other = p.preset && p.preset !== mine() || p['regex-preset'], kept = box().lines ||= {};
      if (other && kept[id] !== 'with') {
        const a = await heminiAsk({ title: text(T.title, { name: p.name }), lead: T.lead, note: T.note, yes: T.only, no: T.with }); if (!a) return;
        if (a.yes) { delete p.preset; delete p['regex-preset']; p.exclude = [...new Set([...(Array.isArray(p.exclude) ? p.exclude : []), 'preset', 'regex-preset'])]; } else kept[id] = 'with'; keep();
      }
      const was = cm().selectedProfile; quickBar.flash(T.busy); let loaded = false; const c = st(), e = c.eventTypes?.CONNECTION_PROFILE_LOADED, hit = () => { loaded = true; }; if (e) c.eventSource.on(e, hit);
      try { sel().value = id; sel().dispatchEvent(new W.Event('change', { bubbles: true })); await until(() => loaded, 10000); } finally { if (e) (c.eventSource.removeListener || c.eventSource.off).call(c.eventSource, e, hit); }
      if (was && was !== id) { box().lineBack = was; keep(); } await until(() => st().onlineStatus !== 'no_connection', 5000); const ok = st().onlineStatus !== 'no_connection' || await heminiCare.link(); if (!runtimeDisposed) quickBar.flash(text(ok ? T.done : T.bad, { name: p.name }));
    } finally { busy = false; if (!runtimeDisposed) quickBar.sync(); }
  }
  function menu(btn) {
    if (heminiPick.open) return heminiPick.shut(); const on = cm().selectedProfile, l = list(), back = l.find(p => p.id === box().lineBack && p.id !== on);
    heminiPick.show(btn, [{ head: T.head }, ...(back ? [{ v: 'back', t: text(T.back, { name: back.name }) }] : []), ...l.map(p => ({ v: p.id, t: p.model && p.model !== p.name ? p.name + '　' + p.model : p.name }))], on || '', v => void use(v === 'back' ? back.id : v), heminiPick.tint());
  }
  return { status, menu, use, list, get busy() { return busy; } };
})();
