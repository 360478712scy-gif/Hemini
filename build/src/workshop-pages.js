  // ── 各个页面 ── 每个函数返回一页的内容，由 workshop.js 对到画面上。整段拼在 workshop.js 里
  const act = (cmd, inside, cls = '', extra = '') => '<button type="button" class="' + cls + '" data-act="' + esc(cmd) + '"' + extra + '>' + inside + '</button>';
  const flip = (cmd, on, label) => '<button type="button" class="sw-btn' + (on ? ' active' : '') + '" role="switch" aria-checked="' + !!on + '" aria-label="' + label + '" data-act="' + cmd + '"><span class="sw-knob"></span></button>';
  const heart = (n, on) => '<span class="n' + (on ? ' hot' : '') + '">' + ico('heart') + n + '</span>', fall = n => '<span class="n">' + ico('down') + n + '</span>';
  const face = (name, cls = '') => { let h = 0; for (const c of name) h = (h * 31 + c.codePointAt(0)) % 997; return '<i class="face ' + cls + '" style="--c:' + HUES[1 + h % 6] + '">' + esc([...name][0] || '') + '</i>'; };
  const label = x => '<em class="cat" style="--c:' + HUES[x.cat] + '">' + ico('c' + x.cat) + CATS[x.cat] + '</em>', dot = '<i></i>';
  // 分类里已经写明的就不再重复一遍类型
  const kindOf = x => KINDS[x.kind] === CATS[x.cat] ? '' : KINDS[x.kind];
  const get = (x, cls = 'get') => { const s = stateOf(x), b = badge(x); return b ? '<span class="' + cls + ' had">' + b + '</span>' : x.gone ? '<span class="' + cls + ' had">已停止提供</span>' : s === 'old' ? act('install|' + x.id, '更新', cls + ' new') : s ? '<span class="' + cls + ' had" data-act="none">' + ico('ok') + (s === 'on' ? '已安装' : '已停用') + '</span>' : act('install|' + x.id, '安装', cls, ' aria-label="安装 ' + esc(x.name) + '"'); };
  const main = (x, cls = 'go') => { const s = stateOf(x); return x.shelf ? act('edit|' + x.id, '发布到工坊', cls) : BADGE[x.state] ? x.state === 'pulled' ? '<span class="' + cls + ' had">已撤下</span>' : act('edit|' + x.id, '修改作品', cls) : x.gone ? '<span class="' + cls + ' had">已停止提供</span>' : s === 'old' ? act('install|' + x.id, '更新到 v' + esc(x.version), cls) : s ? '<span class="' + cls + ' had" data-act="none">' + ico('ok') + (s === 'on' ? '已安装' : '已停用') + '</span>' : act('install|' + x.id, '安装', cls); };
  const sticker = x => x.adult ? '<u>18+</u>' : !x.shelf && x.days < 4 ? '<u class="fresh">新</u>' : '';
  const good = (x, i = 0) => '<article class="good" data-key="g-' + x.id + '"' + (ui.came?.has(x.id) ? ' data-in' : '') + ' data-id="' + x.id + '" data-act="open|' + x.id + '" style="--i:' + Math.min(i, 14) + '"><button type="button" class="g-box" aria-label="' + esc(x.name + '，' + CATS[x.cat] + '，作者 ' + x.author) + '">' + box(x, 0, sticker(x)) + '</button><div class="g-tag"><b>' + esc(x.name) + '</b><small>' + esc(x.author) + '</small><p>' + (ui.order === 'downloads' && ui.v === 'browse' ? fall(short(loads(x))) : heart(short(votes(x)), voted(x.id))) + get(x) + '</p></div></article>';

  // ── 货架 ── 一格有进深的橱窗：背板、顶板、两侧和台面，盒子站在台面前沿
  const hollow = '<i class="c-k"></i><i class="c-t"></i><i class="c-l"></i><i class="c-r"></i><i class="c-b"></i>';
  const secHead = (title, note, side = '') => '<header class="sec-hd"><h3>' + title + '</h3>' + (note ? '<small>' + note + '</small>' : '') + side + '</header>';
  const shelf = (key, title, note, items, more) => !items.length ? '' : '<section class="sec" data-key="s-' + key + '">' + secHead(title, note, (more ? act(more, '查看全部' + ico('next'), 'more') : '') + '<span class="turns" data-turns="' + key + '">' + act('slide|' + key + '|-1', ico('back'), 'nudge', ' aria-label="向前"') + act('slide|' + key + '|1', ico('next'), 'nudge', ' aria-label="向后"') + '</span>') +
    '<div class="case" data-case="' + key + '" data-n="' + items.length + '">' + hollow + '<div class="track" style="--at:' + (ui.slide[key] || 0) + '">' + items.map(good).join('') + '</div></div></section>';
  // 作品多的时候先摆一部分，快翻到底了再接着摆
  const BATCH = 42, grid = items => '<div class="case wide" data-key="grid">' + hollow + '<div class="track">' + items.slice(0, ui.many).map(good).join('') + '</div></div>' + (items.length > ui.many ? '<div class="tail" data-key="tail" data-tail></div>' : '');
  const fan = (items, n) => '<span class="fan">' + items.slice(0, n).map((x, i) => '<span style="--f:' + i + '">' + flat(x) + '</span>').join('') + '</span>';

  // ── 首页 ──
  const heroes = () => shown().sort(byWeek).slice(0, 7);
  // 名字长的字号小一些，不去碰右边的盒子
  const sized = t => { const n = [...t].reduce((a, c) => a + (/[\u2e80-\uffef]/.test(c) ? 1 : .58), 0); return n <= 4 ? '' : n <= 7 ? ' data-len="m"' : n <= 12 ? ' data-len="l"' : ' data-len="x"'; };
  const say = (x, i) => '<p class="h-k">' + (weekly(x) > 0 ? '<b>本周热门</b><i></i><span>第 ' + (i + 1) + ' 名</span>' : '<b>最新上架</b><i></i><span>' + ago(x.days) + '</span>') + '</p><h2' + sized(x.name) + '>' + esc(x.name) + '</h2><p class="h-m">' + label(x) + act('maker|' + (x.who || x.author), face(x.author) + esc(x.author), 'who') + '</p><p class="h-d">' + esc(x.desc) + '</p><p class="h-n">' + heart(num(votes(x)), voted(x.id)) + fall(num(loads(x))) + '</p>' +
    '<div class="h-a">' + main(x) + act('open|' + x.id, '查看详情', 'line') + act('save|' + x.id, ico('mark'), 'line sq', ' aria-pressed="' + kept(x.id) + '" aria-label="' + (kept(x.id) ? '取消收藏' : '收藏') + '" title="' + (kept(x.id) ? '取消收藏' : '收藏') + '"') + '</div>';
  const row = (x, i, val, up) => '<li class="rk" data-act="open|' + x.id + '" data-key="rk-' + x.id + '"><i class="rk-n">' + (i + 1) + '</i><button type="button" class="rk-b" aria-label="第 ' + (i + 1) + ' 名，' + esc(x.name) + '">' + flat(x) + '</button><span class="rk-t"><b>' + esc(x.name) + '</b><small>' + CATS[x.cat] + dot + esc(x.author) + '</small></span><span class="rk-v">' + val + (up ? '<small class="' + (up > 0 ? 'up' : 'dn') + '" title="' + (up > 0 ? '上升 ' : '下降 ') + Math.abs(up) + ' 位">' + Math.abs(up) + '</small>' : '') + '</span>' + get(x) + '</li>';
  function boards() {
    if (shown().length < 5) return ''; const all = shown(), up = moved([...all].sort(byVotes), x => votes(x) - weekly(x));
    const one = (k, t, s, sort, val) => '<div class="board" data-key="b-' + k + '"><header><h4>' + t + '</h4><small>' + s + '</small>' + act('rank|' + k, '完整榜单' + ico('next'), 'more') + '</header><ol>' + [...all].sort(sort).slice(0, 5).map((x, i) => row(x, i, val(x), k === 'votes' ? up(x) : 0)).join('') + '</ol></div>';
    return '<section class="sec" data-key="boards">' + secHead('排行') + '<div class="boards">' + one('weekly', '本周热门', '7 天内新增点赞', byWeek, x => heart('+' + num(weekly(x)))) + one('votes', '点赞最多', '箭头表示 7 天内的名次变化', byVotes, x => heart(num(votes(x)))) + one('downloads', '下载最多', '累计下载次数', byLoad, x => fall(num(loads(x)))) + '</div></section>';
  }
  // 六个分类连成一条，各露出两三件货
  const aisle = () => '<nav class="aisle" data-key="aisle" aria-label="作品分类">' + CATS.slice(1).map((t, i) => { const l = shown().filter(x => x.cat === i + 1).sort(byWeek); return '<button type="button" class="bay" data-act="cat|' + (i + 1) + '" style="--c:' + HUES[i + 1] + ';--i:' + i + '">' + ico('c' + (i + 1)) + '<b>' + t + '</b><small>' + (l.length ? l.length + ' 件' : INSIDE[i + 1]) + '</small>' + (l.length ? fan(l, 3) : '') + '</button>'; }).join('') + '</nav>';
  function makers() { const m = new Map(); for (const x of shown()) m.set(x.who, [...m.get(x.who) || [], x]); if (m.size < 3) return ''; const l = [...m].map(([k, w]) => ({ k, n: w[0].author, w, v: w.reduce((a, x) => a + votes(x), 0) })).sort((a, b) => b.v - a.v || b.w.length - a.w.length).slice(0, 6); return '<section class="sec" data-key="makers">' + secHead('作者', '按作品获得的点赞排列') + '<div class="makers">' + l.map(a => '<button type="button" class="maker" data-key="m-' + esc(a.k) + '" data-act="maker|' + esc(a.k) + '">' + face(a.n, 'big') + '<b>' + esc(a.n) + '</b><small>' + a.w.length + ' 件作品</small>' + heart(short(a.v)) + '</button>').join('') + '</div></section>'; }
  // 和一件作品有多近：标签相同的多算，分类相同的少算
  const kin = (x, l) => { const tags = new Set(String(x.keywords || '').split(/\s+/)); return l.filter(y => y.id !== x.id).map(y => [String(y.keywords || '').split(/\s+/).filter(k => tags.has(k)).length * 2 + Number(y.cat === x.cat), y]).filter(y => y[0]); };
  function match() { const on = Object.keys(heminiWorks.items()).map(find).filter(Boolean), m = new Map(), l = shown().filter(x => !had(x.id)); for (const x of on) for (const [n, y] of kin(x, l)) m.set(y, (m.get(y) || 0) + n); return [...m].sort((a, b) => b[1] - a[1] || byVotes(a[0], b[0])).slice(0, 12).map(x => x[0]); }
  const wire = () => net === 'off' ? '<p class="wire" data-key="wire" role="status"><i></i>' + (wares.length ? '无法连接创意工坊，当前显示上次加载的内容。' : '无法连接创意工坊。') + act('again', '重新连接', 'txt') + '</p>' : '';
  // 还没有作品：台子上立一只空的玻璃盒，说清楚这里放什么、怎么放
  const ghost = () => '<div class="plinth" data-island>' + rimOf('bk') + '<div class="tilt">' + plate + '<span class="box ghost" aria-hidden="true"><span class="b3"><span class="b-f"><svg viewBox="0 0 100 133"><path d="M50 40 72 62 50 94 28 62Z M50 40 46 64 50 94 M46 64 28 62 M46 64 72 62"/></svg></span><span class="b-l"></span><span class="b-r"></span><span class="b-t"></span></span></span></div>' + rimOf('fr') + '</div>';
  const bare = (key, inside) => '<section class="hero open" data-key="hero-' + key + '"><div class="h-say">' + inside + '</div>' + ghost() + '</section>';
  const opening = () => bare('open', '<p class="h-k"><b>创意工坊</b><i></i><span>现已开放</span></p><h2 data-len="m">发布第一件作品</h2><p class="h-d">这里展示玩家制作的角色卡、世界书、文风玩法、界面美化和功能插件，安装后即可在酒馆中使用。</p><div class="h-a">' + act('write', '发布作品', 'go') + act('cli', '使用命令行', 'line') + '</div>') +
    '<section class="sec steps" data-key="steps"><ol>' + [['放入文件', '拖入酒馆导出的文件，自动识别类型。'], ['自动检查', '检查代码是否安全，通常几秒内完成。'], ['立即上架', '通过检查后，其他玩家即可浏览和安装。']].map(([t, p], i) => '<li><i>' + (i + 1) + '</i><b>' + t + '</b><p>' + p + '</p></li>').join('') + '</ol></section>';
  function home(part) {
    if (!shown().length) return wire() + (net === 'load' || net === 'idle' ? bare('wait', '<h2 class="dim" data-len="m">正在读取作品</h2>') : net === 'off' && !wares.length ? bare('off', '<h2 data-len="m">无法连接创意工坊</h2><p class="h-d">请检查网络后重试。已安装的作品不受影响。</p><div class="h-a">' + act('again', '重新连接', 'go') + '</div>') : opening());
    const top = wire() + '<section class="hero" data-key="hero"><div class="h-say" data-key="say" data-island></div><div class="stand" data-key="stand" data-island></div></section>' + aisle() + shelf('new', '最新上架', '', shown().sort(byDay).slice(0, 12), 'order|recent'); if (part) return top;
    return top + boards() + shelf('match', '搭配使用', '根据已安装的作品挑选', match()) + makers() + '<section class="sec join" data-key="join"><div><h3>发布作品</h3><p>角色卡、世界书、预设、主题和脚本都可以直接放进来，自动识别类型。</p></div>' + act('cli', '使用命令行', 'line') + act('write', '前往发布', 'go') + '</section>';
  }

  // ── 分类、搜索、作者、收藏 ── 都是一整面货架
  const EMPTY = { saved: ['还没有收藏', '点击作品详情页的「收藏」按钮即可收藏。', '浏览作品', 'home|', 'mark'], installed: ['还没有安装作品', '安装后可在这里启用、停用或更新。', '浏览作品', 'home|', 'box'], own: ['还没有发布作品', '酒馆导出的文件可以直接放进来，自动识别类型。', '前往发布', 'write', 'pen'] };
  const none = (t, p, b, cmd, i) => '<div class="none" data-key="none">' + ico(i) + '<h3>' + t + '</h3><p>' + p + '</p>' + act(cmd, b, 'line') + '</div>';
  const head = (t, s = '', side = '', lead = '') => '<header class="pg-hd" data-key="hd">' + lead + '<div><h2 tabindex="-1">' + t + '</h2>' + (s ? '<p>' + s + '</p>' : '') + '</div>' + side + '</header>';
  const tab = (cmd, on, inside, off) => act(cmd, inside, '', ' aria-pressed="' + on + '"' + (off ? ' disabled' : ''));
  const chips = now => '<div class="cats" role="group" aria-label="作品分类" data-key="cats">' + CATS.map((t, i) => { const n = list({ ...ui, cat: i, kind: '' }).length; return tab('cat|' + i, now === i, (i ? ico('c' + i) : '') + t + '<small>' + n + '</small>', !n && now !== i); }).join('') + '</div>';
  // 一类里有好几种东西时，才多出一行细分；只列真的有货的
  function fine() { if (!ui.cat) return ''; const m = new Map(); for (const x of list({ ...ui, kind: '' })) m.set(x.kind, (m.get(x.kind) || 0) + 1); if (m.size < 2 && !ui.kind) return ''; return '<div class="fine" role="group" aria-label="细分类型" data-key="fine">' + [['', '全部'], ...Object.keys(KINDS).filter(k => m.has(k)).map(k => [k, KINDS[k]])].map(([k, t]) => tab('kind|' + k, (ui.kind || '') === k, t + (k ? '<small>' + m.get(k) + '</small>' : ''))).join('') + '</div>'; }
  const order = () => '<label class="order"><span>' + ORDERS[ui.order] + '</span>' + ico('sort') + '<select aria-label="排序方式">' + Object.entries(ORDERS).map(([k, t]) => '<option value="' + k + '"' + (ui.order === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>';
  function browse() {
    const items = list(), who = ui.maker && (shown().find(x => x.who === ui.maker)?.author || ''), saved = ui.v === 'saved', t = ui.term ? '搜索“' + esc(ui.term) + '”' : ui.maker ? esc(who) : saved ? '收藏' : ui.cat ? CATS[ui.cat] : '全部作品', all = ui.maker ? list({ ...ui, cat: 0, kind: '', term: '' }) : null;
    const s = all ? all.length + ' 件作品，共获得 ' + num(all.reduce((a, x) => a + votes(x), 0)) + ' 个赞' : items.length + ' 件作品', plain = !ui.term && !ui.maker;
    const addonHint = ui.addon && ui.cat === heminiAssets.category('script') && plain && !ui.kind
      ? shut.some(x => x.id === heminiAddon.workId) ? 'Hemini破限暂时下架，当前无法下载'
        : net === 'load' || net === 'idle' ? '正在查找 Hemini破限…' : '当前目录未找到 Hemini破限，可稍后刷新查看'
      : s;
    return wire() + (ui.maker ? '<div class="crumb" data-key="crumb">' + act('back', ico('back') + '返回', 'bk') + '</div>' : '') + head(t, addonHint, saved && !items.length && !ui.term && !ui.cat ? '' : order(), ui.maker && !ui.term ? face(who, 'huge') : '') + (saved && !data.saved.length ? '' : chips(ui.cat) + fine()) +
      (items.length ? grid(items) + (ui.cat && ui.v === 'browse' && plain && items.length < 12 ? shelf('more', '其他分类的热门作品', '', shown().filter(x => x.cat !== ui.cat).sort(byWeek).slice(0, 12)) : '') : ui.v === 'browse' && ui.cat && plain ? none('该分类暂无作品', '发布后会显示在这里。', '发布作品', 'write', 'c' + ui.cat) : ui.term || ui.cat ? none('没有匹配的作品', '可以更换关键词，或清除筛选条件。', '清除筛选', 'clear', 'find') : saved ? none(...EMPTY.saved) : none('暂无作品', '发布后会显示在这里。', '前往发布', 'write', 'pen'));
  }
  function rank() {
    const k = ui.order, l = shown().sort(SORT[k]).slice(0, 20), up = k === 'votes' ? moved(shown().sort(byVotes), x => votes(x) - weekly(x)) : null, val = x => k === 'downloads' ? fall(num(loads(x))) : k === 'recent' ? '<span class="n">' + ago(x.days) + '</span>' : heart((k === 'weekly' ? '+' : '') + num(k === 'weekly' ? weekly(x) : votes(x)));
    if (!l.length) return wire() + head('排行') + none('暂无作品', '有作品发布后，这里会显示排名。', '前往发布', 'write', 'pen');
    return wire() + head('排行', { weekly: '7 天内新增点赞', votes: '累计点赞，箭头表示 7 天内的名次变化', downloads: '累计下载次数', recent: '按上架时间排列' }[k]) + '<div class="cats" role="group" aria-label="榜单" data-key="cats">' + ['weekly', 'votes', 'downloads', 'recent'].map(o => tab('rank|' + o, k === o, ORDERS[o])).join('') + '</div>' +
      '<div class="podium" data-key="podium">' + [1, 0, 2].map(i => { const x = l[i]; return x ? '<div class="pod p' + (i + 1) + '" data-key="pd-' + i + '" data-id="' + x.id + '" data-act="open|' + x.id + '"><button type="button" class="g-box" aria-label="第 ' + (i + 1) + ' 名，' + esc(x.name) + '">' + box(x) + '</button><div><i>' + (i + 1) + '</i><span><b>' + esc(x.name) + '</b><small>' + esc(x.author) + '</small></span>' + val(x) + '</div></div>' : ''; }).join('') + '</div>' + (l.length > 3 ? '<ol class="rows" data-key="rows">' + l.slice(3).map((x, i) => row(x, i + 3, val(x), up?.(x))).join('') + '</ol>' : '');
  }

  // ── 已安装 ── 和别的作品改了同一条时，说清楚现在以谁为准
  const NATIVE = ['card', 'quick', 'persona', 'template', 'sampler'], LAYER = ['patch', 'panel', 'theme', 'background', 'pack'];
  function clash(id) { try { const l = heminiWorkLayer.entries().filter(e => e.others.length && (e.owner === id || e.others.includes(id))); if (!l.length) return null; const lose = l.filter(e => e.owner !== id), who = [...new Set((lose.length ? lose.map(e => e.owner) : l.flatMap(e => e.others)))].map(i => heminiWorks.get(i)?.name).filter(Boolean); return who.length ? { lose: lose.length, n: l.length, who: '「' + who.slice(0, 2).join('」「') + '」' + (who.length > 2 ? '等 ' + who.length + ' 件' : '') } : null; } catch { return null; } }
  const clashText = c => c.lose ? '有 ' + c.lose + ' 条修改与' + c.who + '重复，目前以对方为准。' : '有 ' + c.n + ' 条修改与' + c.who + '重复，目前以本作品为准。';
  function installed() {
    const l = list({ ...ui, order: 'votes' }), n = l.filter(x => stateOf(x) === 'old').length;
    // 同一次浏览中保持行位置，更新完成和清单迟到都不把另一件作品移到光标下。
    ui.keptOrder ||= new Map([...installedAll()].sort((a,b) => (stateOf(b) === 'old') - (stateOf(a) === 'old') || byVotes(a,b)).map((x,i)=>[x.id,i]));
    l.sort((a,b) => (ui.keptOrder.get(a.id) ?? Infinity) - (ui.keptOrder.get(b.id) ?? Infinity)); if (!l.length) return head('已安装') + (ui.term ? none('没有匹配的作品', '可以更换关键词，或清除筛选条件。', '清除筛选', 'clear', 'find') : none(...EMPTY.installed));
    return head('已安装', l.length + ' 件作品' + (n ? '，' + n + ' 件可更新' : ''), n > 1 ? act('renew', '全部更新', 'go') : '') + '<ul class="kept" data-key="kept">' + l.map(x => {
      const s = had(x.id), old = stateOf(x) === 'old', c = s.enabled && LAYER.includes(s.kind) ? clash(x.id) : null, why = s.loadError ? s.loadError : s.requires?.length && heminiWorks.missing(s.id,s.requires) ? '前置作品未就绪，打开详情查看' : s.pulled ? '已撤下：' + s.pulled : c?.lose ? clashText(c) : x.gone ? '已停止提供，可继续使用' : '';
      return '<li data-key="k-' + x.id + '" data-id="' + x.id + '" data-act="open|' + x.id + '"' + (s.enabled ? '' : ' class="off"') + '><button type="button" class="rk-b" aria-label="' + esc(x.name) + '">' + flat(x) + '</button><span class="rk-t"><b>' + esc(x.name) + '</b><small>' + CATS[x.cat] + (kindOf(x) ? dot + kindOf(x) : '') + dot + esc(x.author) + '</small>' + (why ? '<small class="why">' + esc(why) + '</small>' : '') + '</span><span class="k-v" data-key="version-' + x.id + '">v' + esc(s.version) + '<small>' + (old ? '可更新到 v' + esc(x.version) : x.gone ? '' : '最新版本') + '</small></span>' + (old ? act('install|' + x.id, '更新', 'get new', ' data-key="update-' + x.id + '" aria-label="更新「' + esc(x.name) + '」" title="更新「' + esc(x.name) + '」到 v' + esc(x.version) + '"') : c?.lose ? act('prefer|' + x.id, '优先使用', 'get') : '') + act('uninstall|' + x.id, '卸载', 'txt') + (NATIVE.includes(s.kind) ? '<small class="k-in">已导入</small>' : flip('toggle|' + x.id, s.enabled, '启用 ' + esc(x.name))) + '</li>';
    }).join('') + '</ul>' + (ui.term ? '' : shelf('match', '搭配使用', '根据已安装的作品挑选', match()));
  }
  function own() { const l = ownAll(), d = drafts.new; return wire() + head('我的作品', l.length ? l.length + ' 件作品，共获得 ' + num(l.reduce((a, x) => a + votes(x), 0)) + ' 个赞' : '', act('write', d ? '继续编辑' : '发布作品', 'go')) + (l.length ? grid(list()) : none(...EMPTY.own)); }

  // ── 作品详情 ── 上面是盒子和介绍，中间一排截图，下面是内容和评价；右边一直留着安装
  const PLACE = { patch: '安装后替换对应的预设条目，停用即恢复', text: '生成回复时附加，不改动预设', card: '导入到角色列表，卸载后保留角色和聊天记录', world: '新建世界书并全局启用', theme: '覆盖酒馆的配色，停用即恢复', css: '应用到酒馆界面，停用即恢复', background: '替换聊天背景，停用即恢复', regex: '加入酒馆的全局正则', script: '加入酒馆助手的全局脚本', panel: '在 Hemini 设置中增加开关', quick: '新建快速回复组，在酒馆「快速回复」中启用', kit: '加入 Hemini 的「我的方案」', pack: '各项内容分别安装到对应位置', persona: '新增用户人设，不影响当前人设', template: '存为高级格式模板，在酒馆中选用', sampler: '存为文本补全预设，在酒馆中选用' };
  const paras = t => String(t || '').split(/\n+/).filter(l => l.trim()).map(p => '<p>' + esc(p) + '</p>').join('');
  const pane = (key, title, note, body, side = '') => '<section class="sheet" data-key="' + key + '"><header class="sh-hd"><h3>' + title + '</h3>' + (note ? '<small>' + note + '</small>' : '') + side + '</header>' + body + '</section>';
  const aboutText = text => String(text).split(/\n+/).filter(p=>p.trim()).map(p=>{
    const link=p.trim();
    return /^https:\/\/discord\.com\/channels\/\d+\/\d+\/(?:threads\/)?\d+$/.test(link)
      ? '<p><a class="thread-link" href="'+link+'" target="_blank" rel="noopener noreferrer">打开 Discord 原帖 ↗</a></p>' : '<p>'+esc(p)+'</p>';
  }).join('');
  function requiredItem(id, edit = '') {
    const x = find(id), it = had(id);
    const hidden = x?.adult && !(data.adultAsked && data.adult);
    const available = x && !hidden && !x.gone && !BADGE[x.state];
    const name = hidden ? '成人向作品' : x?.name || id;
    const issue = !edit && heminiWorks.missing('',[id]);
    const nested = issue && issue.id !== id;
    const status = edit ? '' : !issue ? '已启用' : nested ? '缺少其他前置' : !x && net !== 'ok' ? '清单未加载' : !x || x.gone && !it ? '已下架' : hidden ? '在设置中显示成人向作品' : issue.why;
    const author = x && !hidden ? x.author : '';
    const label = available && !edit ? act('open|'+id,esc(name),'req-name') : '<b>'+esc(name)+'</b>';
    let action = '';
    if (edit) action = act('req-'+edit+'|'+id,edit==='add'?'添加':'移除',edit==='add'?'line':'txt',' aria-label="'+(edit==='add'?'添加':'移除')+'「'+esc(name)+'」"');
    else if (issue && !hidden && !it?.pulled) {
      if (nested && available) action = act('open|'+id,'查看','line');
      else if ((!it || it.loadError) && available) action = act('install|'+id,it?'重装':'安装','line');
      else if (it && !it.enabled && !it.loadError) action = act('toggle|'+id,'启用','line');
    }
    return '<div class="req-row" data-key="dep-'+edit+id+'"><div>'+label+'<small>'+esc([author,status].filter(Boolean).join(' · '))+'</small></div>'+action+'</div>';
  }
  function requirementsView(refs, key = 'requirements', title = '前置作品') {
    const ids = requirements(refs);
    if (!ids.length) return '';
    const active = ids.filter(id=>!heminiWorks.missing('',[id])).length;
    return pane(key,title,active+' / '+ids.length+' 已启用',ids.map(id=>requiredItem(id)).join(''));
  }
  function requirementsEditor(d) {
    const ids = requirements(d.requires), query = (ui.reqSearch||'').trim().toLowerCase();
    const matches = query && ids.length<12 ? shown().filter(x=>x.id!==d.id && !ids.includes(x.id) && [x.name,x.author,x.id].some(t=>t?.toLowerCase().includes(query))).slice(0,6) : [];
    const search = ids.length>=12 ? '' : '<label class="field req-search"><input data-key="req-search" type="search" name="findRequired" aria-label="搜索前置作品" placeholder="搜索作品名、作者或作品编号" maxlength="64" value="'+esc(ui.reqSearch||'')+'"></label>';
    const results = !search || !query ? '' : matches.length ? matches.map(x=>requiredItem(x.id,'add')).join('') : '<p class="req-hint">'+(net==='off'?'工坊暂时无法连接。':'没有找到可添加的作品。')+'</p>';
    return pane('requires-edit','前置作品',ids.length+' / 12','<p class="req-hint">可选。玩家需要先安装并启用这些作品。</p>'+ids.map(id=>requiredItem(id,'remove')).join('')+search+results);
  }
  const trial = b => pane('trial', '试读', '', '<div class="d-text" data-key="text">' + paras(ui.side === 'before' && b.before ? b.before : b.sample) + '</div>', b.before ? '<div class="d-sw" role="radiogroup" aria-label="对比">' + [['before', '原文'], ['after', '启用后']].map(([k, t]) => act('view|' + k, t, '', ' role="radio" aria-checked="' + (ui.side === k) + '"')).join('') + '</div>' : '');
  // 装之前看得到它会做什么：由后台检查代码后列出来，不是作者自己写的
  const capList = l => '<ul class="caps">' + l.map(c => '<li class="' + (CAPS[c.id]?.[1] || '') + '">' + esc(CAPS[c.id]?.[0] || c.id) + (c.hosts?.length ? '<small>' + esc(c.hosts.join('、') + (c.more ? '等 ' + (c.hosts.length + c.more) + ' 个网站' : '')) + '</small>' : '') + '</li>').join('') + '</ul>';
  // 角色卡会新建角色、条目会改条目，这类本来就写在“安装位置”里的不重复列
  const PLAIN = ['character', 'entries', 'panel', 'persona', 'template'];
  const powers = x => { const l = (x.caps || []).filter(c => !PLAIN.includes(c.id)); if (!/^(script|pack|regex)$/.test(x.kind) && !l.length) return ''; return '<h5>权限</h5>' + (l.length ? capList(l) : '<p class="dim">不访问网络、聊天内容和设置。</p>'); };
  // 没通过检查：第几行、为什么、怎么改
  function verdict(x) {
    const r = x.report?.next || x.report; if (!r || x.shelf) return ''; if (x.state === 'pulled') return '<section class="held" data-key="held"><h4>作品已被撤下</h4><p>原因：' + esc(r.pulled || '违反使用条例') + '</p></section>'; if (x.state === 'wait') return '<section class="held soft" data-key="held"><h4>正在检查</h4><p>检查完成后将自动上架，无需其他操作。</p></section>'; if (!r.stops?.length) return '';
    return '<section class="held" data-key="held"><h4>' + (x.report?.next ? '新版本未通过检查，v' + esc(x.version) + ' 仍正常提供' : '未通过检查') + '</h4><ol>' + r.stops.map(p => '<li><b>' + (p.line ? (p.where && !/^(脚本|内容)$/.test(p.where) ? esc(p.where) + '，' : '') + '第 ' + p.line + ' 行' : esc(p.where || '内容')) + '</b><p>' + esc(p.why) + '</p>' + (p.code ? '<code>' + esc(p.code) + '</code>' : '') + (p.how ? '<small>' + esc(p.how) + '</small>' : '') + '</li>').join('') + '</ol>' + (r.more ? '<p>另有 ' + (r.more | 0) + ' 处未列出，请一并检查。</p>' : '') +
      (r.appeal ? '<form class="plea" data-key="plea"><input name="plea" maxlength="300" placeholder="如为误判，请说明这段代码的用途" aria-label="说明用途">' + act('plea|' + x.id, '申请复核', 'line') + '</form>' : '') + '</section>';
  }
  function buy(x, b) {
    const s = had(x.id), st = stateOf(x), own = mine(x), live = !x.shelf && x.state === 'live' && !x.gone, c = s?.enabled && LAYER.includes(s.kind) ? clash(x.id) : null;
    const facts = [['类型', KINDS[x.kind]], ['版本', 'v' + x.version], ['更新', ago(x.days)], ...(live ? [['安装', num(loads(x)) + ' 次']] : [])];
    const notes = (s?.loadError ? '<p class="say bad" role="alert">' + esc(s.loadError) + '</p>' + (!x.gone ? act('install|' + x.id, '重新安装', 'line wide') : '') : '') + (c ? '<div class="say"><p>' + esc(clashText(c)) + '</p>' + (c.lose ? act('prefer|' + x.id, '优先使用本作品', 'txt amber') : '') + '</div>' : '') + (s?.imports ? '<p class="say">已导入「' + Object.values(s.imports).map(q => esc(q.name)).join('」「') + '」，卸载作品后仍会保留。</p>' : '');
    const ends = (st ? act('uninstall|' + x.id, '卸载', 'txt') : '') + (s?.previous ? act('roll|' + x.id, '恢复到 v' + esc(s.previous), 'txt') : '') + (own && x.state !== 'pulled' ? act('edit|' + x.id, '编辑', 'txt') : '') + (own ? act('export|' + x.id, '导出', 'txt') : '') + (own && x.state !== 'pulled' ? act('remove|' + x.id, '删除', 'txt grave') : '') + (live && !own ? act('report|' + x.id, '举报', 'txt') : '');
    return '<div class="buy">' + main(x) + (x.shelf && (!st || st === 'old') ? act('install|' + x.id, st === 'old' ? '更新到 v' + esc(x.version) : '在本机安装', 'line wide') : '') + (live ? '<div class="b-two">' + act('like|' + x.id, ico('heart') + num(votes(x)), 'line', ' aria-pressed="' + voted(x.id) + '" aria-label="点赞，共 ' + votes(x) + '"') + act('save|' + x.id, ico('mark') + (kept(x.id) ? '已收藏' : '收藏'), 'line', ' aria-pressed="' + kept(x.id) + '"') + '</div>' : '') +
      (st && !s.pulled && !NATIVE.includes(s.kind) ? '<div class="b-on"><span>启用</span>' + flip('toggle|' + x.id, s.enabled, '启用') + '</div>' : '') + notes + '<p class="where">' + ico('box') + PLACE[x.kind] + '</p><dl>' + facts.map(([a, v]) => '<div><dt>' + a + '</dt><dd>' + esc(v) + '</dd></div>').join('') + '</dl>' + powers(x) + (ends ? '<div class="b-end">' + ends + '</div>' : '') + '</div>';
  }
  function work(x) {
    const own = mine(x), b = x.shelf ? x : info.get(x.id), talks = b?.talk || [], by = x.shelf ? [] : shown().filter(y => y.who === x.who && y.id !== x.id).sort(byVotes), near = kin(x, shown().filter(y => y.who !== x.who)).sort((a, c) => c[0] - a[0] || byVotes(a[1], c[1])).slice(0, 10).map(y => y[1]), live = !x.shelf && x.state === 'live' && !x.gone, meId = heminiCloud.me.id;
    const extraNeeds = ui.needs?.length && JSON.stringify(ui.needs)!==JSON.stringify(b?.requires||[]) ? requirementsView(ui.needs,'current-needs','此版本所需的前置作品') : '';
    const tags = String(x.keywords || '').split(/\s+/).filter(k => k && !CATS.includes(k)).slice(0, 6);
    const talk = live ? pane('talks', '评价', talks.length ? talks.length + ' 条' : '', '<div class="talk-as" data-key="talk-as">' + face(signed()) + '<span>以「' + esc(signed()) + '」发表</span></div><form class="speak" data-key="speak"><input name="speak" maxlength="300" placeholder="写下使用感受" aria-label="写评价">' + act('speak|' + x.id, '发表', 'line') + '</form><ul class="talk" data-key="talk">' + talks.map(t => '<li data-key="t-' + esc(t.id) + '">' + face(t.name) + '<div><b>' + esc(t.name) + (t.by === x.who ? '<u>作者</u>' : '') + '</b><p>' + esc(t.text) + '</p></div>' + (t.by === meId || own ? act('hush|' + x.id + '|' + t.id, '删除', 'txt') : '') + '</li>').join('') + '</ul>') : '';
    return wire() + '<div class="crumb" data-key="crumb">' + act('back', ico('back') + '返回', 'bk') + '</div><section class="work" data-key="w-' + x.id + '"><div class="w-main" data-key="wmain"><div class="w-top" data-key="wtop">' + podium3(b ? { ...x, about: b.about, parts: b.parts } : x, x.name + ' 的包装，左右方向键可旋转') +
      '<div class="w-m" data-key="wm"><h2 tabindex="-1">' + esc(x.name) + (x.adult ? '<u>18+</u>' : '') + '</h2><p class="h-m">' + label(x) + (x.shelf ? '<span class="who">' + face(x.author) + esc(x.author) + '</span>' : act('maker|' + x.who, face(x.author) + esc(x.author), 'who')) + '</p>' + verdict(x) + '<p class="w-say">' + esc(x.desc) + '</p>' + (b?.about ? '<div class="w-ab">' + aboutText(b.about) + '</div>' : '') + (tags.length ? '<p class="tags">' + tags.map(k => act('tag|' + k, esc(k))).join('') + '</p>' : '') + '</div></div>' +
      extraNeeds + (b ? requirementsView(b.requires) + gallery.show(b.shots) + (b.sample ? trial(b) : '') + look.show(x, b) + (b.change ? pane('log', '更新记录', 'v' + esc(x.version), '<p class="d-log">' + esc(b.change) + '</p>') : '') : ui.lost === x.id ? '<section class="sheet" data-key="lost"><p class="say bad">' + esc(ui.lostWhy) + '</p>' + act('reload|' + x.id, '重试', 'line') + '</section>' : '<section class="sheet d-wait" data-key="wait" role="status"><i></i><i></i><i></i><span>正在读取作品内容</span></section>') + talk + '</div>' +
      '<aside class="w-r" data-key="wr">' + buy(x, b) + (by.length ? '<div class="same"><h5>同作者的作品</h5><ul>' + by.slice(0, 4).map(y => '<li data-act="open|' + y.id + '" data-id="' + y.id + '"><button type="button" class="rk-b" aria-label="' + esc(y.name) + '">' + flat(y) + '</button><span class="rk-t"><b>' + esc(y.name) + '</b><small>' + CATS[y.cat] + '</small></span></li>').join('') + '</ul></div>' : '') + '</aside></section>' + shelf('near', '相近的作品', '', near);
  }

  // ── 设置 ── 账号是可选的，放在最上面，但说清楚不注册也能用
  const line_ = (t, s, c, key = '') => '<div class="pref"' + (key ? ' data-key="' + key + '"' : '') + '><div><b>' + t + '</b><small>' + s + '</small></div>' + c + '</div>';
  const when = t => { if (!t) return '尚未同步'; const m = Math.floor((Date.now() - t) / 60000); return '上次同步：' + (m < 1 ? '刚刚' : m < 60 ? m + ' 分钟前' : m < 1440 ? Math.floor(m / 60) + ' 小时前' : Math.floor(m / 1440) + ' 天前'); };
  const ACCT = {
    signup: ['注册账号', '注册', [['login', '账号名', '2 到 20 个字符', 'username', 20], ['pass', '密码', '至少 8 位', 'new-password', 60], ['again', '再次输入密码', '', 'new-password', 60]]],
    login: ['登录', '登录', [['login', '账号名', '', 'username', 20], ['pass', '密码', '', 'current-password', 60]]],
    rescue: ['重设密码', '重设密码', [['login', '账号名', '', 'username', 20], ['code', '恢复码', '注册时获得，形如 abcd-efgh-jkmn-pqrs', 'off', 24], ['pass', '新密码', '至少 8 位', 'new-password', 60]]],
    repass: ['修改密码', '修改密码', [['old', '当前密码', '', 'current-password', 60], ['pass', '新密码', '至少 8 位', 'new-password', 60]]]
  };
  function account() {
    const me = heminiCloud.me, k = ui.acct, f = ACCT[k];
    if (ui.code ||= data.rescue || '') return '<section class="acct" data-key="acct-code"><h3>请保存恢复码</h3><p>忘记密码时，可使用恢复码重设密码。恢复码只显示这一次。</p><div class="code"><b>' + esc(ui.code) + '</b>' + act('copy|' + ui.code, '复制', 'line') + '</div><div class="a-go">' + act('acct|coded', '我已保存', 'go') + '</div></section>';
    if (f) return '<form class="acct" data-key="acct-' + k + '" data-form="' + k + '"><h3>' + f[0] + '</h3>' + (k === 'signup' ? '<p>未填写作者名称时，评价和作品默认使用账号名前 12 个字。</p>' : '') + f[2].map(([n, t, h, a, m]) => '<label class="field"><span>' + t + '</span><input name="' + n + '" type="' + (/pass|old|again/.test(n) ? 'password' : 'text') + '" maxlength="' + m + '" placeholder="' + h + '" autocomplete="' + a + '" autocapitalize="off" spellcheck="false" value="' + esc(ui.acctHeld?.[n] || '') + '"' + (ui.acctBad === n ? ' aria-invalid="true"' : '') + '></label>').join('') + '<p class="bad" role="alert"' + (ui.acctWhy ? '' : ' hidden') + '>' + esc(ui.acctWhy || '') + '</p><div class="a-go">' + act('acctgo|' + k, ui.acctBusy ? '请稍候' : f[1], 'go', ui.acctBusy ? ' disabled' : '') + act('acct|', '取消', 'line') + (k === 'login' ? act('acct|rescue', '忘记密码', 'txt') : '') + '</div></form>';
    if (me.login) return '<section class="acct on" data-key="acct-on">' + face(signed(), 'big') + '<div><b>' + esc(me.login) + '</b><small>' + (ui.syncing ? '正在同步' : when(me.synced)) + '</small></div>' + act('sync', '立即同步', 'line', ui.syncing ? ' disabled' : '') + act('acct|repass', '修改密码', 'txt') + act('signout', '退出登录', 'txt') + act('erase', '注销账号', 'txt grave') + '</section>';
    return '<section class="acct" data-key="acct-off"><h3>账号<small>可选</small></h3><p>登录后，预设方案、收藏和安装记录可在多台设备之间同步。不登录也可以使用全部功能。</p><div class="a-go">' + act('acct|signup', '注册账号', 'go') + act('acct|login', '登录', 'line') + '</div></section>';
  }
  const prefs = () => wire() + head('设置') + '<div class="prefs" data-key="prefs">' + account() + line_('作者名称', '显示在作品和评价旁边，最多 12 个字。', '<input class="p-in" name="author" maxlength="12" value="' + esc(signed() === '旅人' ? '' : signed()) + '" placeholder="旅人" aria-label="作者名称">') + line_('显示成人向作品', '仅限年满 18 周岁，且所在地区允许浏览此类内容的用户开启。', flip('adult', data.adult, '显示成人向作品')) + line_('使用条例', '适用范围、发布规则与数据说明。', act('terms', '查看', 'line')) + line_('命令行发布', '使用命令行或 AI 助手发布作品。', act('cli', '查看', 'line')) + line_('发布引导', '介绍发布作品的步骤。', act('tour', '查看', 'line')) + '</div>';
