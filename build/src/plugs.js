// ── 停用其他插件 ── 一次停掉、一次恢复，页面只刷新一回。只动第三方插件；Hemini 离不开的几个、它们依赖的，都留着。停了哪些记在酒馆设置里，换预设、换设备都找得回来
const heminiPlugs = (() => {
  const T = CARE_TEXT.plugs, FLAG = 'hemini-plugs-check', { st, box, keep, text, say, held, saved, reload } = heminiCare;
  const NEED = new Set(['third-party/JS-Slash-Runner', 'third-party/ST-Prompt-Template', 'third-party/' + heminiTheme.SOURCE.folder]), NAMES = /^(?:酒馆助手|Tavern ?Helper|JS-Slash-Runner|Prompt Template|提示词模板|酒馆拓展包)/i, short = n => n.replace(/^third-party\//, ''), disabled = () => st()?.extensionSettings?.disabledExtensions || [];
  // 眼下仍停着的、而且是我们停的。玩家自己又打开的就不算了
  const alive = () => { const d = new Set(disabled()); return (box().plugs || []).filter(n => d.has(n)); }, able = () => Array.isArray(st()?.extensionSettings?.disabledExtensions) && typeof st().getRequestHeaders === 'function'; let busy = false;
  async function scan() {
    const r = await W.fetch('/api/extensions/discover'); if (!r.ok) throw new Error('discover ' + r.status); const names = (await r.json()).map(x => typeof x === 'string' ? x : x?.name).filter(n => /^third-party\//.test(n || ''));
    const list = await Promise.all(names.map(async n => { let m = {}; try { const q = await W.fetch('/scripts/extensions/' + n.split('/').map(encodeURIComponent).join('/') + '/manifest.json'); if (q.ok) m = await q.json(); } catch { } return { n, name: String(m.display_name || short(n)), ver: String(m.version || ''), deps: Array.isArray(m.dependencies) ? m.dependencies : [], hook: !!(m.hooks?.disable || m.hooks?.enable) }; }));
    const must = new Set(list.filter(x => NEED.has(x.n) || NAMES.test(x.name)).map(x => x.n)); for (let more = true; more;) { more = false; for (const x of list) if (must.has(x.n)) for (const d of x.deps) { const hit = list.find(y => short(y.n).toLowerCase() === short(String(d)).toLowerCase()); if (hit && !must.has(hit.n)) { must.add(hit.n); more = true; } } }
    return list.map(x => ({ ...x, must: must.has(x.n), on: !disabled().includes(x.n) }));
  }
  async function change(off, names, hooks = []) {
    const s = st().extensionSettings, was = [...s.disabledExtensions], mine = [...box().plugs || []]; let m = null; if (hooks.length) try { m = await W.eval('import("/scripts/extensions.js")'); } catch { }
    // 有的插件停用前要自己收拾一下，这几个走酒馆自己的停用
    const tidy = async on => { const f = on ? m?.enableExtension : m?.disableExtension; if (f) for (const n of hooks) try { await f(n, false); } catch (err) { console.warn('Hemini', err); } }; await tidy(!off);
    const now = new Set(s.disabledExtensions); for (const n of names) off ? now.add(n) : now.delete(n); s.disabledExtensions = [...now]; box().plugs = off ? [...new Set([...alive(), ...names])] : mine.filter(n => !names.includes(n));
    const ok = await saved(e => names.every(n => !!e.disabledExtensions?.includes(n) === off)); if (!ok) { await tidy(off); s.disabledExtensions = was; box().plugs = mine; keep(); say(CARE_TEXT.leave.failed, 'warning'); return false; }
    try { W.sessionStorage.setItem(FLAG, off ? 'off' : 'on'); } catch { } reload(); return true;
  }
  async function open() {
    if (busy || !able()) return; const no = held(); if (no) return say(no); busy = true;
    try {
      let list; try { list = await scan(); } catch (err) { console.warn('Hemini', err); return say(T.read, 'warning'); } const rows = list.filter(x => x.on && !x.must), stay = list.filter(x => x.on && x.must).map(x => x.name); if (!rows.length) return say(T.none);
      const a = await heminiAsk({ title: T.title, lead: T.lead, rows: rows.map(x => ({ k: x.n, t: x.name, d: [x.name === short(x.n) ? '' : short(x.n), x.ver && 'v' + x.ver].filter(Boolean).join(' · ') })), note: (stay.length ? text(T.keep, { names: stay.join('、') }) : '') + T.warn, yes: T.yes, no: T.no }); if (!a?.picked.length) return; const late = held(); if (late) return say(late);
      await change(true, a.picked, rows.filter(x => x.hook && a.picked.includes(x.n)).map(x => x.n));
    } finally { busy = false; }
  }
  async function back() { if (busy || !able()) return; const no = held(), l = alive(); if (no) return say(no); if (!l.length) return; busy = true; try { const hooks = await scan().then(a => a.filter(x => x.hook && l.includes(x.n)).map(x => x.n), () => []); await change(false, l, hooks); } finally { busy = false; } }
  function start() {
    let flag = ''; try { flag = W.sessionStorage.getItem(FLAG) || ''; W.sessionStorage.removeItem(FLAG); } catch { } const mine = box().plugs || [], l = alive(); if (flag === 'off' && !l.length) say(T.lost, 'warning'); if (l.length !== mine.length) { box().plugs = l; keep(); }
    if (l.length) heminiNote.show('off', { tone: '', text: text(T.off, { n: l.length }), sub: T.offSub, acts: [{ t: T.back, stay: true, run: b => { b.disabled = true; back().finally(() => { b.disabled = false; }); } }] });
  }
  return { open, back, start, get count() { return alive().length; }, get shown() { return able(); }, scan };
})();
heminiPlugs.start();
