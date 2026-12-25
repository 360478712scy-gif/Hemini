// 本轮发包副本。开场、已发生的对话和本轮资料分开，系统消息不进工具。
// 不注册新工具，不读存档中已被隐藏的发言。每次从已完成的本轮消息重建。
const HeminiSession = (() => {
  const supported = model => ['pg-gemini-4-neon','pg-gemini-helium'].includes(heminiPgBaseModel(model));
  const names = ['hemini_context', 'hemini_history'];
  const plain = m => typeof m?.content === 'string' && m.content.trim() &&
    Object.keys(m).every(k => k === 'role' || k === 'content') &&
    !/<%|%>|data:[^\s,]{1,128};base64,|<(?:script|iframe|!doctype|html)\b/i.test(m.content);
  const chat = (r, role) => r && !r.owner && !r.world && r.msg.role === role &&
    /^chatHistory-\d+$/.test(r.id) && plain(r.msg);
  const clean = (m, user) => m && !!m.is_user === user && !m.is_system && !m.extra?.media?.length &&
    !m.extra?.image && !m.extra?.tool_calls && !m.extra?.tool_invocations;
  function record(id, args, content) {
    const name = names[0];
    return [
      { role:'assistant', content:'', tool_calls:[{ type:'function', id,
        function:{ name, arguments:JSON.stringify(args) } }] },
      { role:'tool', tool_call_id:id, name, content:JSON.stringify(content) },
    ];
  }
  const text = m => m.tool_calls?.[0].function.arguments ?? m.content;
  // ST 1.19 将按深度插入的 system 一起计入 chatHistory-N。卡片正则也可能
  // 已把开场的显示层删掉。只核对本轮已发出的完整楼序，不从原聊天回填文字。
  function withDepth(ctx, rows, draft, floor, last) {
    if (!draft.pins || draft.packets?.length || floor % 2 !== 1 || floor > last) return;
    const at = rows.findIndex(r => r.id === 'newMainChat' && r.msg.role === 'system');
    if (at < 0 || rows.slice(0,at).some(r => r.msg.role !== 'system')) return;
    // 只处理完整单聊。插件供稿、追加的召回、署名消息或外部改写仍走原来路径。
    for (const r of rows) {
      if (r.msg.role !== 'system') continue;
      const pin = draft.pins.get(r.msg);
      if (!r.id || r.tail || r.layer || typeof r.msg.content !== 'string' ||
          Object.keys(r.msg).some(k=>k!=='role' && k!=='content') ||
          (!r.owner && (!pin || pin.id !== r.id || pin.role !== 'system' || pin.text !== r.msg.content))) return;
    }
    const turns = [];
    let gap = false;
    for (let i = at+1; i <= last; ++i) {
      const r = rows[i], m = r.msg, pin = draft.pins.get(m);
      if (r.id !== 'chatHistory-' + (i-at)) return;
      if (m.role === 'system') {
        if (turns.length % 2) gap = true;
        continue;
      }
      const level = turns.length, user = level % 2 === 1, saved = ctx.chat[level];
      if (level > floor || !chat(r,user ? 'user':'assistant') || !clean(saved,user)) return;
      if (user && m.content !== saved.mes) return;
      const source = pin ?? (!user && level > 0 ? draft.cleaned?.get(m) : null);
      if (!source || source.id !== r.id || source.role !== m.role || source.text !== m.content) return;
      turns.push(i);
    }
    if (gap && turns.length === floor+1 && turns.at(-1) === last) return turns;
  }
  function plan(ctx, data, turn, draft, pair, form, status, config) {
    const skip = why => { status.sessionSkip = why; };
    const rows = draft.pairRows, ms = data.messages, report = turn.report, floor = turn.floor;
    if (!supported(data.model)) return skip('当前连接未适配');
    if (!draft.valid || draft.mixed || draft.ambiguous || draft.automatic || turn.automatic ||
        !rows || rows.length !== ms.length || rows.some((r,i) => r.msg !== ms[i]) ||
        !Object.getOwnPropertyDescriptor(data, 'messages')?.writable ||
        !Array.isArray(report.layout) || report.layout.length !== ms.length)
      return skip('无法确认本轮消息来源');
    if (ctx.ToolManager?.tools?.some(t => names.includes(t?.name || t?.toFunctionOpenAI?.()?.function?.name)))
      return skip('已有同名工具');
    const room = Number(ctx.chatCompletionSettings.openai_max_context) - AstraContext.outputLimit(data) - report.metrics?.estimate;
    if (!Number.isFinite(room) || room < 2048) return skip('上下文余量不足');
    const end = ms.findLastIndex(m => m.role !== 'system'), last = pair ? end-1 : end;
    const player = ctx.chat?.[floor];
    if (floor < 1 || !clean(player,true) || !chat(rows[last],'user') || player.mes !== ms[last].content ||
        (pair ? pair.input !== ms[last] || pair.source !== ms[end] || !plain(pair.source) :
          rows.some(r => r.world) || ms[last-1]?.role === 'user'))
      return skip('玩家发言或资料归属不明');
    // 先沿用相邻对话的配对方式。只有完整楼序才可区分深度规则和真实发言。
    let start = last, opening, firstInput, carryUntil = -1, depth;
    const history = [];
    if (form) {
      start = form.form.index;
      if (floor !== 1 || start !== last-1 || !pair) return skip('无法核对表单');
      opening = JSON.parse(form.messages[start+1].tool_calls[0].function.arguments).game_content;
    } else {
      let at = last, level = floor;
      while (level >= 3 && at >= 1) {
        const a = rows[at-1], b = rows[at];
        if (!chat(a,'assistant') || !chat(b,'user') || b.id !== 'chatHistory-'+(Number(a.id.slice('chatHistory-'.length))+1) ||
            !clean(ctx.chat[level-1],false) || !clean(ctx.chat[level],true) || b.msg.content !== ctx.chat[level].mes) break;
        history.push({level, reply:a.msg.content, input:b.msg.content});
        start = at-1;
        at -= 2;
        level -= 2;
      }
      const greet = ctx.chat[0];
      if (level === 1 && at > 0 && chat(rows[at-1],'assistant') && chat(rows[at],'user') &&
          clean(greet,false) && clean(ctx.chat[1],true) && ctx.chat[1].mes === ms[at].content &&
          ms.slice(0,at-1).every(m => m.role === 'system') &&
          (greet.mes === ms[at-1].content || draft.pins?.get(ms[at-1])?.text === greet.mes)) {
        start = at-1;
        opening = ms[start].content;
        if (floor > 1) firstInput = ms[at].content;
      } else if (clean(greet,false)) {
        // 隐藏首次提交的卡片可能在开场后注入多条深度规则。只认领独立的开场，
        // 绝不跨深度规则配对。中间的系统消息仍是原来的对象，位置相对前后两段不变。
        const head = ms.findIndex(m => m.role !== 'system');
        if (head >= 0 && head < start) {
          const gap = ms.slice(head+1,start);
          const standalone = gap.every(m => m.role === 'system');
          // 成卷后常从新的玩家楼继续。只认领仍在请求里的开场，原位保留中间消息。
          // 不把下一次可见的发言冒充首次提交，也不根据楼号补回被隐藏的内容。
          const archived = level > 1 && ctx.chat.slice(1,level).some(m => m?.is_system && m.extra?.hemini_archive);
          if (history.length || (archived && standalone)) {
            if (chat(rows[head],'assistant') && (standalone || archived) &&
                (greet.mes === ms[head].content || draft.pins?.get(ms[head])?.text === greet.mes) &&
                (!greet.swipes?.length || greet.swipes[greet.swipe_id ?? 0] === greet.mes))
              opening = ms[head].content;
            else if (config.toolForms && config.clean !== 'off')
              opening = HeminiFormHistory.earlier(ctx,ms,draft,head);
          }
          if (opening) { carryUntil = start; start = head; }
        }
      }
      if (!opening && (!history.length || !rows.slice(0,start).some(r => chat(r,'user')))) {
        depth = withDepth(ctx,rows,draft,floor,last);
        if (!depth) return skip('没有可核对的开场或历史');
        start = depth[0];
        opening = ms[start].content;
      }
    }
    const items = [], labels = [];
    // 上一轮的当前发言在下一轮仍采用相同的记录格式。只从本轮发包副本取值，不复用旧世界状态。
    function sync(level,reply,input,live) {
      const [query,result] = record('hm_sync_'+level,{query:'sync', ...(reply ? {game_content:reply} : {})},
        {role:'user',user_input:input,...(live && pair ? {live_world_state:pair.source.content} : {})});
      add(query,live?'本轮同步':'已配对回复','history');
      add(result,live?'玩家发言':'已配对发言',live?'turn':'history');
    }
    function add(m, source, category) { items.push(m); labels.push({source,category}); }
    if (depth) {
      // PG 一条工具记录结束后再出现 system 会打断对话。规则仍逐条用 system 发出，
      // 相互次序不变，连同原先在最后的规则排在会话前面。只改这一轮的发包副本。
      for (let i=start;i<ms.length;i++) if (ms[i].role==='system') {
        items.push(ms[i]); labels.push({keep:i});
      }
    }
    if (opening) {
      // 以固定的数据标记开始，不增加扮演台词或额外要求。动态世界书只进入最后一组。
      add({role:'user',content:'{"type":"session_start"}'},'会话起点','history');
      const [call, result] = record('hm_session_start',{query:'opening'},
        {opening:{role:'assistant',game_content:opening}, ...(firstInput && !config.stableCache ? {user_input:firstInput} : {})});
      add(call,'开场记录','history'); add(result,form ? '开场表单' : '开场内容','history');
      if (config.stableCache && firstInput) sync(1,null,firstInput,false);
      for (let i=start+1;i<carryUntil;i++) {
        items.push(ms[i]);
        labels.push({keep:i});
      }
    }
    if (depth) {
      // 深度条目隔开的回复单独留一条历史记录，避免误写成这一轮的输入。
      for (let level=1; level<=floor; level+=2) {
        const left = depth[level-1], right = depth[level];
        const joined = level>1 && right === left+1;
        if (level>1 && !joined) {
          const [call,result] = record('hm_history_'+(level-1),{query:'history'},
            {role:'assistant',game_content:ms[left].content});
          add(call,'历史回复','history'); add(result,'历史回复','history');
        }
        sync(level,joined ? ms[left].content : null,ms[right].content,level===floor);
      }
    } else {
      for (let i=history.length-1;i>0;--i) {
        const {level,reply,input} = history[i];
        if (config.stableCache) { sync(level,reply,input,false); continue; }
        const t = HeminiTurnHistory.pair(names[1], 'turn_hm_'+level, reply, input);
        add(t.opening,'已配对回复','history'); add(t.result,'已配对发言','history');
      }
      sync(floor,history[0]?.reply,ms[last].content,true);
    }
    const stop = depth ? ms.length : end+1;
    const old = ms.slice(start,stop);
    const before = old.reduce((v,m) => v+m.content.length,0);
    const extra = items.reduce((v,m,i) => v+text(m).length+(labels[i].keep == null ? 64 : 0),0)-before;
    if (extra > room-1024) return skip('整理后上下文余量不足');
    const messages = [...ms.slice(0,start), ...items, ...ms.slice(stop)];
    if (!HeminiTurnHistory.validBoundaries(messages)) return skip('工具记录前缺少可核对的玩家发言');
    return { messages, session:{ start, count:old.length, labels, opening:!!opening, form:!!form, depth:!!depth,
      live:!!pair, archived: depth ? (floor-1)/2 : Math.max(0,history.length-1)+(firstInput ? 1 : 0), lore:pair ? AstraContext.cost(pair.source.content) : 0 } };
  }
  function describe(report, snap, packed) {
    const {start,count,labels,opening,form,live,archived,lore} = packed.session;
    const ch = report.channel, m = report.metrics;
    ch.session = {opening,live,archived};
    if (packed.session.depth) {
      ch.session.depth = true;
      report.notes.push('本轮含按楼层插入的规则。系统消息按原顺序排在对话前，开场与玩家发言各保留一份。');
    }
    if (live) ch.sources = 1;
    if (form) ch.form = snap.toolForm = true;
    snap.toolHistory = true;
    snap.wire = null; delete report.lcp; delete report.bytes;
    const block = labels.map(({source,category,keep},i) => {
      if (keep != null) return report.layout[keep];
      const msg = packed.messages[start+i], t = text(msg);
      return {zone:2,role:msg.role,source,category,chars:t.length,tokens:AstraContext.cost(t)};
    });
    const prev = report.layout.splice(start,count,...block);
    const view = report.preview?.messages;
    if (view) view.splice(start,count,...block.map(({role},i) =>
      labels[i].keep != null ? view[labels[i].keep] : {role,content:'〔工具内容已省略〕'}));
    const removed = prev.reduce((n,l) => n+l.chars,0)-block.reduce((n,l) => n+l.chars,0);
    if (removed > 0) report.saved = (report.saved || 0)+removed;
    m.tools += block.filter((r,i) => labels[i].keep == null && (r.role === 'assistant' || r.role === 'tool')).length;
    m.chars -= removed;
    m.estimate = 0;
    m.breakdown = {};
    for (const r of report.layout) {
      m.estimate += r.tokens;
      m.breakdown[r.category] = (m.breakdown[r.category] || 0)+r.tokens;
    }
    if (lore) {
      m.breakdown.turn -= lore;
      m.breakdown.lore = (m.breakdown.lore || 0)+lore;
    }
    report.notes.push('本轮资料按当前聊天重新核对。估算不含外层工具定义。');
  }
  return { supported, plan, describe };
})();
