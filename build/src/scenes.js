// 中期场记只取已经进入本轮请求的完整原句。没有独立的模型调用，也不读取酒馆没有发送的楼。
const HeminiScenes = (() => {
  const { cost } = AstraContext;
  const chunk = /[^。！？!?\r\n]+(?:[。！？!?]+[”’」』）】"]*|(?=\r?\n|$))/gu;
  const anchor = /承诺|答应|约定|归还|交给|欠下|保管|约好|保密|不知道|只有.{1,9}知道|下次|明[天早晚]|钥匙|证据|地址|暗号|改名|约在|决定|改口|收回|取消|\d{2,}/;
  // 以实际字符和分句数限制常驻内存。按完整原文匹配，切换聊天、编辑或卸载时释放。
  const cache = new Map();
  let characters = 0, entries = 0;
  function clear() { cache.clear(); characters = entries = 0; }
  function sentences(s) {
    const reused = cache.get(s);
    if (reused) {
      cache.delete(s); cache.set(s,reused);
      return reused;
    }
    const spans = [];
    // 连在一起的引号内台词按完整一段计，避免只留下半句话。
    let start = -1, quotes = 0;
    for (const m of s.matchAll(chunk)) {
      if (start < 0) start = m.index;
      for (const q of m[0].matchAll(/[“”「」『』"]/gu)) {
        if (q[0] === '"') quotes = quotes ? 0 : 1;
        else quotes += '“「『'.includes(q[0]) ? 1 : -1;
      }
      if (quotes < 0) return [];
      if (quotes) continue;
      const end = m.index + m[0].length;
      const value = s.slice(start, end).trim();
      if (value) spans.push({ start, end, size:cost(value) + 3, fact: anchor.test(value) });
      start = -1;
      if (spans.length > 320) return [];
    }
    if (quotes || start >= 0) return [];
    while (cache.size && (cache.size >= 1024 || characters + s.length > 1500000 || entries + spans.length > 32768)) {
      const [old, pos] = cache.entries().next().value;
      cache.delete(old);
      characters -= old.length; entries -= pos.length;
    }
    characters += s.length; entries += spans.length;
    cache.set(s, spans);
    return spans;
  }
  function pick(s, allowance) {
    const spans = sentences(s);
    if (spans.length < 4) return null;
    const candidates = [], last = spans.length - 1;
    for (const [i, p] of spans.entries()) {
      const size = p.size;
      if (size > allowance) continue;
      const sentence = s.slice(p.start, p.end).trim();
      const score = (p.fact ? 45 : 0) +
        (i === last ? 32 : i === 0 ? 24 : 0) + i / spans.length;
      candidates.push({ i, sentence, size, score });
    }
    candidates.sort((a, b) => b.score - a.score);
    const chosen = [], seen = new Set();
    for (const c of candidates) {
      if (c.size > allowance || seen.has(c.sentence)) continue;
      chosen.push(c); allowance -= c.size; seen.add(c.sentence);
      if (chosen.length === 6) break;
    }
    if (chosen.length < 2) return null;
    chosen.sort((a, b) => a.i - b.i);
    let prev = -1, out = '';
    for (const c of chosen) {
      out += (c.i === prev + 1 ? '' : '…') + c.sentence;
      prev = c.i;
    }
    if (prev !== last) out += '…';
    return out.length < s.length * 0.8 ? { content: out } : null;
  }
  function condense(rows, cfg, settings, data) {
    const limits = HeminiMemory.limitsFor(cfg);
    if (!cfg.scenes || !limits || cfg.clean === 'off') return;
    const history = rows.filter(r => HeminiDiagnostics.isHistory(r) && ['assistant','user'].includes(r.msg.role));
    // 从一条玩家发言开始计算完整回合。开场白、所有玩家输入及最新几轮不动。
    const turns = [];
    for (const r of history) {
      if (r.msg.role === 'user') turns.push([]);
      else if (turns.length) turns.at(-1).push(r);
    }
    if (turns.length && !turns.at(-1).length) turns.pop();
    const boundary = Math.floor((turns.length - limits.recent) / limits.step) * limits.step;
    if (boundary <= 0) return;
    const max = Number(settings.openai_max_context);
    const room = max > 0 ? Math.max(0, max - AstraContext.outputLimit(data) - 512) : Infinity;
    const target = Math.min(cfg.memory === 'focus' ? 12000 : 32000, Math.floor(room * 0.72));
    let before = 0;
    for (const row of rows) {
      if (typeof row.msg.content !== 'string') return;
      row.estimate = cost(row.msg.content);
      before += row.estimate + 6;
    }
    if (cfg.memory !== 'focus' && before <= target) return;
    // 按原文选句，相同楼层不因本轮提问改变摘录。
    const stats = { turns: turns.length, protected: turns.length - boundary, boundary, reduced: 0,
      saved: 0, before, target };
    for (let i = 0; i < boundary; i++) {
      for (const row of turns[i]) {
        const m = row.msg, s = m.content;
        if (row.owner || s.length < 400 || s.length > 18000 || /[<>]|```|{{|\[\[|!\[|data:|https?:\/\//i.test(s) ||
            Object.keys(m).some(k => !['role','content','name'].includes(k))) continue;
        const scene = pick(s, 320);
        if (!scene) continue;
        const next = cost(scene.content);
        if (next >= row.estimate) continue;
        stats.saved += row.estimate - next;
        stats.reduced++;
        row.estimate = next;
        row.msg = { ...m, content: scene.content };
        row.scene = true;
      }
    }
    return stats;
  }
  return { condense, clear };
})();
