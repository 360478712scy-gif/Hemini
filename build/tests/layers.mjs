// 走成品的完整协议事件，不调用私有状态或真实模型。
export function testLayers({check,reset,state,latest,api,ctx,def,src,fire,run,text,packet,card}) {
  reset();
  const cfg={worldDelta:true,pluginSplit:true,stableCache:true};
  check(state().config.formatRepair && Object.keys(cfg).every(k=>!state().config[k]),'默认只开显示修复，三项发包实验关闭');
  const e=(uid,order,content,props)=>({position:0,world:'海岛',uid,order,content,constant:false,...props});
  const always=e(0,5,'常驻注释',{constant:true}), a=e(1,10,'柜台位置'), b=e(2,20,'隔间颜色');
  function send(entries,opts,content=entries.map(x=>x.content).join('\n')) {
    const list=def();
    if (entries.length) list.splice(1,0,src('worldInfoBefore',content));
    return run(list,{entries,...opts});
  }
  const native=send([always,a,b]);
  api.setConfig(cfg);
  const first=send([always,a,b]);
  check(latest().worldDelta?.initial===1 && latest().prefixMatch?.common===null &&
    first.messages[1].content===always.content && first.messages.at(-3).content===a.content+'\n'+b.content,
    '首次将常驻和本轮触发分开，留基线');
  send([always,a,b]);
  check(latest().worldDelta?.same===2 && latest().prefixMatch?.common===first.messages.length &&
    !latest().usage,'整轮相同仅比较完整消息，不伪造计费回执');
  const edit={...a,content:'柜台新址'},extra=e(1,15,'别册注释',{world:'邻岛'});
  const after=send([always,edit,extra,b]);
  check(after.messages.at(-3).content==='隔间颜色\n柜台新址\n别册注释' && latest().worldDelta?.changed===1 &&
    latest().worldDelta?.added===1 && latest().worldDelta?.same===1 && !text(after).includes(a.content),
    '按书名与编号区分变化，更新放在同组末尾，不带过期文字');
  const repeat=send([always,edit,extra,b]);
  check(JSON.stringify(after)===JSON.stringify(repeat) && latest().worldDelta?.same===3,'更新项下一轮不来回跳位');
  const removed=send([always,extra,b]);
  check(latest().worldDelta?.removed===1 && !text(removed).includes('柜台') && text(removed).split('别册注释').length===2,
    '撤下部分世界书，未撤内容只保留一次');
  send([]);
  check(latest().worldDelta?.removed===2,'全部离场无旧条目残留');
  send([always,a,b]);send([always]);
  check(latest().worldDelta?.removed===2 && !latest().moved,'只剩常驻条目时撤下所有临时资料');
  for(const action of ['MESSAGE_EDITED','MESSAGE_SWIPED','MESSAGE_DELETED','MESSAGE_UPDATED','CHAT_CHANGED']) {
    send([always,a,b]);fire(action,1);send([always,edit,b]);
    check(latest().worldDelta?.initial===1 && latest().prefixMatch?.common===null,action+' 后丢弃旧基线');
  }
  for (const bad of [{uid:-1},{uid:0},{uid:undefined},{world:''},{role:2},{group:'组'},{vectorized:true},
    {content:'{{getvar::test}}'},{content:'<UpdateVariable>状态</UpdateVariable>'},{content:'<script>声明</script>'}]) {
    const list=[always,{...a,...bad}];
    check(send(list).messages[1].content===list.map(x=>x.content).join('\n') && !latest().moved,
      '世界书来源或内容不确定，原位发送 '+Object.keys(bad)[0]);
  }
  for (const opts of [{automatic:true},{type:'continue'},{params:{tools:[]}},{params:{enable_web_search:true}}])
    check(JSON.stringify(send([always,a,b],opts).messages)===JSON.stringify(native.messages),'受限回合原样通过 '+Object.keys(opts.params||opts)[0]);
  check(send([always,a,b],{},'插件修改后的文本').messages[1].content==='插件修改后的文本'&&!latest().moved,'事件与本轮原文不符不改写');
  send([always,a,b]);api.action('reset');send([always,edit,b]);
  check(latest().worldDelta?.initial===1 && latest().prefixMatch?.common===null,'手动重建基线同步清空世界书和消息指纹');
  send([always,a,b],{params:{model:'other'}});
  check(latest().prefixMatch?.common===null && latest().worldDelta.initial===1,'换模型重新比较');
  const addon=(value,position=0,role=0)=>({value,position,role});
  const saved=ctx.extensionPrompts;
  ctx.extensionPrompts={'1_memory':addon('经核对摘要'),'3_vectors':addon('深度资料',1),
    '4_vectors_data_bank':addon('经核对资料',2),chromadb:addon('新副本')};
  const list=def();
  list.splice(2,0,src('vectorsDataBank','经核对资料'),src('summary','经核对摘要'),
    src('smartContext','旧副本'),src('vectorsMemory','深度资料'),src('unknown','仅文本摘要'));
  const moved=run(list),out=moved.messages.map(m=>m.content);
  check(latest().pluginRows===2 && out.at(-4)==='经核对摘要' && out.at(-3)==='经核对资料' &&
    out.slice(2,5).join('|')==='旧副本|深度资料|仅文本摘要','只移动能核对的系统摘要和资料，跳过未知、错位和深度注入');
  const stats=latest().metrics;
  check(stats.breakdown.memory>0 && stats.breakdown.lore>0 &&
    Object.values(stats.breakdown).reduce((n,v)=>n+v,0)===stats.estimate,'分类与用量统计一致');
  const unsafe=[...list,src('other','<UpdateVariable>保留</UpdateVariable>')];
  check(run(unsafe).messages[2].content==='经核对资料' && !latest().pluginRows,'变量插件在场，保留全部位置');
  if (saved===undefined) delete ctx.extensionPrompts;else ctx.extensionPrompts=saved;
  const entries=[card('店铺',{type:'place'}),card('回忆',{type:'memory'}),card('落雨',{type:'event'}),card('通则',{type:'rule'}),
    card('未解锁',{type:'memory',requires:['secret']}),card('禁用',{type:'event',locked:true})];
  const split=run(def(),{packet:packet(entries)});
  check(latest().cardGroups===4 && split.messages.slice(-6,-2).every(m=>m.role==='system') &&
    !/未解锁|禁用/.test(text(split)) && text(split).split('店铺').length===2,'分类在剧透锁之后，不重复、不越权');
  api.setConfig({budget:20});
  run(def(),{packet:packet(entries)});
  check(!latest().cardGroups,'额度不足时不多分组');
  api.setConfig({mode:'lite'});
  check(JSON.stringify(send([always,a,b]).messages)===JSON.stringify(native.messages) && !latest().prefixMatch,
    '兼容模式保留原生顺序');
  reset();
}

// 对成品中的显示函数做精确比较。第二次处理不得再追加标签。
export function testDisplay(check,repair) {
  const clock='<clock>周一｜午后｜码头｜晴</clock>',scene='<scene_time>周一｜午后｜码头｜晴</scene_time>';
  const frame='<now_plot>水面亮了。</now_plot>',action='<action>上岸</action>',option='<options><option>上岸</option></options>';
  const state='<UpdateVariable>{"保留":true}</UpdateVariable>\n<StatusPlaceHolderImpl/>';
  const fenced=text=>'\x60\x60\x60text\n'+text+'\n\x60\x60\x60';
  for (const [what,raw,expected] of [
    ['思考末尾','<think>占位\n'+frame,'<think>占位\n</think>\n'+frame],
    ['英文标记与时间','<thinking>占位\n'+clock+'\n正文','<thinking>占位\n</thinking>\n'+clock+'\n正文'],
    ['时间栏结尾',clock.replace('</clock>','')+'\n风停了。',clock+'\n风停了。'],
    ['单个正文外框','<story_body>雨落下。','<story_body>雨落下。</story_body>'],
    ['变量尾部','<now_plot>天色亮了。'+state,'<now_plot>天色亮了。</now_plot>\n'+state],
    ['选项漏标记','一声汽笛。'+option.slice(0,-10),'一声汽笛。<options><option>上岸</option>\n</options>'],
    ['选项后另起正文','甲。<options>候车\n站长把票递过来。','甲。\n站长把票递过来。'],
    ['独白后另起正文','甲。<mind_log>未完\r\n站长把票递过来。'+state,'甲。\n站长把票递过来。'+state],
    ['完整选项后另起正文',option.slice(0,-10)+'\n船到岸了。',option+'\n船到岸了。'],
    ['选项被放进正文','<game>走吧。'+option+'</game>','<game>走吧。</game>\n'+option],
    ['行动被放进正文','<now_plot>水面亮了。'+action+'</now_plot>',frame+'\n'+action],
    ['缺起始标记','水面亮了。</now_plot>','<now_plot>\n水面亮了。</now_plot>'],
    ['补充整对外框',scene+'\n水面亮了。\n'+action,scene+'\n<now_plot>\n水面亮了。\n</now_plot>\n'+action],
    ['多余文本围栏',fenced(frame),frame],
  ]) {
    const fixed=repair(raw,true);
    check(fixed===expected && repair(fixed,true)===fixed,'恢复'+what+'，二次处理不重复');
  }
  for (const [i,raw] of [
    '一段普通正文。',frame+action+state,clock+'\n正文\n'+option, '<think>举例\n'+frame+'</think>\n'+frame,
    '<think>没有分隔\n一段文字', '<think>占位\n<now_plot>未结束', '<think>举例\n'+frame+'\n继续分析。',
    '<think>举例\n'+frame+'\n'+frame,'<think>占位\n'+clock, '<think>一行\n'+clock+'\n'+clock+'\n文字',
    '<now_plot>正文'+state+'</now_plot>','<game>嵌套<story_body>正文</story_body>', '<think>前缀\n'+frame+'<script>x</script>',
    '正文\n<options>一行未知项', '<options><option>未闭合', '<game><% code %>', '<now_plot>正文{{name}}',
    '正文<options>\n1. 第一个选项。\n2. 第二个选项。','正文<mind_log>\n张三：会来吗？\n李四：快了。',
    '正文<options>换乘\n火车到站。</options>','正文<mind_log>半截\n<Panel>末尾。</Panel>',
    '<think>未收尾<options>候车\n下一行也在思考里。','正文<options>半截\n{{char}}抬手。',
    fenced('<now_plot><img src=x></now_plot>'), fenced('function test(){}'), fenced(frame).replace('text','html'),
    fenced(frame)+'\n'+fenced(frame), '<game>'+('字'.repeat(96000)), '正文'+fenced(frame), '<game>正文\n<summary>摘要</summary></game>',
  ].entries()) check(repair(raw,true)===raw,'不改写正常、代码、歧义或超大消息 '+i);
  const missing=scene+'\n水面亮了。\n'+action;
  check(repair(missing)===missing,'没有授权的卡片规则时不补整对外框');
}
