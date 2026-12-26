// ── 创意工坊 ── 浮城里的一条拱廊街，进门是展台，往下是一层层货架。
// 每件作品是一只有厚度的盒子：正面是作者自己的封面，上沿一条色带写分类，书脊写名字，背面写说明。
// 点一下，盒子从货架上飞到跟前，可以转着看；装上，它就缩进左边“已安装”那颗圆钮里。
// 作品、评价、点赞、下载量来自线上工坊（cloud.js）；装上以后落到酒馆的哪里，见 works.js。
// 用命令行只发到本机的、还没发布的，存在酒馆的用户文件夹里，只有自己看得见，随时可以发布出去。
const heminiShop = (() => {
  const OLD = 'hemini-workshop-local-preview-v1';
  const STREET = /* @shop-street */{}, TERMS = /* @shop-terms */{}, { cats: CATS, hues: HUES, kinds: KINDS, inside: INSIDE, caps: CAPS } = /* @shop-works */{ cats: [], hues: [], kinds: {}, inside: [], caps: {} };
  const RAIL = [['home', '发现', 'home'], ['rank', '排行', 'rank'], ['saved', '收藏', 'mark'], ['installed', '已安装', 'box'], ['own', '我的作品', 'pen'], ['settings', '设置', 'gear']];
  const ORDERS = { votes: '点赞最多', weekly: '本周热门', recent: '最新上架', downloads: '下载最多' };
  const LINE = {
    home: 'M4 13 7 4H25L28 13 M4 13C4 17.4 10 17.4 10 13C10 17.4 16 17.4 16 13C16 17.4 22 17.4 22 13C22 17.4 28 17.4 28 13 M6 17.5V28H26V17.5 M13 28V21.5H19V28', rank: 'M4 28V17H11.5V28 M11.5 28V7H20.5V28 M20.5 28V13H28V28 M2 28H30', mark: 'M7 4H25V29L16 23 7 29Z', box: 'M4 9H28V28H4Z M2 4H30V9H2Z M12 14H20', pen: 'M6 26 8 19 22 5 27 10 13 24Z M18 9 23 14 M4 29H28',
    gear: 'M16 11A5 5 0 1 0 16.01 11 M16 3V7 M16 25V29 M3 16H7 M25 16H29 M6.8 6.8 9.6 9.6 M22.4 22.4 25.2 25.2 M6.8 25.2 9.6 22.4 M22.4 9.6 25.2 6.8', heart: 'M16 27C10 22 4 17 4 11A6 6 0 0 1 16 9A6 6 0 0 1 28 11C28 17 22 22 16 27Z', down: 'M16 4V20 M9 13 16 20 23 13 M5 27H27', find: 'M23 14A9 9 0 1 1 5 14A9 9 0 1 1 23 14 M21 21L29 29', ok: 'M6 16 13 23 26 9',
    sort: 'M7 12 16 21 25 12', up: 'M16 28V12 M9 19 16 12 23 19 M5 5H27', back: 'M20 6 10 16 20 26', next: 'M12 6 22 16 12 26', chat: 'M4 6H28V22H15L8 28V22H4Z', all: 'M5 5H13V13H5Z M19 5H27V13H19Z M5 19H13V27H5Z M19 19H27V27H19Z',
    c1: 'M27 4C18 8 12 13 10 18C7.6 19 5.6 22 6 27C11 27.4 14 25.6 15 23C20 21 24.6 13 27 4Z M10 18 15 23', c2: 'M4 8H20 M4 15H14 M4 22H11 M23 11 25.2 17.8 32 20 25.2 22.2 23 29 20.8 22.2 14 20 20.8 17.8Z', c3: 'M16 3A13 13 0 1 1 15.99 3 M21.6 10.4 18.4 18.4 10.4 21.6 13.6 13.6Z', c4: 'M4 5H28V27H4Z M4 11H28 M9 16.5H18 M9 21.5H15 M23 16.5V21.5', c5: 'M5 12H11.5C9.4 6 18.6 6 16.5 12H23V17.5C29 15.4 29 24.6 23 22.5V28H5Z', c6: 'M3 11 16 4 29 11 16 18Z M3 17 16 24 29 17 M3 22.5 16 29.5 29 22.5',
  };
  const ico = n => '<svg class="glyph" viewBox="0 0 32 32" aria-hidden="true"><path d="' + LINE[n] + '"/></svg>', num = n => Number(n).toLocaleString('en-US'), short = n => n < 10000 ? num(n) : (n / 10000).toFixed(1).replace(/\.0$/, '') + ' 万', clip = (s, n) => String(s ?? '').slice(0, n);
  // 限制的是实际发布的 UTF-8 正文，导出的封面和 JSON 转义不计入正文。
  const MAX_CONTENT = 20 * 1024 * 1024;
  function checkContent(s) {
    if (typeof s !== 'string' || !s.trim()) throw Error('请填写作品内容。');
    if (s.length > MAX_CONTENT || (s.length > MAX_CONTENT / 3 && new TextEncoder().encode(s).byteLength > MAX_CONTENT))
      throw Error('作品内容超过 20 MiB，请缩小后重试。');
  }
  let data = null, ui = null, drafts = {}, draftPending = false, lite = false, old = null;
  // 收藏、赞过的、作者名称，和安装记录一起记在酒馆的设置里：换个浏览器也在
  function restore() { const v = heminiWorks.prefs(); if (old === null) { old = {}; try { old = JSON.parse(W.localStorage.getItem(OLD)) || {}; } catch { } if (!v.moved) { v.moved = 1; if (old.author && old.author !== '旅人') v.author = clip(old.author, 12); v.adult ||= !!old.adult; } } return v; }
  const persist = () => { heminiWorks.keep(); heminiCloud.soon(); return true; };
  const voted = id => data.liked.includes(id), kept = id => data.saved.includes(id), had = id => heminiWorks.get(id), mine = x => !x.id || !!x.shelf || myIds.has(x.id);
  const votes = x => x.likes || 0, weekly = x => x.week || 0, loads = x => x.downloads || 0, signed = () => data.author || heminiCloud.me.name || '旅人';

  // ── 线上的作品 ──
  let wares = [], myWorks = [], myIds = new Set(), net = 'idle', shut = [], talkers = new Map(); const info = new Map();      // net：idle 还没读、load 正在读、ok、off 连不上；info：每件作品的正文和评价
  const fromCloud = (c, now = Date.now()) => ({ id: c.id, who: c.by, name: c.name, author: c.author, cat: c.cat, kind: c.kind, desc: c.summary, keywords: c.keywords, adult: !!c.adult, art: c.art | 0, version: c.version, hash: c.hash, size: c.size, pic: c.cover ? heminiCloud.cover(c.cover) : '', face: c.cover || '', veil: !!c.veil, caps: c.caps || [], likes: c.likes | 0, week: c.week | 0, downloads: c.installs | 0, said: c.talks | 0, time: c.updated, days: Math.max(0, Math.floor((now - c.updated) / 864e5)), cloud: true, state: c.state || 'live', report: c.report || null }), known = x => CATS[x.cat] && Object.hasOwn(KINDS, x.kind) && /^w[a-z0-9]{6,20}$/.test(x.id) && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(x.version) && /^[a-z0-9]{0,12}$/.test(x.who || '') && (!x.face || /^[0-9a-f]{40}$/.test(x.face)) && [x.name, x.author, x.desc, x.keywords].every(v => typeof v === 'string') && Array.isArray(x.caps);
  const allOf = () => [...stock, ...myWorks.filter(x => x.state !== 'live'), ...wares], ownAll = () => [...myWorks, ...stock], find = id => allOf().find(x => x.id === id) || (Object.hasOwn(heminiWorks.items(), id) ? orphan(heminiWorks.items()[id]) : undefined);
  // 上次的清单留一份，连不上时先看着
  const spare = async t => { try { const c = await W.caches?.open('hemini-shop-1'); if (!c) return null; if (t) { await c.put('/hemini-catalog', new W.Response(t)); return t; } return await (await c.match('/hemini-catalog'))?.text() || null; } catch { return null; } };
  function lay(v) { wares = (v.works || []).map(c => fromCloud(c)).filter(known); shut = v.pulled || []; }
  async function mineNow() { const me = heminiCloud.me; if (!me.token) return; try { const v = await heminiCloud.ask('GET', 'me'); myWorks = v.works.map(c => fromCloud(c)).filter(known); myIds = new Set(myWorks.map(x => x.id)); data.liked = v.likes; if (v.login !== me.login) me.login = v.login; for (const x of myWorks) if (x.state === 'live' && !wares.some(y => y.id === x.id)) wares.unshift(x); } catch (e) { if (e.code !== 'offline') console.warn('[Hemini 工坊]', e.message); } }
  async function stockUp() {
    if (net === 'load') return; const first = net === 'idle'; net = 'load'; try { const v = await heminiCloud.call('GET', 'catalog'); lay(v); net = 'ok'; spare(JSON.stringify(v)); await mineNow(); } catch (e) { net = 'off'; if (first && !wares.length) { const t = await spare(); if (t) try { lay(JSON.parse(t)); } catch { } } }
    const l = await heminiWorks.recall(shut); if (l.length && ui) ui.tell?.(l.length > 1 ? l.length + ' 件已安装的作品已被撤下，现已停用。' : '「' + l[0].name + '」已被撤下，现已停用。原因：' + l[0].pulled); if (ui) ui.redraw?.();
  }
  // 一件作品的正文和评价：打开它、要装它的时候才去取
  async function open_(x, again) { if (x.shelf) return { content: x.content, about: x.about, sample: x.sample, before: x.before, change: x.change, parts: x.parts, talk: [], notes: [], hosts: [] }; if (!again && info.has(x.id) && info.get(x.id).hash === x.hash) return info.get(x.id); const v = await heminiCloud[myIds.has(x.id) ? 'ask' : 'call']('GET', 'works/' + x.id, { wait: 90000 }), c = fromCloud(v); if (!known(c) || c.id !== x.id || typeof v.body?.content !== 'string') throw new Error('作品数据格式不正确，请稍后重试。'); for (const k of ['version', 'hash', 'caps', 'name', 'author', 'desc', 'kind', 'size', 'pic', 'face', 'veil']) x[k] = c[k]; const b = { ...v.body, talk: v.talk || [], notes: v.notes || [], hosts: v.hosts || [], passed: v.passed || '', hash: v.hash }; info.set(x.id, b); return b; }

  const shown = () => wares.filter(x => data.adult || !x.adult), byVotes = (a, b) => votes(b) - votes(a) || b.time - a.time, byWeek = (a, b) => weekly(b) - weekly(a) || byVotes(a, b), byDay = (a, b) => b.time - a.time, byLoad = (a, b) => loads(b) - loads(a) || byVotes(a, b), SORT = { votes: byVotes, weekly: byWeek, recent: byDay, downloads: byLoad };
  const okCover = v => typeof v === 'string' && v.length < 1510000 && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(v);
  const stateOf = x => { const s = had(x.id); return !s ? '' : s.version !== x.version && x.state !== 'hold' ? 'old' : s.enabled ? 'on' : 'off'; }, stale = () => Object.keys(heminiWorks.items()).map(find).filter(x => x && stateOf(x) === 'old'), BADGE = { hold: '未通过检查', wait: '检查中', pulled: '已撤下' }, badge = x => x.shelf ? '仅本机' : BADGE[x.state] || '';
  const ago = d => !d ? '今天' : d < 30 ? d + ' 天前' : Math.floor(d / 30) + ' 个月前';
  // 上周的名次：把这周新增的赞减掉再排一遍，差几位就是升了几位
  const moved = (l, was) => { const old = [...l].sort((a, b) => was(b) - was(a)); return x => old.indexOf(x) - l.indexOf(x); };
  // 装着的：工坊里已经没有了的（作者删了、暂时连不上），也照样列出来
  // 作者删掉了、但这台机器上还装着的：清单里没有了，照样要能停用、卸载
  function orphan(it) { return { id: it.id, name: it.name, author: it.author, cat: it.cat || 1, kind: it.kind, desc: '', keywords: '', art: 0, version: it.version, likes: 0, week: 0, downloads: 0, time: it.at, days: 0, cloud: true, gone: true, caps: it.caps || [] }; }
  const installedAll = () => Object.values(heminiWorks.items()).map(it => find(it.id));
  function list(s = ui) {
    const words = s.term.toLowerCase().split(/\s+/).filter(Boolean), pool = s.v === 'own' ? ownAll() : s.v === 'installed' ? installedAll() : shown();
    const out = pool.filter(x => !(s.v === 'saved' && !kept(x.id) || s.cat && x.cat !== s.cat || s.maker && (x.who || x.author) !== s.maker) && words.every(w => [x.name, x.author, CATS[x.cat], KINDS[x.kind], x.desc, x.keywords].join(' ').toLowerCase().includes(w)));
    return s.v === 'own' ? out : out.sort(SORT[s.order]);
  }

  // ── 自己发布的作品 ── 一份清单，每件一张封面，放在酒馆的用户文件夹里
  const SHELF = 'hemini-workshop.json', FORMAT = 'hemini-workshop-shelf-1', HOLD = '/user/files/', blankSheet = () => ({ format: FORMAT, updated: '', works: [] }); let stock = [], sheet = blankSheet(), seen = '', line = Promise.resolve();
  const alone = fn => { const p = line.then(fn, fn); line = p.catch(() => { }); return p; }, post = (p, b) => W.fetch(p, { method: 'POST', headers: W.SillyTavern.getContext().getRequestHeaders(), body: JSON.stringify(b) }), good200 = r => { if (!r.ok) throw Error('酒馆返回 ' + r.status); return r; };
  // 清单可能是别的程序写的：长短、类型都重新过一遍，不合格的不收
  function asWork(x) {
    if (!x || typeof x !== 'object' || !/^my-[a-z0-9-]{3,40}$/.test(x.id) || !(x.cat > 0 && CATS[x.cat]) || typeof x.name !== 'string') return null; if (x.kind === 'visual') x = { ...x, kind: 'css' }; if (!Object.hasOwn(KINDS, x.kind)) return null; const t = Date.parse(x.updated) || 0, c = (k, n) => clip(x[k], n);
    return { id: x.id, cat: x.cat, kind: x.kind, by: x.by === 'cli' ? 'cli' : 'ui', name: c('name', 30) || '未命名作品', author: c('author', 12) || '旅人', desc: c('desc', 58), about: c('about', 400), content: typeof x.content === 'string' ? x.content : '', sample: c('sample', 1200), before: c('before', 800), keywords: c('keywords', 90), change: c('change', 80), version: /^\d+\.\d+\.\d+$/.test(x.version) ? x.version : '1.0.0', parts: (Array.isArray(x.parts) ? x.parts : []).slice(0, 6).map(p => clip(p, 16)), art: Math.abs(x.art | 0) % 6, adult: !!x.adult, cover: /^hemini-workshop-[\w-]+\.(?:png|jpe?g|webp|avif)$/.test(x.cover) ? x.cover : '', time: t, days: Math.max(0, Math.floor((Date.now() - t) / 864e5)), likes: 0, week: 0, downloads: 0, caps: [], shelf: true };
  }
  const accept = t => { const v = JSON.parse(t); if (v?.format !== FORMAT || !Array.isArray(v.works)) throw Error('作品清单的格式不对'); seen = t; sheet = v; stock = v.works.map(asWork).filter(Boolean); };
  // 读清单，返回有没有变化。还没有清单时先问一句在不在，免得控制台一直报找不到
  async function pull() {
    if (!seen && !(await good200(await post('/api/files/verify', { urls: [HOLD + SHELF] })).json())[HOLD + SHELF]) return false;
    const r = await W.fetch(HOLD + SHELF, { cache: 'no-cache' }); if (r.status === 404) { const had = stock.length > 0; seen = ''; sheet = blankSheet(); stock = []; return had; } const t = await good200(r).text(); if (t === seen) return false; accept(t); return true;
  }
  const put = async (name, data) => { good200(await post('/api/files/upload', { name, data })); }, drop = name => { if (name) post('/api/files/delete', { path: 'user/files/' + name }).catch(() => { }); };
  // 改清单：先拿最新的，改完整份写回去
  const change = fn => alone(async () => { await pull(); const t = JSON.stringify({ ...sheet, format: FORMAT, updated: new Date().toISOString(), works: fn([...sheet.works]) }, null, 1) + '\n', u = new TextEncoder().encode(t); let b = ''; for (let i = 0; i < u.length; i += 32768) b += String.fromCharCode(...u.subarray(i, i + 32768)); await put(SHELF, W.btoa(b)); accept(t); });
  const bump = v => { const a = v.split('.').map(Number); a[2]++; return a.join('.'); };
  async function shelve(d, old) {
    const id = old?.id || 'my-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), now = new Date().toISOString(); let cover = d.cover || ''; if (okCover(d.upload)) { const [h, b] = d.upload.split(','); cover = 'hemini-workshop-' + id + '-' + Date.now().toString(36).slice(-5) + '.' + (h.includes('png') ? 'png' : h.includes('webp') ? 'webp' : 'jpg'); await put(cover, b); }
    await change(l => { const was = l.find(w => w.id === id); return [{ ...was, id, name: d.name, author: d.author, cat: d.cat, kind: d.kind, desc: d.desc, about: d.about || '', content: d.sample, sample: d.trial || '', before: d.before || '', keywords: d.keywords || '', change: d.change || '', parts: d.parts || [], adult: !!d.adult, art: d.art | 0, coverHash: cover === was?.cover ? was?.coverHash : '', cover, version: was ? bump(was.version) : old?.version && !old.shelf ? old.version : '1.0.0', created: was?.created || now, updated: now, by: 'ui' }, ...l.filter(w => w.id !== id)]; }); if (old?.cover && old.cover !== cover) drop(old.cover); return id;
  }
  // 以前存在浏览器里的作品搬进来
  async function migrate() { const l = Array.isArray(old?.own) ? old.own.filter(x => x && /^my-/.test(x.id) && CATS[x.cat]) : []; if (!l.length) return; for (const x of [...l].reverse()) await shelve({ ...x, kind: x.kind === 'visual' ? 'css' : x.kind }, x); old.own = []; try { W.localStorage.removeItem(OLD); } catch { } }

  // 封面先缩到够用的大小再存：原图三四张就能把浏览器给这个网址的空间占满，连酒馆自己都写不进去
  async function shrink(url) { const img = new W.Image(); img.src = url; await img.decode(); const k = Math.min(1, 560 / img.naturalWidth, 746 / img.naturalHeight), c = D.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k)); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); let out = c.toDataURL('image/webp', .84); if (!out.startsWith('data:image/webp')) out = c.toDataURL('image/jpeg', .86); if (!okCover(out)) throw Error(); return out; }

  // ── 盒子 ──
  const act = (cmd, inside, cls = '', extra = '') => '<button type="button" class="' + cls + '" data-act="' + esc(cmd) + '"' + extra + '>' + inside + '</button>';
  // 没有封面的作品，按名字和分类的颜色排一张，一共六种排法
  const auto = (x, k = x.art) => { const t = [...(String(x.name || '').trim() || '未命名')], n = t.length; return '<span class="auto a' + (Math.abs(k | 0) % 6) + '" data-n="' + n + '" style="--n:' + Math.max(1, Math.ceil(n / (n < 5 ? 2 : n < 9 ? 4 : 6))) + '" data-len="' + (n < 5 ? 's' : n < 9 ? 'm' : 'l') + '"><b>' + t.map(c => '<i>' + esc(c) + '</i>').join('') + '</b><small>' + esc(x.author) + '</small></span>'; };
  const urls = new Map(), url = s => { if (!s) return ''; let u = urls.get(s); if (!u) try { const [h, d] = s.split(','), raw = W.atob(d), b = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i); u = W.URL.createObjectURL(new W.Blob([b], { type: h.slice(5, h.indexOf(';')) })); urls.set(s, u); } catch { u = s; } return u; };
  cleanupFns.push(() => { for (const u of urls.values()) try { W.URL.revokeObjectURL(u); } catch { } urls.clear(); });
  const pic = x => { const s = okCover(x.upload) ? url(x.upload) : x.cover ? HOLD + x.cover : x.pic; return s ? '<img src="' + esc(s) + '" alt="" draggable="false" decoding="async" loading="lazy"' + (x.veil ? ' class="veil"' : '') + ' data-for="' + esc(x.id || '') + '">' : auto(x); };
  const box = (x, back, sticker = '') => '<span class="box" style="--c:' + HUES[x.cat] + '"><span class="b3"><span class="b-f">' + pic(x) + '<em>' + ico('c' + x.cat) + CATS[x.cat] + '</em></span><span class="b-l"><b>' + esc(x.name) + '</b></span><span class="b-r"></span><span class="b-t"></span>' +
    (back ? '<span class="b-k"><em>' + ico('c' + x.cat) + CATS[x.cat] + '</em><b>' + esc(x.name) + '</b><p>' + esc(x.about || x.desc || '') + '</p>' + (x.parts?.length ? '<ul>' + x.parts.map(p => '<li>' + esc(p) + '</li>').join('') + '</ul>' : '') + '<small>' + esc(x.author) + (x.version ? '<i>v' + esc(x.version) + '</i>' : '') + '</small></span>' : '') + sticker + '</span></span>';
  const get = (x, cls = 'get') => { const s = stateOf(x), b = badge(x); return b ? '<span class="' + cls + ' had">' + b + '</span>' : x.gone ? '<span class="' + cls + ' had">已停止提供</span>' : s === 'old' ? act('install|' + x.id, '更新', cls + ' new') : s ? '<span class="' + cls + ' had" data-act="none">' + ico('ok') + (s === 'on' ? '已安装' : '已停用') + '</span>' : act('install|' + x.id, '安装', cls, ' aria-label="安装 ' + esc(x.name) + '"'); };
  const heart = (n, on) => '<span class="n' + (on ? ' hot' : '') + '">' + ico('heart') + n + '</span>', fall = n => '<span class="n">' + ico('down') + n + '</span>';
  const good = (x, i = 0) => '<article class="good" data-key="g-' + x.id + '"' + (ui.came?.has(x.id) ? ' data-in' : '') + ' data-id="' + x.id + '" data-act="open|' + x.id + '" style="--i:' + Math.min(i, 14) + '"><button type="button" class="g-box" aria-label="' + esc(x.name + '，' + CATS[x.cat] + '，作者 ' + x.author) + '">' + box(x, 0, x.adult ? '<u>18+</u>' : !x.shelf && x.days < 4 ? '<u class="fresh">新</u>' : '') + '</button><div class="g-tag"><b>' + esc(x.name) + '</b><small>' + esc(x.author) + '</small><p>' + (ui.order === 'downloads' && ui.v === 'browse' ? fall(short(loads(x))) : heart(short(votes(x)), voted(x.id))) + get(x) + '</p></div></article>';
  const face = (name, cls = '') => { let h = 0; for (const c of name) h = (h * 31 + c.codePointAt(0)) % 997; return '<i class="face ' + cls + '" style="--c:' + HUES[1 + h % 6] + '">' + esc([...name][0] || '') + '</i>'; };

  // ── 货架 ── 一格真有进深的橱窗：背板、顶板、两侧和台面，盒子站在台面前沿
  const hollow = '<i class="c-k"></i><i class="c-t"></i><i class="c-l"></i><i class="c-r"></i><i class="c-b"></i>';
  function shelf(key, title, note, items, more) {
    if (!items.length) return ''; const at = ui.slide[key] || 0; return '<section class="sec" data-key="s-' + key + '"><header class="sec-hd"><h3>' + title + '</h3>' + (note ? '<small>' + note + '</small>' : '') + (more ? act(more, '查看全部' + ico('next'), 'more') : '') + '<span class="turns" data-turns="' + key + '">' + act('slide|' + key + '|-1', ico('back'), 'nudge', ' aria-label="向前"') + act('slide|' + key + '|1', ico('next'), 'nudge', ' aria-label="向后"') + '</span></header><div class="case" data-case="' + key + '" data-n="' + items.length + '">' + hollow + '<div class="track" style="--at:' + at + '">' + items.map(good).join('') + '</div></div></section>';
  }
  const grid = items => '<div class="case wide" data-key="grid">' + hollow + '<div class="track">' + items.map(good).join('') + '</div></div>';
  const fan = (items, n) => '<span class="fan">' + items.slice(0, n).map((x, i) => '<span style="--f:' + i + '">' + box(x) + '</span>').join('') + '</span>';

  // ── 首页 ──
  const heroes = () => shown().sort(byWeek).slice(0, 7);
  function say(x, i) {
    return '<p class="h-k">' + (weekly(x) > 0 ? '<b>本周热门</b><i></i><span>第 ' + (i + 1) + ' 名</span>' : '<b>最新上架</b><i></i><span>' + ago(x.days) + '</span>') + '</p><h2>' + esc(x.name) + '</h2><p class="h-m"><em style="--c:' + HUES[x.cat] + '">' + ico('c' + x.cat) + CATS[x.cat] + '</em>' + act('maker|' + (x.who || x.author), face(x.author) + esc(x.author), 'who') + '</p><p class="h-d">' + esc(x.desc) + '</p><p class="h-n">' + heart(num(votes(x)), voted(x.id)) + fall(num(loads(x))) + '</p>' +
      '<div class="h-a">' + main(x) + act('open|' + x.id, '查看详情', 'line') + act('save|' + x.id, ico('mark'), 'line sq', ' aria-pressed="' + kept(x.id) + '" aria-label="' + (kept(x.id) ? '取消收藏' : '收藏') + '" title="' + (kept(x.id) ? '取消收藏' : '收藏') + '"') + '</div>';
  }
  const main = (x, cls = 'go') => { const s = stateOf(x); return x.shelf ? act('edit|' + x.id, '发布到工坊', cls) : BADGE[x.state] ? x.state === 'pulled' ? '<span class="' + cls + ' had">已撤下</span>' : act('edit|' + x.id, '修改作品', cls) : x.gone ? '<span class="' + cls + ' had">已停止提供</span>' : s === 'old' ? act('install|' + x.id, '更新到 v' + esc(x.version), cls) : s ? '<span class="' + cls + ' had" data-act="none">' + ico('ok') + (s === 'on' ? '已安装' : '已停用') + '</span>' : act('install|' + x.id, '安装', cls); };
  const row = (x, i, val, up) => '<li class="rk" data-act="open|' + x.id + '" data-key="rk-' + x.id + '"><i class="rk-n">' + (i + 1) + '</i><button type="button" class="rk-b" aria-label="第 ' + (i + 1) + ' 名，' + esc(x.name) + '">' + box(x) + '</button><span class="rk-t"><b>' + esc(x.name) + '</b><small>' + CATS[x.cat] + '<i></i>' + esc(x.author) + '</small></span><span class="rk-v">' + val + (up ? '<small class="' + (up > 0 ? 'up' : 'dn') + '" title="' + (up > 0 ? '上升 ' : '下降 ') + Math.abs(up) + ' 位">' + Math.abs(up) + '</small>' : '') + '</span>' + get(x) + '</li>';
  function boards() {
    if (shown().length < 5) return '';
    const all = shown(), w = [...all].sort(byWeek), v = [...all].sort(byVotes), n = [...all].sort(byLoad), up = moved(v, x => votes(x) - weekly(x));
    return '<section class="sec" data-key="boards"><header class="sec-hd"><h3>排行</h3></header><div class="boards">' + [['weekly', '本周热门', '7 天内新增点赞', w.slice(0, 5).map((x, i) => row(x, i, heart('+' + num(weekly(x))))).join('')], ['votes', '点赞最多', '箭头表示 7 天内的名次变化', v.slice(0, 5).map((x, i) => row(x, i, heart(num(votes(x))), up(x))).join('')], ['downloads', '下载最多', '累计下载次数', n.slice(0, 5).map((x, i) => row(x, i, fall(num(loads(x))))).join('')]].map(([k, t, s, l]) => '<div class="board" data-key="b-' + k + '"><header><h4>' + t + '</h4><small>' + s + '</small>' + act('rank|' + k, '完整榜单' + ico('next'), 'more') + '</header><ol>' + l + '</ol></div>').join('') + '</div></section>';
  }
  const stalls = () => '<nav class="stalls" data-key="stalls" aria-label="作品分类">' + CATS.slice(1).map((t, i) => { const l = shown().filter(x => x.cat === i + 1).sort(byWeek); return '<button type="button" class="stall' + (l.length ? '' : ' bare') + '" data-act="cat|' + (i + 1) + '" style="--c:' + HUES[i + 1] + ';--i:' + i + '">' + ico('c' + (i + 1)) + '<b>' + t + '</b><small>' + (l.length ? l.length + ' 件' : INSIDE[i + 1]) + '</small>' + (l.length ? fan(l, 3) : '') + '</button>'; }).join('') + '</nav>';
  function makers() { const m = new Map(); for (const x of shown()) m.set(x.who, [...m.get(x.who) || [], x]); if (m.size < 3) return ''; const l = [...m].map(([k, w]) => ({ k, n: w[0].author, w: w.sort(byVotes), v: w.reduce((a, x) => a + votes(x), 0) })).sort((a, b) => b.v - a.v || b.w.length - a.w.length).slice(0, 6); return '<section class="sec" data-key="makers"><header class="sec-hd"><h3>作者</h3><small>按作品获得的点赞排列</small></header><div class="makers">' + l.map(a => '<button type="button" class="maker" data-key="m-' + esc(a.k) + '" data-act="maker|' + esc(a.k) + '">' + face(a.n, 'big') + '<b>' + esc(a.n) + '</b><small>' + a.w.length + ' 件作品</small>' + heart(short(a.v)) + '</button>').join('') + '</div></section>'; }
  // 和一件作品有多近：标签相同的多算，分类相同的少算
  const kin = (x, l) => { const tags = new Set(String(x.keywords || '').split(/\s+/)); return l.filter(y => y.id !== x.id).map(y => [String(y.keywords || '').split(/\s+/).filter(k => tags.has(k)).length * 2 + Number(y.cat === x.cat), y]).filter(y => y[0]); };
  function match() { const on = Object.keys(heminiWorks.items()).map(find).filter(Boolean), m = new Map(), l = shown().filter(x => !had(x.id)); for (const x of on) for (const [n, y] of kin(x, l)) m.set(y, (m.get(y) || 0) + n); return [...m].sort((a, b) => b[1] - a[1] || byVotes(a[0], b[0])).slice(0, 12).map(x => x[0]); }
  // 连不上时，在最上面说一句
  const wire = () => net === 'off' ? '<p class="wire" data-key="wire" role="status"><i></i>' + (wares.length ? '无法连接创意工坊，当前显示上次加载的内容。' : '无法连接创意工坊。') + act('again', '重新连接', 'txt') + '</p>' : '';
  // 还没有作品：展台上立一只空的玻璃盒，说清楚这里放什么、怎么放
  const ghost = () => '<span class="box ghost" aria-hidden="true"><span class="b3"><span class="b-f"><svg viewBox="0 0 100 133"><path d="M50 40 72 62 50 94 28 62Z M50 40 46 64 50 94 M46 64 28 62 M46 64 72 62"/></svg></span><span class="b-l"></span><span class="b-r"></span><span class="b-t"></span></span></span>';
  const opening = () => '<section class="hero open" data-key="hero-open"><div class="h-say"><p class="h-k"><b>创意工坊</b><i></i><span>现已开放</span></p><h2>发布第一件作品</h2><p class="h-d">这里展示玩家制作的文风、玩法、界面样式和脚本，安装后即可在酒馆中使用。目前还没有作品。</p><div class="h-a">' + act('write', '发布作品', 'go') + act('cli', '使用命令行', 'line') + '</div></div><div class="plinth" data-island>' + ghost() + '<i class="disc"></i></div></section>' +
    '<section class="sec steps" data-key="steps"><ol>' + [['填写信息', '名称、简介、分类和封面。没有封面时会自动生成。'], ['自动检查', '自动检查代码安全性，通常几秒内完成，无需等待人工审核。'], ['立即上架', '通过检查后，其他玩家即可浏览和安装。']].map(([t, p], i) => '<li><i>' + (i + 1) + '</i><b>' + t + '</b><p>' + p + '</p></li>').join('') + '</ol></section>';
  const waiting = () => '<section class="hero" data-key="hero-wait"><div class="h-say dim"><h2>正在读取作品</h2></div><div class="plinth" data-island>' + ghost() + '<i class="disc"></i></div></section>';
  function home(part) {
    if (!shown().length) return wire() + (net === 'load' || net === 'idle' ? waiting() : net === 'off' && !wares.length ? '<section class="hero open" data-key="hero-off"><div class="h-say"><h2>无法连接创意工坊</h2><p class="h-d">请检查网络后重试。已安装的作品不受影响。</p><div class="h-a">' + act('again', '重新连接', 'go') + '</div></div><div class="plinth" data-island>' + ghost() + '<i class="disc"></i></div></section>' : opening() + stalls());
    const top = wire() + '<section class="hero" data-key="hero"><div class="h-say" data-key="say"></div><div class="stand" data-key="stand" data-island></div></section>' + stalls() + shelf('new', '最新上架', '', shown().sort(byDay).slice(0, 12), 'order|recent'); if (part) return top; return top + boards() + shelf('match', '搭配使用', '根据已安装的作品挑选', match()) + makers() +
      '<section class="sec join" data-key="join"><div><h3>发布作品</h3><p>支持发布文风、玩法、正则、世界书、界面样式和脚本，封面可自动生成。</p></div>' + act('cli', '使用命令行', 'line') + act('write', '前往发布', 'go') + '</section>';
  }

  // ── 分类、搜索、作者、收藏 ── 都是一整面货架
  const EMPTY = { saved: ['还没有收藏', '点击作品详情页的「收藏」按钮即可收藏。', '浏览作品', 'home|', 'mark'], installed: ['还没有安装作品', '安装后可在这里启用、停用或更新。', '浏览作品', 'home|', 'box'], own: ['还没有发布作品', '可以发布文风、玩法、正则、世界书、界面样式和脚本。', '前往发布', 'write', 'pen'] };
  const none = (t, p, b, cmd, i) => '<div class="none" data-key="none">' + ico(i) + '<h3>' + t + '</h3><p>' + p + '</p>' + act(cmd, b, 'line') + '</div>';
  const head = (t, s = '', side = '', lead = '') => '<header class="pg-hd" data-key="hd">' + lead + '<div><h2 tabindex="-1">' + t + '</h2>' + (s ? '<p>' + s + '</p>' : '') + '</div>' + side + '</header>';
  const chips = now => '<div class="cats" role="group" aria-label="作品分类" data-key="cats">' + CATS.map((t, i) => { const n = list({ ...ui, cat: i }).length; return act('cat|' + i, (i ? ico('c' + i) : ico('all')) + t + '<small>' + n + '</small>', '', ' aria-pressed="' + (now === i) + '"' + (n || now === i ? '' : ' disabled')); }).join('') + '</div>';
  const order = () => '<label class="order"><span>' + ORDERS[ui.order] + '</span>' + ico('sort') + '<select aria-label="排序方式">' + Object.entries(ORDERS).map(([k, t]) => '<option value="' + k + '"' + (ui.order === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</select></label>';
  function browse() {
    const items = list(), who = ui.maker && (shown().find(x => x.who === ui.maker)?.author || ''), t = ui.term ? '搜索“' + esc(ui.term) + '”' : ui.maker ? esc(who) : ui.v === 'saved' ? '收藏' : ui.cat ? CATS[ui.cat] : '全部作品', all = ui.maker ? list({ ...ui, cat: 0, term: '' }) : null;
    const s = all ? all.length + ' 件作品，共获得 ' + num(all.reduce((a, x) => a + votes(x), 0)) + ' 个赞' : items.length + ' 件作品', back = ui.maker ? act('back', ico('back') + '返回', 'bk') : '';
    return wire() + (back ? '<div class="crumb" data-key="crumb">' + back + '</div>' : '') + head(t, s, ui.v === 'saved' && !items.length && !ui.term && !ui.cat ? '' : order(), ui.maker && !ui.term ? face(who, 'huge') : '') + (ui.v === 'saved' && !data.saved.length ? '' : chips(ui.cat)) +
      (items.length ? grid(items) + (ui.cat && ui.v === 'browse' && !ui.term && !ui.maker && items.length < 12 ? shelf('more', '其他分类的热门作品', '', shown().filter(x => x.cat !== ui.cat).sort(byWeek).slice(0, 12)) : '') : ui.v === 'browse' && ui.cat && !ui.term && !ui.maker ? none('该分类暂无作品', '发布后会显示在这里。', '发布到' + CATS[ui.cat], 'write|' + ui.cat, 'c' + ui.cat) : ui.term || ui.cat ? none('没有匹配的作品', '可以更换关键词，或清除筛选条件。', '清除筛选', 'clear', 'find') : ui.v === 'saved' ? none(...EMPTY.saved) : none('暂无作品', '发布后会显示在这里。', '前往发布', 'write', 'pen'));
  }
  function rank() {
    const k = ui.order, l = shown().sort(SORT[k]).slice(0, 20), up = k === 'votes' ? moved(shown().sort(byVotes), x => votes(x) - weekly(x)) : null, val = x => k === 'downloads' ? fall(num(loads(x))) : k === 'recent' ? '<span class="n">' + ago(x.days) + '</span>' : heart((k === 'weekly' ? '+' : '') + num(k === 'weekly' ? weekly(x) : votes(x)));
    if (!l.length) return wire() + head('排行') + none('暂无作品', '有作品发布后，这里会显示排名。', '前往发布', 'write', 'pen');
    return wire() + head('排行', { weekly: '7 天内新增点赞', votes: '累计点赞，箭头表示 7 天内的名次变化', downloads: '累计下载次数', recent: '按上架时间排列' }[k]) + '<div class="cats" role="group" aria-label="榜单" data-key="cats">' + ['weekly', 'votes', 'downloads', 'recent'].map(o => act('rank|' + o, ORDERS[o], '', ' aria-pressed="' + (k === o) + '"')).join('') + '</div>' +
      '<div class="podium" data-key="podium">' + [1, 0, 2].map(i => { const x = l[i]; return x ? '<div class="pod p' + (i + 1) + '" data-key="pd-' + i + '" data-id="' + x.id + '" data-act="open|' + x.id + '"><button type="button" class="g-box" aria-label="第 ' + (i + 1) + ' 名，' + esc(x.name) + '">' + box(x) + '</button><div><i>' + (i + 1) + '</i><span><b>' + esc(x.name) + '</b><small>' + esc(x.author) + '</small></span>' + val(x) + '</div></div>' : ''; }).join('') + '</div><ol class="rows" data-key="rows">' + l.slice(3).map((x, i) => row(x, i + 3, val(x), up?.(x))).join('') + '</ol>';
  }
  function installed() {
    const l = list({ ...ui, order: 'votes' }), n = stale().length; if (!l.length) return head('已安装') + (ui.term ? none('没有匹配的作品', '可以更换关键词，或清除筛选条件。', '清除筛选', 'clear', 'find') : none(...EMPTY.installed));
    return head('已安装', l.length + ' 件作品' + (n ? '，' + n + ' 件可更新' : ''), n ? act('renew', '全部更新', 'go') : '') + '<ul class="kept" data-key="kept">' + l.map(x => { const s = had(x.id), old = stateOf(x) === 'old', off = s.pulled ? '已撤下：' + s.pulled : x.gone ? '已停止提供，可继续使用' : ''; return '<li data-key="k-' + x.id + '" data-id="' + x.id + '" data-act="open|' + x.id + '"' + (s.enabled ? '' : ' class="off"') + '><button type="button" class="rk-b" aria-label="' + esc(x.name) + '">' + box(x) + '</button><span class="rk-t"><b>' + esc(x.name) + '</b><small>' + CATS[x.cat] + '<i></i>' + KINDS[x.kind] + '<i></i>' + esc(x.author) + '</small></span><span class="k-v">v' + esc(s.version) + '<small>' + (off ? esc(off) : old ? '可更新到 v' + esc(x.version) : '已是最新版本') + '</small>' + '</span>' + (old ? act('install|' + x.id, '更新', 'get new') : '') + act('uninstall|' + x.id, '卸载', 'txt') + flip('toggle|' + x.id, s.enabled, '启用 ' + esc(x.name)) + '</li>'; }).join('') + '</ul>' + (ui.term ? '' : shelf('match', '搭配使用', '根据已安装的作品挑选', match()));
  }
  function own() { const l = ownAll(), d = drafts.new; return wire() + head('我的作品', l.length ? l.length + ' 件作品，共获得 ' + num(l.reduce((a, x) => a + votes(x), 0)) + ' 个赞' : '', act('write', d ? '继续编辑' : '发布作品', 'go')) + (l.length ? grid(list()) : none(...EMPTY.own)); }

  // ── 作品详情 ──
  const PLACE = { text: '生成回复时生效，不改动预设', regex: '酒馆的全局正则', world: '新建世界书，并全局启用', css: '酒馆界面', script: '酒馆助手的全局脚本', kit: 'Hemini 的「我的方案」', pack: '按类型分别安装' };
  const paras = t => String(t || '').split(/\n+/).filter(l => l.trim()).map(p => '<p>' + esc(p) + '</p>').join('');
  const text = (x, b) => '<div class="d-cut"><h4>试读</h4>' + (b.before ? '<div class="d-sw" role="radiogroup" aria-label="对比">' + [['before', '原文'], ['after', '启用后']].map(([k, t]) => act('view|' + k, t, '', ' role="radio" aria-checked="' + (ui.side === k) + '"')).join('') + '</div>' : '') + '</div><div class="d-text" data-key="text">' + paras(ui.side === 'before' && b.before ? b.before : b.sample) + '</div>';
  // 大作品仅渲染当前页，复制、导出、安装仍使用原文。
  const pageChars = 32768, previews = new WeakMap();
  function previewItems(x, b) {
    if (!previews.has(b)) {
      const l = x.kind === 'pack' ? heminiWorks.piecesOf(x, b) : [{ kind: x.kind, name: '', content: b.content }];
      previews.set(b, l.map(p => {
        let count = p.content.length;
        for (let j = 0; j < p.content.length; j++) if (p.content.codePointAt(j) > 65535) { count--; j++; }
        return { ...p, count };
      }));
    }
    return previews.get(b);
  }
  // 不在一对代理字符或 CRLF 的中间翻页。
  function cut(s, i) {
    const c = s.charCodeAt(i);
    return (c >= 0xdc00 && c <= 0xdfff || c === 10 && s.charCodeAt(i - 1) === 13) ? i - 1 : i;
  }
  function full(x, b) {
    return previewItems(x, b).map((p, i) => {
      const long = p.content.length > 6000 && !ui.open.has(i);
      const pages = p.content.length > 4 * pageChars ? Math.ceil(p.content.length / pageChars) : 1;
      const page = Math.min(ui.open.get(i) || 0, pages - 1);
      const t = long ? p.content.slice(0, cut(p.content, 6000)) : pages === 1 ? p.content :
        p.content.slice(cut(p.content, page * pageChars), cut(p.content, (page + 1) * pageChars));
      const title = p.name ? esc(p.name) : { script: '脚本', css: '样式', regex: '正则', world: '世界书', kit: '方案' }[p.kind] || '作品内容';
      const button = (n, caption) => act('unfold|' + i + '|' + n, caption, 'txt');
      const nav = long ? button(0, pages === 1 ? '显示全部' : '分页阅读') : pages === 1 ? '' :
        (page ? button(page - 1, '上一页') : '') + '<small> ' + (page + 1) + ' / ' + pages + ' </small>' + (page + 1 < pages ? button(page + 1, '下一页') : '');
      return '<div class="d-cut"><h4>' + title + '</h4><small>' + (p.name ? KINDS[p.kind] + ' · ' : '') + num(p.count) + ' 字</small></div>' +
        (pages > 1 ? '<div class="d-cut">' + nav + act('copyPart|' + i, '复制全文', 'txt') + '</div>' : '') +
        '<div class="d-text long" data-key="full' + i + '" tabindex="0">' + (p.kind === 'text' && pages === 1 ? paras(t) : '<pre>' + esc(t) + '</pre>') + (pages === 1 ? nav : '') + '</div>';
    }).join('');
  }
  // 装之前看得到它会做什么：由后台检查代码后列出来，不是作者自己写的
  const capList = l => '<ul class="caps">' + l.map(c => '<li class="' + (CAPS[c.id]?.[1] || '') + '">' + esc(CAPS[c.id]?.[0] || c.id) + (c.hosts?.length ? '<small>' + esc(c.hosts.join('、') + (c.more ? '等 ' + (c.hosts.length + c.more) + ' 个网站' : '')) + '</small>' : '') + '</li>').join('') + '</ul>';
  const powers = (x, b) => { const l = x.caps || []; if (!/^(script|pack|regex)$/.test(x.kind) && !l.length) return ''; return '<h5>权限</h5>' + (l.length ? capList(l) : '<p class="note">未访问网络、聊天内容或设置。</p>'); };
  // 没通过检查：第几行、为什么、怎么改
  function verdict(x) {
    const r = x.report?.next || x.report; if (!r || x.shelf) return ''; if (x.state === 'pulled') return '<section class="held" data-key="held"><h4>作品已被撤下</h4><p>原因：' + esc(r.pulled || '违反使用条例') + '</p></section>'; if (x.state === 'wait') return '<section class="held soft" data-key="held"><h4>正在检查</h4><p>检查完成后将自动上架，无需其他操作。</p></section>'; if (!r.stops?.length) return '';
    return '<section class="held" data-key="held"><h4>' + (x.report?.next ? '新版本未通过检查，v' + esc(x.version) + ' 仍正常提供' : '未通过检查') + '</h4><ol>' + r.stops.map(p => '<li><b>' + (p.line ? (p.where && !/^(脚本|内容)$/.test(p.where) ? esc(p.where) + '，' : '') + '第 ' + p.line + ' 行' : esc(p.where || '内容')) + '</b><p>' + esc(p.why) + '</p>' + (p.code ? '<code>' + esc(p.code) + '</code>' : '') + (p.how ? '<small>' + esc(p.how) + '</small>' : '') + '</li>').join('') + '</ol>' + (r.more ? '<p>另有 ' + (r.more | 0) + ' 处未列出，请一并检查。</p>' : '') +
      (r.appeal ? '<form class="plea" data-key="plea"><input name="plea" maxlength="300" placeholder="如为误判，请说明这段代码的用途" aria-label="说明用途">' + act('plea|' + x.id, '申请复核', 'line') + '</form>' : '') + '</section>';
  }
  function work(x) {
    const s = had(x.id), st = stateOf(x), own = mine(x), b = x.shelf ? x : info.get(x.id), talks = b?.talk || [], by = x.shelf ? [] : shown().filter(y => y.who === x.who && y.id !== x.id).sort(byVotes), near = kin(x, shown().filter(y => y.who !== x.who)).sort((a, b) => b[0] - a[0] || byVotes(a[1], b[1])).slice(0, 10).map(y => y[1]), live = !x.shelf && x.state === 'live' && !x.gone, meId = heminiCloud.me.id;
    const facts = [['分类', CATS[x.cat]], ['类型', KINDS[x.kind]], ['版本', 'v' + x.version], ['更新', ago(x.days)], ...(live ? [['安装', num(loads(x)) + ' 次']] : []), ['安装位置', PLACE[x.kind]]];
    return wire() + '<div class="crumb" data-key="crumb">' + act('back', ico('back') + '返回', 'bk') + '</div><section class="work" data-key="w-' + x.id + '"><div class="w-l" data-key="wl"><div class="spin" data-key="spin" data-spin tabindex="0" role="img" aria-label="' + esc(x.name) + ' 的包装，左右方向键可旋转">' + box(b ? { ...x, about: b.about, parts: b.parts } : x, 1) + '<i class="disc"></i></div><p class="w-tip">拖动可旋转查看背面</p></div>' +
      '<div class="w-m" data-key="wm"><h2 tabindex="-1">' + esc(x.name) + (x.adult ? '<u>18+</u>' : '') + '</h2><p class="h-m"><em style="--c:' + HUES[x.cat] + '">' + ico('c' + x.cat) + CATS[x.cat] + '</em>' + (x.shelf ? '<span class="who">' + face(x.author) + esc(x.author) + '</span>' : act('maker|' + x.who, face(x.author) + esc(x.author), 'who')) + '</p>' + verdict(x) + '<p class="w-say">' + esc(x.desc) + '</p>' + (b?.about ? '<div class="w-ab">' + paras(b.about) + '</div>' : '') +
      (b ? (b.sample ? text(x, b) : '') + full(x, b) + (b.change ? '<div class="d-cut"><h4>更新记录</h4></div><p class="d-log"><b>v' + esc(x.version) + '</b>' + esc(b.change) + '</p>' : '') : ui.lost === x.id ? '<p class="note">' + esc(ui.lostWhy) + act('reload|' + x.id, '重试', 'txt') + '</p>' : '<div class="d-wait" data-key="wait" role="status"><i></i><i></i><i></i><span>正在读取作品内容</span></div>') +
      (live ? '<div class="d-cut"><h4>评价</h4>' + (talks.length ? '<small>' + talks.length + ' 条</small>' : '') + '</div><ul class="talk" data-key="talk">' + talks.map(t => '<li data-key="t-' + esc(t.id) + '">' + face(t.name) + '<div><b>' + esc(t.name) + (t.by === x.who ? '<u>作者</u>' : '') + '</b><p>' + esc(t.text) + '</p></div>' + (t.by === meId || own ? act('hush|' + x.id + '|' + t.id, '删除', 'txt') : '') + '</li>').join('') + '</ul><form class="speak" data-key="speak"><input name="speak" maxlength="300" placeholder="写下使用感受" aria-label="写评价">' + act('speak|' + x.id, '发表', 'line') + '</form>' : '') + '</div>' +
      '<aside class="w-r" data-key="wr"><div class="buy">' + main(x) + (x.shelf && !st ? act('install|' + x.id, '先在本机安装', 'line wide') : '') + (live ? '<div class="b-two">' + act('like|' + x.id, ico('heart') + num(votes(x)), 'line', ' aria-pressed="' + voted(x.id) + '" aria-label="点赞，共 ' + votes(x) + '"') + act('save|' + x.id, ico('mark') + (kept(x.id) ? '已收藏' : '收藏'), 'line', ' aria-pressed="' + kept(x.id) + '"') + '</div>' : '') + (st && !s.pulled ? '<div class="b-on"><span>启用</span>' + flip('toggle|' + x.id, s.enabled, '启用') + '</div>' : '') + '<dl>' + facts.map(([a, b]) => '<div><dt>' + a + '</dt><dd>' + esc(b) + '</dd></div>').join('') + '</dl>' + powers(x, b) + (b?.parts?.length ? '<h5>包含内容</h5><ul>' + b.parts.map(p => '<li>' + ico('ok') + esc(p) + '</li>').join('') + '</ul>' : '') + (x.keywords ? '<p class="tags">' + String(x.keywords).split(/\s+/).filter(k => k && !CATS.includes(k)).slice(0, 6).map(k => act('tag|' + k, esc(k))).join('') + '</p>' : '') +
      '<div class="b-end">' + (st ? act('uninstall|' + x.id, '卸载', 'txt') : '') + (s?.previous ? act('roll|' + x.id, '恢复到 v' + esc(s.previous), 'txt') : '') + (own && x.state !== 'pulled' ? act('edit|' + x.id, '编辑', 'txt') : '') + (own ? act('export|' + x.id, '导出', 'txt') : '') + (own && x.state !== 'pulled' ? act('remove|' + x.id, '删除', 'txt grave') : '') + (live && !own ? act('report|' + x.id, '举报', 'txt') : '') + '</div></div>' + (by.length ? '<div class="same"><h5>同作者的作品</h5><ul>' + by.slice(0, 4).map(y => '<li data-act="open|' + y.id + '" data-id="' + y.id + '"><button type="button" class="rk-b" aria-label="' + esc(y.name) + '">' + box(y) + '</button><span class="rk-t"><b>' + esc(y.name) + '</b><small>' + CATS[y.cat] + '</small></span></li>').join('') + '</ul></div>' : '') + '</aside></section>' + shelf('near', '相近的作品', '', near);
  }

  // ── 发布 ── 左边填，右边的盒子跟着变，写完是什么样当场就看得到
  const radios = (name, all, now) => '<div class="chips" role="radiogroup">' + all.map(([k, t]) => act('set|' + name + '|' + k, t, '', ' role="radio" aria-checked="' + (String(now) === String(k)) + '"')).join('') + '</div>';
  const flip = (cmd, on, label) => '<button type="button" class="sw-btn' + (on ? ' active' : '') + '" role="switch" aria-checked="' + !!on + '" aria-label="' + label + '" data-act="' + cmd + '"><span class="sw-knob"></span></button>';
  const coverOf = d => d.upload ? url(d.upload) : d.pic || (d.cover ? HOLD + d.cover : '');
  const covers = d => '<div class="arts">' + [0, 1, 2, 3, 4, 5].map(i => act('art|' + i, '<span class="b-f" style="--c:' + HUES[d.cat] + '">' + auto(d, i) + '</span>', '', ' aria-label="自动封面 ' + (i + 1) + '" aria-pressed="' + (!coverOf(d) && d.art === i) + '"')).join('') + act('upload', coverOf(d) ? '<img src="' + esc(coverOf(d)) + '" alt="">' : ico('up') + '<span>上传</span>', 'up', ' aria-pressed="' + !!coverOf(d) + '" aria-label="上传图片"') + '</div>';
  const HINT = { text: '粘贴提示词。生成回复时生效，不会改动预设。', regex: '粘贴或导入酒馆导出的正则文件（JSON）。', world: '导入酒馆导出的世界书文件（JSON）。', css: '粘贴 CSS 代码，将应用到酒馆界面。', script: '粘贴 JavaScript 代码，或导入酒馆助手导出的脚本文件。', kit: '选择已保存的预设方案，或导入方案文件。', pack: '一次导入多个文件，每个文件作为一项。' };
  const packs = new WeakMap();
  function packed(d) {
    if (!d.sample) return [];
    const cached = packs.get(d);
    if (cached && cached.raw === d.sample) return cached.items;
    const items = JSON.parse(d.sample).items;
    if (!Array.isArray(items) || !items.length || items.some(p => !p || p.kind === 'pack' || !Object.hasOwn(KINDS, p.kind) || typeof p.content !== 'string' || !p.content.trim()))
      throw Error('组合包内容不完整，请检查文件。');
    if (items.length > 12) throw Error('组合包最多包含 12 项。');
    packs.set(d, { raw: d.sample, items });
    return items;
  }
  // 看内容认类型：后缀只当参考
  function guess(name, txt, v) { if (/\.css$/i.test(name)) return 'css'; if (/\.m?js$/i.test(name)) return 'script'; if (!v) return 'text'; const a = Array.isArray(v) ? v : [v]; if (v.format === 'hemini-pack-1') return 'pack'; if (v.entries) return 'world'; if (a.every(r => r && typeof (r.findRegex ?? r.find_regex) === 'string')) return 'regex'; if (v.state?.prompts || v.prompts && !Array.isArray(v.prompts)) return 'kit'; if (a.some(r => r?.type === 'script' || r?.type === 'folder' || Array.isArray(r?.scripts) || typeof r?.content === 'string')) return 'script'; return 'text'; }
  // 所有输入均成功后再交给表单。组合包按实际提交的 JSON 计算，包括引号和换行转义。
  async function readFiles(d, files) {
    if (files.length > 12) throw Error('组合包最多包含 12 项。');
    const got = [];
    let bytes = 0;
    for (const q of files) {
      // 本地导出的 JSON 可能另带一张封面，或包含被转义的换行和引号。
      const wrap = files.length === 1 && /\.json$/i.test(q.name);
      if (q.size > (wrap ? 6 * MAX_CONTENT + 2 * 1024 * 1024 : MAX_CONTENT + 3)) throw Error('作品内容超过 20 MiB，请缩小后重试。');
      let t;
      try { t = new TextDecoder('utf-8', { fatal: true }).decode(await q.arrayBuffer()); }
      catch { throw Error('文件读取失败，请确认文件使用 UTF-8 编码。'); }
      if (!t.trim()) throw Error('文件内容为空：' + q.name);
      let v = null;
      if (/\.json$/i.test(q.name) || /^\s*[[{]/.test(t)) try { v = JSON.parse(t); } catch { if (/\.json$/i.test(q.name)) throw Error('JSON 格式有误：' + q.name); }
      if (v?.format === 'hemini-local-work-1') {
        if (files.length !== 1) throw Error('请单独导入工坊导出的作品。');
        const w = v.work;
        checkContent(w?.sample);
        const workKind = w.kind === 'visual' ? 'css' : w.kind;
        if (!Object.hasOwn(KINDS, workKind)) throw Error('无法识别作品类型。');
        const next = { name: clip(w.name, 30), desc: clip(w.desc, 58), sample: w.sample, adult: !!w.adult, kind: workKind };
        if (next.kind === 'pack') packed(next);
        if (CATS[w.cat] && w.cat > 0) next.cat = w.cat;
        if (Number.isInteger(w.art)) next.art = Math.abs(w.art) % 6;
        for (const [k, n] of [['about', 400], ['keywords', 90], ['before', 800], ['trial', 1200]]) next[k] = clip(w[k], n);
        next.parts = (Array.isArray(w.parts) ? w.parts : []).slice(0, 6).map(p => clip(p, 16));
        if (okCover(w.upload)) Object.assign(next, { upload: await shrink(w.upload), cover: '', pic: '', face: '' });
        return next;
      }
      bytes += q.size;
      if (bytes > MAX_CONTENT + files.length * 3) throw Error('作品内容超过 20 MiB，请缩小后重试。');
      const kind = guess(q.name, t, v);
      if (kind === 'pack' && files.length > 1) throw Error('请单独导入组合包。');
      got.push({ name: q.name.replace(/\.\w+$/, '').slice(0, 40), kind, content: t });
    }
    const first = got[0];
    let next;
    if (first.kind === 'pack' && d.kind === 'pack' && d.sample) throw Error('组合包里不能再添加组合包。');
    if (files.length > 1 || d.kind === 'pack' && first.kind !== 'pack') {
      const items = [...(d.kind === 'pack' ? packed(d) : []), ...got];
      if (items.length > 12) throw Error('组合包最多包含 12 项。');
      next = { kind: 'pack', sample: JSON.stringify({ format: 'hemini-pack-1', items }) };
    } else {
      next = { kind: first.kind, sample: first.content };
      if (!d.name.trim()) next.name = first.name.slice(0, 30);
    }
    checkContent(next.sample);
    if (next.kind === 'pack' && first.kind === 'pack') packed(next);
    return next;
  }
  const inner = d => d.kind === 'pack' ? '<ul class="items" data-key="items">' + packed(d).map((p, i) => '<li><b>' + esc(p.name) + '</b><small>' + (KINDS[p.kind] || '') + ' · ' + num(String(p.content || '').length) + ' 字</small>' + act('unpack|' + i, '移除', 'txt') + '</li>').join('') + '<li class="more">' + act('load', ico('up') + '添加文件', 'line') + '</li></ul>'
    : (d.kind === 'kit' ? '<div class="kits" data-key="kits">' + (heminiKits.list().map(k => act('kit|' + k.id, esc(k.name), '', ' aria-pressed="' + (d.kit === k.id) + '"')).join('') || '<p class="note">尚未保存预设方案。可在 Hemini 设置的「预设方案」中保存。</p>') + '</div>' : '') + '<textarea name="sample" data-key="body" data-island placeholder="' + HINT[d.kind] + '" spellcheck="false"></textarea>';
  function form() {
    const d = ui.draft, up = d.id && !d.shelf; return '<div class="crumb" data-key="crumb">' + act('leave', ico('back') + '返回', 'bk') + '</div>' + head(up ? '编辑作品' : '发布作品', '', '<div class="wr-go">' + act('publish', ui.sending ? '正在检查' : up ? '发布新版本' : '发布', 'go', ui.sending ? ' disabled' : '') + '</div>') + '<form class="write" data-key="write" autocomplete="off"><div class="wr-a">' +
      '<label class="field"><span>作品名称</span><input name="name" maxlength="30" value="' + esc(d.name) + '" placeholder="为作品命名"></label><label class="field"><span>简介</span><input name="desc" maxlength="58" value="' + esc(d.desc) + '" placeholder="用一句话介绍作品"></label>' +
      '<div class="field"><span>分类</span>' + radios('cat', CATS.map((t, i) => [i, t]).slice(1), d.cat) + '</div><div class="field"><span>作品类型<small>' + PLACE[d.kind] + '</small></span>' + radios('kind', Object.entries(KINDS), d.kind) + '</div><div class="field"><span>封面<small>建议使用竖版图片，也可使用自动封面。</small></span><div data-key="covers" class="cvs">' + covers(d) + '</div></div>' +
      '<div class="field line"><span>成人向作品<small>含成人内容时必须标注。仅对已开启「显示成人向作品」的用户可见。</small></span>' + flip('set|adult', d.adult, '成人向作品') + '</div></div><div class="wr-b"><div class="field tall"><span>作品内容' + (['kit', 'pack'].includes(d.kind) ? '<small>' + HINT[d.kind] + '</small>' : '<small></small>') + (d.kind === 'pack' ? '' : act('load', '从文件导入', 'txt')) + '</span>' + inner(d) + '</div>' +
      '<details class="field extra" data-key="extra"' + (ui.extra ? ' open' : '') + '><summary>补充信息<small>可选</small></summary><label class="field"><span>详细说明</span><textarea name="about" maxlength="400" placeholder="介绍作品的用途和使用方法">' + esc(d.about) + '</textarea></label><label class="field"><span>标签<small>用空格分隔，便于搜索。</small></span><input name="keywords" maxlength="90" value="' + esc(d.keywords) + '" placeholder="例如：日常 治愈 单元剧"></label><label class="field"><span>试读<small>展示启用后的效果。</small></span><textarea name="trial" maxlength="1200" placeholder="粘贴一段启用后的回复">' + esc(d.trial) + '</textarea></label>' + (up ? '<label class="field"><span>更新说明</span><input name="change" maxlength="80" value="' + esc(d.change) + '" placeholder="本次更新了什么"></label>' : '') + '</details></div>' +
      '<div class="wr-c"><div class="spin" data-key="spin" data-spin tabindex="0" role="img" aria-label="包装预览，左右方向键可旋转">' + box({ ...d, pic: d.pic || '' }, 1) + '<i class="disc"></i></div><p class="w-tip">拖动可旋转查看背面</p></div></form>';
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
    if (f) return '<form class="acct" data-key="acct-' + k + '" data-form="' + k + '"><h3>' + f[0] + '</h3>' + (k === 'signup' ? '<p>只需账号名和密码。当前的作品、点赞和收藏会保留。</p>' : '') + f[2].map(([n, t, h, a, m]) => '<label class="field"><span>' + t + '</span><input name="' + n + '" type="' + (/pass|old|again/.test(n) ? 'password' : 'text') + '" maxlength="' + m + '" placeholder="' + h + '" autocomplete="' + a + '" autocapitalize="off" spellcheck="false" value="' + esc(ui.acctHeld?.[n] || '') + '"' + (ui.acctBad === n ? ' aria-invalid="true"' : '') + '></label>').join('') + '<p class="bad" role="alert"' + (ui.acctWhy ? '' : ' hidden') + '>' + esc(ui.acctWhy || '') + '</p><div class="a-go">' + act('acctgo|' + k, ui.acctBusy ? '请稍候' : f[1], 'go', ui.acctBusy ? ' disabled' : '') + act('acct|', '取消', 'line') + (k === 'login' ? act('acct|rescue', '忘记密码', 'txt') : '') + '</div></form>';
    if (me.login) return '<section class="acct on" data-key="acct-on">' + face(me.login, 'big') + '<div><b>' + esc(me.login) + '</b><small>' + (ui.syncing ? '正在同步' : when(me.synced)) + '</small></div>' + act('sync', '立即同步', 'line', ui.syncing ? ' disabled' : '') + act('acct|repass', '修改密码', 'txt') + act('signout', '退出登录', 'txt') + act('erase', '注销账号', 'txt grave') + '</section>';
    return '<section class="acct" data-key="acct-off"><h3>账号<small>可选</small></h3><p>登录后，预设方案、收藏和安装记录可在多台设备之间同步。不登录也可以使用全部功能。</p><div class="a-go">' + act('acct|signup', '注册账号', 'go') + act('acct|login', '登录', 'line') + '</div></section>';
  }
  function prefs() {
    return wire() + head('设置') + '<div class="prefs" data-key="prefs">' + account() + line_('作者名称', '显示在作品和评价旁边，最多 12 个字。', '<input class="p-in" name="author" maxlength="12" value="' + esc(data.author) + '" placeholder="旅人" aria-label="作者名称">') + line_('显示成人向作品', '仅限年满 18 周岁，且所在地区允许浏览此类内容的用户开启。', flip('adult', data.adult, '显示成人向作品')) + line_('使用条例', '适用范围、发布规则与数据说明。', act('terms', '查看', 'line')) + line_('命令行发布', '使用命令行或 AI 助手发布作品。', act('cli', '查看', 'line')) + line_('发布引导', '介绍发布作品的步骤。', act('tour', '查看', 'line')) + '</div>';
  }
  const PAGE = { home, browse, saved: browse, rank, installed, own, settings: prefs, write: form, work: () => work(find(ui.id)) };

  let shopSheet = null;
  function show(to = {}) {
    if (ui?.leaving) ui.end(); if (ui || runtimeDisposed) return; if (activeTeardown) try { activeTeardown(false); } catch { }
    data = restore(); readSavedTheme(); const back = seatNow(), host = D.createElement('div'); host.id = 'hemini-shop-host'; const root = host.attachShadow({ mode: 'open' }), css = () => WINDOW_CSS + '\n' + /* @shop-css */""; try { if (!shopSheet) { shopSheet = new W.CSSStyleSheet(); shopSheet.replaceSync(css()); } root.adoptedStyleSheets = [shopSheet]; } catch { shopSheet = null; const st = D.createElement('style'); st.textContent = css(); root.append(st); } applyTheme(host);
    const day = host.classList.contains('light-ink'), dlg = D.createElement('dialog'); dlg.className = 'mall' + (day ? ' day' : ''); dlg.setAttribute('aria-label', '创意工坊'); dlg.tabIndex = -1;
    dlg.innerHTML = '<div class="still" aria-hidden="true"></div><canvas class="street" aria-hidden="true"></canvas><div class="shade" aria-hidden="true"></div><main class="page"><div class="in" data-home></div><div class="in" data-rest hidden></div></main><nav class="rail" aria-label="工坊分区"></nav><header class="top"><div class="brand" aria-hidden="true">' + svgIcon('emblem') + '<b>HEMINI</b><i></i><span>创意工坊</span></div><div class="seek"><label>' + ico('find') + '<input type="search" class="seek-in" maxlength="60" placeholder="搜索作品、作者或标签" aria-label="搜索作品、作者或标签"><kbd aria-hidden="true">/</kbd></label><div class="hint" hidden></div></div>' +
      '<div class="tools">' + act('write', ico('pen') + '<span>发布作品</span>', 'tool') + act('panel', svgIcon('emblem') + '<span>Hemini 设置</span>', 'tool') + '</div><button type="button" class="x" data-act="close" aria-label="关闭"></button></header>';
    const ask = D.createElement('dialog'); ask.className = 'confirm-dlg'; ask.setAttribute('aria-label', '确认操作'); const note = D.createElement('div'); note.className = 'hm-toast'; note.setAttribute('role', 'status'); note.hidden = true; try { note.setAttribute('popover', 'manual'); } catch { }
    const file = D.createElement('input'); file.type = 'file'; file.hidden = true; root.append(dlg, ask, note, file); heminiLayer().append(host);
    const $ = s => dlg.querySelector(s), page = $('.page'), homeBox = $('[data-home]'), restBox = $('[data-rest]'), rail = $('.rail'), seek = $('.seek-in'), hint = $('.hint'), calm = () => heminiFx.calm(), hover = W.matchMedia?.('(hover: hover)').matches;
    ui = { v: Object.hasOwn(PAGE, to.v || '') ? to.v : 'home', root: to.root || 'home', cat: 0, order: 'votes', term: '', id: '', maker: '', side: 'after', draft: null, slide: {}, spin: 0, trail: [], open: new Map(), host }; let body = homeBox, part = !heminiFx.calm(), gone = false, hush = 0, yes = null, timer = 0, at = 0, cases = [], ring = null, turn = null, coach = null; const wait = (fn, ms) => setTimeout(() => { if (!gone) fn(); }, ms);
    ui.tell = t => { if (!gone) toast(t, true); }; ui.redraw = () => { if (gone || ui.draft) return; if (ui.v === 'work' && !find(ui.id) && net !== 'load') goto('home'); else draw(); };

    // ── 街景 ──
    let street = heminiStreet.create($('.street'), { src: url(STREET[day ? 'day' : 'night']), day, calm, fail: () => $('.street').remove(), ready: () => $('.street').setAttribute('data-on', '') }); $('.still').style.backgroundImage = 'url("' + url(STREET[day ? 'day' : 'night']) + '")';
    function gaze(jump) {
      const s = page.scrollTop, k = Math.min(1, s / 420), tall = W.innerWidth < 760, h = ui.v === 'home', w = ui.v === 'work' || ui.v === 'write'; dlg.toggleAttribute('data-down', s > 24);
      street.aim(h ? { x: tall ? .5 : W.innerWidth <= 1160 ? .73 : .675, y: (tall ? .22 : .30) - k * .10, s: tall ? 1.1 : .72, ox: 0, cz: k * .5, b: k * 4.4, f: 3.4, d: 1 } : w ? { x: tall ? .5 : .27, y: .34 - k * .06, s: .80, ox: 0, cz: .35 + k * .3, b: 2.6 + k * 1.8, f: 2, d: 1 } : { x: .54, y: .27 - k * .08, s: .74, ox: 0, cz: .2 + k * .3, b: 3.4 + k, f: 1, d: 1 }, jump);
    }

    // ── 画 ──
    // 账号表单里正在填的字：重画前收好，画完放回去。只在内存里，离开表单就忘掉
    const typed = () => { const f = body.querySelector('.acct[data-form]'); if (f && f.dataset.form === ui.acct) ui.acctHeld = Object.fromEntries([...f.querySelectorAll('input')].map(i => [i.name, i.value])); return ui.acctHeld; };
    // 不把大段正文拼进每次重画的 HTML 里。保留用户的输入、选区和滚动位置。
    let editor, edited;
    function draw({ turned = false } = {}) {
      if (gone) return; typed(); if (ui.v === 'work' && !find(ui.id)) ui.v = 'home'; dlg.dataset.v = ui.v; { const b = ui.v === 'home' ? homeBox : restBox; if (b !== body) { body = b; homeBox.hidden = b !== homeBox; restBox.hidden = b !== restBox; if (b === homeBox) restBox.replaceChildren(); } } const n = stale().length, on = ui.v === 'write' ? 'own' : ui.v === 'browse' || ui.v === 'work' ? ui.root || 'home' : ui.v;
      heminiMorph(rail, RAIL.map(([k, t, i], j) => '<button type="button" class="orb" style="--i:' + j + '" data-act="go|' + k + '" aria-current="' + (on === k ? 'page' : 'false') + '"><span class="orb-i">' + ico(i) + '</span><span class="orb-t">' + t + '</span>' + (k === 'installed' && n ? '<i class="dot" title="' + n + ' 件可更新">' + n + '</i>' : '') + '</button>').join(''));
      heminiMorph(body, PAGE[ui.v](ui.v === 'home' && part)); if (ui.draft) {
        const el = body.querySelector('textarea[name=sample]');
        if (el && (editor !== el || edited !== ui.draft.sample)) { editor = el; edited = ui.draft.sample; el.value = edited; }
      } else { editor = edited = null; }
      if (seek.value.trim() !== ui.term && root.activeElement !== seek) seek.value = ui.term;
      if (turned) { body.classList.remove('turn'); void body.offsetWidth; body.classList.add('turn'); } mount(); measure();
    }
    // 橱窗有没有进深，要看眼睛在哪儿：视线永远在屏幕中间，货架往上走，就先看见台面、再看见顶板
    function measure() { for (const el of body.querySelectorAll('.case')) { const tr = el.querySelector('.track'), cols = +W.getComputedStyle(el).getPropertyValue('--cols') || 7, n = tr.querySelectorAll('.good:not(.void)').length, want = Number.isInteger(cols) ? el.classList.contains('wide') ? (cols - n % cols) % cols : Math.max(0, cols - n) : 0, has = [...tr.querySelectorAll('.void')]; has.slice(want).forEach(v => v.remove()); for (let i = has.length; i < want; i++) { const v = D.createElement('i'); v.className = 'good void'; v.setAttribute('aria-hidden', 'true'); v.innerHTML = '<i class="g-tag"></i>'; tr.append(v); } } const t = page.scrollTop, o = page.getBoundingClientRect().top; cases = [...body.querySelectorAll('.case')].map(el => ({ el, top: el.getBoundingClientRect().top - o + t, h: el.offsetHeight })); for (const c of cases) { const k = c.el.dataset.case, n = +c.el.dataset.n, cols = +W.getComputedStyle(c.el).getPropertyValue('--cols') || 7; if (!k) continue; const max = Math.max(0, n - cols); if ((ui.slide[k] || 0) > max) { ui.slide[k] = max; c.el.querySelector('.track').style.setProperty('--at', max); } const [a, b] = body.querySelectorAll('[data-turns="' + k + '"] .nudge'); if (a) { a.disabled = !(ui.slide[k] > 0); b.disabled = (ui.slide[k] || 0) >= max; a.parentNode.hidden = !max; } } look(); }
    function look() { const t = page.scrollTop, h = page.clientHeight; for (const c of cases) if (c.top < t + h + 60 && c.top + c.h > t - 60) c.el.style.perspectiveOrigin = '50% ' + Math.round(t + h * .46 - c.top) + 'px'; }
    // 电脑带不动就自动减一档：动的时候量每一帧隔多久，连着慢就收掉盒子的侧面和会动的背景，摆法和内容都不变。这次打开酒馆期间记着
    let beats = [], beat = 0; const ease = () => { lite = true; dlg.setAttribute('data-lite', ''); street.end(); $('.street')?.remove(); }, pulse = ms => { if (lite || gone || calm()) return; const until = W.performance.now() + ms, t = n => { if (gone || lite) return; if (beat && n - beat < 400) beats.push(n - beat); beat = n; if (beats.length >= 45 || beats.length >= 14 && beats.reduce((x, y) => x + y, 0) > 900) { const m = beats.splice(0).sort((a, b) => a - b), k = m[m.length >> 1]; if (k > (m.length < 45 ? 45 : 30)) return ease(); } if (n < until) W.requestAnimationFrame(t); else beat = 0; }; if (!beat) W.requestAnimationFrame(t); };
    let ticking = 0; const roll = () => { ticking ||= W.requestAnimationFrame(() => { ticking = 0; if (!gone) { gaze(); look(); pulse(300); } }); };
    page.addEventListener('scroll', roll, { passive: true });

    // ── 展台 ── 本周前七立在一圈光盘上，转到正前方的那件写在左边
    const wrap = (d, n) => { d = ((d % n) + n) % n; return d > n / 2 ? d - n : d; };
    function mount() {
      const el = body.querySelector('.stand'); if (el) { const now = heroes(); if (ring?.el !== el || now.length !== ring.list.length || now.some(x => !ring.list.includes(x))) { ring?.stop(); ui.spin = Math.min(ui.spin, Math.max(0, now.length - 1)); ring = stand(el); } ring.place(); const x = ring.list[ui.spin]; if (x) heminiMorph(body.querySelector('.h-say'), say(x, ui.spin)); }
      const sp = body.querySelector('[data-spin]'); if (!sp) { turn?.stop(); turn = null; } else if (turn?.el !== sp) { turn?.stop(); turn = pivot(sp); } turn?.place();
    }
    function stand(el) {
      const l = heroes(), n = l.length; let a = ui.spin, to = a, v = 0, raf = 0, last = 0, open = 1, held = null, dead = false;
      el.innerHTML = '<div class="ring"><i class="dial"></i><i class="dial b"><svg viewBox="-100 -100 200 200" preserveAspectRatio="none" aria-hidden="true"><circle r="97" pathLength="360"/><circle r="95.6" pathLength="360" class="long"/></svg></i>' + l.map((x, i) => '<button type="button" class="hold" data-i="' + i + '" tabindex="-1" aria-label="' + esc(x.name) + '">' + box(x) + '</button>').join('') + '</div><div class="ticks">' + l.map((x, i) => '<button type="button" data-i="' + i + '" aria-label="第 ' + (i + 1) + ' 名，' + esc(x.name) + '"></button>').join('') + '</div>';
      const holds = [...el.querySelectorAll('.hold')], ticks = [...el.querySelectorAll('.ticks button')], plate = el.querySelector('.dial.b svg');
      function place() {
        const w = el.clientWidth, bw = holds[0]?.offsetWidth || 240, X = bw * 2.3 * open, Z = bw * 2.6;
        holds.forEach((h, i) => { const d = wrap(i - a, n), th = d * .489, x = Math.sin(th) * X, z = (Math.cos(th) - 1) * Z - (1 - open) * 500, r = th * 35.5, near = Math.max(0, 1 - Math.abs(d)); h.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + ((1 - open) * 60).toFixed(1) + 'px,' + z.toFixed(1) + 'px) rotateY(' + r.toFixed(2) + 'deg)'; h.style.setProperty('--far', Math.min(1, Math.abs(d) / 3).toFixed(3)); h.toggleAttribute('data-on', near > .5); h.style.opacity = Math.min(1, open * 1.6 - Math.abs(d) * .12 * (open < 1 ? 1 : 0)).toFixed(2); });
        plate.style.transform = 'rotate(' + (-a * 28).toFixed(2) + 'deg)'; const on = ((Math.round(a) % n) + n) % n; ticks.forEach((t, i) => t.setAttribute('aria-pressed', String(i === on)));
      }
      function tick(ts) { raf = 0; if (dead) return; const dt = Math.min(.04, (ts - (last || ts - 16)) / 1000); last = ts; if (held) { place(); return; } v += ((to - a) * 118 - v * 17) * dt; a += v * dt; if (Math.abs(to - a) < .0006 && Math.abs(v) < .004) { a = to; v = 0; last = 0; } else raf = W.requestAnimationFrame(tick); place(); }
      const go = () => { if (calm()) { a = to; place(); } else raf ||= W.requestAnimationFrame(tick); }, tell = () => { const i = ((Math.round(to) % n) + n) % n; if (i === ui.spin) return; ui.spin = i; const s = body.querySelector('.h-say'); if (!s) return; heminiMorph(s, say(l[i], i)); s.classList.remove('new'); void s.offsetWidth; s.classList.add('new'); };
      const spin = i => { const d = wrap(i - to, n); if (!d) return false; to += d; heminiSound.play('move', .5); tell(); go(); return true; };
      el.addEventListener('pointerdown', e => { if (e.button) return; held = { x: e.clientX, a, t: e.timeStamp, id: e.pointerId, far: 0, v: 0 }; });
      el.addEventListener('pointermove', e => { if (!held || held.id !== e.pointerId) return; const dx = e.clientX - held.x; if (Math.abs(dx) > 5 && !held.far) { held.far = 1; el.setPointerCapture?.(e.pointerId); el.setAttribute('data-grab', ''); } if (!held.far) return; const next = held.a - dx / 230; held.v = held.v * .6 + (next - a) / Math.max(1, e.timeStamp - held.t) * 400; held.t = e.timeStamp; const was = Math.round(a); a = next; if (Math.round(a) !== was) heminiSound.play('step', .5); place(); });
      const drop = e => { if (!held || held.id !== e.pointerId) return; const h = held; held = null; el.removeAttribute('data-grab'); if (!h.far) return; el.dataset.dragged = '1'; setTimeout(() => delete el.dataset.dragged, 0); v = h.v; to = Math.round(a + h.v * .28); last = 0; tell(); go(); }; el.addEventListener('pointerup', drop); el.addEventListener('pointercancel', drop);
      el.addEventListener('click', e => { if (el.dataset.dragged) return e.stopPropagation(); const b = e.target.closest('[data-i]'); if (b && !spin(+b.dataset.i) && b.classList.contains('hold')) run('open', l[+b.dataset.i].id, '', e, b); });
      return { el, place, list: l, step: d => spin((((ui.spin + d) % n) + n) % n), now: () => holds[ui.spin], unfold() { if (calm()) return; open = 0; a = to - 2.2; v = 0; const t0 = W.performance.now(); const f = t => { if (dead) return; const k = Math.min(1, Math.max(0, (t - t0) / 900)); open = 1 - Math.pow(1 - k, 3); place(); if (k < 1) W.requestAnimationFrame(f); }; f(t0); go(); }, stop() { dead = true; W.cancelAnimationFrame(raf); } };
    }
    // 详情里的那只盒子：拿在手里转着看
    function pivot(el) {
      const b3 = () => el.querySelector('.b3'); let y = -24, x = 5, ty = y, v = 0, raf = 0, held = null, dead = false; const place = () => { const b = b3(); if (b) b.style.transform = 'rotateX(' + x.toFixed(2) + 'deg) rotateY(' + y.toFixed(2) + 'deg)'; };
      const tick = () => { raf = 0; if (dead || held) return; if (Math.abs(v) > .05) { y += v; v *= .945; ty = y; } else { v = 0; y += (ty - y) * .13; x += (5 - x) * .10; } place(); if (v || Math.abs(ty - y) > .05 || Math.abs(x - 5) > .05) raf = W.requestAnimationFrame(tick); }, go = () => { if (calm()) { y = ty; place(); } else raf ||= W.requestAnimationFrame(tick); };
      el.addEventListener('pointerdown', e => { if (e.button) return; held = { x: e.clientX, y: e.clientY, y0: y, x0: x, last: e.clientX, id: e.pointerId }; v = 0; el.setPointerCapture?.(e.pointerId); el.setAttribute('data-grab', ''); }); el.addEventListener('pointermove', e => { if (!held || e.pointerId !== held.id) return; y = held.y0 + (e.clientX - held.x) * .55; x = Math.max(-28, Math.min(32, held.x0 - (e.clientY - held.y) * .25)); v = (e.clientX - held.last) * .4; held.last = e.clientX; place(); });
      const drop = e => { if (!held || e.pointerId !== held.id) return; held = null; el.removeAttribute('data-grab'); ty = y; go(); }; el.addEventListener('pointerup', drop); el.addEventListener('pointercancel', drop); el.addEventListener('dblclick', () => { v = 0; ty = Math.round((y + 24) / 360) * 360 - 24; go(); });
      return { el, place, step(d) { v = 0; ty += d * 45; go(); }, from(a) { y = a; go(); }, stop() { dead = true; W.cancelAnimationFrame(raf); } };
    }

    // ── 走动 ── 每一页记住从哪儿来、翻到了哪儿，返回时放回原处
    const snap = () => ({ v: ui.v, cat: ui.cat, order: ui.order, term: ui.term, id: ui.id, maker: ui.maker, root: ui.root, scroll: page.scrollTop });
    function visit(to, { keep = true, sound = 'page', top = 0, still = false } = {}) { keepDraft(); if (keep) { ui.trail.push(snap()); if (ui.trail.length > 30) ui.trail.shift(); } part = false; Object.assign(ui, { draft: null, was: null, cat: 0, order: 'votes', term: '', id: '', maker: '', side: 'after', acct: '', acctHeld: null, acctWhy: '', acctBad: '', lost: '' }, to); ui.open.clear(); hint.hidden = true; if (sound) heminiSound.play(sound); draw({ turned: !still }); if (still) body.classList.remove('turn'); page.scrollTop = top; measure(); gaze(); }
    const goto = k => { if (ui.v === k && !ui.term && !ui.draft) { page.scrollTo({ top: 0, behavior: calm() ? 'instant' : 'smooth' }); return; } ui.trail = []; visit({ v: k, root: k, order: k === 'rank' ? 'weekly' : 'votes' }, { keep: false }); };
    function open(id, from) { const x = find(id); if (!x) return; if (ui.v === 'work' && ui.id === id) return; const src = from?.closest?.('[data-id],.hold,.rk')?.querySelector('.box') || from?.querySelector?.('.box'), r = src?.getBoundingClientRect(); visit({ v: 'work', id, root: ui.root || (ui.v === 'browse' ? 'home' : ui.v) }, { sound: 'window' }); const to = body.querySelector('.spin .box'); if (r?.width > 9 && to) flight(x, r, to.getBoundingClientRect(), to, 1); fill(x); }
    async function fill(x, again) { if (!x || x.shelf || info.has(x.id) && !again) return; ui.lost = ''; try { await open_(x, again); } catch (e) { ui.lost = x.id; ui.lostWhy = e.message; } if (!gone && ui.v === 'work' && ui.id === x.id) draw(); }
    function leave() {
      const t = ui.trail.pop(), id = ui.v === 'work' ? ui.id : '', r = id && body.querySelector('.spin .box')?.getBoundingClientRect(); if (!t) return goto('home'); const { scroll, ...s } = t; visit(s, { keep: false, top: scroll, still: !!id && !calm() }); if (id && r && r.bottom > 0) { const to = (ui.v === 'home' && ring && ring.list[ui.spin]?.id === id && scroll < 200 ? ring.now()?.querySelector('.box') : null) || [...body.querySelectorAll('[data-id="' + id + '"] .box, .rk[data-act="open|' + id + '"] .box')].find(b => { const q = b.getBoundingClientRect(); return q.width > 9 && q.top > 40 && q.bottom < W.innerHeight + 60 && q.left > 60 && q.right < W.innerWidth; }); if (to) flight(find(id), r, to.getBoundingClientRect(), to, 0); }
    }
    // 盒子离开货架，飞到跟前；放回去时原路退回
    function flight(x, a, b, real, front) {
      if (calm() || !b.width || !a.width) return; const g = D.createElement('div'); g.className = 'flight'; g.innerHTML = box(x); g.style.cssText = '--bw:' + real.offsetWidth + 'px;width:' + real.offsetWidth + 'px;height:' + real.offsetHeight + 'px'; dlg.append(g); real.style.visibility = 'hidden'; const k = a.width / real.offsetWidth, k1 = b.width / real.offsetWidth, P = (q, s, z) => 'translate3d(' + q.left.toFixed(1) + 'px,' + q.top.toFixed(1) + 'px,0) scale(' + s.toFixed(4) + ')', mid = { left: (a.left + b.left) / 2, top: Math.min(a.top, b.top) * .55 + (a.top + b.top) / 2 * .45 - 20 }, ms = front ? 620 : 480;
      g.querySelector('.b3').animate(front ? [{ transform: 'rotateX(0) rotateY(0)' }, { transform: 'rotateX(8deg) rotateY(38deg)', offset: .45 }, { transform: 'rotateX(5deg) rotateY(-24deg)' }] : [{ transform: 'rotateX(5deg) rotateY(-24deg)' }, { transform: 'rotateX(0) rotateY(0)' }], { duration: ms, easing: 'cubic-bezier(.3,.1,.2,1)', fill: 'both' });
      g.animate([{ transform: P(a, k) }, { transform: P(mid, (k + k1) / 2 * 1.06), offset: .5 }, { transform: P(b, k1) }], { duration: ms, easing: 'cubic-bezier(.4,0,.15,1)', fill: 'both' }).finished.catch(() => { }).then(() => { real.style.visibility = ''; g.remove(); });
    }
    // 装上：盒子缩成一小格，划一道弧落进左边“已安装”
    function parcel(x, btn) {
      const orb = rail.querySelectorAll('.orb-i')[3], b = orb?.getBoundingClientRect(), src = btn?.closest('.good,.rk,.pod')?.querySelector('.box') || (ui.v === 'home' && btn?.closest('.h-say') ? ring?.now()?.querySelector('.box') : null) || body.querySelector('.spin .box'), a = src?.getBoundingClientRect(); if (calm() || !a?.width || !b?.width) return; const g = D.createElement('div'); g.className = 'flight'; g.innerHTML = box(x); g.style.cssText = '--bw:' + a.width + 'px;width:' + a.width + 'px;height:' + a.height + 'px'; dlg.append(g);
      const X = b.left + b.width / 2 - a.width / 2, Y = b.top + b.height / 2 - a.height / 2, s1 = 26 / a.width, K = [0, .2, .4, .6, .8, 1].map(t => { const q = 1 - t, mx = a.left * .4 + X * .6, my = Math.min(a.top, Y) - 90; return { transform: 'translate3d(' + (q * q * a.left + 2 * q * t * mx + t * t * X).toFixed(1) + 'px,' + (q * q * a.top + 2 * q * t * my + t * t * Y).toFixed(1) + 'px,0) scale(' + (1 + (s1 - 1) * Math.pow(t, .8)).toFixed(3) + ')', opacity: t === 1 ? .2 : 1 }; });
      g.querySelector('.b3').animate([{ transform: 'rotateY(0)' }, { transform: 'rotateX(14deg) rotateY(300deg)' }], { duration: 700, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'both' }); g.animate(K, { duration: 700, easing: 'cubic-bezier(.45,0,.5,1)', fill: 'both' }).finished.catch(() => { }).then(() => { g.remove(); if (gone) return; orb.animate([{ boxShadow: '0 0 0 0 rgba(240,176,83,.8)' }, { boxShadow: '0 0 0 18px rgba(240,176,83,0)' }], { duration: 560 }); orb.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.16)' }, { transform: 'scale(1)' }], { duration: 380, easing: 'ease-out' }); heminiSound.play('drop'); });
    }

    function toast(t, bad) { clearTimeout(timer); note.textContent = t; note.classList.toggle('err', !!bad); note.hidden = false; try { note.showPopover?.(); } catch { } note.classList.add('show'); if (bad) heminiSound.play('bad'); timer = setTimeout(() => { note.classList.remove('show'); timer = setTimeout(() => { try { note.hidePopover?.(); } catch { } note.hidden = true; }, 220); }, bad ? 3400 : 2300); }
    // 小窗：标题、正文、底下两个按钮。o.run 返回 false 时不关
    function confirm(o) { yes = o.run || null; ask.className = 'confirm-dlg' + (o.wide ? ' wide' : ''); ask.innerHTML = '<div class="dialogue"><header><div class="hd-title"><h2>' + o.title + '</h2></div></header><div class="detail">' + (o.html || '<p class="confirm-copy">' + o.text + '</p>') + '</div><footer class="modal-foot">' + (o.ok ? '<button type="button" class="verdict yes' + (o.calm ? '' : ' danger') + '" data-act="yes"><i></i>' + o.ok + '</button>' : '') + '<button type="button" class="verdict no" data-act="no"><i></i>' + (o.no || '取消') + '</button></footer></div>'; heminiForm.sheet(ask); ask.querySelector(o.calm ? '.yes,.no' : '.no').focus(); }
    // 使用条例：第一次来时先确认一遍；以后在设置里随时能看
    const articles = () => TERMS.parts.map(([h, l], i) => '<h4>' + '一二三四五六七八九'[i] + '、' + h + '</h4>' + l.map((p, j) => '<p><i>' + (j + 1) + '</i>' + esc(p) + '</p>').join('')).join('');
    function terms(then) {
      if (!then) return confirm({ title: TERMS.title, wide: 1, calm: 1, no: '关闭', html: '<div class="terms full" tabindex="0"><p class="date">' + TERMS.date + '</p>' + articles() + '</div>' });
      confirm({ title: TERMS.title, wide: 1, calm: 1, ok: '同意并继续', no: '暂不使用', html: '<div class="terms"><dl>' + TERMS.brief.map(([t, p]) => '<div><dt>' + t + '</dt><dd>' + esc(p) + '</dd></div>').join('') + '</dl><details><summary>查看完整条例</summary><div class="full" tabindex="0">' + articles() + '</div></details><label class="agree"><input type="checkbox"><span>' + TERMS.confirm + '</span></label></div>',
        run() { const c = ask.querySelector('.agree input'); if (!c.checked) { c.closest('.agree').setAttribute('data-miss', ''); c.focus(); heminiSound.play('bad'); return false; } heminiCloud.agree(); heminiSound.play('win'); then(); } });
    }
    const allowed = then => heminiCloud.agreed ? then() : terms(then);
    function unask() { yes = null; if (ask.open) { heminiForm.unsheet(ask); ask.close(); } }

    // ── 发布 ── 草稿也存在本机，刷新页面还在
    const blank = () => ({ art: 0, cat: 1, kind: 'text', name: '', desc: '', sample: '', about: '', keywords: '', trial: '', before: '', change: '', parts: [], adult: false }), DRAFT = 'hemini-workshop-draft-v2';
    if (!draftPending) try { const d = JSON.parse(W.localStorage.getItem(DRAFT)); if (d && typeof d === 'object') drafts = d; } catch { }
    const saveDrafts = () => { try { Object.keys(drafts).length ? W.localStorage.setItem(DRAFT, JSON.stringify(drafts)) : W.localStorage.removeItem(DRAFT); draftPending = false; return true; } catch { draftPending = true; return false; } };
    async function write(x, cat) {
      let from = null; if (x) { if (!x.shelf && !info.has(x.id)) { toast('正在读取作品内容'); try { await open_(x); } catch (e) { return toast(e.message, true); } if (gone) return; } const b = x.shelf ? x : info.get(x.id); from = { id: x.id, shelf: !!x.shelf, name: x.name, desc: x.desc, cat: x.cat, kind: x.kind, adult: x.adult, art: x.art, keywords: x.keywords, cover: x.cover || '', pic: x.pic || '', face: x.face || '', about: b.about || '', sample: b.content || '', trial: b.sample || '', before: b.before || '', parts: b.parts || [], change: '', version: x.version }; }
      const d = { ...blank(), ...(cat ? { cat: +cat } : {}), ...(drafts[x?.id || 'new'] || from || {}) }; if (!Object.hasOwn(KINDS, d.kind)) d.kind = 'text'; if (!(d.cat > 0 && CATS[d.cat])) d.cat = 1; visit({ v: 'write', root: 'own', draft: d }); ui.was = { ...d }; body.querySelector('[name=name]')?.focus({ preventScroll: true });
    }
    function keepDraft() { const d = ui.draft; if (d && Object.keys(d).some(k => d[k] !== ui.was?.[k])) { drafts[d.id || 'new'] = { ...d }; toast(saveDrafts() ? '草稿已保存' : '本机存储空间不足，草稿仅本次有效。'); } }
    // 封面：原图旁边再附一张 24 像素宽的小图。成人向作品的封面在查清之前，别人看到的是这张小图放大后的马赛克
    async function sendCover(src, adult) {
      const img = new W.Image(); img.src = src; await img.decode(); const c = D.createElement('canvas'), k = Math.min(24 / img.naturalWidth, 40 / img.naturalHeight); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k)); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
      const tiny = await new Promise(r => c.toBlob(r, 'image/png')), [h, b] = src.split(','), raw = W.atob(b), u = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) u[i] = raw.charCodeAt(i); const f = new W.FormData(); f.set('image', new W.Blob([u], { type: h.slice(5, h.indexOf(';')) })); f.set('tiny', tiny); f.set('adult', adult ? '1' : '0'); return (await heminiCloud.ask('PUT', 'cover', { raw: f, wait: 60000 })).cover;
    }
    let sending = false; function publish() {
      const d = ui.draft, miss = [['name', '作品名称'], ['desc', '简介'], ['sample', '作品内容']].find(([k]) => !String(d[k] || '').trim()); if (miss) { toast('请填写' + miss[1] + '。', true); body.querySelector('[name=' + miss[0] + ']')?.focus(); return; } if (!sending) allowed(() => send(d));
    }
    async function send(d) {
      try { checkContent(d.sample); if (d.kind === 'pack') packed(d); }
      catch (e) { return toast(e.message, true); }
      sending = ui.sending = true; draw(); const local = d.shelf ? stock.find(x => x.id === d.id) : null, up = d.id && !d.shelf; let v = null; try {
        let cover = d.face || ''; if (okCover(d.upload)) cover = await sendCover(d.upload, d.adult); else if (d.cover) { const b = await good200(await W.fetch(HOLD + d.cover)).blob(), t = await new Promise((ok, no) => { const r = new W.FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b); }); cover = await sendCover(await shrink(t), d.adult); }
        v = await heminiCloud.ask(up ? 'PUT' : 'POST', 'works' + (up ? '/' + d.id : ''), { wait: 90000, body: { name: d.name.trim(), author: signed(), cat: d.cat, kind: d.kind, summary: d.desc.trim(), about: d.about, content: d.sample, sample: d.trial, before: d.before, change: d.change, parts: d.kind === 'pack' && !d.parts?.length ? packed(d).map(p => p.name).slice(0, 6) : d.parts, keywords: d.keywords, adult: d.adult, art: d.art, cover } });
      } catch (e) { sending = false; if (gone || !ui) return; ui.sending = false; draw(); const k = Object.keys(e.fields || {})[0], n = { summary: 'desc', content: 'sample' }[k] || k; toast(e.message, true); if (n) body.querySelector('[name=' + n + ']')?.focus(); return; }
      sending = false; if (ui) ui.sending = false; Reflect.deleteProperty(drafts, d.id || 'new'); saveDrafts(); info.delete(v.id); const x = fromCloud({ ...v, state: v.kept ? 'live' : v.state, report: v.kept ? { next: v } : v }); myWorks = [x, ...myWorks.filter(y => y.id !== x.id)]; myIds.add(x.id); wares = wares.filter(y => y.id !== x.id); if (x.state === 'live') wares.unshift(x);
      if (local) { change(l => l.filter(y => y.id !== local.id)).then(() => drop(local.cover)).catch(() => { }); } if (gone || !ui) return; ui.draft = null; ui.trail = [{ v: 'own', cat: 0, order: 'votes', term: '', id: '', maker: '', root: 'own', scroll: 0 }]; visit({ v: 'work', id: x.id, root: 'own' }, { keep: false, sound: v.state === 'hold' ? 'bad' : 'win' }); turn?.from(-384); fill(x, true);
      toast(v.state === 'hold' ? '未通过检查，请查看原因' : v.state === 'wait' ? '正在检查，完成后自动上架' : v.same ? '内容没有变化' : up ? '新版本已发布' : '已发布', v.state === 'hold');
    }
    let importId = 0;
    async function take(f, kind) {
      try {
        if (kind === 'cover') { if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type) || f.size > 4194304) throw Error('请选择 4 MB 以内的 PNG、JPG 或 WebP 图片。'); const url = await new Promise((ok, no) => { const r = new W.FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(Error('图片读取失败，请更换一张。')); r.readAsDataURL(f); }), small = await shrink(url).catch(() => { throw Error('图片读取失败，请更换一张。'); }); if (ui?.draft) { Object.assign(ui.draft, { upload: small, cover: '', pic: '', face: '' }); draw(); } return; }
        const d = ui?.draft; if (!d || sending) return;
        const serial = ++importId, before = { ...d };
        const next = await readFiles(d, kind === 'many' ? f : [f]);
        if (gone || ui?.draft !== d || serial !== importId || sending) return;
        if (d.kind !== before.kind || Object.keys(next).some(k => d[k] !== before[k])) return toast('作品内容已变，请重新选择文件。', true);
        Object.assign(d, next); draw();
        for (const n of ['name', 'desc', 'about', 'keywords', 'trial']) {
          const e = body.querySelector('[name=' + n + ']'); if (e && Object.hasOwn(next, n)) e.value = d[n];
        }
        heminiSound.play('drop'); toast(kind === 'many' && f.length > 1 ? '已导入 ' + f.length + ' 个文件' : '文件已导入');
      } catch (e) { if (!gone) toast(e.message || '文件读取失败', true); }
    }
    async function out(x) { let upload = null; const from = x.cover ? HOLD + x.cover : x.pic; if (from) try { const f = await good200(await W.fetch(from)).blob(); upload = await new Promise((ok, no) => { const q = new W.FileReader(); q.onload = () => ok(q.result); q.onerror = no; q.readAsDataURL(f); }); } catch { } let b; try { b = await open_(x); } catch (e) { return toast(e.message, true); } const { name, desc, kind, art, cat, adult, author, version, keywords } = x, f = new W.Blob([JSON.stringify({ format: 'hemini-local-work-1', work: { name, desc, sample: b.content, trial: b.sample, kind, art, cat, adult, author, version, about: b.about, keywords, parts: b.parts, change: b.change, before: b.before, upload } }, null, 2)], { type: 'application/json' }), a = D.createElement('a'); a.href = W.URL.createObjectURL(f); a.download = name.replace(/[\\/:*?"<>|]/g, '_') + '.json'; a.click(); setTimeout(() => W.URL.revokeObjectURL(a.href), 10000); }

    // ── 装、停、更新 ──
    const SAID = { text: '已安装，下条回复生效', regex: '已安装，当前聊天已更新', world: '已安装，世界书已全局启用', css: '已安装', script: '已安装并开始运行', kit: '已添加至「我的方案」', pack: '已安装' }, KEEN = ['net', 'chat', 'settings', 'kill', 'plant', 'remote', 'drift', 'secret', 'eval', 'murky', 'wasm'];
    // 和装的时候同意过的比，多了什么：新的权限、新的网址
    const fresher = (now, old) => (now || []).filter(c => { if (!KEEN.includes(c.id)) return false; const o = (old || []).find(q => q.id === c.id); return !o || (c.hosts || []).some(h => !(o.hosts || []).includes(h)) || (c.more || 0) > (o.more || 0); });
    // 要读聊天、联网、改东西的脚本，装之前列给他看一眼；更新时多出来的权限也要再问一次；没有这些的直接装
    async function apply(cmd, x, btn) {
      const it = had(x.id); if (cmd === 'install') { if (BADGE[x.state] || it?.version === x.version && !x.shelf || x.busy) return; let b; x.busy = true; try { b = await open_(x, true); } catch (e) { if (!gone) toast('安装失败：' + (e.message || e), true); return; } finally { x.busy = false; } if (gone) return; if (it?.version === x.version && !x.shelf) return draw();
        const l = x.shelf ? [] : fresher(x.caps, it?.caps); if (!l.length) return put_(x, btn, false, b); return confirm({ title: (it ? '更新「' : '安装「') + esc(x.name) + '」', calm: 1, ok: it ? '更新' : '安装', html: '<div class="grant"><p>' + (it ? '新版本增加了以下权限：' : '此作品包含代码，运行后可以：') + '</p>' + capList(l) + '</div>', run() { put_(x, btn, false, b); } }); }
      if (!it) return; if (cmd === 'uninstall') { heminiSound.play('pick'); return doing(x, () => heminiWorks.remove(x.id), r => r?.kept?.length ? '已卸载。' + r.kept.join('、') + '曾被修改，已保留。' : '已卸载'); } if (cmd === 'toggle') { heminiSound.play('switch', it.enabled ? 0 : 1); return doing(x, () => heminiWorks.toggle(x.id, !it.enabled), it.enabled ? '已停用' : '已启用'); } if (cmd === 'roll' && it.previous) { heminiSound.play('undo'); return doing(x, () => heminiWorks.back(x.id), '已恢复到 v' + it.previous); }
    }
    async function doing(x, fn, say) { try { const r = await fn(); heminiCloud.soon(); if (gone) return; draw(); toast(typeof say === 'function' ? say(r) : say); } catch (e) { if (!gone) { draw(); toast(e.message || String(e), true); } } }
    async function put_(x, btn, quiet, got) {
      const it = had(x.id); if (x.busy) return; x.busy = true; hush = W.performance.now() + 450; if (!quiet) parcel(x, btn); try { const b = got || await open_(x, true), { talk, notes, hosts, passed, hash, ...core } = b, done = await heminiWorks.install(x, core); if (!x.shelf) heminiCloud.ask('POST', 'works/' + x.id + '/install').then(() => { if (it) return; x.downloads++; if (!gone && !ui.draft) draw(); }, () => { }); heminiCloud.soon(); if (gone) return true; draw(); if (!quiet) { heminiSound.play('win'); toast(it ? '已更新到 v' + x.version + (done.kept?.length ? '。' + done.kept.join('、') + '曾被修改，已保留。' : '') : SAID[x.kind]); } return true; }
      catch (e) { if (!gone) { draw(); toast('安装失败：' + (e.message || e), true); } return false; } finally { x.busy = false; }
    }
    function flipView(k) {
      if (ui.side === k) return; const el = body.querySelector('.d-text'), before = el.innerHTML, h0 = el.offsetHeight; ui.side = k; heminiSound.play('switch', k === 'after' ? 1 : 0); draw(); const next = body.querySelector('.d-text'); if (calm() || !next) return;
      // 一道光从上往下扫过去，扫到哪儿，字就换到哪儿
      const ghost = D.createElement('div'); ghost.className = 'd-text ghost'; ghost.innerHTML = before; const line = D.createElement('i'); line.className = 'scan'; next.append(ghost, line); const o = { duration: 620, easing: 'cubic-bezier(.4,0,.3,1)', fill: 'both' }, done = () => { ghost.remove(); line.remove(); }; next.animate([{ height: h0 + 'px' }, { height: next.offsetHeight + 'px' }], { duration: 420, easing: 'cubic-bezier(.3,0,.2,1)' }); ghost.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(100% 0 0 0)' }], o); line.animate([{ top: '0%', opacity: 1 }, { top: '100%', opacity: 1, offset: .96 }, { top: '100%', opacity: 0 }], o).finished.then(done, done);
    }
    function slide(k, d) { const c = cases.find(q => q.el.dataset.case === k); if (!c) return; const cols = +W.getComputedStyle(c.el).getPropertyValue('--cols') || 7, max = Math.max(0, +c.el.dataset.n - cols), was = ui.slide[k] || 0, to = Math.max(0, Math.min(max, was + d * Math.max(1, cols - 1))); if (to === was) return; ui.slide[k] = to; heminiSound.play('move', .5); c.el.querySelector('.track').style.setProperty('--at', to); measure(); }

    async function enter(k) {
      if (ui.acctBusy) return; const v = typed(), no = (n, t) => { ui.acctWhy = t; ui.acctBad = n; draw(); body.querySelector('.acct [name=' + n + ']')?.focus(); heminiSound.play('bad'); };
      if ('login' in v && !/^[\p{L}\p{N}_-]{2,20}$/u.test(v.login.trim())) return no('login', '账号名需为 2 到 20 个字符，可使用文字、数字、下划线和短横线。'); if (k !== 'login' && v.pass.length < 8) return no('pass', '密码至少 8 位。'); if (k === 'login' && !v.pass) return no('pass', '请输入密码。'); if (k === 'signup' && v.pass !== v.again) return no('again', '两次输入的密码不一致。');
      ui.acctBusy = true; ui.acctWhy = ui.acctBad = ''; draw(); try { let r; if (k === 'signup') r = await heminiCloud.signup(v.login.trim(), v.pass); else if (k === 'login') r = await heminiCloud.login(v.login.trim(), v.pass); else if (k === 'rescue') r = await heminiCloud.rescue(v.login.trim(), v.code.trim(), v.pass); else await heminiCloud.repass(v.old, v.pass); if (r?.rescue) { data.rescue = r.rescue; persist(); } if (gone || !ui) { if (r?.rescue) try { W.toastr?.info('恢复码已保留，请打开创意工坊设置查看并保存。', '创意工坊', { timeOut: 12000 }); } catch { } return; } ui.acctBusy = false; ui.acct = ''; ui.acctHeld = null; ui.code = r?.rescue || ''; heminiSound.play('win'); draw(); toast({ signup: '账号已注册', login: '已登录', rescue: '密码已重设', repass: '密码已修改' }[k]); if (k !== 'repass') { await mineNow(); await syncNow(); } }
      catch (e) { if (gone || !ui) return; ui.acctBusy = false; no(Object.keys(e.fields || {})[0] || (k === 'repass' ? 'old' : k === 'rescue' ? 'code' : 'login'), e.message); }
    }
    async function syncNow(loud) { ui.syncing = true; if (!gone) draw(); try { await heminiCloud.sync(); if (loud && !gone) toast('同步完成'); } catch (e) { if (!gone) toast('同步失败：' + e.message, true); } ui.syncing = false; if (!gone) draw(); }
    function run(cmd, a, b, e, btn) {
      const x = a && find(a); switch (cmd) {
        case 'none': return; case 'close': return close(e); case 'panel': close(e); setTimeout(() => { if (!runtimeDisposed) openPanel(); }, 240); return; case 'go': return goto(a); case 'back': return leave(); case 'open': return open(a, btn);
        case 'cat': if (ui.v === 'home' || ui.v === 'work') { visit({ v: 'browse', cat: +a, root: 'home', order: 'votes' }); return; } ui.cat = +a; heminiSound.play('page'); draw({ turned: true }); return;
        case 'order': return visit({ v: 'browse', order: a, root: 'home' }); case 'tag': visit({ v: 'browse', term: a, root: 'home' }); return; case 'maker': return visit({ v: 'browse', maker: a, root: ui.root || 'home' }); case 'pack': return visit({ v: 'browse', pack: a, root: 'home' });
        case 'rank': if (ui.v === 'rank') { ui.order = a; heminiSound.play('page'); draw({ turned: true }); return; } return visit({ v: 'rank', order: a, root: 'rank' }); case 'slide': return slide(a, +b); case 'clear': ui.cat = 0; ui.term = ''; seek.value = ''; return draw({ turned: true });
        case 'like': case 'save': { if (!x) return; const l = cmd === 'like' ? data.liked : data.saved, i = l.indexOf(a), on = i < 0; on ? l.push(a) : l.splice(i, 1); if (cmd === 'save') (data.marks ||= {})[a] = on ? Date.now() : -Date.now(); persist(); heminiSound.play('pick'); if (on && btn && !calm()) heminiFx.burst(btn.getBoundingClientRect(), host); if (cmd === 'like') { x.likes = Math.max(0, x.likes + (on ? 1 : -1)); x.week = Math.max(0, x.week + (on ? 1 : -1)); heminiCloud.ask('POST', 'works/' + a + '/like', { body: { on } }).then(v => { x.likes = v.likes; x.week = v.week; if (!gone) draw(); }, e => { const j = l.indexOf(a); on ? j >= 0 && l.splice(j, 1) : j < 0 && l.push(a); x.likes = Math.max(0, x.likes + (on ? -1 : 1)); x.week = Math.max(0, x.week + (on ? -1 : 1)); persist(); if (!gone) { draw(); toast(e.message, true); } }); } draw(); if (cmd === 'save') toast(on ? '已收藏' : '已取消收藏'); return; }
        case 'install': case 'toggle': case 'uninstall': case 'roll': return x && apply(cmd, x, btn); case 'renew': { (async () => { let n = 0, ask = 0; for (const y of stale()) { let b; try { b = await open_(y, true); } catch { continue; } if (fresher(y.caps, had(y.id)?.caps).length) ask++; else if (await put_(y, null, true, b)) n++; } if (gone || !n && !ask) return; if (n) heminiSound.play('win'); draw(); toast((n ? '已更新 ' + n + ' 件作品' : '') + (ask ? (n ? '。另有 ' : '有 ') + ask + ' 件作品增加了权限，请逐件更新。' : '')); })(); return; } case 'view': return flipView(a);
        case 'speak': { const i = body.querySelector('[name=speak]'), t = i?.value.trim(); if (!t) { i?.focus(); return; } return allowed(async () => { try { const v = await heminiCloud.ask('POST', 'works/' + a + '/talks', { body: { text: t, name: signed() } }); info.get(a)?.talk.unshift(v); if (gone) return; i.value = ''; heminiSound.play('pick'); draw(); toast('评价已发表'); } catch (e) { if (!gone) toast(e.message, true); } }); }
        case 'hush': return void heminiCloud.ask('DELETE', 'talks/' + b).then(() => { const q = info.get(a); if (q) q.talk = q.talk.filter(t => t.id !== b); if (gone) return; heminiSound.play('pick'); draw(); }, e => { if (!gone) toast(e.message, true); });
        case 'again': net = net === 'load' ? net : 'off'; stockUp(); return draw(); case 'reload': return void fill(x, true); case 'unfold': {
          ui.open.set(+a, +b || 0); draw(); const el = body.querySelector('[data-key="full' + (+a) + '"]'); if (el) el.scrollTop = 0; return;
        }
        case 'copyPart': {
          const work = find(ui.id), item = work && (work.shelf ? work : info.get(work.id));
          if (!item || !W.navigator.clipboard) return toast('无法复制，请手动复制。', true);
          return W.navigator.clipboard.writeText(previewItems(work, item)[+a].content).then(() => toast('已复制全文'), () => toast('复制失败，请手动复制。', true));
        } case 'terms': return terms(); case 'tour': return void (ui.draft ? Promise.resolve() : write(null, '')).then(() => ui?.lesson(true)); case 'copy': W.navigator.clipboard?.writeText(a).then(() => toast('已复制'), () => toast('复制失败，请手动复制', true)); return;
        case 'cli': return confirm({ title: '使用命令行发布', wide: 1, calm: 1, no: '关闭', html: '<div class="cli"><p>适合使用命令行或 AI 助手发布作品，需要 Node.js 18 或更高版本。</p>' + [['下载工具', 'curl -O ' + heminiCloud.page('/hemini-workshop.mjs')], ['查看说明', 'node hemini-workshop.mjs guide'], ['发布作品', 'node hemini-workshop.mjs publish ./作品文件夹']].map(([t, c]) => '<div><span>' + t + '</span><code>' + esc(c) + '</code>' + act('copy|' + c, '复制', 'txt') + '</div>').join('') + '</div>' });
        case 'plea': { const i = body.querySelector('[name=plea]'), t = i?.value.trim(); if (!t) { i?.focus(); return; } btn.disabled = true; return void heminiCloud.ask('POST', 'works/' + a + '/recheck', { body: { text: t }, wait: 60000 }).then(async v => { if (v.ok) await mineNow(); if (gone) return; info.delete(a); draw(); fill(find(a), true); heminiSound.play(v.ok ? 'win' : 'bad'); toast(v.ok ? '复核通过，作品已上架' : v.why, !v.ok); }, e => { if (!gone) { draw(); toast(e.message, true); } }).finally(() => { btn.disabled = false; }); }
        case 'report': return confirm({ title: '举报作品', ok: '提交', html: '<div class="report"><div class="chips" role="radiogroup">' + [['code', '代码有害'], ['minor', '涉及未成年人'], ['cover', '封面违规'], ['steal', '侵犯版权'], ['other', '其他']].map(([k, t], i) => '<label><input type="radio" name="why" value="' + k + '"' + (i ? '' : ' checked') + '><span>' + t + '</span></label>').join('') + '</div><textarea maxlength="300" placeholder="补充说明（可选）"></textarea></div>', run() { const why = ask.querySelector('[name=why]:checked').value, text = ask.querySelector('textarea').value; heminiCloud.ask('POST', 'works/' + a + '/report', { body: { why, text } }).then(() => { if (!gone) toast('已提交举报'); }, e => { if (!gone) toast(e.message, true); }); } });
        case 'kit': { const k = heminiKits.get(a); if (!k || !ui.draft) return; Object.assign(ui.draft, { kit: a, sample: JSON.stringify({ name: k.name, state: k.state }, null, 1) }); if (!ui.draft.name.trim()) ui.draft.name = k.name; heminiSound.play('pick'); return draw(); } case 'unpack': { const l = packed(ui.draft).slice(); l.splice(+a, 1); ui.draft.sample = l.length ? JSON.stringify({ format: 'hemini-pack-1', items: l }) : ''; heminiSound.play('pick'); return draw(); }
        // 账号
        case 'acct': if (a === 'coded') { ui.code = ''; Reflect.deleteProperty(data, 'rescue'); persist(); heminiSound.play('pick'); return draw(); } if (a === 'signup' && !heminiCloud.agreed) return terms(() => run('acct', 'signup')); { const name = body.querySelector('.acct [name=login]')?.value; ui.acct = a; ui.acctHeld = a && name ? { login: name } : null; } ui.acctWhy = ui.acctBad = ''; heminiSound.play('page'); draw(); body.querySelector('.acct input')?.focus(); return; case 'acctgo': return void enter(a); case 'sync': return void syncNow(true);
        case 'signout': return confirm({ title: '退出登录', text: '退出后，本机的预设方案、收藏和已安装的作品会保留，但不再同步。', ok: '退出登录', run() { heminiCloud.logout().then(() => { myWorks = []; myIds = new Set(); data.liked = []; persist(); if (!gone) { draw(); toast('已退出登录'); } }); } });
        case 'erase': return confirm({ title: '注销账号', text: '将永久删除账号、同步内容、评价和点赞，并下架已发布的全部作品，无法恢复。本机的预设方案和已安装的作品不受影响。', ok: '注销账号', ...(heminiCloud.me.login ? { html: '<p class="confirm-copy">将永久删除账号、同步内容、评价和点赞，并下架已发布的全部作品，无法恢复。本机的预设方案和已安装的作品不受影响。</p><label class="field"><span>输入密码以确认</span><input name="pass" type="password" maxlength="60" autocomplete="current-password"></label>' } : {}), run() { heminiCloud.close(ask.querySelector('[name=pass]')?.value || '').then(() => { myWorks = []; myIds = new Set(); data.liked = []; persist(); if (!gone) { draw(); toast('账号已注销'); stockUp(); } }, e => { if (!gone) toast(e.message, true); }); } });
        case 'write': return void write(null, a).then(() => ui?.lesson()); case 'edit': return void write(x); case 'export': return x && out(x); case 'leave': return leave(); case 'publish': return publish();
        case 'art': Object.assign(ui.draft, { art: +a, upload: null, cover: '', pic: '', face: '' }); heminiSound.play('move', .5); return draw(); case 'upload': file.accept = 'image/jpeg,image/png,image/webp'; file.multiple = false; file.dataset.k = 'cover'; return file.click(); case 'load': file.accept = '.json,.txt,.md,.js,.mjs,.css,text/plain,application/json'; file.multiple = true; file.dataset.k = 'many'; return file.click();
        case 'set': if (a === 'adult') ui.draft.adult = !ui.draft.adult; else { const was = ui.draft.kind; ui.draft[a] = a === 'cat' ? +b : b; if (a === 'kind' && (was === 'pack') !== (b === 'pack')) ui.draft.sample = ''; } heminiSound.play('pick'); return draw(); case 'adult': { const go = () => { data.adult = !data.adult; persist(); heminiSound.play('switch', data.adult ? 1 : 0); draw(); }; return data.adult ? go() : allowed(go); }
        case 'remove': return x && confirm({ title: '删除作品', text: '将' + (x.shelf ? '从本机删除' : '从创意工坊下架并删除') + '「' + esc(x.name) + '」，无法恢复。' + (x.shelf ? '' : '已安装的玩家可以继续使用。'), ok: '删除', async run() { try { if (x.shelf) { await change(l => l.filter(y => y.id !== a)); drop(x.cover); } else { await heminiCloud.ask('DELETE', 'works/' + a); myWorks = myWorks.filter(y => y.id !== a); wares = wares.filter(y => y.id !== a); myIds.delete(a); } } catch (e) { if (!gone) toast('删除失败：' + (e.message || e), true); return; } Reflect.deleteProperty(drafts, a); saveDrafts(); if (gone) return; goto('own'); toast('作品已删除'); } });
      }
    }
    root.addEventListener('click', e => { const b = e.target.closest?.('[data-act]'); if (!b || b.disabled) return; const [cmd, a, c] = b.dataset.act.split('|'); if (cmd === 'open' && W.performance.now() < hush) return; if (cmd === 'yes' || cmd === 'no') { const f = yes; if (cmd === 'yes' && f && f() === false) return; if (ask.open && (cmd === 'no' || yes === f)) unask(); return; } run(cmd, a, c, e, b); });
    // 搜索：打字就出结果；空着点进去，给几个常用标签
    function search() { const t = seek.value.trim(); hint.hidden = !!t; if (t === ui.term) return; if (!['browse', 'saved', 'installed'].includes(ui.v) || ui.maker) { if (!t) return; visit({ v: 'browse', term: t, root: 'home' }, { sound: '' }); return; } ui.term = t; draw(); page.scrollTop = 0; }
    function tips() { if (seek.value.trim()) return; const m = new Map(); for (const x of shown()) for (const k of String(x.keywords || '').split(/\s+/)) if (k && !CATS.includes(k)) m.set(k, (m.get(k) || 0) + 1 + weekly(x) / 4000); hint.innerHTML = '<small>常用标签</small><p class="tags">' + [...m].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k]) => act('tag|' + k, esc(k))).join('') + '</p>'; hint.hidden = false; }
    seek.addEventListener('focus', tips); dlg.addEventListener('pointerdown', e => { if (!e.target.closest('.seek')) hint.hidden = true; });
    root.addEventListener('input', e => { const t = e.target; if (t === seek) { if (!e.isComposing) search(); return; } if (t.name === 'author') { data.author = t.value.trim(); persist(); heminiCloud.rename(data.author); return; } if (t.closest('.agree')) t.closest('.agree').removeAttribute('data-miss'); if (ui.draft && t.name && Object.hasOwn(ui.draft, t.name)) { ui.draft[t.name] = t.value; if (t === editor) { edited = ui.draft.sample; return; } clearTimeout(at); at = setTimeout(() => { if (!gone && ui.draft) draw(); }, 90); } });
    root.addEventListener('compositionend', e => { if (e.target === seek) search(); });
    root.addEventListener('change', e => { if (e.target === file) { const l = [...file.files || []], k = file.dataset.k; file.value = ''; if (l.length) take(k === 'many' ? l : l[0], k); return; } if (e.target.closest('.order')) { ui.order = e.target.value; heminiSound.play('page'); draw({ turned: true }); } });
    // 封面解不开（比如很旧的浏览器）：换成自动排的那张
    root.addEventListener('error', e => { const i = e.target; if (i?.nodeName === 'IMG' && i.dataset.for) { const x = find(i.dataset.for); if (x) i.outerHTML = auto(x); } }, true);
    dlg.addEventListener('submit', e => { e.preventDefault(); if (e.target.classList.contains('speak')) run('speak', ui.id); if (e.target.classList.contains('plea')) e.target.querySelector('[data-act]').click(); if (e.target.dataset.form) enter(e.target.dataset.form); }); root.addEventListener('toggle', e => { if (e.target.classList?.contains('extra')) ui.extra = e.target.open; }, true);

    // 工坊开着的时候，按键全归它，不漏到底下的酒馆。挂在最外面，这样焦点掉了快捷键也照样能用
    const near = d => { const all = [...body.querySelectorAll('.g-box,.rk-b,.stall,.pack,.maker')].filter(b => { const r = b.getBoundingClientRect(); return r.width && r.right > 60 && r.left < W.innerWidth; }), t = root.activeElement, i = all.indexOf(t); if (i < 0) return all.find(b => b.getBoundingClientRect().top > 76); const c = q => { const r = q.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, [x, y] = c(t); let best = null, m = 1e9; for (const b of all) { if (b === t) continue; const [u, v] = c(b), dx = u - x, dy = v - y, go = d === 'l' ? -dx : d === 'r' ? dx : d === 'u' ? -dy : dy, off = d === 'l' || d === 'r' ? Math.abs(dy) : Math.abs(dx); if (go < 8 || (d === 'l' || d === 'r') && off > 60) continue; const s = go + off * 2; if (s < m) { m = s; best = b; } } return best; };
    const picking = () => { try { return !!root.querySelector('select:open'); } catch { return false; } };
    const keys = e => {
      if (heminiPick.open) return; if (picking()) return e.stopImmediatePropagation();   // 下拉展开着，上下键和回车归它
      if (gone) return; e.stopImmediatePropagation(); if (e.isComposing) return; const t = root.activeElement, typing = t?.matches?.('input:not([type=file]),textarea,select');
      if (ask.open) { if (e.key === 'Escape') { e.preventDefault(); unask(); } return; }
      if (coach && e.key === 'Escape') { e.preventDefault(); coach.stop(); return; }
      if (e.key === 'Escape') { e.preventDefault(); if (t === seek) { const had = !!seek.value; seek.value = ''; hint.hidden = true; seek.blur(); if (had && ui.term) search(); return; } if (typing && !ui.draft) return t.blur(); if (ui.acct) return run('acct', ''); if (ui.draft || ui.v === 'work' || ui.maker || ui.trail.length && ui.v === 'browse') return leave(); return close(); }
      if (e.metaKey || e.ctrlKey || e.altKey) return; if (e.key === '/' && !typing) { e.preventDefault(); seek.focus(); return seek.select(); } if (e.key === 'Enter' && t === seek) { e.preventDefault(); hint.hidden = true; near()?.focus(); return; } if (typing) return;
      if (/^[1-6]$/.test(e.key)) return goto(RAIL[e.key - 1][0]); const d = { ArrowLeft: 'l', ArrowRight: 'r', ArrowUp: 'u', ArrowDown: 'd' }[e.key]; if (!d || t?.closest?.('[role=radiogroup]') && false) return;
      if (turn && t === turn.el && (d === 'l' || d === 'r')) { e.preventDefault(); return turn.step(d === 'l' ? -1 : 1); } if (ring && ui.v === 'home' && page.scrollTop < 260 && (d === 'l' || d === 'r') && !t?.closest?.('.stalls,.case,.boards')) { e.preventDefault(); return void ring.step(d === 'l' ? -1 : 1); } if (ui.v === 'settings' || ui.draft) return;
      const n = near(d); if (n) { e.preventDefault(); n.focus({ preventScroll: true }); n.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: calm() ? 'instant' : 'smooth' }); heminiSound.play('move', .5); }
    }, mute = e => { if (!gone) e.stopImmediatePropagation(); };
    W.addEventListener('keydown', keys, true); W.addEventListener('keyup', mute, true); W.addEventListener('keypress', mute, true);
    dlg.addEventListener('cancel', e => e.preventDefault()); ask.addEventListener('cancel', e => { e.preventDefault(); unask(); });
    // 指着哪只盒子，哪只就朝你转过来一点
    if (hover) dlg.addEventListener('pointermove', e => { street.point(e.clientX / W.innerWidth * 2 - 1, e.clientY / W.innerHeight * 2 - 1); const b = e.target.closest?.('.good,.pod,.hold[data-on]')?.querySelector('.box'); if (!b) return; const r = b.getBoundingClientRect(); b.style.setProperty('--ry', ((e.clientX - r.left) / r.width * 2 - 1).toFixed(2)); b.style.setProperty('--rx', ((e.clientY - r.top) / r.height * 2 - 1).toFixed(2)); }, { passive: true });
    const size = new W.ResizeObserver(() => { if (gone) return; street.size(); ring?.place(); measure(); gaze(); }); size.observe(dlg);

    // 开着的时候每几秒看一眼清单：命令行发布了新作品，货架上自己就多出一件
    let watch = 0, first = true, moved0 = false; const tell = l => { ui.came = new Set(l.map(x => x.id)); draw(); ui.came = null; heminiSound.play('drop'); toast(l.length > 1 ? '本机新增 ' + l.length + ' 件作品' : '本机作品已更新：' + l[0].name); };
    const peek = async () => {
      if (gone) return; try { if (!D.hidden && !ui.draft && !sending) { const was = new Map(stock.map(x => [x.id, x.version])), diff = await alone(pull); if (gone) return; if (!moved0 && old?.own?.length) { moved0 = true; await migrate(); if (gone) return; draw(); } else if (diff) { const came = stock.filter(x => was.get(x.id) !== x.version); if (ui.v === 'work' && !find(ui.id)) goto('own'); else if (first || !came.length) draw(); else tell(came); } first = false; } }
      catch (e) { if (first) console.warn('[Hemini 工坊] 无法读取本机作品：' + (e.message || e)); first = false; } finally { if (!gone) watch = setTimeout(peek, 4000); }
    };

    // ── 开和关 ── 从你点的那颗按钮张开一个圆，圆里就是这条街；关掉时原路收回去
    let from = null; const span = p => Math.hypot(Math.max(p.x, W.innerWidth - p.x), Math.max(p.y, W.innerHeight - p.y)) + 20;
    function close(e) {
      if (gone) return; keepDraft(); const p = from || { x: W.innerWidth / 2, y: W.innerHeight / 2 }, r = [...body.querySelectorAll('.good .box,.hold .box,.stall,.board,.pack,.buy,.spin .box,.pod .box')].map(b => b.getBoundingClientRect()).filter(q => q.width > 20 && q.top < W.innerHeight - 10 && q.bottom > 80 && q.left < W.innerWidth && q.right > 0).slice(0, 26); heminiSound.play('close'); heminiFx.shatter(r, host, e?.clientX || e?.clientY ? { x: e.clientX, y: e.clientY } : p); gone = true; W.removeEventListener('keydown', keys, true); W.removeEventListener('keyup', mute, true); W.removeEventListener('keypress', mute, true);
      if (calm()) return end();
      // 圆一开始收，后面的聊天就亮回来，键盘也交还：先改名，浮城主题看见就动手
      ui.leaving = true; host.id = 'hemini-shop-host-out'; free(); street.leave(); dlg.style.pointerEvents = 'none'; dlg.setAttribute('data-shut', ''); dlg.animate([{ clipPath: 'circle(' + span(p) + 'px at ' + p.x + 'px ' + p.y + 'px)' }, { clipPath: 'circle(0px at ' + p.x + 'px ' + p.y + 'px)' }], { duration: 420, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'both' }).finished.then(end, end);
    }
    let freed = false; function free() { if (freed) return; freed = true; lower(); sitBack(back); }
    let ended = false; function end() { if (ended) return; ended = gone = true; free(); W.removeEventListener('keydown', keys, true); W.removeEventListener('keyup', mute, true); W.removeEventListener('keypress', mute, true); clearTimeout(timer); clearTimeout(at); clearTimeout(watch); size.disconnect(); coach?.stop(); ring?.stop(); turn?.stop(); street.end(); heminiForm.stop(); try { ask.open && ask.close(); dlg.open && dlg.close(); } catch { } host.remove(); ui = null; }
    ui.end = end; const tap = tapNow(); from = tap ? { x: tap.x, y: tap.y } : null; if (!calm()) dlg.setAttribute('data-open', ''); if (lite) ease(); draw(); const lower = heminiForm.raise(dlg); dlg.focus({ preventScroll: true }); street.size(); gaze(true); measure();
    // ── 第一次来 ── 先确认条例，再推荐注册一个账号（不注册也照样能用），别的不讲；等第一次发布作品时，再带着走一遍怎么发
    const SHOP_SEEN = 'hemini-guide-shop-v1', PUB_SEEN = 'hemini-guide-shop-pub-v1', met = k => { try { return W.localStorage.getItem(k) === '1'; } catch { return true; } }, meet = k => { try { W.localStorage.setItem(k, '1'); } catch { } };
    const join = () => { meet(SHOP_SEEN); if (gone || heminiCloud.me.login || ui.draft) return; const T = COACH_TEXT.shop.join; confirm({ title: T.title, text: esc(T.lead), ok: T.yes, no: T.no, calm: 1, run() { goto('settings'); void run('acct', 'signup'); } }); };
    ui.lesson = force => { if (coach || gone || !ui.draft || !force && met(PUB_SEEN)) return; meet(PUB_SEEN); wait(() => { if (coach || gone || !ui.draft) return; const see = s => () => body.querySelector(s), into = s => () => body.querySelector(s)?.scrollIntoView({ block: 'center' }); coach = heminiCoach.run({ root: dlg, words: COACH_TEXT.shop, steps: [{ at: see('.wr-a'), side: 'right', enter: into('.wr-a') }, { at: see('.wr-b .tall'), side: 'left', enter: into('.wr-b .tall') }, { at: see('[data-act="publish"]'), side: 'bottom', enter: into('[data-act="publish"]') }], onEnd() { coach = null; } }); }, 650); };
    if (!heminiCloud.agreed) wait(() => terms(() => { if (!met(SHOP_SEEN)) wait(join, 700); }), calm() ? 60 : 900); else if (!met(SHOP_SEEN) && ui.v === 'home') wait(join, calm() ? 200 : 1900); stockUp(); peek(); heminiSound.play('open'); if (calm()) return; street.enter(); ring?.unfold(); wait(() => pulse(1100), 120); const p = from || { x: W.innerWidth / 2, y: W.innerHeight / 2 }; dlg.style.setProperty('--ox', p.x + 'px'); dlg.style.setProperty('--oy', p.y + 'px'); dlg.animate([{ clipPath: 'circle(0px at ' + p.x + 'px ' + p.y + 'px)' }, { clipPath: 'circle(' + span(p) + 'px at ' + p.x + 'px ' + p.y + 'px)' }], { duration: 760, easing: 'cubic-bezier(.45,0,.12,1)' }); // 圆边的光：小小一张放大了用，省显存。裁切是逐帧算的，所以光圈也带一个不能提前算好的属性，两边才会一帧不差
    const gate = D.createElement('i'), R = span(p); gate.className = 'gate'; gate.style.cssText = 'left:' + (p.x - 320) + 'px;top:' + (p.y - 320) + 'px'; dlg.append(gate); const done = () => gate.remove(); gate.animate([{ transform: 'scale(0)', opacity: 1, outlineOffset: '0px' }, { transform: 'scale(' + (R / 320).toFixed(4) + ')', opacity: .55, outlineOffset: '1px' }], { duration: 760, easing: 'cubic-bezier(.45,0,.12,1)', fill: 'both' }).finished.then(done, done); wait(() => dlg.removeAttribute('data-open'), 1500);
    // 下面的内容等开门的动画走完、浏览器闲下来再摆；玩家先往下滚了就马上摆
    const more = () => { if (gone || !part) return; part = false; page.removeEventListener('scroll', more); if (ui.v === 'home') draw(); }; page.addEventListener('scroll', more, { passive: true, once: true }); wait(() => { W.requestIdleCallback ? W.requestIdleCallback(more, { timeout: 600 }) : more(); }, 1000);
  }
  cleanupFns.push(() => ui?.end());
  // 先把清单读好，打开工坊时直接就有
  { const t = setTimeout(() => { if (!runtimeDisposed) alone(pull).catch(() => { }); }, 2500); cleanupFns.push(() => clearTimeout(t)); }
  // 装着作品的，开酒馆后悄悄问一次：有没有哪件被撤下。登录过的顺带同步
  { const t = setTimeout(() => { if (runtimeDisposed || net !== 'idle') return; data ||= restore(); if (Object.keys(heminiWorks.items()).length) stockUp().then(() => { net = 'idle'; }); if (heminiCloud.me.login) heminiCloud.sync().catch(() => { }); }, 15000); cleanupFns.push(() => clearTimeout(t)); }
  // 跟着账号走的：预设方案；收藏和装过什么
  heminiCloud.share('kits', { pack: heminiKits.pack, merge: heminiKits.merge }); heminiCloud.share('shop', { pack: () => { const v = restore(); return { v: 1, saved: v.saved, marks: v.marks || {}, items: Object.fromEntries(Object.values(heminiWorks.items()).filter(x => !x.id.startsWith('my-')).map(x => [x.id, { version: x.version, name: x.name, at: x.at }])) }; }, merge: far => { const v = restore(), t = { ...v.marks }; for (const [id, at] of Object.entries(far?.marks || {})) if (Number.isFinite(at) && Math.abs(at) > Math.abs(t[id] || 0)) t[id] = at; v.marks = Object.fromEntries(Object.entries(t).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 600)); v.saved = [...new Set([...v.saved, ...(Array.isArray(far?.saved) ? far.saved : [])])].filter(id => /^[a-z0-9-]{4,24}$/.test(id) && !(t[id] < 0)); heminiWorks.keep(); } }); cleanupFns.push(heminiKits.onChange(() => heminiCloud.soon()));
  return { show, get open() { return !!ui; } };
})();
runtimeHandle.openShop = () => heminiShop.show();
