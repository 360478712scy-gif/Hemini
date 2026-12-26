import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {setImmediate as settle} from 'node:timers/promises';

// 用真实的 Web 流和受控时钟，检查发包、取消和停止增长。不连接模型。
const code=fs.readFileSync(new URL('../src/reply-guard.js',import.meta.url),'utf8');
const enc=new TextEncoder();
function setup() {
  let now=0, seq=0;
  const timers=new Map();
  const W={Response,TransformStream,DOMException,AbortController,Function,fetch:()=>{throw Error('unexpected');}};
  const box={Date:{now:()=>now},TextEncoder,TextDecoder,W,adapter:{getST:()=>({})},cleanupFns:[],
    setTimeout:(fn,ms)=>{timers.set(++seq,{due:now+ms,fn});return seq;},clearTimeout:id=>timers.delete(id)};
  const api=vm.runInNewContext(code.slice(0,code.indexOf('const heminiGuard ='))+'\nheminiWire;',box);
  const t={result:{},report:{channel:{updates:0},notes:[]}};
  async function advance(ms) {
    const end=now+ms;
    await settle();
    for (;;) {
      const next=[...timers].sort((a,b)=>a[1].due-b[1].due)[0];
      if (!next || next[1].due>end) break;
      timers.delete(next[0]); now=next[1].due; next[1].fn();
      await settle();
    }
    now=end;
  }
  async function feed(turn=t) {
    let ctrl,signal;
    const host=new AbortController();
    const response=await api.hook.timed(opts=>{
      signal=opts.signal;
      assert.notEqual(signal,host.signal);
      return new Response(new ReadableStream({start(c){ctrl=c;}}));
    },{signal:host.signal},turn);
    const result=response.text().then(text=>({text}),error=>({error:error.name}));
    return {signal,host,result,write:async text=>{ctrl.enqueue(enc.encode(text));await settle();},
      end:()=>ctrl.close(), grow:text=>api.progress(turn,text)};
  }
  return {t,api,advance,feed,timers};
}
{
  const {api,t,advance,timers}=setup();
  let signal;
  // 模拟宿主在服务端连上前不理会 AbortSignal。
  const p=api.hook.timed(o=>{signal=o.signal;return new Promise(()=>{});},{},t).catch(e=>e.name);
  await advance(150000);assert(!signal.aborted);
  await advance(29999);assert(!signal.aborted);
  await advance(1); assert.equal(await p,'TimeoutError'); assert(signal.aborted);
  assert.equal(t.result.waitTimeout,'first'); assert.equal(timers.size,0);
}
{
  const {feed,t,advance,timers}=setup(), c=await feed();
  for(let i=0;i<180;i++) {
    await c.write(i%2 ? ': ping\n\n' : 'data: {"choices":[{"delta":{"reasoning_content":"..."}}]}\n\n');
    c.grow(' '.repeat(i+1)); await advance(1000);
  }
  assert.equal((await c.result).error,'TimeoutError');
  assert(c.signal.aborted && !c.host.signal.aborted && t.retryChecked);
  await advance(850000); assert.equal(timers.size,0);
}
{
  const {feed,t,advance,timers}=setup(), c=await feed();
  await advance(169000); let text='';
  for (let i=0;i<18;i++) {
    text+='字'; await c.write('字'); c.grow(text);
    await advance(53000); assert(!c.signal.aborted);
  }
  c.end(); assert.equal((await c.result).text,text); await settle();
  assert.equal(timers.size,0); assert(!t.result.failed);
}
{
  const {feed,t,advance,timers}=setup(), c=await feed();
  await c.write('保留'); c.grow('保留');
  await advance(74000); c.grow('保留'); await c.write(': ping');
  await advance(1000);assert.equal((await c.result).text,'保留: ping');
  assert.equal(t.result.waitTimeout,'idle');assert(t.report.channel.incomplete);assert.equal(timers.size,0);
}
{
  const {feed,t,advance,timers}=setup(), c=await feed();
  await advance(100000); c.end(); await c.result; await settle();
  const retry=await feed();await advance(79999);assert(!retry.signal.aborted);
  await advance(1); assert.equal((await retry.result).error,'TimeoutError');
  assert.equal(t.replyDeadline,180000);assert.equal(timers.size,0);
}
{
  const {feed,t,advance,timers}=setup(), c=await feed();
  c.host.abort();assert.equal((await c.result).error,'AbortError');
  await advance(200000);assert.equal(timers.size,0);assert(!t.result.waitTimeout);
}
for(const [pieces,wait] of [[['data: [DO','NE]\r\n\r\n'],350],
    [['data: {"choices":[{"finish_reason":"stop"}]}\n\n','data: {"usage":{"total_tokens":2}}\n\n'],5000]]) {
  const {feed,t,advance,timers}=setup(), c=await feed();
  for (const chunk of pieces) await c.write(chunk);
  await advance(wait-1);await c.write(': ping\n\n');await advance(1);
  assert.equal((await c.result).text,pieces.join('')+': ping\n\n');assert(!t.result.failed);assert.equal(timers.size,0);
}
{
  const {feed,advance,timers}=setup();
  const a=await feed(), b=await feed({result:{},report:{channel:{}}});
  await advance(140000); b.grow('正常'); await advance(40000);
  assert.equal((await a.result).error,'TimeoutError');assert(!b.signal.aborted);
  b.end(); await b.result; await settle(); assert.equal(timers.size,0);
}
{
  const {feed,advance,timers}=setup(), c=await feed();
  await c.write('data: {"choices":[{"finish_reason":"tool_calls"}]}\n\n');
  await advance(2200);
  await c.write('data: {"choices":[{"delta":{"content":"接续"}}]}\n\n');
  c.grow('接续');await advance(8000);
  assert(!c.signal.aborted);
  await c.write('data: {"x":{"finish_reason":"stop"}}\n\n');await advance(6000);
  assert(!c.signal.aborted);c.end();await c.result;await settle();assert.equal(timers.size,0);
}
console.log('正文计时通过，覆盖首包、心跳、思考、长回复、中断保文、共享预算、手停、完成帧与交错请求。');
