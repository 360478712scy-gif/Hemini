import assert from 'node:assert/strict';
import fs from 'node:fs';
const src=fs.readFileSync(new URL('../channel.js',import.meta.url),'utf8');

const part=(a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
const name='hemini_reply';
const usage=[];
const responseChecks=Function(fs.readFileSync(new URL('../../src/response.js',import.meta.url),'utf8')+';return HeminiResponse;')();
const run=Function('W','current','REPLY','HeminiResponse','protocolEngine',part('function showScene(', '// 1.19 给解析器')+part('function unpack(', 'async function finish(')+';return streamFallback;')(globalThis,t=>!t.stopped,name,{...responseChecks,finishReason:(a,b)=>a||b,evidence:(t,v)=>Object.assign(t,v)},{reportUsage:(d,v)=>usage.push(v)});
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
const start=oai({tool_calls:[fn('{"turn_note":"secret","reply_text":"你',true)]});
const end=oai({tool_calls:[fn('好🌸！"}')]});
{
 const {raw,j,items,s}=await read([start,end,oai({},'tool_calls'),{choices:[],usage:{out:12}},'[DONE]']);
 assert.equal(show(items),'你好🌸！');assert.equal(s.frames,4);assert.equal(s.updates,2);assert.equal(s.path,'tool');
 assert.equal(items[2].choices[0].finish_reason,'stop');assert.equal(j.turn.result.finishReason,'tool_calls');
 assert.deepEqual(usage.pop(),{out:12});assert.match(raw,/data: \[DONE\]/);assert(!raw.includes('secret'));assert(!raw.includes(name));
}
{
 const t={index:1,id:'weather',function:{name:'weather',arguments:'{"x":'}},u={index:1,function:{arguments:'123}'}};
 const {items,s}=await read([oai({content:'前文'}),oai({tool_calls:[fn('{"reply_text":"正',true),t]}),oai({tool_calls:[fn('文"}'),u]},'tool_calls'),'[DONE]'],4096);
 assert.equal(show(items),'前文正文');assert.equal(s.external,true);assert.equal(s.path,'tool');
 assert.deepEqual(items.flatMap(x=>x.choices[0].delta.tool_calls||[]),[t,u]);assert.equal(items[2].choices[0].finish_reason,'tool_calls');
}
{
 const third={functionCall:{name:'weather',args:{x:1}}},thought={thought:true,text:'thought'},plain={text:'pre'};
 const {items,s}=await read([{candidates:[{index:0,content:{parts:[thought,plain,{functionCall:{name,args:{reply_text:'正文'}}},third]},finishReason:'STOP'}],usageMetadata:{out:7}}]);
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
 const one=oai({tool_calls:[fn('{"reply_text":"甲',true)]});
 const two=oai({tool_calls:[{...fn('{"reply_text":"丙"}',true,1),id:'b'}]});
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
   const {items,s,raw}=await read([start(0,name),args(0,'{"turn_note":"secret","reply_text":"正'),args(0,'文"}'),stop(0),...other,
     {type:'message_delta',delta:{stop_reason:'tool_use'}},{type:'message_stop'}]);
   assert.equal(items.map(x=>x.delta?.text).join(''),'正文');assert.equal(s.path,'tool');assert(!s.incomplete);
   assert(!raw.includes('secret'));assert(!raw.includes(name));
   assert.deepEqual(items.filter(x=>x.index===1),other);assert.equal(items.at(-2).delta.stop_reason,other.length?'tool_use':'end_turn');
 }
 const plain={type:'content_block_delta',index:0,delta:{type:'text_delta',text:'正文'}};
 const {items,s}=await read([plain,{type:'message_stop'}]);assert.deepEqual(items[0],plain);assert(!s.incomplete);
 const broken=await read([start(0,name),args(0,'{"reply_text":"甲')]);
 assert.equal(broken.s.incomplete,true);assert.equal(broken.items.at(-1).delta.text,'甲');
}
console.log('SSE fallback synthetic 17/17');

// 流式请求只收到一次性回包时，正文、工具、来源、用量均要保留。
const repair=Function('W','REPLY','HeminiResponse',part('function streamEnvelope(', 'async function finish(')+';return streamEnvelope;')(globalThis,name,responseChecks);
const whole={model:'demo',provider:'fixture',usage:{total_tokens:83},choices:[{message:{content:null,
 tool_calls:[fn('{"reply_text":"到站🌸"}',true),{...fn('{}',true,1),function:{name:'weather',arguments:'{}'}}]},finish_reason:'tool_calls'}]};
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

const single=name=>({index:0,id:'a',function:{name,arguments:''}});
const drop=Function('REPLY',part('function replyParts(', 'function unpack(')+';return replyParts;')(name);
const expectedArg=JSON.stringify({reply_text:'站台🌸回执'});
const messageEnd={choices:[{index:0,delta:{},message:{role:'assistant',tool_calls:[fn(expectedArg,true)]},finish_reason:'tool_calls'}]};
const envelopeEvents=async (frames,size,strip)=>{
 const payload=typeof frames==='string'?frames:[...frames,'[DONE]'].map(sse).join('');
 const raw=await repair(pieces(payload,size),{},strip).text();
 assert.equal((raw.match(/\[DONE\]/g)||[]).length,1);
 return raw.split('\n').filter(x=>x.startsWith('data:') && !x.includes('[DONE]')).map(x=>JSON.parse(x.slice(5)));
};
for (const size of [1,7,50000]){
 for(const frames of [
    [oai({reasoning_content:'仅思考'}),oai({content:'\n'}),{usage:{total_tokens:51}},messageEnd],
    [oai({tool_calls:[single(name)]}),messageEnd],
    [{choices:[{...messageEnd.choices[0],delta:{content:'\n'}}]}],
    [oai({tool_calls:[fn(expectedArg.slice(0,18),true)]}),messageEnd],
    [oai({tool_calls:[fn(expectedArg,true)]}),messageEnd],
    [oai({function_call:{name,arguments:expectedArg.slice(0,12)}}),oai({function_call:{arguments:expectedArg.slice(12)}},'function_call')],
    [oai({tool_calls:[single('hemi')]}),oai({tool_calls:[{index:0,function:{name:'ni_reply',arguments:expectedArg}}]},'tool_calls')],
    [oai({tool_calls:[fn(expectedArg,true)]},'tool_calls'),'[DONE]'].map(sse).join('').replaceAll('\r\n\r\n','\n')
 ]){
   const events=await envelopeEvents(frames,size);
   const calls=events.flatMap(x=>x.choices?.[0]?.delta?.tool_calls||[]);
   assert.equal(calls.find(c=>c.function?.name)?.function.name,name);
   assert(calls.every(c=>!c.function?.name || c.function.name===name));
   assert.equal(calls.map(c=>c.function?.arguments).join(''),expectedArg);
   assert.equal(events.at(-1).choices[0].finish_reason,'tool_calls');
 }
 const mid=oai({reasoning_content:'模拟'},'stop');
 const deltaNote={content:'<think>测试</think>'};
 for(const frames of [[mid,messageEnd],[{choices:[{...messageEnd.choices[0],delta:deltaNote}]}]]){
   const events=await envelopeEvents(frames,size);
   assert.equal(events.at(-1).choices[0].delta.tool_calls[0].function.arguments,expectedArg);
   if (frames.length===1) assert.equal(events[0].choices[0].delta.content,deltaNote.content);
 }
 const foreignLast={choices:[{index:0,message:{tool_calls:[single('weather')]},finish_reason:'tool_calls'}]};
 assert.deepEqual(await envelopeEvents([mid,foreignLast],size),[mid,foreignLast]);
 const blocked=oai({},'content_filter');
 assert.deepEqual(await envelopeEvents([blocked,messageEnd],size),[blocked,messageEnd]);
 const other=oai({tool_calls:[single('weather')]},'tool_calls');
 const foreign=oai({tool_calls:[single('hemi')]});
 const mixed=[foreign,oai({tool_calls:[{index:0,function:{name:'_weather',arguments:'{}'}}]},'tool_calls')];
 for (const frames of [[other],mixed,[oai({function_call:{name:'weather',arguments:'{}'}},'function_call')]])
   assert.deepEqual(await envelopeEvents(frames,size),frames);
 const scene=oai({tool_calls:[single('hemini_scene')]});
 const parts=[scene,oai({tool_calls:[fn('{"query":"sync"}')]}),oai({tool_calls:[fn(expectedArg,true,1)]},'tool_calls')];
 const cooked=await envelopeEvents(parts,size,drop('hemini_scene'));
 assert.deepEqual(cooked.flatMap(j=>j.choices[0].delta.tool_calls||[]),[fn(expectedArg,true,1)]);
 assert.deepEqual(await envelopeEvents(parts,size,drop(null)),parts);
}
console.log('空回修复：思考后末包、重复前缀、旧函数、分段、插件和内部查询全部通过');

// Vertex 增量协议。首包有签名，每个字段末尾可有空片，最终还有一包空调用。
{
 const g=(fn,sig)=>({candidates:[{index:0,content:{role:'model',parts:[{functionCall:fn,...(sig?{thoughtSignature:'sig'}:{})}]}}]});
 const arg=(key,t)=>g({willContinue:true,partialArgs:[{jsonPath:'$.'+key,stringValue:t,...(t?{willContinue:true}:{})}]});
 const a='【局势】晨雾\n【因果】晚点\n【黑箱】道岔\n【活人】站员\n【镜头】车站';
 const first=g({name,id:'vertex-1',willContinue:true},true);
 const end={candidates:[{index:0,finishReason:'STOP'}],usageMetadata:{totalTokenCount:999}};
 const fragments=[arg('reply_text','甲\n"'),arg('reply_text','😀\\'),arg('reply_text','')];
 const extras=[arg('scene_brief',a),arg('scene_brief','')];
 const readNative=async(events,step=1)=>{
  const status={},res=repair(response(events,step),status);
  const raw=await res.text();
  const frames=raw.split('\n').filter(l=>l.startsWith('data: {')).map(l=>JSON.parse(l.slice(6)));
  const calls=frames.flatMap(x=>x.choices?.[0]?.delta?.tool_calls||[]);
  return {frames,calls,raw: calls.map(x=>x.function.arguments).join(''),status};
 };
 for(const size of [1,5,4096])for(const order of [[...fragments,...extras],[...extras,...fragments]]) {
  const s=await readNative([{usageMetadata:{promptTokenCount:1}},first,...order,g({}),end],size);
  assert.equal(s.calls.length,7);assert.equal(s.calls[0].thoughtSignature,'sig');
  assert.equal(s.calls[0].function.name,name);assert(s.calls.every(x=>x.index===0));
  assert.equal(s.status.argumentStream,true);
  assert.deepEqual(JSON.parse(s.raw),{reply_text:'甲\n"😀\\',scene_brief:a});
  assert.deepEqual(s.frames.at(-1),end);
 }
 const truncated=await readNative([first,...fragments]);
 assert.throws(()=>JSON.parse(truncated.raw));
 assert(truncated.raw.includes('甲'));
 for(const event of [g({name:'other',willContinue:true}),g({name,args:{reply_text:'甲'}}),arg('reply_text','忽略')])
   assert.deepEqual((await readNative([event])).frames,[event]);
 assert.deepEqual((await readNative([first,...fragments,g({})])).calls.map(c=>c.index),[0,0,0,0,0]);
}

// 第三方接管后只追加可见文字，不会因最后才回传场记吞掉正文尾段。
{
 const note='【局势】清晨\n【因果】起雾\n【黑箱】信号\n【活人】站务员\n【镜头】车站';
 const tag='<think>\n'+note+'\n</think>';
 const readBrief=async(frames,source='custom',size=1)=>{
   const j=job(); j.main=true; j.turn.sceneBrief=true; j.data.chat_completion_source=source;
   const r=await run(repair(response(frames,size),j.turn.report.channel),j);
   const raw=await r.text();
   const items=raw.split('\n').filter(x=>x.startsWith('data: {')).map(x=>JSON.parse(x.slice(6)));
   return {raw,items,status:j.turn.report.channel};
 };
 const tail='乙","scene_brief":'+JSON.stringify(note)+'}';
 const first=oai({tool_calls:[fn('{"reply_text":"甲',true)]});
 const final=oai({tool_calls:[fn(tail)]});
 const another=oai({tool_calls:[fn('{"reply_text":"丙"}',true,1)]});
 for (const end of [[],[oai({},'tool_calls'),'[DONE]']]) {
   const {items,status}=await readBrief([first,final,another,...end]);
   assert.equal(show(items),'甲乙丙\n'+tag);
   assert.equal(items[0].choices[0].delta.content,'甲'); assert(!status.incomplete);
 }
 const full=JSON.stringify({scene_brief:note,reply_text:'甲乙'});
 for (const size of [1,35,8192]) {
   const lead=[oai({content:'格式<thi'}),oai({content:'nk>残留'})];
   const readText=async frames=>show((await readBrief([...frames,'[DONE]'],'custom',size)).items);
   assert.equal(await readText([...lead,first,final]),'格式<think>残留</think>\n甲乙\n'+tag);
   assert.equal(await readText([...lead,first]),'格式<think>残留</think>\n甲');
   assert.equal(await readText(lead),'格式<think>残留');
   assert.equal(await readText([oai({content:'前言'}),first,final]),'前言甲乙');
   assert.equal(await readText([oai({content:'前言'},'stop')]),'前言');
 }
 assert.equal(show((await readBrief([oai({tool_calls:[fn(full,true)]}),'[DONE]'])).items),tag+'\n甲乙');
 for (const size of [1,23,8192]) {
   const text=async content=>show((await readBrief([oai({content}),oai({tool_calls:[fn(full,true)]}),'[DONE]'],'custom',size)).items);
   assert.equal(await text('<think>scene_brief 格式检查</think>'),'<think>scene_brief 格式检查</think>'+tag+'\n甲乙');
   assert.equal(await text('<think>卡片自己的提示</think>'),'<think>卡片自己的提示</think>甲乙');
   assert.equal(await text('<think>scene_brief 格式检查</think>已有正文'),'<think>scene_brief 格式检查</think>已有正文甲乙');
 }
 for(const [s,body] of [['不完整','甲'],[note,''],[note,tag+'\n正文']]) {
   const {items}=await readBrief([oai({tool_calls:[fn(JSON.stringify({scene_brief:s,reply_text:body}),true)]}),'[DONE]']);
   assert.equal(show(items),body);
 }
 const b=(partial_json)=>({type:'content_block_delta',index:0,delta:{type:'input_json_delta',partial_json}});
 const claude=await readBrief([{type:'content_block_start',index:0,content_block:{type:'tool_use',name,input:{}}},b('{"reply_text":"甲'),b(tail),{type:'content_block_stop',index:0}],'claude');
 assert.equal(claude.items.map(x=>x.delta?.text).join(''),'甲乙\n'+tag);
 const g=(functionCall)=>({candidates:[{index:0,content:{role:'model',parts:[{functionCall}]}}]});
 const arg=(key,t)=>g({willContinue:true,partialArgs:[{jsonPath:'$.'+key,stringValue:t}]});
 const start=g({name,id:'x',willContinue:true});
 const end={candidates:[{index:0,finishReason:'STOP'}],usageMetadata:{totalTokenCount:78}};
 const readGoogle=items=>items.map(x=>x.candidates?.[0]?.content?.parts?.find(p=>!p.thought)?.text || '').join('');
 for (const n of [1,7,50000]) for(const src of ['vertexai','makersuite','custom']) {
   const {items,status,raw}=await readBrief([start,arg('reply_text','甲'),arg('reply_text','乙'),arg('scene_brief',note),g({}),end],src,n);
   const output=src==='custom'?items.map(x=>x.choices?.[0]?.delta.content).join(''):readGoogle(items);
   assert.equal(output,'甲乙\n'+tag);assert(!status.incomplete);assert.equal(status.path,'tool');
   if(src!=='custom') { assert.equal(readGoogle([items[1]]),'甲'); assert.deepEqual(items.at(-1),end);assert(!raw.includes('"choices"')); }
   assert.deepEqual(usage.pop(),end.usageMetadata);
 }
 const broken=await readBrief([start,arg('reply_text','甲')],'vertexai');
 assert.equal(readGoogle(broken.items),'甲');assert.equal(broken.status.incomplete,true);
 const empty=await readBrief([start,arg('scene_brief',note),g({}),end],'vertexai');
 assert.equal(readGoogle(empty.items),'');assert.equal(empty.status.incomplete,true);
}
console.log('第三方流式接管通过，含 Vertex 逐段正文、迟到五栏、连续工具、停流与空回。');
