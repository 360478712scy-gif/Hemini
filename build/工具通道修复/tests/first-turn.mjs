// 与外部回归工具同一入口，全部数据均为测试用例。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const src = readFileSync(new URL('../channel.js', import.meta.url), 'utf8');
const anchor = '  const compat = (() => {';
const i = src.indexOf(anchor), j = src.indexOf('    let pending;', i);
assert(i >= 0 && j > i);
const {buildRequest, TOOL_DEFS, SLATE_START, definitions} = vm.runInNewContext('(()=>{'+src.slice(i+anchor.length,j)+';return {buildRequest,TOOL_DEFS,SLATE_START,definitions};})()');
// 开场资料与本轮输入分离，历史只交付一次。下方逐项验证消息顺序。发包策略和诊断改动不得无意改变模型看到的内容。
import { createHash } from 'node:crypto';
// 将旧楼恢复与其余发包逻辑分开校验。消息组装、输入和工具定义沿用 1.2.15 的内容。
const recovery = src.indexOf('  function restoreHistory(messages,chat)',i);
const request = src.indexOf('  function buildRequest(data, opts',recovery);
assert(i < recovery && recovery < request && request < j);
const digest = value => createHash('sha256').update(value).digest('hex');
assert.equal(digest(src.slice(i,recovery)+src.slice(request,j)),'c7bca8eabce1b3ef7b34b8ff0c728ce1caf0b5bc4effda4839f0fe078f029370');
assert.equal(digest(src.slice(recovery,request)),'55058e518c974c3e302ea95170f9e0a861852ae0d04848bba342d33edacd79fb');
const world='<narrative_charter>规则</narrative_charter>\n<world>  站台\n\t风向</world>';
const sys = content => ({role:'system',content});
const user = content => ({role:'user',content});
const reply = content => ({role:'assistant',content});
const latest = '「几点开车？」\n<我的标签> A & B </我的标签>';
function check(history,opts={},tail=[]) {
  const input = {messages:[sys(world),...history,user(latest),...tail]};
  const before=JSON.stringify(input);
  const {messages,pairs}=buildRequest(input,opts);
  assert.equal(JSON.stringify(input),before);
  assert(messages.find(m=>m.tool_call_id==='hm_scene_start').content.includes([world,...history.filter(m=>m.role==='system').map(m=>m.content)].join('\n\n')));
  const seen=new Set(), timeline=[];
  const append=(role,content)=>{
    if (!content) return;
    if (role==='user' && timeline.at(-1)?.role==='user') timeline.at(-1).content+='\n\n'+content;
    else timeline.push({role,content});
  };
  for (const [n,m] of messages.entries()) {
    if(m.role==='tool') assert.equal(messages[n-1].tool_calls[0].id,m.tool_call_id);
    if(n>=5 && m.role==='user') append('user',m.content);
    if(!m.tool_calls) continue;
    const [call]=m.tool_calls;
    assert(!seen.has(call.id));
    seen.add(call.id);
    const ack=messages[n+1];
    assert.equal(ack.tool_call_id,call.id);
    assert.equal(ack.name,call.function.name);
    if (call.function.name==='hemini_reply') {
      const {reply_text}=JSON.parse(call.function.arguments);
      const {user_input}=JSON.parse(ack.content);
      append('assistant',reply_text);
      append('user',user_input);
    }
  }
  assert.equal(pairs,seen.size-2);
  const actual=timeline.splice(0);
  for(const m of history) if(m.role!=='system') append(m.role,m.content);
  assert.deepEqual(actual,timeline,'还原后的问答顺序必须与原历史相同');
  const sync=JSON.parse(messages.at(-1).content);
  assert.equal(sync.user_input,latest);
  assert.equal(messages.filter(m=>m.role==='tool'&&m.tool_call_id==='hm_scene_turn').length,1);
  return sync;
}
check([]);
check([reply('开场'),user('1'),user('2'),reply('3'),sys('  天气\n晴朗  '),reply('4'),user('5')]);
check([user('  上次\n“输入” '),reply(' <panel>\\t"\\</panel> ')],{lightRoute:true});
check(Array.from({length:1000},(_,n)=>(n%2 ? reply : user)('第 '+n+' 条')));
const table='| 车站 | 车次 |\n|---|---|\n| 北京 | A1 |';
const s=check([reply('开场')],{pinPlayer:latest},[user(table)]);
assert(s.scene_updates?.includes(table)||s.live_directives?.includes(table));
// 没有本轮输入时仍须建立两层资料记录，原助手发言必须完整保存在历史中。
for (const input of [[reply('结束')], [sys(world),reply('结束')], [sys(world)], [sys(world),user('上一轮'),reply('结束')]]) {
  const before = JSON.stringify(input);
  const {messages, pairs} = buildRequest({messages:input}, {pinPlayer:'上一轮'});
  assert.equal(JSON.stringify(input), before);
  const history = input.filter(m => m.role === 'assistant');
  assert.equal(pairs, history.length);
  const ids = new Set(), got = [], users = [];
  for (const [index, m] of messages.entries()) {
    if (index>=5 && m.role==='user') users.push(m.content);
    if (m.role === 'tool') assert.equal(messages[index-1].tool_calls[0].id, m.tool_call_id);
    if (!m.tool_calls) continue;
    const [call] = m.tool_calls, ack = messages[index+1];
    assert.ok(!ids.has(call.id));
    ids.add(call.id);
    assert.equal(ack.role, 'tool');
    assert.equal(ack.tool_call_id, call.id);
    assert.equal(ack.name, call.function.name);
    if (call.function.name === 'hemini_scene') {
      if (call.id === 'hm_scene_start') {
        assert.equal(JSON.parse(call.function.arguments).query, 'opening');
        if (input[0].role === 'system') assert.ok(ack.content.includes(world));
      } else {
        assert.equal(call.id, 'hm_scene_turn');
        assert.equal(JSON.parse(call.function.arguments).query, 'sync');
        assert.equal(ack, messages.at(-1));
        assert.ok(!Object.hasOwn(JSON.parse(ack.content), 'user_input'), '不能把历史输入当作本轮发言');
      }
    } else {
      assert.equal(call.function.name, 'hemini_reply');
      const value=JSON.parse(ack.content).user_input;
      if (value) users.push(value);
      got.push(JSON.parse(call.function.arguments).reply_text);
    }
  }
  assert.ok(ids.has('hm_scene_start') && ids.has('hm_scene_turn'));
  assert.deepEqual(got, history.map(m => m.content));
  assert.deepEqual(users,input.filter(m=>m.role==='user').map(m=>m.content));
}
console.log('发布版组包核对通过，覆盖无玩家开场、连续发言、深插规则、附表和 500 轮长聊。');

{
  const input=[sys(world)];
  for (let i=1;i<=30;i++) input.push(reply('剧情'+i),user('选择'+i));
  const {messages}=buildRequest({messages:input});
  const history=messages.flatMap(m=>m.tool_calls||[]).filter(c=>c.function.name==='hemini_reply').map(c=>JSON.parse(c.function.arguments));
  assert.equal(history.length,30);
  assert.ok(history.every(h=>h.turn_note===''), '旧回合只保留正文，辅助字段不带入下一轮');
  assert.deepEqual(Array.from(TOOL_DEFS,t=>t.function.name),['hemini_reply','hemini_scene']);
  assert.deepEqual(Array.from(TOOL_DEFS[0].function.parameters.required),['turn_note','reply_text']);
  assert.ok(history.every((h,i)=>h.reply_text==='剧情'+(i+1)));
  assert.equal(JSON.parse(messages.at(-1).content).user_input,'选择30');
}

// 单列场记只处理内置标准五栏，不改写原消息、卡片同名格式和用户自选的完整模式。
{
  const stock=SLATE_START+'\n【局势】【因果】【黑箱】【活人】【镜头】\n</slate_cot>';
  for (const [prompt,on] of [[stock,true],['',false],['<slate_cot>自定</slate_cot>',false],[stock+'\n<cot_full_mode>完整</cot_full_mode>',false]]) {
    const d={messages:[sys(world),sys(prompt),user('初次输入'),reply('上次正文'),user(latest)]};
    const before=JSON.stringify(d);
    const out=buildRequest(d);
    assert.equal(out.sceneBrief,on);
    assert.equal(JSON.stringify(d),before);
    const payload=JSON.stringify(out.messages);
    assert.equal(payload.includes('scene_brief'),on);
    assert.equal(payload.includes('动笔前思维链'),!on && prompt.includes('动笔前思维链'));
    assert(payload.includes('上次正文'));
    assert.equal((payload.match(/几点开车/g)||[]).length,1);
    const [r,c]=definitions('book',out.sceneBrief);
    assert.equal(c.function.name,'book');
    assert.deepEqual([...r.function.parameters.required],[on?'scene_brief':'turn_note','reply_text']);
    if (!on) assert.equal(JSON.stringify(r),JSON.stringify(TOOL_DEFS[0]));
  }
}
