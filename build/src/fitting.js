// ── 卡没装全，一次补上 ── 世界书、正则、脚本少启用了哪样，输入框上面说一句；点开勾好，一次装完。脚本默认不勾，由玩家自己决定。
// 酒馆自己的几个询问窗照常弹，不去抢；这次刚在那些窗里答过的，当场也不再啰嗦
const heminiFitting = (() => {
  const T = CARE_TEXT.fit, { st, box, keep, text, say, pause, until, listen } = heminiCare, SWITCH = '#角色脚本-script-enable-toggle, #character-script-enable-toggle'; let turn = 0;
  const card = () => { const c = st(); return c?.groupId ? null : c?.characters?.[c.characterId] || null; }, world = () => W.eval('import("/scripts/world-info.js")'), flat = l => (Array.isArray(l) ? l : []).flatMap(x => x?.type === 'folder' || Array.isArray(x?.scripts) ? flat(x.scripts) : [x?.value || x]);
  const entries = b => Object.values(b?.entries || {});
  async function missing(c = card()) {
    const d = c?.data; if (!d) return null; const x = d.extensions || {}, e = st().extensionSettings, out = {};
    if (entries(d.character_book).length) try { const names = (await world()).world_names || []; if (!x.world || !names.includes(x.world)) out.world = entries(d.character_book).length; } catch { }
    const rx = (Array.isArray(x.regex_scripts) ? x.regex_scripts : []).filter(r => r && !r.disabled); if (rx.length && !e.disabledExtensions?.includes('regex') && !e.character_allowed_regex?.includes(c.avatar)) out.regex = rx.length;
    const on = e.tavern_helper?.script?.enabled?.characters, th = Array.isArray(x.tavern_helper) ? Object.fromEntries(x.tavern_helper.filter(Array.isArray)) : x.tavern_helper, sc = flat(th?.scripts || x.TavernHelper_scripts).filter(s => s?.enabled !== false && s?.name); if (sc.length && Array.isArray(on) && !on.includes(c.avatar) && D.querySelector(SWITCH)) out.scripts = sc.map(s => s.name);
    return Object.keys(out).length ? out : null;
  }
  const names = m => ['world', 'regex', 'scripts'].filter(k => m[k]).map(k => T[k]).join('、');

  // 同名的世界书先比内容：一样就直接绑定；不一样就另存一本，绝不盖掉玩家那本
  const plain = b => JSON.stringify(Object.values(b?.entries || {}).map(e => [e.key || [], e.keysecondary || [], e.comment || '', e.content || '', !!e.constant, !!e.disable]).sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  // 世界书存成文件时，酒馆会去掉不能做文件名的字符。先按它的办法处理，再去比重名，不然会当成没有同名的，把玩家那本盖掉
  async function fileName(n) { try { const m = await W.eval('import("/scripts/utils.js")'), r = await m.getSanitizedFilename(n); if (r) return r; } catch { } return String(n).replace(/[\/\\?%*:|"<>]/g, '').trim(); }
  const here = c => card()?.avatar === c.avatar;
  async function addWorld(c) {
    const m = await world(), x = st(), book = x.convertCharacterBook(c.data.character_book), base = await fileName(c.data.character_book.name || c.name + "'s Lorebook"); let name = base, other = '';
    if (m.world_names.includes(base) && plain(await x.loadWorldInfo(base)) !== plain(book)) { for (let i = 2; m.world_names.includes(name); i++) name = base + ' (' + i + ')'; other = name; }
    if (!m.world_names.includes(name)) { await x.saveWorldInfo(name, book, true); await x.updateWorldInfoList(); }
    if (!m.world_names.includes(name) && !(await world()).world_names.includes(name) || !here(c)) return false;
    // 只有开场白的聊天，酒馆存角色时会把开场白换回第一条。先记成“用过了”，绑完再还原
    const meta = st().chatMetadata, was = meta?.tainted; if (meta) meta.tainted = true;
    try { if (m.charUpdatePrimaryWorld) await m.charUpdatePrimaryWorld(name); else { D.getElementById('character_world').value = name; D.getElementById('create_button')?.click(); } if (!await until(() => !here(c) || card()?.data?.extensions?.world === name, 6000) || !here(c)) return false; } finally { if (meta) { if (was === undefined) delete meta.tainted; else meta.tainted = was; } }
    try { m.setWorldInfoButtonClass?.(st().characterId, true); } catch { } if (other) say(text(T.same, { name: other })); return true;
  }
  function addRegex(c) { const e = st().extensionSettings; if (!Array.isArray(e.character_allowed_regex)) e.character_allowed_regex = []; if (!e.character_allowed_regex.includes(c.avatar)) e.character_allowed_regex.push(c.avatar); keep(); return true; }
  async function addScripts(c) { const s = D.querySelector(SWITCH); if (!s || !here(c)) return false; if (!s.checked) s.click(); return until(() => st().extensionSettings.tavern_helper?.script?.enabled?.characters?.includes(c.avatar), 4000); }

  async function open() {
    const c = card(), m = await missing(c); if (!m) return; const no = heminiCare.held(); if (no) { say(no); return show(m, c); }
    const a = await heminiAsk({ title: text(T.ask, { card: c.name }), lead: T.lead, yes: T.yes, no: T.no, rows: [m.world && { k: 'world', t: T.world, d: text(T.worldRow, { n: m.world }) }, m.regex && { k: 'regex', t: T.regex, d: text(T.regexRow, { n: m.regex }) }, m.scripts && { k: 'scripts', on: false, t: T.scripts, d: text(T.scriptsRow, { names: m.scripts.slice(0, 6).join('、') + (m.scripts.length > 6 ? ' 等 ' + m.scripts.length + ' 个' : '') }) }].filter(Boolean) });
    if (!a) return show(m, c); if (card()?.avatar !== c.avatar) return; const did = [], bad = [];
    skip(c, Object.keys(m).filter(k => !a.picked.includes(k)));      // 看过名单、没勾的，就是不想要，以后不再提
    for (const k of a.picked) { if (!here(c)) return; let ok = false; try { ok = await ({ world: addWorld, regex: addRegex, scripts: addScripts })[k](c); } catch (err) { console.warn('Hemini 补装', err); } (ok ? did : bad).push(T[k]); }
    if (did.length) say(text(T.done, { list: did.join('、') }), 'success'); if (bad.length) say(text(T.part, { list: bad.join('、') }), 'warning');
    if (a.picked.includes('regex') && card()?.avatar === c.avatar && !heminiCare.held()) try { await st().reloadCurrentChat(); } catch { }
  }
  function show(m, c) { heminiNote.show('fit', { tone: '', text: T.title, sub: text(T.sub, { list: names(m) }), acts: [{ t: T.go, run: () => void open() }, { t: T.skip, run: () => skip(c, Object.keys(m)) }] }); }
  function skip(c, list) { if (!list.length) return; const b = box().fitSkip ||= {}; b[c.avatar] = [...new Set([...skipped(c), ...list])].join(' '); keep(); }
  const skipped = c => String(box().fitSkip?.[c.avatar] || '').split(' ').filter(Boolean);

  // Hemini 自己的正则没放行：时间栏、思维链都会变成一堆原文
  function ownOff() { const e = st().extensionSettings, n = st().chatCompletionSettings?.preset_settings_openai, l = e.preset_allowed_regex?.openai; return !e.disabledExtensions?.includes('regex') && !!e.preset_allowed_regex && !l?.includes(n) ? n : ''; }
  async function own() {
    const env = await adapter.load(); if (!env?.isHemini || !ownOff()) return heminiNote.hide('own');
    heminiNote.show('own', { tone: 'bad', text: T.own, sub: T.ownSub, acts: [{ t: T.go, run: async () => { const e = st().extensionSettings, n = ownOff(); if (!n) return; (e.preset_allowed_regex.openai ||= []).push(n); keep(); say(T.ownDone, 'success'); if (st().chatId && !heminiCare.held()) try { await st().reloadCurrentChat(); } catch { } } }] });
  }

  // 等酒馆和助手自己的询问窗都关了、安静下来再看
  async function visit() {
    const my = ++turn; heminiNote.hide('fit'); if (!st()?.chatId) return heminiNote.hide('own'); let asked = false, calm = 0; const same = () => my === turn && !runtimeDisposed;
    for (let i = 0; i < 400 && same() && calm < 4; i++) { await pause(500); const pop = !!D.querySelector('dialog[open], .TH-popup') || [...heminiLayer().children].some(h => h.shadowRoot?.querySelector('dialog[open]')); if (pop) asked = true; calm = pop || heminiCare.writing() ? 0 : calm + 1; }
    if (!same() || calm < 4) return; await own(); if (!same() || asked) return; const c = card(), m = await missing(c); if (!m || !same() || Object.keys(m).every(k => skipped(c).includes(k))) return; show(m, c);
  }
  function start() { const go = () => void visit().catch(err => console.warn('Hemini 补装检查', err)); listen('CHAT_CHANGED', go); listen('OAI_PRESET_CHANGED_AFTER', () => setTimeout(() => { if (!runtimeDisposed) void own().catch(() => { }); }, 2500)); if (st()?.chatId) go(); }
  return { start, missing, open, own };
})();
heminiFitting.start();
