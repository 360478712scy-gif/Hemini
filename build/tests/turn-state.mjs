export async function testTurnState({api,se,ctx,win,fire,run,answer,latest,reset,makeLongChat,sample,check}) {
  reset();
  const config=api.getConfig();
  check(config.deepWorld===true && config.keepState===true,'世界书加深与状态保留默认开');
  const d=win.document, saved=d.getElementById;
  let depth=2,min=0;
  d.getElementById=id=>id.startsWith('world_info_')?{value:String(id.includes('depth')?depth:min)}:saved.call(d,id);
  const item=props=>({uid:0,key:['船票'],position:0,content:'港口邮局',...props});
  function activate(entries,kind='normal',args={}) {
    fire('GENERATION_STARTED',kind,args,false);
    fire('WORLDINFO_ENTRIES_LOADED',{globalLore:entries,characterLore:[],chatLore:[],personaLore:[]});
    fire('GENERATION_STOPPED');fire('GENERATION_ENDED',ctx.chat.length);
    return entries;
  }
  const ref=Object.freeze(item()), items=activate([ref]);
  check(items[0].scanDepth===6 && items[0]!==ref && !('scanDepth' in ref),'只替换临时世界书列表，原对象只读');
  const cases=[{scanDepth:0},{scanDepth:1},{scanDepth:10},{constant:true},{disable:true},{vectorized:true},{group:'抽签'},
    {key:['/正则/']},{keysecondary:['限制']},{sticky:3},{role:1},{position:7},{useProbability:true,probability:40},
    {content:'{{getvar::门}}'},{content:'<% 局部状态 %>'},{content:'<UpdateVariable>测</UpdateVariable>'}].map(item);
  const source=cases.slice();
  activate(cases);
  check(source.every((v,i)=>cases[i]===v),'尊重单条深度、概率、分组、变量、特殊位置和条件');
  const frozen=Object.freeze([ref,ref]);
  check(activate(frozen)[0]===ref,'只读来源不改写');
  for (const n of [0,6,10]) {
    depth=n;
    check(activate([ref])[0]===ref,'尊重关闭扫描或全局深度 '+n);
  }
  depth=2; min=1;
  check(activate([ref])[0]===ref,'酒馆自动扩搜优先');
  min=0;
  check(activate([ref],'quiet')[0]===ref && activate([ref],'continue')[0]===ref &&
    activate([ref],'normal',{automatic_trigger:true})[0]===ref,'后台、续写和自动任务不扩搜');
  d.getElementById=saved;
  if (!saved) delete d.getElementById;
  reset();
  win.Mvu={events:{BEFORE_MESSAGE_UPDATE:'mag_before_message_update'}};
  for (const k of ['正常','切换候选','编辑内容','错误候选']) {
    reset();run();answer('收到。<UpdateVariable>已记下</UpdateVariable>');
    const m=ctx.chat.at(-1),id=ctx.chat.length-1;
    fire('mag_before_message_update',{message_id:id,swipe_id:k==='错误候选'?1:0});
    m.variables=[{stat_data:{secret:'不显示变量值'}}];
    if (k==='编辑内容') m.mes='手动编辑';
    if (k==='切换候选') m.swipe_id=1;
    fire('MESSAGE_UPDATED',id);
    const o=latest().result;
    check(o.variableRecord===(k==='正常') && o.variableProcessing===(k==='正常') &&
      !JSON.stringify(api.snapshot()).includes('不显示变量值'),'晚到回写仅追认本候选 '+k);
  }
  delete win.Mvu;
  makeLongChat();
  const chat=ctx.chat, stored={stat_data:{x:'测试值'}};
  chat[2].mes+=' <status>码头</status>';chat[4].mes+='<UpdateVariable>变化甲</UpdateVariable>';
  chat[6].variables=[stored];chat[8].mes+='<StatusPlaceHolderImpl/>';
  chat[10].mes='<think>样例 <status>例子</status></think>继续。';
  chat[12].mes+='<UpdateVariable>残缺';chat[14].variables=[stored];chat[14].swipe_id=1;chat[18].variables=[{stat_data:{}}];
  const save=ctx.saveChat;
  ctx.generateRaw=async()=>sample;
  const orig=chat.map(m=>m.mes);
  const r=await se.summarizeNow(false);
  const vol=()=>ctx.chatMetadata.hemini_summary.volumes;
  check(r.ok && se.getBadge().protectedCount===3 && se.getBadge().leakCount===0 &&
    [2,4,6].every(i=>!chat[i].is_system) && [1,3,5].every(i=>chat[i].is_system) &&
    vol()[0].from===1 && vol()[0].to===6 && se.getBadge().pendingCount===11,
    '保留最近状态、更新和当前变量楼。占位符、缺尾、示例、别的候选不能替代');
  await se.repairHiddenFloors();
  check(!chat[2].is_system && chat[6].variables[0]===stored && orig.every((v,i)=>v===chat[i].mes),'修复隐藏楼不改变保留状态或变量');
  chat[16].mes+='<status>北街</status><UpdateVariable>变化乙</UpdateVariable>';
  chat[16].variables=[{stat_data:{x:0}}];
  ctx.saveChat=async()=>false;
  const failed=await se.summarizeNow(false);
  check(!failed.ok && vol().length===1 && !chat[2].is_system && !chat[4].is_system && !chat[6].is_system &&
    !chat[7].is_system && se.getBadge().protectedCount===3,'状态交接保存失败时回滚旧卷和新卷');
  ctx.saveChat=save;
  const next=await se.summarizeNow(false);
  check(next.ok && vol()[1].from===7 && vol()[1].to===12 && !chat[16].is_system &&
    [2,4,6].every(i=>chat[i].is_system && chat[i].extra.hemini_archive===vol()[0].id) &&
    se.getBadge().protectedCount===0 && se.getBadge().leakCount===0,
    '新状态出现后旧状态按原卷隐藏，避免重复归档');
  const saved16=chat[16].mes;
  chat[16].mes='切回另一条候选。'; chat[16].swipe_id=1;
  fire('MESSAGE_SWIPED',16);
  check([2,4,6].every(i=>!chat[i].is_system) && se.getBadge().protectedCount===3 && se.getBadge().leakCount===0,
    '切掉新状态候选时恢复所有仍有效的旧记录');
  chat[16].mes=saved16;chat[16].swipe_id=0;
  await se.undoLastVolume();
  await se.undoLastVolume();
  check(chat.every(m=>!m.is_system) && chat[6].variables[0]===stored,'连续撤销完整恢复，不回写变量');
  for(const [state,image] of [['<状态栏>码头</状态栏>','![岸边](port.jpg)'],
    ['<character_status>到站</character_status>','<img src="station.webp">'],
    ['<status_panel>港口</status_panel>','<插图>码头</插图>']]) {
    makeLongChat();
    const chat=ctx.chat;
    chat[2].mes+=state; chat[4].mes+=image;
    chat[8].mes+='<think>范例 ![图](bogus.jpg)</think>链接[站外](abc)';
    chat[10].mes+='<status_panel></status_panel>';
    check((await se.summarizeNow(false)).ok && [2,4].every(i=>!chat[i].is_system) &&
      se.getBadge().protectedCount===2,'保存状态和插图各一楼，过滤占位和示例 '+image);
  }
  makeLongChat();
  const custom=ctx.chat;
  custom[2].extra={astraV1:{world:'初始'}};
  custom[4].extra={astraV1:{world:'最新'}};
  custom[6].extra={myEngine:{snapshot:'有效'}};
  custom[8].extra={astraV1:{status:'pending'}};
  run(undefined,{packet:{schema:1,source:'integration',stateful:true,stateKey:'myEngine',entries:[]}});
  check((await se.summarizeNow(true)).ok && custom[2].is_system && !custom[4].is_system && !custom[6].is_system &&
    custom[2].extra.astraV1.world==='初始' && se.getBadge().protectedCount===2,'自研引擎各自保留最新快照，待处理、无快照楼不顶替');
  makeLongChat();ctx.chat[4].extra={myEngine:{snapshot:'另一分支'}};
  check((await se.summarizeNow(false)).ok && ctx.chat[4].is_system,'自报存档键不能跨聊天沿用');
  makeLongChat();api.setConfig({keepState:false});
  ctx.chat[2].mes+='<status>码头</status>';
  check((await se.summarizeNow(false)).ok && ctx.chat[2].is_system,'关闭状态保留沿用旧行为');
  makeLongChat();
}
