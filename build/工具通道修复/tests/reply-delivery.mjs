// 仅合成回包，不联网。覆盖流式入口在回包后被覆盖、单次读取、工具执行前恢复和旧存档。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const src=['src/advanced.js','src/context.js','src/response.js','src/reply-guard.js',
  '工具通道修复/channel.js','工具通道修复/turn-history.js','工具通道修复/form-history.js','工具通道修复/session.js'].map(read).join('\n');
const own='hemini_reply';
const fn=(name,id,body)=>({type:'function',id,function:{name,arguments:JSON.stringify({reply_text:body})}});
const reply=fn(own,'train','列车到站。'), peer=fn('weather','rain','天气');
const envelope=(arr=[reply])=>({choices:[{index:0,message:{role:'assistant',content:null,tool_calls:arr},finish_reason:'tool_calls'}]});
class Processor {
  constructor(){Object.assign(this,{type:'normal',messageId:-1,isStopped:false,isFinished:false,
    generator:this.nullStreamingGeneration,abortController:new AbortController()});}
  async *nullStreamingGeneration(){}
  async generate(){let frame;for await(frame of this.generator()){}return frame;}
}
function setup(stream=false,{single=false,history=[],chat=[],packet=envelope(),type='normal',extra={}}={}) {
  const requests=[],saved=[],invocations=[],cleanupFns=[];
  const proc=new Processor();proc.type=type;
  class ToolManager {
    static tools=[];
    static async invokeFunctionTools(raw){invocations.push(raw);return {invocations:['weather'],stealthCalls:[]};}
  }
  const original=ToolManager.invokeFunctionTools;
  const ctx={chatId:'x',chat,mainApi:'openai',ToolManager,streamingProcessor:proc,chatCompletionSettings:{function_calling:true},
    saveReply:async x=>saved.push(x),saveChat:async()=>{}};
  const W={Function,Response,Headers,DOMException,TextEncoder,TextDecoder,TransformStream,fetch:async(input,init)=>{
    requests.push(JSON.parse(init?.body ?? await input.text()));
    const r=Response.json(packet);
    if(single)r.clone=()=>{throw new Error('single read')};
    return r;
  }};
  const {ch,wire}=vm.runInNewContext(src+';({ch:HeminiToolBody,wire:heminiWire})',
    {W,adapter:{getST:()=>ctx},runtimeDisposed:false,cleanupFns,TextEncoder,TextDecoder,TransformStream,URL,console});
  const data={type,stream,model:'fixture',chat_completion_source:'custom',messages:[
    {role:'system',content:'车站'},...history,{role:'user',content:'合成输入'}],...extra};
  const turn={scope:{chat,key:'["x",null,null]'},floor:0,type,report:{mode:'full',notes:[],trusted:true},result:{}};
  const before=JSON.stringify({data,chat});
  ch.configure(ctx,data,turn,{valid:true},{mode:'full',toolBody:true,requireBody:true},{});
  const send=async()=>{
    const r=await W.fetch(wire.endpoint,{body:JSON.stringify(data),signal:proc.abortController.signal});
    assert.equal(requests.length,1);
    assert.equal(requests[0].tools.filter(t=>t.function.name===own).length,1);
    assert.equal(JSON.stringify({data,chat}),before);
    return r;
  };
  function end(){
    ch.clear(turn);
    for(const clean of cleanupFns)clean();
    assert.equal(ToolManager.invokeFunctionTools,original);
  }
  return {ctx,proc,send,W,wire,data,requests,saved,invocations,end,turn,ToolManager,original};
}
for (const shape of ['request','indent','wrappedStream','sampling','changed','passthrough','cancel','alternate']) {
  const x=setup(shape==='wrappedStream');
  const {W,requests,wire,data,proc,ToolManager,turn}=x;
  if (shape==='alternate') {
    // 扩展自行收发，酒馆得到的是本轮工具结果，未经过预设 fetch。
    const result=await ToolManager.invokeFunctionTools(envelope(),{});
    assert.equal(result.stealthCalls[0],own);
    assert.equal(x.saved[0].getMessage,'列车到站。');
    assert.equal(requests.length,0);
    x.end(); continue;
  }
  const signal=proc.abortController.signal;
  const body=JSON.stringify(shape==='changed'?{...data,model:'another'}:shape==='sampling'?{...data,temperature:0.42}:data,null,2);
  const url='http://localhost'+wire.endpoint+(shape==='passthrough'?'/other':'');
  const request=new Request(url,{signal,method:'POST',body});
  if (shape==='cancel')proc.abortController.abort();
  const sent=shape==='indent'?W.fetch(url,{body,signal}):W.fetch(request);
  if (shape==='cancel'){
    await assert.rejects(sent,e=>e.name==='AbortError');
    assert.equal(requests.length,0);
  }else{
    const response=await sent;
    assert.equal(requests.length,1);
    if (shape==='changed'||shape==='passthrough'){
      assert.deepEqual(requests[0],JSON.parse(body));
      assert.equal(turn.report.channel.sent,false);
    }else{
      assert.ok(requests[0].tools.some(t=>t.function.name===own));
      assert.equal(turn.report.channel.sent,true);
      if(shape==='sampling')assert.equal(requests[0].temperature,0.42);
      if(!data.stream)assert.equal((await response.json()).choices[0].message.content,'列车到站。');
    }
  }
  x.end();
}
for(const mode of ['normal','late','otherReader','wrap','both','abort']){
  const {proc,send,end,turn,ToolManager,original}=setup(true);
  await send();
  if(mode==='abort'){
    proc.abortController.abort();
    assert.equal(proc.generate,Processor.prototype.generate);
    assert.equal(proc.generator,proc.nullStreamingGeneration);
    assert.equal(ToolManager.invokeFunctionTools,original);end();continue;
  }
  if(mode==='late'||mode==='both')proc.generate=Processor.prototype.generate;
  if(mode==='wrap'){const saved=proc.generate;proc.generate=function(){return saved.call(this)}}
  if(mode==='otherReader'||mode==='both')Object.defineProperty(proc,'generator',{value:proc.nullStreamingGeneration,writable:true,configurable:true});
  const raw=async function*(){yield {text:'',toolCalls:[[reply]]};};
  proc.generator=raw;
  const frame=await proc.generate();
  if(mode==='both'){
    proc.toolCalls=frame.toolCalls;
    const delivered=await ToolManager.invokeFunctionTools(proc.toolCalls,{});
    assert.equal(delivered.stealthCalls[0],own);
    assert.ok(turn.report.channel.restored);
  } else {
    assert.equal(frame.text,'列车到站。');assert.equal(frame.toolCalls.length,0);
    assert.equal(proc.generator,raw);
  }
  assert.equal(turn.report.channel.path,'tool');end();
}
for(const packet of [envelope(),envelope([reply,peer]),{choices:[{message:{content:'直达'}}]},{error:'service'}]){
  const {send,end}=setup(false,{single:true,packet});
  const j=await (await send()).json();
  if(packet.choices?.[0]?.message?.tool_calls){
    assert.equal(j.choices[0].message.content,'列车到站。');
    assert.deepEqual(j.choices[0].message.tool_calls??[],packet.choices[0].message.tool_calls.slice(1));
  }else assert.deepEqual(j,packet);
  end();
}
for(const mode of ['unpacked','duplicate','preface','external','mixed','aborted','otherChat','registered','swipe']){
  const chat=[{is_user:true,mes:'车站'}];
  if(mode==='swipe')chat.push({is_user:false,mes:'...',swipe_id:1,swipes:['上一版','...']});
  const x=setup(false,{chat,type:mode==='swipe'?'swipe':'normal'});
  await x.send();
  const input=envelope(mode==='duplicate'?[reply,reply]:mode==='mixed'?[reply,peer]:mode==='external'?[peer]:[reply]);
  if(mode==='preface')chat.push({is_user:false,mes:'站台上。'});
  if(mode==='otherChat')x.ctx.chat=[];
  if(mode==='registered')x.ToolManager.tools=[{name:own}];
  if(mode==='aborted')x.proc.abortController.abort();
  const copy=JSON.stringify(input);
  const r=await x.ToolManager.invokeFunctionTools(input,{});
  assert.equal(JSON.stringify(input),copy);
  if(['aborted','otherChat','registered','external'].includes(mode)) {
    assert.equal(x.saved.length,0,mode);assert.equal(x.invocations[0],input);
  } else {
    assert.equal(x.saved.length,1);
    assert.equal(x.saved[0].getMessage,mode==='preface'?'站台上。\n列车到站。':'列车到站。');
    if(mode==='swipe'){
      // 模拟 ST 1.19 写入时 swipe 新建一个候选，appendFinal 替换当前候选。
      const last=chat.at(-1),save=x.saved[0];
      if(save.type==='swipe')last.swipes.length++;
      last.swipes[last.swipe_id]=save.getMessage;
      assert.equal(save.type,'appendFinal');
      assert.deepEqual(last.swipes,['上一版','列车到站。']);
    }
    if(mode==='mixed')assert.deepEqual(Array.from(x.invocations[0].choices[0].message.tool_calls),[peer]);
    else {assert.equal(x.invocations.length,0);assert.equal(r.stealthCalls[0],own);}
    assert.equal(x.ToolManager.invokeFunctionTools,x.original);
  }
  x.end();
}
{
  const failure='Error: No tool with the name "hemini_reply" has been registered.';
  const failed=(id,body)=>[{role:'assistant',tool_calls:[fn(own,id,body)]},{role:'tool',tool_call_id:id,content:failure}];
  const history=[{role:'user',content:'甲'},...failed('h1','草稿1'),{role:'assistant',content:'已采用的回复'},
    {role:'user',content:'乙'},...failed('h2','草稿2'),...failed('h2','草稿2'),...failed('h3','最后一稿'),
    {role:'assistant',tool_calls:[peer]},{role:'tool',tool_call_id:'rain',content:'小雨'}];
  const chat=['h1','h2','h3'].map(id=>({is_system:true,extra:{tool_invocations:[{id,name:own,error:true,result:failure}]}}));
  const x=setup(false,{history,chat});
  await x.send();
  const s=JSON.stringify(x.requests[0].messages);
  assert.ok(!s.includes('草稿')&&!s.includes('has been registered'));
  assert.ok(s.includes('已采用的回复')&&s.includes('小雨'));
  assert.equal(s.split('最后一稿').length,2);x.end();
  const clock='<clock>12:00</clock>';
  for (const [content,later,restore] of [[' ',false,true],['\n',false,true],[clock,false,true],[clock,true,false],['已有正文',false,false]]) {
    const pair=failed('h1','漏在工具里的正文');
    pair[0].content=content;
    const past=[{role:'user',content:'出发'},...pair];
    if (later) past.push({role:'assistant',content:'最新定稿'});
    const before=JSON.stringify(past), run=setup(false,{history:past,chat});
    await run.send();
    const sent=JSON.stringify(run.requests[0].messages);
    assert.equal(sent.split('漏在工具里的正文').length,restore?2:1);
    if (content===clock) assert(sent.includes(clock));
    if (later) assert(sent.includes('最新定稿'));
    if (content==='已有正文') assert(sent.includes(content));
    assert.equal(JSON.stringify(past),before);
    run.end();
  }
}
console.log('本轮工具交付、临时入口释放、插件共存与旧存档回归通过。');

// 非工具合并会抹掉回执编号，工具别名必须也用于合成的两条提示。用户提供的原文不做同名替换。
for (const [post,final] of [['single','strict_tools'],['claude','merge_tools'],['merge','merge_tools'],
  ['strict','strict_tools'],['semi','semi_tools'],['semi_tools','semi_tools'],['',''],['unknown','unknown']]) {
  const x=setup(false,{extra:{custom_prompt_post_processing:post}});
  await x.send();
  const q=x.requests[0];
  assert.equal(q.custom_prompt_post_processing,final);
  assert.equal(q.messages.filter(m=>m.role==='tool' && m.tool_call_id).length,2);
  x.end();
}
const fixtureTool=name=>({type:'function',function:{name,description:'station lookup',parameters:{type:'object',properties:{}}}});
for(const via of ['plugin','connection','both']) {
  const fromPlugin=via!=='connection', fromConnection=via!=='plugin';
  const extra={tools:fromPlugin?[fixtureTool('hemini_scene')]:[],
    custom_include_body:fromConnection?JSON.stringify({tools:[fixtureTool(fromPlugin?'hemini_scene_1':'hemini_scene')],seed:78}):''};
  const x=setup(false,{extra,history:[{role:'system',content:'原文保留 `hemini_scene`。'}]});
  await x.send();
  const q=x.requests[0], expected=via==='both'?'hemini_scene_2':'hemini_scene_1';
  assert.deepEqual(q.tools.filter(t=>t.function.description==='station lookup').map(t=>t.function.name),
    via==='both'?['hemini_scene_1','hemini_scene']:['hemini_scene']);
  assert.equal(q.tools.filter(t=>t.function.name===expected).length,1);
  assert.equal(q.messages.filter(m=>m.role==='tool'&&m.content.includes('原文保留 `hemini_scene`。')).length,1);
  assert.equal(q.messages.filter(m=>m.role!=='tool'&&m.content?.includes('`'+expected+'`')).length,3);
  assert.equal(q.messages.flatMap(m=>m.tool_calls||[]).filter(t=>t.function.name===expected).length,2);
  if(fromConnection)assert.equal(JSON.parse(q.custom_include_body).seed,78);
  x.end();
}
console.log('场景设定工具的同名避让与保留回执配对通过。');
