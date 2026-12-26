// 无联网、无酒馆数据。使用合成回执驱动真实的认领、判定、重试合并及诊断显示。
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const load = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const handlers = {}, timers = new Set();
const ctx = {
  eventTypes:Object.fromEntries(['GENERATION_STARTED','GENERATION_ENDED','GENERATION_STOPPED','CHAT_CHANGED'].map(k=>[k,k])),
  eventSource:{ on:(key, fn)=>{ handlers[key]=fn; }, off(){} },
};
const src = [
  load('src/response.js'), load('工具通道修复/channel.js'),
  load('src/error-log.js').replace('return { start, claim,', 'return { finalize, begin, settle, current:()=>main, start, claim,')
    .replace('await write(c);', 'return;'),
  load('src/protocol-ui.js').replace('return { connect: a', 'return { delivery, connect: a'),
  '({ log:heminiErrorLog, ui:createProtocolUI(), wire:heminiWire })'
].join('\n');
const {log, ui, wire} = vm.runInNewContext(src,{
  adapter:{ getST:()=>ctx }, D:{}, W:{}, heminiWire:{ready:true,endpoint:'/generate',hook:{}},
  cleanupFns:[], runtimeDisposed:false, notifyPanelRefresh(){}, TextDecoder,
  setTimeout: fn=>{timers.add(fn);return fn;}, clearTimeout:fn=>timers.delete(fn),
  esc:s=>String(s).replace(/[<>]/g,''),
});
const plain = (finish='stop', content='她推开门，把刚买的花递给他。') =>
  ({ model:'fixture-neon',provider:'渠道A', choices:[{message:{content},finish_reason:finish}] });
const reply = (name='soliumbra_reply', args=JSON.stringify({game_content:'一条合成回复。'})) =>
  ({ modelVersion:'fixture-h',provider_name:'渠道B',
    choices:[{message:{tool_calls:[{function:{name,arguments:args}}]},finish_reason:'tool_calls'}] });
let id = 0;
function begin(type='normal') {
  handlers.GENERATION_STARTED(type);
  const t = {type, report:{id:++id}, at:Date.now(),result:{ended:true}};
  log.claim(t,{type,stream:false});
  return t;
}
function feed(input, options={}) {
  const c=log.current(); c.open++;
  log.settle({ status:200, owner:c, at:Date.now(), end:Date.now(), data:{model:'pg-gemini-4-neon'},
    raw:typeof input==='string'?input:JSON.stringify(input), ...options });
}
async function end(t) {
  log.turn(t);
  handlers.GENERATION_ENDED();
  await log.finalize(log.current());
  return log.stats(t.report.id);
}
let refreshed=0;
log.onDelivery(()=>{ refreshed++; });
let t=begin(), settled;
feed(plain('content_filter'),{ mark:{settle:x=>{settled=x;}} });
feed(reply(),{label:'retry'});
let state=await end(t);
assert.equal(settled.kind,'blocked');
assert.equal(state.row.count,2);
assert.equal(state.row.first,'blocked');
assert.equal(state.row.last,'ok');
assert.equal(state.row.start.provider,'渠道A');
assert.equal(state.row.end.model,'fixture-h');
assert.equal(state.counts.requests,2);
assert.equal(state.counts.final,1);
assert(!/合成回复|推开门|game_content/.test(JSON.stringify(state)));
const html=ui.delivery(t.report);
for (const x of ['1 / 1','首次 · 服务商拦截','最终 · 收到正文','渠道A → 渠道B','fixture-neon → fixture-h']) assert(html.includes(x),x);
await end(t); assert.equal(log.stats().counts.total,1,'重复结算不累加');
assert(refreshed>0);

const source={};
t=begin();t.retrySource=source;
feed(plain('stop','抱歉，我无法继续生成这段内容。'));
assert.equal((await end(t)).row.first,'refusal');
t=begin('swipe');t.retrySource=source;
feed(reply());
state=await end(t);
assert.equal(state.counts.total,2);
assert.equal(state.counts.refusal,1);
assert.equal(state.row.count,2);
assert.equal(state.row.first,'refusal');
assert.equal(state.row.last,'ok');

for (const [response,want,options] of [
 [plain('length'),'length'], [reply('context'),'tool'], [reply('soliumbra_reply','{"game_content":"半'),'tool'],
 [plain(null),'unknown'], [plain('stop',''),'empty'], [{error:{message:'probe'}},'service'],
 [plain(),'http',{status:400}], [{promptFeedback:{blockReason:'SAFETY'}},'blocked'],
 ['data: '+JSON.stringify(plain(null))+'\n\n','cut'],
 ['data: '+JSON.stringify(plain())+'\n\ndata: [DONE]\n\n','ok'],
]) {
 t=begin();feed(response,options);state=await end(t);assert.equal(state.row.first,want);
}
assert.equal(state.counts.total,12);
assert.equal(state.counts.ok,1);
assert.equal(state.counts.errors,4);
assert.equal(state.counts.blocked,2);
assert.equal(state.counts.other,4);
t=begin();feed(plain());handlers.GENERATION_STOPPED();
assert.equal((await end(t)).counts.total,12);
t=begin('impersonate');feed(plain());assert.equal((await end(t)).counts.total,12);
t=begin();feed({...plain(),model:'sk-1234567890event',provider:'<img src=x onerror=bad>'});
state=await end(t);
assert.equal(state.row.start.model,''); assert.equal(state.row.start.provider,'');
assert(!/sk-|<img|onerror/.test(ui.delivery(t.report)));

const old=log.current();handlers.CHAT_CHANGED();
await log.finalize(old); assert.equal(log.stats().counts.total,0);
t=begin();feed(plain(),{status:400});feed(plain());state=await end(t);
assert.equal(state.row.first,'http');assert.equal(state.row.last,'ok');
assert.equal(state.counts.requests,2);
const first=t.report.id;
for(let i=0;i<30;i++){t=begin();feed(plain());await end(t);}
assert.equal(log.stats(first).row,undefined);
assert.equal(log.stats().counts.total,30);assert.equal(log.stats().counts.ok,30);
await log.clear();assert.equal(log.stats().counts.total,0);
assert.equal(ui.delivery(t.report),'');

// 实际收包副本走一次，背景静默生成与主回合同时返回，统计只记主回合。
t=begin();
const request = type=>({body:JSON.stringify({type,model:'fixture-neon',messages:[{role:'user',content:'模拟发言'}]})});
const respond = json=>Promise.resolve(new Response(JSON.stringify(json)));
wire.hook.see('/generate', request('quiet'), respond(plain()));
wire.hook.see('/generate', request('normal'), respond(plain()));
for (let n=0; n<100 && log.current().open; n++) await new Promise(fn=>setTimeout(fn,5));
assert.equal(log.current().open,0);
state=await end(t);
assert.equal(state.row.count,1);
assert.equal(state.counts.ok,1);
assert(!JSON.stringify(state).includes('模拟发言'));
assert.equal(log.list().length,0);
t=begin();feed({choices:[{message:{refusal:'Declined'},finish_reason:'stop'}]});
assert.equal((await end(t)).row.first,'refusal');
t=begin();feed(plain('stop','...'));
assert.equal((await end(t)).row.first,'empty');
handlers.CHAT_CHANGED();
t=begin();feed({...plain(),modelVersion:'fixture-v1'});state=await end(t);
assert.equal(state.changed.length,0);
t=begin();feed({...plain(),provider:'渠道B',modelVersion:'fixture-v2'});state=await end(t);
assert.deepEqual(Array.from(state.changed,x=>x.key),['version','provider']);
assert(ui.delivery(t.report).includes('fixture-v1 → fixture-v2'));
t=begin();feed(reply(),{data:{model:'different'}});state=await end(t);
assert.equal(state.changed.length,0);
t=begin();feed({...plain(),provider:undefined});state=await end(t);
assert.equal(state.changed.length,0);
const native = {name:'soliumbra_reply',args:{game_content:'一条合成回复。'}};
for (const [raw, expected, options] of [
  [{candidates:[{content:{parts:[{functionCall:native}]},finishReason:'STOP'}]}, 'ok'],
  [{responseContent:{parts:[{functionCall:native}]}}, 'unknown'],
  [{content:[{type:'tool_use',name:native.name,input:native.args}],stop_reason:'tool_use'}, 'ok'],
  [{content:[{type:'tool_use',name:'external',input:native.args}],stop_reason:'tool_use'}, 'tool'],
  [plain('length'), 'length', {aborted:true}],
  [plain(), 'ok', {aborted:true,failed:'AbortError'}],
  ['data: '+JSON.stringify(plain(null))+'\n\n', undefined, {aborted:true}],
]) {
  t=begin();feed(raw,options);assert.equal((await end(t)).row?.first,expected);
}
console.log('回执统计通过，覆盖单次、补发、同楼重抽、异常、无正文、取消、隐私、切换聊天及最近 30 轮。');

for (const [packet,empty] of [
 [plain('stop',''),true],[plain('stop',' '),true],[plain('stop','内容'),false],
 [plain('length',''),false],[plain('content_filter',''),false],[reply('weather','{}'),false],
 [{choices:[{message:{content:'',images:['img']},finish_reason:'stop'}]},false],
 [{choices:[{message:{content:null},finish_reason:'stop',native_finish_reason:'SAFETY'}]},false],
]) {
 t=begin();feed(packet);assert.equal((await end(t)).row.emptyStop,empty);
}

// 防路由只在本次同楼空回后的手动重抽换排版，不改变模型、下一轮或手动选择。
{
 const js=load('src/protocol.js'), records=[], opts={base:0,empty:true};
 const layout=vm.runInNewContext(js.slice(js.indexOf('let lastLayout;'),js.indexOf('function changeRoute('))+';selectLayout',{
   records,routeKey:x=>x.id,routeLayout:()=>opts.base,heminiStamp:x=>x,
   heminiErrorLog:{stats:()=>({row:{emptyStop:opts.empty}})}
 });
 const next=({type='regenerate',id=1,model='test',stamp='a',on=true,automatic=false}={})=>{
   const report={id:records.length,channel:{layered:true,sent:true},result:{},notes:[]};
   records.unshift(report);
   return layout({id,chat:[{is_user:true}]},{model},{type,floor:0,stamp,report,pg:true,automatic},{},on);
 };
 assert.equal(next({type:'normal'}),0);
 assert.equal(next(),1);assert.equal(next({type:'swipe'}),2);
 opts.empty=false;assert.equal(next(),0);
 records[0].result.waitTimeout='first';
 assert.equal(next(),1);assert.match(records[0].notes[0],/等待正文超时/);
 records[0].result.waitTimeout='idle';assert.equal(next(),0);
 for (const data of [{model:'changed'},{stamp:'b'},{id:2},{type:'normal'},{automatic:true},{on:false}]) {
   next({type:'normal'});records[0].result.waitTimeout='first';assert.equal(next(data),0);
 }
 opts.empty=true;
 for (const data of [{model:'changed'},{stamp:'b'},{id:2},{type:'normal'},{automatic:true},{on:false}]) {
   next({type:'normal'}); assert.equal(next(data),0);
 }
 opts.base=4;assert.equal(next(),4);assert.equal(next(),5);
 records[0].result.stopped=true;assert.equal(next(),4);
}
