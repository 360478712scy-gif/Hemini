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
  return { plan, candidates, fromCard, thinking, sourceTag, cost, room, outputLimit };
})();
