// 只模拟宿主发包和回包。所有消息、签名及附件均为合成数据。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { isDeepStrictEqual } from 'node:util';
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

const own = 'hemini_reply', reply = { role: 'assistant', content: null, tool_calls: [
  {type: 'function', index: 0, id: 'test', function: {name: own, arguments: '{"reply_text":"到站"}'}}
]};
const sys = content => ({role: 'system', content});
const player = content => ({role: 'user', content});
const assistant = content => ({role: 'assistant', content});
const charter = sys('<narrative_charter>测试总纲</narrative_charter>');
const user = player('synthetic-user-0017');
const note = assistant('[At the very end of the reply, monitor these stats related to the role being played by Demo:'.padEnd(6173, 'x') + ']');
const tail = [
  charter, ...Array.from({length: 10}, (_, i) => sys('前置资料' + i)),
  player('测试一'), assistant('回合一'), player('测试二'), assistant('回合二'), player('测试三'),
  user, note, ...Array.from({length: 13}, (_, i) => sys('后置资料' + i))
];
assert.equal(tail.length, 31);
assert.equal(tail[16].content.length, 19);
assert.equal(tail[17].content.length, 6174);
const ordinary = [charter, user, sys('附注')];
const plugin = name => ({type: 'function', function: {
  name, description: '插件测试 ' + name, parameters: {type: 'object', properties: {city: {type:'string'}}}
}});
const weather = plugin('weather'), clock = plugin('clock'), mvu = plugin('mvu_VariableUpdate_test');
const history = [charter, player('测试天气'), {
  role:'assistant', content:null, tool_calls:[{type:'function', id:'test-weather', function:{name:'weather', arguments:'{}'}}]
}, {role:'tool', tool_call_id:'test-weather', name:'weather', content:'晴'}, user];
const thirdParty = {functionCallingConfig:{mode:'AUTO'}, retrievalConfig:{latLng:{latitude:0, longitude:1}}};
const collisions = [charter, player('上次发言'), assistant('上次回复'),
  ...['hm_scene_start','hm_turn_1','hm_scene_turn','hm_scene_turn_1'].flatMap(id => [
    player('请求 ' + id),
    {role:'assistant',content:null,tool_calls:[{type:'function',id,function:{name:'weather',arguments:'{}'}}]},
    {role:'tool',name:'weather',tool_call_id:id,content:'回执 ' + id}
  ]),user];
const missing=[charter,user,{role:'assistant',tool_calls:[{type:'function',id:'station-context',
  function:{name:'context',arguments:'{"query":"时刻表"}'}}]},
  {role:'tool',tool_call_id:'station-context',content:'Error: No tool with the name "context" has been registered.'},sys('附注')];
const cases = [
  {name:'未注册查询只剔除失败记录',messages:missing,restore:true,standard:true},
  {name:'发包前加入查询工具保留原生历史',messages:missing,late:d=>{d.tools=[plugin('context')];}},
  {name:'发包前撤销查询工具恢复本轮',messages:missing,extra:{tools:[plugin('context')]},late:d=>{delete d.tools;},restore:true,standard:true},
  {name:'发包前撤销旧函数恢复本轮',messages:missing,extra:{functions:[{name:'context'}]},late:d=>{delete d.functions;},restore:true,standard:true},
  {name:'发包前撤销额外连接工具恢复本轮',messages:missing,extra:{additional_parameters:{include_body:'tools: [{name: context}]'}},late:d=>{delete d.additional_parameters;},restore:true,standard:true},

  {name: '普通生成', messages: ordinary, standard: true},
  {name: '仅系统开场', type: 'regenerate', messages: [charter, sys('开始')], opening: true},
  {name: '有用户重生成', type: 'regenerate', messages: ordinary, standard: true},
  {name: '尾随统计提示', messages: tail, standard: true, injected: true},
  {name: '同样提示缺乏来源', messages: tail},
  {name: '真实助手回复', messages: [charter, user, assistant('已抵达。'), sys('附注')], real: true},
  {name: '助手预填', messages: [charter, user, assistant('车站前')]},
  {name: '助手签名', messages: [charter, {...assistant('历史'), signature: 'test-sig'}, user]},
  {name: '尾随提示带签名', messages: tail.map(m => m === note ? {...note, thoughtSignature: 'test-thought'} : m), injected: true},
  {name: '下划线签名', messages: [charter, {...assistant('旧回复'), thought_signature:'synthetic-thought'}, user]},
  {name: '附件后追加提示', messages: [charter,user], late:d=>{
    d.messages[1].content=[{type:'text',text:user.content},{type:'image_url',image_url:{url:'data:image/png;base64,Ag=='}}];
    d.messages.push(sys('附加资料'));
  }},
  {name: '图片附件', messages: [charter, player([{type:'text',text:user.content},{type:'image_url',image_url:{url:'data:image/png;base64,AA=='}}])]},
  {name: '没有总纲', messages: [sys('资料'), user]},
  {name: '群聊', groupId: 23},
  {name: '来源未核对', trusted:false},
  {name: '同轮有后台请求', mixed:true},
  {name: '自动触发', automatic:true},
  {name: '续写', type:'continue'},
  {name: '重抽', type:'swipe', standard:true},
  {name: '宿主已合并系统消息', messages:[sys('资料甲\n' + charter.content + '\n资料乙'),user], standard:true},
  {name: '多候选', extra:{n:2}, standard:true},
  {name: '联网', extra:{enable_web_search:true}, standard:true},
  {name: '历史工具占用初始化、历史和同步编号', messages:collisions, extra:{tools:[weather]}},
  {name: '后处理保留已有工具名称', messages:history, extra:{tools:[weather],custom_prompt_post_processing:'semi_tools'}},
  {name: '成员署名与附件同名资料工具', groupId:42, messages:[charter,
    {...player('甲发言'),name:'Member_A'}, {...assistant('乙发言'),name:'Member_B'},
    {...player([{type:'text',text:'附图说明'},{type:'image_url',image_url:{url:'data:image/png;base64,Aw=='}}]),name:'Member_C'}
  ], extra:{tools:[plugin('hemini_scene'),clock]}},
  {name: '插件占用两个资料工具名', extra:{tools:[plugin('hemini_scene'),plugin('hemini_scene_1')]}, alias:'hemini_scene_2'},
  {name: '已有工具历史', messages:history, extra:{tools:[weather]}},
  {name: '宿主注册了同名工具', registered:[{name:own},{name:'hemini_scene'}], standard:true},
  {name: '同名正文工具', extra:{tools:[plugin(own)]}, standard:true},
  {name: '插件工具中夹有同名正文工具', extra:{tools:[clock,plugin(own),weather]}, standard:true},
  {name: '带同名工具的历史', messages:history.map(m=>m.role==='assistant'
    ? {...m,tool_calls:[{type:'function', id:'test-weather', function:{name:'hemini_scene',arguments:'{"city":"测试"}'}}]}
    : m.role==='tool' ? {...m,name:'hemini_scene'} : m), extra:{tools:[weather,plugin('hemini_scene'),clock]}},
  {name: '同名资料工具', extra:{tools:[plugin('hemini_scene')]}},
  {name: '发包前加入同名资料工具', late:d=>{d.tools=[plugin('hemini_scene')];}},
  {name: '初始禁选', extra:{tool_choice:'none'}, standard:true},
  {name: '发包前禁选', late:d=>{d.tool_choice='none';}, standard:true},
  {name: '插件已指定工具', extra:{tools:[clock,weather], tool_choice:{type:'function',function:{name:'clock'}}}, standard:true},
  {name: '插件 MVU 在首位', extra:{tools:[mvu,weather,clock],tool_choice:'auto'}, standard:true},
  {name: '插件 MVU 在末位', extra:{tools:[weather,clock,plugin('mvu_VariableUpdate')]}, standard:true},
  {name: '发包前插件增加 MVU', extra:{tools:[weather]}, late:d=>{d.tools.push(mvu);}, standard:true},
  {name: '发包前插件新增消息', late:d=>{d.messages.push(sys('最后的补充资料'));}},
  {name: '发包前替换消息数组与工具', extra:{tools:[clock]}, late:d=>{
    d.messages=[sys('替换资料'),...d.messages,assistant('新增提示'),sys('最后的资料')];
    d.tools.unshift(mvu); d.tool_choice='none'; d.temperature=.41;
  }},
  {name: '发包前原地修改消息内容', late:d=>{d.messages[1].content='更新后的输入';}},
  {name: '第三方工具配置', extra:{toolConfig:thirdParty,tools:[weather]}, standard:true},
  {name: '发包前设置工具配置', late:d=>{d.toolConfig=thirdParty;}, standard:true},
  {name: '指定输出格式', extra:{response_format:{type:'json_object'}}, standard:true},
  {name: '发包前指定输出格式', late:d=>{d.json_schema={name:'test',schema:{type:'object'}};}, standard:true},
  {name: '开场无总纲', type:'regenerate', messages:[sys('合成开场说明')], opening:true},
  {name: '纯助手开场', type:'regenerate', messages:[assistant('合成开场回复')], opening:true, real:true},
  {name: '关闭工具正文', disabled:true, extra:{tools:[weather],tool_choice:'none'}},
  {name: '关闭工具正文无插件', disabled:true},
  {name: '静默请求', type:'quiet', extra:{tools:[clock], tool_choice:'auto'}},
  {name: '代写请求', type:'impersonate'}
];

// 主生成必须实际调用资料工具。旧工具历史和同名插件均不能充当新生成的分层记录。
function assertLayers(messages, originals, contextName) {
  const previous = new Set(originals.flatMap(m => (m.tool_calls || []).map(call => call.id)));
  const calls = new Map(), results = new Map();
  for (const [i, m] of messages.entries()) {
    for (const call of m.tool_calls || []) {
      assert.equal(m.role, 'assistant');
      assert.ok(call.id && !calls.has(call.id), '工具调用编号缺失或重复');
      calls.set(call.id, {call, i});
    }
    if (m.role === 'tool') {
      assert.ok(calls.has(m.tool_call_id) && !results.has(m.tool_call_id), '工具回执无对应调用或重复');
      results.set(m.tool_call_id, {m, i});
    }
  }
  assert.equal(calls.size, results.size, '工具调用缺少回执');
  const contexts = [];
  for (const [id, {call, i}] of calls) {
    if (previous.has(id) || call.function?.name !== contextName) continue;
    const result = results.get(id);
    assert.equal(result.i, i + 1, '资料工具调用和回执必须相邻');
    assert.ok(result.m.content?.trim(), '资料工具回执为空');
    if (result.m.name) assert.equal(result.m.name, contextName);
    contexts.push(JSON.parse(call.function.arguments).query);
  }
  assert.equal(contexts[0], 'opening', '缺少本轮资料初始化');
  assert.equal(contexts.at(-1), 'sync', '缺少本轮资料同步');
  assert.ok(!previous.has(messages.at(-1).tool_call_id), '不能复用历史工具编号');

  // 普通文本可能位于分层记录或其 JSON 字段中。带附件、签名和工具历史的消息保留结构与相对顺序。
  const text = [];
  function collect(value) {
    if (typeof value !== 'string') return;
    text.push(value);
    if (value.startsWith('{')) {
      try { for (const field of Object.values(JSON.parse(value))) if (typeof field === 'string') text.push(field); }
      catch { /* 普通文本可从大括号起头 */ }
    }
  }
  for (const m of messages) {
    collect(m.content);
    for (const call of m.tool_calls || []) collect(call.function?.arguments);
  }
  let last = -1;
  for (const m of originals) {
    if (typeof m.content !== 'string' || m.name || m.tool_calls || m.role === 'tool' || m.signature || m.thoughtSignature || m.thought_signature) {
      last = messages.findIndex((sent, i) => i > last && isDeepStrictEqual(sent, m));
      assert.ok(last >= 0, '原消息结构丢失或顺序发生变化');
      assert.equal(messages.filter(sent => isDeepStrictEqual(sent, m)).length, 1, '原生结构重复写入');
    } else assert.ok(text.some(s => s.includes(m.content)), '未保留原消息内容');
  }
}

async function verify({
  messages = ordinary, type = 'normal', opening, injected, standard, real, groupId, alias, extra = {}, late,
  restore = false, registered = [], trusted = true, automatic = false, mixed = false, disabled = false
}, stream) {
  const requireBody = !disabled && ['normal','swipe','regenerate','continue'].includes(type);
  const packets = [], cleanupFns = [];
  const chat = messages.filter(m => m.role !== 'system').map(m => ({is_user: m.role === 'user', mes: m.content}));
  if (!real && chat.at(-1)?.is_user === false) chat.pop();
  const floor = chat.findLastIndex(m => m.is_user);
  assert.equal(floor === -1, !!opening);
  const proc = new Stream();
  proc.type = type;
  const ctx = {
    chatId: 'x', groupId, chat, mainApi: 'openai', ToolManager: {tools: registered}, streamingProcessor: proc,
    canPerformToolCalls: () => true, chatCompletionSettings: {function_calling: true},
    extensionPrompts: injected ? {test:{role:2,position:1,depth:0,value:note.content}} : {}
  };
  const W = {Function, Response, Headers, DOMException, fetch: async (_, init) => {
    packets.push(JSON.parse(init.body));
    return Response.json({choices:[{message:reply, finish_reason:'tool_calls'}]});
  }};
  const {wire, ch} = vm.runInNewContext(src + ';({wire:heminiWire,ch:HeminiToolBody})',
    {W, adapter:{getST:()=>ctx}, runtimeDisposed:false, cleanupFns, TextDecoder, TextEncoder, URL, console});
  const data = {type, stream, model:'gemini-4-neon', chat_completion_source:'makersuite', messages:structuredClone(messages), ...structuredClone(extra)};
  const turn = {type, floor, automatic, ticket:1, report:{mode:'full', trusted, notes:[]},
    scope:{chat, key:JSON.stringify([ctx.chatId, null, groupId])}, result:{upstream:'unknown'}};
  const draft = {valid:trusted, ticket:1, mixed, pins:new WeakMap(data.messages.map((m,i) =>
    [m,{id:'chatHistory-' + (i+1), role:m.role, text:m.content}]))};
  const config = {mode:'full', requireBody, toolBody:!disabled, toolSession:true, toolCoexist:true, toolDirectives:true, lightRoute:true};
  const snapshot = () => JSON.stringify({data, chat, prompts:ctx.extensionPrompts, registered});
  const before = snapshot();
  try {
    ch.configure(ctx, data, turn, draft, config, {});
    assert.equal(snapshot(), before, '配置阶段改动了原始数据');
    late?.(data);
    const sending = snapshot();
    const response = await W.fetch(wire.endpoint, {body: JSON.stringify(data), signal:proc.abortController.signal});
    assert.equal(packets.length, 1);
    const packet = packets[0], c = turn.report.channel;
    if (!requireBody) {
      assert.deepEqual(packet, data);
      assert.equal(c.path, 'direct');
      assert.equal(snapshot(), sending);
      return;
    }
    const peers = (data.tools || []).filter(t => t.function?.name !== own);
    const ids = peers.map(t => t.function.name);
    assert.equal(packet.tools?.filter(t => t.function?.name === own).length, 1, c.reason || '缺少正文工具');
    assert.deepEqual(packet.tools.slice(0, peers.length), peers, '插件工具定义或顺序发生变化');
    const contextName = alias || (ids.includes('hemini_scene') ? 'hemini_scene_1' : 'hemini_scene');
    assert.deepEqual(packet.tools.map(t => t.function.name), [...ids, own, contextName]);
    if (restore) {
      assert.equal(packet.messages.some(m=>m.tool_call_id==='station-context'),false);
      assert(!JSON.stringify(packet.messages).includes('has been registered.'));
      assert.equal(JSON.stringify(packet.messages).split(user.content).length,2);
    }
    assertLayers(packet.messages, restore ? ordinary : data.messages, contextName);
    assert.deepEqual(packet.tool_choice, peers.length ? 'required' : {type:'function', function:{name:own}});
    assert.deepEqual(packet.toolConfig?.functionCallingConfig, {mode:'ANY', allowedFunctionNames:[...ids,own]});
    if (data.toolConfig?.retrievalConfig)
      assert.deepEqual(packet.toolConfig?.retrievalConfig, data.toolConfig.retrievalConfig, '意外删除插件的检索配置');
    for (const k of ['n','enable_web_search','temperature','response_format','json_schema'])
      if (Object.hasOwn(data,k)) assert.deepEqual(packet[k], data[k], '丢失参数 ' + k);
    assert.equal(c.sent, true);
    assert.equal(c.compat, true);
    if (standard) {
      assert.ok(packet.tools.some(t => t.function?.name === contextName));
      const last = packet.messages.at(-1);
      assert.equal(last.tool_call_id, 'hm_scene_turn');
      const sync = JSON.parse(last.content);
      assert.equal(sync.user_input, user.content);
      const init = packet.messages.find(m => m.tool_call_id === 'hm_scene_start')?.content || '';
      for (const m of messages.filter(m => m.role === 'system')) assert.ok(init.includes(m.content), '系统消息丢失');
      if (injected) {
        assert.ok(init.includes(note.content) || sync.live_directives?.includes(note.content), '第 18 条必须完整保留');
        for (const m of packet.messages) {
          if (m.role === 'assistant') assert.ok(!JSON.stringify(m).includes(note.content), '不能误作历史助手正文');
        }
      }
    }
    if (stream) {
      proc.generator = async function*(){yield {text:'',toolCalls:[reply.tool_calls]};};
      assert.equal((await proc.generate()).text, '到站');
    } else assert.equal((await response.json()).choices[0].message.content, '到站');
    assert.equal(c.path, 'tool');
    assert.notEqual(c.reason, '总纲或末条发言不符合条件');
    assert.equal(snapshot(), sending, '发包时改动了宿主当前的数据');
  } finally {
    proc.abortController.abort();
    ch.clear();
  }
}

const failures = [];
for (const c of cases) for (const stream of [false,true]) {
  try { await verify(c, stream); }
  catch (e) { failures.push(c.name + (stream ? ' 流式' : ' 普通') + ' ' + e.message.slice(0,160).replace(/\n+/g, ' ') + ' ' + (e.stack.match(/main-tools\.mjs:\d+:\d+/)?.[0] || '')); }
}
if (failures.length) throw Error(failures.join('\n'));
console.log('主请求工具发包、回包及消息保留检查通过，共 ' + cases.length * 2 + ' 项');
