// 事实跟着卷走。来源在卷内按位置记录，移动楼层、换聊天和撤销时从有效卷重建。
const HeminiFacts = (() => {
  const clean = (s, max) => typeof s === 'string' && s.trim().length <= max &&
    !/[<>\r\n]|{{|}}/.test(s) ? s.trim() : '';
  // 按模型实际返回的楼号格式读取，只接受一个明确楼层，仍须属于这批原文。
  function floor(value) {
    if (Number.isSafeInteger(value)) return value;
    if (typeof value !== 'string' || value.length > 32) return -1;
    const m = /^(?:(?:第|#|楼层[:：]?)\s*)?(\d{1,9})(?:\s*楼)?$/u.exec(value.normalize('NFKC').trim());
    return m ? Number(m[1]) : -1;
  }
  function parse(events, batch, chat) {
    if (!Array.isArray(events)) return [];
    const saved = [], seen = new Set();
    for (const e of events.slice(0, 48)) {
      const at = floor(e?.at), n = batch.indexOf(at);
      const key = clean(e?.key, 48), fact = clean(e?.fact, 160);
      if (n < 0 || !key || !fact || chat[at]?.extra?.hemini_director) continue;
      const tag = JSON.stringify([n, key, fact]);
      if (!seen.has(tag)) saved.push({ n, key, fact });
      seen.add(tag);
    }
    return saved.sort((a,b) => a.n-b.n).slice(-20);
  }
  function list(v) {
    if (v.manual || !Array.isArray(v.events) || !Array.isArray(v.hiddenIds)) return [];
    const items = [];
    for (const e of v.events.slice(0,20)) {
      const at = v.hiddenIds[e?.n];
      if (!Number.isInteger(e?.n) || !Number.isInteger(at) || at < v.from || at > v.to ||
          !clean(e?.key,48) || !clean(e?.fact,160)) continue;
      items.push({ at, key:e.key, fact:e.fact });
    }
    return items;
  }
  // 只复用现有事项名。事项是否相同由总结模型判断，不靠若干题材关键词推断。
  function latest(vols) {
    const byKey = new Map();
    for (const vol of vols) for (const e of list(vol)) {
      const key = e.key.normalize('NFKC').toLowerCase();
      byKey.delete(key);
      byKey.set(key, e);
    }
    return [...byKey.values()];
  }
  function hint(vols) {
    const keys = latest(vols).slice(-20).map(e => e.key);
    return keys.length ? '\n【已有事项名】' + keys.join('、') : '';
  }
  function describe(v) {
    const summary = typeof v.summary === 'string' ? v.summary.trim() : '';
    const extra = list(v).filter(e => !summary.includes(e.fact)).map(e => e.at + '楼·' + e.key + '：' + e.fact);
    return extra.length ? summary + '\n' + extra.join('\n') : summary;
  }

  // 只拆 describe 已经给出的完整行。截到一半、被摘要包含的事实不另发。
  function passages(v, indexed) {
    const out=[];
    for (const e of list(v)) {
      const text=e.at+'楼·'+e.key+'：'+e.fact;
      if (!v.summary.includes(e.fact) && indexed.includes('\n'+text)) out.push({at:e.at,text});
    }
    return out;
  }

  // 补旧卷时用原时间点的前账本作为输入，再把订正传到后面的历史快照，保证撤销也回到正确状态。
  // 旧存档常用句号，新的用分号分项。只按明确边界比对，后续卷已替换的条目不倒退。
  const parts = t => String(t || '').split(/(?:[；;\n]+|(?<=。))/).map(x => x.trim()).filter(Boolean);
  function revise(prior, old, replacement, now) {
    if (old === replacement) return now;
    const before = parts(old), after = parts(replacement), current = parts(now);
    const removed = before.filter(x => !after.includes(x));
    const added = after.filter(x => !before.includes(x));
    // 批前就有的独立事项，旧卷带进新事项时不要因为重新总结少抄了一项而一同丢掉。
    const inherited = parts(prior).filter(x => before.includes(x));
    const untouched = x => replacement && inherited.length < before.length && inherited.includes(x);
    const changes = removed.filter(x => !untouched(x));
    if (old === now && changes.length === removed.length) return replacement;
    if (changes.some(x => !current.includes(x))) return now;
    const lines = current.filter(x => !changes.includes(x));
    for (const x of added) if (!lines.includes(x)) lines.push(x);
    return lines.join('；');
  }
  function ledger(prev, parsed, prior, next, volumes, oldTail) {
    if (!next) {
      const ledger = { ...prev, ...parsed };
      if (oldTail) for (const k of Object.keys(parsed)) {
        if (k !== 'timePlace' && oldTail[k] && parsed[k])
          ledger[k] = revise(prior[k], oldTail[k], parsed[k], oldTail[k]);
      }
      return { ledger, volumes };
    }
    const edits = Object.keys(parsed).filter(k => k !== 'timePlace' && next.prevLedger && Object.hasOwn(next.prevLedger, k));
    const apply = l => {
      const out = { ...l };
      for (const k of edits) out[k] = revise(prior[k], next.prevLedger[k], parsed[k], l[k]);
      return out;
    };
    return { ledger:apply(prev), volumes:volumes.map(v => v.from < next.from || !v.prevLedger ? v :
      { ...v, prevLedger:apply(v.prevLedger) }) };
  }
  return { parse, list, latest, hint, describe, passages, ledger };
})();
