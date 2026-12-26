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
  assert.equal(wire.at(-1).tool_call_id,'call_sync_final');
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
  assert.equal(skipped,0);assert(wire.some(m=>m.tool_calls?.some(t=>JSON.parse(t.function.arguments).game_content===text)));
  assert(!failedHistory([{mes:retry.content,is_user:true},{mes:text}],1));
}
const quote=u('请原样复述'+fail);
assert.equal(send([quote,ai(fail)]).skipped,0);
assert.equal(send([first,ai(fail)],{protect:new Set([fail])}).skipped,0);
assert.equal(send([first,{...ai(fail),thoughtSignature:'keep'}]).skipped,0);
assert.equal(send([first,{...ai(fail),name:'乙'}]).skipped,1);
assert.equal(send([first,ai(fail),retry,ai(fail)]).skipped,2);
assert.equal(send([first,ai(fail),retry,second]).skipped,1);
assert(!send([first,second]).wire.some(m=>m.tool_calls?.some(t=>JSON.parse(t.function.arguments).game_content==='')));
for (const tail of [[call('x')],[result('orphan')],[call('a','b'),result('a')],[call('a'),result('b')],
   [call('a'),result('a'),call('a'),result('a')],[call('a','a'),result('a'),result('a')]]) {
  const {incomplete,wire}=send([...evidence,...tail]);
  assert.equal(incomplete,1);
  const docs=wire.filter(m=>m.role==='tool' && m.tool_call_id.startsWith('call_context_history_'));
  assert.equal(docs.length,1);
  assert.deepEqual(JSON.parse(docs[0].content).incomplete_tool_history,tail.slice(tail.length===4?2:0));
}
const block=[call('clock-a','clock-b'),result('clock-b'),result('clock-a')];
const ok=send([first,...block,second]);
assert.equal(ok.incomplete,0);
for(const m of block)assert.equal(ok.wire.filter(x=>x===m).length,1);
console.log('多轮时序、失败隔离与旧工具记录通过 '+checked+' 组');
