import assert from 'node:assert/strict';
import fs from 'node:fs';
const src=fs.readFileSync(new URL('../channel.js',import.meta.url),'utf8');

const part=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
const name='soliumbra_reply';
const usage=[];
const run=Function('W','current','REPLY','HeminiResponse','protocolEngine',part('function reader(', '// 1.19 给解析器')+part('function unpack(', 'async function finish(')+';return streamFallback;')(globalThis,t=>!t.stopped,name,{finishReason:(a,b)=>a||b,evidence:(t,v)=>Object.assign(t,v)},{reportUsage:(d,v)=>usage.push(v)});
const job=()=>({data:{stream:true},turn:{report:{channel:{path:'pending',frames:0,updates:0},notes:[]},result:{}}});
const sse=m=>'data: '+(typeof m==='string'?m:JSON.stringify(m))+'\r\n\r\n';
const enc=new TextEncoder();
const response=(frames,step=1)=>{
  const raw=enc.encode(': hello\r\n\r\n'+frames.map(sse).join(''));
  return new Response(new ReadableStream({start(c){
    for(let i=0;i<raw.length;i+=step)c.enqueue(raw.slice(i,i+step)); c.close();
  }}),{headers:{'Content-Type':'text/event-stream','Content-Length':raw.length}});
};
async function read(frames,step) {
 const j=job(),r=await run(response(frames,step),j);
 assert.equal(r.headers.get('content-length'),null);
 const raw=await r.text();
 assert.match(raw,/^: hello/);
 return {raw,j,items:raw.split('\n').filter(l=>l.startsWith('data: {')).map(l=>JSON.parse(l.slice(6))),s:j.turn.report.channel};
}
const oai=(delta,finish_reason=null)=>({choices:[{index:0,delta,finish_reason}]});
const fn=(args,first=false,index=0)=>({index,...(first?{id:'a'}:{}),function:{...(first?{name}:{}),arguments:args}});
const show=items=>items.map(x=>x.choices[0]?.delta.content).join('');
const start=oai({tool_calls:[fn('{"think_nya":"secret","game_content":"你',true)]});
const end=oai({tool_calls:[fn('好🌸！"}')]});
{
 const {raw,j,items,s}=await read([start,end,oai({},'tool_calls'),{choices:[],usage:{out:12}},'[DONE]']);
 assert.equal(show(items),'你好🌸！');assert.equal(s.frames,4);assert.equal(s.updates,2);assert.equal(s.path,'tool');
 assert.equal(items[2].choices[0].finish_reason,'stop');assert.equal(j.turn.result.finishReason,'tool_calls');
 assert.deepEqual(usage.pop(),{out:12});assert.match(raw,/data: \[DONE\]/);assert(!raw.includes('secret'));assert(!raw.includes(name));
}
{
 const t={index:1,id:'weather',function:{name:'weather',arguments:'{"x":'}},u={index:1,function:{arguments:'123}'}};
 const {items,s}=await read([oai({content:'前文'}),oai({tool_calls:[fn('{"game_content":"正',true),t]}),oai({tool_calls:[fn('文"}'),u]},'tool_calls'),'[DONE]'],4096);
 assert.equal(show(items),'前文正文');assert.equal(s.external,true);assert.equal(s.path,'tool');
 assert.deepEqual(items.flatMap(x=>x.choices[0].delta.tool_calls||[]),[t,u]);assert.equal(items[2].choices[0].finish_reason,'tool_calls');
}
{
 const third={functionCall:{name:'weather',args:{x:1}}},thought={thought:true,text:'thought'},plain={text:'pre'};
 const {items,s}=await read([{candidates:[{index:0,content:{parts:[thought,plain,{functionCall:{name,args:{game_content:'正文'}}},third]},finishReason:'STOP'}],usageMetadata:{out:7}}]);
 assert.deepEqual(items[0].candidates[0].content.parts,[thought,plain,{text:'正文'},third]);assert.equal(s.path,'tool');assert.equal(s.external,true);
 assert.deepEqual(usage.pop(),{out:7});
}
{
 const {items,j,s}=await read([start,oai({},'length'),'[DONE]']);
 assert.equal(show(items),'你');assert.equal(s.incomplete,true);assert.equal(j.turn.result.failed,true);assert.equal(items[1].choices[0].finish_reason,'length');
}
{
 const {items,s}=await read([oai({content:'hello'}),oai({},'stop'),'[DONE]']);
 assert.equal(show(items),'hello');assert.equal(s.path,'text');assert(!s.incomplete);
}
{
 const signal=new AbortController(),j=job();
 let cancelled=false;
 const r=await run(new Response(new ReadableStream({start(c){c.enqueue(enc.encode(sse(start)));},cancel(){cancelled=true;}})),j,signal.signal);
 const reader=r.body.getReader();
 assert.match(new TextDecoder().decode((await reader.read()).value),/你/);
 signal.abort();await assert.rejects(reader.read(),{name:'AbortError'});await new Promise(r=>setImmediate(r));
 assert.equal(j.turn.report.channel.path,'stopped');assert(cancelled);
}
{
 const j=job();let c; const stream=new ReadableStream({start(ctrl){c=ctrl;ctrl.enqueue(enc.encode(sse(start)));}});
 const reader=(await run(new Response(stream),j)).body.getReader();
 await reader.read();c.error(new Error('break'));await assert.rejects(reader.read(),/break/);await new Promise(r=>setImmediate(r));
 assert.equal(j.turn.report.channel.path,'error');assert.equal(j.turn.report.channel.incomplete,true);
}
{
 const one=oai({tool_calls:[fn('{"game_content":"甲',true)]});
 const two=oai({tool_calls:[{...fn('{"game_content":"丙"}',true,1),id:'b'}]});
 const last=oai({tool_calls:[fn('乙"}')]});
 for (const frames of [[one,two,last],[two,one,last]]) {
   const {items,s}=await read([...frames,oai({},'tool_calls'),'[DONE]']);
   assert.equal(show(items),'甲乙丙');assert(!s.incomplete);
 }
 for (const tail of [[oai({},'length')],['[DONE]'],[]]) {
   const {items,s}=await read([one,two,...tail]);
   assert.equal(show(items),'甲丙');assert(s.incomplete);
 }
 const {items}=await read([oai({content:'甲乙'}),one,last,two,'[DONE]']);
 assert.equal(show(items),'甲乙丙');
}
{
 const start=(index,tool)=>({type:'content_block_start',index,content_block:{type:'tool_use',name:tool,id:'t'+index,input:{}}});
 const args=(index,partial_json)=>({type:'content_block_delta',index,delta:{type:'input_json_delta',partial_json}});
 const stop=index=>({type:'content_block_stop',index});
 const ext=[start(1,'weather'),args(1,'{"city":"深圳"}'),stop(1)];
 for(const other of [[],ext]){
   const {items,s,raw}=await read([start(0,name),args(0,'{"think_nya":"secret","game_content":"正'),args(0,'文"}'),stop(0),...other,
     {type:'message_delta',delta:{stop_reason:'tool_use'}},{type:'message_stop'}]);
   assert.equal(items.map(x=>x.delta?.text).join(''),'正文');assert.equal(s.path,'tool');assert(!s.incomplete);
   assert(!raw.includes('secret'));assert(!raw.includes(name));
   assert.deepEqual(items.filter(x=>x.index===1),other);assert.equal(items.at(-2).delta.stop_reason,other.length?'tool_use':'end_turn');
 }
 const plain={type:'content_block_delta',index:0,delta:{type:'text_delta',text:'正文'}};
 const {items,s}=await read([plain,{type:'message_stop'}]);assert.deepEqual(items[0],plain);assert(!s.incomplete);
 const broken=await read([start(0,name),args(0,'{"game_content":"甲')]);
 assert.equal(broken.s.incomplete,true);assert.equal(broken.items.at(-1).delta.text,'甲');
}
console.log('SSE fallback synthetic 17/17');

// 流式请求只收到一次性回包时，正文、工具、来源、用量均要保留。
const repair=Function('W',part('function streamEnvelope(', 'async function finish(')+';return streamEnvelope;')(globalThis);
const whole={model:'demo',provider:'fixture',usage:{total_tokens:83},choices:[{message:{content:null,
 tool_calls:[fn('{"game_content":"到站🌸"}',true),{...fn('{}',true,1),function:{name:'weather',arguments:'{}'}}]},finish_reason:'tool_calls'}]};
const normalized={...whole,choices:[{index:0,delta:whole.choices[0].message,finish_reason:'tool_calls'}]};
function pieces(raw,step) {
 const input=enc.encode(raw);
 return new Response(new ReadableStream({start(c){for(let i=0;i<input.length;i+=step)c.enqueue(input.subarray(i,i+step));c.close();}}));
}
for(const kind of ['message','json']) for(const size of [1,3,19,65536]){
 const prefix=kind==='json'?'':': ping\r\n\r\n'+sse(oai({role:'assistant'}));
 const raw=kind==='json'?' \n'+JSON.stringify(whole,null,2):prefix+sse(whole)+sse('[DONE]');
 const status={}, data=await repair(pieces(raw,size),status).text();
 assert.equal(status.envelope,kind); assert.ok(data.startsWith(prefix));
 assert.deepEqual(JSON.parse(data.slice(prefix.length).split('\n')[0].slice(5)),normalized);
 assert.equal((data.match(/\[DONE\]/g)||[]).length,1);
}
const ordinary=sse(oai({content:'列车'}))+sse(oai({content:'🌸站台'},'stop'))+sse('[DONE]');
for (const msg of [ordinary,sse(start)+sse(end)+sse('[DONE]'),sse({error:{message:'bad'}}),sse(oai({},'stop'))+sse('[DONE]'),sse(oai({},'content_filter'))+sse('[DONE]')]) {
 for(const size of [1,7,61,65536]) assert.equal(await repair(pieces(msg,size),{}).text(),msg);
}
console.log('整包回复转流式及普通增量原样转交 28/28');
