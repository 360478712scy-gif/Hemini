// Astra 的通用部分。只读卡片主动提交的公开资料，不解压角色卡存档，也不执行模板。
const AstraContext = (() => {
  const idOK = value => typeof value === 'string' && /^[\w.\-\u3400-\u9fff]{1,72}$/u.test(value);
  const text = (x, n = 512) => typeof x === 'string' && x.length <= n ? x.trim() : '';
  const tags = list => Array.isArray(list) ? list.slice(0, 24).map(s => text(s, 60)).filter(Boolean) : [];
  const names = ['brief', 'standard', 'full'];
  const types = ['character', 'place', 'item', 'memory', 'promise', 'rule', 'event'];
  const has = (s, word) => word.length > 0 && s.includes(word);
  // 本地估算只作资料预算，避免发包时调分词 API。非 ASCII 按一个字符约一个单位算。
  function cost(s) {
    let units = 0;
    for (let i = 0; i < s.length; ++i) units += s.charCodeAt(i) < 128 ? 1 : 3;
    return Math.ceil(units / 3);
  }
  // 酒馆按渠道转换输出上限。只读取，不改玩家设定。
  const outputLimit = data => Math.max(0, Number(data.max_tokens) || 0, Number(data.max_completion_tokens) || 0);

  // 已排好的本轮消息是唯一依据。估算只挂在本轮内部行上，诊断复用，绝不写回酒馆消息。
  function room(rows, max, data, cap) {
    const existing = new Set(), overhead = 6;
    let free = max > 0 ? max - outputLimit(data) - 512 - overhead : Infinity;
    for (const r of rows) {
      const { role, content } = r.msg;
      if (Array.isArray(content)) {
        // 只为可选资料预留余量，不解码、不复制媒体。未知类型或未知窗口宁可少带资料。
        // 实际计费随分辨率、时长和模型变化，诊断中的文字估算不含这些预留值。
        if (!Number.isFinite(free)) free = 0;
        free -= overhead;
        for (const part of content) {
          if (part?.type === 'text' && typeof part.text === 'string') {
            if (role === 'system') existing.add(part.text.trim());
            if (free > 0) free -= cost(part.text);
          } else if (['image_url', 'input_image', 'image'].includes(part?.type)) free -= 4096;
          else if (['audio_url', 'input_audio', 'audio'].includes(part?.type)) free -= 8192;
          else free = 0;
        }
        continue;
      }
      if (typeof content !== 'string') { free = 0; continue; }
      if (role === 'system') existing.add(content.trim());
      if (free > 0 && free !== Infinity) {
        r.estimate = cost(content);
        free -= overhead + r.estimate;
      }
    }
    free = Math.max(0, Math.floor(free));
    return { existing, free, budget: Math.min(cap, free), overhead };
  }

  // 普通卡作者可在卡的扩展字段里明确声明公共资料。此入口不读聊天变量，
  // 不接受状态快照、解锁标记、思考步骤或输出协议，动态适配优先。
  function fromCard(ctx) {
    if (ctx.groupId || ctx.characterId == null) return null;
    const pack = ctx.characters?.[ctx.characterId]?.data?.extensions?.hemini_context;
    if (pack?.schema !== 1 || pack.enabled !== true || !idOK(pack.source) || !Array.isArray(pack.entries)) return null;
    return { schema: 1, source: pack.source, entries: pack.entries };
  }

  function candidates(packets, { input = '', recent = '', budget = 2048, hints = [], ranked } = {}) {
    input = String(input).slice(-8192);
    recent = String(recent).slice(-4096);
    budget = clampNum(budget, 0, 8192, 1, 0);
    const pool = new Map(), hits = new Set(), rankedHints = new Set(hints.slice(0, 64));
    const stats = { candidates: 0, excluded: 0, merged: 0, omitted: 0, budget, used: 0, clipped: false, limited: false, present: 0 };
    let order = 0;
    for (const pack of packets.slice(0, 8)) {
      if (!pack || pack.schema !== 1 || !idOK(pack.source) || !Array.isArray(pack.entries)) continue;
      const flags = new Set(tags(pack.flags));
      for (const e of pack.entries) {
        if (stats.candidates >= 512) { stats.limited = true; break; }
        stats.candidates++;
        // 资料提供者决定解锁和可见性。搜索命中、提示权重、向量相似度都不能绕过此门。
        if (!e || !idOK(e.id) || e.visible !== true || e.locked || e.hidden || e.enabled === false ||
            (e.requires != null && (!Array.isArray(e.requires) || e.requires.length > 24 || !e.requires.every(k => idOK(k) && flags.has(k)))) ||
            (e.variant != null && !idOK(e.variant))) { stats.excluded++; continue; }
        const levels = names.map(n => text(e.levels?.[n], 6000));
        if (!levels.some(Boolean) || levels.some(s => /<%|{{|<script\b/i.test(s))) { stats.excluded++; continue; }
        const name = text(e.name, 64) || e.id;
        const aliases = [name, ...tags(e.aliases)];
        const key = [pack.source, e.id, e.variant || ''].join('/');
        const why = [];
        let score = clampNum(e.priority || 0, -25, 25, 1, 0);
        const bonus = (yes, weight, reason) => {
          if (yes) { score += weight; why.push(reason); }
        };
        const direct = aliases.some(k => has(input, k));
        const seen = aliases.some(k => has(recent, k));
        if (e.when != null && !(e.when === 'always' || e.when === 'mentioned' && direct ||
            e.when === 'recent' && (direct || seen))) { stats.excluded++; continue; }
        if (direct) hits.add(pack.source + '/' + e.id);
        bonus(e.required === true, 1000, '必要');
        bonus(direct, 100, '本轮提及');
        bonus(e.due === true, 80, '约定到期');
        bonus(e.present === true, 45, '同场');
        bonus(e.changed === true, 35, '状态更新');
        bonus(seen, 20, '近期出现');
        bonus(rankedHints.has(key), 12, '可选检索');
        const row = { key, name, variant:e.variant || '', source: pack.source, id: e.id, type: types.includes(e.type) ? e.type : 'rule',
          required: e.required === true, direct, levels, score, why, links: tags(e.relations), order: order++ };
        const old = pool.get(key);
        if (!old) { pool.set(key, row); continue; }
        // 先评分再合并。不同来源或变体绝不因为同名互相覆盖。
        stats.merged++;
        const best = old.score >= score ? old : row;
        best.order = old.order;
        best.why = [...new Set([...old.why, ...why])];
        best.links = [...new Set([...old.links, ...row.links])];
        best.direct = old.direct || direct;
        pool.set(key, best);
      }
    }
    const rows = [...pool.values()];
    for (const row of rows) {
      const pick = ranked?.get('c/' + row.key);
      if (pick && pick.stamp === heminiStamp(row.levels.find(Boolean).slice(0, 1400))) {
        row.score += pick.bonus;
        row.why.push(pick.reason);
      }
      if (row.links.some(id => hits.has(row.source + '/' + id))) {
        row.score += 30; row.why.push('关联人物或事件');
      }
    }
    rows.sort((a, b) => b.score - a.score || a.order - b.order);
    return { rows, stats };
  }

  function plan(packets, options = {}) {
    const { rows, stats } = candidates(packets, options);
    const { budget } = stats, { existing = new Set() } = options;
    const limit = clampNum(options.limit ?? 32, 0, 64, 1, 0);
    // 两次分配。先保住必要项和同场短档，再把余量给焦点人物、约定、物品等。
    // 只有核对过原插件、且每一行都完整命中可见卡片资料的组合才能拆分。
    if (options.bundles?.length) {
      const allowed=new Set(rows.flatMap(r=>r.levels).filter(Boolean));
      for (const text of options.bundles) {
        const parts=text.split('\n');
        if (parts.length<=512 && parts.every(t=>allowed.has(t))) for (const part of parts) existing.add(part);
      }
    }
    const chosen = [], profiles = new Set();
    const size = s => cost(s) + 1;
    for (const row of rows) {
      // 一条世界书已由原生渠道整条发出时，无需再选另一个档位重发。
      if (row.levels.some(t => t && existing.has(t))) { stats.present++; continue; }
      // 只有各档内容都一致时才可提前合并，不能因两个同名人物的短档相同丢掉长档差异。
      const profile=JSON.stringify([row.variant,row.levels]);
      if (profiles.has(profile)) { stats.merged++; continue; }
      // 字符较少的档位未必更省预算。相同用量时优先较低档，升级留给下一轮分配。
      let shortest = -1, amount = Infinity;
      for (let i = 0; i < row.levels.length; i++) {
        const v = row.levels[i];
        if (!v || Math.ceil(v.length / 3) + 1 >= amount) continue;
        const n = size(v);
        if (n < amount) { shortest = i; amount = n; }
      }
      if (chosen.length >= limit || stats.used + amount > budget) {
        if (row.required) stats.clipped = true;
        stats.omitted++; continue;
      }
      stats.used += amount;
      profiles.add(profile);
      chosen.push({ ...row, level: shortest, amount });
    }
    let focal = 0;
    for (const row of chosen) {
      const max = row.type === 'character' ? (focal++ < 2 ? 2 : row.direct ? 1 : 0)
        : row.direct || row.required || row.score >= 75 ? 2 : row.score >= 25 ? 1 : 0;
      for (let l = max; l > row.level; --l) {
        const s = row.levels[l];
        if (!s) continue;
        const n = size(s);
        if (stats.used - row.amount + n > budget) continue;
        stats.used += n - row.amount;
        row.amount = n; row.level = l; break;
      }
    }
    const sent=new Set();
    const unique=chosen.filter(row=>{
      const text=row.variant+'\n'+row.levels[row.level];
      if (!sent.has(text)) { sent.add(text); return true; }
      stats.used-=row.amount; stats.merged++; return false;
    });
    unique.sort((a, b) => a.order - b.order);
    return {
      // 只交付作者明确提供的原文。缺失的档位不自动改写或截断。
      content: unique.map(row => row.levels[row.level]).join('\n'),
      cards: unique.map(row => ({ key: row.key, name: row.name, type: row.type, level: names[row.level],
        score: row.score, reasons: row.why, cost: row.amount, text: row.levels[row.level] })), stats,
    };
  }

  function thinking(sources) {
    const hooks = [], seen = new Set();
    let remaining = 65536, chars = 0;
    function record(order, title, body) {
      const line = [text(title, 60), text(body, 360)].filter(Boolean).join(' · ');
      if (!line || !text(body, 360) || /[<>]|{{|}}/.test(line) || seen.has(line) || chars + line.length > 1500 || hooks.length >= 12) return;
      seen.add(line); chars += line.length;
      hooks.push({ order: Number(order) || 0, line });
    }
    for (const source of sources) {
      if (remaining <= 0 || hooks.length >= 12) break;
      if (typeof source !== 'string' || !/hemini:think:|registerThinkingStep:/i.test(source)) continue;
      const s = source.slice(0, remaining); remaining -= s.length;
      for (const m of s.matchAll(/<!--\s*hemini:think:(-?\d{1,5}):([^<>\n]{1,60}?)\s*-->([\s\S]{1,400}?)<!--\s*\/hemini:think\s*-->/gi)) record(m[1], m[2], m[3]);
      for (const m of s.matchAll(/(?:^|\n|<<<\|catgodml\|)[ \t]*registerThinkingStep:([^<>\r\n]{1,440})(?=>>>|\r?$)/gim)) {
        const parts = m[1].trim().split(/[:：]/);
        const n = /^-?\d{1,5}(?:\.\d+)?$/.test(parts[0]) ? parts.shift() : 0;
        record(n, parts.length > 1 ? parts.shift() : '', parts.join('：'));
      }
    }
    return hooks.sort((a, b) => a.order - b.order);
  }

  // 来源仅供诊断。宏可能早已由宿主求值，绝不在协议层二次执行。
  function sourceTag(id, content) {
    if (id === SUMMARY_EXT_KEY) return '剧情档案';
    if (/^(?:1_memory|summary|memory|3_vectors|4_vectors_data_bank|vectorsMemory|vectorsDataBank|vectors|chromadb)$/i.test(id)) return '记忆或向量';
    if (typeof content !== 'string') return '';
    if (/<%/.test(content)) return 'EJS 模板';
    if (/{{\s*(?:get(?:_message_variable|var|globalvar)|setvar|incvar|roll|random|time|date)\b/i.test(content)) return '动态宏';
    if (/shujuku|TavernDB|<database_[\w-]+|\bACU\b/i.test(content)) return '数据库';
    if (/柏宝书|ST-BaiBai-Book|\bbaibai\b/i.test(content)) return '柏宝书';
    if (/<(?:UpdateVariable|StatusPlaceHolderImpl)\b/i.test(content)) return '变量或状态';
    return '';
  }

  // 通用世界书补漏召回：仅扫描第三方卡中未靠原生关键词命中的纯文本绿灯条目，
  // 跳过 EJS/动态宏/变量/脚本，绝不删改或截断酒馆原本已激活的任何条目。
  const wbStop = new Set('那个 这个 一下 之前 当时 后来 我们 他们 你们 她们 什么 哪里 怎么 今天 现在 时候 还是 记得 了吗 可以 自己 知道 告诉 刚才 继续 然后 一直 为什么 这里 那里 东西 事情 地方 已经 觉得 应该 可能 好像 不过 只是 因为 所以 如果 但是 而且 这样 那样 为了 关系 动不动 城镇 失败 非常 比较 一般 一些 一种 有些 没有 不是'.split(' '));
  function wbTerms(s) {
    const keys = new Set();
    const norm = String(s || '').normalize('NFKC').toLowerCase();
    for (const seg of norm.split(/[的了着过在是和与把被让给从到对往朝向将并及而却就才也都又再更最很太挺还]+/u)) {
      for (const [word] of seg.matchAll(/[\p{Script=Han}\u3040-\u30ff]+|[a-z][a-z0-9_-]*|\d+/gu)) {
        if (/^[a-z\d]/.test(word)) {
          if (word.length > 1) keys.add(word);
        } else {
          for (let j = 1; j < word.length; j++) {
            const pair = word.slice(j - 1, j + 1);
            if (!wbStop.has(pair)) keys.add(pair);
            if (j > 1 && !wbStop.has(pair)) {
              const tri = word.slice(j - 2, j + 1);
              if (!wbStop.has(tri)) keys.add(tri);
            }
          }
        }
      }
    }
    return keys;
  }
  const wbUnsafe = /<%|<script\b|<iframe\b|<UpdateVariable\b|<StatusPlaceHolderImpl\b|mvu_update|initvar|\{\{\s*(?:get|set|inc|add|sub|roll|random|trim|\/\/)/i;
  const wbEpistemicNote = '以下为按话题补充召回的背景参考，不代表在场角色一定知晓或近期发生过相关事件；是否提及仍服从物理限知、角色身份与前文真实记录，不因收到参考资料就强行科普或顺从虚构前情。';
  // 发一条消息就把整本世界书切成词，几百条要卡住半秒、上千条要卡好几秒。所以反过来：只拿本轮说的话切词，到每一条的原文里去找；
  // 切词的规矩和 wbTerms 完全一样，只有命中够多、真要算分的那几条才整条切一遍。原文收拾过的样子按内容记住，下一轮直接用。
  let wbKind = null, wbSeen = new Map();
  // 每个字属于哪一类：1 汉字和假名，2 断开的虚字，3 字母，4 数字，5 字母后面才算的连接号
  function wbTable() {
    if (wbKind) return wbKind; const t = new Uint8Array(65536), han = /[\p{Script=Han}\u3040-\u30ff]/u; for (let i = 0; i < 65536; i++) if (i < 0xd800 || i > 0xdfff) if (han.test(String.fromCharCode(i))) t[i] = 1;
    for (const ch of '的了着过在是和与把被让给从到对往朝向将并及而却就才也都又再更最很太挺还') t[ch.charCodeAt(0)] = 2; for (let i = 97; i < 123; i++) t[i] = 3; for (let i = 48; i < 58; i++) t[i] = 4; t[45] = t[95] = 5; return wbKind = t;
  }
  const wbWide = /\p{Script=Han}/u;
  function wbPlan(terms) {
    const start = new Uint8Array(65536), pairs = new Map(), tris = new Map(), words = new Map();
    terms.forEach((t, n) => { if (/^[a-z\d]/.test(t)) return void words.set(t, n); const p = t.charCodeAt(0) * 65536 + t.charCodeAt(1); start[t.charCodeAt(0)] = 1; if (t.length === 2) pairs.set(p, n); else { if (!tris.has(p)) tris.set(p, new Map()); tris.get(p).set(t.charCodeAt(2), n); } });
    return { start, pairs, tris, words };
  }
  // 在一条原文里找出命中了哪几个词，交给 hit
  function wbScan(s, plan, hit) {
    const kind = wbTable(), { start, pairs, tris, words } = plan, n = s.length; let i = 0;
    while (i < n) {
      const c = s.charCodeAt(i); let k = kind[c];
      if (k === 1 || c >= 0xd800 && c < 0xdc00 && wbWide.test(String.fromCodePoint(s.codePointAt(i)))) {
        let e = i; while (e < n) { const x = s.charCodeAt(e); if (kind[x] === 1) e++; else if (x >= 0xd800 && x < 0xdc00 && wbWide.test(String.fromCodePoint(s.codePointAt(e)))) e += 2; else break; }
        for (let a = i; a + 1 < e; a++) { if (!start[s.charCodeAt(a)]) continue; const p = s.charCodeAt(a) * 65536 + s.charCodeAt(a + 1), q = pairs.get(p); if (q !== undefined) hit(q); if (a + 2 < e) { const r = tris.get(p)?.get(s.charCodeAt(a + 2)); if (r !== undefined) hit(r); } }
        i = e;
      } else if (k === 3 || k === 4) { let e = i + 1; while (e < n && (k === 3 ? (kind[s.charCodeAt(e)] >= 3) : kind[s.charCodeAt(e)] === 4)) e++; if (words.size && e - i > 1) { const w = words.get(s.slice(i, e)); if (w !== undefined) hit(w); } i = e; }
      else i++;
    }
  }
  const wbName = (e, keys) => String(e.comment || e.name || keys[0] || (e.uid ?? e.id ?? '')).trim();
  // 收拾一遍要花时间的都记在这里：能不能用、换好名字的正文、切词用的底稿
  function wbReady(text, name, keys, userName, charName) {
    const sign = name + '\u0000' + keys.join('\u0001') + '\u0000' + userName + '\u0000' + charName, had = wbSeen.get(text); if (had?.sign === sign) return had;
    const raw = text.trim(), bad = raw.length < 40 || raw.length > 6000 || wbUnsafe.test(raw); let body = '';
    if (!bad) { body = raw; if (/[{<]/.test(body)) { if (userName) body = body.replace(/\{\{user\}\}|<USER>/gi, () => userName); if (charName) body = body.replace(/\{\{char\}\}|<(?:BOT|CHAR)>/gi, () => charName); body = body.trim(); } }
    const src = bad ? '' : [name, ...keys, body.slice(0, 2400)].join(' '); return { sign, raw, body, src, bad: bad || /\{\{/.test(body), norm: bad ? '' : src.normalize('NFKC').toLowerCase(), size: 0 };
  }
  // 打开聊天、换角色时酒馆会先读一遍世界书：趁页面空闲把每一条收拾好，等玩家真的发送，就不用现做
  let wbWarm = 0;
  function warm(lore, userName = '', charName = '') {
    const me = ++wbWarm, l = lore.filter(e => e && !e.disable && !e.constant && typeof e.content === 'string'); let i = 0; if (typeof W === 'undefined' || !l.length) return;
    const idle = f => W.requestIdleCallback ? W.requestIdleCallback(f, { timeout: 4000 }) : W.setTimeout(() => f({ timeRemaining: () => 6 }), 60), step = d => { if (me !== wbWarm || runtimeDisposed) return; do { for (let n = 0; n < 8 && i < l.length; n++, i++) { const e = l[i], keys = Array.isArray(e.keys) ? e.keys : (Array.isArray(e.key) ? e.key : []); if (keys.length) wbSeen.set(e.content, wbReady(e.content, wbName(e, keys), keys, userName, charName)); } } while (i < l.length && d.timeRemaining() > 3); if (i < l.length) idle(step); }; idle(step);
  }
  // 这几种条目酒馆自己也不会在这儿用：写明只给别的角色的、要等若干楼才放的、带触发记号的；还有换不掉的宏，原样塞进去会露出花括号
  const wbBarred = (e, who) => { const f = e.characterFilter, names = f?.names || []; return names.length > 0 && !!who && names.includes(who) === !!f.isExclude || f?.tags?.length > 0 || e.delay > 0 || e.cooldown > 0 || /^@@/.test(e.content || ''); };
  function fromWorldBook(lorePool, activeEntries = [], { input = '', recent = '', existing = new Set(), budget = 2048, limit = 3, userName = '', charName = '', who = '' } = {}) {
    const stats = { pool: 0, skipped: 0, recalled: [], used: 0, budget };
    if (!Array.isArray(lorePool) || !lorePool.length || budget < 64) return { content: '', items: [], stats };
    // 每本世界书的编号都从 0 起：不同的书会撞号，所以连书名一起认
    const idOf = e => { const n = e?.uid ?? e?.id; return n == null ? '' : (e.world || '') + '\u0000' + n; }, activeIds = new Set(), activeTexts = new Set();
    for (const a of (activeEntries || [])) { const id = idOf(a); if (id) activeIds.add(id); if (typeof a?.content === 'string') activeTexts.add(a.content.trim()); }
    const qInput = wbTerms(String(input || '').slice(-1024));
    const qRecent = wbTerms(String(recent || '').slice(-320));
    if (!qInput.size && !qRecent.size) return { content: '', items: [], stats };
    const terms = [...qInput, ...[...qRecent].filter(t => !qInput.has(t))], plan = wbPlan(terms), df = new Uint32Array(terms.length), mark = new Int32Array(terms.length).fill(-1), docs = [], keep = new Map();
    for (const e of lorePool) {
      if (!e || e.disable || e.enabled === false || e.constant) continue;
      if (e.vectorized || e.outletName || (e.role > 0) || (e.useProbability && e.probability !== 100)) { stats.skipped++; continue; }
      const keys = Array.isArray(e.keys) ? e.keys : (Array.isArray(e.key) ? e.key : []);
      if (!keys.length) continue;
      const text = typeof e.content === 'string' ? e.content : '', uid = e.uid != null ? String(e.uid) : (e.id != null ? String(e.id) : ''), name = wbName(e, keys), d = wbReady(text, name, keys, userName, charName); keep.set(text, d);
      if (d.bad || wbBarred(e, who)) { stats.skipped++; continue; }
      if (activeIds.has(idOf(e)) || activeTexts.has(d.raw) || activeTexts.has(d.body) || existing.has(d.raw) || existing.has(d.body)) continue;
      const at = docs.length, hits = []; wbScan(d.norm, plan, n => { if (mark[n] === at) return; mark[n] = at; df[n]++; hits.push(n); });
      docs.push({ uid, name, keys, d, hits });
    }
    wbSeen = keep; stats.pool = docs.length;
    if (!docs.length) return { content: '', items: [], stats };

    const N = docs.length, scored = [];
    for (const { uid, name, keys, d, hits } of docs) {
      if (hits.length < 2) continue; hits.sort((a, b) => a - b);
      let score = 0, directHits = 0, direct3 = 0;
      const matched = [];
      for (const n of hits) {
        const t = terms[n], c = df[n]; if (N > 6 && c * 2 > N) continue;
        const idf = Math.log(1 + (N + 0.5) / c);
        if (n >= qInput.size) { score += idf * (t.length >= 3 ? 0.55 : 0.25); continue; }
        score += idf * (t.length >= 3 ? 2.1 : 1.0);
        directHits++;
        if (t.length >= 3) direct3++;
        if (matched.length < 8) matched.push(t);
      }
      if (directHits < 2 || direct3 < 2 && directHits < 3) continue;
      d.size ||= wbTerms(d.src).size;
      const normScore = score / Math.pow(Math.max(1, d.size / 140), 0.35);
      if ((direct3 >= 2 && normScore >= 10) || (directHits >= 3 && normScore >= 12))
        scored.push({ uid, name, keys, body: d.body, tokens: cost(d.body) + 4, score: normScore, directHits, matched });
    }
    scored.sort((a, b) => b.score - a.score || a.tokens - b.tokens);
    const topScore = scored[0]?.score || 0;
    const filtered = scored.filter((d, idx) => idx === 0 || d.score >= Math.max(14, topScore * 0.25));
    const chosen = [];
    const head = '<astra_recalled_lore>\n' + wbEpistemicNote + '\n\n', foot = '\n</astra_recalled_lore>';
    let rem = budget - cost(head + foot);
    for (const d of filtered) {
      if (chosen.length >= limit) break;
      if (d.tokens > rem) continue;
      chosen.push(d);
      rem -= d.tokens;
    }
    if (!chosen.length) return { content: '', items: [], stats };
    const content = head + chosen.map(d => d.body).join('\n\n') + foot;
    stats.used = cost(content);
    stats.recalled = chosen.map(d => ({ uid: d.uid, name: d.name, score: Number(d.score.toFixed(2)), tokens: d.tokens, matched: d.matched }));
    return { content, items: chosen, stats };
  }

  return { plan, candidates, fromCard, fromWorldBook, warm, thinking, sourceTag, cost, room, outputLimit };
})();
