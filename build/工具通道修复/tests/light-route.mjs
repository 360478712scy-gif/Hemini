// 在项目根目录运行 node 工具通道修复/tests/light-route.mjs。只用合成消息和内存回包。
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const read = f => fs.readFileSync(new URL('../../'+f, import.meta.url), 'utf8');
const ctx = {
  mainApi:'openai', chatId:'demo', chat:[], ToolManager:{tools:[]}, canPerformToolCalls:()=>true,
  chatCompletionSettings:{function_calling:true, reasoning_effort:'high', openai_max_context:128000}
};
let owner;
const wire = {ready:true, hook:{take:(_url,_init,_send,t)=>{owner=t;}},  endpoint:'/api/backends/chat-completions/generate'};
const files = ['src/advanced.js','src/context.js','src/response.js','工具通道修复/channel.js',
  '工具通道修复/turn-history.js','工具通道修复/form-history.js','工具通道修复/session.js'];
// 1.2.14 同步回执有 3 个空白位置，原回执的 4 个位置已不适用。仍跑 36 次，并且校验每一份内容。
function expectedLayouts(original) {
  const parts = original.split(/(，| )/);
  assert.equal(parts.length, 7);
  const set = new Set();
  for (const a of [0,1,2,3]) for (const b of [0,1,2,3]) for (const c of [0,1,2,3]) {
    const slots = [a,b,c], count = slots.filter(Boolean).length;
    if (!count || count > 2 || (slots.includes(3) && count !== 1)) continue;
    set.add(parts.map((v,i) => {
      if (!(i%2)) return v;
      const n = slots[(i-1)/2];
      return n === 3 ? v.trim()+'\n' : v+' '.repeat(n);
    }).join(''));
  }
  assert.equal(set.size,21);
  return set;
}
let draw = 0;
const math = Object.assign(Object.create(Math), {random() {
  const target = draw++ % 36;
  return target === 0 ? 0 : (target - 0.5) / 35;
}});
const ch = vm.runInNewContext(files.map(read).join('\n')+';HeminiToolBody', {
  W:{Response,Headers,DOMException}, Math:math, heminiWire:wire, runtimeDisposed:false, adapter:{getST:()=>ctx}
});
class Stream {
  constructor(type) {
    Object.assign(this,{abortController:new AbortController(),type,messageId:-1,
      isStopped:false,isFinished:false,generator:this.nullStreamingGeneration});
  }
  generate(){}
  nullStreamingGeneration(){}
}
const input = '测试原句 "A:B"、a, b、空格  及\\n\n第二行。😀 <StatusPlaceHolderImpl/>';
const world = '测试资料 {"city": "甲, 乙"}\n  第二行';
async function send({stream=false,post='',prefix='',type='normal',lightRoute,routeLayout=0,withWorld=false,
    toolContext=false,toolSession=true,collision=false,mergeRetry=false}) {
  ctx.chat = [];
  ctx.extensionPrompts = {};
  ctx.streamingProcessor = new Stream(type);
  const user = {role:'user',content:input};
  const data = {type,stream,model:prefix+'pg-gemini-4-neon',chat_completion_source:'custom',
    custom_prompt_post_processing:post,reasoning_effort:'high',messages:[
      {role:'system',content:'<narrative_charter>合成测试，整理旅行计划</narrative_charter>'},
      {role:'user',content:'测试行程'},{role:'assistant',content:'合成回复段落。'.repeat(15)},user
    ]};
  const turn = {type,floor:3,report:{mode:'full',trusted:true,notes:[],metrics:{estimate:100}},
    scope:{chat:ctx.chat,key:'["demo",null,null]'},result:{upstream:'unknown'}};
  const draft = {valid:withWorld,mixed:false};
  if (withWorld) {
    ctx.chat[3] = {is_user:true,mes:input};
    ctx.extensionPrompts.customDepthWI_0_1 = {position:1,depth:0,role:1,value:world};
    const entry = {role:'user',content:world};
    data.messages.push(entry);
    draft.worlds = [{position:4,role:1,depth:0}];
    draft.pins = new Map([user,entry].map((m,i)=>[m,{id:'chatHistory-'+i,role:m.role,text:m.content}]));
  }
  if (collision) data.tools = [{type:'function',function:{name:'other'}}];
  const before = JSON.stringify(data);
  const packets = [];
  const controller = ctx.streamingProcessor.abortController;
  try {
    ch.configure(ctx,data,turn,draft,{toolBody:true,toolSession,lightRoute,routeLayout,toolContext,
      toolForms:true,forwardEffort:true,clean:'standard'},{});
    assert.equal(JSON.stringify(data),before);
    owner=null;
    await wire.hook.take(wire.endpoint,{body:before,signal:controller.signal},async (_,opts)=>{
      packets.push(JSON.parse(opts.body));
      if (mergeRetry && packets.length===1) return new Response(stream ? 'consecutive assistant messages' : JSON.stringify({error:{param:'messages',message:'consecutive assistant messages'}}),{status:400});
      return new Response('{}',{status:200});
    });
    if (collision || !toolSession || type==='quiet') {
      assert.equal(packets.length,0);
      return;
    }
    assert.ok(owner===turn,'发包时丢失本轮归属');
    assert.equal(packets.length,mergeRetry ? 2 : 1);
    const packet = packets[0], tail = packet.messages.at(-1);
    assert.equal(tail.tool_call_id,'hm_scene_turn');
    assert.equal(JSON.parse(tail.content).user_input,input);
    assert.equal(packet.tool_choice,'required');
    if (mergeRetry) {
      assert(packets[1].messages.length<packet.messages.length);
      assert(packets[1].messages.every((m,i,a)=>!m.tool_calls || ['user','tool'].includes(a[i-1]?.role)));
      assert.deepEqual(packets[1].messages.at(-1),tail);
      assert.deepEqual(packets[1].messages.slice(0,2),packet.messages.slice(0,2));
    }
    if (withWorld) {
      if (toolContext) assert(packet.messages.some(m=>m.tool_call_id==='hm_world_1' && m.content===world));
      else assert.equal(JSON.parse(tail.content).scene_updates,world);
    }
    return packet;
  } finally {
    controller.abort();
    ch.clear();
  }
}

// 先核对原始字节，再规范化自带引导句和状态说明的空白，核对其余字段。
function compare(on,off,changedHead,changedTail) {
  const [header, intro] = on.messages, tail = on.messages.at(-1);
  // 锁定已发布的 1.2.14 完整首条消息，所有线路只发送一份创作协议。
  assert.deepEqual(header,{role:'system',content:header.content});
  assert.equal(createHash('sha256').update(header.content).digest('hex'),'bb4905c7d52a45888b9489036105806a98fc7a3d13fc4274e94f6940206a989e');
  const protocol = header.content.split('\n\n').at(-1);
  assert(protocol.length && !on.messages.slice(1).some(m => m.content?.includes(protocol)));
  assert.equal(off.messages[1].content,'从 `hemini_scene` 取得初始资料，按设定接续当前场景。');
  assert.equal(intro.content !== off.messages[1].content,changedHead);
  assert.match(intro.content,/^从[ \n]`hemini_scene`[ \n]取得初始资料，\n?按设定接续当前场景。$/);
  intro.content = off.messages[1].content;
  const body = JSON.parse(tail.content), original = JSON.parse(off.messages.at(-1).content);
  assert.equal(body.status !== original.status,changedTail);
  body.status = body.status.replace(/，[ \n]+/g,'，').replace(/[ \n]+/g,' ');
  tail.content = JSON.stringify(body);
  assert.equal(JSON.stringify(on),JSON.stringify(off));
}
let total = 0;
for (const stream of [true,false]) for (const post of ['','merge_tools','semi_tools','strict_tools'])
for (const prefix of ['','假流式-','抗截断-']) for (const type of ['normal','swipe','regenerate']) {
  const settings = {stream,post,prefix,type};
  const off = await send({...settings,lightRoute:false});
  assert.deepEqual(await send(settings),off);
  const forms = new Set(), statusForms = new Set();
  for (let i=0;i<36;i++) {
    const on = await send({...settings,lightRoute:true});
    const obj = JSON.parse(on.messages.at(-1).content);
    statusForms.add(obj.status);
    forms.add(JSON.stringify(obj,Object.keys(obj).sort()));
    compare(on,off,false,true);
    total++;
  }
  assert.deepEqual(statusForms,expectedLayouts(JSON.parse(off.messages.at(-1).content).status));
  assert.equal(forms.size,statusForms.size);
  const layouts = new Set();
  for (let routeLayout=1;routeLayout<=7;routeLayout++) {
    const manual = await send({...settings,routeLayout});
    const both = await send({...settings,routeLayout,lightRoute:true});
    assert.deepEqual(manual.messages.slice(0,2),both.messages.slice(0,2));
    layouts.add(manual.messages[1].content);
    compare(manual,off,true,false);
    compare(both,off,true,true);
    total+=2;
  }
  assert.equal(layouts.size,7);
}
for (const toolContext of [true,false]) for (const stream of [true,false]) {
  const opts = {stream,toolContext,withWorld:true,post:'semi_tools',prefix:'抗截断-',mergeRetry:true};
  const off = await send({...opts,lightRoute:false}), on = await send({...opts,lightRoute:true,routeLayout:7});
  compare(on,off,true,true);
}
const previous = draw;
for (const settings of [{collision:true},{toolSession:false},{type:'quiet'}])
  await send({...settings,post:'semi_tools',lightRoute:true,routeLayout:4});
assert.equal(draw,previous);
console.log(total,'组发包对照通过，另测世界书、合并重传、插件工具、关闭分层与静默请求。');
