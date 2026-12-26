// 档案保留在聊天里。常驻层给酒馆预留位置，本轮召回等最终消息、输出额度和动态卡资料确定后再选。
// 索引只保留在当前页面，不依赖网络、分词服务、外部向量库或额外模型。
const HeminiMemory = (() => {
  const { cost } = AstraContext;
  const index = new WeakMap();
  const text = v => typeof v.summary === 'string' ? v.summary.trim() : '';
  const documentText = v => v.events?.length ? HeminiFacts.describe(v) : text(v);
  const line = v => '[第 ' + v.from + '～' + v.to + ' 楼] ' + text(v);
  const limits = {
    auto: { share: 0.14, core: 3072, recall: 2560, recent: 8, step: 12 },
    focus: { share: 0.08, core: 1536, recall: 1600, recent: 4, step: 8 },
  };
  const limitsFor = cfg => cfg?.mode === 'full' ? limits[cfg.memory] : null;
  const normalize = s => s.normalize('NFKC').toLowerCase();
  // 中日文用重叠短词，西文保留完整单词，数字和编号可单独命中。公共词依本聊天的文档频率降权。
  const stop = new Set('那个 这个 一下 之前 当时 后来 我们 他们 你们 她们 什么 哪里 怎么 今天 现在 时候 还是 记得 了吗 可以 自己 知道 告诉 刚才 继续 然后 一直 为什么'.split(' '));
  function terms(s) {
    const keys = new Set();
    for (const [word] of normalize(s).matchAll(/[\p{Script=Han}\u3040-\u30ff]+|[a-z][a-z0-9_-]*|\d+/gu)) {
      if (/^[a-z\d]/.test(word)) {
        if (word.length > 1) keys.add(word);
      } else {
        for (let j = 1; j < word.length; j++) {
          const pair = word.slice(j - 1, j + 1);
          if (!stop.has(pair)) keys.add(pair);
          if (j > 1 && !stop.has(pair)) keys.add(word.slice(j - 2, j + 1));
        }
      }
    }
    return keys;
  }
  function indexed(v) {
    let doc = index.get(v);
    const source = documentText(v);
    if (!doc || doc.source !== source) {
      doc = { source, terms: terms(source.slice(0, 12000)) };
      index.set(v, doc);
    }
    return doc.terms;
  }
  function queryFor(input, recent = '') {
    const now = String(input || '').slice(-512);
    const floors = [], volumes = [];
    const topic = terms(now.replace(/第\s*(\d{1,7})\s*(楼|卷)/g, (_, n, unit) => {
      (unit === '楼' ? floors : volumes).push(Number(n));
      return ' ';
    }));
    // 简短指代才借邻近一句。指定楼卷时，编号不再参与词匹配。
    const context = topic.size < 4 && !floors.length && !volumes.length ? terms(String(recent).slice(-100)) : new Set();
    return { topic, context, floors, volumes };
  }
  function search(pool, query) {
    const { topic, context, floors, volumes } = query;
    const hits = new Map(), df = new Map();
    if (!topic.size && !context.size && !floors.length && !volumes.length) return [];
    const keys = new Set([...topic, ...context]);
    for (const item of pool) {
      const doc = indexed(item.vol), matches = [];
      for (const key of keys) if (doc.has(key)) {
        matches.push(key);
        df.set(key, (df.get(key) || 0) + 1);
      }
      const explicit = volumes.includes(item.number) || floors.some(n => n >= item.vol.from && n <= item.vol.to);
      if (matches.length || explicit) hits.set(item, { matches, explicit });
    }
    const rows = [];
    for (const [item, { matches, explicit }] of hits) {
      let score = 0;
      const direct = [];
      for (const key of matches) {
        const count = df.get(key);
        if (pool.length > 4 && count * 2 > pool.length) continue;
        const weight = Math.log(1 + (pool.length + 0.5) / count);
        if (topic.has(key)) direct.push(key);
        score += weight * (key.length >= 3 ? 2 : 1) * (topic.has(key) ? 1 : 0.22);
      }
      if (explicit || score > 0) rows.push({ ...item, explicit, direct, score: explicit ? Infinity : score,
        reason: explicit ? '指定楼卷' : direct.length ? '本轮提及' : '承接上文' });
    }
    rows.sort((a, b) => b.score - a.score || b.number - a.number);
    const best = rows.find(r => !r.explicit && r.direct.length);
    if (!best) return rows;
    // 同一个名字命中多卷时，不让仅有人名的旁枝挤掉独立话题。
    // 第二个话题可由单个较长专名，或两个另外命中的短词支持。
    const primary = new Set(best.direct);
    return rows.filter(r => {
      if (r.explicit) return true;
      if (!r.direct.length) return false;
      if (r.score >= best.score * 0.4) return true;
      // 姓名加紧随其后的一个字仍属同一处命中。
      const unique = r.direct.filter(k => !primary.has(k) &&
        !(k.length === 3 && (primary.has(k.slice(0, 2)) || primary.has(k.slice(1)))));
      return unique.length >= 2 || unique.some(k => k.length >= 3);
    });
  }

  // 不改变源卷、账本、旧楼的隐藏状态。全部放得下时，保持旧格式和完整顺序。
  function stage(vols, ledgerOnly, settings, cfg) {
    const limits = limitsFor(cfg);
    if (!limits || !vols.length) return { kept: vols, pool: [], count: vols.length };
    const max = Number(settings?.openai_max_context), reserve = Math.max(0, Number(settings?.openai_max_tokens) || 0);
    const cap = max > 0 ? Math.min(limits.core, Math.floor(Math.max(0, max - reserve - 512) * limits.share)) : limits.core;
    const keep = new Set();
    let free = cap - cost(ledgerOnly) - 96;
    const rows = vols.map((vol, i) => ({ vol, number: i + 1, size: cost(line(vol)) + 1 })).filter(r => text(r.vol));
    for (const item of rows) if (item.vol.pinned === true) {
      keep.add(item.vol); free -= item.size;
    }
    const pinned = keep.size;
    for (let i = rows.length - 1; i >= 0; i--) {
      const item = rows[i];
      if (keep.has(item.vol) || item.size > free) continue;
      keep.add(item.vol); free -= item.size;
    }
    return { kept: vols.filter(v => keep.has(v)), pool: rows.filter(r => !keep.has(r.vol)),
      count: rows.length, pinned, cap, overflow: free < 0 && pinned > 0 };
  }

  function recall(plan, { input, recent, available, existing, cfg, ranked }) {
    const limits = limitsFor(cfg);
    if (!limits || !plan?.count) return null;
    const budget = Math.max(0, Math.min(available, limits.recall));
    const stats = { total: plan.count, resident: plan.kept.length, pinned: plan.pinned || 0,
      recalled: [], overflow: !!plan.overflow, budget, used: 0, matches: 0 };
    if (!budget || !plan.pool.length && !plan.evidence) return { stats };
    const query = queryFor(input,recent);
    const sorted = search(plan.pool, query);
    if (ranked?.size) {
      const byNumber = new Map(sorted.map(row => [row.number, row]));
      for (const item of plan.pool) {
        const pick = ranked.get('v/' + item.number);
        if (!pick || pick.stamp !== heminiStamp(documentText(item.vol).slice(0, 1400))) continue;
        const hit = byNumber.get(item.number);
        if (hit?.explicit) continue;
        const attrs = { reason:pick.reason,semantic:true,locations:pick.locations };
        if (hit) Object.assign(hit,attrs,{score:hit.score+pick.bonus});
        else sorted.push({ ...item, score: pick.bonus,...attrs });
      }
      sorted.sort((a,b) => b.score - a.score || b.number - a.number);
    }
    const selected = [], seen = new Set(plan.kept.map(text));
    const head = '<archived_volumes>\n', foot = '\n</archived_volumes>';
    let remaining = budget - cost(head + foot);
    stats.matches = sorted.length;
    // 原句与分卷合用原有配额。达到额度时给玩家点名的卷留位置。
    const first = sorted[0], reserve = first?.explicit && first.size <= remaining ? first.size : 0;
    const evidence = plan.evidence?.(query,String(input || '').slice(-512),sorted,
      Math.min(800,Math.floor(budget * (sorted.length ? .5 : .8)),remaining-reserve),plan.xml || '',existing);
    if (evidence) {
      stats.floors = evidence.floors;
      remaining -= cost(evidence.text) + 1;
    }
    for (const item of sorted) {
      if (selected.length === 8) break;
      const content = text(item.vol);
      if (item.size > remaining || seen.has(content) || existing.has(content) || existing.has(line(item.vol))) continue;
      selected.push(item);
      seen.add(content); remaining -= item.size;
    }
    if (!selected.length && !evidence) return { stats };
    selected.sort((a, b) => a.number - b.number);
    const body = selected.map(row => line(row.vol));
    if (evidence) body.push(evidence.text);
    const content = head + body.join('\n') + foot;
    if (cost(content) > budget) return { stats };
    stats.used = cost(content);
    stats.recalled = selected.map(({ number, vol, reason }) => ({ number, from: vol.from, to: vol.to, reason }));
    return { content, stats };
  }
  return { stage, recall, search, documentText, line, limitsFor, queryFor };
})();
