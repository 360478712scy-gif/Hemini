// ── 手动导入新版以后，接上原来的设置 ── 自动更新是原地换内容，设置都在；自己下载文件再导入，酒馆会当成一份全新的预设，开关、参数、自己加的条目全是出厂的样子。
// 旧的那份其实还在列表里。新面板第一次在一份“没人动过”的预设里启动时，把旧的那份接过来，留一颗按钮可以改回默认。
// 只在很有把握时自动接：来源比这份旧、这份从没启动过、眼下的设置也没人动过。同一版又导入一次，多半是想重来，只问不接
const heminiInherit = (() => {
  const FACTORY = /* @factory */{}, T = CARE_TEXT.carry, MARK = 'hemini_ready', FRESH = 'hemini-carry-fresh', BEFORE = 'hemini-carry-before', { st, box, keep, pause, until, listen, text, say } = heminiCare;
  const pm = () => st()?.getPresetManager?.('openai'), oai = () => st()?.chatCompletionSettings || {}, copy = v => JSON.parse(JSON.stringify(v)), named = () => String(pm()?.getSelectedPresetName?.() || ''), get = n => pm()?.getCompletionPresetByName?.(n), names = () => Object.keys(pm()?.getPresetList?.()?.preset_names || {});
  const panel = p => p?.extensions?.tavern_helper?.scripts?.find?.(x => x?.id === PANEL_SCRIPT_ID), ours = p => !!panel(p) && Array.isArray(p.prompts) && CORE_SIGNATURE_IDS.every(id => p.prompts.some(x => x?.identifier === id)), ver = p => /const PRESET_VER = '(\d+\.\d+\.\d+)'/.exec(panel(p)?.content || '')?.[1] || p?.hemini_from || '';
  const order = p => (p.prompt_order?.find?.(x => String(x?.character_id) === '100001') || p.prompt_order?.[0])?.order || [], older = (a, b) => updaterEngine.compareSemver(a, b);
  // 和出厂的一模一样，才算没人动过
  function untouched(p) {
    const o = order(p), rx = p.extensions?.regex_scripts || []; if (o.length !== Object.keys(FACTORY.order).length || rx.length !== Object.keys(FACTORY.regex).length) return false;
    if (p.prompts?.length !== Object.keys(FACTORY.texts).length || p.prompts.some(x => FACTORY.texts[x?.identifier] !== heminiStamp(x?.content))) return false;
    const ids = Object.keys(FACTORY.order);
    return o.every((x, i) => x?.identifier === ids[i] && FACTORY.order[x.identifier] === !!x.enabled) && rx.every(r => FACTORY.regex[r?.id] === !r?.disabled) && Object.entries(FACTORY.params).every(([k, v]) => p[k] === v);
  }
  // 眼下真正在用的设置：在酒馆里拖了滑块、拨了开关，没点保存的话只在这里，不在预设文件里
  const LIVE = { temperature: 'temp_openai', top_p: 'top_p_openai' };
  function current(p) {
    const s = oai(), next = copy(p); if (Array.isArray(s.prompts)) next.prompts = copy(s.prompts); if (Array.isArray(s.prompt_order)) next.prompt_order = copy(s.prompt_order); if (Array.isArray(s.extensions?.regex_scripts)) next.extensions.regex_scripts = copy(s.extensions.regex_scripts);
    for (const k of Object.keys(FACTORY.params)) { const v = s[LIVE[k] || k]; if (v !== undefined) next[k] = typeof FACTORY.params[k] === 'number' ? Number(v) : v; } return next;
  }

  // ── 备份 ── 放在这个标签页里，刷新了也在。面板程序占了两兆多，不存它，用的时候从现在这份里补回来
  const slim = p => { const v = copy(p), s = panel(v); v.hemini_from = ver(p); if (s) { v.hemini_originals = updaterEngine.originalTexts(p); s.content = ''; } return v; }, held = new Map();
  const put = (k, v) => { held.set(k, v); try { v ? W.sessionStorage.setItem(k, JSON.stringify(v)) : W.sessionStorage.removeItem(k); } catch { try { W.sessionStorage.removeItem(k); } catch { } } }, take = k => { if (held.get(k)) return held.get(k); try { return JSON.parse(W.sessionStorage.getItem(k) || 'null'); } catch { return null; } };
  const fill = (p, from) => { const v = copy(p), s = panel(v), f = panel(from); delete v.hemini_from; delete v.hemini_originals; if (s && f) Object.assign(s, copy(f), { enabled: true }); return v; };

  const seen = n => !!get(n)?.extensions?.[MARK] || !!box().seen?.[n], live = n => { if (named() === n && oai().extensions) oai().extensions[MARK] = 1; };
  function settle(n) { (box().seen ||= {})[n] = PRESET_VER; box().last = n; keep(); }
  // 写进预设文件，存成功了再让酒馆重新选中它：参数、开关、正则都由酒馆自己装上，和玩家手动选一次完全一样。
  // 重新选中时脚本会被重新加载，后面的事做不成，所以要记的都在选中之前记（kept）
  async function write(name, next, kept) {
    const p = get(name), was = copy(p), swap = v => { for (const k of Object.keys(p)) delete p[k]; Object.assign(p, copy(v)); }; (next.extensions ||= {})[MARK] = 1; swap(next);
    try { await pm().savePreset(name, p, { skipUpdate: true }); } catch (err) { swap(was); throw err; }
    settle(name); kept?.(); if (named() === name) await pm().selectPreset(pm().findPreset(name));
  }
  // 接口、模型、代理这些一律用眼下的，不用旧预设里存的
  const LINK = /^(?:chat_completion_source|reverse_proxy|proxy_password|bypass_status_check|.*_(?:model|endpoint|region|base_url)|(?:custom|vertexai|azure|openrouter|workers_ai|siliconflow|minimax|zai|pollinations)_.*)$/;
  function join(old, now) {
    const next = updaterEngine.mergePresetData(copy(old), copy(now), null).mergedPreset; delete next.hemini_from; for (const k of Object.keys(next)) { if (!(k in now)) delete next[k]; else if (LINK.test(k)) next[k] = copy(k in oai() ? oai()[k] : now[k]) ?? now[k]; } const s = panel(next); if (s) s.enabled = true; return next;
  }
  // 比这份旧的里面，取上次在用的那份；没有记录（以前的面板不记）就取最新的一份。改名后还没清掉的旧文件不算
  function source(now) {
    const gone = st().extensionSettings?.hemini_renamed, list = names().filter(n => n !== now && !(gone?.to === now && gone.from === n)).map(n => ({ n, p: get(n) })).filter(x => ours(x.p) && ver(x.p) && older(ver(x.p), PRESET_VER) <= 0); if (!list.length) return null;
    list.sort((a, b) => older(ver(b.p), ver(a.p)) || names().indexOf(b.n) - names().indexOf(a.n)); const x = list.find(x => x.n === box().last) || list[0], b = take(BEFORE); return b?.name === x.n && b.live ? { n: x.n, p: b.preset } : x;
  }
  const quiet = () => until(() => !heminiCare.writing() && !activeTeardown && !summaryEngine.isBusy(), 120000, 500);
  // 按钮上的事：做成了才收起提示，没成就留着，可以再点
  const press = (b, job, done) => { b.disabled = true; void (async () => { if (!await quiet()) { b.disabled = false; return say(CARE_TEXT.leave.generating); } try { await job(); heminiNote.hide('carry'); say(done, 'success'); } catch (err) { console.warn('Hemini 沿用旧设置', err); b.disabled = false; say(T.failed, 'warning'); } })(); };

  function told() {
    const t = box().carried, now = named(), f = take(FRESH), end = () => { delete box().carried; put(FRESH, null); keep(); }; if (!t || t.to !== now) return; if (f?.name !== now || t.seen && Date.now() - t.seen > 600000) return end();
    if (!t.seen) { t.seen = Date.now(); keep(); } heminiNote.show('carry', { tone: 'calm', text: text(T.title, { name: t.from }), sub: T.sub, shut: end, acts: [{ t: T.undo, stay: true, run: b => press(b, () => write(now, fill(f.preset, get(now)), end), T.undone) }] });
  }
  // 只问，不替他接：又导入了一次同名的、同一版换了个名字又导入的、眼下的设置已经动过的
  let asked = false;
  function offer(name, old, title) {
    if (asked || !old) return; asked = true; const end = () => { put(BEFORE, null); settle(name); }; heminiNote.show('carry', { tone: 'calm', text: title, sub: T.sameSub, shut: end, acts: [{ t: T.use, stay: true, run: b => press(b, () => write(name, join(old, get(name)), () => put(BEFORE, null)), T.used) }] });
  }
  function again() { const b = take(BEFORE), now = named(); if (!b || b.name !== now) return false; const p = get(now); if (!ours(p) || !untouched(p) || untouched(b.preset)) return false; offer(now, b.preset, T.same); return true; }

  async function look() {
    const c = st(); if (!c || c.mainApi !== 'openai' || !pm()?.getPresetList) return; await Promise.race([updaterEngine.nameSettled, pause(8000)]); await pause(700); if (runtimeDisposed) return; const name = named(), p = get(name), b = box(); if (!name || !ours(p) || ver(p) !== PRESET_VER) return;
    const all = new Set(names()); for (const n of Object.keys(b.seen ||= {})) if (!all.has(n)) delete b.seen[n]; const updated = !!CAME_FROM || c.extensionSettings.hemini_renamed?.to === name, first = !seen(name) && !updated && untouched(p), from = first ? source(name) : null;
    if (!from || untouched(from.p)) { if (!b.seen[name] || b.last !== name) settle(name); told(); again(); return void tag(name); }
    const sure = older(ver(from.p), PRESET_VER) < 0 && untouched(current(p)), free = sure && await quiet(); if (runtimeDisposed || named() !== name) return;
    if (!free || !untouched(get(name)) || !untouched(current(get(name)))) { offer(name, from.p, text(T.found, { name: from.n })); return void tag(name); }
    const now = copy(get(name)); put(FRESH, { name, preset: slim(now) }); try { await write(name, join(from.p, now), () => { b.carried = { from: from.n, to: name, seen: 0 }; put(BEFORE, null); keep(); }); if (!runtimeDisposed) told(); } catch (err) { console.warn('Hemini 沿用旧设置', err); put(FRESH, null); offer(name, from.p, text(T.found, { name: from.n })); }
  }
  // “启动过了”这个记号也写进预设里：改名、换一台设备、酒馆设置被别的页面盖掉，都认得。等闲下来再写，只写一次
  async function tag(name) { live(name); if (get(name)?.extensions?.[MARK]) return; await pause(9000); if (!await quiet() || runtimeDisposed || named() !== name) return; const p = get(name); if (!p?.extensions || p.extensions[MARK]) return; p.extensions[MARK] = 1; try { await pm().savePreset(name, p, { skipUpdate: true }); } catch { delete p.extensions[MARK]; } }
  function start() {
    // 导入的那一刻，手上这份眼下的样子先抄下来：同名会被盖掉，不同名也可能有没保存的改动
    listen('OAI_PRESET_IMPORT_READY', e => { const n = String(e?.presetName || ''), now = named(); if (!n || !ours(e.data)) return; const same = n === now, p = get(same ? n : now); if (ours(p)) put(BEFORE, { name: same ? n : now, live: true, preset: slim(current(p)) }); else if (ours(get(n))) put(BEFORE, { name: n, preset: slim(get(n)) }); });
    listen('OAI_PRESET_CHANGED_AFTER', () => { asked = false; if (take(BEFORE)) setTimeout(() => { if (!runtimeDisposed) again(); }, 1200); }); listen('PRESET_RENAMED_BEFORE', e => { if (e?.apiId !== 'openai' || !e.newName) return; const b = box(); if (b.seen?.[e.oldName]) b.seen[e.newName] = b.seen[e.oldName]; if (b.last === e.oldName) b.last = e.newName; if (b.carried?.to === e.oldName) b.carried.to = e.newName; keep(); }); void look().catch(err => console.warn('Hemini', err));
  }
  return { start, untouched, source, ours, current };
})();
heminiInherit.start();
