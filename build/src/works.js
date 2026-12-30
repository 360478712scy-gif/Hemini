// ── 装作品 ── 按作品的类型，落到酒馆里该去的地方；停用、卸载时原样收回，不在别处留东西。
//   提示词：不写进预设，生成时才放到聊天记录后面、文风条目前面。预设升级、换方案都不影响它。
//   正则：放进酒馆的全局正则。　世界书：新建一本并全局启用。　脚本：放进酒馆助手全局脚本里的「创意工坊」文件夹。
//   界面样式：由这里挂上去。　预设方案：加进「我的方案」。　组合包：里面每一样各去各的地方。
// 装了什么记在酒馆设置里；作品原文存在酒馆的用户文件夹里，断网也能用。
const heminiWorks = (() => {
  const SPOT = 'hemini_shop', TEXT = 'hemini_shop_text', FOLDER = 'hemini-shop-folder', ears = new Set(), file = (id, slot=0) => 'hemini-work-' + id + (['', '-before', '-next'][slot] ?? '') + '.json'; let loose = null;
  const st = () => adapter.getST(), box = () => { const s = st()?.extensionSettings; if (!s) return loose ??= { v: 1, items: {} }; const b = s[SPOT]; if (!b || typeof b !== 'object' || !b.items) s[SPOT] = { v: 1, items: {} }; return s[SPOT]; }, helper = () => W.TavernHelper || {};
  const keep = () => { try { st()?.saveSettingsDebounced?.(); } catch { } for (const f of [...ears]) try { f(); } catch (e) { console.warn('[Hemini 工坊]', e); } }, items = () => box().items, get = id => Object.hasOwn(items(), id) ? items()[id] : null;
  const post = async (p, b) => { const r = await W.fetch(p, { method: 'POST', headers: st().getRequestHeaders(), body: JSON.stringify(b) }); if (!r.ok) throw Error('酒馆返回 ' + r.status); return r; }, b64 = t => { const u = new TextEncoder().encode(t); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return W.btoa(s); };
  const store = (name, v) => post('/api/files/upload', { name, data: b64(JSON.stringify(v)) }), fetchFile = async name => { const r = await W.fetch('/user/files/' + name, { cache: 'no-cache' }); if (!r.ok) throw Error('本机未保存该作品的内容'); return r.json(); }, drop = name => post('/api/files/delete', { path: 'user/files/' + name }).catch(() => { });
  const bodies = new Map();
  // 作品原文：先看手上的，再看本机存的；本机那份没了（比如清理过用户文件），线上还是同一版就再取一次
  async function body(id, onMissing) {
    if (bodies.has(id)) return bodies.get(id);
    const it=get(id), name=file(id,it?.slot);
    let b;
    try { b=await fetchFile(name); }
    catch (e) {
      onMissing?.();
      if (it?.hash) {
        const v=await heminiCloud.call('GET','works/'+id).catch(()=>null);
        if (!v?.body || v.hash!==it.hash || v.kind!==it.kind) throw e;
        b=v.body;
      } else if (it?.bodyPrint&&id.startsWith('my-')) {
        const shelf=await fetchFile('hemini-workshop.json').catch(()=>null);
        const v=shelf?.works?.find(x=>x.id===id && x.kind===it.kind && x.version===it.version);
        if(!v||print(v.content)!==it.bodyPrint)throw e;
        b={content:v.content,about:v.about,sample:v.sample,before:v.before,parts:v.parts,change:v.change};
      } else throw e;
      await store(name,b).catch(()=>{});
    }
    if (!b?.content || (it?.bodyPrint && print(b.content)!==it.bodyPrint)) throw Error('已安装的作品文件与记录不一致，请重新安装。');
    bodies.set(id,b);return b;
  }

  // 一件作品拆成几样要落地的东西。拆法和后台审核用的是同一份（works-split.js，一字不差）：审核看过的就是装上去的，认不出来的不装
  const must = v => { if (!v) throw Error('作品内容格式无法识别，未安装。'); return v; }, piecesOf = (x, b) => must(heminiSplit.pieces(x.kind, b?.content, x.name)), front = id => 'hemini-' + id + '-', tag = (x, p) => front(x.id) + p.i;
  // 装的时候记一个指纹，卸载时一比就知道玩家自己有没有改过
  const print = v => { const t = JSON.stringify(v) || ''; let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); };
  // 键的存储顺序可以变化。条目的位置、触发条件、深度和扩展字段都是玩家可编辑的内容。
  const bookStamp = entries => 'v2-' + print(JSON.stringify(entries, (_,v) =>
    v && typeof v==='object' && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v));
  const bookPrint = async n => bookStamp((await st().loadWorldInfo(n)).entries);
  async function unchangedBook(it,i,n) {
    const stamp=it.prints?.['w'+i];
    if (!stamp) return false;
    const now=await bookPrint(n);
    if (stamp.startsWith('v2-')) return now===stamp;
    // 旧记录只校验少数字段。用本机的原安装文件核对，不需要联网。
    const was=bodies.get(it.id) || await fetchFile(file(it.id,it.slot));
    const p=piecesOf(it,was).find(p=>p.kind==='world' && String(p.i)===i);
    const original=p && heminiSplit.world(p.content)?.entries;
    return !!original && bookStamp(original)===now;
  }
  const uuid = () => W.crypto?.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

  // ── 各类怎么装 ── 可以重复做，结果一样。停用、卸载不分类，都在 pull() 里
  const styleOf = id => D.getElementById(id), globals = () => { const s = st().extensionSettings; if (!Array.isArray(s.regex)) s.regex = []; return s.regex; };
  const trees = fn => { const h = helper(); if (!h.updateScriptTreesWith) throw Error('需要安装酒馆助手后才能使用脚本作品'); return h.updateScriptTreesWith(l => { let f = l.find(x => x.id === FOLDER); if (!f) { f = { type: 'folder', enabled: true, name: '创意工坊', id: FOLDER, icon: 'fa-store', color: '', scripts: [] }; l.push(f); } f.scripts = fn(f.scripts || []); return f.scripts.length ? l : l.filter(x => x !== f); }, { type: 'global' }); };
  const names = () => helper().getGlobalWorldbookNames?.() || [], bind = l => helper().rebindGlobalWorldbooks?.(l), bookName = (x, p) => '工坊·' + p.name.replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 40) + (x.kind === 'pack' && p.name === x.name ? ' ' + (p.i + 1) : '');
  const ON = {
    patch() {}, panel() {}, theme() {}, background() {},
    card(x,p,it) { return heminiNativeWorks.save(it,p,box(),print); },
    quick(x,p,it) { return heminiNativeWorks.save(it,p,box(),print); },
    persona(x,p,it) { return heminiNativeWorks.save(it,p,box(),print); },
    template(x,p,it) { return heminiNativeWorks.save(it,p,box(),print); },
    sampler(x,p,it) { return heminiNativeWorks.save(it,p,box(),print); },
    text() { },      // 见 speak()
    css(x, p) { let e = styleOf(tag(x, p)); if (!e) { e = D.createElement('style'); e.id = tag(x, p); D.head.append(e); } e.textContent = p.content; },
    regex(x, p) { const l = globals(); must(heminiSplit.regexes(p.content)).forEach((r, n) => { const id = tag(x, p) + '-' + n, had = l.find(q => q.id === id); if (had) had.disabled = r.disabled; else l.push({ ...r, id, scriptName: '工坊·' + (r.scriptName || p.name) }); }); return 'chat'; },
    async world(x, p, it) {
      must(heminiSplit.world(p.content)); const h = helper(); if (!h.importRawWorldbook) throw Error('需要安装酒馆助手后才能使用世界书作品'); const all = h.getWorldbookNames?.() || []; let n = it.books?.[p.i];
      if (!n) { const base = bookName(x, p); n = base; for (let k = 2; all.includes(n); k++) n = base + ' ' + k; }      // 重名的可能是别人的，另起一个名字
      if (!all.includes(n)) { if (!await h.importRawWorldbook(n, p.content)) throw Error('世界书导入失败'); await st()?.updateWorldInfoList?.(); try { (it.prints ||= {})['w' + p.i] = await bookPrint(n); } catch { } }      // 助手只写文件，酒馆自己的名单要叫它刷新
      (it.books ||= {})[p.i] = n; const l = names(); if (!l.includes(n)) await bind([...l, n]);
    },
    script(x, p) { const all = must(heminiSplit.scripts(p.content)); return void trees(l => { all.forEach((s, n) => { const id = tag(x, p) + '-' + n, had = l.find(q => q.id === id); if (had) { had.enabled = true; return; } l.push({ type: 'script', enabled: true, name: s.name || p.name, id, content: s.content, info: (x.name + ' · ' + x.author).replaceAll('<','＜').replaceAll('>','＞'), button: s.button, data: s.data }); }); return l; }); },
    kit(x, p, it) { if (it.kits?.[p.i] && heminiKits.get(it.kits[p.i])) return; const v = must(heminiSplit.kit(p.content)), k = heminiKits.add(v.name || p.name, v.state); if (!k) throw Error('预设方案数量已达上限'); (it.kits ||= {})[p.i] = k.id; (it.prints ||= {})['k' + p.i] = print(k.state); }
  };
  // ── 停用、卸载 ── 只按编号收，不看作品原文：原文读不到的时候（断网、用户文件被清理过）也收得干净。
  // 玩家自己改过的世界书和方案不删，只解除绑定，名字记在 kept 里告诉他
  async function pull(it, gone) {
    const pre = front(it.id), mine = q => String(q?.id || '').startsWith(pre), h = helper(); let how = ''; for (const e of [...D.querySelectorAll('style[id]')]) if (mine(e)) e.remove();
    const l = globals(); for (let i = l.length; i--;) if (mine(l[i])) { how = 'chat'; if (gone) l.splice(i, 1); else l[i].disabled = true; }
    if (h.updateScriptTreesWith && (h.getScriptTrees?.({ type: 'global' })?.find?.(x => x.id === FOLDER)?.scripts?.some(mine) ?? true)) trees(l => gone ? l.filter(s => !mine(s)) : (l.forEach(s => { if (mine(s)) s.enabled = false; }), l));
    const books = Object.entries(it.books || {}), on = names(); if (books.some(b => on.includes(b[1]))) await bind(on.filter(n => !books.some(b => b[1] === n))); if (!gone) return how;
    it.kept = []; const all = h.getWorldbookNames?.() || []; for (const [i, n] of books) { if (!all.includes(n)) continue; let same = false; try { same = await unchangedBook(it,i,n); } catch { /* 拿不准有没有改过的，也留着 */ } if (same) await h.deleteWorldbook?.(n); else it.kept.push('世界书「' + n + '」'); }
    for (const [i, id] of Object.entries(it.kits || {})) { const k = heminiKits.get(id), was = it.prints?.['k' + i]; if (!k) continue; if (was === print(k.state)) heminiKits.remove(id); else it.kept.push('方案「' + k.name + '」'); } it.books = {}; it.kits = {}; it.prints = {}; return how;
  }

  // ── 提示词 ── 开着的几件拼在一起，放在聊天记录最后一条后面
  // 同一标签页刷新时，先用上次已核对过的同版文字。只缓存提示词，作品原件仍以酒馆文件为准。
  const cacheKey = it => (it.hash || it.bodyPrint) && JSON.stringify([it.id, it.kind, it.version, it.hash || it.bodyPrint]);
  let said = null;
  async function speak(starting = false, localDone) {
    const enabled = Object.values(items()).filter(it => it.enabled && (/^(text|pack|patch|panel|theme|background)$/.test(it.kind) || starting && it.kind === 'css'));
    const chunks = enabled.map(() => ''), parts = [], styles = [], cache = new Map();
    if (starting) try {
      const stored = new Map(JSON.parse(W.sessionStorage.getItem(TEXT) || '[]'));
      enabled.forEach((it, i) => { const key = cacheKey(it); if (key && stored.has(key)) chunks[i] = stored.get(key); });
    } catch { }
    const publish = () => { if (!runtimeDisposed) { said = chunks.filter(Boolean).join('\n\n'); lay(); } };
    if (starting && chunks.some(Boolean)) publish();
    // 首次发送仅等尚未读到的本机提示词。已有同版文字、装饰及联网找回不占用生成。
    const unread = new Set();
    if (starting) enabled.forEach((it,i)=>{ if (!chunks[i] && /^(text|pack)$/.test(it.kind)) unread.add(i); });
    const loaded = i => { if (unread.delete(i) && !unread.size) localDone?.(); };
    if (!unread.size) localDone?.();
    // 本机文字先到先放，按原来的安装顺序拼。某一件需要联网找回时，其他作品照常生效。
    await Promise.all(enabled.map(async (it, index) => {
      const layer = [], text = [], css = [];
      try {
        const pieces = piecesOf(it, await body(it.id, () => loaded(index)));
        if (runtimeDisposed) return;
        for (const p of pieces) {
          if (p.kind === 'text') text.push(p.content.trim());
          if (['patch','panel','theme','background'].includes(p.kind)) layer.push({it,i:p.i,kind:p.kind,v:heminiNativeWorks.read(p)});
          if (starting && p.kind === 'css') css.push(p);
        }
        parts[index] = layer; styles[index] = css;
        chunks[index] = text.join('\n\n');
        const key = cacheKey(it); if (key && chunks[index]) cache.set(key, chunks[index]);
        delete it.loadError;
      } catch (e) {
        chunks[index] = '';
        it.loadError = e.message;
        console.warn('[Hemini 工坊] ' + it.name, e.message);
      }
      if (starting && /^(text|pack)$/.test(it.kind)) publish();
      loaded(index);
    }));
    if (runtimeDisposed) return;
    publish();
    try { if (cache.size) W.sessionStorage.setItem(TEXT, JSON.stringify([...cache])); else W.sessionStorage.removeItem(TEXT); } catch { }
    // 样式的覆盖顺序仍按安装顺序，不能由文件到达顺序决定。
    if (starting) styles.forEach((list, i) => {
      try { for (const p of list) ON.css(enabled[i], p); }
      catch (e) { console.warn('[Hemini 工坊] ' + enabled[i].name, e.message); }
    });
    await heminiWorkLayer.apply(parts.flat());
  }
  const lay = (extra='') => { try { if (said != null || extra) st()?.setExtensionPrompt?.(TEXT, [said,extra].filter(Boolean).join('\n\n'), 1, 0, false, 0); } catch { } };
  // 正则改了，屏幕上的楼层要按新的重画一遍。模型正写着、玩家正改着字的时候不能重画，不然那一段就没了；等停下来再画
  const writing = () => D.body.dataset.generating === 'true' || [D.getElementById('mes_stop'), D.getElementById('curEditTextarea')].some(e => e?.getClientRects().length); let owed = 0; cleanupFns.push(() => clearTimeout(owed));
  const redraw = async how => { if (how !== 'chat') return; clearTimeout(owed); if (writing()) { owed = setTimeout(() => { if (!runtimeDisposed) redraw(how); }, 1500); return; } try { const c = st(); if (c.getCurrentChatId?.()) await c.reloadCurrentChat?.(); } catch (e) { console.warn('[Hemini 工坊] 重绘楼层', e); } };

  let line = Promise.resolve(); const turn = fn => { const p = line.then(fn, fn); line = p.catch(() => { }); return p; };      // 一件一件来，不同时改
  const imported = p => ['card','quick','persona','template','sampler'].includes(p.kind);
  async function put(x,b,it) {
    let how='';
    const l=piecesOf(x,b).sort((a,b)=>Number(imported(a))-Number(imported(b)));
    if (l.some(p=>p.kind==='quick') && !W.quickReplyApi?.createSet) throw Error('请先在酒馆启用「快速回复」扩展。');
    for (const p of l) how=await ON[p.kind](x,p,it) || how;
    return how;
  }
  function priority() { return Math.max(Date.now(),...Object.values(items()).map(it=>(it.priority||it.at||0)+1)); }
  // 按本机已安装的版本沿前置链检查。避免用工坊的最新版本决定旧版能否启用。
  function missing(id, refs) {
    const path = new Set([id]), done = new Set();
    function walk(keys) {
      for (const key of keys || []) {
        if (path.has(key)) return {id:key, why:'循环依赖'};
        if (done.has(key)) continue;
        const dep = get(key);
        const why = !dep ? '未安装' : dep.pulled ? '已撤下' : dep.loadError ? '加载失败' : !dep.enabled ? '未启用' : '';
        if (why) return {id:key, why};
        path.add(key);
        const issue = walk(dep.requires);
        path.delete(key);
        if (issue) return issue;
        done.add(key);
      }
    }
    return walk(refs);
  }
  function checkRequired(id, refs) {
    if (refs == null) return;
    if (!Array.isArray(refs) || refs.length>12 || refs.some(k=>typeof k!=='string'||!/^w[a-z0-9]{11}$/.test(k))) throw Error('前置作品列表有误。');
    const issue = missing(id, refs);
    if (issue) throw Error('前置作品「'+(get(issue.id)?.name || issue.id)+'」'+issue.why+'。');
  }
  const meta=x=>({id:x.id,name:x.name,author:x.author,cat:heminiAssets.category(x.kind),kind:x.kind,version:x.version,hash:x.hash||'',...(x.requires?.length?{requires:[...x.requires]}:{}),
    caps:(x.caps||[]).map(c=>({id:c.id,hosts:c.hosts||[],...(c.more?{more:c.more}:{}),...(c.sum?{sum:c.sum}:{})}))});
  // 文件使用三个固定位置轮换。新版完整写好并成功加载以前，当前版和可回退版均不覆盖。
  // slot、prevSlot 缺省为旧文件位置，已有安装不需要重新下载。
  async function replace(x,b,undo=false) {
    const refs=b.requires ?? (undo ? x.requires : undefined);
    checkRequired(x.id,refs);
    x={...x,requires:refs};
    const pieces=piecesOf(x,b);
    for (const p of pieces) must(heminiSplit.fits(p.kind,p.content));
    const old=get(x.id), was=old?await body(x.id).catch(()=>null):null;
    const active=old?.slot??0, prior=old?.prevSlot??1;
    const slot=!old?0:undo?prior:[0,1,2].find(n=>n!==active&&(!old.previous||n!==prior));
    if(undo && old?.prevMeta?.bodyPrint && old.prevMeta.bodyPrint!==print(b.content))throw Error('上一版作品文件不完整，已保留当前版本。');
    const it={...meta(x),enabled:imported(x) || (old?.enabled??true),at:Date.now(),priority:old?.priority||old?.at||priority(),slot,
      ...(!x.hash?{bodyPrint:print(b.content)}:{}), switches:{...old?.switches},entrySettings:{...old?.entrySettings},entryPlaces:{...old?.entryPlaces},
      ...(was&&!undo?{previous:old.version,prevSlot:active,prevMeta:{...meta(old),bodyPrint:old.bodyPrint}}:{})};
    if(!undo)await store(file(x.id,slot),b);
    try {
      let how='';
      if (old) { how=await pull(old,true); it.kept=old.kept; }
      bodies.set(x.id,b); items()[x.id]=it;
      if (it.enabled) how=await put(it,b,it)||how;
      await speak();
      if (it.enabled && it.loadError) throw Error(it.loadError);
      keep(); await redraw(how);
      if(old?.previous && !undo)await drop(file(x.id,prior));
      if(undo||old&&!was)await drop(file(x.id,active));
      return it;
    } catch(e) {
      await pull(it,true).catch(()=>{});
      if (old) {
        items()[x.id]=old;
        if (was) {
          bodies.set(x.id,was);
          if(old.enabled)await put(old,was,old).catch(err=>{old.loadError=err.message;});
        } else bodies.delete(x.id);
      } else { Reflect.deleteProperty(items(),x.id); bodies.delete(x.id); }
      if(!undo)await drop(file(x.id,slot));
      await speak(); keep();throw e;
    }
  }
  const install=(x,b)=>turn(()=>replace(x,b));
  const toggle=(id,on)=>turn(async()=>{
    const it=get(id); if (!it || it.enabled===!!on) return it;
    if(on) checkRequired(id,it.requires);
    let how='';
    try { how = on?await put(it,await body(id),it):await pull(it,false); }
    catch(e) { if (on) await pull(it,false).catch(()=>{}); throw e; }
    it.enabled=!!on;
    await speak(); keep(); await redraw(how); return it;
  });
  const prefer=id=>turn(async()=>{
    const it=get(id); if(!it?.enabled) return;
    it.priority=priority(); await speak(); keep();
  });
  const remove=id=>turn(async()=>{
    const it=get(id); if (!it) return null;
    const how=await pull(it,true);
    Reflect.deleteProperty(items(),id); bodies.delete(id);
    await drop(file(id,it.slot)); if(it.previous) await drop(file(id,it.prevSlot??1));
    await speak(); keep(); await redraw(how); return it;
  });
  const back=id=>turn(async()=>{
    const it=get(id); if(!it?.previous) return null;
    return replace(it.prevMeta||{...it,version:it.previous,hash:''},await fetchFile(file(id,it.prevSlot??1)),true);
  });
  // 工坊撤下来的：装过的自动停用，告诉他为什么
  async function recall(pulled) { const out = []; for (const p of pulled || []) { const it = get(p.id); if (!it || it.pulled && !it.enabled) continue; try { if (it.enabled) await toggle(p.id, false); it.pulled = p.why || '违反使用条例'; out.push(it); } catch (e) { console.warn('[Hemini 工坊] 停用', it.name, e.message); } }      // 真的停下来了才算数，没停成的下次再试
    if (out.length) keep(); return out; }

  // 开机：样式要重新挂上；提示词在每次生成前放好（酒馆换聊天时会清掉）
  let ready;
  { const c = st(), on = (n, f) => { if (!n || !c?.eventSource) return; c.eventSource.on(n, f); cleanupFns.push(() => c.eventSource.removeListener(n, f)); }, ev = c?.eventTypes || c?.event_types || {}; on(ev.GENERATION_STARTED, async()=>{ await ready(); await localText; if (runtimeDisposed) return; await heminiWorkLayer.bind(); const extra=heminiWorkLayer.extraStyle(); if (extra) said ??= ''; lay(extra); }); on(ev.CHAT_CHANGED, ()=>lay());
    let init=null, localText, release;
    function readyNow() {
      if (!runtimeDisposed && !init && Object.keys(items()).length) {
        // 本机文件丢失时，允许后台继续找回同版作品。打开设置和首次生成共用这一次等待。
        localText = new Promise(resolve => { release = resolve; });
        cleanupFns.push(release);
        const pending = turn(() => speak(true, release)).finally(release);
        let timer;
        const limit = new Promise(resolve => { timer = setTimeout(resolve, 1500); });
        init = Promise.race([pending, limit]).finally(() => clearTimeout(timer));
      }
      return init || Promise.resolve();
    }
    ready=readyNow;
    // 当前脚本初始化完即预读，省去开机时额外的定时等待。
    Promise.resolve().then(ready);
    cleanupFns.push(() => { try { c?.setExtensionPrompt?.(TEXT, '', 1, 0, false, 0); } catch { } for (const e of D.querySelectorAll('style[id^="hemini-w"]')) e.remove(); }); }
  const prefs = () => { const b = box(); for (const [k, v] of [['saved', []], ['liked', []]]) if (!Array.isArray(b[k])) b[k] = v; b.author = String(b.author ?? ''); b.adult = !!b.adult; return b; };
  return { prefs, keep, items, get, missing, ready:()=>ready(), prefer, install, toggle, remove, back, recall, body, piecesOf, onChange(f) { ears.add(f); return () => ears.delete(f); } };
})();
