  // ── 工坊的数据 ── 线上清单、自己的作品、收藏和点赞、本机草稿架。只管取和存，不碰画面；整段拼在 workshop.js 里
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
  const votes = x => x.likes || 0, weekly = x => x.week || 0, loads = x => x.downloads || 0, signed = () => {
    const me = heminiCloud.me || {};
    const local = !data.authorOwner || data.authorOwner === me.id ? data.author : '';
    const names = me.login ? [me.name, local, me.login] : [local, me.name];
    return clip(names.find(s => s?.trim() && s.trim() !== '旅人')?.trim() || '旅人', 12);
  };

  // ── 线上的作品 ──
  let wares = [], myWorks = [], myIds = new Set(), net = 'idle', shut = [], talkers = new Map(); const info = new Map();      // net：idle 还没读、load 正在读、ok、off 连不上；info：每件作品的正文和评价
  // 新组合包在清单里用单独的类型名，旧客户端会略过。详情和本机都沿用 pack。
  const fromCloud = (c, now = Date.now()) => {
    if (c.kind === 'packs') c = { ...c, kind: 'pack' };
    return ({ id: c.id, who: c.by, name: c.name, author: c.author, cat: heminiAssets.category(c.kind), kind: c.kind, desc: c.summary, keywords: c.keywords, adult: !!c.adult, art: c.art | 0, version: c.version, hash: c.hash, size: c.size, pic: c.cover ? heminiCloud.cover(c.cover) : '', face: c.cover || '', shotCount: c.shotCount | 0, veil: !!c.veil, caps: c.caps || [], likes: c.likes | 0, week: c.week | 0, downloads: c.installs | 0, said: c.talks | 0, time: c.updated, days: Math.max(0, Math.floor((now - c.updated) / 864e5)), cloud: true, state: c.state || 'live', report: c.report || null });
  };
  const known = x => CATS[x.cat] && Object.hasOwn(KINDS, x.kind) && /^w[a-z0-9]{6,20}$/.test(x.id) && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(x.version) && /^[a-z0-9]{0,12}$/.test(x.who || '') && (!x.face || /^[0-9a-f]{40}$/.test(x.face)) && [x.name, x.author, x.desc, x.keywords].every(v => typeof v === 'string') && Array.isArray(x.caps);
  const allOf = () => [...stock, ...myWorks.filter(x => x.state !== 'live'), ...wares], ownAll = () => [...myWorks, ...stock], find = id => myWorks.find(x => x.id === id) || allOf().find(x => x.id === id) || (Object.hasOwn(heminiWorks.items(), id) ? orphan(heminiWorks.items()[id]) : undefined);
  // 上次的清单留一份，连不上时先看着
  const spare = async t => { try { const c = await W.caches?.open('hemini-shop-1'); if (!c) return null; if (t) { await c.put('/hemini-catalog', new W.Response(t)); return t; } return await (await c.match('/hemini-catalog'))?.text() || null; } catch { return null; } };
  function lay(v) { wares = (v.works || []).map(c => fromCloud(c)).filter(known); shut = v.pulled || []; }
  async function mineNow() { const me = heminiCloud.me; if (!me.token) return; const token = me.token, name = me.name;
    try { const v = await heminiCloud.ask('GET', 'me');
    if (token !== me.token || v.id !== me.id) return;
    if (me.name === name && v.name && v.name !== '旅人') me.name = v.name;
    myWorks = v.works.map(c => fromCloud(c)).filter(known); myIds = new Set(myWorks.map(x => x.id)); data.liked = v.likes; if (v.login !== me.login) me.login = v.login; for (const x of myWorks) if (x.state === 'live' && !wares.some(y => y.id === x.id)) wares.unshift(x); } catch (e) { if (e.code !== 'offline') console.warn('[Hemini 工坊]', e.message); } }
  async function stockUp() {
    if (net === 'load') return; const first = net === 'idle'; net = 'load'; try { const v = await heminiCloud.call('GET', 'catalog'); lay(v); net = 'ok'; spare(JSON.stringify(v)); await mineNow(); } catch (e) { net = 'off'; if (first && !wares.length) { const t = await spare(); if (t) try { lay(JSON.parse(t)); } catch { } } }
    const l = await heminiWorks.recall(shut); if (l.length && ui) ui.tell?.(l.length > 1 ? l.length + ' 件已安装的作品已被撤下，现已停用。' : '「' + l[0].name + '」已被撤下，现已停用。原因：' + l[0].pulled); if (ui) ui.redraw?.();
  }
  // 一件作品的正文和评价：打开它、要装它的时候才去取
  function currentDetails(x) {
    const b = info.get(x.id);
    return !!b && b.version === x.version && b.hash === x.hash && b.listedAt === x.time;
  }
  async function open_(x, again) { if (x.shelf) return { requires:x.requires, shots:x.shots, content: x.content, about: x.about, sample: x.sample, before: x.before, change: x.change, parts: x.parts, talk: [], notes: [], hosts: [] }; if (!again && currentDetails(x)) return info.get(x.id); const v = await heminiCloud[myIds.has(x.id) ? 'ask' : 'call']('GET', 'works/' + x.id, { wait: 90000 }), c = fromCloud(v); if (!known(c) || c.id !== x.id || typeof v.body?.content !== 'string') throw new Error('作品数据格式不正确，请稍后重试。'); for (const k of ['version', 'hash', 'caps', 'name', 'author', 'desc', 'kind', 'size', 'pic', 'face', 'veil','shotCount','adult','cat','keywords','time']) x[k] = c[k]; const b = { ...v.body, listedAt:c.time, version:v.version, shots:gallery.parse(v.shots,'cloud'), talk: v.talk || [], notes: v.notes || [], hosts: v.hosts || [], passed: v.passed || '', hash: v.hash }; info.set(x.id, b); return b; }

  // 待上架版本仅供作者编辑。不能把它存入详情缓存，否则安装时可能误用待审内容。
  async function forEdit(x) {
    if (x.shelf) return [x, x];
    if (!x.report?.next) return [x, await open_(x)];
    const v = await heminiCloud.ask('GET', 'works/' + x.id + '?next=1', { wait: 90000 }), next = fromCloud(v);
    if (!known(next) || next.id !== x.id || typeof v.body?.content !== 'string') throw Error('作品数据格式不正确，请稍后重试。');
    return [next, { ...v.body, shots: gallery.parse(v.shots, 'cloud') }];
  }

  const requirements = v => Array.isArray(v) ? [...new Set(v.filter(id => typeof id === 'string' && /^w[a-z0-9]{11}$/.test(id)))].slice(0,12) : [];
  const shown = () => wares.filter(x => !x.adult || data.adultAsked && data.adult), byVotes = (a, b) => votes(b) - votes(a) || b.time - a.time, byWeek = (a, b) => weekly(b) - weekly(a) || byVotes(a, b), byDay = (a, b) => b.time - a.time, byLoad = (a, b) => loads(b) - loads(a) || byVotes(a, b), SORT = { votes: byVotes, weekly: byWeek, recent: byDay, downloads: byLoad };
  const okCover = v => typeof v === 'string' && v.length < 1510000 && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(v);
  const newerVersion = (a,b) => {
    const x=String(a).split('.').map(Number), y=String(b).split('.').map(Number);
    return (x[0]-y[0] || x[1]-y[1] || x[2]-y[2] || 0)>0;
  };
  const olderWork = x => !x.shelf && had(x.id) && newerVersion(had(x.id).version,x.version);
  const stateOf = x => { const s = had(x.id); return !s ? '' : newerVersion(x.version,s.version) && !x.gone && (!x.state || x.state === 'live') ? 'old' : s.enabled ? 'on' : 'off'; }, stale = () => Object.keys(heminiWorks.items()).map(find).filter(x => x && stateOf(x) === 'old'), BADGE = { hold: '未通过检查', wait: '检查中', pulled: '已撤下' }, badge = x => x.shelf ? '仅本机' : BADGE[x.state] || '';
  const ago = d => !d ? '今天' : d < 30 ? d + ' 天前' : Math.floor(d / 30) + ' 个月前';
  // 上周的名次：把这周新增的赞减掉再排一遍，差几位就是升了几位
  const moved = (l, was) => { const old = [...l].sort((a, b) => was(b) - was(a)); return x => old.indexOf(x) - l.indexOf(x); };
  // 装着的：工坊里已经没有了的（作者删了、暂时连不上），也照样列出来
  // 作者删掉了、但这台机器上还装着的：清单里没有了，照样要能停用、卸载
  function orphan(it) { return { id: it.id, name: it.name, author: it.author, cat: heminiAssets.category(it.kind)||1, kind: it.kind, desc: '', keywords: '', art: 0, version: it.version, likes: 0, week: 0, downloads: 0, time: it.at, days: 0, cloud: true, gone: true, caps: it.caps || [] }; }
  const installedAll = () => Object.values(heminiWorks.items()).map(it => find(it.id));
  function list(s = ui) {
    const words = s.term.toLowerCase().split(/\s+/).filter(Boolean), pool = s.v === 'own' ? ownAll() : s.v === 'installed' ? installedAll() : shown();
    const out = pool.filter(x => !(s.v === 'saved' && !kept(x.id) || s.cat && x.cat !== s.cat || s.kind && x.kind !== s.kind || s.maker && (x.who || x.author) !== s.maker) && words.every(w => [x.name, x.author, CATS[x.cat], KINDS[x.kind], x.desc, x.keywords].join(' ').toLowerCase().includes(w)));
    return s.v === 'own' ? out : out.sort(SORT[s.order]);
  }

  // ── 自己发布的作品 ── 一份清单，每件一张封面，放在酒馆的用户文件夹里
  const SHELF = 'hemini-workshop.json', FORMAT = 'hemini-workshop-shelf-1', HOLD = '/user/files/', blankSheet = () => ({ format: FORMAT, updated: '', works: [] }); let stock = [], sheet = blankSheet(), seen = '', line = Promise.resolve();
  const alone = fn => { const p = line.then(fn, fn); line = p.catch(() => { }); return p; }, post = (p, b) => W.fetch(p, { method: 'POST', headers: W.SillyTavern.getContext().getRequestHeaders(), body: JSON.stringify(b) }), good200 = r => { if (!r.ok) throw Error('酒馆返回 ' + r.status); return r; };
  // 清单可能是别的程序写的：长短、类型都重新过一遍，不合格的不收
  function asWork(x) {
    if (!x || typeof x !== 'object' || !/^my-[a-z0-9-]{3,40}$/.test(x.id) || !(x.cat > 0 && CATS[x.cat]) || typeof x.name !== 'string') return null; if (x.kind === 'visual') x = { ...x, kind: 'css' }; if (!Object.hasOwn(KINDS, x.kind)) return null; const t = Date.parse(x.updated) || 0, c = (k, n) => clip(x[k], n);
    return { id: x.id, cat: heminiAssets.category(x.kind), kind: x.kind, by: x.by === 'cli' ? 'cli' : 'ui', name: c('name', 30) || '未命名作品', author: c('author', 12) || '旅人', desc: c('desc', 58), about: c('about', 600), requires:requirements(x.requires), content: typeof x.content === 'string' ? x.content : '', sample: c('sample', 1200), before: c('before', 800), keywords: c('keywords', 90), change: c('change', 80), version: /^\d+\.\d+\.\d+$/.test(x.version) ? x.version : '1.0.0', parts: (Array.isArray(x.parts) ? x.parts : []).slice(0, 6).map(p => clip(p, 16)), art: Math.abs(x.art | 0) % 6, autoCover: !!x.autoCover, adult: !!x.adult, cover: /^hemini-workshop-[\w-]+\.(?:png|jpe?g|webp|avif)$/.test(x.cover) ? x.cover : '', shots:gallery.parse(x.shots,'shelf'), time: t, days: Math.max(0, Math.floor((Date.now() - t) / 864e5)), likes: 0, week: 0, downloads: 0, caps: [], shelf: true };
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
  const localMedia = x => [x?.cover,...(x?.shots || []).map(s=>s.file)].filter(Boolean);
  const discardMedia = x => {
    const used = new Set(stock.flatMap(localMedia));
    for (const f of localMedia(x)) if (f.startsWith('hemini-workshop-'+x.id+'-')&&!used.has(f)) drop(f);
  };
  // 审核中的图片接口会给出同一网址的模糊缩略图。仅原图可写入本机和导出文件。
  async function originalImage(shot) {
    if (!shot.key) return gallery.data(shot);
    if (!/^[0-9a-f]{40}$/.test(shot.key)) throw Error('图片读取失败。');
    const response = good200(await W.fetch(heminiCloud.cover(shot.key), { cache: 'no-cache' }));
    const policy = response.headers.get('Cache-Control') || '';
    if (!/\bimmutable\b/i.test(policy)) throw Error('图片读取失败。');
    return asImageData(await response.blob());
  }
  function asImageData(blob) {
    return new Promise((resolve, reject) => {
      const reader = new W.FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(Error('图片读取失败。'));
      reader.readAsDataURL(blob);
    });
  }
  async function shelve(d, old) {
    const id=old?.id||'my-'+Date.now().toString(36)+Math.random().toString(36).slice(2,5), now=new Date().toISOString();
    const copy=d.shelf && !old;
    let changed=false;
    const created=[], prefix='hemini-workshop-'+id+'-'+Date.now().toString(36)+'-';
    async function saveImage(value) {
      const [h,b]=value.split(','), file=prefix+created.length+'.'+(h.includes('png')?'png':h.includes('webp')?'webp':'jpg');
      await put(file,b);created.push(file);return file;
    }
    try {
      const cover=okCover(d.upload)?await saveImage(d.upload)
        :copy && d.cover?await saveImage(await originalImage({file:d.cover}))
        :d.cover || (d.face?await saveImage(await originalImage({key:d.face})):''), shots=[];
      for(const shot of gallery.parse(d.shots,'draft')) {
        const file=(!copy && shot.file)||await saveImage(await originalImage(shot));
        shots.push({file,caption:shot.caption});
      }
      await change(l=>{
        const was=l.find(w=>w.id===id);
        // 草稿可能早于当前页面读到的版本。清单重新读取后再比对，冲突时两份都留。
        if (old?.shelf && (!was || was.version!==old.version || (old.time && Date.parse(was.updated)!==old.time) || (d.version && was.version!==d.version))) {
          changed=true; throw Error('作品版本已变化');
        }
        const refs = requirements(d.requires ?? was?.requires);
        const presentation = was && was.kind === d.kind && was.content === d.sample && JSON.stringify(was.requires||[]) === JSON.stringify(refs);
        return [{...was,id,requires:refs,name:d.name,author:d.author,cat:d.cat,kind:d.kind,desc:d.desc,about:d.about||'',content:d.sample,
          sample:d.trial||'',before:d.before||'',keywords:d.keywords||'',change:d.change||(presentation && was.change)||'',parts:d.parts||[],adult:!!d.adult,
          art:d.art|0,autoCover:!!d.autoCover,coverHash:cover===was?.cover?was?.coverHash:'',cover,shots,version:presentation?was.version:was?bump(was.version):old?.version&&!old.shelf?old.version:'1.0.0',
          created:was?.created||now,updated:now,by:'ui'},...l.filter(w=>w.id!==id)];
      });
    } catch(e) {
      created.forEach(drop);
      if (changed) return shelve(d,null);
      throw e;
    }
    if(old)discardMedia(old); return id;
  }
  // 以前存在浏览器里的作品搬进来
  async function migrate() { const l = Array.isArray(old?.own) ? old.own.filter(x => x && /^my-/.test(x.id) && CATS[x.cat]) : []; if (!l.length) return; for (const x of [...l].reverse()) await shelve({ ...x, kind: x.kind === 'visual' ? 'css' : x.kind }, x); old.own = []; try { W.localStorage.removeItem(OLD); } catch { } }

  // 封面先缩到够用的大小再存：原图三四张就能把浏览器给这个网址的空间占满，连酒馆自己都写不进去
  async function shrink(url) { const img = new W.Image(); img.src = url; await img.decode(); const k = Math.min(1, 560 / img.naturalWidth, 746 / img.naturalHeight), c = D.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k)); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); let out = c.toDataURL('image/webp', .84); if (!out.startsWith('data:image/webp')) out = c.toDataURL('image/jpeg', .86); if (!okCover(out)) throw Error(); return out; }
