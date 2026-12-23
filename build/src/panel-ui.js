// 面板与存储解耦。普通选项写入草稿，协议与外观即时生效，另开的档案窗口自行保存。
const button = (action, label, locked = false, cls = 'quiet') =>
  '<button type="button" class="' + cls + '" data-act="' + esc(action) + '"' + (locked ? ' disabled' : '') + '>' + esc(label) + '</button>';
const section = (title, end = '') => '<h3 class="sec-lbl">' + esc(title) + end + '</h3>';
const note = s => '<p class="sec-note">' + esc(s) + '</p>';
const instant = '<span class="tag teal">即时</span>';
const item = (key, control, desc = hintOf(key), stack = false, extra = '') =>
  '<div class="set-row' + (stack ? ' stack-sm' : '') + '" data-setting="' + key + '">' +
    '<div class="set-copy"><span class="set-title"><b>' + esc(titleOf(key)) + '</b>' + extra + '</span>' +
    (desc ? '<small>' + esc(desc) + '</small>' : '') + '</div>' + control + '</div>';
const fold = (id, name, html, brief = '') =>
  '<details class="fold" data-fold="' + id + '"' + (ui.folds.has(id) ? ' open' : '') +
  '><summary><span>' + esc(name) + '</span>' + (brief ? '<small>' + esc(brief) + '</small>' : '') +
  '</summary><div class="fold-body">' + html + '</div></details>';
const setting = (id, key, lock, desc, extra) => item(key, toggleSwitch('prompt|' + id,
  !!draft.prompts[id], titleOf(key), lock), desc, false, extra);
function choices(action, key, items, current, locked, help = true) {
  const active = items.find(i => i.id === current);
  const controls = '<div class="seg-switch" role="radiogroup" aria-label="' + esc(titleOf(key)) + '">' +
    items.map(i => '<button class="seg-chip" type="button" role="radio" data-act="' + action + '|' + esc(i.id) +
      '" aria-checked="' + (current === i.id) + '" aria-pressed="' + (current === i.id) + '"' +
      (locked ? ' disabled' : '') + (active && i !== active ? ' tabindex="-1"' : '') + '>' + esc(i.label) + '</button>').join('') + '</div>';
  const desc = current === 'multi' || current === 'both' ? '有多项同时启用，选一项即可切换。' :
    (help ? active?.desc || hintOf(key) : '');
  return item(key, controls, desc, true);
}
const protocolPart = (page, locked) => externalProtocol?.renderSection(locked, page) || '';
function restoreEffort() {
  draft.prompts.hemini_cot_full_mode = false;
  if (env.canWriteParams && draft.params.reasoning_effort === 'min') draft.params.reasoning_effort = ui.lastEffort || 'auto';
}
function regexRow(id, lock) {
  const def = REGEX_DEFS.find(x => x.id.endsWith(id));
  if (!def || !env.regexAvailable) return '';
  return item(def.copy, toggleSwitch('regex|' + def.id, !!draft.regexes[def.id], def.label, lock || !env.canWriteRegex));
}
function renderBanner() {
  if (!env.isHemini) return '<div class="banner warn">请先切换到 Hemini 预设。</div>';
  if (env.kind === 'readonly') return '<div class="banner info">当前酒馆只能查看预设，仍可切换外观。</div>';
  return '';
}

// 原面板的方案卡片、黄铜刻尺和文风编号。选项说明取自同一份界面文案。
function ruler(key, items, value, lock) {
  const current = items.findIndex(i => i.id === value);
  const extra = items.length === 4 ? ' cols-4' : '';
  const span = ['数十秒至 3 分钟','几分钟至 15 分钟','几分钟至 30 分钟','数十分钟至数小时'];
  const stops = items.map((i,index) =>
    '<button type="button" class="ruler-stop" role="radio" aria-checked="' + (index === current) +
      '" data-act="' + key + '|' + esc(i.id) + '"' + (index !== Math.max(0,current) ? ' tabindex="-1"' : '') +
      (lock ? ' disabled' : '') + '><span class="stop-hd"><b>' + esc(i.label) + '</b>' +
      (i.copy === 'semi' || i.copy === 'normal' ? '<span class="tag brass">默认</span>' : '') +
      '</span>' + (key === 'pace' ? '<span class="stop-span">' + span[index] + '</span>' : '') +
      '<small>' + esc(i.desc) + '</small></button>').join('');
  const cursor = current < 0 ? '' : '<i class="ruler-cursor" style="--pos:' + ((current + 0.5) * 100 / items.length) + '%"></i>';
  return section(titleOf(key)) + '<div class="ruler-wrap" data-setting="' + key + '">' +
    '<div class="ruler-grid' + extra + '" role="radiogroup" aria-label="' + esc(titleOf(key)) + '">' + stops + '</div>' +
    '<div class="ruler-track' + extra + '" aria-hidden="true">' + cursor + '</div></div>' +
    (current < 0 ? note(value === 'multi' ? '已启用多个选项，重新选择可切换为单项。' : '当前未选择。') : '');
}
function renderNarrative(lock) {
  const p = draft.prompts;
  const cards = SCHEMES.map(s => {
    const active = isSchemeActive(p,s);
    return '<button type="button" class="scheme-card' + (s.key === 'intimate' ? ' rose' : '') + (active ? ' active' : '') +
      '" data-act="scheme|' + s.key + '" aria-pressed="' + active + '"' + (lock ? ' disabled' : '') + '>' +
      '<span class="scheme-head"><b>' + esc(s.label) + '</b>' +
      (s.key === 'recommended' ? '<span class="tag brass">默认</span>' :
        s.key === 'intimate' ? '<span class="tag rose">亲密 1 档</span>' : '') +
      '</span><small>' + esc(s.desc) + '</small></button>';
  }).join('');
  return section(titleOf('schemes')) +
    '<div class="scheme-grid" data-setting="schemes" role="group" aria-label="快捷组合">' + cards + '</div>' +
    ruler('agency',AGENCY_ITEMS,getAgency(p),lock) +
    ruler('pace',PACE_ITEMS,getPace(p),lock) +
    section('叙述方式') + choices('pov', 'pov', POV_MODES, getPovMode(p), lock) +
    setting('hemini_pov_dual','dual',lock) + setting('hemini_echo_player','echo',lock);
}
const wordCap = () => HeminiWords.ceiling(draft.params?.openai_max_tokens ?? adapter.getST()?.chatCompletionSettings?.openai_max_tokens);
const wordStatus = () => HeminiWords.inspect(draft.words,wordCap());
function resetWordDraft() {
  const values = HeminiWords.fields(), cap = wordCap();
  if (cap < Number(values.max)) {
    values.min = String(Math.max(1,Math.round(cap*Number(values.min)/Number(values.max))));
    values.max = String(cap);
  }
  return values;
}
function wordRangeUnavailable() {
  const id = HeminiWords.id;
  const cfg = externalProtocol?.getConfig();
  const settings = adapter.getST()?.chatCompletionSettings;
  const rule = settings?.prompts?.find?.(p => p?.identifier === id);
  const original = typeof rule?.content === 'string' && rule.injection_position !== 1 &&
    HeminiAdvanced.catalog(settings, { [id]:true }, '', new Set()).get(rule.content.trim()) === rule;
  return !externalProtocol?.snapshot(true).connected || env.kind !== 'st' ?
    '当前环境沿用预设中的篇幅规则。' : !original ? '篇幅条目已手动修改，保留你写的规则。' :
    cfg?.mode === 'off' ? '原生模式沿用预设原文。切到兼容或满血模式后可调节。' : '';
}
function wordRange(lock) {
  const id = HeminiWords.id, on = !!draft.prompts[id];
  const unavailable = on && wordRangeUnavailable();
  const toggle = setting(id, 'words', lock, !on ? '开启后可指定每轮正文的字数范围。' :
    unavailable || '只对正文提出篇幅要求。输入很短或慢速时可能写得更短，超出范围也会正常显示。');
  if (!on || unavailable) return toggle;
  const info = wordStatus();
  const linked = draft.words.gap != null;
  const actionName = linked ? '断开连接，分别调整上下限' : '连接上下限，锁定当前差值';
  const link = '<button class="word-link" type="button" data-act="wordLink" aria-pressed="' + linked +
    '" title="' + actionName + '" aria-label="' + actionName + '" aria-describedby="word-hint"' +
    (lock || (!linked && info.error) ? ' disabled' : '') + '>' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    (linked ? '<path d="M10 8H7a4 4 0 0 0 0 8h3m4 0h3a4 4 0 0 0 0-8h-3M8 12h8"/>' :
      '<path d="M8 8H6a4 4 0 0 0 0 8h2m8 0h2a4 4 0 0 0 0-8h-2M10 4l1 3m3 10 1 3M14 4l-1 3m-3 10-1 3"/>') +
    '</svg></button>';
  const field = (key,label) => '<label><span>' + label + '</span><input type="text" inputmode="numeric" autocomplete="off" ' +
    'data-word="' + key + '" aria-label="正文' + label + '" aria-describedby="word-hint" value="' +
    esc(draft.words[key]) + '" aria-invalid="' + (!!info.error && info.field === key) + '"' +
    (lock ? ' disabled' : '') + '><span>字</span></label>';
  return toggle + '<div class="word-range"><div class="word-fields">' + field('min','下限') + link + field('max','上限') +
    '</div><small id="word-hint" role="status"' + (info.error ? ' class="word-error"' : '') + '>' + esc(info.hint) +
    '</small><small class="word-budget">按当前输出额度，最多可设 ' + wordCap().toLocaleString('zh-CN') +
    ' 字。实际篇幅会受模型和格式影响。</small><div class="word-actions"><small>保存在本机</small>' +
    (linked ? '<small>调整一端会带动另一端</small>' : button('wordSuggest','采用建议上限',lock || !info.suggested)) +
    button('wordReset','恢复默认',lock || !HeminiWords.changed(resetWordDraft(), draft.words)) + '</div></div>';
}
function validateWords() {
  const info = wordStatus();
  if (!info.error) return true;
  ui.tab = 'style'; ui.find = false;
  renderAll({ keepScroll:true });
  detailEl.querySelector('[data-word="' + info.field + '"]')?.focus();
  if (!detailEl.querySelector('[data-word]')) {
    draft.words = { ...saved.words };
    renderAll({ keepScroll:true });
    showToast('未启用自定义篇幅，已保留之前的字数。', true);
  }
  return false;
}
function renderStyle(lock) {
  const cur = getStyle(draft.prompts);
  return section('选择文风') + (cur === 'multi' ? note('已启用多套文风，重新选择可切换为单项。') : '') +
    '<div class="style-list" role="radiogroup" aria-label="文风">' +
      STYLE_ITEMS.map((s,i) => '<button type="button" role="radio" aria-checked="' + (cur === s.id) + '" data-setting="' + s.copy +
        '" class="style-row" data-act="style|' + s.id + '"' + (lock ? ' disabled' : '') + (cur !== s.id && !['none','multi'].includes(cur) ? ' tabindex="-1"' : '') +
        '><span class="style-no" aria-hidden="true">0' + (i+1) + '</span><span class="style-body"><span class="style-hd"><b>' +
          esc(s.label) + '</b>' + (!i ? '<span class="tag brass">默认</span>' : '') + '</span><p>' +
          esc(s.desc) + '</p></span><span class="style-mark" aria-hidden="true">' + svgIcon('check') + '</span></button>').join('') + '</div>' +
    section('写作细节') + wordRange(lock) +
    CRAFT_ITEMS.filter(i => i.id !== HeminiWords.id).map(i => setting(i.id, i.copy, lock)).join('');
}
const panelTones = [{ id:'auto', label:'跟随酒馆' }, { id:'light', label:'浅色' }, { id:'dark', label:'深色' }];
function renderReader(lock) {
  const rx = lock || !env.canWriteRegex;
  const display = [{ id:'fold', label:'默认折叠' }, { id:'hide', label:'隐藏' }];
  return section('阅读外观', instant) + choices('theme', 'theme', panelTones, themeMode, false, false) +
    choices('tavernLook','tavernLook',tavernLook.options,tavernLook.read(),false) +
    nativeReasoningView.row(lock) +
    section('正文和附加内容') + regexRow('014',lock) +
    item('clock', toggleSwitch('prompt|addon_scene_clock', !!draft.prompts.addon_scene_clock, titleOf('clock'), lock)) + setting('addon_guided_options', 'options', lock) +
    choices('mindmode','mind',MIND_MODES,getMindMode(draft.prompts),lock) +
    (env.regexAvailable ? choices('cotdisp', 'slateShow', display, getCotDisplay(draft.regexes), rx, false) +
      section(titleOf('formatExtras')) + note(hintOf('historyOptions')) +
        ['016','003','018','013','005','019','015','017','009','010','011'].map(id => regexRow(id, lock)).join('') :
      note('酒馆暂未提供预设正则，排版开关不可用。'));
}
function parameter(name, key, min, max, step, change, lock, unit) {
  const n = draft.params[name], pct = ((n - min) / (max - min) * 100).toFixed(2);
  const title = titleOf(key);
  const adjust = sign => '<button type="button" class="step-btn" data-act="step|' + name + '|' + sign * change +
    '" aria-label="' + (sign > 0 ? '增加' : '减少') + esc(title) + '"' + (lock ? ' disabled' : '') + '>' + (sign > 0 ? '+' : '−') + '</button>';
  return '<div class="ratio" data-setting="' + key + '"><div class="ratio-top"><span>' + esc(title) +
    ' <small>' + unit + '</small></span><span class="ratio-val">' + adjust(-1) + '<output data-out="' + name + '">' +
    (step < 1 ? n.toFixed(2) : n) + '</output>' + adjust(1) + '</span></div>' +
    '<input type="range" min="' + min + '" max="' + max + '" step="' + step + '" value="' + n +
    '" data-param="' + name + '" aria-label="' + esc(title) + '" style="--pct:' + pct + '%"' + (lock ? ' disabled' : '') +
    '><small>' + esc(hintOf(key)) + '</small></div>';
}
function renderEngine(lock) {
  const p = draft.prompts, readOnly = lock || !env.canWriteParams;
  const only = !!p.hemini_cot_full_mode || (env.canWriteParams && draft.params.reasoning_effort === 'min');
  const modes = ['自动','低','中','高','最高'].map((label,i) => ({ label, id:['auto','low','medium','high','max'][i] }));
  return protocolPart('engine',lock) + section('思维链与模型推理') +
    setting('hemini_slate_cot', 'slate', lock) +
    item('slateOnly', toggleSwitch('cotonly', only, titleOf('slateOnly'), lock), only ? '纯思维链已开。可选择任一模型强度退出。' : hintOf('slateOnly')) +
    choices('re', 'effort', modes, normEffort(draft.params.reasoning_effort), readOnly) +
    section('回复长度') + parameter('openai_max_tokens','limit',1024,65535,1,512,readOnly,'Token') +
    section(titleOf('params')) + parameter('temperature','temp',0,2,.01,.05,readOnly,'Temperature') +
      parameter('top_p','topP',0,1,.01,.01,readOnly,'Top P') + setting('hemini_dynamic_guard','startCue',lock);
}
function renderMemory(lock) {
  const badge = summaryEngine.getBadge();
  const archive = item('manual',button('openSummary','管理档案',lock,'quiet'), badge.issue || '已归档 ' + badge.volumeCount + ' 卷 · 待归档 ' + badge.pendingCount + ' 条');
  return archive + section('归档方式',instant) + summaryControls(lock || badge.busy) + protocolPart('memory',lock) +
    section('手动摘要') + setting('addon_story_summary','brief',lock) +
    (env.regexAvailable ? section('旧消息的附加内容') + ['001','012','002'].map(id => regexRow(id, lock)).join('') : '');
}
function renderAlbum(lock) {
  const tourCopy = GUIDE_TEXT, {fields,volumes} = summaryEngine.album(), latest = volumes.at(-1);
  const rule = adapter.getST()?.chatCompletionSettings?.prompts?.find?.(p => p?.identifier === 'main')?.content;
  const entry = (name,text,key) => '<div class="chart-note"' + (key ? ' data-ledger="' + esc(key) + '"' : '') +
    '><h4>' + esc(name) + '</h4><p>' + esc(text || tourCopy.unwritten) + '</p></div>';
  const sheet = fields.filter(f => f.key !== 'blindspots').map(f => entry(f.key === 'relations' ? tourCopy.people : f.title, f.text, f.key)).join('');
  const secret = fields.find(f => f.key === 'blindspots');
  const page = Math.min(Math.max(0,ui.volumePage || 0),Math.max(0,Math.ceil((volumes.length-1)/6)-1));
  const before = volumes.length-1-page*6;
  const pages = volumes.length <= 1 ? '' : section(tourCopy.volume) + volumes.slice(Math.max(0,before-6),before).reverse().map((v,i) =>
    entry('第 ' + (before-i) + ' 卷 · 第 ' + v.from + '～' + v.to + ' 楼' + (v.pinned ? ' · '+tourCopy.fixed : ''),v.summary)).join('') +
    (volumes.length > 7 ? '<div class="album-nav">' + button('albumPage|' + (page-1),tourCopy.newer,page===0) +
    '<span>' + (page+1) + ' / ' + Math.ceil((volumes.length-1)/6) + '</span>' + button('albumPage|' + (page+1),tourCopy.older,before<=6) + '</div>' : '');
  return '<div class="album-top"><div><span>' + esc(tourCopy.overview) + '</span><b>' + volumes.length + ' 卷</b></div>' +
    button('openSummary',tourCopy.manage,lock) + '</div>' +
    '<div class="album-story">' + (latest ? entry('第 ' + volumes.length + ' 卷 · 第 ' + latest.from + '～' + latest.to + ' 楼',latest.summary) : note(tourCopy.guideBook)) +
    '</div><div class="album-fields" data-setting="people">' + sheet + '</div>' +
    (secret?.text ? '<details class="fold"><summary>' + esc(secret.title) + '</summary><p class="album-text">' + esc(secret.text) + '</p></details>' : '') +
    '<div data-setting="mainRule">' + fold('mainRule',tourCopy.main, note(tourCopy.mainHelp) +
      '<p class="album-text">' + esc(typeof rule === 'string' ? rule : tourCopy.unwritten) + '</p>') + '</div>' +
    '<div class="album-pages">' + pages + '</div>';
}
function renderWake() {
  return item('guide',button('openGuide','重看引导'),hintOf('guide')) + section(GUIDE_TEXT.entrySection,instant) +
    heminiEntrances.ids.map(k => entranceRow(k)).join('') + note(heminiEntrances.help()) + note(GUIDE_TEXT.quickExtra);
}
function renderTools(lock) {
  return item('guide', button('openGuide','重看引导',false,'quiet'), '') +
    protocolPart('tools',lock) + section('角色卡') + setting('addon_mvu_force','mvu',lock) + regexRow('004',lock) +
    section('使用与设置') +
    item('restore', button('askReset','恢复默认',lock,'quiet grave')) +
    (externalUpdater ? '<div data-setting="updates">' + externalUpdater.renderSection(lock) + '</div>' : '');
}

// 查询只匹配界面文案与常见叫法，不读取聊天或遥测数据。
const aliases = {
  auto:'自动总结 自动成卷', side:'副模型 总结模型', people:'人物档案 剧情梗概 长期账本 物品 约定 总纲 记忆',
  semantic:'向量化召回 重排 BGE 模型 硅基流动 API 连接', float:'悬浮窗 入口 侧边', bar:'底边栏 入口 齿轮', top:'输入框 横条 入口 快捷栏',
  toolSession:'开场 对话 配对 历史 分层 同步 工具 PG Gemini Neon Helium',
  toolHistory:'对话 历史 配对 工具 实验 输入 PG Gemini',
  schemes:'推荐 组合 快捷 一键 直接 正文 均衡开局 自主扮演 直出正文 缓慢升温', agency:'抢话 防抢话 代写 控制 权限 主角 代笔 不代笔 轻度代笔 完整代笔', pace:'快进 速度 推进 慢速 换场 极慢 标准 快速',
  dual:'双视角 双线 平行 视点 切换 限知 重要角色', pov:'我 你 他 她 视角 第一人称 第二人称 第三人称', echo:'复读 重复 开场', intBase:'R18 底座 成人 亲密 档位',
  intChoices:'风格 一档 二档 三档 强度 慢火温存 强势征服 狂野极限', words:'字数 篇幅 长度 正文 上限 下限 范围 字数上限 字数下限 1700 2000 2400', native:'英文 思考中 隐藏 推理记录', limit:'字数 截断 长度 上限 token',
  manual:'失忆 总结 总结模型 自动归档 自动总结 归档 账本 笔记 忘记 副模型',
  toolBody:'函数调用 正文 工具 通道 PG Gemini Neon',toolForms:'开场 表单 精简 直出',toolContext:'世界书 工具 PG Gemini',forwardEffort:'思考 强度 档位 PG Gemini',updates:'自动更新 版本 升级 检查更新', clean:'历史 清理 省钱 正则', slateShow:'思维链 折叠 五栏 隐藏', rx014:'正文美化 字体',
  mvu:'变量 MVU 状态栏 状态更新 插图 立绘 图片 同步', temp:'温度 temperature', topP:'top_p top p', receipt:'诊断 原因 断流 缓存 用量 token 预览 导出', errorLog:'错误 日志 报错 截断 空回 反馈 导出',
  retry:'拒答 道歉 自动重试', reconnect:'断流 续写', prefix:'缓存 前移', context:'分级 人物 世界书', world:'世界书 后移',
  theme:'深色 浅色 黑色 白色 夜间', tavernLook:'潮痕 美化 皮肤 同步配色 酒馆主题', options:'行动 建议 选项', clock:'时间 地点 天气 日期', natural:'八股 套话', effort:'推理强度 思考',
};
function searchResults(query) {
  const words = String(query).toLowerCase().trim().split(/\s+/);
  const found = [];
  for (const [page, keys] of Object.entries(finderGroups)) {
    for (const k of keys.split(' ')) {
      if (!env.regexAvailable && (/^rx/.test(k) || k === 'slateShow')) continue;
      if (k === 'native' && !nativeReasoningView.available()) continue;
      if (k === 'updates' && !externalUpdater) continue;
      const text = [titleOf(page), titleOf(k), aliases[k], hintOf(k)].join(' ').toLowerCase();
      if (words.every(w => text.includes(w))) found.push({ page, k, first: words.every(w => titleOf(k).toLowerCase().includes(w)) });
    }
  }
  found.sort((a,b) => Number(b.first) - Number(a.first));
  return found.map(({page,k}) => '<button class="lab-result" data-act="jump|' + page + '|' + k +
    '" type="button"><b>' + esc(titleOf(k)) + '</b><span>' + esc(titleOf(page)) + ' ›</span></button>').join('') || note(hintOf('finder'));
}
function showFind() {
  ui.find = true;
  headingEl.textContent = '查找设置';
  detailEl.innerHTML = '<label class="lab-search">' + svgIcon('find') +
    '<input type="search" aria-label="查找设置" placeholder="' + esc(titleOf('finder')) + '" maxlength="60" autocomplete="off" data-find></label>' +
    '<div class="lab-results" aria-live="polite">' + searchResults('') + '</div>';
  detailEl.scrollTop = 0;
  detailEl.querySelector('input[data-find]')?.focus();
}
function jump(page, key) {
  ui.find = false;
  ui.tab = page;
  renderAll();
  let hit = detailEl.querySelector('[data-setting="' + key + '"]');
  if (!hit && page === 'tools') {
    const blocked = key === 'retrieval' && externalProtocol?.getConfig().mode === 'full';
    hit = detailEl.querySelector('[data-setting="' + (blocked ? 'context' : 'protocol') + '"]');
    if (hit) showToast(blocked ? '需先开启「动态角色资料」。' : '需先将消息整理切换为「满血」。', false);
  }
  if (!hit) return;
  const fold = hit.closest('details');
  if (fold) { fold.open = true; ui.folds.add(fold.dataset.fold); }
  hit.scrollIntoView({ block: 'center', behavior: 'instant' });
  hit.classList.add('lab-located');
  hit.setAttribute('tabindex','-1');
  hit.focus({ preventScroll: true });
}
function buildSummaryText() {
  const p = draft.prompts;
  const values = [AGENCY_ITEMS.find(x => x.id === getAgency(p))?.label,
    PACE_ITEMS.find(x => x.id === getPace(p))?.label, STYLE_ITEMS.find(x => x.id === getStyle(p))?.label];
  if (p.hemini_cot_full_mode) values.push('纯思维链');
  if (getR18Level(p) !== 0) values.push('亲密 ' + r18Label(getR18Level(p)));
  return values.filter(Boolean).join(' · ');
}
const renderers = {
  narrative: renderNarrative, style: renderStyle, intimate: lock => renderIntimate(lock, draft),
  album: renderAlbum, wake: renderWake,
  memory: renderMemory, reader: renderReader, engine: renderEngine, tools: renderTools,
};
function renderFooter(diff, locked) {
  // 手输字数仅更新底部保存栏，引导也用这一刻的草稿状态。
  panelForGuide.set(dlg, {act:handleAction,locked,selection:guideSelection,dirty:page=>diff.dirtyTabs.has(page)});
  const canSave = !locked && diff.count > 0;
  footEl.innerHTML = '<div class="foot-summary">' +
    '<span class="tag' + (diff.count ? ' brass' : '') + '" role="status">' +
    (diff.count ? diff.count + ' 项待保存' : (env.kind === 'readonly' ? '只读' : '已同步')) + '</span>' +
    '<span class="foot-text">' + esc(buildSummaryText()) + '</span></div><div class="foot-acts">' +
    (diff.count && !ui.saving ? button('discard','放弃',false,'bare-sm') : '') +
    button('save', ui.saving ? '正在保存…' : diff.count ? '保存并应用' : '无改动', !canSave, 'primary') + '</div>';
}
// 引导只读当前面板选项，不为预览切换标签、渲染第二个面板或提交草稿。
function guideSelection(page) {
  const p = draft.prompts, t = GUIDE_TEXT;
  const label = (items,id) => items.find(i=>i.id===id)?.label;
  const choice = (key,items,id) => label(items,id) || titleOf(key) + (id==='multi' ? t.stateMulti : t.stateNone);
  switch (page) {
    case 'narrative': {
      const pace=getPace(p), name=label(PACE_ITEMS,pace);
      return [choice('agency',AGENCY_ITEMS,getAgency(p)), name ? t.storyPace.replace('{value}',name) : choice('pace',PACE_ITEMS,pace)];
    }
    case 'style': {
      let words = t.wordOff;
      if (p[HeminiWords.id]) {
        if (wordRangeUnavailable()) words=t.wordFixed;
        else {
          const range=wordStatus().patch;
          words = range ? t.wordRange.replace('{min}',range.wordMin).replace('{max}',range.wordMax) : t.wordInvalid;
        }
      }
      return [choice('style',STYLE_ITEMS,getStyle(p)), words];
    }
    case 'intimate': {
      const level=getR18Level(p);
      return [level===0 ? t.intOff : r18Label(level)];
    }
    case 'reader': {
      const mode=tavernLook.read();
      return [label(panelTones,themeMode), mode==='off' ? t.keepTavern : label(tavernLook.options,mode)];
    }
    case 'engine': {
      const max=draft.params.openai_max_tokens;
      return env.canWriteParams && Number.isFinite(max) ? [t.maxOutput.replace('{n}',max.toLocaleString('en-US'))] : [];
    }
    case 'memory': {
      const cfg=summaryEngine.readCfg();
      return [cfg.autoEnabled ? t.autoOn : t.autoOff,t.keepValue.replace('{n}',cfg.keepRecent)];
    }
    case 'album': {
      const {volumes,fields}=summaryEngine.album();
      return [volumes.length ? t.volumeTotal.replace('{n}',volumes.length) : t.volumeEmpty,
        fields.some(f=>f.key==='relations' && f.text) && t.actorRecord];
    }
    case 'wake': {
      const ids = heminiEntrances.ids.filter(heminiEntrances.has);
      if (!ids.length) return ['/hemini'];
      return ids.length<=2 ? ids.map(titleOf) : [t.entranceTotal.replace('{n}',ids.length)];
    }
    case 'tools': {
      const cfg=externalProtocol?.getConfig();
      const mode={full:'modeFull',lite:'modeLite',off:'modeOff'}[cfg?.mode];
      return mode ? [t.modeValue.replace('{value}',titleOf(mode)),
        cfg.mode==='full' && (cfg.deepWorld ? t.deepOn : t.deepOff)] : [];
    }
    default: return [];
  }
}
function renderAll(opts = {}) {
  if (disposed || !env || !saved || !draft) return;
  const keep = opts.keepScroll;
  const scroll = keep ? detailEl.scrollTop : 0;
  const hadFocus = root.activeElement?.dataset?.act;
  const input = keep && root.activeElement?.dataset?.word ? root.activeElement : null;
  const diff = computeDiff(saved, draft, env);
  const locked = !env.isHemini || !env.canWritePrompts || ui.saving;
  const tab = TABS.find(t => t.key === ui.tab) || TABS[0];
  staffEl.innerHTML =
    '<div class="staff-top" aria-hidden="true">' + svgIcon('emblem', 'emblem') + '</div>' +
    TABS.map(t => {
      const active = t.key === tab.key;
      const changed = diff.dirtyTabs.has(t.key);
      const update = t.key === 'tools' && externalUpdater?.hasUpdate?.();
      const intimate = t.key === 'intimate' && hasAnyR18(draft.prompts);
      return '<button type="button" class="staff-tab' + (active ? ' active' : '') + '" data-act="tab|' + t.key +
        '" aria-current="' + (active ? 'page' : 'false') + '">' + svgIcon(t.icon) + '<span>' + esc(t.label) + '</span>' +
        (update ? '<i class="staff-dot teal" aria-hidden="true"></i>' : changed || intimate ? '<i class="staff-dot' + (intimate && !changed ? ' rose' : '') + '" aria-hidden="true"></i>' : '') + '</button>';
    }).join('');
  const selected = staffEl.querySelector('[aria-current="page"]');
  if (selected && staffEl.scrollWidth > staffEl.clientWidth) {
    const nav = staffEl.getBoundingClientRect(), tabRect = selected.getBoundingClientRect();
    if (tabRect.left < nav.left || tabRect.right > nav.right)
      staffEl.scrollLeft += tabRect.left - nav.left - (nav.width-tabRect.width)/2;
  } else if (selected && staffEl.scrollHeight > staffEl.clientHeight) {
    selected.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
  }
  if (!ui.find) {
    headingEl.textContent = tab.title;
    const count = MANAGED_PROMPTS.filter(id => draft.prompts[id]).length;
    metaEl.innerHTML = esc(env.presetName || 'Hemini') + ' · 已开 <b>' + count + '</b> 项 · ' + esc(env.scopeLabel);
    dlg.setAttribute('data-page', tab.key);
    let content = renderBanner();
    try { content += renderers[tab.key](locked); }
    catch (err) {
      console.warn('Hemini', tab.key, err?.name);
      content += '<div class="banner warn">这一页暂时打不开，其他分区仍可使用。</div>';
    }
    detailEl.innerHTML = content;
    for (const d of detailEl.querySelectorAll('details[data-fold]')) {
      if (ui.folds.has(d.dataset.fold)) d.open = true;
    }
    detailEl.scrollTop = scroll;
  }
  renderFooter(diff, locked);
  if (input && !opts.focusAct && !ui.saving) {
    const field = detailEl.querySelector('[data-word="' + input.dataset.word + '"]');
    field?.focus({ preventScroll:true });
    field?.setSelectionRange(input.selectionStart,input.selectionEnd);
  }
  const focusAct = opts.focusAct || (keep && hadFocus);
  if (focusAct) {
    const target = [...root.querySelectorAll('[data-act]')].find(el => el.dataset.act === focusAct);
    if (target && !target.disabled) target.focus({ preventScroll: true });
  }
  hideTip();
}
