// 仅模拟请求对象和宿主重新挂接，不访问服务，也不读取用户的输入。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const read=p=>readFileSync(new URL('../../'+p,import.meta.url),'utf8');
const src=['src/advanced.js','src/context.js','src/response.js','src/reply-guard.js',
  '工具通道修复/channel.js','工具通道修复/turn-history.js','工具通道修复/form-history.js','工具通道修复/session.js'].map(read).join('\n');
class Stream {
  constructor() {
    Object.assign(this,{abortController:new AbortController(),type:'normal',messageId:-1,isStopped:false,isFinished:false,
      generator:this.nullStreamingGeneration});
  }
  async *nullStreamingGeneration(){}
  async generate(){let frame;for await(frame of this.generator()){}return frame;}
}
const ext=()=>({type:'function',function:{name:'weather',parameters:{type:'object',properties:{city:{type:'string'}}}}});
const own='soliumbra_reply', reply={role:'assistant',content:null,tool_calls:[{type:'function',index:0,id:'test',function:{name:own,arguments:'{"game_content":"到站"}'}}]};
const packets=[],cleanupFns=[],ctx={chatId:'x',chat:[],mainApi:'openai',ToolManager:{tools:[]},
  canPerformToolCalls:()=>true,chatCompletionSettings:{function_calling:true}};
const raw=async(_,init)=>{
  packets.push(JSON.parse(init.body));
  return Response.json({choices:[{message:reply,finish_reason:'tool_calls'}]});
};
const W={fetch:raw,Function,Response,Headers,DOMException,__TAURITAVERN__:{},__TAURITAVERN_HOST__:{}};
const {wire,ch}=vm.runInNewContext(src+';({wire:heminiWire,ch:HeminiToolBody})',
  {W,adapter:{getST:()=>ctx},runtimeDisposed:false,cleanupFns,TextDecoder,TextEncoder,URL,console});
const fixture=(stream,extra={},shared=false)=>{
  const proc=ctx.streamingProcessor=new Stream();
  const data={type:'normal',stream,model:'假流式-pg-gemini-4-neon',chat_completion_source:'custom',messages:[
    {role:'system',content:'<narrative_charter>合成测试</narrative_charter>'},{role:'user',content:'列车'}],...extra};
  const turn={type:'normal',floor:1,report:{mode:'full',trusted:true,notes:[]},
    scope:{chat:ctx.chat,key:'["x",null,null]'},result:{upstream:'unknown'}};
  const before=JSON.stringify(data);
  ch.configure(ctx,data,turn,{valid:true},{toolBody:true,toolSession:true,toolCoexist:shared},{});
  assert.equal(JSON.stringify(data),before);
  return {proc,turn,data,c:turn.report.channel, send:(signal=proc.abortController.signal)=>
    W.fetch(wire.endpoint,{body:JSON.stringify(data),signal})};
};
const canHandleRequest=()=>true,routedResponse=raw;
function reapply(){return async function patchedFetch(a,b){if(canHandleRequest(a))return routedResponse(a,b)};}
let latest;
for(const stream of [false,true,false,true]){
  const superseded=W.fetch;
  W.fetch=latest=reapply();
  const {c,proc,send}=fixture(stream);
  assert(c.sent===false && !c.compat);
  const once=W.fetch;wire.reconnectTauri();assert.equal(W.fetch,once);
  const n=packets.length;
  if(stream){
    await send(new AbortController().signal);
    assert.equal(c.sent,false);
    assert(!packets.at(-1).tools);
  }
  const r=await send();
  assert.equal(packets.length,n+1+Number(stream));
  assert.deepEqual(packets.at(-1).tools.map(t=>t.function.name),[own,'context']);
  assert(c.sent && c.compat);
  if(stream) {
    proc.generator=async function*(){yield {text:'',toolCalls:[reply.tool_calls]};};
    assert.equal((await proc.generate()).text,'到站');
  } else assert.equal((await r.json()).choices[0].message.content,'到站');
  assert.equal(c.path,'tool');
  assert.notEqual(W.fetch,superseded);
}
{
  const {data,c,send,proc}=fixture(true,{tools:[ext()],tool_choice:'auto',reasoning_effort:'auto'},true);
  data.temperature=.2;await send();
  const packet=packets.at(-1);
  assert.equal(packet.temperature,.2);
  assert.equal(packet.reasoning_effort,'auto');
  assert.equal(packet.tool_choice,'required');
  assert.deepEqual(packet.tools[0],ext());
  assert.deepEqual(packet.tools.map(t=>t.function.name),['weather',own,'context']);
  assert.deepEqual(packet.toolConfig.functionCallingConfig,{mode:'ANY',allowedFunctionNames:['weather',own]});
  data.tools[0].function.name='changed_after_dispatch';
  proc.generator=async function*(){yield {text:'',toolCalls:[reply.tool_calls]};};
  assert.equal((await proc.generate()).text,'到站');
  assert(c.sent && c.shared && c.path==='tool');
}
for(const extra of [{tools:[],tool_choice:'auto'},{tools:[ext()],tool_choice:'auto'}]){
  const {data,c,send}=fixture(false,extra,true);
  data.tools.push(ext());await send();
  assert.deepEqual(packets.at(-1),data);
  assert(c.path==='direct' && !c.sent && !c.compat && !c.incomplete);
}
for(const custom_api_format of ['gemini_interactions','gemini_generate_content','claude_messages']){
  const {c}=fixture(false,{tools:[ext()],custom_api_format},true);
  assert(c.path==='direct' && c.reason.includes('原生工具'));
}
ctx.canPerformToolCalls=()=>false;
ctx.chatCompletionSettings.function_calling=false;
for(const stream of [true,false]) for(const chat_completion_source of ['custom','openai','makersuite','vertexai','claude','openrouter']){
  const {c,send,proc}=fixture(stream,{model:'market/anko的/gemini-4-helium',chat_completion_source,
    custom_prompt_post_processing:'semi',custom_url:'https://casino.soliumbra.com/api/relay/market/v1'});
  await send();
  const p=packets.at(-1);
  assert(c.sent && c.compat);
  assert.deepEqual(p.tools.map(t=>t.function.name),[own,'context']);
  assert.deepEqual(p.tool_choice,chat_completion_source==='claude'?'any':{type:'function',function:{name:own}});
  assert.equal(p.custom_prompt_post_processing,'semi_tools');
  if(['custom','makersuite','vertexai'].includes(chat_completion_source))
    assert.deepEqual(p.toolConfig.functionCallingConfig,{mode:'ANY',allowedFunctionNames:[own]});
  else assert.equal(p.toolConfig,undefined);
  proc.abortController.abort();
}
// 模拟宿主因连接能力而忽略工具帧。只允许本轮消费未解析的增量，不能改变全局工具列表。
{
  class ToolManager { static tools=[]; static parseToolCalls(calls, parsed) {} }
  const original=ToolManager.parseToolCalls;
  ctx.ToolManager=ToolManager;
  const args=reply.tool_calls[0].function.arguments;
  const delta=(part,first)=>({choices:[{index:0,delta:{tool_calls:[
    {index:0,...(first?{id:'a'}:{}),function:{...(first?{name:own}:{}),arguments:part}}
  ]}}]});
  const inputs=[
    [delta(args.slice(0,9),true),delta(args.slice(9),false)],
    [{index:1,content_block:{type:'tool_use',name:own,id:'a',input:{}}},
      ...[args.slice(0,7),args.slice(7)].map(partial_json=>({index:1,delta:{type:'input_json_delta',partial_json}}))],
    [{candidates:[{content:{parts:[{functionCall:{name:own,args:JSON.parse(args)}}]}}]}]
  ];
  for(const frames of inputs){
    const {proc,c,send}=fixture(true);
    await send();
    const calls=[];
    proc.generator=async function*(){
      for(const frame of [...frames,{choices:[{index:0,finish_reason:'tool_calls',delta:{}}]}]){
        ToolManager.parseToolCalls(calls,frame);
        ToolManager.parseToolCalls([],delta('不属于本轮',true));
        yield {text:'',toolCalls:calls};
      }
    };
    assert.equal((await proc.generate()).text,'到站');
    assert.equal(c.path,'tool');
    assert.deepEqual(calls,[]);
    assert.equal(ToolManager.parseToolCalls,original);
    assert.equal(ctx.chatCompletionSettings.function_calling,false);
  }
}
for(const stream of [true,false]){
  W.fetch=raw;
  const {c,turn,send,proc}=fixture(stream);
  assert.equal(W.fetch,raw);await send();assert(!packets.at(-1).tools);
  if(stream) await proc.generate();
  else ch.missed(turn);
  assert(c.path==='direct' && !c.sent && !c.compat && !c.incomplete && !turn.result.failed);
}
for(const clean of cleanupFns) clean();
assert.equal(W.fetch,raw);
console.log('TT 重挂、独立取消信号、发包前后插件修改、共用工具、原生格式与未接管诊断通过。');
