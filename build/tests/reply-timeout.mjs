import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {setImmediate as settle} from 'node:timers/promises';

// 不用真等半小时。走和页面一致的 fetch 包装与外层停止信号，模拟慢连接和长静默。
const source=fs.readFileSync(new URL('../src/reply-guard.js',import.meta.url),'utf8');
const enc=new TextEncoder();
function setup() {
  let now=0;
  const calls=[],cleanupFns=[],W={Response,TransformStream,DOMException,AbortController,Function};
  const original=W.fetch=async (_,opts)=>{
    const {signal}=opts;
    return new Promise((resolve,reject)=>{
      let sink;
      const abort=()=>sink ? sink.error(signal.reason) : reject(signal.reason);
      signal.addEventListener('abort',abort,{once:true});
      calls.push({
        signal, headers:()=>resolve(new Response(new ReadableStream({start(c){sink=c;}}))),
        write:t=>sink.enqueue(enc.encode(t)),
        close(){signal.removeEventListener('abort',abort);sink.close();},
      });
    });
  };
  const api=vm.runInNewContext(source.slice(0,source.indexOf('const heminiGuard ='))+'\nheminiWire;',
    {Date:{now:()=>now},TextDecoder,TextEncoder,W,adapter:{getST:()=>({})},cleanupFns,
      setTimeout:()=>assert.fail('主请求不应启动倒计时'),clearTimeout(){}});
  assert(api.ready);
  function begin() {
    const host=new AbortController(), t={result:{},report:{channel:{},notes:[]}};
    api.hook.take=(url,init,send)=>send(url,init,t);
    const task=W.fetch(api.endpoint,{signal:host.signal}).then(r=>r.text()).then(text=>({text}),e=>({error:e.name}));
    const req=calls.at(-1);
    assert.equal(req.signal,host.signal);
    return {host,t,task,...req};
  }
  return {advance:async ms=>{now+=ms;await settle();},begin,cleanup(){
    for (const f of cleanupFns) f();
    assert.equal(W.fetch,original);
  }};
}
{
  const {begin,advance,cleanup}=setup(), a=begin(), b=begin();
  await advance(3600000);
  assert(!a.signal.aborted && !b.signal.aborted);
  a.host.abort();assert.equal((await a.task).error,'AbortError');
  b.headers();
  const chunks=[': ping\n\n','data: {"choices":[{"delta":{"reasoning_content":"..."}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"正文"}}]}\n\n',
    'data: {"choices":[{"finish_reason":"stop"}]}\n\n',
    'data: {"choices":[{"delta":{"content":"续传"}}]}\n\n','data: [DO','NE]\r\n\r\n'];
  for (const piece of chunks) {
    b.write(piece);await advance(1000000);assert(!b.signal.aborted);
  }
  b.close();assert.equal((await b.task).text,chunks.join(''));assert.deepEqual(b.t.result,{});
  const c=begin();c.headers();c.write('片段');await advance(1000000);c.host.abort();
  assert.equal((await c.task).error,'AbortError');cleanup();
}
console.log('正文无本地倒计时，覆盖一小时首包、思考、千秒停顿、迟到续传、手停与交错请求。');
