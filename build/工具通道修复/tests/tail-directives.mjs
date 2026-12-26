// 定向回归测试：分层对话末尾 call_sync_final 的默认瘦身、toolDirectives 白名单与零丢失不变量。
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const sha = s => createHash('sha256').update(s).digest('hex').slice(0, 12);

const ctx = {
  mainApi: 'openai', chatId: 'tail-demo', chat: [], name1: '玩家',
  ToolManager: { tools: [] }, canPerformToolCalls: () => true,
  chatCompletionSettings: { function_calling: true, reasoning_effort: 'high', openai_max_context: 128000 }
};
const wire = { ready: true, hook: {}, endpoint: '/api/backends/chat-completions/generate' };
const files = [
  'src/word-range.js', 'src/advanced.js', 'src/context.js', 'src/response.js',
  '工具通道修复/channel.js', '工具通道修复/turn-history.js',
  '工具通道修复/form-history.js', '工具通道修复/session.js',
];
const ch = vm.runInNewContext(files.map(read).join('\n') + ';HeminiToolBody', {
  W: { Response, Headers, DOMException }, heminiWire: wire, runtimeDisposed: false, adapter: { getST: () => ctx }
});

class Stream {
  constructor(type = 'normal') {
    Object.assign(this, {
      abortController: new AbortController(), type, messageId: -1,
      isStopped: false, isFinished: false, generator: this.nullStreamingGeneration
    });
  }
  generate() {}
  nullStreamingGeneration() {}
}

async function runCase({ messages, floor, playerMes, toolDirectives, toolContext = false, post = '', stream = false, mergeRetry = false, withWorldPair = null }) {
  ctx.chat = [];
  if (typeof floor === 'number' && typeof playerMes === 'string') {
    ctx.chat[floor] = { is_user: true, mes: playerMes };
  }
  ctx.extensionPrompts = {};
  ctx.streamingProcessor = new Stream('normal');
  const data = {
    type: 'normal', stream, model: 'pg-gemini-4-neon', chat_completion_source: 'custom',
    custom_prompt_post_processing: post, reasoning_effort: 'high', messages: messages.slice(),
  };
  const turn = {
    type: 'normal', floor: floor ?? 1,
    report: { mode: 'full', trusted: true, notes: [], metrics: { estimate: 100 } },
    scope: { chat: ctx.chat, key: '["tail-demo",null,null]' }, result: { upstream: 'unknown' }
  };
  const draft = { valid: true, mixed: false };
  if (withWorldPair) {
    const userMsg = data.messages[data.messages.length - 1];
    const worldEntry = { role: 'user', content: withWorldPair };
    ctx.extensionPrompts.customDepthWI_0_1 = { position: 1, depth: 0, role: 1, value: withWorldPair };
    data.messages.push(worldEntry);
    draft.worlds = [{ position: 4, role: 1, depth: 0 }];
    draft.pins = new Map([[userMsg, { id: 'chatHistory-1', role: 'user', text: userMsg.content }], [worldEntry, { id: 'chatHistory-2', role: 'user', text: worldEntry.content }]]);
  }
  const cfg = {
    toolBody: true, toolSession: true, toolForms: true, toolContext,
    forwardEffort: true, clean: 'standard',
    ...(toolDirectives === undefined ? {} : { toolDirectives }),
  };
  const before = JSON.stringify(data);
  const packets = [];
  const controller = ctx.streamingProcessor.abortController;
  try {
    ch.configure(ctx, data, turn, draft, cfg, {});
    await wire.hook.take(wire.endpoint, { body: before, signal: controller.signal }, async (_, opts) => {
      packets.push(JSON.parse(opts.body));
      if (mergeRetry && packets.length === 1) return new Response('consecutive assistant messages', { status: 400 });
      return new Response('{}', { status: 200 });
    });
    assert.equal(packets.length, mergeRetry ? 2 : 1);
    const packet = packets[0];
    const init = packet.messages.find(m => m.tool_call_id === 'call_init_context_00');
    const tail = packet.messages.at(-1);
    assert.equal(tail.tool_call_id, 'call_sync_final');
    if (mergeRetry) assert.deepEqual(packets[1].messages.at(-1), tail);
    return { packet, init, tail, sync: JSON.parse(tail.content) };
  } finally {
    controller.abort();
    ch.clear();
  }
}

const baseSys = [
  '<narrative_charter>测试总纲</narrative_charter>',
  '<slate_cot>思维链规范</slate_cot>',
  '<scene_clock_rule>时间栏规范</scene_clock_rule>',
  '<guided_options_rule>选项规范</guided_options_rule>',
].join('\n\n');

const heavyD0System = [
  '<status_current_variables>\nHP: 100\nMP: 50\n' + '状态条目=数值\n'.repeat(120) + '</status_current_variables>',
  '在每次回复末尾，必须使用以下模板输出：\n<UpdateVariable>\n<UpdateAnalysis>分析变量变化</UpdateAnalysis>\n<JSONPatch>[{"op":"replace","path":"/HP","value":90}]</JSONPatch>\n</UpdateVariable>',
  '<format>\n必须按以下格式输出：\n<UpdateVariable>\n<JSONPatch>[{"op":"move","from":"/a","path":"/b"}]</JSONPatch>\n</UpdateVariable>\n</format>',
  '<%_\nconst 装备 = _.get(data, "人物.装备列表", {});\n\n// 保留名称和标签\nconst equip = _.mapValues(装备, x => _.omit(x, ["品级"]));\n%>',
  '<%_ if (a) {\n%> text <%_\n// 每轮必须输出 <foo> 格式\n\n%>',
  '每轮输出 {{addvar::hp::1}} <bar>状态</bar>',
  '<foo>未闭合的段落\n<foo>同行闭合</foo>',
  '请务必遵守变量更新规则：每轮用 _.set("hp", 80) 更新变量。',
  '每轮回复末尾请加上 <UpdateVariable> 更新变量。',
  '<update>[{"op":"replace","path":"/affection","value":65}]</update>',
  '<status_block>\n时间: 傍晚\n地点: 茶室\n人物: 林知夏\n情绪: 紧张，不要打扰\n</status_block>',
  '```json\n{"hp": 100, "use": true, "format": "v1"}\n```',
  '| 角色 | 好感 | 地点 |\n|---|---|---|\n| 林知夏 | 60 | 茶室 |\n| 温岚 | 45 | 港口 |',
  'HP: 100\nMP: 45\n好感度: 62\n精力: 80%\n金币: 1200',
  '时间: 傍晚\n地点: 茶室\n人物: 林知夏\n情绪: 紧张',
  'Because of the rain<br>she stayed at the cottage.',
  '<author_note>林知夏今天感冒了，绝对不要提起港口的事。</author_note>',
  '旧港口的建筑结构必须保留原貌。',
  '<archived_volumes>\n[第 1～6 楼] 主角在茶室见到林知夏，约定不要泄露旧航线的秘密。\n</archived_volumes>',
  '<hemini_story_archive>\n【剧情防遗忘档案】主角不要泄露标签里的旧秘密。\n</hemini_story_archive>',
  '世界观设定长段：' + '旧港口的雾总在潮水退去时最浓。'.repeat(50),
  '---',
  '每轮必须用 <now_plot>...</now_plot> 包裹正文，并在末尾附上 <action>...</action> 行动栏。',
].join('\n\n');

const makeHeavyMessages = (extra = []) => [
  { role: 'system', content: baseSys },
  { role: 'system', content: '角色卡基础设定：林知夏，港城茶室学徒。' },
  { role: 'assistant', content: '开场白段落。' },
  { role: 'system', content: '每轮请用 <d1_note>...</d1_note> 记住这是 @D1 作者注释（在玩家发言前）。' },
  { role: 'user', content: '继续' },
  { role: 'system', content: heavyD0System },
  ...extra,
];

// 只提醒本轮已启用、已生效的五栏和纯正文字数。自定义条目、冲突和关闭原样保留。
{
  const words = vm.runInNewContext(read('src/word-range.js') + '\nHeminiWords');
  const own = '<length_target>\n' + words.render(2800,3500,true) + '\n</length_target>';
  const test = async (rule, named=false) => {
    const messages = [{role:'system',content:'<narrative_charter>测试</narrative_charter>'},
      {role:'system',content:rule,...(named ? {name:'card'} : {})},{role:'user',content:'继续'}];
    const before=JSON.stringify(messages);
    const r=await runCase({messages, floor:1, playerMes:'继续'});
    assert.equal(JSON.stringify(messages),before);
    return r.sync.format_checklist || '';
  };
  const off = await test('只写正文。');
  assert(!off.includes('五栏') && !off.includes('纯正文目标'));
  for (const named of [true, false]) {
    const on = await test(baseSys+'\n'+own,named);
    assert(on.includes('【局势】【因果】【黑箱】【活人】【镜头】') && on.includes('3150 字') && on.includes('2800～3500 字'));
    assert(!on.includes('1700～2400'));
  }
  assert((await test(words.stock())).includes('1700～2400'));
  assert(!(await test(own+'\n'+words.stock())).includes('纯正文目标'));
  assert(!(await test(own.replace('只计算','手改只计算'))).includes('纯正文目标'));
  const long = '<length_target>\n' + words.render(7000,10000,true) + '\n</length_target>';
  assert.match(await test(long),/7000～10000 字.*8500 字.*至少写满 7000 字/);
  assert.match(await test(words.stock().replace('、选项与卡片变量/状态块）','与卡片变量/状态块）')),/1700～2400 字/);
  assert.match(await test(long+'\n正文后生成智能前端。'+'模板'.repeat(1200)),/7000～10000 字.*智能前端/);
  for (const s of ['请勿输出智能前端。','智能前端已关闭。','角色曾经学过智能前端。','无前端。'])
    assert(!(await test(long+'\n'+s)).includes('智能前端'));
  assert((await test('<cot_full_mode>完整</cot_full_mode>')).includes('五栏'));
}

// 1. 默认（关闭 / 省略 toolDirectives）：不复制 @D0 system，尾巴精简，完整 system 留在 init
for (const td of [false, undefined]) {
  for (const post of ['', 'semi_tools', 'merge_tools']) {
    const r = await runCase({ messages: makeHeavyMessages(), floor: 1, playerMes: '继续', toolDirectives: td, post });
    assert.equal('live_directives' in r.sync, false, '默认不附加 system live_directives');
    assert.equal(r.sync.user_input, '继续');
    assert(r.sync.format_checklist && r.sync.format_checklist.includes('<think>'), '默认保留 format_checklist');
    assert(r.sync.format_checklist.includes('角色卡与世界书约定的结构标签'), '默认保留通用卡片格式提醒');
    assert(r.tail.content.length < 360, '默认 call_sync_final 应精简，实际 ' + r.tail.content.length);
    assert(r.init.content.includes('<UpdateVariable>') && r.init.content.includes('<action>'), 'init 中完整保留原 system 内容');
  }
}

// 2. 开启 toolDirectives：只保留真正 @D0 的合规短格式块，零僵尸导语、零 EJS/JS、零状态块、零 @D1/召回泄漏
{
  const off = await runCase({ messages: makeHeavyMessages(), floor: 1, playerMes: '继续', toolDirectives: false });
  const on = await runCase({ messages: makeHeavyMessages(), floor: 1, playerMes: '继续', toolDirectives: true, stream: true, mergeRetry: true });
  assert.equal(sha(off.init.content), sha(on.init.content), '开关 toolDirectives 不得影响 call_init_context_00 前缀缓存');
  assert.equal(on.sync.live_directives, '每轮必须用 <now_plot>...</now_plot> 包裹正文，并在末尾附上 <action>...</action> 行动栏。');
  for (const banned of [
    'UpdateVariable', 'JSONPatch', '_.set', '_.get', '装备列表', 'status_current_variables',
    'status_block', '必须使用以下模板输出', '必须按以下格式输出', '林知夏 | 60', '好感度: 62',
    '时间: 傍晚', 'cottage', 'author_note', '旧港口的建筑结构', 'archived_volumes',
    'hemini_story_archive', '旧港口的雾', 'd1_note', '---', '"op":"replace"', '"format": "v1"',
  ]) {
    assert(!on.sync.live_directives.includes(banned), '不应混入非格式、变量、EJS、@D1 或召回块：' + banned);
  }
}

// 3. echo_radar 独立于 toolDirectives，跨轮不破前缀缓存
{
  const mA = makeHeavyMessages([{ role: 'system', content: '<echo_radar>近几轮高频词：顺手、嗤笑</echo_radar>' }]);
  const mB = makeHeavyMessages([{ role: 'system', content: '<echo_radar>近几轮高频词：揉了揉、挑眉</echo_radar>' }]);
  const rA = await runCase({ messages: mA, floor: 1, playerMes: '继续', toolDirectives: false });
  const rB = await runCase({ messages: mB, floor: 1, playerMes: '继续', toolDirectives: false });
  assert.equal(sha(rA.init.content), sha(rB.init.content), 'echo_radar 变化不影响前缀缓存');
  assert.equal(rA.sync.echo_guard, '近几轮高频词：顺手、嗤笑');
  assert.equal(rB.sync.echo_guard, '近几轮高频词：揉了揉、挑眉');
  assert.equal('live_directives' in rA.sync, false);
}

// 4. 玩家发言后的 trailing user 消息：零静默丢失不变量（含与 Hemini 同名标签、带外框/人名前缀玩家原话、超预算保序回流）
{
  const statusUser = '<status_current_variables>HP: 88, 地点: 码头</status_current_variables>';
  const updateUser = '<UpdateVariable><JSONPatch>[{"op":"replace","path":"/HP","value":88}]</JSONPatch></UpdateVariable>';
  const mixedUser = '<status_current_variables>HP: 88</status_current_variables>\n请用 <小剧场>...</小剧场> 写彩蛋。';
  const tableUser = '| 项目 | 值 |\n|---|---|\n| 体力 | 80 |\n| 理智 | 90 |';
  const jsonUser = '```json\n{"hp":88,"scene":"dock"}\n```';
  const collidingTagUser = '<writing_style>请用古风格式输出</writing_style>';
  const shortFmtUser = '请用 <小剧场>...</小剧场> 在文末补充一段彩蛋。';

  for (const blob of [statusUser, updateUser, mixedUser, tableUser, jsonUser]) {
    const msgs = [
      { role: 'system', content: baseSys },
      { role: 'assistant', content: '开场。' },
      { role: 'user', content: '<user_input>玩家：我推开门。</user_input>' },
      { role: 'user', content: blob },
    ];
    const r = await runCase({ messages: msgs, floor: 1, playerMes: '我推开门。', toolDirectives: false });
    assert.equal(r.sync.user_input, '<user_input>玩家：我推开门。</user_input>');
    assert.equal(r.sync.live_world_state, blob, 'trailing user 数据块必须完整保留在 live_world_state');
    assert.equal('live_directives' in r.sync, false);
  }

  // 与 Hemini 标签同名的 trailing user 指令不得被 stripHeminiBlocks 删掉
  for (const userDir of [shortFmtUser, collidingTagUser]) {
    const msgs = [
      { role: 'system', content: baseSys },
      { role: 'assistant', content: '开场。' },
      { role: 'user', content: '我推开门。' },
      { role: 'user', content: userDir },
    ];
    const r = await runCase({ messages: msgs, floor: 1, playerMes: '我推开门。', toolDirectives: false });
    assert.equal(r.sync.live_directives, userDir, 'trailing user 短格式指令不得被剥离丢失');
  }

  // 多条 trailing user 消息（含普通世界资料 + 超过 800 字的短格式指令）：连续尾取 + 原顺序回流，0 字节丢失
  {
    const mk = (tag, n) => `请用 <${tag}>...</${tag}> 写段说明：` + '格式细节。'.repeat(n);
    const d1 = mk('blockA', 15);  // ~100
    const d2 = mk('blockB', 110); // ~575
    const wMid = '普通场景背景资料：码头停着三艘木船。';
    const d3 = mk('blockC', 95);  // ~500
    const msgs = [
      { role: 'system', content: baseSys },
      { role: 'assistant', content: '开场。' },
      { role: 'user', content: '我推开门。' },
      { role: 'user', content: d1 },
      { role: 'user', content: d2 },
      { role: 'user', content: wMid },
      { role: 'user', content: d3 },
    ];
    const r = await runCase({ messages: msgs, floor: 1, playerMes: '我推开门。', toolDirectives: false });
    assert.equal(r.sync.live_directives, d3, '连续尾取：d2+d3 超 800 时不跳过 d2 捡 d1');
    assert.equal(r.sync.live_world_state, [d1, d2, wMid].join('\n\n'), '溢出回流保持原始时间顺序且 0 字节丢失');
  }
}

// 5. XML 切分与真实卡片常见写法的完整边界（行内多行 XML、空标签 <br>、嵌套同名标签、冒号导语绑定模板、P2 中文措辞）
{
  const bigSingle = '每轮必须用 <story>...</story> 输出，' + '补充格式约束说明。'.repeat(70);
  assert(bigSingle.length > 600);
  const d0 = [
    bigSingle,
    '<br>\n每轮回复末尾添加 <cg>场景名</cg>。',
    '<format>请遵守以下规则：\n\n<block>外层\n<block>内层</block>\n每轮需带 <panel>...</panel></block></format>',
    '请严格按以下格式输出：\n\n<diary>\n日期｜天气\n</diary>',
    '请在文末附带 <summary>...</summary> 摘要。',
    '不要输出 <status>，只写纯故事正文。',
  ].join('\n\n');
  const msgs = [
    { role: 'system', content: baseSys },
    { role: 'assistant', content: '开场。' },
    { role: 'user', content: '看他一眼。' },
    { role: 'system', content: d0 },
    { role: 'user', content: '请用 <epilogue>...</epilogue> 写尾声。' },
  ];
  const r = await runCase({ messages: msgs, floor: 1, playerMes: '看他一眼。', toolDirectives: true });
  assert(!r.sync.live_directives.includes('<story>'), '超过 600 字的单块必须跳过');
  assert(r.sync.live_directives.includes('<cg>场景名</cg>'), '<br> 空标签不得吞掉后续规则');
  assert(r.sync.live_directives.includes('<format>请遵守以下规则：\n\n<block>外层\n<block>内层</block>\n每轮需带 <panel>...</panel></block></format>'), '行内多行与嵌套同名 XML 完整保留');
  assert(r.sync.live_directives.includes('请严格按以下格式输出：\n\n<diary>\n日期｜天气\n</diary>'), '冒号导语与紧随 XML 模板保持整体不斩首');
  assert(r.sync.live_directives.includes('<summary>...</summary>'), '支持「文末附带」措辞');
  assert(r.sync.live_directives.includes('不要输出 <status>'), '原样保留否定格式要求');
  assert(r.sync.live_directives.endsWith('请用 <epilogue>...</epilogue> 写尾声。'), '顺序为 system 在前、trailing user 在后');
  assert(r.sync.live_directives.length <= 800);
}

// 6. 与 worldPair（depth-0 user 世界书）在 toolContext=false / true 下的协同
for (const toolContext of [false, true]) {
  for (const td of [false, true]) {
    const worldText = '港口钟楼敲响了七下。';
    const msgs = [
      { role: 'system', content: baseSys },
      { role: 'assistant', content: '开场。' },
      { role: 'system', content: '每轮末尾附上 <action>...</action>。' }, // @D1，不在玩家之后
      { role: 'user', content: '抬头看钟楼。' },
    ];
    const r = await runCase({ messages: msgs, floor: 1, playerMes: '抬头看钟楼。', toolDirectives: td, toolContext, withWorldPair: worldText });
    assert.equal(r.sync.user_input, '抬头看钟楼。');
    assert.equal('live_directives' in r.sync, false);
    if (toolContext) {
      assert(r.packet.messages.some(m => m.tool_call_id === 'call_context_1' && m.content === worldText));
      assert.equal('live_world_state' in r.sync, false);
    } else {
      assert.equal(r.sync.live_world_state, worldText);
    }
  }
}

console.log('末尾格式强化（toolDirectives）定向回归测试全部通过：默认精简、白名单过滤、XML 嵌套、EJS/@D1 隔离与零丢失验证完成。');
