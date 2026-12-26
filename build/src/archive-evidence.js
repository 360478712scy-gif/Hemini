// 分卷只写一次。查找时在本机核对楼号和原文，只有实际命中的短摘录进入本轮。
// 不给向量接口发送原楼，不建第二份聊天存档。手改纪要与玩家自己隐藏的楼不自动取原文。
const HeminiEvidence = (() => {
  const cache = new WeakMap();
  const norm = t => t.normalize('NFKC').toLowerCase();
  const noise = new Set('我们 你们 他们 自己 后来 现在 当时 当年 原先 最初 上次 如今 能否 还有 一直 目前 时候 事情 这样 记得 刚才 问问 还是 到底 已经 然后 什么 多少 一共 那次 怎么 为什么 哪个 哪里 之前 以后 以前 知道 这个 那个 没有 是否 这次 到了 看看 那天 当初 谁的 一下 继续 真的'.split(' '));
  function clean(m, strip, repair) {
    const hit = cache.get(m);
    if (hit && hit.raw === m.mes && hit.repair === repair) return hit;
    const raw = m.mes;
    if (!raw || typeof raw !== 'string' || raw.length > 80000) return;
    let complete = true;
    const text = strip(raw,m.is_user)
      .replace(/\x60{3}[\s\S]*?\x60{3}|<!--[\s\S]*?-->|<(style|script|details|pre|svg|status\w*|events|choices|options)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, (block, tag) => {
        // 信件、折叠剧情等可能也被清掉。余下的句子可作摘录，不能冒充完整一卷。
        if (!/^(?:style|script|svg)$/i.test(tag || '') && !block.startsWith('<!--')) complete = false;
        return '\n';
      })
      .replace(/<\/?(?:game|story_body|maintext|content|p|br|div|span|b|i|strong|em|article|section)(?:\s[^<>]*)?\/?>/gi,'\n')
      .replace(/!\[[^\]]*\]\([^)]*\)/g,'').trim();
    // 保留整句，无法区分状态模板、脚本和正文时只使用纪要。
    const prose = /[<>]|{{|}}|\x60{3}|data:image|(?:^|\n)\s*(?:\/\w+|[#.][\w-]+\s*\{)/i.test(text) ? '' : text;
    const doc = {raw,repair,prose,complete,normal:norm(prose)};
    cache.set(m,doc);
    return doc;
  }
  const available = (m,v,at) => m?.is_system && m.extra?.hemini_archive === v.id &&
    !m.extra?.hemini_director && !m.extra?.media?.length && !m.extra?.image && !m.extra?.file &&
    Number.isInteger(at) && at >= v.from && at <= v.to;
  // 只换本轮常驻文字，不改纪要、手工编辑、置顶或存档。按实际开销比较，缺一句就沿用纪要。
  function originals(vols, chat, strip, sameSource, repair, allowance = 0) {
    const plain = new Map();
    for (const v of vols) {
      if (v.manual || v.pinned || !v.id || !v.hiddenIds?.length || !Array.isArray(v.sources) ||
          v.hiddenIds.length !== v.sources.length || v.stateKeptIds?.length) continue;
      const limit = allowance || AstraContext.cost(String(v.summary || '').trim());
      const lines = ['原文'];
      let used = AstraContext.cost(lines[0]), last = 0;
      for (const [i,at] of v.hiddenIds.entries()) {
        const m = chat[at];
        if (at <= last || !available(m,v,at) || !sameSource(m,v,i)) break;
        const doc = clean(m,strip,repair);
        if (!doc?.complete || !doc.prose) break;
        const source = doc.prose;
        const who = typeof m.name === 'string' && /^[\p{L}\p{N} ·_-]{1,24}$/u.test(m.name) ? m.name : m.is_user ? '玩家' : '角色';
        const line = at + '楼·' + who + '：' + source;
        used += AstraContext.cost(line) + 1;
        if (used > limit) break;
        lines.push(line); last = at;
      }
      if (lines.length === v.hiddenIds.length + 1) {
        plain.set(v,lines.join('\n'));
        if (allowance) allowance -= used;
      } else if (allowance) break;
    }
    return plain;
  }
  function excerpt(text, keys, take, end) {
    const spans = text.match(/[^。！？!?\n]+[。！？!?]*[”’」』]*/gu) || [];
    let best = -1, score = 0;
    for (let i=0;i<spans.length;i++) {
      const line = norm(spans[i]);
      let value = 0;
      for (const k of keys) if (line.includes(k)) value += k.length;
      if (value > score || value && value === score && end) { score=value; best=i; }
    }
    if (best < 0) { if (!take) return ''; best = end ? spans.length-1 : 0; }
    if (text.length <= 250) return text;
    const at = spans[best];
    if (!at) return '';
    if (at.length > 320) {
      // 无标点长段不再整段丢失。保留命中点两侧，并标明是摘录。
      const lower = norm(at);
      const key = keys.find(k=>lower.includes(k));
      if (!key && !take) return '';
      const mid = key ? (end ? lower.lastIndexOf(key) : lower.indexOf(key)) : end ? at.length : 0;
      let start = Math.max(0,Math.min(at.length-250,mid-100));
      if (start && /[\uDC00-\uDFFF]/.test(at[start])) --start;
      const part = at.slice(start,start+250).replace(/[\uD800-\uDBFF]$/,'');
      return (start?'…':'')+part+(start+part.length<at.length?'…':'');
    }
    const before = spans[best-1] || '', after = spans[best+1] || '';
    const trailing = at.length + after.length <= 245 ? after : '';
    const leading = before.length + at.length + trailing.length <= 290 ? before : '';
    return (leading + at + trailing).trim();
  }
  // 按原楼检索。事件名用于关联，时间只取剧情里写明的时间，不把玩家发言日期当作剧情日期。
  function order(rows,query,input) {
    const explicit = query.floors.length || query.volumes.length;
    const past = /一开始|当时|当初|原先|先前|曾经|起初|最初|最早|第一次|以前|此前|原来|那时候|当年|那时|最开始|originally|initially|at the time/i.test(input);
    const first = /一开始|当初|原先|起初|最初|最早|第一次|最开始|originally|initially/i.test(input);
    const latest = !past && /现在|如今|目前|最后|最新|后来|还在|还有|现任|current|latest|now\b/i.test(input);
    const usable = k => !noise.has(k) && !/^(?:the|and|with|was|has|have|how|what|when|which|where|did|you|for|are|is|as|to|in|of|on|it|do|we|my|any|from|been|that|can|this|would|should|at|be|by|will|an|me|about|who|were|or|they|their|there|does|than|his|her|our|your)$/i.test(k);
    const keys = [...query.topic].filter(usable).sort((a,b)=>b.length-a.length).slice(0,48);
    // 只有明确在追问时，才用上一句补上“他、那一件”的指代。单独的“继续”不查原楼。
    if (!keys.length && !explicit && query.context?.size && /[?？]|当时|后来|之前|还在|他呢|她呢|它呢/.test(input)) {
      keys.push(...[...query.context].filter(usable).slice(-12));
    }
    const date = /(?:19|20)\d{2}[-/.年]\d{1,2}(?:[-/.月]\d{1,2})?/;
    const stamp = input.match(date)?.[0];
    if (stamp) keys.unshift(stamp);
    const info = {keys,past,latest,explicit,ranked:[]};
    if (!explicit && !keys.length && !rows.some(r=>r.focus)) return info;
    const df = new Map(), size = rows.length;
    const hits = rows.map(row => {
      const exact = query.floors.includes(row.at) || query.volumes.includes(row.number);
      const eventKeys = row.events.filter(e => keys.some(k => e.text.includes(k)));
      const words = keys.filter(k => row.normal.includes(k) || eventKeys.some(e => e.text.includes(k)));
      for (const k of words) df.set(k,(df.get(k)||0)+1);
      const day = row.normal.slice(0,66).match(date)?.[0];
      return {row,exact,words,eventKeys,day,score:0,local:0};
    });
    if (explicit) {
      info.ranked = hits.filter(h=>h.exact);
      return info;
    }
    const weights = new Map();
    for (const [k,n] of df) {
      const weight = Math.log(1+(size-n+.5)/(n+.5)) + .1;
      weights.set(k,weight * (k===stamp ? 4 : k.length>2 ? 1.65 : 1));
    }
    let peak = 0;
    for (const h of hits) {
      if (!h.words.length) continue;
      const valid = h.words.filter(k=>df.get(k)<=Math.max(4,size*.5) || k.length>2 || h.eventKeys.length);
      if (!valid.length) continue;
      for (const k of valid) h.local += weights.get(k)*(h.row.normal.includes(k)?1:.68);
      const pos = h.row.at / Math.max(1,rows.at(-1).at);
      h.local *= first ? 1.6-pos : latest ? .75+pos*.7 : 1+pos*.08;
      h.score = h.local;
      peak = Math.max(peak,h.local);
    }
    // 向量对本楼投一票，不覆盖其他命中，更不能把旧结论提到新变化之后。
    const unit = peak || 1;
    for (const h of hits) if (h.row.focus) {
      h.local += unit * .85 * h.row.focus.weight;
      h.score = h.local;
      if (!h.eventKeys.includes(h.row.focus.event)) h.eventKeys.unshift(h.row.focus.event);
      peak = Math.max(peak,h.local);
    }
    if (!peak) return info;
    // 短问短答的证据经常分在两楼。附近有同一话题的命中时优先补全这一段，
    // 遇到断楼、换日期或长篇正文就停。无日期时不把整卷当作同一场景。
    for (let i=0;i<size;i++) {
      const h=hits[i];
      if (!h.local || h.row.normal.length>300) continue;
      for (const dir of [-1,1]) for (let d=1;d<=(h.day?5:h.row.dialogue?4:1);d++) {
        const x = hits[i+d*dir];
        if (!x || x.row.at!==h.row.at+d*dir || h.day!==x.day || x.row.normal.length>300 || !x.row.normal) break;
        if (!h.day && !x.local && (!x.row.dialogue || x.row.normal.length>112)) break;
        const bonus = h.local * (h.day ? .84 : .6) / (1+.35*(d-1));
        x.score += bonus;
      }
    }
    info.ranked = hits.filter(h=>h.score >= peak*.15 && (h.local || h.day || h.row.dialogue))
      .sort((a,b)=>b.score-a.score || b.local-a.local || (past?a.row.at-b.row.at:b.row.at-a.row.at));
    return info;
  }

  function prepare(vols, chat, strip, sameSource, repair, originals) {
    // 每次注入用同一份有效卷列表。只在真的有检索目标时才展开原文。
    const rows = [], byFloor = new Map(), byKey = new Map();
    for (const [i,v] of vols.entries()) {
      if (v.manual || !v.id || !Array.isArray(v.hiddenIds) || !Array.isArray(v.sources)) continue;
      for (const [n,at] of v.hiddenIds.entries()) {
        const m = chat[at];
        if (!available(m,v,at)) continue;
        const r = { v,number:i+1,n,at,m,events:[] };
        rows.push(r); byFloor.set(at,r);
      }
      for (const e of HeminiFacts.list(v)) {
        const row = byFloor.get(e.at);
        if (row?.v !== v) continue;
        const key = norm(e.key);
        row.events.push({key,fact:e.fact,text:norm(e.key + ' ' + e.fact),
          stamp:heminiStamp(e.at+'楼·'+e.key+'：'+e.fact)});
        if (!byKey.has(key)) byKey.set(key,[]);
        byKey.get(key).push(row);
      }
    }
    if (!rows.length || rows.every(r=>originals?.has(r.v))) return null;
    rows.sort((a,b)=>a.at-b.at);
    const current = r => chat[r.at] === r.m && r.m.is_system && r.m.extra?.hemini_archive === r.v.id &&
      !r.v.manual && !r.v.invalid && !r.m.extra?.hemini_director && sameSource(r.m,r.v,r.n);
    return (query, input, sorted, budget, resident, existing) => {
      if (budget < 64) return;
      if (!query.floors.length && !query.volumes.length && !sorted[0]?.semantic &&
          !query.topic.size && !query.context?.size) return;
      const located = new Map();
      if (!query.floors.length && !query.volumes.length) for (const item of sorted) {
        for (const point of item.locations || []) {
          const r=byFloor.get(point.at);
          if (!r || r.v!==item.vol || !current(r)) continue;
          const event=r.events.find(e=>e.stamp===point.stamp);
          if (!event) continue;
          if (!located.has(point.at)) located.set(point.at,{event,weight:Math.min(1,point.bonus/125),events:new Set()});
          located.get(point.at).events.add(event);
        }
      }
      const sources = rows.map(r=>{
        const doc=clean(r.m,strip,repair);
        const other=byFloor.get(r.at+(r.m.is_user?1:-1));
        return {...r,focus:located.get(r.at),normal:doc?.normal || '',dialogue:!!other && !!other.m.is_user!==!!r.m.is_user};
      });
      const {keys,past,latest,explicit,ranked} = order(sources,query,input);
      const top = ranked.find(h=>h.exact || h.local);
      const meaning = !explicit && sorted[0]?.semantic && !sorted[0].locations ? sorted[0] : null;
      if (!top && !meaning && !located.size) return;
      const selected = new Map(), sentEvents = new Set();
      function add(r, priority, required = false, eventKey = '', focus = null) {
        if (!r || originals?.has(r.v) || !current(r)) return;
        if (focus ? sentEvents.has(focus) : selected.has(r.at)) return;
        const doc = clean(r.m,strip,repair);
        if (!doc) return;
        const e = focus || (eventKey ? r.events.find(t => t.key === eventKey) : r.events.find(t => keys.some(k => t.text.includes(k))));
        const terms = e ? [...keys,e.key,...HeminiMemory.queryFor(e.fact).topic] : keys;
        // 原话可核对时只引用一次。命中的只是事件索引时，宁取事件也不猜测长文里的对应段落。
        const body = focus ? '' : excerpt(doc.prose,terms,required && (!e || doc.prose.length<=240),!past);
        const text = body && !resident.includes(body) && !existing.has(body) ? body : '';
        // 长楼的摘录可能只提到了原计划。保留该事项的结论，预算紧时优先结论。
        const partial = !doc.complete || body !== doc.prose;
        const fact = e && (!body || partial && !body.includes(e.fact)) && !resident.includes(e.fact) && !existing.has(e.fact)
          ? r.at + '楼·' + e.key + '：' + e.fact : '';
        if (!fact && !text) return;
        const quote = text && r.at + '楼' + (r.m.is_user ? '·玩家：' : '：') + text;
        const line = quote && fact ? quote + '\n' + fact : quote || fact;
        if (focus) sentEvents.add(focus);
        selected.set(selected.has(r.at) ? focus : r.at, {line,fact,quote,priority,at:r.at,number:r.number});
      }
      // 换一种说法时可能只命中向量，不命中字面。仅补上该卷真正参与排序的简短事实。
      // 不因整卷得分高就猜测哪段原话相关。
      if (meaning && !originals?.has(meaning.vol) && meaning.number !== top?.row.number) {
        const indexed = HeminiMemory.documentText(meaning.vol).slice(0,1400);
        const facts = HeminiFacts.list(meaning.vol);
        for (const e of past ? facts : facts.reverse()) {
          const row = byFloor.get(e.at);
          if (row?.v !== meaning.vol || !current(row) || !indexed.includes(e.fact) ||
              meaning.vol.summary.includes(e.fact) || resident.includes(e.fact) || existing.has(e.fact)) continue;
          const line = e.at + '楼·' + e.key + '：' + e.fact;
          if (!selected.has(e.at)) selected.set(e.at, {line,priority:1,at:e.at,number:meaning.number});
          if (selected.size >= 3) break;
        }
      }
      // 位于同一事项的后续变更可以分散在别的卷。以实际楼号核对，语义单独命中时只引已索引事实。
      for (const [at,{events}] of located) for (const event of events) {
        const r=byFloor.get(at), chain=byKey.get(event.key);
        add(r,0,false,'',event);
        if (!chain?.length) continue;
        for (const other of past?[chain[0],chain.at(-1)]:[chain.at(-1)]) {
          const change=other.events.findLast(e=>e.key===event.key);
          if (change) add(other,latest?-1:1,false,'',change);
        }
      }
      if (top) add(top.row,top===ranked[0]?0:2,!!top.exact);
      // 同一事项按原始楼号排序，问过去优先早期证据，问现状保留最后一次变化。
      if (top && !explicit) for (const e of top.eventKeys.slice(0,2)) {
        const group = byKey.get(e.key);
        if (group?.length > 1) {
          add(group.at(-1),latest ? -1 : 1,true,e.key);
          if (past) add(group[0],-1,true,e.key);
        }
      }
      for (const hit of ranked.slice(0,48)) {
        if (hit !== top && (hit.exact || hit.local || !located.size || top?.words.length))
          add(hit.row,hit === ranked[0] ? 0 : 2,hit.exact || !hit.local || !!hit.eventKeys.length);
      }
      const head = '归档原文与记录，按楼号从早到晚。核对所问时点，保留后续变化。';
      const keep = [];
      let left = budget - AstraContext.cost(head) - 2;
      for (const s of [...selected.values()].sort((a,b)=>a.priority-b.priority)) {
        const line = [s.line,s.fact,s.quote].find(t=>t && AstraContext.cost(t)+1<=left);
        if (!line || keep.some(x=>x.line===line)) continue;
        keep.push({...s,line}); left-=AstraContext.cost(line)+1;
        if (keep.length===24) break;
      }
      if (keep.length) return {text:head+'\n'+keep.sort((a,b)=>a.at-b.at).map(s=>s.line).join('\n'),
        floors:[...new Set(keep.map(s=>s.at))],numbers:[...new Set(keep.map(s=>s.number))]};
    };
  }
  return { prepare, originals };
})();
