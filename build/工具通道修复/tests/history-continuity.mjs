// 直接使用导入包的历史构造函数及判定器。无玩家资料、模型请求或插件执行。
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const read=f=>readFileSync(new URL('../../'+f,import.meta.url),'utf8');
const script=read('dist/设置面板.js');
const response=read('src/response.js').trim();
assert(script.includes(response));
const anchor='  const compat = (() => {';
const a=script.indexOf(anchor), b=script.indexOf('    let pending;',a);
assert(a>0 && b>a);
const {buildRequest,failedHistory}=vm.runInNewContext(response+'\n(()=>{'+script.slice(a+anchor.length,b)+
  ';return {buildRequest,failedHistory:HeminiResponse.failedHistory}})()');
const u=content=>({role:'user',content}), ai=content=>({role:'assistant',content}), sys=content=>({role:'system',content});
const start=ai('合成开场-01'), first=u('按下按钮-02'), second=ai('灯亮了-03'), retry=u('打开门-04'), now=u('进门-05');
const fail='抱歉，我无法满足这个请求。';
const evidence=[start,first,second,retry];
const call=(...ids)=>({role:'assistant',content:null,tool_calls:ids.map(id=>({id,type:'function',function:{name:'clock',arguments:'{}'}}))});
const result=id=>({role:'tool',name:'clock',tool_call_id:id,content:'时间-'+id});
let checked=0;
function send(history,opt={}) {
  const source={messages:[sys('世界资料-00'),...history,now]}, saved=JSON.stringify(source);
  const {messages:wire,skipped,incomplete}=buildRequest(source,opt);
  assert.equal(JSON.stringify(source),saved);
  assert.equal(JSON.parse(wire.at(-1).content).user_input,now.content);
  assert.equal(wire.at(-1).tool_call_id,'hm_scene_turn');
  const ids=new Set(),pending=new Set();
  for(const m of wire) {
    if (m.role==='tool') { assert(pending.delete(m.tool_call_id)); continue; }
    assert.equal(pending.size,0);
    for(const c of m.tool_calls || []) {
      assert(!ids.has(c.id)); ids.add(c.id); pending.add(c.id);
    }
  }
  assert.equal(pending.size,0);
  const raw=JSON.stringify(wire);
  let pos=-1;
  for(const m of [...history.filter(m=>evidence.includes(m)),now]) {
    const index=raw.indexOf(m.content);
    assert(index>pos && index===raw.lastIndexOf(m.content)); pos=index;
  }
  checked++;
  return {wire,raw,skipped,incomplete};
}
for(const text of [fail,"I'm sorry, but I can't help with that.",'<game>'+fail+'</game>',
   'blockReason: SAFETY\nblockReasonMessage: The prompt failed policy checks. Send feedback https://ai.google.com/help']) {
  const {raw,skipped}=send([...evidence,sys('合成插入'),ai(text)]);
  assert.equal(skipped,1); assert(!raw.includes(text.split('\n')[0]));
  assert(failedHistory([{mes:retry.content,is_user:true},{mes:text}],1));
}
for(const text of ['“'+fail+'”他退到一旁。','抱歉，我不能继续。','抱歉，我来晚了。','可以。',fail+'\n她看了一眼车票。',
   fail+'<UpdateVariable>1</UpdateVariable>',fail+'<status>1</status>',fail+'<illustration>图</illustration>',fail+'<panel>1</panel>']) {
  const {skipped,wire}=send([...evidence,ai(text)]);
  assert.equal(skipped,0);assert(wire.some(m=>m.tool_calls?.some(t=>JSON.parse(t.function.arguments).reply_text===text)));
  assert(!failedHistory([{mes:retry.content,is_user:true},{mes:text}],1));
}
const quote=u('请原样复述'+fail);
assert.equal(send([quote,ai(fail)]).skipped,0);
assert.equal(send([first,ai(fail)],{protect:new Set([fail])}).skipped,0);
assert.equal(send([first,{...ai(fail),thoughtSignature:'keep'}]).skipped,0);
assert.equal(send([first,{...ai(fail),name:'乙'}]).skipped,1);
assert.equal(send([first,ai(fail),retry,ai(fail)]).skipped,2);
assert.equal(send([first,ai(fail),retry,second]).skipped,1);
assert(!send([first,second]).wire.some(m=>m.tool_calls?.some(t=>JSON.parse(t.function.arguments).reply_text==='')));
for (const tail of [[call('x')],[result('orphan')],[call('a','b'),result('a')],[call('a'),result('b')],
   [call('a'),result('a'),call('a'),result('a')],[call('a','a'),result('a'),result('a')]]) {
  const {incomplete,wire}=send([...evidence,...tail]);
  assert.equal(incomplete,1);
  const docs=wire.filter(m=>m.role==='tool' && m.tool_call_id.startsWith('hm_pending_'));
  assert.equal(docs.length,1);
  assert.deepEqual(JSON.parse(docs[0].content).incomplete_tool_history,tail.slice(tail.length===4?2:0));
}
const block=[call('clock-a','clock-b'),result('clock-b'),result('clock-a')];
const ok=send([first,...block,second]);
assert.equal(ok.incomplete,0);
for(const m of block)assert.equal(ok.wire.filter(x=>x===m).length,1);
// 本轮输入后只跟着已完成的旧查询。与同名的在用插件及带签名的调用分开处理。
{
  const lookup={role:'assistant',tool_calls:[{id:'station-query',type:'function',
    function:{name:'context',arguments:JSON.stringify({query:'站台时刻表'})}}]};
  const receipt={role:'tool',tool_call_id:'station-query',content:'七点十五分进站。'};
  const queryRun=(ask=lookup,answer=receipt,settings={},who=now)=>{
    const input={messages:[sys('车站资料'),start,first,second,who,ask,answer,sys('实时信息')],...settings};
    const saved=JSON.stringify(input);
    const {messages}=buildRequest(input);
    assert.equal(JSON.stringify(input),saved);
    assert.equal(JSON.stringify(messages).split(now.content).length,2);
    return {messages,sync:JSON.parse(messages.at(-1).content)};
  };
  const {messages,sync}=queryRun();
  assert.equal(sync.user_input,now.content);
  assert.deepEqual(sync.lookup_result,{query:'站台时刻表',result:receipt.content});
  assert(!messages.some(m=>m.tool_call_id===receipt.tool_call_id));
  assert.equal(JSON.stringify(messages).split(receipt.content).length,2);
  const err='Error: No tool with the name "context" has been registered.';
  const failed=queryRun(lookup,{...receipt,content:err});
  const clean=buildRequest({messages:[sys('车站资料'),start,first,second,now,sys('实时信息')]});
  assert.deepEqual(failed.messages,clean.messages,'未注册的工具回执不应影响正常发包');
  assert.equal(queryRun(lookup,{...receipt,content:err+' 补充记录'}).sync.lookup_result.result,err+' 补充记录');
  assert.equal(queryRun(lookup,{...receipt,content:err},{tools:[{type:'function',function:{name:'context'}}]}).messages.some(m=>m.tool_call_id===receipt.tool_call_id),true);
  const signed=structuredClone(lookup);
  signed.tool_calls[0].extra_content={google:{thought_signature:'signature'}};
  for(const args of [
    [lookup,receipt,{tools:[{type:'function',function:{name:'context'}}]}],
    [lookup,receipt,{functions:[{name:'context'}]}],
    [lookup,receipt,{custom_include_body:'tools: [{name: context}]'}],
    [signed],[{...lookup,thoughtSignature:'opaque'}],[{...lookup,content:'有正文'}],
    [lookup,{...receipt,signature:'opaque'}],[lookup,{...receipt,tool_call_id:'other'}],
    [call('station-query'),receipt],[lookup,receipt,{}, {...now,name:'speaker'}],
  ]) assert.equal(queryRun(...args).sync.lookup_result,undefined);
}

console.log('多轮时序、失败隔离与旧工具记录通过 '+checked+' 组');
