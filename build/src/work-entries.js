// 上传预设只在本机取出条目。采样、连接、脚本、正则和其他扩展设置不进入条目作品。
import { heminiAssets } from './work-assets.js';
export const heminiEntries = (() => {
  const A = heminiAssets;
  const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  const validRows = v => Array.isArray(v) && v.length && v.every(x=>x?.identifier && typeof x.identifier === 'string');
  function source(v) {
    if (Array.isArray(v?.data?.prompts)) v = v.data;
    if (!validRows(v?.prompts)) throw Error('找不到预设条目。请选酒馆导出的预设或条目文件。');
    const prompts = [], seen = new Set();
    for (const p of v.prompts) {
      const q = A.normalizePrompt(p);
      if (!q) throw Error('条目格式不完整，无法比较「' + String(p.name || p.identifier).slice(0,50) + '」。');
      if (seen.has(q.identifier)) throw Error('预设有重复的条目标识「' + q.identifier + '」，请先修正。');
      seen.add(q.identifier);
      prompts.push({...q, enabled:p.enabled !== false});
    }
    const list = Array.isArray(v.prompt_order) ? v.prompt_order : [];
    const preferred = ['100001','100000'].map(cid=>list.find(x=>String(x?.character_id)===cid && validRows(x.order))?.order);
    const order = preferred[0] || preferred[1] || list.find(x=>validRows(x?.order))?.order || (validRows(list) ? list : null);
    const normalize = l => (l || []).filter(x=>seen.has(x.identifier)).map(x=>({identifier:x.identifier,enabled:x.enabled !== false}));
    return {prompts, order:normalize(order || prompts), alternate:preferred[0] && preferred[1] ? normalize(preferred[1]) : null, ordered:!!order};
  }
  // 从共同标识的相对顺序找移动项。中间插入一个新条目不会把余下几十项误报为移动。
  function moved(old, next) {
    const index = new Map(old.map((r,i)=>[r.identifier,i]));
    const keys = next.map(r=>r.identifier).filter(k=>index.has(k));
    const tail=[], previous=[];
    for (let i=0;i<keys.length;i++) {
      let a=0, b=tail.length;
      while(a<b) { const mid=(a+b)>>>1; if (index.get(keys[tail[mid]]) < index.get(keys[i])) a=mid+1; else b=mid; }
      previous[i]=a ? tail[a-1] : -1; tail[a]=i;
    }
    const changes = new Set(keys);
    for (let i=tail.at(-1);i>=0;i=previous[i]) changes.delete(keys[i]);
    return changes;
  }
  const baseName = s => typeof s === 'string' ? s.slice(0,100) : '';
  function diff(base, changed, title='') {
    const a = source(base), b = source(changed);
    const byId = new Map(a.prompts.map(p=>[p.identifier,p]));
    const edited = new Map(b.prompts.map(p=>[p.identifier,p]));
    // 酒馆的「导出条目」只给用户条目，不含内置项和其他角色专用项。缺席不代表移除。
    const partial=Array.isArray(changed?.data?.prompts) || (!b.prompts.some(p=>p.identifier==='main')&&byId.has('main'));
    const explicit=new Set((changed?.data?.prompts||changed.prompts).filter(o=>Object.hasOwn(o,'enabled')).map(o=>o.identifier));
    const old = new Map(a.order.map(p=>[p.identifier,p.enabled]));
    let order = b.order, variant = '';
    if (b.alternate && !same(b.order,b.alternate)) {
      if (same(b.order,a.order) && !same(b.alternate,a.alternate ?? a.order)) { order=b.alternate; variant='100000'; }
      else variant='100001';
    }
    const active = new Set(order.map(t=>t.identifier));
    const moves = b.ordered ? moved(a.order,order) : new Set();
    const available = order.concat(b.prompts.filter(p=>!active.has(p.identifier)));
    const rows=[], keys = new Set();
    for (const [i,x] of available.entries()) {
      const id=x.identifier, p=edited.get(id), original=byId.get(id);
      if (keys.has(id)) throw Error('排列中重复出现了「' + id + '」。');
      keys.add(id);
      const prompt=A.normalizePrompt(p), before=original && A.normalizePrompt(original);
      const existing=old.has(id) ? old.get(id) : (!a.ordered && original?.enabled !== false);
      const now=b.ordered?active.has(id) && x.enabled !== false:
        original && !explicit.has(id)?existing:x.enabled!==false;
      const enabledChanged=!!before && now!==existing;
      const relocate=b.ordered && (moves.has(id) || !!before && !old.has(id) && active.has(id));
      const fields = [];
      if (!before) fields.push('新增');
      else {
        if (prompt.content!==before.content) fields.push('文字');
        if (prompt.name!==before.name) fields.push('名称');
        if (prompt.role!==before.role) fields.push('角色');
        if (['injection_position','injection_depth','injection_order','injection_trigger','forbid_overrides'].some(k=>!same(prompt[k],before[k]))) fields.push('插入设置');
        if (enabledChanged) fields.push(now?'开启':'关闭');
        if (relocate) fields.push('顺序');
      }
      if (!fields.length) continue;
      const entry={id, op:before?'replace':'add', prompt, fallback:now, index:i};
      if (enabledChanged || !before) entry.enabled=now;
      if (relocate) entry.move=true;
      if (i>0) entry.after=available[i-1].identifier;
      if (i+1<available.length) entry.before=available[i+1].identifier;
      // 仅改开关也能投稿；避免把作者日常使用的开关和未选的删除项一起带走。
      rows.push({entry, fields, selected:!before || !same(prompt,before) || relocate});
    }
    if (b.ordered && !partial) for (const [id,p] of byId) if (!edited.has(id) && !A.markers.has(id) && id!=='main') {
      rows.push({ entry:{id,op:'remove',name:p.name},fields:['移除'],selected:false });
    }
    return { base:baseName(title), rows, variant };
  }
  function pack(d) {
    const entries=d.rows.filter(r=>r.selected).map(r=>r.entry);
    if (!entries.length) return '';
    const result=A.patch({format:A.schema.patch,base:d.base,entries});
    if (!result) throw Error('条目补丁结构不完整，请核对修改项。');
    return JSON.stringify(result);
  }
  function merge(settings, order, layers) {
    const prompts = new Map(settings.prompts.filter(Boolean).map(p=>[p.identifier,p]));
    const initial = new Set(prompts.keys()), owners = new Map(), forced = new Map();
    const placed = new Map(order.filter(Boolean).map(o=>[o.identifier,o]));
    const keys=Array.from(placed.keys());
    function take(id,owner) {
      const prior=owners.get(id);
      if (!prior) owners.set(id,{owner,others:[],restored:!initial.has(id)});
      else if (prior.owner !== owner) { if (!prior.others.includes(prior.owner)) prior.others.push(prior.owner); prior.owner=owner; }
    }
    for (const {owner,entries} of layers) {
      // 先把要移动的条目从序列中取出，再按目标顺序插回。相邻两项同时移到开头时不能互相充当旧锚点。
      const lifted = new Set(entries.filter(e=>e.move||e.op==='remove').map(e=>e.id));
      if (lifted.size) for (let i=keys.length-1;i>=0;i--) if (lifted.has(keys[i])) keys.splice(i,1);
      const sorted=entries.slice().sort((a,b)=>(a.index??Infinity)-(b.index??Infinity));
      for (const e of sorted) {
      const id=e.id, had=placed.get(id), prev=prompts.get(id);
      if (e.op==='switch') {
        if (prev) { take(id,owner); forced.set(id,e.enabled); placed.set(id,{...had,identifier:id,enabled:e.enabled}); if (!had) keys.push(id); }
        continue;
      }
      take(id,owner);
      if (e.op==='remove') {
        forced.set(id,false); prompts.delete(id); placed.delete(id);
        continue;
      }
      const enabled=e.enabled ?? (prev && had ? had.enabled : undefined) ?? e.fallback ?? prev?.enabled ?? true;
      // 工坊提供整条快照，宿主更新所加的无关属性予以保留。
      prompts.set(id,{...prev,...e.prompt,enabled});
      placed.set(id,{...had, identifier:id, enabled});
      forced.set(id,enabled);
      if (!had || e.move) {
        const after=keys.indexOf(e.after), before=keys.indexOf(e.before);
        const pos=after>=0 ? after+1 : before>=0 ? before : Math.min(e.index ?? keys.length,keys.length);
        keys.splice(pos,0,id);
      }
      }
    }
    return { prompts:[...prompts.values()], order:keys.map(k=>placed.get(k)), owners, forced };
  }
  return { source, diff, pack, merge };
})();
