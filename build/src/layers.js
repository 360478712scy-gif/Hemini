// 仅整理本轮已核对的副本。上轮只留下短指纹，不能用来找回、补写或省略任何原文。
const HeminiLayers = (() => {
  const plugins = new Map([
    ['summary', ['1_memory', '插件摘要', 'memory']],
    ['vectorsMemory', ['3_vectors', '对话检索', 'memory']],
    ['smartContext', ['chromadb', '外部记忆', 'memory']],
    ['vectorsDataBank', ['4_vectors_data_bank', '资料库检索', 'lore']],
  ]);
  const labels = { memory:'卡片记忆', lore:'卡片资料', event:'当前事件', rule:'卡片规则' };
  const opaque = t => !t.trim() || t.length>48000 || AstraContext.sourceTag('',t) ||
    /{{|<%|%>|<(?:script|style|html|iframe|!doctype|svg|details|table|code|pre)\b/i.test(t);
  // 在分流改写前核对整组来源，不能把普通系统指令拆成关键词进行模糊去重。
  function references(rows,ctx,entries) {
    const parts=new Set(), bundles=[];
    for (const row of rows) {
      const m=row.msg;
      if (m.role!=='system' || typeof m.content!=='string' || row.owner || row.world || row.depth) continue;
      if (/^worldInfo(Before|After)$/.test(row.id)) {
        const world=HeminiAdvanced.splitWorld(row,entries);
        if (world) for (const e of world.entries) parts.add(e.content.trim());
        continue;
      }
      const info=plugins.get(row.id), p=info && ctx.extensionPrompts?.[info[0]];
      if (p && p.role===0 && [0,2].includes(p.position) && p.value===m.content && !opaque(p.value) &&
          p.value.includes('\n') && bundles.length<plugins.size) bundles.push(p.value);
    }
    return {parts,bundles};
  }
  function begin(rows, cfg, ctx, data, report, prev) {
    if (!(cfg.worldDelta || cfg.pluginSplit || cfg.stableCache) ||
        rows.some(({msg:m}) => !['user','assistant','system'].includes(m.role) ||
          typeof m.content!=='string' || Object.keys(m).some(k=>k!=='role' && k!=='content'))) return;
    const scope = heminiStamp(JSON.stringify([data.chat_completion_source,data.custom_url,data.model,data.custom_prompt_post_processing,
      data.use_sysprompt,cfg.worldDelta,cfg.pluginSplit,cfg.stableCache,cfg.toolSession,cfg.world,cfg.depth,cfg.prefix]));
    const prior = prev?.layers?.scope===scope ? prev.layers : null;
    const next = {scope};
    const counts = {same:0, added:0, changed:0, removed:0};
    const catalog = new Map(), held = new Set();
    const before = rows.findIndex(HeminiDiagnostics.isHistory);
    const enabled = cfg.worldDelta && before>0;
    const headroom = enabled && rows.some(r=>/^worldInfo(Before|After)$/.test(r.id))
      ? AstraContext.room(rows.map(({msg})=>({msg})),Number(ctx.chatCompletionSettings.openai_max_context),data,0).free : Infinity;
    // 固定条目留在原位。触发条目按首次基线和后续变动分区。变动项不会在下一轮又跳回前面。
    // 同一区内沿用酒馆顺序。所有分组均从本轮事件重建，撤销激活后立即消失。
    function group(row, parts) {
      if (!enabled || headroom<32 || rows.indexOf(row)>=before || rows.filter(r=>r.id===row.id).length!==1) return;
      const seen = new Set(), candidates = [];
      for (const e of parts.entries) {
        if (typeof e.world!=='string' || !e.world.trim() || e.world.length>512 || !Number.isSafeInteger(e.uid) ||
            e.uid<0 || !Number.isFinite(e.order) || opaque(e.content)) return;
        const key = heminiStamp(JSON.stringify([row.id,e.world,e.uid]));
        if (seen.has(key)) return;
        seen.add(key);
        if (!e.constant) candidates.push([key,e]);
      }
      const lastGroup = prior?.world?.get(row.id);
      const old = lastGroup?.size ? lastGroup : null;
      const current = new Map(), stable = [], recent = [];
      for (const [key,e] of candidates) {
        const stamp = heminiStamp(e.content)+'/'+e.order, last = old?.get(key);
        const same = last?.stamp===stamp;
        const base = !old || (same && last.base);
        (base ? stable : recent).push(e.content);
        current.set(key,{stamp,base});
        if (old) counts[same ? 'same' : last ? 'changed' : 'added']++;
      }
      catalog.set(row.id,current);
      if (!candidates.length) return;
      if (!old?.size) held.add(row.id);
      return { ...parts.active, msg:{role:'system', content:stable.concat(recent).join('\n')} };
    }
    function extract(list) {
      const memory = [], lore = [], keep = [];
      if (cfg.pluginSplit && before>0) {
        for (const [index,r] of list.entries()) {
          const info = plugins.get(r.id), p = info && ctx.extensionPrompts?.[info[0]];
          if (!p || index>=before || r.owner || r.depth || r.world || r.msg.role!=='system' ||
              p.role!==0 || ![0,2].includes(p.position) || p.value!==r.msg.content || opaque(p.value) ||
              list.filter(other=>other.id===r.id).length!==1) { keep.push(r); continue; }
          (info[2]==='memory' ? memory : lore).push({...r, layer:info[1], category:info[2], tail:true});
        }
      }
      const tail = [...memory,...lore];
      if (tail.length) {
        report.pluginRows = tail.length;
        report.notes.push('已分开传递插件记忆 '+memory.length+' 条、资料 '+lore.length+' 条。');
      }
      return {rows:tail.length ? keep : list,tail};
    }
    // 这里只能接触 AstraContext 已通过可见性、去重和额度检查的最终选择。
    function cards(plan, available, overhead, cap) {
      if (!cfg.pluginSplit || plan.cards.length<2) return;
      const types = new Map();
      for (const {type,text} of plan.cards) {
        if (opaque(text)) return;
        const key = ['memory','promise'].includes(type) ? 'memory' :
          ['rule','event'].includes(type) ? type : 'lore';
        if (!types.has(key)) types.set(key,[]);
        types.get(key).push(text);
      }
      if (types.size<2) return;
      const groups = Array.from(types, ([key,parts])=>({ id:'@card/'+key, layer:labels[key],
        category:key==='memory'?'memory':'lore', tail:true, msg:{role:'system',content:parts.join('\n')} }));
      const cost = groups.reduce((v,r)=>v+AstraContext.cost(r.msg.content)+overhead,0);
      if (cost>Math.min(available,cap+overhead)) return;
      report.cardGroups = groups.length;
      report.notes.push('卡片资料按用途分为 '+groups.length+' 组。');
      return {groups,cost};
    }
    function finish(snap) {
      if (enabled) {
        for (const [id,old] of prior?.world || []) {
          if (!catalog.has(id) && rows.some(r=>r.id===id)) continue;
          for (const key of old.keys()) if (!catalog.get(id)?.has(key)) counts.removed++;
        }
        next.world = catalog;
        if (held.size || counts.same || counts.added || counts.changed || counts.removed) {
          report.worldDelta = {...counts,initial:held.size};
          if (held.size) report.notes.push('已为 '+held.size+' 组触发世界书建立比较基线。');
          if (counts.added || counts.changed || counts.removed || counts.same)
            report.notes.push('世界书沿用 '+counts.same+' 条，新增 '+counts.added+' 条，更新 '+counts.changed+' 条，撤下 '+counts.removed+' 条。');
        }
      }
      snap.layers = next;
      if (!cfg.stableCache || !snap.provider || data.messages.length>2048) return;
      const mode = heminiStamp(JSON.stringify([snap.provider,data.tools,data.tool_choice,data.reasoning_effort,
        !!snap.toolHistory,!!snap.toolForm,!!snap.toolContext,!!report.channel?.session]));
      const previous = prior?.mode===mode ? prior.signatures : null;
      const signatures = [];
      let common = 0, size = 0;
      for (const m of data.messages) {
        const line = JSON.stringify(m);
        if ((size+=line.length)>320000) return;
        const stamp = heminiStamp(line);
        if (previous && common===signatures.length && stamp===previous[common]) common++;
        signatures.push(stamp);
      }
      next.mode=mode; next.signatures=signatures;
      report.prefixMatch={common:previous ? common : null,total:signatures.length};
      report.notes.push(previous ? '发包前 '+common+' 条完整消息与上轮相同，实际缓存以服务商回执为准。' :
        '已记录本轮消息指纹，下一轮同通道可比较开头。');
    }
    return {group:enabled ? group : null,extract,cards,finish};
  }
  return {begin,references};
})();
