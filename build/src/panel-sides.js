// ── 旁边那扇窗的下半截 ── 写法和版面看样稿；记忆看这一轮要背什么；模型走一遍一条回复的路；面板是一张小小的酒馆。

// 记忆：每条消息一根竖线，高的是原文，矮的是精简过的，沉在水底的已经整理成纪要。
function tideOf(demo = false, patch = {}) {
  const cfg = { ...summaryEngine.readCfg(), ...patch }, handling = { ...externalProtocol?.getConfig?.(), ...patch }, chat = adapter.getST()?.chat || [];
  const real = !demo && chat.length >= 8, n = real ? Math.min(chat.length, 400) : 46, base = real ? chat.length - n : 0;
  const vols = real ? summaryEngine.album().volumes.map(v => [v.from, v.to]) : [];
  if ((!real || patch.autoEnabled) && cfg.autoEnabled && !vols.length) for (let i = base + 1; i + cfg.batchSize <= base + n - cfg.keepRecent; i += cfg.batchSize) vols.push([i, i + cfg.batchSize - 1]);
  const off = handling.mode === 'off', full = handling.mode === 'full', trim = off ? 'off' : handling.clean;
  const cut = ({ off: 1, light: .84, standard: .72, deep: .6 })[trim] ?? .72;
  const picky = full && handling.scenes && handling.memory !== 'all' && trim !== 'off', near = handling.memory === 'focus' ? 8 : 16;
  const recall = full && handling.memory !== 'all', resident = handling.memory === 'focus' ? 1 : 2;
  const bars = [];
  for (let k = 0; k < n; k++) {
    const i = base + k, vol = vols.findIndex(([a, b]) => i >= a && i <= b), mine = real ? !!chat[i]?.is_user : k % 2 === 1;
    const kept = i === 0 || i >= base + n - cfg.keepRecent;
    if (vol >= 0 && !kept) bars.push({ kind: recall && vol < vols.length - resident ? 'deep' : 'vol', h: .16, vol });
    else bars.push({ kind: kept ? 'near' : 'old', h: (mine ? .56 : 1) * (kept ? 1 : mine ? 1 : picky && k < n - near ? .34 : cut) });
  }
  return { real, base, n: real ? chat.length : n, bars, vols, cfg, off, full, recall, resident, trim, picky };
}
function tideView(demo = false, patch) {
  const t = tideOf(demo, patch), step = 100 / t.bars.length, wide = Math.max(.35, step * .52);
  const lines = t.bars.map((b, i) => '<i class="t-' + b.kind + '" style="--x:' + (i * step).toFixed(2) + '%;--w:' + wide.toFixed(2) + '%;--h:' + Math.round(b.h * 100) + '%"></i>').join('');
  const groups = t.vols.map(([a, b], i) => {
    const at = t.bars.findIndex(x => x.vol === i), count = t.bars.filter(x => x.vol === i).length;
    return at < 0 || !count ? '' : '<b style="--x:' + (at * step).toFixed(2) + '%;--w:' + (count * step - step * .4).toFixed(2) + '%">' + (count * step > 9 ? '第 ' + (i + 1) + ' 卷' : i + 1) + '</b>';
  }).join('');
  const have = t.vols.length, brought = t.recall ? Math.min(have, t.resident) : have;
  const says = ['开场白', have ? (t.recall && have > brought ? '最近 ' + brought + ' 卷纪要（另外 ' + (have - brought) + ' 卷按相关性调取）' : have + ' 卷纪要') + '和账本' : '', '最近 ' + t.cfg.keepRecent + ' 条原文',
    t.bars.some(b => b.kind === 'old') ? (t.trim === 'off' ? '其余历史消息原文' : '其余历史消息' + (t.picky ? '（摘录）' : '（精简）')) : ''].filter(Boolean);
  return '<div class="tide" data-key="tide" data-part="tide"><p class="tide-hd">' + (t.real ? '当前对话，共 ' + t.n + ' 条消息' : '示例：共 ' + t.n + ' 条消息') + '</p>' +
    '<div class="tide-pic" aria-hidden="true">' + lines + '</div><div class="tide-vols" aria-hidden="true">' + groups + '</div>' +
    '<div class="tide-ends"><span>最早</span><span>最新</span></div>' +
    '<ul class="tide-key"><li class="t-near">原文</li><li class="t-old">已精简</li>' + (have ? '<li class="t-vol">已归档</li>' : '') + '</ul>' +
    '<p class="tide-say">发送内容：' + esc(says.join('、')) + '。</p>' +
    (!t.cfg.autoEnabled && !have ? '<p class="tide-say dim">自动归档未开启。随着对话变长，较早的剧情可能超出上下文范围而被遗忘。</p>' : '') + '</div>';
}
function albumView(lock) {
  const { fields, volumes } = summaryEngine.album(), badge = summaryEngine.getBadge(), latest = volumes.at(-1);
  const entry = (name, text) => '<div class="ledger" data-key="led-' + esc(name) + '"><h4>' + esc(name) + '</h4><p>' + esc(text) + '</p></div>';
  const known = fields.filter(f => f.text && f.key !== 'blindspots');
  return '<div class="album" data-key="album" data-part="album"><div class="album-hd"><h3>剧情档案</h3>' + press('openSummary', volumes.length ? '查看与修改' : '打开档案', 'plain sm', lock) + '</div>' +
    (badge.issue ? '<p class="banner warn">' + esc(badge.issue) + '</p>' : '') +
    (latest ? '<div class="album-last"><h4>第 ' + volumes.length + ' 卷 · 第 ' + latest.from + '～' + latest.to + ' 楼</h4><p>' + esc(latest.summary) + '</p></div>' :
      '<p class="sec-note">尚未归档。累计 ' + badge.batchSize + ' 条旧消息后可归档第一卷，当前 ' + badge.pendingCount + ' 条。</p>') +
    (known.length ? '<div class="ledgers">' + known.map(f => entry(f.key === 'relations' ? '人物' : f.title, f.text)).join('') + '</div>' : '') + '</div>';
}

// 模型：一条回复从发出去到落进聊天，会经过这几步。开着的亮着，点哪一步就去改哪一步。
function roadView(lock) {
  const p = draft.prompts, c = externalProtocol?.getConfig?.() || {}, off = c.mode === 'off', b = externalProtocol?.brief?.();
  const effort = ({ auto: '自动', low: '低', medium: '中', high: '高', max: '最高', min: '最低' })[draft.params.reasoning_effort] || '自动';
  const steps = [
    ['protocol', '整理消息', off ? '原生：使用酒馆默认方式' : c.mode === 'lite' ? '兼容：仅清理旧消息' : '满血：按话题筛选资料', !off],
    ['effort', '模型思考', p.hemini_cot_full_mode ? '最低' : effort, !p.hemini_cot_full_mode && draft.params.reasoning_effort !== 'min'],
    ['slate', '生成思维链', p.hemini_slate_cot ? '已启用' : '跳过', !!p.hemini_slate_cot],
    ['limit', '生成正文', '最多 ' + draft.params.openai_max_tokens.toLocaleString('zh-CN') + ' Token', true],
    ['retry', '拒答检测', !off && c.apologyRetry ? '自动重试，最多 5 次' : '保留原回复', !off && !!c.apologyRetry],
    ['formatRepair', '格式检查', c.formatRepair ? '自动补全' : '不处理', !!c.formatRepair],
    ['errorLog', '异常记录', '写入错误日志', true],
  ];
  return '<div class="road" data-key="road"><ol>' + steps.map(([key, name, how, on], i) =>
    '<li data-part="' + key + '"' + (on ? ' class="on"' : '') + '><i>' + (i + 1) + '</i><button type="button" data-act="jump|' + (key === 'slate' ? 'reader' : 'engine') + '|' + key + '"><b>' + esc(name) + '</b><span>' + esc(how) + '</span></button></li>').join('') + '</ol></div>' +
    (b ? '<div class="lately" data-key="lately" data-part="receipt"><div class="album-hd"><h3>上次回复</h3>' + press('protocol|open|health', '查看详情', 'plain sm', lock) + '</div>' +
      '<p class="lately-t' + (b.bad ? ' bad' : '') + '">' + esc(b.title) + '</p><p class="sec-note">' + esc(b.text) + '</p>' + b.meter + '</div>' : '');
}

// 面板：一张小小的酒馆，四个入口各在哪里。
function mapView(lock) {
  const on = id => heminiEntrances.has(id), door = (id, cls) => '<button type="button" class="m-door ' + cls + '" data-act="entry|' + id + '" data-part="' + id + '" aria-pressed="' + on(id) + '" aria-label="' + esc(titleOf(id)) + '"' + (heminiEntrances.isLocked(id) ? ' disabled' : '') + '>' + svgIcon(id === 'wand' ? 'wand' : cls.endsWith(' r') ? 'shop' : 'emblem') + '</button>';
  const up = externalUpdater?.brief?.();
  return '<div class="map" data-key="map"><div class="m-room" aria-hidden="false"><i class="m-top"></i>' + door('nav', 'd-nav') + door('nav', 'd-nav r') +
    '<div class="m-chat"><i></i><i class="s"></i><i class="u"></i><i></i><i></i><i class="s"></i></div>' +
    '<div class="m-bar' + (on('bar') ? '' : ' off') + '"><i></i><i></i>' + door('bar', 'd-bar') + '</div>' + door('float', 'd-float') +
    '<div class="m-strip' + (on('top') ? '' : ' off') + '">' + door('top', 'd-top') + '</div><div class="m-send">' + door('wand', 'd-wand') + '<i></i></div></div>' +
    '</div>' +
    (up?.next ? '<div class="lately" data-key="ver" data-part="updates"><div class="album-hd"><h3>发现新版本 v' + esc(up.next) + '</h3></div><ul class="news">' + up.logs.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></div>' : '');
}
// 背包：把整段旧聊天原样带上要多少字，现在这样带要多少字
function packOf(demo = false, patch) {
  const t = tideOf(demo, patch), chat = (adapter.getST()?.chat || []).filter(Boolean), size = m => String(m?.mes || '').replace(/<[^>]*>/g, '').length, all = t.real ? chat.reduce((n, m) => n + size(m), 0) : t.n * 620, per = all / Math.max(1, t.real ? chat.length : t.n);
  const kinds = t.bars.reduce((o, b) => { o[b.kind] = (o[b.kind] || 0) + b.h * per; return o; }, {}), near = kinds.near || 0, old = kinds.old || 0, vols = Math.min(t.vols.length, t.recall ? t.resident : 99) * 420, now = near + old + vols, k = n => n >= 10000 ? (n / 10000).toFixed(1) + ' 万' : (Math.round(n / 100) * 100 || Math.round(n)).toLocaleString('zh-CN');
  return { real: t.real, all, now, near, old, vols, fill: Math.min(1, now / Math.max(1, all)), say: '约 ' + k(now).replace(/ 万$/, ' 万') + (/万$/.test(k(now)) ? '字，' : ' 字，') + (now < all * .96 ? '较完整发送减少 ' + Math.round((1 - now / all) * 100) + '%' : '暂无可精简的内容') };
}
function packView(lock, patch) {
  const p = packOf(false, patch), part = (cls, name, v) => v > 0 ? '<i class="' + cls + '" style="--v:' + (v / Math.max(1, p.all)).toFixed(4) + '">' + (v / Math.max(1, p.all) < .17 ? '' : '<b>' + name + '</b>') + '</i>' : '';
  return '<div class="pack" data-key="pack"><div class="pack-bar">' + part('t-vol', '纪要', p.vols) + part('t-old', '精简消息', p.old) + part('t-near', '最近消息', p.near) + '</div><p class="tide-say">' + esc(p.say) + '。条形全长代表完整发送整段对话的用量。</p></div>' + tideView(false, patch) + (ui.at.memory === 'manual' ? '' : albumView(lock));
}
// 酒馆主题：两张实景图，点哪张就是选哪一套；底下一句现状、一个按钮
const atSkin = () => ui.at.wake === 'tavernLook' && heminiTheme.status() !== 'na';
const skinTone = () => heminiTheme.active || ui.skin || heminiTheme.toneNow();
const skinPics = () => { const now = skinTone(); return '<div class="skin-pics" data-key="pics" role="radiogroup" aria-label="' + esc(GUIDE_TEXT.hostFort) + '">' + [['night', '深色'], ['paper', '浅色']].map(([v, say]) =>
  '<button type="button" class="skin-b" role="radio" aria-checked="' + (now === v) + '"' + (now === v ? '' : ' tabindex="-1"') + ' data-act="skin|' + v + '" data-key="skin-' + v + '"><img src="' + SKIN_ART[v] + '" alt="" draggable="false"><span><i class="o"></i><b>' + heminiTheme.names[v] + '</b><small>' + say + '</small></span></button>').join('') + '</div>'; };
// 每种情况：一句现状、按钮上写什么
const SKIN_SAY = { none: [GUIDE_TEXT.skinNone, GUIDE_TEXT.skinInstall], busy: [GUIDE_TEXT.skinBusy], failed: [GUIDE_TEXT.skinFail, GUIDE_TEXT.skinRetry], stopped: [GUIDE_TEXT.skinStopped, GUIDE_TEXT.skinUse],
  old: [GUIDE_TEXT.skinOld, GUIDE_TEXT.skinUpdate], reload: [GUIDE_TEXT.skinReload], off: [GUIDE_TEXT.skinOff, GUIDE_TEXT.skinUse], on: [GUIDE_TEXT.skinOn, GUIDE_TEXT.skinLeave] };
const skinRun = () => heminiTheme.status() === 'busy' ? '<i class="skin-run" data-key="run" aria-hidden="true"></i>' : '';
function skinView() {
  const st = heminiTheme.status(), [say, go] = SKIN_SAY[st] || SKIN_SAY.none;
  return '<div class="skin" data-key="skin" data-state="' + st + '">' + skinPics() + skinRun() + '<div class="skin-f" data-key="foot"><p role="status"' + (st === 'failed' ? ' class="bad"' : '') + '>' + esc(say) + '</p>' + (go ? press('skin|go', go, st === 'on' ? 'plain sm' : 'primary') : '') + '</div></div>';
}
const SIDES = { workshop:workSide, memory: packView, engine: roadView, wake: lock => atSkin() ? skinView() : mapView(lock) };
const SIDE_TITLES = { workshop:'作品详情', sample: '实时预览', memory: '本轮上下文', engine: '生成流程', get wake() { return atSkin() ? GUIDE_TEXT.skinSide : '入口位置'; } };
const SIDE_HINTS = { workshop:'修改自动保存', get memory() { return canHover ? '悬停选项可预览变化' : '修改选项后实时更新'; }, engine: '点击步骤可跳转到对应设置', get wake() { return atSkin() ? GUIDE_TEXT.skinHint : '点击图标可开启或关闭入口'; } };
