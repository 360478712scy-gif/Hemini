// 可选的语义检索。仅在玩家明确选择时记住在线连接。绝不从主模型设置借用凭据。
function createSemanticSearch() {
  const KEY = 'hemini-retrieval-v1';
  const MAX_DOCS = 768, MAX_BYTES = 12 * 1024 * 1024, BATCH = 24;
  const index = new Map(), pending = new Set();
  let indexBytes = 0, capacity = MAX_DOCS, epoch = 0, queryId = 0, manual = false;
  const empty = () => ({ on: false, url: '', model: '', key: '' });
  const load = () => {
    let stored;
    try { stored = JSON.parse(W.localStorage.getItem(KEY) || '{}'); } catch { }
    const read = kind => {
      const x = stored?.[kind];
      const url = typeof x?.url === 'string' ? x.url : '', name = typeof x?.model === 'string' ? x.model : '';
      let home = false; try { home = !!name && /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(url).hostname); } catch { }
      const remember = stored?.remember === true;
      if (remember && x?.on === true) {
        try { return profile({ [kind]: x }, kind); } catch { }
      }
      return { ...empty(), url, model: name, on: x?.on === true && home && !x?.key };
    };
    return { embed: read('embed'), rank: read('rank'), cards: stored?.cards === true, remember: stored?.remember === true };
  };
  let cfg;
  const loopback = url => /^(?:localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname);
  // 测通的连接按实测速率留出时间。检索失败时仍用原来的文字检索，不取消正文。
  const latency = new Map();
  const keyOf = c => JSON.stringify([c.url,c.model]);
  const waitLimit = () => {
    const list = [cfg.embed,cfg.rank].filter(x => x.on);
    const usual = list.some(x => !loopback(new URL(x.url))) ? 2200 : 1000;
    const measured = list.reduce((total,c) => total + (latency.get(keyOf(c)) || 0),0);
    return Math.max(usual, Math.min(8000, Math.ceil(measured * 1.5)));
  };
  function address(raw, kind) {
    if (raw.length > 2048 || /[?#]/.test(raw)) throw Error('endpoint');
    const url = new URL(raw);
    const local = loopback(url);
    if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
        url.search || url.hash || url.username || url.password) throw Error('endpoint');
    const op = kind === 'embed' ? 'embeddings' : 'rerank';
    if (url.pathname === '/') url.pathname = kind === 'embed' ? '/v1' : '/v2';
    url.pathname = url.pathname.replace(/\/+$/, '');
    if (!url.pathname.endsWith('/' + op)) url.pathname += '/' + op;
    return url.href;
  }
  function profile(input, kind) {
    const raw = input?.[kind] || {}, model = String(raw.model || '').trim();
    if (!raw.on && !raw.url) return empty();
    try {
      const url = address(String(raw.url || '').trim(), kind);
      if (raw.on && (!model || /[\r\n]/.test(model))) throw Error('model');
      return { on: raw.on === true, url, model, key: String(raw.key || '').trim() };
    } catch (e) {
      if (!raw.on) return empty();
      throw e;
    }
  }
  cfg = load();
  function cancel(kind) {
    if (!kind) epoch++;
    if (!kind || kind === 'query') queryId++;
    for (const job of [...pending]) if (!kind || job.kind === kind) job.cancel();
  }
  function clear() {
    cancel(); index.clear(); indexBytes = 0; capacity = MAX_DOCS;
  }
  function configure(input) {
    const next = { embed: profile(input, 'embed'), rank: profile(input, 'rank'), cards: input?.cards === true, remember: input?.remember === true };
    if (next.embed.url !== cfg.embed.url || next.embed.model !== cfg.embed.model || next.embed.key !== cfg.embed.key ||
        !next.embed.on) clear();
    else cancel('query');
    cfg = next;
    // 默认只恢复无密钥的本机服务。保存时一次替换整份连接，防止改地址后沿用旧密钥。
    const fields = ({ url, model, on, key }) => cfg.remember ? {url, model, on, key}
      : on && url && !key && loopback(new URL(url)) ? {url, model, on} : {url, model};
    try { W.localStorage.setItem(KEY, JSON.stringify({ embed: fields(cfg.embed), rank: fields(cfg.rank), cards: cfg.cards, remember:cfg.remember })); }
    catch {
      try { W.localStorage.removeItem(KEY); } catch { }
      cfg.remember = false;
      return false;
    }
    return true;
  }
  const state = () => ({ embed: cfg.embed.on, rank: cfg.rank.on, cards: cfg.cards, size: index.size, manual,
    configured: !!(cfg.embed.url.trim() && cfg.embed.model.trim()) });
  // 原生 fetch 与忽略 signal 的第三方实现都受同一截止时间约束。迟到的响应不写入索引。
  async function bounded(work, ms, kind) {
    const ac = new W.AbortController();
    let timer, cancel;
    const timeout = new Promise((_, reject) => {
      cancel = () => { ac.abort(); reject(Error('cancel')); };
      timer = setTimeout(() => { ac.abort(); reject(Error('timeout')); }, ms);
    });
    const job = { cancel, kind };
    pending.add(job);
    try { return await Promise.race([timeout, work(ac.signal)]); }
    finally { clearTimeout(timer); pending.delete(job); }
  }
  async function post(connection, body, signal) {
    const headers = { 'Content-Type': 'application/json' };
    if (connection.key) headers.Authorization = 'Bearer ' + connection.key;
    if (signal.aborted) throw Error('cancel');
    const start = Date.now();
    const response = await W.fetch(connection.url, { method: 'POST', signal, headers, credentials: 'omit',
      referrerPolicy: 'no-referrer', redirect: 'error', cache: 'no-store', body: JSON.stringify({ model: connection.model, ...body }) });
    if (signal.aborted) throw Error('cancel');
    if (!response.ok) throw Error('http-' + response.status);
    const value = await response.json();
    if (signal.aborted) throw Error('cancel');
    const key = keyOf(connection);
    if (latency.size > 8) latency.delete(latency.keys().next().value);
    latency.set(key, Math.max(latency.get(key) || 0, Date.now() - start));
    return value;
  }
  function vector(v) {
    if (!Array.isArray(v) || v.length < 2 || v.length > 16384) throw Error('vector');
    let norm = 0;
    for (const x of v) {
      if (!Number.isFinite(x)) throw Error('vector');
      norm += x * x;
    }
    if (!Number.isFinite(norm) || !norm) throw Error('norm');
    const inv = 1 / Math.sqrt(norm);
    return Float32Array.from(v, x => x * inv);
  }
  async function embed(c, input, signal) {
    const { data } = await post(c, { input, encoding_format: 'float' }, signal);
    if (!Array.isArray(data) || data.length !== input.length) throw Error('count');
    const out = new Array(input.length);
    let dimension;
    for (const entry of data) {
      const i = entry?.index;
      if (!Number.isInteger(i) || i < 0 || i >= input.length || out[i]) throw Error('index');
      const v = vector(entry.embedding);
      if (dimension && v.length !== dimension) throw Error('dimension');
      dimension = v.length; out[i] = v;
    }
    return out;
  }
  async function rerank(c, query, docs, signal) {
    const body = { query, documents: docs.map(d => d.text), top_n: Math.min(6, docs.length) };
    const { results } = await post(c, body, signal);
    if (!Array.isArray(results) || results.length > docs.length) throw Error('rank');
    const scores = new Map();
    for (const r of results) {
      const i = r?.index, score = r?.relevance_score;
      if (!Number.isInteger(i) || i < 0 || i >= docs.length || scores.has(i) || !Number.isFinite(score)) throw Error('score');
      scores.set(i, score);
    }
    return [...scores].map(([i, score]) => ({ doc: docs[i], score })).sort((a,b) => b.score - a.score);
  }
  const test = (input, kind) => bounded(async signal => {
    const c = profile({ [kind]: { ...input[kind], on: true } }, kind);
    if (kind === 'embed') return (await embed(c, ['旧渡口'], signal))[0].length;
    const result = await rerank(c, '旧渡口', [{text:'河岸的渡船'}, {text:'山间的车站'}], signal);
    if (!result.length) throw Error('empty');
    return result.length;
  }, 8000, 'test');
  function store(d, v) {
    if (index.has(d.stamp)) return;
    capacity = Math.min(MAX_DOCS, Math.floor(MAX_BYTES / v.byteLength));
    while (index.size && (index.size >= MAX_DOCS || indexBytes + v.byteLength > MAX_BYTES)) {
      const key = index.keys().next().value;
      indexBytes -= index.get(key).byteLength; index.delete(key);
    }
    index.set(d.stamp, v); indexBytes += v.byteLength;
  }
  const documentFor = (id, body, score) => {
    const text = body.trim().slice(0, 1400);
    return { id, text, stamp: heminiStamp(text), score };
  };
  // 当轮仅查非固定、非常驻旧卷。卡资料与发包共用同一个可见性和解锁判断。
  function volumes(pool, input = '') {
    const order = new Map(HeminiMemory.search(pool, HeminiMemory.queryFor(input)).map((item, i) => [item.number, i]));
    const main = [], events = [];
    for (const {vol,number} of pool.slice().reverse()) {
      const id='v/'+number, score=order.has(number) ? 200-Math.min(100,order.get(number)) : 0;
      const whole=documentFor(id,HeminiMemory.documentText(vol),score);
      const parts=vol.events?.length ? HeminiFacts.passages(vol,whole.text) : [];
      if (!parts.length) { main.push(whole); continue; }
      // 同一份已允许检索的文字拆成纪要与事件，不读取原楼。索引先覆盖各卷，再逐卷补齐事件。
      const parent={id,stamp:whole.stamp};
      const summary = documentFor(id,vol.summary,score);
      if (summary.text) main.push({...summary,parent});
      parts.reverse().forEach(({text,at},i)=>{
        const doc=documentFor('e/'+number+'/'+i,text,score);
        (events[i] ||= []).push({...doc,parent,at});
      });
    }
    return main.concat(events.flat());
  }
  function documents(pool, packets, input, recent) {
    const docs = volumes(pool, input);
    if (cfg.cards && packets.length) {
      const { rows } = AstraContext.candidates(packets, { input, recent });
      for (const row of rows) {
        if (row.required) continue;
        docs.push(documentFor('c/' + row.key, row.levels.find(Boolean), row.score));
      }
    }
    return docs.sort((a,b) => b.score - a.score);
  }
  // 先确定容量范围再跳过已存项，超过上限的存档不会在每轮检索时反复挤掉前一批。
  function missing(docs, query = '') {
    const seen = new Set(), batch = [];
    const width = n => Math.min(256,n);
    let longest = width(query.length);
    for (const d of docs) {
      if (seen.has(d.stamp)) continue;
      if (seen.size >= capacity) break;
      seen.add(d.stamp);
      if (index.has(d.stamp)) continue;
      if (query) {
        // 本机批处理会将同批序列补到最长一条。长卷逐轮补齐，手动建索引仍用完整批次。
        longest = Math.max(longest,width(d.text.length));
        if (batch.length >= BATCH - 1 || (batch.length + 2) * longest > 1536) break;
      }
      batch.push(d);
    }
    return batch;
  }
  async function build(pool, progress = () => {}) {
    if (manual || !cfg.embed.on) return;
    const todo = missing(volumes(pool));
    const version = epoch;
    manual = true;
    try {
      for (let i = 0; i < todo.length; i += BATCH) {
        const batch = todo.slice(i, Math.min(capacity, i + BATCH));
        if (!batch.length) break;
        const values = await bounded(signal => embed(cfg.embed, batch.map(d => d.text), signal), 15000, 'build');
        if (version !== epoch) return;
        batch.forEach((d, n) => store(d, values[n]));
        progress(i + batch.length, todo.length);
        if (index.size < i + batch.length) break;
      }
      return index.size;
    } finally { manual = false; }
  }
  function similar(query, docs) {
    const found = [];
    for (const doc of docs) {
      const v = index.get(doc.stamp);
      if (!v || v.length !== query.length) continue;
      let score = 0;
      for (let i = 0; i < query.length; i++) score += v[i] * query[i];
      found.push({ doc, score });
    }
    return found.sort((a,b) => b.score - a.score);
  }
  // 本机 BGE 同批按最长文本补齐。只有向量已覆盖全部候选时，才给二次排序控制批量。
  // 保留语义第一和最强字面命中，至少两条。只选整条，原卷、向量命中和云端请求不变。
  function rankBatch(list, query, complete) {
    if (!complete || list.length <= 2 || cfg.rank.model !== 'BAAI/bge-reranker-v2-m3' ||
        !loopback(new URL(cfg.rank.url))) return list;
    const limit = 1152;
    if (list.length * (query.length + Math.max(...list.map(d=>d.text.length))) <= limit) return list;
    const literal = list.reduce((a,b)=>a.score >= b.score ? a : b);
    const selected = [list[0], literal === list[0] ? list[1] : literal];
    let longest = Math.max(...selected.map(d=>d.text.length));
    for (const d of list) {
      if (selected.includes(d)) continue;
      const next = Math.max(longest,d.text.length);
      if ((query.length + next) * (selected.length + 1) > limit) continue;
      longest = next;
      selected.push(d);
    }
    return selected;
  }
  async function search({ input, recent, pool = [], packets = [] }) {
    if (!cfg.embed.on && !cfg.rank.on) return null;
    cancel('query');
    const id = queryId;
    const q = String(input || '').trim().slice(-512), start = Date.now(), version = epoch;
    const picked = new Map(), stats = { pool: 0, indexed: 0, reused: 0, ranked: 0, used: 0 };
    const docs = documents(pool, packets, q, recent);
    if (!q || !docs.length) return null;
    stats.pool = docs.length;
    const best = (list, floor, reason, vectors = false) => {
      const seen = new Set();
      const unique = list.filter(({doc}) => {
        if (seen.has(doc.stamp)) return false;
        seen.add(doc.stamp); return true;
      });
      if (!unique.length) return;
      const high = unique[0].score;
      // 分数不是概率。相近度整体偏高或偏平时减少无关命中；没有明显胜出项时保留少量不同候选。
      if (vectors && unique.length > 1) {
        const median = unique[Math.floor(unique.length / 2)].score;
        if (high < 0.5) return;
        if (unique.length > 3 || high < 0.75) floor = Math.max(floor, median + 0.065);
      }
      if (!vectors && unique.length > 1 && high - unique.at(-1).score < 0.01) return;
      // 相似度只作初筛。普通追问保留两个相近片段，别让弱候选占满发送额度。
      const gap = vectors ? (high >= 0.75 ? 0.075 : 0.15) : 0.12;
      for (const {doc, score} of unique.slice(0,vectors ? 2 : 4)) {
        if (score < floor || high - score > gap) break;
        picked.set(doc.id, { reason, stamp: doc.stamp, bonus: 125 - 12 * picked.size });
      }
    };
    const candidates = [];
    const add = d => {
      if (candidates.length < 16 && !candidates.some(x => x.stamp === d.stamp)) candidates.push(d);
    };
    try {
      await bounded(async signal => {
        if (cfg.embed.on) {
          try {
            stats.reused = docs.filter(d => index.has(d.stamp)).length;
            const batch = manual ? [] : missing(docs,q);
            const [query, ...values] = await embed(cfg.embed, [q, ...batch.map(d => d.text)], signal);
            if (signal.aborted || epoch !== version) return;
            batch.forEach((d,i) => store(d, values[i]));
            const found = similar(query, docs);
            stats.indexed = found.length;
            best(found, 0.48, '语义相近', true);
            for (const hit of found) {
              add(hit.doc);
              if (candidates.length === 8) break;
            }
          } catch { if (!signal.aborted) stats.embedFailed = true; }
        }
        if (cfg.rank.on && !signal.aborted && version === epoch) {
          for (const d of docs) add(d);
          try {
            const batch = rankBatch(candidates, q, stats.indexed === stats.pool);
            const list = await rerank(cfg.rank, q, batch, signal);
            if (signal.aborted || epoch !== version) return;
            stats.ranked = batch.length;
            // 重排只提升可信候选。低分、空结果、模型间分歧均不抹掉已经找回的段落。
            const prior = [...picked];
            picked.clear();
            best(list, 0.2, '模型重排');
            stats.promoted = picked.size;
            // 两路都指向同一条高置信资料，且重排明确拉开差距时，省去低分旁枝。
            const agreed = prior.length && list.length >= 2 && prior[0][0] === list[0].doc.id &&
              list[0].score >= 0.8 && list[0].score - list[1].score >= 0.2;
            for (const [key, value] of agreed ? [] : prior) {
              if (picked.size >= 4) break;
              if (!picked.has(key)) picked.set(key, { ...value, bonus: 125 - 12 * picked.size });
            }
          } catch { if (!signal.aborted) stats.rankFailed = true; }
        }
      }, waitLimit(), 'query');
    } catch (e) {
      stats.timeout = e.message === 'timeout';
      if (stats.timeout && version === epoch && id === queryId) {
        const slow = stats.ranked === 0 && stats.indexed && cfg.rank.on ? cfg.rank : cfg.embed.on ? cfg.embed : cfg.rank;
        latency.set(keyOf(slow),waitLimit());
      }
    }
    if (version !== epoch || id !== queryId) return null;
    // 缓存只按实际片段复用。回到卷时再次绑定整卷指纹，换卷、编辑后的迟到结果不得沿用。
    const byId = new Map(docs.map(d=>[d.id,d])), linked = new Map();
    for (const [key,value] of picked) {
      const d=byId.get(key);
      if (!d?.parent) { linked.set(key,value); continue; }
      const {id,stamp}=d.parent;
      if (!linked.has(id)) linked.set(id,{...value,stamp,locations:[]});
      if (d.at!=null) linked.get(id).locations.push({at:d.at,stamp:d.stamp,bonus:value.bonus});
    }
    stats.used = linked.size; stats.ms = Math.max(0, Date.now() - start);
    return { picked:linked, stats: { ...stats } };
  }
  return { configure, test, state, search, build, cancel, clear, editor: () => cfg };
}
