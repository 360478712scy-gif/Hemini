// ── 左页：调 ── 每行都是“名字 + 一句人话 + 控件”，几选一的再把选中那项讲清楚。
const press = (act, label, cls = 'plain sm', off = false) =>
  '<button type="button" class="' + cls + '" data-act="' + esc(act) + '"' + (off ? ' disabled' : '') + '>' + esc(label) + '</button>';
const block = (title, html, tip = '') => '<section class="set-group"><h3 class="sec-lbl">' + esc(title) + '</h3>' + (tip ? '<p class="sec-note">' + esc(tip) + '</p>' : '') + html + '</section>';
// 有第三句话的，名字后面给一个小问号，点开就在原地展开，手机上也一样能看。
function copyOf(key, desc = hintOf(key), extra = '') {
  const more = moreOf(key), all = guiding(), open = true;
  return '<div class="set-copy"><span class="set-title"><b>' + esc(titleOf(key)) + '</b>' + extra +
    (more && false ? '<button type="button" class="why" data-act="more|' + key + '" aria-expanded="' + open + '" aria-label="' + esc(titleOf(key)) + '：补充说明">?</button>' : '') + '</span>' +
    '<small>' + esc(desc) + '</small>' + (more && open ? '<small class="more">' + esc(more) + '</small>' : '') + '</div>';
}
const row = (key, control, { desc, stack = false, extra = '', kind = '' } = {}) =>
  '<div class="set-row' + (stack ? ' stack' : '') + (kind ? ' ' + kind : '') + '" data-setting="' + key + '">' + copyOf(key, desc, extra) + control + '</div>';
const toggleRow = (id, key, lock, desc) => row(key, toggleSwitch('prompt|' + id, !!draft.prompts[id], titleOf(key), lock), { desc });
// 几选一：每个选项一行，名字后面跟一句人话
function pick(act, key, items, current, lock, { desc, note, before = '' } = {}) {
  const now = items.find(x => x.id === current), label = now || (key==='style' && draft.style) ? note ?? '' : current === 'multi' || current === 'both' ? '当前启用了多项，选择其中一项后将仅保留该项。' : current === 'custom' ? '当前为自定义组合。' : note ?? '当前未选择任何选项。';
  return row(key, before + '<div class="pick"><div class="opts' + (items.some(x => x.pros) ? ' long' : '') + '" role="radiogroup" aria-label="' + esc(titleOf(key)) + '">' + items.map((x, i) => '<button type="button" class="opt-b" role="radio" aria-checked="' + (x === now) + '" data-act="' + act + '|' + esc(x.id) + '" data-name="' + esc(x.label) + '"' +
    (lock ? ' disabled' : '') + ((now ? x !== now : i) ? ' tabindex="-1"' : '') + '><i class="o"></i><b>' + esc(x.label) + '</b>' + (x.desc ? '<small>' + esc(x.desc) + '</small>' : '') + (x.pros ? [['优点', x.pros], ['缺点', x.cons], ['适合', x.fit]].map(([k, v]) => '<span class="pc"><i>' + k + '</i>' + esc(v) + '</span>').join('') : '') + '</button>').join('') + '</div>' + (label ? '<p class="picked">' + esc(label) + '</p>' : '') + '</div>', { stack: true, desc });
}
function styleRow(lock) {
  const active=draft.style, list=styles.list(), q=ui.styleQuery.trim().toLowerCase(), edit=ui.styleEdit;
  const detached=active && !styles.same(active,styles.get(active.id));
  const current=active ? (detached?'snapshot':active.id) : getStyle(draft.prompts);
  const off=lock?' disabled':'';
  const label=heminiCloud.me.login?'随账号同步':'登录后随账号同步';
  const head='<header><h4>'+(edit?(edit.id==='new'?'新建文风':'编辑文风'):'拓展文风'+(list.length?'<i>'+list.length+'</i>':''))+'</h4>'+
    (edit ? '' : press('styleForm|new','新建文风','plain sm',lock))+'</header>';
  const form=edit?'<form class="ink-edit" data-key="ink-form-'+edit.id+'">'+
    '<label>名称<input type="text" data-ink="name" value="'+esc(edit.name)+'" placeholder="文风名称" autocomplete="off" required></label>'+
    '<label>文风内容<textarea data-ink="text" rows="5" spellcheck="false" placeholder="在这里输入或粘贴文风要求" required>\n'+esc(edit.text)+'</textarea></label>'+
    '<footer><small>'+label+'</small>'+press('styleForm|cancel','取消','plain')+'<button type="submit" class="primary"'+off+'>保存并使用</button></footer></form>':'';
  const entry=(item,copy=false)=>{
    const id=copy?'snapshot':item.id, on=current===id, name=esc(item.name);
    const btn=(act,icon,title)=>'<button type="button" data-act="'+act+'|'+id+'" title="'+title+'" aria-label="'+title+'「'+name+'」"'+off+'>'+svgIcon(icon)+'</button>';
    return '<div class="ink-row" data-key="ink-'+id+'"><button type="button" class="opt-b" role="radio" data-act="style|'+id+
      '" data-name="'+name+'" aria-checked="'+on+'"'+(on?'':' tabindex="-1"')+off+'><i class="o"></i><b>'+name+'</b><small>'+
      (copy?'方案中保存的版本':esc(item.text.trim().slice(0,88).replace(/\s+/g,' ')))+'</small></button>'+
      '<span class="ink-tools">'+(copy?press('styleForm|snapshot','另存','plain sm',lock):btn('styleForm','edit','编辑')+btn('styleDrop','trash','删除'))+'</span></div>';
  };
  const results=edit?[]:q?list.filter(x=>x.name.toLowerCase().includes(q)):list;
  const search=list.length>=6 || q ? '<input type="search" data-ink="find" aria-label="搜索拓展文风" placeholder="搜索文风名称" value="'+esc(ui.styleQuery)+'">':'';
  const saved=(detached?entry(active,true):'')+results.map(x=>entry(x)).join('');
  const book='<section class="kits ink-book" data-key="ink-book">'+head+(form ||
    (search + (saved ? '<div role="radiogroup" aria-label="拓展文风" class="ink-list">'+saved+'</div>' : '')+
    (q&&!results.length?'<small>没有找到这份文风。</small>':'')))+'</section>';
  return pick('style','style',STYLE_ITEMS,current,lock,{desc:edit?'保存后用于下一条回复。':'选择内置文风，或添加自己的文风。',before:book});
}

const fold = (id, name, brief, html) =>
  '<details class="fold" data-fold="' + id + '" data-key="fold-' + id + '"' + (ui.folds.has(id) ? ' open' : '') + '><summary><span>' + esc(name) + '</span><small>' + esc(brief) +
  '</small></summary><div class="fold-body">' + html + '</div></details>';
const countOn = (cfg, keys) => { const n = keys.filter(k => cfg?.[k]).length; return n ? '已启用 ' + n + ' 项' : '全部关闭'; };

function regexRow(id, lock) {
  const def = REGEX_DEFS.find(x => x.id.endsWith(id));
  if (!def || !env.regexAvailable) return '';
  return row(def.copy, toggleSwitch('regex|' + def.id, !!draft.regexes[def.id], def.label, lock || !env.canWriteRegex));
}
function restoreEffort(d = draft) {
  d.prompts.hemini_cot_full_mode = false;
  if (env.canWriteParams && d.params.reasoning_effort === 'min') d.params.reasoning_effort = ui.lastEffort || 'auto';
}

// 篇幅
const wordCap = () => HeminiWords.ceiling();
const wordStatus = (d = draft) => HeminiWords.inspect(d.words, wordCap());
const WORD_SIZES = [['short', '短', 700, 1100], ['mid', '适中', 1700, 2400], ['long', '长', 3000, 3800]];
function wordRangeUnavailable() {
  const id = HeminiWords.id;
  const cfg = externalProtocol?.getConfig();
  const settings = adapter.getST()?.chatCompletionSettings;
  const rule = settings?.prompts?.find?.(p => p?.identifier === id);
  // 内容是出厂的、却认不出来：多半是有一条一模一样的，发送时分不清该改哪条
  const twin = typeof rule?.content === 'string' && !HeminiWords.own(settings) && settings.prompts.filter(p => p?.content?.trim?.() === rule.content.trim()).length > 1;
  return !externalProtocol?.snapshot(true).connected || env.kind !== 'st' ? '当前环境使用预设默认篇幅，约 2,000 字。' :
    !rule ? '当前预设中没有篇幅条目，由模型决定长度。' :
    twin ? '存在内容相同的另一条提示词，删除重复的一条后可在此调整。' :
    cfg?.mode === 'off' ? '「消息整理」为「原生」时使用预设默认篇幅，约 2,000 字。' : '';
}
function wordRow(lock) {
  const id = HeminiWords.id, on = !!draft.prompts[id], blocked = on && wordRangeUnavailable();
  const flip = toggleSwitch('prompt|' + id, on, titleOf('words'), lock);
  if (!on || blocked) return row('words', flip, { desc: on ? blocked : '当前不限制长度，由模型决定。' });
  const info = wordStatus(), cap = wordCap(), lo = info.patch?.wordMin, hi = info.patch?.wordMax;
  const output = draft.params?.openai_max_tokens ?? adapter.getST()?.chatCompletionSettings?.openai_max_tokens;
  const lengthHint = hi > HeminiWords.ceiling(output) ?
    '当前上限 ' + Number(output).toLocaleString('zh-CN') + ' Token，可能写不完。可在生成设置中提高最大输出长度。' :
    '按填写的篇幅向模型请求正文。';
  // 在提示词管理里手改过的：照样给出几档，选了就改由面板控制
  const mine = draft.own, size = mine ? '' : WORD_SIZES.find(([, , a, b]) => a === lo && b === hi)?.[0] || 'own';
  const own = !mine && (size === 'own' || ui.folds.has('words')), linked = draft.words.gap != null;
  const chips = WORD_SIZES.map(([key, name, a, b]) => '<button type="button" class="seg-chip" role="radio" aria-checked="' + (!own && size === key) + '" data-act="wordSize|' + key + '"' +
    (lock || b > cap ? ' disabled' : '') + (size === key || mine && key === 'short' ? '' : ' tabindex="-1"') + ' data-name="' + name + '"><b>' + HeminiWords.targetFor(a,b).toLocaleString('zh-CN') + '</b><span>' + name + '</span></button>').join('') +
    '<button type="button" class="seg-chip" role="radio" aria-checked="' + own + '" data-act="wordSize|own"' + (lock ? ' disabled' : '') + (own ? '' : ' tabindex="-1"') + ' data-name="自定义"><b' + (size === 'own' && !info.error ? ' class="long">' + lo + '～' + hi : '>···') + '</b><span>自定义</span></button>';
  const field = (key, label) => '<label><span>' + label + '</span><input type="text" inputmode="numeric" autocomplete="off" data-word="' + key + '" aria-label="正文' + label +
    '" aria-describedby="word-hint" value="' + esc(draft.words[key]) + '" aria-invalid="' + (!!info.error && info.field === key) + '"' + (lock ? ' disabled' : '') + '><span>字</span></label>';
  return '<div class="set-row stack flip" data-setting="words">' + copyOf('words') + '<span class="corner">' + flip + '</span><div class="pick"><div class="sizes" role="radiogroup" aria-label="' + esc(titleOf('words')) + '">' + chips + '</div>' +
    (mine ? '<p class="picked">当前使用在提示词管理中修改过的内容。选择任意一档后改由面板控制，可点击「撤销」还原。</p>' : own ? '<div class="word-range"><div class="word-fields">' + field('min', '下限') + '<i aria-hidden="true">到</i>' + field('max', '上限') + '</div>' +
      '<p id="word-hint" role="status" class="picked' + (info.error ? ' bad' : '') + '">' + esc(info.error || '目标约 ' + HeminiWords.targetFor(lo,hi) + ' 字。' + lengthHint) + '</p>' +
      '<div class="row-acts"><button type="button" class="tick" role="checkbox" data-act="wordLink" aria-checked="' + linked + '"' + (lock || (!linked && info.error) ? ' disabled' : '') + '>上下限联动</button></div></div>' : '<p class="picked">每条回复 ' + lo.toLocaleString('zh-CN') + ' 到 ' + hi.toLocaleString('zh-CN') + ' 字，手机阅读约 ' + Math.max(1, Math.round((lo + hi) / 800)) + ' 屏。</p>') +
    '</div></div>';
}

// 亲密档位：和底栏的 0 到 3 是同一个开关。
function intimateRows(lock) {
  const p = draft.prompts, level = getR18Level(p), shown = level === 'base' ? '0' : String(level);
  const note = level === 'base' ? '仅启用基础规则，未选择档位。' : level === 'custom' ? '当前为自定义组合，选择档位后将使用对应方案。' : undefined;
  return pick('r18lv', 'intimate', LEVEL_ITEMS, level === 'base' ? 'none' : shown, lock, { note });
}
function intimateMore(lock) {
  const p = draft.prompts, gears = [['hemini_r18_gear_1_slow', 'int1'], ['hemini_r18_gear_2_conquest', 'int2'], ['hemini_r18_gear_3_wild', 'int3']];
  return (toggleRow('hemini_r18_base', 'intBase', lock) +
      '<div class="set-row stack" data-setting="intChoices">' + copyOf('intChoices') + '<div class="ticks">' + gears.map(([id, key]) =>
        '<button type="button" class="tick" role="checkbox" aria-checked="' + !!p[id] + '" data-act="prompt|' + id + '"' + (lock ? ' disabled' : '') + '>' + esc(titleOf(key)) + '</button>').join('') + '</div></div>' +
      toggleRow('hemini_r18_bdsm', 'intBdsm', lock) +
      row('intPref', toggleSwitch('r18bdsm', !!draft.bdsmPref, titleOf('intPref'), lock)));
}

// 归档
function stepper(k, key, n, min, max, lock, unit) {
  const v = summaryEngine.readCfg()[k];
  const adjust = d => '<button type="button" class="step-btn" data-act="archive|' + k + '|' + d + '" aria-label="' + (d < 0 ? '减少' : '增加') + esc(titleOf(key)) + '"' +
    (lock || (d < 0 ? v <= min : v >= max) ? ' disabled' : '') + '>' + (d < 0 ? '−' : '+') + '</button>';
  return '<div class="sum-step">' + adjust(-n) + '<span>' + v + '<i>' + unit + '</i></span>' + adjust(n) + '</div>';
}
function summaryRows(lock, kit) {
  const c = summaryEngine.readCfg(), badge = summaryEngine.getBadge(), stepLock = lock || badge.busy;
  return row('manual', press('openSummary', '打开'), { desc: badge.volumeCount ? '已归档 ' + badge.volumeCount + ' 卷，另有 ' + badge.pendingCount + ' 条消息待归档。' : hintOf('manual') }) +
    row('auto', toggleSwitch('archive|auto', c.autoEnabled, titleOf('auto'), lock)) +
    join(kit, 'semantic') +
    row('batch', stepper('batchSize', 'batch', 2, 6, 40, stepLock, '条')) + row('keep', stepper('keepRecent', 'keep', 1, 4, 20, stepLock, '条'));
}

// 面板手里这一套，写成方案的样子
const kitState = () => heminiKits.shape(env, { style:draft.style, prompts: { ...draft.prompts }, params: { ...draft.params }, regexes: { ...draft.regexes }, bdsmPref: draft.bdsmPref, protocol: externalProtocol?.getConfig?.() ? { ...externalProtocol.getConfig(), ...(HeminiWords.inspect(draft.words, wordCap()).patch || {}) } : null });
const kitDay = t => { const d = new Date(t), n = new Date(); return d.toDateString() === n.toDateString() ? '今天 ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : (d.getFullYear() === n.getFullYear() ? '' : d.getFullYear() + '年') + (d.getMonth() + 1) + '月' + d.getDate() + '日'; };
function kitCards(lock) {
  const s = kitState(), list = heminiKits.list(), on = heminiKits.match(s), from = !on && heminiKits.last, off = lock ? ' disabled' : '', look = k => miniRadar(buildOf(sampleState({ ...copyState(draft), style:k.state.style, prompts: { ...draft.prompts, ...k.state.prompts }, words: HeminiWords.fields(k.state.protocol || externalProtocol?.getConfig()) })));
  const form = (id, name) => '<form class="kit-form" data-key="kit-form-' + id + '" data-kit="' + id + '"><input type="text" maxlength="16" value="' + esc(name) + '" aria-label="方案名称" autocomplete="off" enterkeyhint="done"><button type="submit" class="primary">' + (id === 'new' ? '保存' : '确定') + '</button><button type="button" class="plain" data-act="kitForm|">取消</button></form>';
  const card = k => ui.kit === k.id ? form(k.id, k.name) : '<div class="kit" data-key="' + k.id + '"><button type="button" class="scheme" data-act="kit|' + k.id + '" data-name="' + esc(k.name) + '" aria-pressed="' + (k === on) + '"' + off + '>' + look(k) + '<b>' + esc(k.name) + '</b><small>' + (k.state.style ? esc(k.state.style.name)+' · ' : '') + (k === on ? '使用中' : k === from ? '已修改' : kitDay(k.at) + '保存') + '</small></button><span class="kit-do"><button type="button" data-act="kitForm|' + k.id + '" aria-label="重命名「' + esc(k.name) + '」" title="重命名">' + svgIcon('edit') + '</button><button type="button" data-act="kitDrop|' + k.id + '" aria-label="删除「' + esc(k.name) + '」" title="删除">' + svgIcon('trash') + '</button></span></div>';
  const before = heminiKits.before && !on ? '<button type="button" class="scheme" data-key="kit-before" data-act="kit|before" data-name="切换前的设置" aria-pressed="false"' + off + '>' + look(heminiKits.before) + '<b>切换前的设置</b><small>' + kitDay(heminiKits.before.at) + '自动保留</small></button>' : '';
  return '<section class="kits" data-key="kits"><h4>我的方案' + (list.length ? '<i>' + list.length + '</i>' : '') + '</h4>' + (from ? '<div class="kit-note" data-key="kit-note" role="status"><p>「' + esc(from.name) + '」有未保存的修改。</p>' + press('kitKeep|' + from.id, '更新方案', 'primary', lock) + press('kit|' + from.id, '还原', 'plain', lock) + '</div>' : '') +
    '<div class="schemes" data-key="kit-list">' + list.map(card).join('') + before + (ui.kit === 'new' ? form('new', heminiKits.fresh()) : '<button type="button" class="scheme kit-add" data-key="kit-add" data-act="kitForm|new"' + (lock || on ? ' disabled' : '') + '><i></i><b>保存为方案</b><small>' + (on ? '当前设置已保存' : '保存当前全部设置') + '</small></button>') + '</div></section>';
}
const setsStyle = s => STYLE_ITEMS.some(x=>x.id!=='none' && Object.hasOwn(s.patch,x.id));
function schemeRow(lock) {
  return row('schemes', '<div class="pick"><div class="schemes" role="group" aria-label="快捷方案">' + SCHEMES.map(s => { const d = copyState(draft); mutate(d, 'scheme', s.key);
    const active = (!draft.style || !setsStyle(s)) && isSchemeActive(draft.prompts,s);
    return '<button type="button" class="scheme" data-act="scheme|' + s.key + '" data-name="' + esc(s.label) + '" aria-pressed="' + active + '"' + (lock ? ' disabled' : '') + '>' + miniRadar(buildOf(sampleState(d))) + '<b>' + esc(s.label) + '</b><small>' + esc(s.desc) + '</small></button>'; }).join('') + '</div></div>' + kitCards(lock), { stack: true });
}
function parameter(name, key, min, max, step, change, lock) {
  const n = Number.isFinite(+draft.params[name]) ? +draft.params[name] : +DEFAULT_PARAMS[name], pct = ((n - min) / (max - min) * 100).toFixed(2), title = titleOf(key);
  const adjust = sign => '<button type="button" class="step-btn" data-act="step|' + name + '|' + sign * change + '" aria-label="' + (sign > 0 ? '增加' : '减少') + esc(title) + '"' + (lock ? ' disabled' : '') + '>' + (sign > 0 ? '+' : '−') + '</button>';
  return '<div class="set-row stack" data-setting="' + key + '">' + copyOf(key) + '<div class="dial">' + adjust(-1) +
    '<input type="range" min="' + min + '" max="' + max + '" step="' + step + '" value="' + n + '" data-param="' + name + '" aria-label="' + esc(title) + '" style="--pct:' + pct + '%"' + (lock ? ' disabled' : '') + '>' +
    adjust(1) + '<output data-out="' + name + '">' + (step < 1 ? n.toFixed(2) : n.toLocaleString('zh-CN')) + '</output></div></div>';
}
const parts = lock => { try { return externalProtocol?.parts(lock) || {}; } catch (err) { console.warn('Hemini', err?.name); return {}; } };
const join = (from, keys) => keys.split(' ').map(k => from[k] || '').join('');

function addonRow() {
  const installed = heminiAddon.installed();
  return row('pluginEntry', press('openAddon', installed ? '打开插件面板' : '前往创意工坊', 'plain sm', false),
    { desc: installed ? '管理已安装的插件。请勿与双马尾同时启用。' : hintOf('pluginEntry') });
}
function connectionRow(lock) {
  const line = heminiLines.status();
  if (!line) return '';
  const desc = (line.on ? '当前连接为「' + line.name + '」。' : '') + hintOf('apiConnection');
  return row('apiConnection', press('switchLine', '切换连接', 'plain sm', lock || heminiLines.busy), { desc });
}

// 人物头像：开关管的是一对——让模型标出说话人的词条，和把标记换成头像的正则
function facesRow(lock) {
  const on = !!draft.prompts.addon_speaker_mark && !!draft.regexes[rxOf('025')]; if (!env.regexAvailable) return '';
  return row('faces', toggleSwitch('faces', on, titleOf('faces'), lock || !env.canWriteRegex)) + (on ? row('faceList', press('openCast', '管理头像', 'plain sm', !heminiCast.on)) : '');
}
const typeRows = () => ['font', 'line'].map(k => pick('type|' + k, k === 'font' ? 'bodyFont' : 'bodyLine', heminiType.items[k], heminiType.get(k), false)).join('');
// 角色卡兼容检查：写明这张卡眼下替他关了什么，能重查、能恢复
function compatRow(lock) {
  const s = heminiCompat.state(), names = s.off.map(heminiCompat.part).join('、'); return row('compat', '<div class="row-acts">' + (names ? press('compat|undo', '恢复', 'plain sm', lock) : '') + press('compat|again', '重新检查', 'plain sm', lock || !s.card) + '</div>', { desc: names ? '已为当前角色卡关闭：' + names + '。' : !s.card ? hintOf('compat') : s.hits?.length ? '当前角色卡自带：' + s.hits.map(heminiCompat.part).join('、') + '，Hemini 的对应项保持开启。' : '当前角色卡未发现冲突。' });
}

// 每间屋子是几组行；带 fold 的平时收着
const PAGES = {
  write(lock) {
    const p = draft.prompts, film = isDirector(p), rest = film ? { note: '导演视角下不使用此项。' } : {};
    return [{ html: schemeRow(lock) },
      { title: '叙事', html: pick('agency', 'agency', AGENCY_ITEMS, getAgency(p), lock || film, rest) + pick('pace', 'pace', PACE_ITEMS, getPace(p), lock) + pick('pov', 'pov', POV_MODES, getPovMode(p), lock) + toggleRow('hemini_pov_dual', 'dual', lock || film) + toggleRow('hemini_echo_player', 'echo', lock || film) },
      { title: '文本', html: styleRow(lock) + wordRow(lock) + CRAFT_ITEMS.filter(x => x.id !== HeminiWords.id).map(x => toggleRow(x.id, x.copy, lock)).join('') +
        pick('lang', 'bilingual', LANG_MODES, getLang(p), lock) + (env.regexAvailable && getLang(p) !== 'off' ? pick('draftdisp', 'draftShow', DRAFT_SHOW, getDraftShow(draft.regexes), lock || !env.canWriteRegex) : '') + intimateRows(lock) },
      { title: '亲密设置', fold: 'intimate', note: getR18Level(p) === 'custom' ? '自定义' : p.hemini_r18_bdsm ? '含 BDSM' : '通常无需修改', html: intimateMore(lock) }];
  },
  reader(lock) {
    const p = draft.prompts, rx = lock || !env.canWriteRegex, details = ['016','003','018','013','015','005','019','017','009','010','011'], off = details.filter(id => { const def = REGEX_DEFS.find(x => x.id.endsWith(id)); return def && !draft.regexes[def.id]; }).length;
    return [{ html: toggleRow('addon_scene_clock', 'clock', lock) + toggleRow('hemini_slate_cot', 'slate', lock) + (env.regexAvailable && p.hemini_slate_cot ? pick('cotdisp', 'slateShow', SLATE_SHOW, getCotDisplay(draft.regexes), rx) : '') + pick('mindmode', 'mind', MIND_MODES, getMindMode(p), lock) + toggleRow('addon_guided_options', 'options', lock) + facesRow(lock) + regexRow('014', lock) + typeRows() + compatRow(lock) +
        (nativeReasoningView.available() ? row('native', toggleSwitch('hideNativeReasoning', nativeReasoningView.isHidden(), titleOf('native'), lock)) : '') },
      env.regexAvailable ? { title: titleOf('formatExtras'), fold: 'details', note: off ? '已关闭 ' + off + ' 项' : '全部启用', html: details.map(id => regexRow(id, lock)).join('') } : {}];
  },
  memory(lock) {
    const kit = parts(lock), old = ['001','012','002'];
    return [{ title: '归档', html: summaryRows(lock, kit) }, { title: '上下文', html: join(kit, 'long clean') },
      { title: '高级设置', fold: 'recall', note: '通常无需修改', html: join(kit, 'scenes') + (env.regexAvailable ? old.map(id => regexRow(id, lock)).join('') : '') + toggleRow('addon_story_summary', 'brief', lock) }];
  },
  engine(lock) {
    const p = draft.prompts, fixed = lock || !env.canWriteParams, kit = parts(lock), cfg = externalProtocol?.getConfig?.() || {};
    const only = !!p.hemini_cot_full_mode || (env.canWriteParams && draft.params.reasoning_effort === 'min'), effort = normEffort(draft.params.reasoning_effort);
    const levels = [['auto', '自动', '由服务商决定。'], ['low', '低', '思考较少，响应更快。'], ['medium', '中', '兼顾质量与速度。'], ['high', '高', '思考更充分，适合复杂场景。'], ['max', '最高', '思考最充分，响应最慢，用量最高。']].map(([id, label, desc]) => ({ id, label, desc }));
    const lore = 'context retrieval world worldDelta pluginSplit deepWorld hooks structured keepState echoRadar mindShield', order = 'prefix stableCache depth isolate';
    return [{ title: '思考与输出', html: pick('re', 'effort', levels, only ? 'only' : effort, fixed, { note: only ? '当前为「仅使用思维链」，选择任意档位后将关闭该模式。' : '' }) + row('slateOnly', toggleSwitch('cotonly', only, titleOf('slateOnly'), lock)) + parameter('openai_max_tokens', 'limit', 1024, 65535, 1, 512, fixed) },
      { title: '异常处理', html: join(kit, 'retry formatRepair reconnect errorLog') },
      { title: '发送方式', html: addonRow() + join(kit, 'protocol') + connectionRow(lock) + toggleRow('addon_mvu_force', 'mvu', lock) },
      { title: titleOf('params'), fold: 'params', note: '温度 ' + draft.params.temperature.toFixed(2), html: parameter('temperature', 'temp', 0, 2, .01, .05, fixed) + parameter('top_p', 'topP', 0, 1, .01, .01, fixed) + toggleRow('hemini_dynamic_guard', 'startCue', lock) },
      { title: '角色卡与世界书', fold: 'lore', note: countOn(cfg, lore.split(' ')), html: join(kit, lore) },
      { title: '排序与线路', fold: 'order', note: countOn(cfg, order.split(' ')), html: join(kit, order) + regexRow('004', lock) + join(kit, 'protocolReset') }];
  },
  wake(lock) {
    const up = externalUpdater?.rows?.(lock) || {};
    return [{ title: '外观', html: pick('theme', 'theme', [{ id: 'auto', label: '跟随酒馆' }, { id: 'light', label: '浅色' }, { id: 'dark', label: '深色' }], themeMode, false, { note: '' }) + pick('tavernLook', 'tavernLook', tavernLook.options, tavernLook.read(), false) + row('sound', toggleSwitch('sound', heminiSound.isOn(), titleOf('sound'), false)) },
      { title: '打开方式', html: heminiEntrances.ids.map(id => row(id, toggleSwitch('entry|' + id, heminiEntrances.has(id), titleOf(id), heminiEntrances.isLocked(id)))).join('') },
      ...(heminiPlugs.shown ? [{ title: '插件', html: plugRow() }] : []),
      { title: '账号', html: row('account', press('openAccount', heminiCloud.me.login ? '管理' : '登录或注册'), heminiCloud.me.login ? { desc: '已登录：' + heminiCloud.me.login + '。拓展文风、预设方案、收藏和安装记录会自动同步。' } : {}) },
      { title: '更新与帮助', html: (up.updates || '') + (up.autoUpdate || '') + (up.rollback || '') + packRow() + row('guide', press('openGuide', '开始')) + row('guideBar', press('openBarGuide', '查看')) + row('handbook', press('find', '查看')) + row('restore', press('askReset', '恢复', 'plain sm grave', lock)) }];
  },
};
// 直接接入现有清单、键盘操作和搜索。作品标题、描述、条目文字均走文本转义。
function workRows() {
  workLabels.clear(); workDetail.clear();
  for (const s of heminiWorkLayer.sections) for (const c of s.controls) {
    workLabels.set(c.key,[c.label,c.hint||c.effects.join('、')]);
    workDetail.set(c.key,{tab:s.tab,control:c});
  }
  if (!TABS.some(t=>t.key==='wk_entries')) return;
  for (const [i,e] of heminiWorkLayer.entries().entries()) {
    const it=heminiWorks.get(e.owner), key='wke_'+i;
    const state=!e.prompt?'已移除':e.restored?'由工坊补入':e.enabled?'已替换':'已关闭';
    workLabels.set(key,[e.prompt?.name||e.id,(it?.name||'')+' · '+state+(e.others.length?' · 另有 '+e.others.length+' 件作品修改此项':'')]);
    const location=heminiWorkLayer.location(e);
    workDetail.set(key,{tab:'wk_entries',entry:e,location});
    if (location && location.tab!=='hidden') {
      const pin='wkp_'+i;
      workLabels.set(pin,[e.prompt.name||e.id,'来自「'+(it?.name||'创意工坊')+'」']);
      workDetail.set(pin,{tab:location.tab,entry:e,location,manager:key});
    }
  }
}
workRows();
for (const {key} of TABS) {
  const base=PAGES[key];
  PAGES[key]=lock=>{
    const groups=base?base(lock):[];
    if (key==='wk_entries') {
      const entries=[...workDetail].filter(([,v])=>v.entry && !v.manager);
      const html=entries.map(([id,{entry:e}])=>{
        const canToggle=e.prompt && e.editable;
        return row(id,canToggle?toggleSwitch('workEntry|'+id,e.enabled,titleOf(id),lock):'<span class="dim">'+(e.prompt?e.enabled?'开':'关':'已移除')+'</span>');
      }).join('');
      if (!html) workLabels.set('wk_none',['没有生效的修改','启用分区里的开关后，对应的条目会显示在这里。']);
      return [{title:heminiWorkLayer.available()?'工坊修改 · '+entries.length+' 条':'未连接到酒馆条目管理器',html:html||row('wk_none','')}];
    }
    for (const s of heminiWorkLayer.sections.filter(s=>s.tab===key)) groups.push({ title:s.it.name===s.title?'来自工坊 · '+s.it.name:s.title+' · '+s.it.name,
      html:s.controls.map(c=>row(c.key,toggleSwitch('workSwitch|'+c.key,c.on,c.label,lock))).join('') });
    // 保留作品管理页。展示位置只在清单中插入一个关联同一开关的入口。
    const pins=[...workDetail].filter(([,d])=>d.manager && d.tab===key);
    if (pins.length) groups[0].pins=pins;
    return groups;
  };
}
function entryOptions(id,d,lock) {
  const loc=d.location;
  if (!loc) return '';
  const input=(key,label,items,now)=>'<label>'+label+'<select data-place="'+key+'" data-work="'+id+'" aria-label="'+label+'"'+(lock?' disabled':'')+'>'+
    items.map(([key,text])=>'<option value="'+esc(key)+'"'+(key===now?' selected':'')+'>'+esc(text)+'</option>').join('')+'</select></label>';
  return '<div class="wk-loc"><div class="wk-align">'+input('tab','加入预设面板',entryTabs,loc.tab)+
    (loc.tab==='hidden'?'':input('pos','面板位置',entryPlaces(loc.tab),loc.pos))+'</div>'+
    input('on','默认状态',[['auto','跟随作品（'+(loc.from?'开启':'关闭')+'）'],['on','开启'],['off','关闭']],loc.on==null?'auto':loc.on?'on':'off')+
    '<small>'+(loc.tab==='hidden'?'开关只在「工坊条目」中显示。':'位置只影响开关在面板中的排列。')+'更改默认状态会立即生效。</small>'+
    (loc.custom?press('workPlaceReset|'+id,'恢复作品默认设置','plain sm',lock):'')+'</div>';
}
function workSide() {
  const d=workDetail.get(ui.at[ui.tab]);
  if (!d) return '';
  const c=d.control, e=d.entry, it=c?.it||heminiWorks.get(e.owner);
  const fields=c?c.effects:[e.id,e.index>=0?'第 '+(e.index+1)+' 位':'本轮移除',e.prompt&&({user:'用户',system:'系统',assistant:'助手'}[e.prompt.role]||'动态内容')].filter(Boolean);
  const text=c?c.prompt:e.prompt?.content;
  return '<div class="wk-view"><small>创意工坊</small><h3>'+esc(it?.name||'')+'</h3><div>'+fields.map(f=>'<span>'+esc(f)+'</span>').join('')+'</div>'+
    (e?.others.length?'<p>当前作品优先。也修改此条目的作品有 '+esc(e.others.map(id=>heminiWorks.get(id)?.name||id).join('、'))+'。</p>':'')+
    (e?.restored?'<p>预设中没有这一条，由作品补入。</p>':'')+
    (e&&Object.hasOwn(it?.entrySettings||{},e.id)?press('workReset|'+ui.at[ui.tab],'恢复作品开关状态'):'')+
    (text?'<pre>'+esc(text)+'</pre>':'')+press('openShop','管理作品')+'</div>';
}
// 没装拓展包时不出现；装和启用在上面「酒馆外观」里
function packRow() {
  const p = heminiTheme.pack; if (!p.shown) return ''; const at = p.phase, busy = at === 'busy' || at === 'leaving';
  return row('packUpdate', at === 'ready' || at === 'leaving' ? press('packReload', '刷新页面', 'primary', busy) : press('packUpdate', busy ? '检查中…' : '检查更新', 'plain sm', busy), { desc: p.note() });
}
// 停着几个，这一行就变成“恢复”；还想再停别的，旁边那颗照样能点
function plugRow() { const n = heminiPlugs.count; return row('plugs', (n ? press('plugsBack', CARE_TEXT.plugs.again.replace('{n}', n), 'primary') : '') + press('plugs', CARE_TEXT.plugs.pick), n ? { desc: CARE_TEXT.plugs.off.replace('{n}', n) + '。' + CARE_TEXT.plugs.offSub } : {}); }
function regexNotice() {
  if (env.kind !== 'st' || !env.regexAvailable) return '';
  const ctx = adapter.getST(), ext = ctx?.extensionSettings, name = ctx?.chatCompletionSettings?.preset_settings_openai;
  if (!ext || (!ext.disabledExtensions?.includes('regex') && (!Array.isArray(ext.preset_allowed_regex?.openai) || ext.preset_allowed_regex.openai.includes(name)))) return '';
  return '<div class="banner" data-key="regex-off">酒馆未启用本预设的正则，时间栏、思维链和选项将显示为原始文本。<small>请在扩展面板的「正则」中勾选「预设正则」。</small></div>';
}

// ── 全部功能 ── 搜索和说明书是同一页：不输入就是一本目录，输入就筛。只匹配界面文案和常见叫法，不读聊天。
const aliases = {
  auto:'自动总结 自动成卷 记忆 失忆', semantic:'向量化 召回 重排 BGE 硅基流动 检索 API', float:'悬浮窗 悬浮按钮 悬浮球', bar:'底边栏 齿轮 快捷栏', top:'输入框 横条 快捷栏',
  pluginEntry:'插件破限 蜀山 创意工坊 下载 插件面板', apiConnection:'切换连接 线路 模型 API', schemes:'推荐 组合 一键 预设 均衡开局 自主扮演 直出正文 缓慢升温',
  agency:'抢话 防抢话 半抢话 代写 控制 不代笔 轻度代笔 完整代笔 替我说话', pace:'快进 速度 推进 慢速 换场 极慢 标准 快速', account:'登录 注册 云端 备份 换电脑 换设备 同步 恢复码 密码', dual:'双线 平行 视点 切换 重要角色', bilingual:'翻译 英文 日文 法文 韩文 英语 日语 法语 韩语 外语 中英 中日 中法 中韩 翻译腔 八股 古文 双语', draftShow:'底稿 原文 对照 英文 日文 折叠 隐藏', pov:'导演 上帝视角 旁观 编剧 我 你 他 她 视角 第一人称 第二人称 第三人称',
  echo:'复读 重复 开场 复述', style:'拓展文风 扩展文风 新建文风 自定义文风 明快爽文 轻小说 松弛幽默 细腻暧昧 欢脱网文 笔调 文笔', intimate:'R18 成人 亲密 慢火温存 强势征服 狂野极限 档位', intBase:'R18 底座 成人', intChoices:'慢火温存 强势征服 狂野极限 混搭', intBdsm:'调教 束缚', intPref:'底栏 3 档',
  words:'字数 篇幅 长度 正文 上限 下限 范围 太长 太短', native:'英文 思考中 隐藏 推理', limit:'字数 截断 断掉 长度 token 上限', manual:'归档模型 副模型 总结模型 独立 API OpenAI Gemini Claude 失忆 总结 归档 账本 笔记 忘记 人物档案 剧情梗概 物品 约定',
  updates:'版本 升级 检查', rollback:'回滚 还原 降级 退回 旧版 上一版 更新', packUpdate:'拓展包 扩展 美化 主题 浮城 版本 升级 检查更新', autoUpdate:'版本 升级 静默更新', clean:'历史 清理 省钱 省 token 省略旧内容',
  slateShow:'思维链 折叠 五栏 隐藏 COT', slate:'COT 五栏 思考 局势 因果 黑箱 活人 镜头', rx014:'正文美化 字体 排版', mvu:'变量 MVU 状态栏 插图 立绘 图片 同步', temp:'温度 temperature', topP:'top_p', receipt:'诊断 原因 断流 缓存 用量 token 预览',
  errorLog:'错误 日志 报错 截断 空回 反馈 导出', mindShield:'心声 全知 防全知 隔离 内心 偷听', retry:'拒答 道歉 重试 拒绝', reconnect:'断流 续写 中断', prefix:'缓存 前移', context:'人物 世界书 动态角色资料', world:'世界书 后置', plugs:'扩展 插件 关闭 停用 禁用 恢复 冲突 卡顿 一键', sound:'声音 音效 静音 提示音', theme:'深色 浅色 黑 白 夜间 主题', tavernLook:'浮城 潮痕 美化 皮肤 同步配色 酒馆主题 安装主题 背景 界面',
  options:'行动 建议 选择', clock:'时间 地点 天气 日期', natural:'八股 套话 AI味 数字 数值 报数', diction:'现代 白话 古文腔 翻译腔 语体', antiCeo:'霸总 支配 防支配 反支配 训话 占有 宠爱 压迫 强迫 边界', effort:'推理强度 思考 reasoning', slateOnly:'关闭思考 省钱 快', restore:'重置 默认 恢复', handbook:'帮助 说明 查找', guide:'教程 帮助', protocol:'满血 兼容 原生 协议', keep:'近期 原文', batch:'分卷',
};
function finderList() {
  const words = ui.query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const groups = TABS.map(tab => {
    const hits = [...(finderGroups[tab.key]||'').split(' ').filter(Boolean),...[...workDetail.keys()].filter(k=>workDetail.get(k).tab===tab.key)].filter(k => {
      if (k === 'apiConnection' && !heminiLines.status()) return false;
      if (!env.regexAvailable && (/^rx/.test(k) || k === 'slateShow')) return false;
      if ((k === 'native' && !nativeReasoningView.available()) || (k === 'rollback' && !externalUpdater?.previous) || (['updates', 'autoUpdate'].includes(k) && !externalUpdater) || (k === 'packUpdate' && !heminiTheme.pack.shown)) return false;
      const text = [tab.label, titleOf(k), aliases[k], hintOf(k), moreOf(k)].join(' ').toLowerCase();
      return words.every(w => text.includes(w));
    });
    return hits.length ? '<section class="book-group" data-key="group-' + tab.key + '"><h3>' + esc(tab.label) + '</h3>' + (words.length ? '' : '<p>' + esc(tab.title) + '</p>') + hits.map(k =>
      '<button type="button" class="book-item" data-act="jump|' + tab.key + '|' + k + '"><b>' + esc(titleOf(k)) + '</b><span>' + esc(hintOf(k)) + (moreOf(k) ? '<em>' + esc(moreOf(k)) + '</em>' : '') + '</span></button>').join('') + '</section>' : '';
  }).filter(Boolean);
  return '<div class="book-find" data-key="find">' + svgIcon('find') + '<input type="search" data-find aria-label="搜索设置" maxlength="60" autocomplete="off" placeholder="' + esc(titleOf('finder')) + '" value="' + esc(ui.query) + '"></div>' +
    '<div class="book-list" data-key="list" aria-live="polite">' + (groups.join('') || '<p class="sec-note">' + esc(hintOf('finder')) + '</p>') + '</div>';
}
const finderCard = () => '<section class="cures-box"><h3>常见问题</h3><p class="dim">选择问题，跳转到对应设置。</p><ul class="cures">' + FIXES.map(([what, page, key]) => '<li><button type="button" data-act="jump|' + page + '|' + key + '"><span>' + esc(what) + '</span><b>' + esc(titleOf(key)) + '</b></button></li>').join('') + '</ul></section>';

// ── 样稿要知道的几件事 ──
const personaName = () => {
  const n = String(adapter.getST()?.name1 || '').trim();
  return n && n.length <= 8 && !/^(user|you|用户)$/i.test(n) ? n : '主角';
};
function sampleState(d = draft) {
  const p = d.prompts, on = tail => {
    if (!env.regexAvailable) return true;
    const def = REGEX_DEFS.find(x => x.id.endsWith(tail));
    return !def || !!d.regexes[def.id];
  };
  const agency = getAgency(p), pace = getPace(p), level = quickR18Level(p), info = wordStatus(d);
  return {
    name: personaName(), style: d.style?.id || getStyle(p), customStyle:ui.tab==='write' && ui.at.write==='style' ? d.style : null, agency, pace, agencyName: AGENCY_ITEMS.find(x => x.id === agency)?.label, paceName: PACE_ITEMS.find(x => x.id === pace)?.label,
    lang: getLang(p), draftShow: getDraftShow(d.regexes), pov: getPovMode(p), echo: !!p.hemini_echo_player, dual: !!p.hemini_pov_dual, dialogue: !!p.hemini_high_dialogue, natural: !!p.craft_anti_cliche_kinematics, diction: !!p.hemini_modern_diction, persona: !!p.craft_character_stance_speech, antiCeo: !!p.hemini_anti_ceo,
    words: !p[HeminiWords.id] ? null : d.own ? (w => w ? [+w.min, +w.max] : [1700, 2400])(HeminiWords.read(d.own.content)) : wordRangeUnavailable() || !info.patch ? [1700, 2400] : [info.patch.wordMin, info.patch.wordMax],
    clock: !!p.addon_scene_clock, slate: !!p.hemini_slate_cot, slateShow: getCotDisplay(d.regexes) === 'hide' ? 'hide' : 'fold', mind: getMindMode(p) === 'multi' ? 'end' : getMindMode(p), options: !!p.addon_guided_options,
    level, bdsm: level === 3 ? !!p.hemini_r18_bdsm : !!d.bdsmPref,
    rx: { styles: on('013'), clock: on('016'), slate: on('006'), columns: on('015'), options: on('003'), prose: on('014'), faces: !!p.addon_speaker_mark && on('025'), end: on('009'), inline: on('010'), veil: on('011') },
  };
}
