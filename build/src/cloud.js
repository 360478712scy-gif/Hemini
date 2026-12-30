// ── 线上工坊 ── 和后台说话的只有这里。不注册也能用：第一次点赞、评价、发布时，悄悄领一个匿名身份，存在酒馆自己的设置里。
// 注册账号只要名字和密码，好处是换一台电脑也接得上：预设方案、收藏、安装记录跟着走。
// 密码在这边先做二十万次运算再送出去，后台看不到原文。聊天内容和接口密钥从不经过这里。
const heminiCloud = (() => {
  const HOME = 'https://workshop.hemini.workers.dev', TERMS = 1, SPOT = 'hemini_cloud', ears = new Set(); let loose = null, busy = null;
  // 本机联调时换成自己的后台：只认本机地址
  const base = () => { try { const v = W.localStorage.getItem('hemini-cloud-base'); if (v && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(v)) return v; } catch { } return HOME; };
  const box = () => { const s = adapter.getST()?.extensionSettings; if (!s) return loose ??= {}; if (!s[SPOT] || typeof s[SPOT] !== 'object') s[SPOT] = {}; return s[SPOT]; }, keep = () => { try { adapter.getST()?.saveSettingsDebounced?.(); } catch { } for (const f of [...ears]) try { f(); } catch { } };
  class Fault extends Error { constructor(m, more = {}) { super(m); Object.assign(this, more); } }
  // 一次来回。连不上、被拒绝，都换成能直接给人看的一句话
  async function call(method, path, { body, raw, auth = false, wait = 20000 } = {}) {
    const stop = new W.AbortController(), t = setTimeout(() => stop.abort(), wait), me = box(); let r; try { r = await W.fetch(base() + '/v1/' + path, { method, headers: { ...(auth && me.token ? { authorization: 'Bearer ' + me.token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined), signal: stop.signal, credentials: 'omit' }); } catch { throw new Fault('无法连接创意工坊，请检查网络后重试。', { code: 'offline' }); } finally { clearTimeout(t); }
    let v = null; try { v = await r.json(); } catch { } if (r.ok && v) return v; throw new Fault(v?.error || '创意工坊暂时不可用，请稍后重试。', { ...v, status: r.status });
  }
  // 要写东西才需要身份：没有就领一个；旧的失效了（比如在别处改了密码），匿名的重新领，登录过的请他重新登录
  // 异步请求只属于发起它的那个账号，旧回执不能清掉新登录或带着新身份重放。
  function current(token) {
    if (box().token !== token) throw new Fault('账号已切换。', { code: 'switched' });
  }
  async function join() {
    const me = box(), token = me.token, v = await call('POST', 'me', { body: { name: me.name || '', terms: me.terms || 0 } });
    current(token); Object.assign(me, { token: v.token, id: v.id, login: '' }); keep(); return v;
  }
  const anonymous = () => busy ??= join().finally(() => { busy = null; });
  async function ask(method, path, o = {}) {
    const me = box();
    let token = me.token || (await anonymous()).token;
    const send = async (verb = method, route = path, options = o) => {
      current(token);
      try { return await call(verb, route, { ...options, auth: true }); }
      finally { current(token); }
    };
    try { return await send(); } catch (e) {
      current(token);
      if (e.code === 'token') {
        if (me.login) { leave(); throw new Fault('登录已失效，请重新登录。', { code: 'login' }); }
        me.token = ''; me.id = ''; token = (await anonymous()).token; return send();
      }
      if (e.code === 'terms' && me.terms >= TERMS) { await send('PUT', 'me', { body: { terms: TERMS } }); return send(); }
      throw e;
    }
  }

  // ── 密码 ── 浏览器自带的算法只在 https 和本机网址上能用；用局域网网址开酒馆时，换成下面这份一样结果的
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''), TIMES = 200000;
  async function key(login, pass) {
    const enc = new TextEncoder(), salt = enc.encode('hemini-workshop|' + login.trim().toLowerCase()), p = enc.encode(pass.normalize('NFC')); if (W.crypto?.subtle) { const k = await W.crypto.subtle.importKey('raw', p, 'PBKDF2', false, ['deriveBits']); return hex(await W.crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: TIMES }, k, 256)); }
    return new Promise((ok, no) => { const u = W.URL.createObjectURL(new W.Blob(['(' + heminiStretch + ')()'], { type: 'text/javascript' })), w = new W.Worker(u); w.onmessage = e => { ok(hex(e.data)); w.terminate(); W.URL.revokeObjectURL(u); }; w.onerror = () => { no(new Fault('当前浏览器无法完成加密，请使用 HTTPS 或本机地址打开酒馆。')); w.terminate(); }; w.postMessage([p, salt, TIMES]); });
  }

  // ── 账号 ──
  const enter = v => { resetSync(); Object.assign(box(), { token: v.token, id: v.id, login: v.login, name: v.name || '' }); keep(); return v; };
  const signup = async (login, pass) => { const v = await ask('POST', 'account', { body: { login, key: await key(login, pass) } }); box().login = v.login; keep(); return v; };      // 原来的匿名身份原样变成账号
  const login = async (name, pass) => enter(await call('POST', 'account/login', { body: { login: name, key: await key(name, pass) } }));
  const rescue = async (name, code, pass) => enter(await call('POST', 'account/rescue', { body: { login: name, rescue: code, key: await key(name, pass) } }));
  const repass = async (old, pass) => { const n = box().login; return ask('PUT', 'account', { body: { old: await key(n, old), key: await key(n, pass) } }); };
  const leave = () => { resetSync(); for (const k of ['token', 'id', 'login', 'name', 'revs']) Reflect.deleteProperty(box(), k); keep(); };
  const logout = async () => { const token = box().token; try { await call('POST', 'account/logout', { auth: true }); } catch { /* 连不上也照样退出 */ } if (box().token !== token) return false; leave(); return true; };
  const close = async pass => {
    const { login, token } = box(), options = login ? { body: { key: await key(login, pass || '') } } : {};
    current(token); await ask('DELETE', 'me', options); leave();
  };

  // ── 同步 ── 本机和账号各改过一些时，两边合并，谁也不盖掉谁
  let syncing = null; const parts = new Map(); const share = (name, o) => { parts.set(name, o); };
  function resetSync() {
    clearTimeout(later); syncing = null;
    delete box().revs; delete box().synced;
  }
  // 大文风库在发送前才压缩。酒馆本地、方案和小文风库仍是普通 JSON。
  async function forCloud(name, data) {
    if (name!=='kits' || !data.styles && !data.list?.some(k=>k.state?.style)) return data;
    const canZip=W.CompressionStream && W.DecompressionStream && W.Blob && W.Response;
    if (!canZip || new TextEncoder().encode(JSON.stringify(data)).length<128*1024) return data;
    const styles=data.styles, snapshots=[];
    // pack 返回的是副本，去掉重复的大段文字，保留原来的方案结构。
    for (const k of data.list) if (k.state?.style) {
      snapshots.push([k.id,k.state.style]);
      delete k.state.style;
    }
    const stream=new W.Blob([JSON.stringify({styles,snapshots})]).stream().pipeThrough(new W.CompressionStream('gzip'));
    const bytes=new Uint8Array(await new W.Response(stream).arrayBuffer());
    let s='';
    for (let i=0;i<bytes.length;i+=32768) s+=String.fromCharCode(...bytes.subarray(i,i+32768));
    data.styles={gzip:W.btoa(s)};
    return data;
  }
  async function fromCloud(name, data) {
    if (name!=='kits' || !data?.styles?.gzip) return data;
    if (!W.DecompressionStream) throw new Fault('请用支持解压的新版浏览器同步文风。本机内容已保留。');
    const bytes=Uint8Array.from(W.atob(data.styles.gzip),c=>c.charCodeAt(0));
    const stream=new W.Blob([bytes]).stream().pipeThrough(new W.DecompressionStream('gzip'));
    const {styles,snapshots}=await new W.Response(stream).json(), by=new Map(snapshots);
    for (const k of data.list) if (by.has(k.id) && k.state) k.state.style=by.get(k.id);
    data.styles=styles;
    return data;
  }
  async function syncOne(name, { pack, merge }, token) {
    const me = box(), path = 'me/box/' + name;
    for (let i = 0; i < 4; i++) {
      current(token);
      const far = await ask('GET', path); current(token);
      (me.revs ||= {})[name] = far.rev;
      if (far.body) {
        const body=await fromCloud(name,far.body);
        current(token); merge(body);
      }
      try {
        const body=await forCloud(name,pack());
        current(token);
        const v = await ask('PUT', path, { body: { rev: far.rev || 0, body } }); current(token);
        me.revs[name] = v.rev; keep(); return;
      } catch (e) {
        if (e.status===413 && name==='kits') throw new Fault('方案与文风已保存在本机，超过工坊单次同步容量。', {code:'full'});
        if (e.code !== 'behind') throw e;
        me.revs[name] = e.rev; // 下一轮重新取最新版本，再解压合并。
        if (i === 3) throw new Fault('云端仍在更新，本机改动已保留。', { code: 'behind' });
      }
    }
  }
  function sync() {
    const me = box(), token = me.token;
    if (!me.login || !token) return Promise.resolve(false);
    if (syncing) return syncing;
    const job = (async () => {
      for (const [n, o] of parts) await syncOne(n, o, token);
      current(token); me.synced = Date.now(); keep(); return true;
    })().finally(() => { if (syncing === job) syncing = null; });
    return syncing = job;
  }
  let later = 0; const soon = () => { if (!box().login) return; clearTimeout(later); later = setTimeout(() => { if (!runtimeDisposed) sync().catch(e => { if (e.code==='full') W.toastr?.warning(e.message); else if (e.code !== 'offline') console.warn('[Hemini 工坊] 同步', e.message); }); }, 4000); }; cleanupFns.push(() => clearTimeout(later));

  return { call, ask, share, sync, soon, signup, login, rescue, repass, logout, close, Fault, cover: h => base() + '/v1/cover/' + h, page: p => base() + p, TERMS,
    get me() { return box(); }, get agreed() { return (box().terms || 0) >= TERMS; }, async agree() { const me = box(); me.terms = TERMS; keep(); if (me.token) call('PUT', 'me', { body: { terms: TERMS }, auth: true }).catch(() => { }); }, rename(n) { const me = box(); me.name = n; keep(); if (me.token) call('PUT', 'me', { body: { name: n }, auth: true }).catch(() => { }); }, onChange(f) { ears.add(f); return () => ears.delete(f); } };
})();
// 二十万次 HMAC-SHA-256。只在没有自带算法的网址上才用到，放在后台线程里算
function heminiStretch() {
  const K = new Uint32Array(64), H0 = new Uint32Array(8); { let n = 2, i = 0; const frac = x => (x - Math.floor(x)) * 4294967296 | 0; while (i < 64) { let p = true; for (let j = 2; j * j <= n; j++) if (n % j === 0) { p = false; break; } if (p) { if (i < 8) H0[i] = frac(Math.sqrt(n)); K[i++] = frac(Math.cbrt(n)); } n++; } }
  const w = new Uint32Array(64); function block(s, m, o) { for (let i = 0; i < 16; i++) w[i] = m[o + i]; for (let i = 16; i < 64; i++) { const a = w[i - 15], b = w[i - 2]; w[i] = (w[i - 16] + (((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3)) + w[i - 7] + (((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10))) | 0; } let [a, b, c, d, e, f, g, h] = s; for (let i = 0; i < 64; i++) { const t = (h + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0, u = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0; h = g; g = f; f = e; e = (d + t) | 0; d = c; c = b; b = a; a = (t + u) | 0; } s[0] += a; s[1] += b; s[2] += c; s[3] += d; s[4] += e; s[5] += f; s[6] += g; s[7] += h; }
  const words = b => { const n = Math.ceil((b.length + 9) / 64) * 16, o = new Uint32Array(n); b.forEach((v, i) => { o[i >> 2] |= v << (24 - i % 4 * 8); }); o[b.length >> 2] |= 128 << (24 - b.length % 4 * 8); return o; }, hash = b => { const s = H0.slice(), m = words(b); m[m.length - 1] = b.length * 8; for (let i = 0; i < m.length; i += 16) block(s, m, i); return s; }, bytes = s => { const o = new Uint8Array(s.length * 4); s.forEach((v, i) => { o[i * 4] = v >>> 24; o[i * 4 + 1] = v >>> 16; o[i * 4 + 2] = v >>> 8; o[i * 4 + 3] = v; }); return o; };
  onmessage = ({ data: [p, salt, times] }) => {
    if (p.length > 64) p = bytes(hash(p)); const pad = x => { const o = new Uint32Array(16); for (let i = 0; i < 64; i++) o[i >> 2] |= ((p[i] || 0) ^ x) << (24 - i % 4 * 8); const s = H0.slice(); block(s, o, 0); return s; }, inn = pad(0x36), out = pad(0x5c), tail = new Uint32Array(16);
    const mac = m => { const s = inn.slice(), q = words(m); q[q.length - 1] = (m.length + 64) * 8; for (let i = 0; i < q.length; i += 16) block(s, q, i); return end(s); }, end = s => { tail.fill(0); tail.set(s); tail[8] = 0x80000000; tail[15] = 768; const o = out.slice(); block(o, tail, 0); return o; }, next = u => { tail.fill(0); tail.set(u); tail[8] = 0x80000000; tail[15] = 768; const s = inn.slice(); block(s, tail, 0); return end(s); };
    const first = new Uint8Array(salt.length + 4); first.set(salt); first[first.length - 1] = 1; let u = mac(first); const r = u.slice(); for (let i = 1; i < times; i++) { u = next(u); for (let j = 0; j < 8; j++) r[j] ^= u[j]; } postMessage(bytes(r).buffer);
  };
}
