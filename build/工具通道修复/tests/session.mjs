// 从同一次请求的最终消息恢复。历史里删掉的内容、私有思考和工具参数不得进入预览。
export function checkSession({ assert, pairFixture, make, submission, worldText }) {
  function prep(x) {
    x.config.toolSession = true;
    x.draft.pairRows ??= x.data.messages.map(msg => ({msg,id:x.draft.pins.get(msg).id,world:msg===x.source}));
    const r = x.turn.report;
    r.layout.forEach((l,i) => {
      l.category ??= 'history'; l.tokens ??= 1; l.chars ??= x.data.messages[i].content.length;
    });
    return x;
  }
  function verify(x) {
    const original = x.data.messages, copy = structuredClone(original), saved = structuredClone(x.ctx.chat);
    x.attach(); x.attach();
    const { data, turn:{report:r}, ctx } = x;
    assert(r.channel.session,r.channel.sessionSkip);
    assert.deepEqual(saved,ctx.chat); assert.deepEqual(copy,original);
    assert.equal(data.tools.length,1);assert.equal(data.tools[0].function.name,'soliumbra_reply');
    assert.equal(data.tool_choice,'required');
    const msgs=data.messages;
    assert.deepEqual(Array.from(msgs).filter(m=>m.role==='system'),copy.filter(m=>m.role==='system'));
    assert.equal(r.metrics.estimate, Object.values(r.metrics.breakdown).reduce((a,b)=>a+b,0));
    assert.equal(r.metrics.chars, r.layout.reduce((n,l)=>n+l.chars,0));
    assert.equal(r.layout.length,msgs.length); assert.equal(r.preview.messages.length,msgs.length);
    const calls = [], ids = new Set();
    for(let i=0;i<msgs.length;i++) {
      const call=msgs[i].tool_calls?.[0]; if (!call) continue;
      assert(!ids.has(call.id));ids.add(call.id);
      const result = msgs[i+1];
      assert.equal(result.tool_call_id,call.id);assert.equal(result.name,call.function.name);
      calls.push({name:result.name,args:JSON.parse(call.function.arguments),result:JSON.parse(result.content)});
    }
    assert(!r.lcp && !x.snap.wire && !r.bytes);
    assert(!JSON.stringify(r).includes(x.ctx.chat[x.turn.floor].mes));
    assert(!JSON.stringify(msgs).includes('不能复活'));
    assert.equal(calls.at(-1).args.query,'sync');
    assert.equal(calls.at(-1).result.user_input,x.ctx.chat[x.turn.floor].mes);
    return calls;
  }
  for (const model of ['pg-gemini-4-neon','pg-gemini-helium']) {
    for (const type of ['normal','swipe','regenerate']) {
      for (const count of [0,3]) {
        const x=prep(make(count));
        x.data.model=model; x.turn.type=x.stream.type=type;
        if (type==='swipe') x.ctx.chat.push({is_user:false,mes:'上一候选'});
        const [opening,sync]=verify(x);
        assert(x.turn.report.channel.form && x.turn.report.channel.session.live);
        assert.equal(opening.args.query,'opening');
        assert(!/<(?:style|script)\b/.test(opening.result.opening.game_content));
        assert.equal(sync.result.live_world_state,worldText);assert.equal(sync.result.user_input,submission);
        assert(!JSON.stringify(opening).includes(worldText));assert(!JSON.stringify(x.turn.report).includes(worldText));
      }
      const y=prep(pairFixture());y.data.model=model;y.turn.type=y.stream.type=type;
      const [open,past,last]=verify(y);
      assert.equal(open.result.opening.game_content,'开场');assert.equal(open.result.user_input,'你好');
      assert.equal(past.name,'hemini_history');assert.equal(past.args.game_content,'收起茶杯。');
      assert.equal(past.result.user_input,'下雨了。');
      assert.equal(last.args.game_content,y.ctx.chat[4].mes.split('<options>')[0]);
      assert(!last.result.live_world_state);
    }
  }
  const omit = (x, at, n) => {
    const r=x.turn.report;
    for(const a of [x.data.messages,x.draft.pairRows,r.layout,r.preview.messages]) a.splice(at,n);
    r.metrics.chars=x.data.messages.reduce((v,m)=>v+m.content.length,0);
  };
  // 已成卷的前两楼从本次输入中消失，当前仍显示的开场和末尾发言要保留。
  for (const model of ['pg-gemini-4-neon','pg-gemini-helium']) for (const latest of [false,true]) {
    const x=prep(pairFixture());
    x.data.model=model;
    for(const m of x.ctx.chat.slice(1,3)){m.is_system=true;m.extra={hemini_archive:'vol'};}
    omit(x,2,2);
    if (latest) {omit(x,3,2);x.ctx.chat.splice(4);x.turn.floor=3;}
    const calls=verify(x);
    assert.equal(calls[0].result.opening?.game_content,'开场','归档后第一条可见楼为玩家时仍保留开场');
    assert(!JSON.stringify(x.data.messages).includes('收起茶杯'));
    assert.equal(JSON.stringify(x.data.messages).split('下雨了。').length,2);
    assert.equal(calls.at(-1).result.user_input,x.ctx.chat.at(-1).mes);
  }
  // 插入的无归属助手消息不能直接连到另一条工具请求，且不能通过对话配对绕回。
  for (const enabled of [true,false]) {
    const x=prep(pairFixture());x.config.toolSession=enabled;
    x.data.messages[4].role='assistant';
    const before=x.data.messages;
    x.attach();
    assert.equal(x.data.messages,before,'原生消息本来就不交替时不把后一个 assistant 改成工具调用');
    assert(!x.turn.report.channel.session && !x.turn.report.channel.pairs);
  }
  // 同一段聊天分别停在第 1、3、5 层，检查上一轮的工具记录在下一轮是否逐条保留。
  {
    function at(floor,stableCache) {
      const x=prep(pairFixture());
      x.config.stableCache=stableCache;
      if(floor<5) {
        omit(x,floor+2,5-floor);
        x.ctx.chat.splice(floor+1);x.turn.floor=floor;
      }
      const calls=verify(x);
      assert.equal(calls.at(-1).result.user_input,x.ctx.chat[floor].mes);
      const end=x.data.messages.findIndex(m=>m.tool_call_id==='hm_sync_'+floor);
      assert(end>0);
      return Array.from(x.data.messages.slice(0,end+1),m=>JSON.stringify(m));
    }
    function common(a,b) {
      let n=0;
      while(n<a.length && a[n]===b[n])n++;
      return n;
    }
    const off=[1,3,5].map(f=>at(f,false)), on=[1,3,5].map(f=>at(f,true));
    assert.deepEqual(off[0],on[0]);
    const measure=turns=>[common(turns[0],turns[1]),common(turns[1],turns[2])];
    assert.deepEqual(measure(on),[on[0].length,on[1].length]);
    assert(measure(off).every((n,i)=>n<measure(on)[i]));
    console.log('相同开头的完整消息数，分层对话原设置',measure(off),'开启稳定对话前缀后',measure(on));
  }
  {
    const x=prep(pairFixture()); x.config.stableCache=true;
    omit(x,2,1);
    const calls=verify(x);
    assert(!JSON.stringify(calls).includes('你好'));
    assert(!x.data.messages.some(m=>m.tool_call_id==='hm_sync_1'));
  }
  {
    const x=prep(pairFixture()); x.config.stableCache=true;
    const anchor=x.data.messages[4];anchor.role='system';anchor.content='深度注入';
    const before=x.data.messages.slice(0,5);
    assert.equal(verify(x).length,1);
    before.forEach((msg,i)=>assert.equal(x.data.messages[i],msg));
  }
  {
    const x=prep(pairFixture());
    omit(x,2,1);
    const [open]=verify(x);
    assert(!open.result.user_input && !JSON.stringify(x.data).includes('你好'));
  }
  {
    const x=prep(pairFixture());omit(x,3,4);x.ctx.chat.splice(2);x.turn.floor=1;
    const [open,sync]=verify(x);
    assert.deepEqual(open.result,{opening:{role:'assistant',game_content:'开场'}});
    assert.deepEqual(sync.result,{role:'user',user_input:'你好'});
  }
  {
    const x=prep(pairFixture());
    const anchor=x.data.messages[4]; anchor.role='system'; anchor.content='深度指令';
    const first=x.data.messages.slice(0,5);
    assert.equal(verify(x).length,1);
    first.forEach((msg,i)=>assert.equal(x.data.messages[i],msg));
  }
  for(const change of [x=>x.config.toolForms=false,x=>x.config.clean='off',
    x=>x.draft.pins.delete(x.source), x=>x.draft.pins.delete(x.input),
    x=>x.draft.pins.get(x.source).text='错位', x=>x.draft.packets=[{}]]) {
    const x=prep(make());change(x);x.attach();assert(!x.turn.report.channel.session);
  }
  for(const change of [
    x=>x.ctx.ToolManager.tools.push({name:'hemini_context'}), x=>x.config.toolBody=false,
    x=>x.turn.automatic=true, x=>x.draft.ambiguous=true, x=>x.draft.pairRows=[],
    x=>x.data.model='pg-gemini-other', x=>x.ctx.chatCompletionSettings.openai_max_context=65536,
    x=>x.ctx.chat.at(-2).extra={media:[{}]}, x=>x.data.messages.at(-2).content='别人的发言',
    x=>x.data.messages.at(-3).name='外部', x=>x.data.messages.at(-3).role='system',
    x=>x.data.messages.at(-3).content='<script>1</script>', x=>x.data.messages.at(-3).content=[{type:'image'}],
    x=>x.data.tools=[{type:'function',function:{name:'mvu_VariableUpdate'}}], x=>x.data.json_schema={},
    x=>x.ctx.groupId='g', x=>x.turn.type=x.stream.type='continue', x=>Object.freeze(x.data.messages) && Object.freeze(x.data)
  ]){
    const x=prep(pairFixture());x.config.toolHistory=false;change(x);const m=x.data.messages;
    x.attach();assert(!x.turn.report.channel.session, String(change));assert.equal(x.data.messages,m);
  }
  // 角色卡隐藏提交，开场和当前对话间出现旧楼及深度注入。保留原先的消息顺序。
  for(const depth of [0,4]) for (const prior of [false,true]) {
    const x=prep(make()), {data,ctx,draft,turn}=x;
    const reply={role:'assistant',content:'店员点头。'},cur={role:'user',content:'请再来一杯。'};
    const rules=Array.from({length:depth},(_,i)=>({role:'system',content:'提示'+i}));
    const early=prior?[{role:'assistant',content:'已接单。'},{role:'user',content:'请再等等。'}]:[];
    const insert=[...early,...rules,reply,cur];
    ctx.chat.push(...[...early,reply,cur].map(m=>({mes:m.content,is_user:m.role==='user'})));
    turn.floor=ctx.chat.length-1;
    data.messages.splice(3,1,...insert);
    draft.pairRows=data.messages.map((msg,i)=>{
      const id='chatHistory-'+(i-1);
      if(i>=3 && i<data.messages.length-1)draft.pins.set(msg,{id,role:msg.role,text:msg===x.source ? draft.pins.get(msg).text : msg.content});
      return {msg,id,world:msg===x.source};
    });
    const r=turn.report;
    r.layout=data.messages.map(m=>({role:m.role,chars:m.content.length,tokens:1,category:'history'}));
    r.metrics.chars=r.layout.reduce((n,l)=>n+l.chars,0);
    r.preview={messages:structuredClone(data.messages)};
    verify(x);
    assert(r.channel.session.opening && !r.channel.form && r.channel.session.live);
    assert(!JSON.stringify(data).includes(JSON.stringify(submission).slice(1,-1)));
    assert(!JSON.stringify(data).includes('<script>'));
    assert.equal(r.metrics.tools,prior && !depth ? 6 : 4);
    assert(rules.every(rule=>data.messages.includes(rule)));
    if (depth) assert(early.every(m=>data.messages.includes(m)));
  }
  const high = prep(make());
  high.ctx.ToolManager.tools.push({name:'hemini_context'});high.attach();
  assert(high.turn.report.channel.form && high.turn.report.channel.sessionSkip);
  const other=prep(make());other.data.model='pg-gemini-helium';other.config.toolSession=false;
  const originals=other.data.messages,originalPage=other.ctx.chat[0].mes;other.attach();
  assert(other.turn.report.channel.form && !other.turn.report.channel.session);
  assert.notEqual(other.data.messages,originals);
  assert(!JSON.stringify(other.data.messages).includes('<script>'));
  assert.equal(other.data.tools.length,1);
  assert.equal(other.ctx.chat[0].mes,originalPage);
  assert.equal(other.data.messages.filter(m=>m.role==='tool'&&JSON.parse(m.content).user_input===submission).length,1);
  const disabled=prep(make());disabled.data.model='pg-gemini-helium';disabled.config.toolSession=false;disabled.config.toolForms=false;
  const previous=disabled.data.messages;disabled.attach();assert.equal(previous,disabled.data.messages);
  console.log('分层对话通过，含两种模型、普通首轮、表单、连续历史、隐藏提交和原路回退。');
}
