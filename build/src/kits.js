// ── 预设方案 ── 把眼下整套设置存成一份、起个名字，随时一键换回来，不用再一项一项拨。
// 存在酒馆自己的设置里，换个浏览器也在；登录了账号，还会跟着账号走（account.js）。
// 一份方案记的是：条目开关、采样参数、正则、篇幅、消息处理、亲密偏好、原生思维链。外观、入口、声音和归档进度不算在内，换方案时不去动。
const heminiKits = (() => {
  const SPOT = 'hemini_kits', MOST = 60, ears = new Set(), clone = v => JSON.parse(JSON.stringify(v ?? null)), stamp = () => Date.now();
  let loose = null;   // 不在酒馆里（比如预览页）：只在这一页里有效
  const blank = () => ({ v: 1, list: [], last: '', gone: {}, before: null });
  function box() { const s = adapter.getST()?.extensionSettings; if (!s) return loose ??= blank(); const b = s[SPOT]; if (!b || typeof b !== 'object' || !Array.isArray(b.list)) s[SPOT] = blank(); else { b.gone ||= {}; } return s[SPOT]; }
  function keep() { try { adapter.getST()?.saveSettingsDebounced?.(); } catch { } tell(); }
  const tell = () => { for (const f of [...ears]) try { f(); } catch (err) { console.warn('Hemini 方案', err); } };
  const list = () => box().list, get = id => list().find(k => k.id === id) || null, tidy = s => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 16), find = name => { const n = tidy(name).toLowerCase(); return list().find(k => k.name.toLowerCase() === n) || null; };
  const fresh = () => { for (let i = list().length + 1; ; i++) if (!find('方案 ' + i)) return '方案 ' + i; };

  // 现在这套设置长什么样
  const shape = (env, more = {}) => heminiCompat.plain({ prompts: { ...env.prompts }, params: { ...env.params }, regexes: { ...env.regexes }, bdsmPref: readBdsmPref(), protocol: externalProtocol?.getConfig?.() || null, native: nativeReasoningView.available() ? nativeReasoningView.isHidden() : null, ...more });
  // 两边都认得的项目全一样，就算是同一套。预设升级后多出来、少掉的条目不算差别
  const like = (a, b, bool) => !a || !b || Object.keys(a).every(k => !Object.hasOwn(b, k) || (bool ? !!a[k] === !!b[k] : JSON.stringify(a[k]) === JSON.stringify(b[k])));
  const fits = (k, s) => like(k.state.prompts, s.prompts, true) && like(k.state.params, s.params) && like(k.state.regexes, s.regexes, true) && like(k.state.protocol, s.protocol) && !!k.state.bdsmPref === !!s.bdsmPref && (k.state.native == null || s.native == null || k.state.native === s.native);
  const match = s => list().find(k => fits(k, s)) || null;
  // 把一份方案套到现在的设置上：认得的才改
  // 方案可能是别人做的（工坊里装的、从别处同步来的），所以只收看得懂的：类型对得上、数字在范围里、文字里没有网页符号；不合的那一项就当没写
  const RANGE = { temperature: [0, 2], top_p: [0, 1], openai_max_tokens: [256, 1000000] }, EFFORT = ['auto', 'low', 'medium', 'high', 'max', 'min'], map = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const plain = (v, d = 0) => v === null || typeof v === 'boolean' || typeof v === 'number' && Number.isFinite(v) || typeof v === 'string' && v.length < 200 && !/[<>"'&`]/.test(v) || d < 3 && typeof v === 'object' && Object.keys(v).length < 200 && Object.entries(v).every(([k, x]) => plain(k) && plain(x, d + 1));
  const right = (k, v) => plain(v) && (!RANGE[k] || typeof v === 'number' && v >= RANGE[k][0] && v <= RANGE[k][1]) && (k !== 'reasoning_effort' || EFFORT.includes(v)), pickBy = (o, ok) => Object.fromEntries(Object.entries(map(o) ? o : {}).slice(0, 600).filter(([k, v]) => k.length < 160 && plain(k) && ok(k, v)));
  const tidyState = s => ({ prompts: pickBy(s?.prompts, (k, v) => typeof v === 'boolean'), params: pickBy(s?.params, right), regexes: pickBy(s?.regexes, (k, v) => typeof v === 'boolean'), bdsmPref: s?.bdsmPref === true, protocol: map(s?.protocol) ? pickBy(s.protocol, right) : null, native: typeof s?.native === 'boolean' ? s.native : null });
  const known = (to, from) => { const o = { ...to }; for (const k of Object.keys(from || {})) if (Object.hasOwn(o, k) && right(k, from[k]) && (o[k] == null || typeof from[k] === typeof o[k])) o[k] = from[k]; return o; };
  const onto = (state, s) => ({ prompts: known(s.prompts, state.prompts), params: known(s.params, state.params), regexes: known(s.regexes, state.regexes), bdsmPref: !!state.bdsmPref, protocol: s.protocol ? known(s.protocol, state.protocol) : null, native: state.native ?? s.native });

  function add(name, state) { const b = box(); if (b.list.length >= MOST) return null; const k = { id: 'k' + stamp().toString(36) + Math.random().toString(36).slice(2, 6), name: tidy(name) || fresh(), at: stamp(), state: tidyState(state) }; b.list.push(k); b.last = k.id; keep(); return k; }
  function update(id, state) { const k = get(id); if (!k) return null; k.state = tidyState(state); k.at = stamp(); box().last = id; keep(); return k; }
  function rename(id, name) { const k = get(id), n = tidy(name); if (!k || !n || n === k.name) return k; k.name = n; k.at = stamp(); keep(); return k; }
  function remove(id) { const b = box(), i = b.list.findIndex(k => k.id === id); if (i < 0) return null; const [k] = b.list.splice(i, 1); b.gone[id] = stamp(); if (b.last === id) b.last = ''; keep(); return k; }
  function put(k) { const b = box(); if (get(k.id)) return; Reflect.deleteProperty(b.gone, k.id); k.at = stamp(); b.list.push(k); keep(); }   // 删错了，放回来
  // 换之前要是一套没存过的设置，替玩家留一份“切换前”，换错了能回去
  function mind(s) { if (!match(s)) box().before = { state: clone(s), at: stamp() }; }

  // 不开面板也能换：聊天底栏、斜杠命令走这里。面板开着就交给面板，那边能撤销
  let busy = null; const hands = { open: null };   // open：面板开着时，由它来换
  function use(id) {
    const k = id === 'before' ? box().before && { id: '', name: '切换前的设置', state: box().before.state } : get(id); if (!k) return Promise.resolve(null); if (busy) return busy;
    return busy = (async () => {
      if (hands.open) await hands.open(k); else {
        const env = await adapter.load(); if (!env?.isHemini || !env.canWritePrompts) throw new Error('当前未使用 Hemini 预设'); const s = shape(env), to = heminiCompat.mask(onto(k.state, s)); if (id !== 'before') mind(s);
        const diff = (a, b, bool) => Object.fromEntries(Object.keys(b).filter(x => bool ? !!a[x] !== !!b[x] : a[x] !== b[x]).map(x => [x, bool ? !!b[x] : b[x]])), dp = diff(s.prompts, to.prompts, true), da = env.canWriteParams ? diff(s.params, to.params) : {}, dr = env.canWriteRegex ? diff(s.regexes, to.regexes, true) : {};
        if (Object.keys(dp).length || Object.keys(da).length || Object.keys(dr).length) await adapter.save(env, dp, da, dr); if (to.protocol && !like(to.protocol, s.protocol)) externalProtocol.setConfig(to.protocol); if (to.bdsmPref !== s.bdsmPref) writeBdsmPref(to.bdsmPref);
        if (to.native != null && nativeReasoningView.available() && to.native !== nativeReasoningView.isHidden()) nativeReasoningView.toggle(); if (Object.keys(dr).length) nativeReasoningView.sync(); try { quickBar.sync(); } catch { }
      }
      const b = box(); b.last = k.id; if (id === 'before') b.before = null; keep(); return k;
    })().finally(() => { busy = null; });
  }
  // 眼下用的是哪一份：完全一样的那份；改过几处的，算“某某（已修改）”
  async function status() { try { const env = await adapter.load(); if (!env?.isHemini) return null; const s = shape(env), k = match(s), l = !k && get(box().last); return { on: k, from: l || null, any: list().length > 0, before: !!box().before }; } catch { return null; } }

  // ── 跟账号对一遍 ── 同一份以后改的为准；在别处删掉的这边也删。返回合并后的整份
  function merge(far) {
    const b = box(), gone = { ...b.gone }; for (const [id, t] of Object.entries(far?.gone || {})) gone[id] = Math.max(gone[id] || 0, t); const by = new Map(b.list.map(k => [k.id, k])); let moved = false;
    for (const k of far?.list || []) { if (!k?.id || !k.state) continue; const mine = by.get(k.id); if (!mine || k.at > mine.at) { by.set(k.id, { id: k.id, name: tidy(k.name) || fresh(), at: +k.at || 0, state: tidyState(k.state) }); moved = true; } } for (const [id, t] of Object.entries(gone)) if (by.has(id) && by.get(id).at <= t) { by.delete(id); moved = true; }
    b.list = [...by.values()].slice(0, MOST); b.gone = gone; if (!get(b.last)) b.last = ''; if (moved) keep(); return pack();
  }
  const pack = () => { const b = box(); return { v: 1, list: clone(b.list), gone: { ...b.gone } }; };
  return { list, get, find, add, update, rename, remove, put, use, status, shape, fits, match, onto, mind, merge, pack, fresh, hands, get last() { return get(box().last); }, set last(id) { box().last = id || ''; keep(); }, get before() { return box().before; }, onChange(f) { ears.add(f); return () => ears.delete(f); } };
})();
