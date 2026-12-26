// 合成的开场和表单提交。不引用用户的角色卡、存档或网络接口。
const ticks = '\x60\x60\x60';
export const worldText = '今日菜单是白桃布丁。座位靠窗，窗外下着小雨。';
const start = '本次登记使用下列表格';
const cueA = '订单由店员统一交到前台，不需要再填写别的纸张。可以按点单顺序准备，不着急。';
const cueB = '如果缺少某项食材，请先来询问我是否接受更换。等大家到齐了再一起把点心端上来。';
const end = '今日点单内容已经填写完毕。';
export const submission = [start,cueA,cueB,ticks+'text','桌号：09   "蓝色" \\ 🌧️',ticks,end].join('\n');
export const opening = [
  ticks+'html','<!DOCTYPE html>','<html lang="zh-CN"><head><meta charset="utf-8">',
  '<style>/* 仅客户端样式 */'+'.menu{color:inherit}'.repeat(260)+'</style></head>',
  '<body><form id="order"><label>选一张桌子<input name="desk"></label><button>确认</button></form>',
  '<script>const markers='+JSON.stringify([start,cueA,cueB,end])+
    ';function transfer(v){document.getElementById("send_textarea").value=v;}</script>',
  '</body></html>',ticks,
].join('\n');
export function checkFormHistory({fixture, assert, channel, checkSession, pairFixture}) {
  function make(depthCount=0) {
    const x=fixture(), {ctx,data,draft,turn,config}=x;
    config.toolForms=true;
    config.toolContext=false;
    config.clean='standard';
    ctx.chatCompletionSettings.openai_max_context=2000000;
    const page={role:'assistant',content:opening.replace('仅客户端样式','经酒馆改写的页面样式').replace('const markers=','const visible=')};
    const input={role:'user',content:submission};
    const template='<%= request_menu() %>';
    const source={role:'user',content:worldText};
    const marker={role:'system',content:'新会话'};
    ctx.chat=[{is_user:false,mes:opening,swipe_id:0,swipes:[opening]},{is_user:true,mes:submission}];
    ctx.extensionPrompts={customDepthWI_0_1:{role:1,position:1,depth:0,value:template+'\n'}};
    turn.floor=1;
    // 酒馆先插入深度规则，再把它们和开场、玩家提交、世界书一起编号。
    const rules=Array.from({length:depthCount},(_,i)=>({role:'system',content:'天气提醒 '+(i+1)}));
    const history=[...rules,page,input,source];
    data.messages=[data.messages[0],marker,...history,data.messages.at(-1)];
    const ids=['main','newMainChat',...history.map((_,i)=>'chatHistory-'+(i+1)),'hemini_dynamic_guard'];
    draft.valid=true;
    draft.worlds=[{position:4,role:1,depth:0,content:template}];
    draft.pins=new WeakMap(data.messages.map((m,i)=>[m,{id:ids[i],role:m.role,text:m===source?template:m.content}]));
    turn.report.metrics={estimate:6500,tools:0,chars:data.messages.reduce((sum,m)=>sum+m.content.length,0)};
    turn.report.layout=data.messages.map(m=>({role:m.role,zone:2,source:'历史对话'}));
    turn.report.preview={messages:structuredClone(data.messages)};
    turn.report.lcp={stable:true};
    x.snap.wire=new Uint8Array([1,2]);
    return {...x,page,input,source,marker,rules};
  }
  checkSession({assert,pairFixture,make,submission,worldText});
  {
    const field = '<input class="selected" id="zone" value="a   b" title=\'例子 style="padding: 4px"\' style="display:none">';
    const area = '<textarea>  第一行\n    第二行\n  </textarea>';
    const icon = '<i class="fa-solid fa-pen"></i>';
    const note = '<!--  保留注释\n    内容  -->';
    const display = '<meta name="viewport" content="width=device-width, initial-scale=1">\n    '+
      '<link rel="stylesheet" href="https://example.invalid/theme.css">';
    const insert = '<div class="box" style="padding: 4px;">\n        '+field+area+icon+note+'\n    </div>';
    const withFields = opening.replace('<style>',display+'<style>').replace('</form>',insert+'</form>');
    const x=make(); x.config.toolBody=false;
    x.ctx.chat[0].mes=x.ctx.chat[0].swipes[0]=x.page.content=x.draft.pins.get(x.page).text=withFields;
    x.attach();
    const page=x.data.messages.find(m=>m.role==='assistant').content;
    assert(page.includes('<div class="box">\n'+field+area+icon+note+'\n</div>'));
    assert(!page.includes('example.invalid') && !page.includes('viewport'));
    assert.equal(x.ctx.chat[0].mes,withFields);
    assert.equal(x.ctx.chat[1].mes,submission);
    const broken=make(); broken.config.toolBody=false;
    const malformed=withFields.replace('</textarea>','');
    broken.ctx.chat[0].mes=broken.ctx.chat[0].swipes[0]=broken.page.content=broken.draft.pins.get(broken.page).text=malformed;
    broken.attach();
    assert(broken.data.messages.find(m=>m.role==='assistant').content.includes(malformed.slice(malformed.indexOf('<div'),malformed.indexOf('</form>'))));
    const merged = make(), rows=merged.data.messages.map(msg=>({msg})), k=rows.findIndex(r=>r.msg===merged.page);
    merged.draft.mergedPage={msg:merged.page,text:merged.page.content};
    const report = {saved:0};
    channel.compactMerged(merged.ctx,rows,merged.draft,1,report);
    assert.equal(report.mergedForm,k);
    assert(!rows[k].msg.content.includes('<script>') && merged.page.content.includes('<script>'));
    assert.equal(rows[k+1].msg,merged.input);
    for(const change of ['different','stale','media']) {
      const y=make(), list=y.data.messages.map(msg=>({msg}));
      y.draft.mergedPage={msg:y.page,text:y.page.content};
      if(change==='different') y.ctx.chat[1].mes='其他输入';
      if(change==='stale') y.page.content+=' ';
      if(change==='media') y.ctx.chat[0].extra={media:[{}]};
      channel.compactMerged(y.ctx,list,y.draft,1,{saved:0});
      assert.equal(list[k].msg,y.page);
    }
  }
  // 精简无需工具、流式、PG 或世界书。除已核实的开场之外，每条消息均应保留原对象。
  for (const provider of ['custom','openai','makersuite','vertexai','openrouter','claude']) {
    for (const withBook of [true,false]) for(const stream of [true,false]){
      const x=make(1), {ctx,data,draft,turn,config,page,source}=x;
      Object.assign(data,{chat_completion_source:provider,model:'example-model',stream});
      turn.pgStream=false;
      config.toolBody=stream;
      if(!withBook) {
        data.messages.splice(data.messages.indexOf(source),1); draft.worlds=[];
        delete ctx.extensionPrompts.customDepthWI_0_1;
      }
      const original=data.messages, first=original.indexOf(page), saved=structuredClone(ctx.chat);
      x.attach();
      assert(turn.report.channel.form && !x.snap.toolBody && !data.tools && !data.tool_choice,provider);
      assert.equal(data.messages.length,original.length);
      assert(original.every((m,i)=>i===first || data.messages[i]===m));
      assert.equal(data.messages[first].role,'assistant');
      assert(!/<(?:style|script)>/.test(data.messages[first].content));
      assert(original[first].content.includes('<script>'));
      assert(!JSON.stringify(turn.report.preview).includes('蓝色'));
      assert.deepEqual(ctx.chat,saved);
    }
  }
  for(const gate of ['setting','capability']){
    const x=make();
    if(gate==='setting') x.ctx.chatCompletionSettings.function_calling=false;
    else x.ctx.canPerformToolCalls=()=>false;
    x.attach();
    assert(x.snap.toolBody && x.data.messages.some(m=>m.role==='tool'));
    assert(!JSON.stringify(x.data.messages).includes('<script>'));
    x.stream.abortController.abort();
  }
  for(const mutate of [x=>x.config.toolBody=false,
    x=>x.data.model='pg-gemini-4-hydrogen']){
    const x=make();mutate(x);x.attach();
    assert(x.turn.report.channel.form && !x.data.messages.some(m=>m.role==='tool'));
    assert(!JSON.stringify(x.data.messages).includes('<script>'));
    x.stream.abortController.abort();
  }
  for(const mutate of [x=>x.data.tools=[],x=>x.data.messages[0].content=[{type:'text',text:'测试'}],
    x=>x.draft.pins.delete(x.input), x=>x.turn.report.trusted=false, x=>x.turn.type='continue',
    x=>x.data.response_format={type:'json_object'}, x=>x.ctx.groupId=0,x=>x.config.toolForms=false,
    x=>x.ctx.chat[1].mes='只是问候',x=>x.input.content='手动发言',x=>x.turn.report.mode='lite']){
    const x=make();x.turn.pgStream=false;x.data.model='local';mutate(x);
    const orig=x.data.messages;x.attach();
    assert.equal(x.data.messages,orig,String(mutate));
    assert(!x.turn.report.channel.form);
  }
  console.log('表单原位精简覆盖 6 种连接、流式和非流式、有无世界书、关闭函数调用与原路回退。');
  for (const depthCount of [0,1,4]) for (const type of ['normal','swipe','regenerate']) {
    const x=make(depthCount), {data,draft,ctx,config,turn,stream}=x;
    turn.type=stream.type=type;
    if (type==='swipe') ctx.chat.push({mes:'已有回复',is_user:false});
    if (type==='regenerate') config.toolContext=true;
    const old=data.messages, before=structuredClone(old), chat=structuredClone(ctx.chat);
    x.attach();x.attach();
    assert.equal(turn.report.channel.form,true);
    assert.deepEqual(old,before);
    assert.deepEqual(ctx.chat,chat);
    assert.equal(data.tools.length,1);
    assert.equal(data.tool_choice,'required');
    assert.deepEqual(Object.keys(data.tools[0].function.parameters.properties),['game_content']);
    const rows=data.messages, index=2+depthCount;
    const [world,page,response]=rows.slice(index,index+3);
    const call=page.tool_calls[0], result=JSON.parse(response.content);
    assert.equal(rows.length,6+depthCount);
    for (const [i,m] of old.entries()) if(m.role==='system') assert.equal(rows[i],m);
    assert.equal(world,x.source);
    assert.equal(world.content,worldText);
    assert.equal(page.role,'assistant');assert.equal(response.role,'tool');
    assert.equal(call.function.name,'soliumbra_reply');
    assert.equal(response.tool_call_id,call.id);assert.equal(response.name,call.function.name);
    const body=JSON.parse(call.function.arguments).game_content;
    assert(body.includes('选一张桌子')&&!/<(?:style|script)\b/.test(body));
    assert.deepEqual(result,{role:'user',user_input:submission});
    assert.equal(submission,ctx.chat[1].mes);
    assert(!rows.some(m=>m.content===submission));
    assert.equal(rows.filter(m=>m.role==='tool'&&JSON.parse(m.content).user_input===submission).length,1);
    assert.equal(rows.filter(m=>m.content===worldText).length,1);
    assert(!JSON.stringify(rows).includes('request_menu'));
    assert(!JSON.stringify(rows).includes('thoughtSignature'));
    assert.equal(turn.report.metrics.tools,2);
    assert(turn.report.saved>4096);
    assert(!turn.report.lcp&&!x.snap.wire);
    assert.equal(turn.report.layout[index].source,'本轮世界书');
    assert.equal(turn.report.layout[index+2].source,'玩家提交');
    assert.deepEqual(turn.report.preview.messages.slice(0,index),before.slice(0,index));
    assert(!JSON.stringify(turn.report.preview).includes('蓝色'));
    assert(!JSON.stringify(turn.report.preview).includes('markers'));
    assert(!JSON.stringify(x.snap).includes('request_menu'));
    assert.equal(draft.pins.get(x.input).text,submission);
    stream.abortController.abort();
    assert(!Object.hasOwn(stream,'generate'));
  }
  // MVU 既可早于设置面板过滤开场，也可晚于它。两种顺序均不得修改原楼或玩家提交。
  for (const depth of [0,4]) {
    const x=make(depth), tail='\n\n<StatusPlaceHolderImpl/>';
    const saved=x.ctx.chat[0].mes+tail;
    x.ctx.chat[0].mes=x.ctx.chat[0].swipes[0]=saved;
    x.draft.pins.get(x.page).text=x.page.content+tail;
    x.page.content+='\n';
    const before=structuredClone(x.data.messages);
    x.attach();
    assert.equal(x.turn.report.channel.form,true,'MVU 去掉末尾占位后仍配对');
    assert.equal(x.ctx.chat[0].mes,saved);
    assert.equal(x.ctx.chat[0].swipes[0],saved);
    assert.deepEqual(x.data.messages.slice(0,2+depth),before.slice(0,2+depth));
    assert.equal(JSON.parse(x.data.messages[4+depth].content).user_input,submission);
    assert(!JSON.stringify(x.data.messages).includes('StatusPlaceHolderImpl'));
    x.stream.abortController.abort();
  }
  const changeInput=(x,msg)=>{
    x.input.content=x.ctx.chat[1].mes=x.draft.pins.get(x.input).text=msg;
  };
  const changePage=(x,msg)=>{
    x.page.content=x.ctx.chat[0].mes=x.ctx.chat[0].swipes[0]=x.draft.pins.get(x.page).text=msg;
  };
  const skip=[
    x=>x.config.toolForms=false,x=>x.config.clean='off',x=>x.turn.floor=0,x=>x.turn.floor=3,
    x=>x.draft.ambiguous=true,x=>x.draft.valid=false,x=>x.draft.pins.delete(x.input),
    x=>x.draft.pins.get(x.marker).id='thirdParty',x=>x.draft.pins.get(x.page).id='chatHistory-0',
    x=>x.draft.pins.get(x.page).role='user',x=>x.draft.pins.get(x.source).text='外部来源',
    x=>x.draft.pins.get(x.input).text='外部发言',x=>x.draft.packets=[{}],x=>x.draft.worlds=[],
    x=>x.ctx.extensionPrompts.customDepthWI_0_1.depth=1,
    x=>x.ctx.chat[0].is_system=true,x=>x.ctx.chat[0].is_user=true,x=>x.ctx.chat[0].swipe_id=1,
    x=>x.ctx.chat[1].extra={media:[{type:'image'}]},x=>x.ctx.chat[0].extra={media:[{type:'file'}]},
    x=>x.ctx.chat.push({mes:'别楼'}),x=>x.ctx.chat[1].mes='临时改字',x=>x.input.name='额外姓名',
    x=>x.source.name='其他插件',x=>x.page.meta=true,x=>x.page.content='新的内容',
    x=>x.data.messages.splice(1,0,{role:'assistant',content:'其他深度'}),
    x=>x.data.messages.splice(3,0,{role:'system',content:'不可挪动的规则'}),
    x=>x.ctx.chatCompletionSettings.openai_max_context=70000,
    x=>changeInput(x,'打开窗户。'), x=>changeInput(x,submission.slice(0,-10)+'取消'),
    x=>changeInput(x,submission.replace(cueA+ '\n'+cueB,'无关内容'.repeat(18))),
    x=>changeInput(x,submission.replace(ticks,'')),x=>changeInput(x,'无'.repeat(9000)),
    x=>changeInput(x,submission.replace('09','<script>危险</script>')),
    x=>changePage(x,'开场故事。\n'+opening),x=>changePage(x,opening+'\n这是故事。'),
    x=>changePage(x,opening+' '.repeat(180000)+'X'),
    x=>changePage(x,opening.replace('send_textarea','other')),
    x=>changePage(x,opening.replace('</body>','<script>other</script></body>')),
    x=>changePage(x,opening.replace('<script>','<script type="application/json">')),
    x=>changePage(x,opening.replace('</form>','')),x=>changePage(x,opening.replace('<input','<i')),
    x=>changePage(x,opening.replace('</html>','')),x=>changePage(x,opening.replace('<form','<% unfinished %><form')),
    x=>changePage(x,opening.replace('<form','<template></template><form')),
    x=>changePage(x,opening.replace('<form','<iframe></iframe><form')),
    x=>changePage(x,opening.replace('<form','<UpdateVariable>不删除</UpdateVariable><form')),
    x=>changePage(x,opening.replace('<form','<code>示例</code><form')),
    x=>changePage(x,opening.replace('<form','<img src="data:image/png;base64,QQ"><form')),
    x=>changePage(x,opening.replace('<style>','<style>'+'x'.repeat(257000))),
    x=>{x.page.content=x.page.content.replace('选一张桌子','已改写控件');x.draft.pins.get(x.page).text=x.page.content;},
    x=>Object.defineProperty(x.data,'messages',{writable:false}),
  ];
  const skipDepth=[
    x=>{x.draft.pins.get(x.page).text+='\n<StatusPlaceHolderImpl/>';x.page.content+='改动';},
    x=>{x.draft.pins.get(x.page).text=x.page.content.replace('<head>','<head>\n<StatusPlaceHolderImpl/>');},
    x=>{x.draft.pins.get(x.page).text+='\n<UpdateVariable>保留</UpdateVariable>';},
    x=>x.draft.pins.delete(x.marker),x=>x.draft.pins.get(x.marker).id='thirdParty',
    x=>x.draft.pins.get(x.marker).role='assistant',x=>x.marker.content='会话已改变',
    x=>x.draft.pins.delete(x.rules[1]),x=>x.draft.pins.get(x.rules[1]).role='user',
    x=>x.rules[1].content='已改写',x=>x.rules[1].name='其他插件',
    x=>x.draft.pins.get(x.rules[1]).id='chatHistory-9',
    x=>x.draft.pins.get(x.rules[2]).id='chatHistory-2',
    x=>x.draft.pins.get(x.page).id='chatHistory-1',
    x=>{x.draft.pins.get(x.input).id='chatHistory-7';x.draft.pins.get(x.source).id='chatHistory-8';},
    x=>{x.rules[1].role=x.draft.pins.get(x.rules[1]).role='user';},
    x=>{x.rules[1].role=x.draft.pins.get(x.rules[1]).role='assistant';},
  ];
  for(const [depthCount,cases] of [[0,skip],[4,skipDepth]]) for(const mutate of cases) {
    const x=make(depthCount);mutate(x);
    const old=x.data.messages,copy=structuredClone(old);
    x.attach();
    assert(!x.turn.report.channel.form,String(mutate));
    assert.equal(x.data.messages,old,String(mutate));
    assert.deepEqual(x.data.messages,copy);
    assert.equal(x.data.tools.length,1);assert.equal(x.data.tool_choice,'required');
    x.stream.abortController.abort();
  }
  for(const preview of [{messages:{}},{messages:[{role:'user',content:submission}]}]){
    const x=make();
    Object.assign(x.turn.report,{preview,layout:{}});
    x.attach();
    assert(x.turn.report.channel.form&&!x.turn.report.preview);
    x.stream.abortController.abort();
  }
  const x=make(),before=x.data.messages;
  const rejected=new Proxy(x.data,{defineProperty(t,k,v){
    Reflect.defineProperty(t,k,v);
    if(k==='messages'&&v.value!==before)throw Error('不可写');
    return true;
  }});
  channel.configure(x.ctx,rejected,x.turn,x.draft,x.config,x.snap);
  assert.equal(x.data.messages,before);assert(!x.turn.report.channel.form);
  assert(!('tools' in x.data)&&!('tool_choice' in x.data)&&!Object.hasOwn(x.stream,'generate'));
  console.log('开场前插入 0、1、4 条规则的表单配对、候选、重生成、预览隐私、写入回滚和',skip.length+skipDepth.length,'种保留原路的情况通过。');
}
