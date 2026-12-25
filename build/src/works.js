// ── 装作品 ── 按作品的类型，落到酒馆里该去的地方；停用、卸载时原样收回，不在别处留东西。
//   提示词：不写进预设，生成时才放到聊天记录后面、文风条目前面。预设升级、换方案都不影响它。
//   正则：放进酒馆的全局正则。　世界书：新建一本并全局启用。　脚本：放进酒馆助手全局脚本里的「创意工坊」文件夹。
//   界面样式：由这里挂上去。　预设方案：加进「我的方案」。　组合包：里面每一样各去各的地方。
// 装了什么记在酒馆设置里；作品原文存在酒馆的用户文件夹里，断网也能用。
const heminiWorks = (() => {
  const SPOT = 'hemini_shop', TEXT = 'hemini_shop_text', FOLDER = 'hemini-shop-folder', ears = new Set(), file = (id, old) => 'hemini-work-' + id + (old ? '-before' : '') + '.json'; let loose = null;
  const st = () => adapter.getST(), box = () => { const s = st()?.extensionSettings; if (!s) return loose ??= { v: 1, items: {} }; const b = s[SPOT]; if (!b || typeof b !== 'object' || !b.items) s[SPOT] = { v: 1, items: {} }; return s[SPOT]; }, helper = () => W.TavernHelper || {};
  const keep = () => { try { st()?.saveSettingsDebounced?.(); } catch { } for (const f of [...ears]) try { f(); } catch (e) { console.warn('[Hemini 工坊]', e); } }, items = () => box().items, get = id => Object.hasOwn(items(), id) ? items()[id] : null;
  const post = async (p, b) => { const r = await W.fetch(p, { method: 'POST', headers: st().getRequestHeaders(), body: JSON.stringify(b) }); if (!r.ok) throw Error('酒馆返回 ' + r.status); return r; }, b64 = t => { const u = new TextEncoder().encode(t); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return W.btoa(s); };
  const store = (name, v) => post('/api/files/upload', { name, data: b64(JSON.stringify(v)) }), fetchFile = async name => { const r = await W.fetch('/user/files/' + name, { cache: 'no-cache' }); if (!r.ok) throw Error('本机未保存该作品的内容'); return r.json(); }, drop = name => post('/api/files/delete', { path: 'user/files/' + name }).catch(() => { });
  const bodies = new Map();
  // 作品原文：先看手上的，再看本机存的；本机那份没了（比如清理过用户文件），线上还是同一版就再取一次
  async function body(id) {
    if (bodies.has(id)) return bodies.get(id); let b = null; try { b = await fetchFile(file(id)); } catch (e) { const it = get(id), v = it?.hash && await heminiCloud.call('GET', 'works/' + id).catch(() => null); if (!v?.body || v.hash !== it.hash) throw e; b = v.body; store(file(id), b).catch(() => { }); } bodies.set(id, b); return b;
  }

  // 一件作品拆成几样要落地的东西。拆法和后台审核用的是同一份（works-split.js，一字不差）：审核看过的就是装上去的，认不出来的不装
  const must = v => { if (!v) throw Error('作品内容格式无法识别，未安装。'); return v; }, piecesOf = (x, b) => must(heminiSplit.pieces(x.kind, b?.content, x.name)), front = id => 'hemini-' + id + '-', tag = (x, p) => front(x.id) + p.i;
  // 装的时候记一个指纹，卸载时一比就知道玩家自己有没有改过
  const print = v => { const t = JSON.stringify(v) || ''; let a = 0xdeadbeef, b = 0x41c6ce57; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } return (a >>> 0).toString(36) + (b >>> 0).toString(36); }, bookPrint = async n => print(Object.values((await st().loadWorldInfo(n)).entries).map(e => [e.comment, e.content, !!e.disable, e.key]));      // 用酒馆自己的读法，字段不全的世界书也读得了
  const uuid = () => W.crypto?.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

  // ── 各类怎么装 ── 可以重复做，结果一样。停用、卸载不分类，都在 pull() 里
  const styleOf = id => D.getElementById(id), globals = () => { const s = st().extensionSettings; if (!Array.isArray(s.regex)) s.regex = []; return s.regex; };
  const trees = fn => { const h = helper(); if (!h.updateScriptTreesWith) throw Error('需要安装酒馆助手后才能使用脚本作品'); return h.updateScriptTreesWith(l => { let f = l.find(x => x.id === FOLDER); if (!f) { f = { type: 'folder', enabled: true, name: '创意工坊', id: FOLDER, icon: 'fa-store', color: '', scripts: [] }; l.push(f); } f.scripts = fn(f.scripts || []); return f.scripts.length ? l : l.filter(x => x !== f); }, { type: 'global' }); };
  const names = () => helper().getGlobalWorldbookNames?.() || [], bind = l => helper().rebindGlobalWorldbooks?.(l), bookName = (x, p) => '工坊·' + p.name.replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 40) + (x.kind === 'pack' && p.name === x.name ? ' ' + (p.i + 1) : '');
  const ON = {
    text() { },      // 见 speak()
    css(x, p) { let e = styleOf(tag(x, p)); if (!e) { e = D.createElement('style'); e.id = tag(x, p); D.head.append(e); } e.textContent = p.content; },
    regex(x, p) { const l = globals(); must(heminiSplit.regexes(p.content)).forEach((r, n) => { const id = tag(x, p) + '-' + n, had = l.find(q => q.id === id); if (had) had.disabled = r.disabled; else l.push({ ...r, id, scriptName: '工坊·' + (r.scriptName || p.name) }); }); return 'chat'; },
    async world(x, p, it) {
      must(heminiSplit.world(p.content)); const h = helper(); if (!h.importRawWorldbook) throw Error('需要安装酒馆助手后才能使用世界书作品'); const all = h.getWorldbookNames?.() || []; let n = it.books?.[p.i];
      if (!n) { const base = bookName(x, p); n = base; for (let k = 2; all.includes(n); k++) n = base + ' ' + k; }      // 重名的可能是别人的，另起一个名字
      if (!all.includes(n)) { if (!await h.importRawWorldbook(n, p.content)) throw Error('世界书导入失败'); await st()?.updateWorldInfoList?.(); try { (it.prints ||= {})['w' + p.i] = await bookPrint(n); } catch { } }      // 助手只写文件，酒馆自己的名单要叫它刷新
      (it.books ||= {})[p.i] = n; const l = names(); if (!l.includes(n)) await bind([...l, n]);
    },
    script(x, p) { const all = must(heminiSplit.scripts(p.content)); return void trees(l => { all.forEach((s, n) => { const id = tag(x, p) + '-' + n, had = l.find(q => q.id === id); if (had) { had.enabled = true; return; } l.push({ type: 'script', enabled: true, name: s.name || p.name, id, content: s.content, info: x.name + ' · ' + x.author, button: s.button, data: s.data }); }); return l; }); },
    kit(x, p, it) { if (it.kits?.[p.i] && heminiKits.get(it.kits[p.i])) return; const v = must(heminiSplit.kit(p.content)), k = heminiKits.add(v.name || p.name, v.state); if (!k) throw Error('预设方案数量已达上限'); (it.kits ||= {})[p.i] = k.id; (it.prints ||= {})['k' + p.i] = print(k.state); }
  };
  // ── 停用、卸载 ── 只按编号收，不看作品原文：原文读不到的时候（断网、用户文件被清理过）也收得干净。
  // 玩家自己改过的世界书和方案不删，只解除绑定，名字记在 kept 里告诉他
  async function pull(it, gone) {
    const pre = front(it.id), mine = q => String(q?.id || '').startsWith(pre), h = helper(); let how = ''; for (const e of [...D.querySelectorAll('style[id]')]) if (mine(e)) e.remove();
    const l = globals(); for (let i = l.length; i--;) if (mine(l[i])) { how = 'chat'; if (gone) l.splice(i, 1); else l[i].disabled = true; }
    if (h.updateScriptTreesWith && (h.getScriptTrees?.({ type: 'global' })?.find?.(x => x.id === FOLDER)?.scripts?.some(mine) ?? true)) trees(l => gone ? l.filter(s => !mine(s)) : (l.forEach(s => { if (mine(s)) s.enabled = false; }), l));
    const books = Object.entries(it.books || {}), on = names(); if (books.some(b => on.includes(b[1]))) await bind(on.filter(n => !books.some(b => b[1] === n))); if (!gone) return how;
    it.kept = []; const all = h.getWorldbookNames?.() || []; for (const [i, n] of books) { if (!all.includes(n)) continue; let same = false; try { same = await bookPrint(n) === it.prints?.['w' + i]; } catch { /* 拿不准有没有改过的，也留着 */ } if (same) await h.deleteWorldbook?.(n); else it.kept.push('世界书「' + n + '」'); }
    for (const [i, id] of Object.entries(it.kits || {})) { const k = heminiKits.get(id), was = it.prints?.['k' + i]; if (!k) continue; if (was === print(k.state)) heminiKits.remove(id); else it.kept.push('方案「' + k.name + '」'); } it.books = {}; it.kits = {}; it.prints = {}; return how;
  }

  // ── 提示词 ── 开着的几件拼在一起，放在聊天记录最后一条后面
  let said = null; async function speak() {
    const c = st(); if (typeof c?.setExtensionPrompt !== 'function') return; const out = []; for (const x of Object.values(items())) { if (!x.enabled || !/^(text|pack)$/.test(x.kind)) continue; try { for (const p of piecesOf(x, await body(x.id))) if (p.kind === 'text') out.push(p.content.trim()); } catch (e) { console.warn('[Hemini 工坊] ' + x.name, e.message); } }
    said = out.filter(Boolean).join('\n\n'); lay();
  }
  const lay = () => { try { if (said != null) st()?.setExtensionPrompt?.(TEXT, said, 1, 0, false, 0); } catch { } };
  // 正则改了，屏幕上的楼层要按新的重画一遍。模型正写着、玩家正改着字的时候不能重画，不然那一段就没了；等停下来再画
  const writing = () => D.body.dataset.generating === 'true' || [D.getElementById('mes_stop'), D.getElementById('curEditTextarea')].some(e => e?.getClientRects().length); let owed = 0; cleanupFns.push(() => clearTimeout(owed));
  const redraw = async how => { if (how !== 'chat') return; clearTimeout(owed); if (writing()) { owed = setTimeout(() => { if (!runtimeDisposed) redraw(how); }, 1500); return; } try { const c = st(); if (c.getCurrentChatId?.()) await c.reloadCurrentChat?.(); } catch (e) { console.warn('[Hemini 工坊] 重绘楼层', e); } };

  let line = Promise.resolve(); const turn = fn => { const p = line.then(fn, fn); line = p.catch(() => { }); return p; };      // 一件一件来，不同时改
  async function put(x, b, it) { let how = ''; for (const p of piecesOf(x, b)) how = await ON[p.kind](x, p, it) || how; return how; }
  // 装一件（已经装着就是更新）。中途哪一样没成功，就把已经放进去的收回来，不留半截
  const install = (x, b) => turn(async () => {
    for (const p of piecesOf(x, b)) must(heminiSplit.fits(p.kind, p.content));      // 每一样都看得懂了才动手
    const old = get(x.id), was = old && await body(x.id).catch(() => null), it = { id: x.id, name: x.name, author: x.author, cat: x.cat, kind: x.kind, version: x.version, hash: x.hash || '', caps: (x.caps || []).map(c => ({ id: c.id, hosts: c.hosts || [], ...(c.more ? { more: c.more } : {}) })), enabled: old?.enabled ?? true, at: Date.now(), ...(was ? { previous: old.version } : {}) }; if (old) { if (was) await store(file(x.id, 1), was); await pull(old, true); it.kept = old.kept; }
    await store(file(x.id), b); bodies.set(x.id, b); items()[x.id] = it; try { const how = await put(it, b, it); if (!it.enabled) await pull(it, false); await speak(); keep(); await redraw(how); return it; }
    catch (e) { await pull(it, true).catch(() => { }); if (was) { items()[x.id] = old; bodies.set(x.id, was); await store(file(x.id), was); if (old.enabled) await put(old, was, old).catch(() => { }); } else { Reflect.deleteProperty(items(), x.id); bodies.delete(x.id); drop(file(x.id)); } await speak(); keep(); throw e; }
  });
  const toggle = (id, on) => turn(async () => { const it = get(id); if (!it) return null; const how = on ? await put(it, await body(id), it) : await pull(it, false); it.enabled = !!on; await speak(); keep(); await redraw(how); return it; });
  const remove = id => turn(async () => { const it = get(id); if (!it) return null; const how = await pull(it, true); Reflect.deleteProperty(items(), id); bodies.delete(id); drop(file(id)); if (it.previous) drop(file(id, 1)); await speak(); keep(); await redraw(how); return it; });
  // 回到更新前的那一版
  const back = id => turn(async () => { const it = get(id); if (!it?.previous) return null; const old = await fetchFile(file(id, 1)); await pull(it, true); it.version = it.previous; it.hash = ''; Reflect.deleteProperty(it, 'previous'); await store(file(id), old); bodies.set(id, old); drop(file(id, 1)); const how = it.enabled ? await put(it, old, it) : ''; await speak(); keep(); await redraw(how); return it; });
  // 工坊撤下来的：装过的自动停用，告诉他为什么
  async function recall(pulled) { const out = []; for (const p of pulled || []) { const it = get(p.id); if (!it || it.pulled && !it.enabled) continue; try { if (it.enabled) await toggle(p.id, false); it.pulled = p.why || '违反使用条例'; out.push(it); } catch (e) { console.warn('[Hemini 工坊] 停用', it.name, e.message); } }      // 真的停下来了才算数，没停成的下次再试
    if (out.length) keep(); return out; }

  // 开机：样式要重新挂上；提示词在每次生成前放好（酒馆换聊天时会清掉）
  async function wake() { for (const x of Object.values(items())) if (x.enabled && /^(css|pack)$/.test(x.kind)) try { for (const p of piecesOf(x, await body(x.id))) if (p.kind === 'css') ON.css(x, p); } catch (e) { console.warn('[Hemini 工坊] ' + x.name, e.message); } await speak(); }
  { const c = st(), on = (n, f) => { if (!n || !c?.eventSource) return; c.eventSource.on(n, f); cleanupFns.push(() => c.eventSource.removeListener(n, f)); }, ev = c?.eventTypes || c?.event_types || {}; on(ev.GENERATION_STARTED, lay); on(ev.CHAT_CHANGED, lay); const t = setTimeout(() => { if (!runtimeDisposed && Object.keys(items()).length) wake(); }, 600); cleanupFns.push(() => { clearTimeout(t); try { c?.setExtensionPrompt?.(TEXT, '', 1, 0, false, 0); } catch { } for (const e of D.querySelectorAll('style[id^="hemini-w"]')) e.remove(); }); }
  const prefs = () => { const b = box(); for (const [k, v] of [['saved', []], ['liked', []]]) if (!Array.isArray(b[k])) b[k] = v; b.author = String(b.author ?? ''); b.adult = !!b.adult; return b; };
  return { prefs, keep, items, get, install, toggle, remove, back, recall, body, piecesOf, onChange(f) { ears.add(f); return () => ears.delete(f); } };
})();
