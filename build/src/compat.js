// ── 角色卡自带美化的检查 ── 打开一张卡，先看它自己带了什么；和 Hemini 的哪一项撞了，就建议关哪一项，别的不动。
// 只认有凭据的：真的会改对白样式的正则、真的会输出选项的格式要求……拿不准就不提。单纯的状态栏、立绘、变量更新不冲突。
// 纯函数，方便单独测。card 是角色卡的 data，opt.regex 表示这张卡的正则有没有获准运行，opt.world 是它绑定的世界书条目
function heminiCardCheck(card, { regex = true, world = [], evidence } = {}) {
  const out = { body: [], clock: [], options: [], slate: [], mind: [] }, add = (k, why, from) => { if (!out[k].some(x => x.why === why)) out[k].push({ why, from: String(from || '').replace(/\s+/g, ' ').trim().slice(0, 24) }); };
  if (!card || typeof card !== 'object') return out; const ext = card.extensions || {}, paint = s => /<(?:span|div|p|font|b|i|em|strong|section|article|table|details|style|html|body|img|mark|ruby|blockquote|h\d)[\s>]/i.test(s);
  const PLACE = /地点|位置|场所|location|place/i, TIME = /时间|时刻|日期|星期|time|date/i, SKY = /天气|气温|weather/i, labels = s => [TIME, PLACE, SKY].filter(r => r.test(s)).length;

  // 一、正则：只看会改显示、作用在回复上的
  for (const r of regex && Array.isArray(ext.regex_scripts) ? ext.regex_scripts : []) {
    if (!r || r.disabled || r.promptOnly && !r.markdownOnly || Array.isArray(r.placement) && !r.placement.includes(2)) continue;
    const find = String(r.findRegex || '').replace(/^\/([\s\S]*)\/[a-z]*$/i, '$1'), rep = String(r.replaceString || ''), name = r.scriptName || '未命名正则', drawn = paint(rep) || /^\s*```/.test(rep); if (!find || !rep.trim()) continue;
    // 抓到的内容有没有原样放回去：放回去的才是“换样式”，没放回去的是删掉或换成别的
    const kept = /\$(?:\d|&)|\{\{match\}\}/i.test(rep), bare = find.replace(/<[^<>]*>/g, ' ');
    if (drawn && kept && (/[“”「」『』＂]|\\u(?:201[cd]|300[c-f]|ff02)/i.test(bare) || /(?:^|[^=\\\w])"\(?(?:\[\^|\.[*+]|\\?[^"]{0,6}[*+]\??\))/.test(bare))) add('body', 'quote', name);
    if (/\.mes_text\b[^{}<>]{0,80}\{|#chat\b[^{}<>]{0,80}\{/.test(rep)) add('body', 'css', name);
    if (drawn && kept && /<\\?\/?\(?\??:?(?:content|正文|story(?:_?body)?|maintext|main|narrat\w*|gametxt|game|plot|剧情|article|reply|response|output|text)\b/i.test(find)) add('body', 'wrap', name);
    if (drawn && kept && /^\^?\(?(?:\[\\s\\S\]|\[\\S\\s\]|\.|\[\^\]?\])[*+]\??\)?\$?$/.test(find.trim())) add('body', 'wrap', name);
    if (drawn && kept && /(?:avatar|portrait|bubble|dialog(?:ue)?|speaker|chat-?box|头像|气泡|对话框)/i.test(rep) && !/StatusBar|status|状态/i.test(find + name)) add('body', 'bubble', name);
    if (/<\\?\/?\(?(?:options?|choices?|choose|branch(?:es)?|actions?|选项|分支|行动选项)\b|选项|分支|choice/i.test(find) && (drawn || /onclick|triggerSlash|send_textarea/i.test(rep))) add('options', 'regex', name);
    if (drawn && !/status|状态|StatusPlaceHolder/i.test(find) && (/<\\?\/?\(?(?:clock|time(?:bar)?|date(?:time)?|时间|日期|scene_?(?:time|info)|当前时间)\b/i.test(find) || labels(find) >= 2)) add('clock', 'regex', name);
    // 美化正则只会改变已生成内容的显示，不能据此关掉五栏。仅用于识别旧版误关。
    if (evidence && drawn && /think|思维链|思考|\bcot\b/i.test(find)) evidence.slateStyle = true;
    if (drawn && /内心|心声|心理活动|inner_?(?:thought|voice)|<\\?\/?\(?os\b/i.test(find)) add('mind', 'regex', name);
  }

  // 二、输出要求：世界书和卡里写给模型的格式。要同时看到“要输出”和“格式长什么样”才算
  const book = (Array.isArray(card.character_book?.entries) ? card.character_book.entries : []).filter(e => e && e.enabled !== false && !e.disable).concat(world.filter(e => e && e.enabled !== false && !e.disable));
  const notes = [...book.map(e => [e.comment || e.name || e.keys?.[0] || '世界书条目', String(e.content || '')]), ['角色卡设定', [card.system_prompt, card.post_history_instructions, ext.depth_prompt?.prompt].filter(Boolean).join('\n')]];
  for (const [name, text] of notes) {
    if (!text || text.length > 60000) continue; const ask = /输出|格式|模板|必须|每次|每轮|每条|回复(?:的)?(?:末尾|开头|最后|结尾)|format|output|always/i.test(text); if (!ask) continue;
    if (/<(options?|choices?|选项|分支|branches?)(?:\s[^>]*)?>[\s\S]*?<\/\1>/i.test(text) || /(?:输出|给出|提供|列出|生成|附上)[^。\n]{0,16}(?:\d|[一二两三四五])[^。\n]{0,8}(?:个|条|项)[^。\n]{0,10}(?:选项|分支|选择|行动)/.test(text)) add('options', 'rule', name);
    if (/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/i.test(text) || /(?:输出|先写|进行)[^。\n]{0,12}(?:思维链|思考过程)/.test(text)) add('slate', 'rule', name);
    if (/[[【<][^\]】>\n]{0,10}(?:角色名|名字|人物名|姓名|name|speaker)[^\]】>\n]{0,14}[|｜:：][^\n]{0,40}(?:对白|台词|对话|话语|dialogue)|[{【[<][^}】\]>\n]{0,10}(?:角色名|名字|人物名|姓名|name|speaker)[^}】\]>\n]{0,14}[}】\]>]\s*[「『“"][^\n]{0,30}(?:对白|台词|对话|话语|dialogue)/i.test(text)) add('body', 'rule', name);
    // 固定写在开头的时间、地点；放在状态栏标签里的不算，它在末尾另有自己的位置
    const top = text.replace(/<(Status\w*|状态栏?|UpdateVariable|JSONPatch)[^>]*>[\s\S]*?<\/\1>/gi, ' '); if (/(?:开头|最前|首行|第一行|顶部|正文(?:之)?前)/.test(top) && labels(top) >= 2) add('clock', 'rule', name);
  }

  // 三、角色卡自己的脚本：会往正文里动手，或者挂了改正文样式的样式表
  const th = Array.isArray(ext.tavern_helper) ? Object.fromEntries(ext.tavern_helper.filter(Array.isArray)) : ext.tavern_helper, scripts = [th?.scripts, ext.TavernHelper_scripts].find(Array.isArray) || [], flat = scripts.flatMap(s => s?.type === 'folder' ? s.scripts || [] : [s?.value || s]);
  for (const s of flat) { const code = String(s?.content || ''); if (!s || s.enabled === false || !code) continue; if (/\.mes_text[^;{}\n]{0,60}\{[^}]*(?:font|color|background|line-height|padding)/i.test(code) || /\.mes_text[^;\n]{0,80}(?:innerHTML\s*=(?!=)|\.html\(\s*[^)\s])/.test(code)) add('body', 'script', s.name || '脚本'); }
  return out;
}

const heminiCompat = (() => {
  const SPOT = 'hemini_compat', T = /* @compat-text */{}, clone = v => JSON.parse(JSON.stringify(v));
  // 每一项对应预设里的哪些条目和正则；off 是关掉时该成什么样
  const PARTS = {
    body: { prompts: ['addon_speaker_mark'], rx: { '014': false, '025': false, '027': true } }, clock: { prompts: ['addon_scene_clock'], rx: {} }, options: { prompts: ['addon_guided_options'], rx: {} },
    slate: { prompts: ['hemini_slate_cot', 'hemini_cot_full_mode'], rx: {} }, mind: { prompts: ['hemini_mind_end', 'hemini_mind_inline', 'hemini_mind_veil'], rx: {} },
  };
  const ORDER = Object.keys(PARTS), ears = new Set(); let host = null, dlg = null, watch = 0, busy = null, loose = null, found = null;
  const st = () => adapter.getST(), box = () => { const s = st()?.extensionSettings; if (!s) return loose ??= { v: 1, cards: {}, held: null }; const b = s[SPOT]; if (!b || typeof b !== 'object' || !b.cards) s[SPOT] = { v: 1, cards: {}, held: null }; return s[SPOT]; };
  const keep = () => { try { st()?.saveSettingsDebounced?.(); } catch { } for (const f of [...ears]) try { f(); } catch (err) { console.warn('Hemini 兼容检查', err); } };
  // 替哪张卡关了哪些、原来是什么样，每份预设各记各的：在一张卡上换了预设，不能拿这份的旧值去改那份
  const slot = () => String(st()?.chatCompletionSettings?.preset_settings_openai || ''), heldOf = () => { const b = box(); if (!b.held || typeof b.held !== 'object') b.held = {}; if (b.held.prompts) b.held = { [slot()]: b.held }; const to = st()?.extensionSettings?.hemini_renamed; if (to?.to === slot() && to.from && b.held[to.from] && !b.held[slot()]) { b.held[slot()] = b.held[to.from]; delete b.held[to.from]; } return b.held[slot()] || null; };
  const hold = h => { heldOf(); const b = box(); if (h && (Object.keys(h.prompts).length || Object.keys(h.rx).length)) b.held[slot()] = h; else delete b.held[slot()]; };
  const cardOf = () => { const c = st(); return c && !c.groupId ? c.characters?.[c.characterId] : null; }, keyOf = () => cardOf()?.avatar || '';
  const isOn = (part, env) => PARTS[part].prompts.some(id => env.prompts[id]) || part === 'body' && ['014', '025'].some(n => env.regexes[rxOf(n)]);

  // ── 关掉、恢复 ── 关之前记下原来的开关；离开这张卡时，只把仍是我们关掉的那几个恢复
  async function apply(parts) {
    const env = await adapter.load(); if (!env?.isHemini || !env.canWritePrompts) return false; const p = {}, r = {}, was = { prompts: {}, rx: {} };
    for (const k of parts) { for (const id of PARTS[k].prompts) if (env.prompts[id]) { p[id] = false; was.prompts[id] = true; } if (env.canWriteRegex) for (const [n, to] of Object.entries(PARTS[k].rx)) { const id = rxOf(n); if (id && !!env.regexes[id] !== to) { r[id] = to; was.rx[id] = !to; } } }
    const old = heldOf(), held = old?.key === keyOf() ? old : { key: keyOf(), prompts: {}, rx: {} }; Object.assign(held.prompts, was.prompts); Object.assign(held.rx, was.rx); hold(held);
    if (Object.keys(p).length || Object.keys(r).length) await adapter.save(env, p, {}, r); after(); return true;
  }
  async function restore(only) {
    const h = heldOf(), preset = slot(), key = keyOf();
    if (!h) return true;
    const env = await adapter.load();
    if (!env?.isHemini || !env.canWritePrompts || runtimeDisposed || slot() !== preset || keyOf() !== key || heldOf() !== h) return false;
    const p = {}, r = {}, mine = only && new Set(only.flatMap(k => [...PARTS[k].prompts, ...Object.keys(PARTS[k].rx).map(rxOf)]));
    const left = clone(h);
    for (const [id, v] of Object.entries(h.prompts)) if (!mine || mine.has(id)) { if (!!env.prompts[id] !== v) p[id] = v; delete left.prompts[id]; }
    for (const [id, v] of Object.entries(h.rx)) if (!mine || mine.has(id)) { if (env.canWriteRegex && !!env.regexes[id] !== v) r[id] = v; delete left.rx[id]; }
    // 写入失败时仍能找回原先的设置。
    if (Object.keys(p).length || Object.keys(r).length) await adapter.save(env, p, {}, r);
    if (runtimeDisposed || slot() !== preset || heldOf() !== h) return false;
    hold(only ? left : null); after(); return true;
  }
  const after = () => { keep(); for (const f of [() => nativeReasoningView.sync(), () => heminiChatCss.sync(), () => heminiCast.sync(), () => quickBar.sync()]) try { f(); } catch { } };

  // ── 看这张卡 ──
  async function look(evidence) {
    const c = cardOf(); if (!c) return null; const data = c.data || c, ctx = st(); let world = []; const name = data.extensions?.world;
    evidence.bookKnown = !name;
    if (name && typeof ctx.loadWorldInfo === 'function') try {
      const book = await ctx.loadWorldInfo(name);
      if (book?.entries && typeof book.entries === 'object') { world = Object.values(book.entries); evidence.bookKnown = true; }
    } catch { }
    return heminiCardCheck(data, { evidence, regex: !!ctx.extensionSettings?.character_allowed_regex?.includes(c.avatar), world });
  }
  async function visit() {
    const key = keyOf(), b = box(), mine = heldOf(); if (mine && mine.key !== key && !(await restore())) return; found = null; if (!key || runtimeDisposed) return keep();
    const preset = slot(), env = await adapter.load();
    if (!env?.isHemini || !env.canWritePrompts || keyOf() !== key || slot() !== preset || runtimeDisposed) return;
    const rec = b.cards[key], evidence = {};
    const seen = await look(evidence);
    if (!seen || keyOf() !== key || slot() !== preset || runtimeDisposed) return;
    // 旧版会把只有样式的卡记成永久暂停五栏。只撤回兼容检查代管的开关，不强开玩家的原设置。
    if (rec?.off?.includes('slate') && !rec.slateChosen && evidence.slateStyle && evidence.bookKnown && !seen.slate.length) {
      if (heldOf()?.key === key && !(await restore(['slate']))) return;
      rec.off = rec.off.filter(k => k !== 'slate');
      rec.asked = (rec.asked || []).filter(k => k !== 'slate');
      keep();
    }
    if (keyOf() !== key || slot() !== preset || runtimeDisposed) return;
    if (rec?.off?.length && !heldOf()) await apply(rec.off.filter(k => PARTS[k]));
    if (keyOf() !== key || slot() !== preset || runtimeDisposed) return;
    found = seen; keep();
    const parts = ORDER.filter(k => seen[k].length && !(rec?.asked || []).includes(k) && isOn(k, env)); if (parts.length) wait(key, parts);
  }
  const go = () => { busy = (busy || Promise.resolve()).then(visit).catch(err => console.warn('Hemini 兼容检查', err)); return busy; };
  // 等酒馆安静下来再问：没在加载、没在生成、没有别的窗
  function wait(key, parts) {
    W.clearInterval(watch); let calm = 0, tries = 0; watch = W.setInterval(() => {
      if (runtimeDisposed || keyOf() !== key || ++tries > 600) return halt(); const covered = guide.busy() || activeTeardown || heminiNews.live || heminiCast.live || D.getElementById('hemini-shop-host') || D.getElementById('fort-dive') || D.getElementById('hemini-coach-host') || D.getElementById('fort-tour-host') || heminiPack.waiting || D.documentElement.matches('[data-fort-diving],[data-fort-home]') || D.querySelector('dialog[open]') || D.body.dataset.generating === 'true' || [...heminiLayer().children].some(h => h.shadowRoot?.querySelector('dialog[open]'));
      if (covered) { calm = 0; return; } if (++calm >= 2) { halt(); ask(key, parts); }
    }, 500);
  }
  const halt = () => { W.clearInterval(watch); watch = 0; };

  // ── 询问窗 ──
  function ask(key, parts) {
    if (host || runtimeDisposed) return; host = D.createElement('div'); host.id = 'hemini-compat-host'; const root = host.attachShadow({ mode: 'open' }), css = D.createElement('style'), who = cardOf()?.name || ''; css.textContent = WINDOW_CSS + '\n' + /* @compat-css */""; applyTheme(host);
    dlg = D.createElement('dialog'); dlg.className = 'confirm-dlg compat'; dlg.setAttribute('aria-labelledby', 'hm-compat');
    const why = k => { const x = found?.[k]?.[0]; return x ? T.why[k + '.' + x.why].replace('{name}', x.from) : ''; };
    dlg.innerHTML = '<div class="dialogue"><header><h2 id="hm-compat">' + esc(T.title) + '</h2><p class="confirm-copy">' + esc(T.lead.replace('{card}', who)) + '</p></header><div class="detail">' +
      parts.map(k => '<button type="button" class="cp-r" role="checkbox" aria-checked="' + (k !== 'slate') + '" data-k="' + k + '"><i aria-hidden="true"></i><b>' + esc(T.part[k]) + '</b><span>' + esc(why(k)) + '</span></button>').join('') + '</div>' +
      '<footer class="modal-foot"><button type="button" class="verdict yes" data-a="off"><i></i>' + esc(T.off) + '</button><button type="button" class="verdict no" data-a="keep"><i></i>' + esc(T.keep) + '</button></footer><p class="cp-n">' + esc(T.note) + '</p></div>';
    root.append(css, dlg); heminiLayer().append(host); const picked = () => [...dlg.querySelectorAll('.cp-r[aria-checked=true]')].map(b => b.dataset.k);
    const done = async off => { if (!dlg) return; const list = off ? picked() : [], h = host, d = dlg; host = dlg = null; if (d.open) { heminiForm.unsheet(d); d.close(); } h.remove(); const b = box(), rec = b.cards[key] ||= { off: [], asked: [] }; rec.asked = [...new Set([...rec.asked, ...parts])]; rec.off = [...new Set([...rec.off, ...list])]; if (list.includes('slate')) rec.slateChosen = true; rec.at = Date.now(); keep(); if (list.length && keyOf() === key) { try { await apply(list); W.toastr?.success(T.done.replace('{parts}', list.map(k => T.part[k]).join('、')), 'Hemini'); } catch (err) { console.warn('Hemini 兼容检查', err); W.toastr?.warning(T.failed, 'Hemini'); } } };
    dlg.addEventListener('cancel', e => { e.preventDefault(); done(false); }); dlg.addEventListener('click', e => { const r = e.target.closest('.cp-r'), a = e.target.closest('[data-a]'); if (r) { r.setAttribute('aria-checked', String(r.getAttribute('aria-checked') !== 'true')); heminiSound.play('pick'); const n = picked().length; dlg.querySelector('[data-a=off]').disabled = !n; } else if (a) done(a.dataset.a === 'off'); });
    const any = !!picked().length;
    dlg.querySelector('[data-a=off]').disabled = !any;
    heminiSound.play('window'); heminiForm.sheet(dlg); dlg.querySelector(any ? '.yes' : '.no').focus({ preventScroll: true });
  }

  // 面板里手动改过的，以玩家为准：以后打开这张卡不再替他关
  function touched(prompts = {}, regexes = {}) {
    const was = heldOf(), h = was?.key === keyOf() ? was : { prompts: {}, rx: {} }, rec = box().cards[keyOf()]; if (!rec) return; for (const k of [...(rec?.off || [])]) if (PARTS[k].prompts.some(id => prompts[id] === true) || Object.entries(PARTS[k].rx).some(([n, to]) => rxOf(n) in regexes && regexes[rxOf(n)] !== to)) { rec.off = rec.off.filter(x => x !== k); for (const id of PARTS[k].prompts) if (prompts[id] === true) delete h.prompts[id]; for (const [n, to] of Object.entries(PARTS[k].rx)) { const id = rxOf(n); if (id in regexes && regexes[id] !== to) delete h.rx[id]; } } if (h === was) hold(h); keep();      // 只放开他亲手打开的那几个；同一项里还关着的，离开这张卡时照样还回去
  }
  // 换一套方案时：方案里的开关记作“离开这张卡以后的样子”，眼下这张卡要关的仍然关着
  function mask(to) {
    const key = keyOf(), off = (box().cards[key]?.off || []).filter(k => PARTS[k]), was = heldOf(); if (was?.key !== key && !off.length) return to; const h = was?.key === key ? was : { key, prompts: {}, rx: {} }, out = { ...to, prompts: { ...to.prompts }, regexes: { ...to.regexes } };
    for (const id of Object.keys(h.prompts)) if (id in out.prompts) { h.prompts[id] = !!out.prompts[id]; out.prompts[id] = false; }
    for (const n of Object.keys(PARTS.body.rx)) { const id = rxOf(n); if (id in h.rx && id in out.regexes) { h.rx[id] = !!out.regexes[id]; out.regexes[id] = PARTS.body.rx[n]; } }
    for (const k of off) { for (const id of PARTS[k].prompts) if (out.prompts[id]) { h.prompts[id] = true; out.prompts[id] = false; } for (const [n, to] of Object.entries(PARTS[k].rx)) { const id = rxOf(n); if (id in out.regexes && !!out.regexes[id] !== to) { h.rx[id] = !to; out.regexes[id] = to; } } } hold(h); return out;
  }
  // 比对“用的是哪份方案”时，把替这张卡关掉的那几项还原再比，免得显示成“已修改”
  function plain(s) { const h = heldOf(); return h ? { ...s, prompts: { ...s.prompts, ...h.prompts }, regexes: { ...s.regexes, ...h.rx } } : s; }
  // 面板里撤销一步时，连同“替这张卡关了什么”一起退回去
  const save = () => { const key = keyOf(), h = heldOf(), rec = box().cards[key]; return clone({ slot: slot(), key, held: h?.key === key ? h : null, rec: rec ? { off: rec.off || [], asked: rec.asked || [], slateChosen: !!rec.slateChosen } : null }); };
  function load(v) { if (!v || v.slot !== slot() || v.key !== keyOf() || !v.key) return; const b = box(), h = heldOf(); if (v.held || h?.key === v.key) hold(v.held && clone(v.held)); if (v.rec) b.cards[v.key] = { ...b.cards[v.key], ...clone(v.rec) }; keep(); }
  const state = () => { const key = keyOf(), off = box().cards[key]?.off || [], now = found; return { card: cardOf()?.name || '', off: [...off], hits: now ? ORDER.filter(k => now[k].length) : null }; };
  async function recheck() { const key = keyOf(); if (!key) return null; const rec = box().cards[key]; if (rec) rec.asked = [...(rec.off || [])]; await go(); return state(); }
  async function undo() { const rec = box().cards[keyOf()]; if (!rec?.off?.length) return; const off = rec.off; rec.off = []; rec.asked = [...new Set([...(rec.asked || []), ...off])]; await restore(off.filter(k => PARTS[k])); }

  function start() {
    const c = st(), es = c?.eventSource; if (!es?.on) return; const moved = (a, z) => { const b = box(); if (!a || !z || a === z) return; if (b.cards[a]) { b.cards[z] = b.cards[a]; delete b.cards[a]; } heldOf(); for (const h of Object.values(b.held)) if (h?.key === a) h.key = z; keep(); }; if (c.eventTypes?.CHARACTER_RENAMED) { es.on(c.eventTypes.CHARACTER_RENAMED, moved); cleanupFns.push(() => (es.removeListener || es.off)?.call(es, c.eventTypes.CHARACTER_RENAMED, moved)); } let t = 0; const soon = () => { W.clearTimeout(t); t = W.setTimeout(go, 350); }, off = es.removeListener || es.off;
    for (const n of ['CHAT_CHANGED', 'APP_READY', 'OAI_PRESET_CHANGED_AFTER']) { const e = c.eventTypes?.[n]; if (e) { es.on(e, soon); cleanupFns.push(() => off?.call(es, e, soon)); } } cleanupFns.push(() => { W.clearTimeout(t); halt(); const h = host; host = dlg = null; h?.remove(); }); soon();
  }
  return { start, touched, mask, plain, save, load, state, recheck, undo, part: k => T.part[k], onChange(f) { ears.add(f); return () => ears.delete(f); }, get live() { return !!host; }, clone };
})();
heminiCompat.start();
runtimeHandle.compat = { state: heminiCompat.state, recheck: heminiCompat.recheck, undo: heminiCompat.undo };
