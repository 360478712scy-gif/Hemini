// 同时准备两轮主生成和一轮归档。全部用合成数据，没有真实接口或用户信息。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read=file=>fs.readFileSync(new URL('../../'+file,import.meta.url),'utf8');
const calls=[],ctx={chatId:'x',chat:[],mainApi:'openai',chatCompletionSettings:{}},cleanupFns=[];
const send=async (_,init)=>{
  const packet=JSON.parse(init.body);
  calls.push(packet);
  return Response.json({choices:[{message:{role:'assistant',tool_calls:[{type:'function',function:{
    name:'hemini_reply',arguments:'{"reply_text":"回包"}'}}]},finish_reason:'tool_calls'}]});
};
const W={fetch:send,Function,Headers,Response,DOMException};
const config={mode:'full',toolBody:true,toolSession:true,toolCoexist:true,requireBody:true};
const runtime={W,adapter:{getST:()=>ctx},externalProtocol:{getConfig:()=>config},cleanupFns,runtimeDisposed:false,TextEncoder,TextDecoder,URL};
const src=['src/advanced.js','src/context.js','src/response.js','src/reply-guard.js','工具通道修复/channel.js','src/summary-tools.js'].map(read).join('\n');
const {wire,ch,archive}=vm.runInNewContext(src+';({wire:heminiWire,ch:HeminiToolBody,archive:createArchiveTool(Error,e=>e,[])})',runtime);
function prepare(id,custom=true) {
  const include_body=JSON.stringify({temperature:.1,tool_choice:'none',tools:[],toolConfig:{functionCallingConfig:{mode:'NONE'},retrievalConfig:{region:'x'}}});
  const exclude_body=JSON.stringify(['tools','tool_choice','toolConfig.functionCallingConfig.mode','logprobs']);
  const data={model:'test',type:'normal',stream:false,messages:[{role:'system',content:id}],
    ...(custom?{chat_completion_source:'custom',custom_include_body:include_body,custom_exclude_body:exclude_body}
      :{chat_completion_source:'makersuite',additional_parameters:{include_body,exclude_body}})};
  const turn={scope:{chat:ctx.chat,key:'["x",null,null]'},report:{mode:'full',notes:[],trusted:false},type:'normal',result:{}};
  const before=JSON.stringify(data);
  ch.configure(ctx,data,turn,{},config,{});
  return async()=>{
    const res=await W.fetch(wire.endpoint,{body:JSON.stringify(data)});
    assert.equal(JSON.stringify(data),before);
    assert.equal((await res.json()).choices[0].message.content,'回包');
    assert.equal(turn.report.channel.path,'tool');
    const packet=calls.at(-1);
    assert.ok(packet.messages.find(m=>m.tool_call_id==='hm_scene_start')?.content.includes('\n'+id+'\n'));
    assert.equal(packet.messages.at(-1).tool_call_id,'hm_scene_turn');
    assert.ok(!Object.hasOwn(JSON.parse(packet.messages.at(-1).content),'user_input'));
    assert.equal(packet.tools[1].function.name,'hemini_scene');
    assert.equal(packet.tools[0].function.name,'hemini_reply');
    assert.equal(packet.tool_choice.function.name,'hemini_reply');
    assert.deepEqual(JSON.parse(custom?packet.custom_include_body:packet.additional_parameters.include_body),
      {temperature:.1,toolConfig:{retrievalConfig:{region:'x'}}});
    assert.deepEqual(JSON.parse(custom?packet.custom_exclude_body:packet.additional_parameters.exclude_body),['logprobs']);
  };
}
const first=prepare('first'), second=prepare('second',false);
const base={chat_completion_source:'custom',type:'quiet',custom_exclude_body:'["tools","tool_choice","logprobs"]'};
const sent=[];
const unsupported=Object.assign(Error('unsupported tool_choice'),{kind:'unsupportedTool'});
await archive.request(base,'chat',null,async payload=>{
  sent.push(payload);
  if (sent.length===1) throw unsupported;
  return {ok:true};
});
assert.equal(sent.length,2);
for (const payload of sent) {
  assert.equal(payload.tools.length,1);
  assert.equal(payload.tools[0].function.name,'hemini_archive');
  assert.deepEqual(JSON.parse(payload.custom_exclude_body),['logprobs']);
}
assert.equal(sent[0].tool_choice,'required');
assert.equal(sent[1].tool_choice.function.name,'hemini_archive');
assert.equal(base.custom_exclude_body,'["tools","tool_choice","logprobs"]');
await second();await first();
let attempts=0;
await assert.rejects(archive.request(base,'chat',null,async p=>{
  assert.equal(p.tools[0].function.name,'hemini_archive'); attempts++;throw unsupported;
}),/unsupported/);
assert.equal(attempts,2);
let blocked=0;
await assert.rejects(archive.request(base,'chat',null,async()=>{blocked++;throw Object.assign(Error('blocked'),{kind:'blocked'});}),/blocked/);
assert.equal(blocked,1);
const later=()=>prepare('reconnected');
W.fetch=send;
await later()();
assert.equal(calls.length,3);
// 从最终发包检查共用工具时的手选强度，附加参数和排除项优先。
for (const [choice,inc,exc,want] of [
 ['low','','','reasoning_effort: low'],['min','','','reasoning_effort: minimal'],
 ['low','{"top_k":11}','','{"top_k":11,"reasoning_effort":"low"}'],
 ['low','[{"top_k":1}]','["temperature"]','[{"top_k":1},{"reasoning_effort":"low"}]'],
 ['auto','{"top_k":11}','','{"top_k":11}'],['low','','reasoning_effort',''],
 ['low','{"reasoning_effort":"high"}','','{"reasoning_effort":"high"}'],
 ['low','{"thinking":{"budget":3}}','','{"thinking":{"budget":3}}'],
 ['low','[{"reasoning":{"effort":"high"}}]','','[{"reasoning":{"effort":"high"}}]'],
 ['low','{oops','','{oops'],
]) {
  const data={type:'normal',model:'假流式-pg-gemini-4-neon',stream:false,chat_completion_source:'custom',
    messages:[{role:'system',content:'合成'}],reasoning_effort:choice==='min'?'low':choice,
    tools:[{type:'function',function:{name:'mvu_VariableUpdate',parameters:{type:'object',properties:{}}}}],
    custom_include_body:inc,custom_exclude_body:exc};
  const turn={scope:{chat:ctx.chat,key:'["x",null,null]'},report:{mode:'full',notes:[],trusted:false},type:'normal',result:{}};
  const before=JSON.stringify(data);
  ctx.chatCompletionSettings.reasoning_effort=choice;
  ch.configure(ctx,data,turn,{},{...config,forwardEffort:true},{});
  await W.fetch(wire.endpoint,{body:before});
  const req=calls.at(-1);
  assert.equal(req.custom_include_body,want);
  assert.equal(req.custom_exclude_body,exc);
  assert.equal(JSON.stringify(data),before);
  assert.deepEqual(req.tools.map(t=>t.function.name),['mvu_VariableUpdate','hemini_reply','hemini_scene']);
}
// 只有刚执行完的整组工具调用及其回执才能标记为插件续轮。旧记录与插件注册本身都不算。
{
  const ask = {role:'assistant',tool_calls:['weather','clock'].map((name,i)=>({
    id:'receipt'+i,type:'function',function:{name,arguments:'{}'}}))};
  const replies = ask.tool_calls.map(c=>({role:'tool',tool_call_id:c.id,content:'测试结果'}));
  const receipts = ask.tool_calls.map(c=>({id:c.id,name:c.function.name}));
  const full = [ask,...replies];
  for (const [batch,messages,expected] of [
    [{ticket:3,calls:receipts},[...full,{role:'system',content:'尾注'}],true],
    [{ticket:3,calls:receipts},[ask,...replies.slice().reverse()],true],
    [undefined,full,false],[{ticket:2,calls:receipts},full,false],
    [{ticket:3,calls:receipts},[...full,{role:'user',content:'下一轮'}],false],
    [{ticket:3,calls:receipts},[ask,replies[0]],false],
    [{ticket:3,calls:receipts},[ask,replies[0],replies[0]],false],
    [{ticket:3,calls:[receipts[0],{...receipts[1],name:'other'}]},full,false],
  ]) {
    const turn={ticket:3,type:'normal',scope:{chat:ctx.chat,key:'["x",null,null]',pluginBatch:batch},
      result:{},report:{mode:'full',notes:[],trusted:false}};
    const data={model:'test',type:'normal',stream:false,chat_completion_source:'custom',
      messages:[{role:'user',content:'测试'},...messages],
      tools:receipts.map(({name})=>({type:'function',function:{name,parameters:{type:'object'}}}))};
    const before=JSON.stringify(data);
    ch.configure(ctx,data,turn,{},config,{});
    await W.fetch(wire.endpoint,{body:before});
    assert.equal(turn.pluginFollowup,expected);
    assert.equal(JSON.stringify(data),before);
  }
}
for (const clean of cleanupFns) clean();
console.log('并发发包、连接附加参数、归档工具参数切换、重挂验证通过');
