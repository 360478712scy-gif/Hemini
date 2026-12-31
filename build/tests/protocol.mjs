import { testTurnState } from './turn-state.mjs';
import { testLayers, testDisplay } from './layers.mjs';
import { testLongMemory } from './long-memory.mjs';
import { testArchiveRecovery } from './archive-recovery.mjs';
import { sampleCases } from './recovery-cases.mjs';
import { testRetry } from './retry.mjs';
import { testStream } from './stream.mjs';
import { checkRequestBaseline, checkDirectRequests } from './request-baseline.mjs';
import vm from 'node:vm';
import { performance } from 'node:perf_hooks';
import { render } from './pipeline.mjs';

export async function testProtocol({ panelCode, win, stCtx: ctx, storage, preset, version, check, extPrompts }) {
  const copy = structuredClone, sig = JSON.stringify;
  const events = 'GENERATION_STARTED GENERATION_AFTER_COMMANDS WORLDINFO_ENTRIES_LOADED WORLD_INFO_ACTIVATED CHAT_COMPLETION_PROMPT_READY GENERATE_AFTER_DATA CHAT_COMPLETION_SETTINGS_READY STREAM_TOKEN_RECEIVED MESSAGE_RECEIVED CHARACTER_MESSAGE_RENDERED GENERATION_STOPPED GENERATION_ENDED TOOL_CALLS_PERFORMED CHAT_CHANGED OAI_PRESET_CHANGED_AFTER MESSAGE_SWIPED MESSAGE_EDITED MESSAGE_UPDATED MESSAGE_SWIPE_DELETED MESSAGE_DELETED'.split(' ');
  events.push('MAIN_API_CHANGED', 'APP_READY');
  let serial = 0, rawCalls = 0, saves = 0;
  let virtualNow = 0;
  class TestClock extends Date { static now() { return Date.now() + virtualNow; } }
  const listeners = new Map(), timers = new Map();
  const fire = (key, ...args) => {
    const promises = [...listeners.get(key)].map(f => f(...args)).filter(result => result?.then);
    if (promises.length) return Promise.all(promises);
  };
  const advance = async ms => {
    for (const [i, task] of [...timers]) if (timers.has(i) && task.ms === ms) { timers.delete(i); await task.fn(); }
  };
  const oai = copy(preset);
  const user = (text = '这轮用户的话') => ({ is_user: true, name: '玩家', mes: text });
  const ai = (text = '窗边的猫睁开了眼。') => ({ is_user: false, name: '角色', mes: text });
  Object.assign(ctx, {
    chatId: 'local', characterId: 5, groupId: null, name1: '玩家', chat: [ai(), user()], chatMetadata: {},
    powerUserSettings: { auto_continue: { enabled: false } }, chatCompletionSettings: oai,
    promptManager: {}, eventTypes: Object.fromEntries(events.map(k => [k, k])),
    eventSource: {
      on(k, fn) { if (!listeners.has(k)) listeners.set(k, new Set()); listeners.get(k).add(fn); },
      removeListener(k, fn) { listeners.get(k)?.delete(fn); },
    },
    saveChat: async () => { saves++; },
    saveMetadata: async () => { throw Error('不要重复保存'); },
    generate: async type => { if (type === 'continue') rawCalls++; },
  });
  for (const k of events) listeners.set(k, new Set());
  storage.clear();
  Object.assign(win, {
    setTimeout(fn, ms) { const id = ++serial; timers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    fetch: () => { throw Error('测试禁止外联'); },
  });
  let semantic, repair;
  // 仅在测试沙箱里引出检索实例。正式脚本不公开连接和密钥。
  const observeModel = model => { semantic = model; };
  panelCode = panelCode.replace('const semantic = createSemanticSearch();', '$& observeModel(semantic);');
  panelCode = panelCode.replace('return { repair, boundaries, install, tidy, view,', 'observeRepair(repair); $&');
  const observeRepair = fn => { repair = fn; };
  const startup = () => {
    vm.runInNewContext(panelCode, { ...win, observeModel, observeRepair, console, URL, TextEncoder, Uint8Array, Uint32Array, DataView, performance, Promise, Date:TestClock });
    return win.__heminiPanelRuntime;
  };
  const fetchBefore = win.fetch;
  const mountedStyles = new Set();
  const head = win.document.head, addStyle = head.appendChild;
  head.appendChild = node => {
    if (node.id === 'hemini-native-view') mountedStyles.add(node);
    return addStyle.call(head, node);
  };
  const styles = () => [...mountedStyles].filter(node => node.parentNode === head).length;
  let rt = startup(), api = rt.getProtocol(), se = rt.getSummaryEngine();
  fire('APP_READY'); fire('CHAT_CHANGED');
  check(styles() === 1, '原生思考只挂一份局部显示规则');
  ctx.mainApi = 'textgenerationwebui'; fire('MAIN_API_CHANGED');
  check(styles() === 0, '切换非聊天补全接口后撤下规则');
  ctx.mainApi = 'openai'; fire('MAIN_API_CHANGED');
  const ownPrompts = oai.prompts;
  oai.prompts = []; fire('OAI_PRESET_CHANGED_AFTER');
  check(styles() === 0, '不影响其他预设');
  oai.prompts = ownPrompts; fire('OAI_PRESET_CHANGED_AFTER');
  api.setConfig({ mode: 'off' });
  check(styles() === 1, '原生模式不改变本地显示偏好');
  api.setConfig({ mode: 'full' });
  const removedKeys = ['toolBody','lightRoute','toolForms','toolContext','toolHistory','toolSession','toolCoexist','toolDirectives','forwardEffort'];
  const oldPreferences = Object.fromEntries(removedKeys.map(k=>[k,true]));
  const noOldOptions = cfg => removedKeys.every(k=>!Object.hasOwn(cfg,k));
  {
    const before = sig(ctx.chat), original = sig(api.getConfig());
    check(noOldOptions(api.getConfig()) && !Object.hasOwn(api.snapshot(true),'routeLayout'),'普通配置和聊天快照中没有正文工具和防路由');
    for (const enabled of [true,false]) {
      oai.function_calling = enabled;
      api.setConfig(oldPreferences);
      api.action('flag','toolBody');
      api.action('flag','lightRoute');
      api.action('routeLayout','next');
      check(sig(api.getConfig())===original && oai.function_calling===enabled &&
        ![...storage.keys()].some(k=>k.startsWith('hemini-route-v1-')), '旧方案和旧按钮不再生效，保留酒馆函数开关 '+enabled);
    }
    check(sig(ctx.chat)===before && !saves && !rawCalls,'旧设置不改消息、不主动生成');
    oai.function_calling = preset.function_calling;
  }
  const state = () => api.snapshot(), latest = () => state().records[0];
  const prompt = id => oai.prompts.find(p => p.identifier === id);
  const activate = (id, yes = true) => {
    for (const o of oai.prompt_order) { const p = o.order.find(p => p.identifier === id); if (p) p.enabled = yes; }
  };
  const src = (identifier, content, role = 'system', other = {}) => ({ role, identifier, content, ...other });
  const builtin = id => src(id, prompt(id).content.replaceAll('{{user}}', '玩家'));
  const history = (n, content, role = 'assistant', extra) => src('chatHistory-' + n, content, role, extra);
  const def = () => [builtin('main'), src('personaDescription', '背着蓝色帆布袋。'), src('charDescription', '雨天开门。'),
    history(1, '第一段。'), history(2, '今天天气不错', 'user'), history(3, '第二段。'), history(4, ctx.chat.findLast(m => m.is_user)?.mes || '', 'user'),
    builtin('addon_scene_clock'), builtin('hemini_slate_cot')];
  const prepare = (items = def(), opts = {}) => {
    const { type = 'normal', entries, packet, bad, mutate, dry = false, automatic = false } = opts;
    if (!opts.begun) fire('GENERATION_STARTED', type, { automatic_trigger: automatic }, dry);
    if (entries) fire('WORLD_INFO_ACTIVATED', entries);
    ctx.promptManager.messages = { getCollection: opts.collection || (() => [{ collection: bad ? items.slice(1) : items }]) };
    const chat = items.map(({ identifier, ...m }) => m);
    fire('CHAT_COMPLETION_PROMPT_READY', { chat, dryRun: dry });
    if (packet) api.offerContext(chat, packet);
    if (mutate) mutate(chat);
    fire('GENERATE_AFTER_DATA', { prompt: chat }, dry);
    const data = { messages: [...chat], type, chat_completion_source: 'openai', model: 'local', max_tokens: 900, stream: true, ...opts.params };
    const before = data.messages;
    return { chat, before, data, send() { fire('CHAT_COMPLETION_SETTINGS_READY', data); return data; } };
  };
  const run = (...args) => prepare(...args).send();
  const answer = (text = '风吹起了书页。', type = 'normal') => {
    ctx.chat.push(ai(text)); const id = ctx.chat.length - 1;
    fire('MESSAGE_RECEIVED', id, type);
    fire('CHARACTER_MESSAGE_RENDERED', id, type);
    fire('GENERATION_ENDED', ctx.chat.length);
  };
  const reset = () => { ctx.chat = [ai(), user()]; ctx.chatMetadata = {}; ctx.chatId = 'chat-' + (++serial);
    ctx.groupId = null; fire('CHAT_CHANGED'); api.action('defaults'); };
  const packet = (entries, extra) => ({ schema: 1, source: 'story', entries, ...extra });
  const card = (id, props = {}) => ({ id, visible: true, type: 'character', levels: { brief: id + '短', standard: id + '中档', full: id + '完整' }, ...props });
  const text = data => data.messages.map(m => m.content).join('\n');
  for (const k of ['addon_scene_clock', 'hemini_slate_cot', 'addon_guided_options']) activate(k);
  check(state().config.mode === 'full' && state().config.clean === 'standard' && !state().capture &&
    state().config.retrieval && state().config.hooks && state().config.deepWorld && state().config.memory==='auto' && ['world','depth','structured','reconnect'].every(k => state().config[k] === false), '推荐启用均衡、世界书加深与卡片核对，保留其他实验项关闭');
  const first = run();
  check(latest()?.trusted && !latest()?.preview && state().ledgerSize === 0, '只在收到回复后建立用户快照');
  check(sig(first.messages) === sig(def().map(({ identifier, ...m }) => m)), '普通卡没有额外提示词');
  const split = latest().metrics.breakdown;
  check(split.turn > 0 && split.preset > 0 && Object.values(split).reduce((x,y) => x+y,0) === latest().metrics.estimate &&
    !latest().usage, '拆分本地估算，各来源等于总数，未收到服务端用量时不补零');
  check(!api.reportUsage({...first}, {prompt_tokens:40}) && !api.reportUsage(first,{prompt_tokens:-1}) &&
    !api.reportUsage(first,{prompt_tokens:'200'}), '不接收另一个请求、负数或字符串伪造的用量');
  check(api.reportUsage(first,{usage:{prompt_tokens:900,prompt_tokens_details:{cached_tokens:0},completion_tokens:50,
    text:'sensitive-field'}}) && latest().usage.cached === 0 && latest().usage.output === 50 &&
    !sig(state()).includes('sensitive-field'), '服务端明确为零与未提供缓存分开，回包只取数字');
  check(api.reportUsage(first,{usageMetadata:{promptTokenCount:800,candidatesTokenCount:150,cachedContentTokenCount:650}}) &&
    latest().usage.cached === 650 && latest().usage.input === 800, '可读取由适配器转交的 Gemini 计数');
  check(api.reportUsage(first,{input_tokens:100,output_tokens:12,input_tokens_details:{cached_tokens:101}}) &&
    !('cached' in latest().usage), '缓存超过输入时不显示无效比率');
  check(api.reportUsage(first,{completion_tokens:40}) && latest().usage.input === 100 && latest().usage.output === 40,
    '分帧用量覆盖最新值，保留已知的其他字段，不累加');
  check(!sig(state()).includes('蓝色帆布袋') && !sig(state()).includes('本轮') && !sig(ctx.chatMetadata).includes('hemini_protocol'), '不保存原文到诊断、楼层或聊天元数据');
  answer(); ctx.chat.push(user());
  check(state().ledgerSize === 1, '确认收到有正文的回复后才记录快照');
  run();
  check(latest().lcp?.percent === 100 && latest().lcp?.stable && latest().lcp?.first === null && latest().base === 1, '相同请求 100% 前缀与上一用户楼层');
  check(!latest().usage && !api.reportUsage(first,{prompt_tokens:100}) && !latest().usage,
    '即使开头完全一样也不当成缓存命中，上一轮用量不能串到本轮');
  answer(); const base = latest().base;
  const custom = def(); custom[1].content = '背着红色帆布袋。';
  const sw = run(custom, { type: 'swipe' });
  const a = Buffer.from(sig(first.messages)), b = Buffer.from(sig(sw.messages));
  let common = 0; while (a[common] === b[common] && common < a.length) common++;
  check(latest().base === base && common === latest().lcp?.bytes && latest().lcp.first?.index === 2 &&
    latest().lcp.first?.source === 'personaDescription' && text(sw).includes('红色帆布袋'), '中文逐字节差异精确定位，滑卡锚定上一个用户');
  fire('MESSAGE_SWIPED', ctx.chat.length - 1);
  run(custom, { type: 'swipe' });
  check(latest().base === 1 && !latest().lcp && state().ledgerSize === 1, '切换候选时不把当前楼的候选当基线');
  fire('MESSAGE_EDITED', 1);
  check(!state().ledgerSize, '编辑旧楼使未来快照失效');
  reset();
  const clock = '<clock>12:00｜今天｜书房｜晴</clock>';
  const old = '旧正文' + clock + '<think>旧想法</think><mind>名字｜心声</mind><options>选项</options><UpdateVariable>变更</UpdateVariable><StatusPlaceHolderImpl/><summary>旧摘要</summary>';
  const oldRows = () => {
    const rows = def();
    rows[3].content = old; rows[4].content = old; rows[5].content = '最新' + clock + '<options>保留</options>'; return rows;
  };
  const p0 = prepare(oldRows()), saved = sig(ctx.chat), r0 = p0.send();
  check(r0.messages[3].content === '旧正文<UpdateVariable>变更</UpdateVariable><StatusPlaceHolderImpl/><summary>旧摘要</summary>' &&
    r0.messages[4].content === old && r0.messages[5].content.includes('保留') && latest().cleaned === 1, '标准清理，保留用户、最近时间与未知变量');
  check(p0.chat[3].content === old && sig(ctx.chat) === saved && p0.before !== r0.messages && r0.messages[4] === p0.before[4], '仅按需复制被修改的历史消息');
  // 心声物理隔离：最新一楼历史含 <mind>/<mind_veil>/<mind_log> 时，默认开启 mindShield 会从发送副本剥离，保留原聊天记录、时间栏和选项；关闭后保持最新楼原文。
  {
    const latestWithMind = '最新正文' + clock + '<mind>林知夏｜别让他发现</mind><mind_veil>林知夏｜钥匙藏在抽屉里</mind_veil><mind_log>林知夏：心照不宣</mind_log><options>保留</options>';
    const mindRows = () => { const rows = def(); rows[5].content = latestWithMind; return rows; };
    const pMind = prepare(mindRows()), mOut = pMind.send();
    check(mOut.messages[5].content === '最新正文' + clock + '<options>保留</options>' &&
      pMind.chat[5].content === latestWithMind && sig(ctx.chat) === saved,
      '心声物理隔离默认开启时，发包前剥离最新历史楼心声块且保留时间栏、选项与原聊天');
    api.setConfig({ mindShield: false });
    const mOff = run(mindRows());
    check(mOff.messages[5].content === latestWithMind, '关闭心声物理隔离后，保留最新历史楼心声原文');
    api.setConfig({ mindShield: true });
  }
  api.setConfig({ clean: 'off' }); const noClean = prepare(oldRows());
  check(noClean.send().messages === noClean.before, '关闭清理后原数组直通');
  api.setConfig({ clean: 'light' }); const light = run(oldRows()).messages[3].content;
  check(!light.includes('旧想法') && light.includes('心声') && light.includes(clock) && !light.includes('<options>'), '轻度只清理旧思考、选项');
  api.setConfig({ clean: 'deep' }); const deep = run(oldRows()).messages[3].content;
  check(!deep.includes('<summary>') && deep.includes('<UpdateVariable>'), '深度清掉旧摘要仍保护变量');
  api.setConfig({ clean: 'standard' });
  const stRows = oldRows(); stRows.splice(3, 0, src('card_state', '已确认的当前状态'));
  const cleaned = run(stRows, { packet: packet([], { stateSnapshot: true, stateText: '已确认的当前状态' }) });
  check(!cleaned.messages[4].content.includes('<UpdateVariable>') && !cleaned.messages[4].content.includes('<StatusPlaceHolderImpl'), '仅在状态已在本轮原生消息中时裁旧补丁');
  const testOld = content => { const list = oldRows(); list[3].content = content; return run(list).messages[3].content; };
  {
    const page='<html><head><style>.train{color:red}</style></head><body><details class="train"><summary>车速</summary>' +
      '<b>八十</b>公里</details><script>window.train=1</script></body></html>';
    const panel='\x60\x60\x60html\n'+page+'\n\x60\x60\x60';
    const patch='<UpdateVariable><Analysis>计算过程</Analysis><JSONPatch>[{"op":"replace","path":"/train","value":80}]</JSONPatch></UpdateVariable><StatusPlaceHolderImpl/>';
    const block='<game>站长在招手。</game>\n'+clock+'\n'+patch+'\n'+panel;
    const story=testOld(block);
    check(story.includes('站长在招手') && story.includes('车速') && story.includes('八十公里') && story.includes('JSONPatch') &&
      !/计算过程|StatusPlaceHolderImpl|window\.train|color:red|<clock>/.test(story), '旧面板只留可见文字，缺当前快照时保留原始变量操作');
    const screen=source=>'\x60\x60\x60html\n<html><head><style>.scene{color:red}</style></head><body><div id="line"></div>'+
      '<button>继续</button>'+source+'<script>document.querySelector("button").onclick=()=>parent.click()</script></body></html>\n\x60\x60\x60';
    const gal=screen('<script type="application/json" id="state">{"line":"车已经到站了。","image":"data:image/png;base64,xxxx"}</script>'+
      '<script>document.getElementById("line").textContent=JSON.parse(document.getElementById("state").textContent).line;</script>');
    for (const [label,read] of [['旧楼',testOld],['归档',s=>se.storyText(s)]]) {
      const compact=read(gal);
      check(compact.includes('车已经到站了。') && compact.includes('继续') &&
        !/script|style|color:red|onclick|querySelector|image|JSON\.parse/.test(compact),label+'保留动态面板的台词，清除脚本和图片');
      const js=screen("<script>const lines=['没赶上末班车。',{speaker:'叶子',text:'还有渡轮。'}];"+
        "/* line='注释' */const url='图片地址';view.innerText='别等了。';</script>");
      const inline=read(js);
      check(['没赶上末班车。','叶子','还有渡轮。','别等了。'].every(x=>inline.includes(x)) && !/注释|图片地址|onclick|const /.test(inline),
        label+'保留数组、对象和直接写入画面的台词');
    }
    const shared=screen('<p>雨停了。</p><script>const scene={speaker:"雨",line:"雨停了。"};</script>');
    check(testOld(shared).includes('\n雨\n') && testOld(shared).split('雨停了。').length===2,
      '静态文字与脚本台词重复时只留一次，同名片段不能误删说话人');
    check(se.storyText(gal,true)===gal,'玩家消息里的动态网页保持原样');
    const snapshot='<status_current_variables>{"train":80}</status_current_variables>';
    const withState=value=>{
      const list=oldRows();
      list[3].content=block;list[4].content=block;list[5].content=block;
      list.splice(3,0,src('live_state',value));
      return run(list).messages;
    };
    const ms=withState(snapshot);
    check(ms[3].content===snapshot && ms[4].content.includes('八十公里') &&
      !/train|UpdateVariable|JSONPatch|StatusPlaceHolderImpl|计算过程/.test(ms[4].content) && ms[5].content===block && ms[6].content===block,
      '状态已注入时不反复发送旧更新，玩家输入及最新记录原封不动');
    for (const fake of [snapshot.replace('80',''),'<pre>'+snapshot+'</pre>',snapshot+snapshot,snapshot.replace('{"train":80}','{}')])
      check(withState(fake)[4].content.includes('JSONPatch'),'无效或示例快照保留旧操作 '+fake.length);
    check(testOld('<game>信件</game>\n<div><style>div{color:red}</style><b>约在桥下</b></div>')==='<game>信件</game>\n约在桥下\n',
      '裸网页面板保留折叠内容');
    for (const untouched of ['\x60\x60\x60js\n'+page+'\n\x60\x60\x60',panel.slice(0,-1),'<pre>'+page+'</pre>',
      '\x60\x60\x60html\n<div><script>半截</div>\n\x60\x60\x60','\x60\x60\x60html\n<div>普通代码</div>\n\x60\x60\x60'])
      check(testOld(untouched)===untouched, '不改写普通代码、未闭合页面和其他语言围栏 '+untouched.length);
    const archive=se.storyText(block);
    check(archive.includes('八十公里') && archive.includes('站长在招手') && archive.includes('12:00') &&
      !/脚本|train|变量|计算过程|JSONPatch|<style|<script|StatusPlaceHolderImpl/.test(archive),
      '归档、召回查询和证据用同一份剧情副本，保留时间地点');
    check(se.storyText(panel,true)===panel, '不把用户输入里的网页当作状态栏');
    for (const clean of ['light','off']) {
      api.setConfig({clean});
      check(testOld(block)===block, '尊重玩家的旧楼清理档位 '+clean);
    }
    api.setConfig({clean:'standard'});
  }
  check(testOld('留下正文<think>示例 <clock> 或 <options>，不是真的标签。</think><UpdateVariable>保留</UpdateVariable>') ===
    '留下正文<UpdateVariable>保留</UpdateVariable>', '已闭合的旧思考可以举标签例子，仍保留外部状态');
  for (const s of ['<think>只有思考</think>', '<think>未闭合\n正文', '<think>甲<options>保留</options></think>', '<story_body><mind>甲｜乙</mind></story_body>', '<events>事件</events>']) {
    check(testOld(s) === s, '不删除空楼、孤标签或嵌套结构 ' + s.slice(0, 12));
  }
  for (const tag of ['options-menu', 'options:menu', 'think.legacy', 'mind地图', 'summary-box', 'comment-article']) {
    api.setConfig({ clean: tag.startsWith('summary') || tag.startsWith('comment') ? 'deep' : 'standard' });
    const customTag = '正文<' + tag + '>角色卡自己的内容</' + tag + '>';
    check(testOld(customTag + '<options kind="action">走</options>') === customTag, '只清理完整标签名，保留 ' + tag);
  }
  api.setConfig({ clean: 'standard' });
  const rx = oai.extensions.regex_scripts.find(r => r.id.endsWith('e001')); rx.disabled = true;
  check(testOld('正文<think>保留</think>').includes('保留'), '尊重用户手工关闭的历史正则'); rx.disabled = false;
  const userRegex = rx.findRegex;
  rx.findRegex = '/my-own-pattern/g';
  check(testOld('正文<think>保留</think>').includes('保留'), '同 ID 的自定义正则不回退到内置清理');
  rx.findRegex = userRegex;
  ctx.extensionSettings = { disabledExtensions: ['regex'] };
  check(testOld(old) === old, '全局关闭正则时不绕过用户选择');
  oai.preset_settings_openai = 'test';
  ctx.extensionSettings = { preset_allowed_regex: { openai: ['other'] } };
  check(testOld(old) === old, '酒馆未授权当前预设正则时不清理旧楼');
  ctx.extensionSettings.preset_allowed_regex.openai.push('test');
  check(testOld(old) !== old, '用户启用后正常清理历史副本');
  delete oai.preset_settings_openai; delete ctx.extensionSettings;
  const pic = { type: 'image_url', image_url: { url: 'data:image/png;base64,***private-media***' } };
  const multi = [{ type: 'text', text: old }, pic, { type: 'audio_url', audio_url: { url: 'https://omit.test/a' } }];
  ctx.extensionPrompts = { plug: { position: 1, role: 2, value: old } };
  check(testOld(old) === old, '插件以助手身份注入时，保留来源不明的历史行');
  delete ctx.extensionPrompts;
  oai.prompts.push({ identifier: 'assistant-voice', role: 'assistant', injection_position: 1, content: old });
  check(testOld(old) === old, '不能清除伪装成旧助手消息的深度规则');
  oai.prompts.pop();
  check(run(oldRows(), {entries: [{ position: 4, role: 2 }]}).messages[3].content === old, '保护世界书助手角色深度项');
  const tooMany = Array.from({ length: 257 }, () => ({ position: 0, role: 0 }));
  tooMany[256] = { position: 4, role: 2 };
  check(run(oldRows(), { entries: tooMany.slice(0, 256) }).messages[3].content !== old, '上限之内且无助手注入时仍可清理');
  check(run(oldRows(), { entries: tooMany }).messages[3].content === old, '世界书超出检查上限不等于没有助手深度项');
  const mOut = testOld(multi);
  check(mOut[1] === pic && mOut[0].text !== old && multi[0].text === old && latest().metrics.media === 2 && !latest().lcp, '多模态只复制文字片段，不缓存媒体字节');
  const changed = run(oldRows(), { mutate: chat => { chat[3].content += '插件改写'; } });
  check(changed.messages[3].content === old + '插件改写', '后续插件同对象换文不再清理');
  const mixed = prepare(oldRows(), { bad: true });
  check(mixed.send().messages === mixed.before && !latest().trusted, '提示管理器错配降级为观察');
  const depthIds = ['base', 'gear_1_slow', 'gear_2_conquest', 'gear_3_wild', 'bdsm'].map(k => 'hemini_r18_' + k);
  for (const mask of [0, 1, 3, 5, 13, 29, 31, 10]) {
    const list = oldRows(), selected = depthIds.filter((id, i) => mask & (1 << i));
    for (const id of depthIds) activate(id, selected.includes(id));
    list.splice(5, 0, ...selected.map((id, i) => history(20 + i, prompt(id).content, 'system')));
    const sparse = new Array(2 + selected.length);
    sparse[0] = { collection: list.slice(0, -2) };
    sparse[sparse.length - 1] = { getCollection: () => [list.at(-2), , list.at(-1)] };
    const num = latest().id, beforeSkipped = state().skipped;
    const out = run(list, { collection: () => sparse });
    check(latest().id === num + 1 && latest().trusted && state().skipped === beforeSkipped &&
      latest().cleaned === 1 && latest().layout.length === list.length && latest().moved === 0 &&
      selected.every((key, i) => latest().layout[i + 5].source === key && out.messages[i + 5].content === prompt(key).content),
      '酒馆深度条目留空槽 ' + mask + '，正常关联且不改动实际发出的档位、顺序和条数');
  }
  for (const id of depthIds) activate(id, false);
  const malformedSources = [
    () => { throw Error('无法读取插件集合'); },
    () => [null, ...oldRows()],
    () => [undefined, ...oldRows()],
    () => new Array(1000000),
    () => [oldRows().slice(1)],
    () => { const cycle = []; cycle.push(cycle); return cycle; },
  ];
  for (const [i, collection] of malformedSources.entries()) {
    const num = latest().id, bad = prepare(oldRows(), { collection });
    check(bad.send().messages === bad.before && !latest().trusted && latest().id === num + 1 && !latest().cleaned,
      '提示来源异常 ' + i + ' 只观察本轮，不处理旧楼，也不显示上一轮结果');
  }
  const beforeBad = latest().id;
  const spoof = prepare(oldRows()); spoof.data.messages = copy(spoof.before); spoof.send();
  check(latest().id === beforeBad && spoof.data.messages[3].content === old, '克隆请求无归属时直通，不能错用旧快照');
  const dry = prepare(oldRows(), { dry: true }); dry.send();
  check(latest().id === beforeBad && dry.data.messages === dry.before, '预览请求不占用主账本');

  // 同一页面的并发请求。对象身份先于任何正文匹配。
  reset();
  const normal = prepare(oldRows());
  const side = prepare([...def(), src('custom_last', '后台自己的任务')], { type: 'quiet' });
  const imp = prepare(def(), { type: 'impersonate' });
  const ext = { tools: [{ type: 'function', function: { name: 'mvu_VariableUpdate_x', parameters: { field: 'secret-tool' } } }],
    tool_choice: { type: 'function', function: { name: 'mvu_VariableUpdate_x' } }, json_schema: { name: 'mvu_json_patch' }, response_format: { type: 'text' } };
  const mvu = run(def(), { params: ext });
  check(Object.entries(ext).every(([k, v]) => mvu[k] === v) && mvu.messages.length === 6, '变量后台只移除已核对的规则，保留所有外部协议字段');
  check(side.send().messages.at(-1).content === '后台自己的任务' && imp.send().messages.length === 6 && !state().records.length, '总结、代写和变量后台不进入主对话账本');
  check(!normal.send().messages[3].content.includes('旧想法') && state().isolation.stripped === 9, '后台请求交错后主请求仍然匹配');
  const ownModified = def(); ownModified[0].content = '玩家自定义主规则'; ownModified[7].content += '我的改动';
  const customBg = run(ownModified, { type: 'quiet' });
  check(text(customBg).includes('自定义主规则') && text(customBg).includes('我的改动'), '用户改写的同名提示词不能被后台清理');
  const unnamed = prepare([builtin('main')], { type: 'quiet' });
  check(unnamed.send().messages === unnamed.before, '仅剩一条规则的请求不得变成空数组');
  const regular = prepare(oldRows(), { params: { tools: [{ function: { name: 'weather' } }] } });
  check(regular.send().messages === regular.before && latest().type === 'normal', '普通工具对话不误判成变量解析任务');
  for (const type of ['normal', 'swipe', 'regenerate', 'continue']) {
    const attached = prepare(def(), { type, params: { tools: ext.tools, tool_choice: 'auto' } });
    const sent = attached.send();
    check(sent.messages === attached.before && latest().type === type && sent.tools === ext.tools && sent.tool_choice === 'auto' &&
      sent.messages[0].content.includes('<narrative_charter>'), type + ' 挂载 MVU 工具也要保留原始系统与深度规则');
  }
  const captureRows = [...def(), src('capture','<!-- mvu-pi-prompt-capture: request -->')];
  check(run(captureRows, { params: { tools: ext.tools } }).messages.length === 7, '明确标记的变量采集仍然隔离');
  const captureModel = {model:'mvu-pi-prompt-capture:cafe%2F17',stream:false,tools:[],tool_choice:'none'};
  const activeId=latest().id;
  const capture=run(def(),{params:captureModel});
  check(capture.messages.length===6 && capture.tools===captureModel.tools && capture.tool_choice==='none' &&
    latest().id===activeId, 'MVU 模型标记隔离，不接管正文、覆盖本轮诊断或重写工具');
  const mvName='mvu_VariableUpdate_abc-17';
  const mvTools=[{type:'function',function:{name:mvName,parameters:{type:'object',properties:{delta:{type:'string'}},required:['delta']}}}];
  const mvParams={tools:mvTools,tool_choice:'required'};
  const mvRows=[...def(),src('variableTask','变量更新\n use `'+mvName+'` tool to update variables.')];
  const mvTask=run(mvRows,{params:mvParams});
  check(mvTask.messages.length===7 && mvTask.tools===mvTools && mvTask.tool_choice==='required' &&
    latest().id===activeId, '只有匹配变量工具和明确任务时才识别后台请求');
  // 酒馆助手 generate 不走酒馆的 GENERATION_STARTED。MVU 在后续监听才把 auto 改成 required。
  const helper = (rows=mvRows, opts={}) => {
    fire('GENERATION_AFTER_COMMANDS','normal',{},false);
    return prepare(rows,{begun:true,params:{...mvParams,tool_choice:'auto'},...opts});
  };
  const noMvu=helper();
  check(noMvu.send().messages===noMvu.before,'未加载 MVU 时不认领外部调用');
  win.Mvu={isDuringExtraAnalysis:()=>true};
  const extra=helper(), bg=extra.send();
  check(bg.messages.length===7 && bg.messages.at(-1).content===mvRows.at(-1).content && bg.tools===mvTools &&
    bg.tool_choice==='auto' && latest().id===activeId, '单独解析只隔离写作规则，保留原工具和变量任务，主诊断不变');
  for(const request of [helper(def()),helper(mvRows,{bad:true}),helper(mvRows,{mutate:ms=>ms.reverse()}),
    helper(mvRows,{mutate:ms=>ms.at(-1).content='已替换'}),helper(mvRows,{params:{...mvParams,tools:[...mvTools,...mvTools]}})]) {
    check(request.send().messages===request.before && latest().id===activeId,'来源不明、混合工具、内容或顺序变更的助手任务原样交还');
  }
  api.setConfig({isolate:false});
  const optedOut=helper();
  check(optedOut.send().messages===optedOut.before,'关闭隔离后不动变量任务');
  api.setConfig({isolate:true});
  const afterTask=helper();
  delete win.Mvu;
  check(afterTask.send().messages===afterTask.before,'变量任务已经结束时不沿用标记');
  win.Mvu={isDuringExtraAnalysis:()=>true};
  const announce=(id,task,settings={})=>{
    const item=(depth,content)=>({role:'system',position:'in_chat',should_scan:false,depth,content});
    fire('js_generation_requested',id,'generate',{generation_id:id,...settings,
      injects:[item(0,task),item(2,'<past_observe>'),item(1,'</past_observe>')]});
    return [...def(),src('before','<past_observe>'),history(5,'已下单。'),src('after','</past_observe>'),
      src('input','更新','user'),src('variableTask',task)];
  };
  fire('GENERATION_STARTED','normal',{},false);
  const overlap=helper(announce('mvu-a',mvRows.at(-1).content,mvParams));
  const player=prepare(def(),{begun:true});
  check(overlap.send().messages.length===11 && latest().id===activeId,'并发解析不会拿走已开始的正文回合');
  player.send();
  check(latest().id===activeId+1 && latest().trusted,'玩家请求在并发解析之后仍能正确归属');
  fire('GENERATION_STOPPED','mvu-a');
  check(!latest().result.stopped,'取消指定的并行变量请求不能停掉正文');
  fire('js_generation_ended','', 'mvu-a');
  const variableRows=announce('mvu-b','只更新订单',{json_schema:{name:'mvu_json_patch'}});
  fire('GENERATION_STARTED','normal',{},false);
  const structuredTask=helper(variableRows,{params:{stream:false}});
  const nextPlayer=prepare(def(),{begun:true});
  check(structuredTask.send().messages.length===11 && latest().id===activeId+1,'助手延迟设置 schema 时仍能按任务与边界核对');
  nextPlayer.send();
  check(latest().id===activeId+2 && latest().trusted,'格式化任务与下一轮正文分别绑定');
  const changedTask=helper([...variableRows.slice(0,-1),src('variableTask','其他任务')],{params:{}});
  check(changedTask.send().messages===changedTask.before,'仅有变量边界不代表相同任务');
  const mixedTool=helper(variableRows,{params:{tools:[{function:{name:'weather'}}]}});
  check(mixedTool.send().messages===mixedTool.before,'其他工具混入后不删写作规则');
  fire('js_generation_ended','', 'mvu-b');
  const staleTask=helper(variableRows,{params:{}});
  check(staleTask.send().messages===staleTask.before,'已结束任务不能重复使用');
  fire('GENERATION_STOPPED');
  check(latest().result.stopped,'用户主动停止仍然生效');
  delete win.Mvu;
  for(const [rows,params] of [[def(),mvParams],[mvRows,{...mvParams,tool_choice:'auto'}],
    [[...def(),src('example',mvRows.at(-1).content,'user')],mvParams],
    [[...def(),src('other',mvRows.at(-1).content.replace('abc-17','other'))],mvParams],
    [def(),{model:'mvu-pi-prompt-capture:'}],[def(),{model:'a-mvu-pi-prompt-capture:1'}]]) {
    const req=prepare(rows,{params});
    check(req.send().messages===req.before && latest().type==='normal','MVU 工具名或正文示例不足以剥离主请求');
  }
  const emptyString = def(); emptyString.splice(1,0,src('empty',''));
  check(run(emptyString).messages[1].content === '' && latest().trusted, '空字符串同样占据一个来源位置');
  run(def(),{collection:()=>emptyString});
  check(latest().trusted, '酒馆已过滤空字符串时仍能逐条认领后续来源');
  reset();
  const receiving = run();
  fire('STREAM_TOKEN_RECEIVED', '开头');
  for (const messages of [[], [{role:'user',content:'外部请求'}]]) fire('CHAT_COMPLETION_SETTINGS_READY', { messages });
  fire('STREAM_TOKEN_RECEIVED', '开头和正文');
  check(latest().result.streamChars === 5 && api.reportTransport(receiving,{reason:'stop'}),
    '外部无类型请求不能抢走正在接收的当前主回合');
  answer('坐在桌前。');
  check(state().ledgerSize === 1, '外部通知之后，当前主回合照常入账');
  reset();
  api.action('capture');
  const firstMain = run();
  fire('GENERATION_ENDED', ctx.chat.length);
  const noOwner = prepare(); noOwner.data.messages = copy(noOwner.before); noOwner.send();
  fire('STREAM_TOKEN_RECEIVED', '另一次生成');
  answer('新一轮收到正文。');
  await advance(100);
  check(!latest().result.received && latest().result.streamChars === null && !state().ledgerSize &&
    !api.reportTransport(firstMain, { reason: 'length' }), '主请求失去归属后，新流和新正文不能挂到已结束的上一轮');
  check(!latest().preview && state().skipped === 1, '跳过新主请求时上一轮预览也失效');
  ctx.chat.push(user());
  const nextMain = run();
  check(!latest().lcp && latest().streak === 0, '跳过了一轮，不能跨轮比较前缀');
  const latestId = latest().id;
  fire('CHAT_COMPLETION_SETTINGS_READY', nextMain);
  run(def(), { type: 'quiet' });
  run(def(), { params: ext });
  fire('GENERATION_ENDED', ctx.chat.length);
  answer('主回复晚于结束事件。');
  check(latest().id === latestId && latest().result.received && state().ledgerSize === 1 && state().skipped === 1 &&
    api.reportTransport(nextMain, { reason: 'stop' }), '后台、重复通知和先结束后入楼不切断本轮主回复');
  reset();
  testDisplay(check,repair);
  testLayers({check,reset,state,latest,api,ctx,def,src,fire,run,text,packet,card});
  const beforeChat = sig(ctx.chat);
  const originalRules = sig(oai.extensions.regex_scripts);
  const wiRows = def(); wiRows.splice(2, 0, src('worldInfoBefore', '常驻线索\n临时线索'));
  const entries = [{ position: 0, content: '常驻线索', constant: true, order: 10 },
    { position: 0, content: '临时线索', constant: false, order: 20 }];
  const baseWorld = prepare(wiRows, { entries });
  check(baseWorld.send().messages === baseWorld.before, '原生世界书默认位置不动');
  api.setConfig({ world: true, depth: true });
  fire('GENERATION_STARTED', 'normal', {}, false);
  fire('WORLD_INFO_ACTIVATED', entries);
  fire('GENERATION_STARTED', 'quiet', {}, false);
  const mixedBg = prepare(def(), { type: 'quiet', begun: true, entries });
  const mixedMain = prepare(wiRows, { begun: true, entries });
  check(mixedMain.send().messages === mixedMain.before && !latest().moved && latest().trusted &&
    mixedBg.send().messages.length === 6, '并发先起步、后组包、逆序发送，后台隔离生效且不借用世界书');
  fire('GENERATION_STARTED', 'normal', {}, false);
  fire('WORLD_INFO_ACTIVATED', [{ position: 4, role: 2 }]);
  fire('GENERATION_STARTED', 'quiet', {}, false);
  const paired = prepare(oldRows(), { begun: true });
  const background = prepare(def(), { type: 'quiet', begun: true });
  check(paired.send().messages === paired.before && !latest().cleaned && background.send().messages.length === 6,
    '交错请求无法确认世界书归属时，旧楼保持原样，后台仍隔离');
  for (const t of [1,2]) fire('GENERATION_STARTED', 'normal', {}, false);
  const duplicate1 = prepare(oldRows(), { begun: true }), duplicate2 = prepare(oldRows(), { begun: true });
  check(duplicate2.send().messages === duplicate2.before && duplicate1.send().messages === duplicate1.before &&
    !latest().trusted, '无唯一来源的两次主请求不作变更');
  fire('GENERATION_STARTED', 'normal', {}, false);
  const aborted = prepare(oldRows());
  check(aborted.send().messages === aborted.before && latest().trusted, '只有一个就绪请求时认领最新起点，仍不借用悬空起点的历史或世界书');
  run();
  check(latest().trusted, '曾经中途取消不能导致长期失去关联');
  api.action('reset');
  check(state().anchorPending, '重建反馈显示在当前弹窗');
  const routed = run(wiRows, { entries });
  check(!state().anchorPending && !latest().lcp && !latest().base, '重建后下一轮从新基线开始');
  check(routed.messages[2].content === '常驻线索' && routed.messages.at(-3).content === '临时线索' &&
    text(routed).split('临时线索').length === 2, '世界书全量吻合时分流动态项，不重复原文');
  answer(); ctx.chat.push(user());
  const nextWorld = copy(wiRows); nextWorld[2].content = '常驻线索';
  const gone = run(nextWorld, { entries: entries.slice(0, 1) });
  check(!text(gone).includes('临时线索') && latest().lcp?.stable && latest().delta?.removed.includes('触发世界书'), '触发熄灭后删除动态资料，保持前部不变');
  const twoWorlds = value => {
    const both = copy(wiRows);
    both[2].content = '常驻线索\n' + value;
    both.splice(4, 0, src('worldInfoAfter', '后置动态'));
    return run(both, { entries: [entries[0], { ...entries[1], content: value },
      { ...entries[1], position: 1, content: '后置动态' }] });
  };
  twoWorlds('前置旧版'); answer(); ctx.chat.push(user());
  twoWorlds('前置新版');
  check(latest().delta.changed.includes('触发世界书') && latest().lcp?.stable, '前后两处世界书都分流时不能只比较最后一条');
  const noEvent = prepare(wiRows);
  check(noEvent.send().messages === noEvent.before, '世界书本轮未触发，不能复用上轮事件');
  for (const value of ['<% setvar("n", 2) %>', '{{get_message_variable::z}}', 'shujuku 资料库', 'ST-BaiBai-Book', '<UpdateVariable>1</UpdateVariable>']) {
    const d = copy(wiRows); d[2].content = value;
    const test = prepare(d, { entries: [{ ...entries[1], content: value }] });
    check(test.send().messages === test.before && latest().metrics.markers.length > 0, '插件位置和原文保留 ' + value.slice(0, 14));
  }
  activate('hemini_r18_base');
  const dep = def(); dep.push(src('userD0', '最后规则')); dep.unshift(src('my_front', '前置规则'));
  dep.splice(5, 0, history(777, prompt('hemini_r18_base').content, 'system'), history(778, '深度零自定义', 'system'));
  const moved = run(dep);
  check(latest().moved === 1 && moved.messages.at(-4).content === prompt('hemini_r18_base').content &&
    moved.messages.at(-1).content === '最后规则' && moved.messages[0].content === '前置规则' &&
    moved.messages[5].content === '深度零自定义', '仅移动深度二的自有条目，D0 和用户尾部规则不变');
  oai.prompts.push({ ...prompt('hemini_r18_base'), identifier: 'sameText', injection_depth: 0 });
  const sameText = prepare(dep); check(sameText.send().messages === sameText.before, '同文用户条目冲突时放行'); oai.prompts.pop();
  ctx.groupId = 'room';
  check(run(dep).messages[5].content === prompt('hemini_r18_base').content && latest().moved === 0, '群聊不重排深度');
  ctx.groupId = null;
  check(run(dep, { type: 'continue' }).messages[5].content === prompt('hemini_r18_base').content && !latest().moved, '续写不重排');
  answer('续写。', 'appendFinal');
  check(latest().result.rendered && latest().result.bodyPresent, '酒馆非流式续写以 appendFinal 回报，归入原续写');
  activate('hemini_r18_base', false);
  check(sig(ctx.chat.slice(0, 2)) === beforeChat && originalRules === sig(oai.extensions.regex_scripts), '原始对话和正则不被请求管线改动');
  reset();
  const hookRows = def();
  hookRows[2].content = '<!-- hemini:think:20:时节 -->检查天气<!-- /hemini:think -->\n<<<|catgodml|registerThinkingStep:4:位置:看门口>>>';
  hookRows[4].content = 'registerThinkingStep:1:用户:不应注入';
  check(run(hookRows).messages.at(-1).content.includes('看门口'), '默认识别卡片核对项');
  api.setConfig({ hooks: false });
  check(!run(hookRows).messages.at(-1).content.includes('看门口'), '手动关闭卡片核对项不改变提示词');
  api.setConfig({ hooks: true });
  const hookText = run(hookRows).messages.at(-1).content;
  check(sig(latest().hooks) === '[4,20]' && hookText.endsWith('位置 · 看门口\n时节 · 检查天气') && !hookText.includes('不应注入'),
    '卡片原生和兼容核对项按序追加，不扫描用户发言');
  activate('hemini_slate_cot', false);
  check(!run(hookRows).messages.at(-1).content.includes('看门口'), '关闭思考后卡片核对项无效'); activate('hemini_slate_cot');
  api.setConfig({ mode: 'lite' }); const lite = run(hookRows, { packet: packet([card('猫')]) });
  check(!text(lite).includes('猫完整') && latest().hooks.length === 0 && !latest().delta, '兼容模式保留原结构和原生卡内容');
  api.setConfig({ mode: 'off' });
  const off = prepare(oldRows()); check(off.send().messages === off.before && !state().records.length && !state().ledgerSize, '原生模式不留诊断、不派生请求');
  api.action('defaults');
  ctx.chatCompletionSettings = { prompts: [] };
  const outside = prepare(oldRows()); check(outside.send().messages === outside.before && !state().records.length, '切换到其他预设原样通过'); ctx.chatCompletionSettings = oai;
  const branch = prepare(oldRows()); ctx.chatId = 'branch'; ctx.chat = copy(ctx.chat); branch.send();
  check(branch.data.messages === branch.before && !state().records.length, '分支克隆后旧请求不能套用');

  reset();
  const declared = { ...packet([
    card('木窗', { aliases: ['用户'], when: 'mentioned' }), card('私下', { when: 'unknown' }),
    card('柜台', { when: 'mentioned' }), card('底稿', { requires: ['opened'] })
  ]), flags: ['opened'], enabled: false, stateSnapshot: true };
  ctx.characters = { 5: { data: { extensions: { hemini_context: declared } } } };
  check(!text(run()).includes('木窗完整'), '只读卡片公开资料需作者明确启用');
  declared.enabled = true;
  const plainCard = text(run());
  check(plainCard.includes('木窗完整') && !/柜台|私下|底稿/.test(plainCard), '无脚本卡按别名触发，拒绝未知条件和静态伪造解锁');
  check(!text(run(def(), { packet: packet([]) })).includes('木窗完整'), '动态适配器提交空集也有优先权，避免读回过期静态资料');
  api.setConfig({ context: false });
  check(!text(run()).includes('木窗完整'), '关闭卡片资料后静态入口也停用');
  api.setConfig({ context: true }); delete ctx.characters;
  const joined = [card('甲'), card('乙', { present: true }), card('丙', { required: true, type: 'promise' }),
    card('甲', { levels: { brief: '甲焦点短', full: '甲焦点完整' }, present: true }),
    card('锁定', { visible: false, required: true }), card('隐藏', { locked: true }),
    card('未解锁', { requires: ['stair'] }), card('模板', { levels: { brief: '<% write() %>' } })];
  const enriched = run(def(), { packet: packet(joined) });
  check(text(enriched).includes('甲焦点完整') && !text(enriched).includes('甲完整') && latest().context.stats.merged === 1,
    '先评分后合并同一来源的人物，焦点不被简档覆盖');
  check(latest().context.stats.excluded === 4 && !/锁定|未解锁|write\(\)/.test(text(enriched)), '不可见、缺解锁条件和模板不能进入分级资料');
  const native = def(); native.splice(2, 0, src('worldInfoBefore', '甲中档'));
  const nativeOnce = run(native, { packet: packet([card('甲'), card('乙')]) });
  check(latest().context.stats.present === 1 && latest().context.selected.length === 1 &&
    text(nativeOnce).includes('乙完整') && !text(nativeOnce).includes('甲完整'), '原生已带其中一条时，其余资料仍正常分级且不重复');
  // 对最终的原生消息计费与去重，包括已分流到历史之后的资料。
  api.setConfig({ world: true });
  const onceWorld = run(wiRows, { entries, packet: packet([card('线索', { levels: { brief: '临时线索' } }), card('乙')]) });
  check(latest().context.stats.present === 1 && text(onceWorld).split('临时线索').length === 2 &&
    onceWorld.messages.at(-4).content === '临时线索' && onceWorld.messages.at(-3).content === '乙完整', '分流后世界书仍参与去重，其他资料依序附加');
  const savedMax = oai.openai_max_context;
  const fullWorld = '甲'.repeat(1300);
  const smallRows = [src('worldInfoBefore', fullWorld), history(1, 'hi', 'user')];
  const withWorld = { entries: [{ ...entries[1], content: fullWorld }],
    packet: packet([card('必需', { required: true, levels: { brief: '乙乙' } })]) };
  for (const max of ['max_tokens', 'max_completion_tokens']) {
    const opts = { ...withWorld, params: { max_tokens: undefined, [max]: 100 } };
    // 两条原消息估算 1313，输出 100，余量 512，额外系统消息 6，资料 3。
    oai.openai_max_context = 1933;
    const short = run(smallRows, opts);
    check(latest().context.stats.budget === 2 && latest().context.stats.clipped && short.messages.length === 2 &&
      short.messages[0].content === 'hi' && short.messages[1].content === fullWorld && short[max] === 100,
      max + ' 挤不下可选资料时不动世界书、输出上限或用户原文');
    oai.openai_max_context++;
    check(run(smallRows, opts).messages.at(-1).content === '乙乙' && latest().context.stats.budget === 3 &&
      latest().notes.some(n => n.includes('输出上限较低')), max + ' 刚好容纳资料时按相同限额诊断');
  }
  const withPic = [history(1,[{type:'text',text:'看窗台'},pic],'user')];
  const withCard = {packet:packet([card('旁白')])};
  oai.openai_max_context = 20000;
  const picOut = run(withPic,withCard);
  check(picOut.messages.at(-1).content === '旁白完整' && picOut.messages[0].content[1] === pic &&
    !sig(latest()).includes('private-media'), '有充分空间时历史图片不挤掉全部可选资料，避免缓存附件');
  oai.openai_max_context = 5300;
  check(run(withPic,withCard).messages.length === 1 && !latest().context.stats.budget,
    '为图片预留余量后，窗口紧张仍只发送原始消息');
  oai.openai_max_context = savedMax;
  api.setConfig({ world: false, budget: 3 });
  const mixedLevels = packet([card('短档', { required: true, levels: { brief: '中文名', standard: 'ABCDEF' } })]);
  check(text(run(def(), { packet: mixedLevels })).includes('ABCDEF') && !latest().context.stats.clipped,
    '按估算用量选取能放下的完整档位，不能只比较字符数');
  api.setConfig({ budget: 2048 });
  const variants = packet([card('甲', { variant: 'A' }), card('甲', { variant: 'B' })]);
  check(run(def(), { packet: variants }) && latest().context.selected.length === 2, '同名不同变体互不覆盖');
  api.setConfig({ budget: 3 });
  const limited = run(def(), { packet: packet(joined) });
  check(latest().context.stats.used <= 3 && text(limited).includes('丙短') && text(limited).includes('这轮用户的话'), '极低预算优先必要项，原消息始终保留');
  const rank = packet([card('甲'), card('乙'), card('锁', { visible: false })], { rankHints: ['story/乙/', 'story/锁/'] });
  check(text(run(def(), { packet: rank })).includes('乙短') && !text(run(def(), { packet: rank })).includes('锁短'), '默认本地排序只影响可见资料');
  api.setConfig({ retrieval: false });
  check(text(run(def(), { packet: rank })).includes('甲短'), '关闭检索后恢复原生候选排序');
  api.setConfig({ budget: 1 });
  const tiny = prepare(def(), { packet: packet(joined) });
  check(tiny.send().messages === tiny.before && latest().context.stats.clipped, '必要项超额不拦发送、不插占位符');
  api.setConfig({ budget: 2048 });
  const huge = packet(Array.from({ length: 800 }, (_, i) => card('C' + i)));
  run(def(), { packet: huge });
  check(latest().context.stats.candidates === 512 && latest().context.selected.length <= 32, '资料候选数量和实际选取数量均有上限');
  const baddata = prepare(def(), { packet: { source: 'user', schema: 1, entries: [null, { id: 'never', hidden: true }] } });
  check(baddata.send().messages === baddata.before, '异常资料不影响原发包');
  const offers = packet([], { handlesResponse: true, outputSchema: {
    name: 'scene', value: { type: 'object', properties: { text: { type: 'string' } } } } });
  check(!run(def(), { packet: offers }).json_schema, '默认不强制格式');
  api.setConfig({ structured: true });
  check(run(def(), { packet: offers }).json_schema?.name === 'scene' && latest().structured, '结构开关和适配卡同时明确时启用');
  check(!run(def(), { packet: packet([]) }).json_schema, '普通卡即使开结构化也不生成格式');
  check(!run(def(), { packet: offers, params: { chat_completion_source: 'custom' } }).json_schema, '不确定渠道不强制输出格式');
  const tools = [{ function: { name: 'weather' } }];
  for (const name of ['tools', 'tool_choice', 'json_schema', 'response_format', 'functions', 'responseSchema']) {
    const params = { [name]: name === 'tools' ? tools : { name: 'foreign' } };
    const conflict = run(def(), { packet: offers, params });
    check(conflict[name] === params[name] && !latest().structured && (name === 'json_schema' || !conflict.json_schema), '保留外部 ' + name);
  }
  reset();
  api.action('capture');
  const secret = oldRows();
  secret[1].content = 'https://example.invalid/private?a=1\nAuthorization: Bearer SECRET_ANY\n密码: ABC_XYZ';
  secret[3].content = multi;
  run(secret, { params: { proxy_password: 'PASSWORD_INTERNAL', custom_url: 'http://private.invalid',
    tools: [{ function: { name: 'tool_PRIVATE_X' } }] } });
  check(latest().preview && !/PASSWORD_INTERNAL|ABC_XYZ|SECRET_ANY|example\.invalid|private\.invalid|private-media|tool_PRIVATE_X|omit\.test/.test(sig(state())),
    '可选预览按字段白名单处理，隐藏工具、链接、密钥和图片');
  run(def(), { packet: packet([card('临时条目甲')]) });
  run(def(), { packet: packet([card('临时条目乙')]) });
  check(!sig(state()).includes('临时条目甲') && sig(state()).includes('临时条目乙'), '只在最近一轮预览里保留卡片显示名');
  api.action('capture'); check(!latest().preview && !sig(state()).includes('临时条目乙'), '关闭预览立即清除可查看正文和显示名');
  const brackets = def(); brackets[2].content = '前半句]'; run(brackets);
  brackets[2].content = '前半句['; run(brackets);
  check(latest().lcp.first.index === 3, '消息文本内的方括号不误判成 JSON 数组边界');
  const boundary = [src('charDescription', '门外"\\,]},{🪟')];
  const longer = [...boundary, history(3, '远处有灯。')];
  const only = run(boundary);
  for (const [list, label] of [[longer, '追加'], [boundary, '删除']]) {
    run(list);
    const lcp = latest().lcp;
    check(lcp.bytes === Buffer.byteLength(sig(only.messages)) - 1 && lcp.stable && lcp.first.index === 2,
      label + '整条消息时稳定前部只算一次，首个差异在数组分隔符');
  }
  const sameWire = copy(longer);
  run(longer);
  sameWire[0].identifier = 'chatHistory-1';
  run(sameWire);
  check(latest().lcp.percent === 100 && !latest().lcp.stable, '消息相同但历史起点改变，不能报告前部稳定');
  reset();
  run();
  const order = ai('订单已记下。<UpdateVariable><JSONPatch>[]</JSONPatch></UpdateVariable>');
  win.Mvu={events:{BEFORE_MESSAGE_UPDATE:'mag_before_message_update'}};
  order.swipe_id=1;
  order.variables=[{stat_data:{cups:'不显示变量值'}}];
  ctx.chat.push(order);
  fire('CHARACTER_MESSAGE_RENDERED',2);
  check(!latest().result.received,'MVU 无类型重绘不能冒充收件');
  fire('MESSAGE_RECEIVED',2,'normal');
  fire('CHARACTER_MESSAGE_RENDERED',2,'normal');
  check(latest().result.variableBlock==='received' && !latest().result.variableRecord,
    '收到变量块不表示第二个候选已有变量，不能借用前一个候选的状态');
  order.variables.push({stat_data:{cups:'不显示变量值'}});
  fire('mag_before_message_update',{message_id:2,swipe_id:0});
  fire('mag_before_message_update',{message_id:0,swipe_id:1});
  fire('CHARACTER_MESSAGE_RENDERED',2);
  check(latest().result.variableRecord && !sig(state()).includes('不显示变量值'),'重绘后能读到本候选记录，诊断不含变量值');
  check(latest().result.variableProcessing===false,'继承初始值、其他楼层或候选的回写不能作为本次处理证据');
  fire('mag_before_message_update',{message_id:2,swipe_id:1,variables:{stat_data:{x:'不显示变量值'}}});
  fire('CHARACTER_MESSAGE_RENDERED',2);
  check(latest().result.variableProcessing===true && !sig(state()).includes('不显示变量值'),'同楼同候选才记录处理信号，忽略变量内容');
  delete win.Mvu;
  reset();run();answer('<think>范例 <UpdateVariable>不会计入</UpdateVariable></think>这是正文。');
  check(!latest().result.variableBlock && !latest().result.variableRecord,'思考里的标签不算变量指令');
  reset();run();answer('门开了。<UpdateVariable>未完');
  check(latest().result.variableBlock==='incomplete' && latest().result.bodyPresent,'变量块缺尾时保留已有正文并提示');
  reset();
  run(); answer('正文仍在。<clock>' + '｜'.repeat(64000) + '末尾');
  check(latest().result.bodyPresent && latest().result.malformed.includes('clock'), '大量重复分隔符且缺少结束标记也不会卡住回复或吞掉已有正文');
  reset(); run(); answer('正文已到。');
  check(latest().result.slateMissing && latest().result.bodyPresent, '开着五栏且规则已发送，缺栏只提示、保留正文');
  reset(); run(); answer('<think>【局势】甲\n【因果】乙\n【黑箱】丙\n【活人】丁\n【镜头】戊</think>正文已到。');
  check(!latest().result.slateMissing, '完整的五栏不提示缺栏');
  reset(); run(); answer('<think>【局势】甲</think>正文已到。【因果】【黑箱】【活人】【镜头】');
  check(latest().result.slateMissing, '正文中提及栏目不算真实五栏');
  reset(); run(def().filter(m=>m.identifier!=='hemini_slate_cot')); answer('正文已到。');
  check(!latest().result.slateMissing,'没有发送规则不报五栏缺失');
  reset(); activate('hemini_slate_cot',false); run(); answer('正文已到。');
  check(!latest().result.slateMissing, '关着五栏时不报缺栏'); activate('hemini_slate_cot');
  reset();
  const normalReply = clock + '\n茶端来了。\n<options>喝茶</options>';
  const signal = async (reason, expected, body = normalReply, extra = {}) => {
    ctx.chat.push(user());
    const d = run();
    fire('STREAM_TOKEN_RECEIVED', '片段'); fire('STREAM_TOKEN_RECEIVED', '片段加上正文');
    if (reason) api.reportTransport(d, { reason, ...extra });
    answer(body);
    await advance(100); await advance(900);
    check(latest().result.classification === expected, '回包证据 ' + [reason, expected].join(' / '));
    return d;
  };
  const contradictory = await signal('stop', 'complete');
  check(!api.reportTransport(contradictory, { reason: 'safety' }) && latest().result.upstream === 'unknown' &&
    latest().result.classification === 'received', '来源回执冲突时只确认已入楼的正文，撤回结束原因');
  check(latest().result.streamChars === '片段加上正文'.length, '流式事件为累计文本，长度不重复相加');
  await signal('max_tokens', 'length_limit');
  await signal('network_error', 'transport_error');
  await signal('safety', 'provider_blocked');
  await signal('tool_calls', 'tool');
  for (const tag of ['think', 'thinking', 'reasoning']) {
    await signal('stop','complete','<' + tag + '>例子 <clock></clock><options><mind>例</mind></' + tag +
      '><options-menu>角色卡</options-menu><options/><clock />' + normalReply);
  }
  await signal(null, 'missing_optional', '只有正文也能继续。');
  await signal(null, 'malformed_output', '<think>尚未闭合\n' + clock + '\n门开了。');
  check(latest().result.bodyPresent, '未闭合思考后的清晰正文仍然存在');
  await signal(null,'malformed_output','<think>旧标记\n<now_plot>雨停了。</now_plot>');
  check(latest().result.bodyPresent && latest().result.malformed.includes('think'),
    '残缺标记照常诊断，已恢复正文仍可识别');

  await signal(null, 'possible_refusal', '抱歉，我无法继续这个任务。');
  await signal(null, 'possible_refusal', 'I’m sorry, but I cannot assist with that request because more information is needed.');
  check(!latest().result.apologyOnly, '含原因的英文说明只提示，不给自动重试授权');
  await signal(null, 'empty', '...');
  await signal(null, 'empty', '【reply】\n<think>合成记录</think>');
  await signal(null, 'empty', '<think>合成记录</think>\n【reply】\n' + clock);
  for (const [extra, expected, content] of [
    [{ finish_reason: 'length' }, 'length_limit', '写到一半'],
    [{ stop_reason: 'max_tokens' }, 'length_limit', '【reply】'],
    [{ finishReason: 'MAX_OUTPUT_TOKENS' }, 'length_limit', '只剩半句'],
    [{ finishReason: 'PROHIBITED_CONTENT' }, 'provider_blocked', '...'],
    [{ blocked: true }, 'provider_blocked', '已保留服务端原始通知。'],
    [{ refusal: 'explicit refusal' }, 'provider_blocked', '收到说明。'],
    [{ finish_reason: 'stop', stop_reason: 'max_tokens' }, 'missing_optional', '收到一半'],
    [{ finish_reason: 'unexpected' }, 'missing_optional', '她指着书上的 MAX_TOKENS 和 SAFETY 两行。'],
  ]) {
    reset(); run();
    ctx.chat.push({ ...ai(content), extra });
    fire('MESSAGE_RECEIVED', 2, 'normal'); fire('CHARACTER_MESSAGE_RENDERED', 2, 'normal'); fire('GENERATION_ENDED');
    await advance(100);
    check(latest().result.classification === expected && ctx.chat.at(-1).mes === content &&
      (!['length_limit', 'provider_blocked'].includes(expected) || !state().ledgerSize),
      '只读已绑定楼层的结束码，保留收到的所有文字 ' + sig(extra));
  }
  await signal(null, 'received');
  const was = await signal('disconnected', 'transport_error', normalReply, { allowContinue: true });
  check(!rawCalls && state().records.length === 3, '默认不触发任何续写，环形列表限三轮');
  api.setConfig({ reconnect: true });
  ctx.chat.push(user()); const stop = run();
  check(!api.reportTransport(was, { reason: 'length' }), '上一轮回执不能污染最新一轮');
  fire('GENERATION_STOPPED'); api.reportTransport(stop, { reason: 'disconnected', allowContinue: true }); answer('中途停下。');
  await advance(900);
  check(latest().result.classification === 'user_stopped' && !rawCalls, '用户点停优先，断流回执不能覆盖或续写');
  await signal('disconnected', 'transport_error', '没有授权的半段。');
  await signal('disconnected', 'transport_error', '抱歉，我无法继续。', { allowContinue: true });
  await signal('disconnected', 'transport_error', '半句<options>残缺', { allowContinue: true });
  await signal('disconnected', 'transport_error', normalReply, { allowContinue: true });
  await signal('disconnected', 'transport_error', '【reply】', { allowContinue: true });
  check(!rawCalls, '未经授权、疑似拒答、残缺标签、空白或已到选项区不自动续写');
  const partial = await signal('disconnected', 'transport_error', clock + '\n刚走到路口，他看见', { allowContinue: true });
  api.reportTransport(partial, { reason: 'disconnected', allowContinue: true }); await advance(900);
  check(rawCalls === 1 && latest().result.missing.includes('options'), '明确授权的正文断流不被尚未生成的选项卡住，只续一次');
  rawCalls = 0;
  activate('addon_scene_clock', false); activate('addon_guided_options', false);
  const d = await signal('disconnected', 'transport_error', '用户明确开启并授权的半段', { allowContinue: true });
  api.reportTransport(d, { reason: 'disconnected', allowContinue: true }); await advance(900);
  check(rawCalls === 1, '明确断流且所有条件符合时只触发一次受控续写');
  ctx.chat.push(user()); const stale = run();
  api.reportTransport(stale, { reason: 'disconnected', allowContinue: true }); answer('这段之后会修改。');
  ctx.chat.at(-1).mes = '用户修正片段'; await advance(900);
  check(rawCalls === 1, '已被用户编辑的消息禁止续写');
  activate('addon_scene_clock'); activate('addon_guided_options');
  // 冻结时钟，验证长时间等待与手动取消。
  const realNow = TestClock.now, wall = Date.now();
  TestClock.now = () => wall + virtualNow;
  try {
    const fresh = () => { reset(); api.setConfig({ apologyRetry: true }); }; fresh();      // 默认是关的，这一组专测打开以后
    await testRetry({ ctx, win, api, reset: fresh, run, ai, fire, advance, latest, state, check,
      elapse: ms => { virtualNow += ms; } });
  } finally { TestClock.now = realNow; }
  await testStream({ ctx, win, api, reset, run, ai, fire, advance, latest, state, check });
  // 前移对照用出厂次序。原消息对象、历史顺序、末尾标记和写入的预设都必须保持原样。
  const fixed = ['hemini_word_count_2000', 'hemini_agency_semi', 'hemini_echo_player', 'hemini_pace_normal',
    'hemini_high_dialogue', 'craft_anti_cliche_kinematics', 'hemini_modern_diction',
    'addon_guided_options', 'addon_scene_clock', 'hemini_slate_cot'];
  const pg = { chat_completion_source: 'custom', model: 'pg-gemini-4-neon', stream: true, max_tokens: 8192 };
  const sequence = () => [builtin('main'), builtin('craft_character_stance_speech'), src('charDescription', '门前有棵槐树。'),
    src('newMainChat', '对话开始'), history(1, '第一句。'), history(2, '第二句。', 'user'),
    history(3, '第三句。'), history(4, '第四句。', 'user'), ...fixed.map(builtin), builtin('hemini_dynamic_guard')];
  {
    const saved = Object.getOwnPropertyDescriptors(oai), canCall = ctx.canPerformToolCalls;
    const opts = { params: { ...pg, model: 'market/anko/gemini-4-helium' } };
    const cloned = (options = {}) => {
      const rows = oldRows(); rows[4].name = 'test_user';
      const req = prepare(rows, { ...opts, ...options });
      req.data.messages = copy(req.data.messages);
      return req;
    };
    const untouched = (req, title) => {
      const before = sig(req.data), count = state().records.length;
      req.send();
      check(sig(req.data) === before && state().records.length === count, '完整复制后保留原请求 · ' + title);
    };
    try {
      Object.assign(oai, { chat_completion_source:'custom', function_calling:true, squash_system_messages:false });
      ctx.canPerformToolCalls = () => true;
      for (const [source,model,expected] of [
        ['makersuite','gemini-4-neon',true],['makersuite','gemini-4-hydrogen',true],
        ['makersuite','gemini-40',false],['makersuite','gemini-3.5-flash',false],
        ['custom','gemini-4-neon',false],['vertexai','gemini-4-neon',false]
      ]) {
        for (const enabled of [true,false]) {
          reset(); oai.chat_completion_source = source; oai.function_calling=enabled;
          const prior = oai.show_thoughts;
          const req = prepare(def(), { params:{chat_completion_source:source,model,include_reasoning:false,reasoning_effort:'low'} });
          req.send();
          check(req.data.include_reasoning===expected && oai.show_thoughts===prior && req.data.reasoning_effort==='low' &&
            !req.data.tools && !req.data.tool_choice && oai.function_calling===enabled,
            '逐次处理 Gemini 4 的推理返回参数，保留强度与酒馆显示设置 · '+source+'/'+model+'/'+enabled);
        }
      }
      for (const source of ['custom','openai','makersuite','claude']) {
        reset(); oai.chat_completion_source = source; oai.function_calling = false;
        const req = cloned({params:{...opts.params,chat_completion_source:source}});
        untouched(req, '酒馆函数调用关闭 · '+source);
        check(oai.function_calling===false, '处理副本不改动酒馆函数开关 · '+source);
      }
      reset(); const changedSource = cloned({params:{...opts.params,chat_completion_source:'openai'}});
      oai.chat_completion_source = 'openai';
      untouched(changedSource,'复制中途切换连接');
      Object.assign(oai, {chat_completion_source:'custom',function_calling:true});
      for (const type of ['normal','swipe','regenerate']) {
        reset();
        const req = cloned({type}), repeated = copy(req.data);
        untouched(req, type);
        fire('CHAT_COMPLETION_SETTINGS_READY', repeated);
        check(!latest() && repeated.messages[3].content===old && req.chat[3].content===old,
          '不接管第三方复制的消息，不改动原件 · '+type);
      }
      for (const [name, mutate] of Object.entries({
        content: r => { r.data.messages[4].content += ' '; },
        role: r => { r.data.messages[4].role = 'assistant'; },
        name: r => { delete r.data.messages[4].name; },
        added: r => { r.data.messages[3].foo = true; },
        order: r => { r.data.messages.reverse(); },
        missing: r => { r.data.messages.pop(); },
        rewritten: r => { r.chat[3].content += 'x'; r.data.messages[3].content += 'x'; },
        edited: () => fire('MESSAGE_EDITED', 1),
        source: () => fire('MAIN_API_CHANGED'),
        sourceMismatch: r => { r.data.chat_completion_source = 'openai'; },
        missingType: r => { delete r.data.type; },
        wrongType: r => { r.data.type = 'swipe'; },
        quiet: r => { r.data.type = 'quiet'; },
        schema: r => { r.data.json_schema = {name:'mvu_json_patch'}; },
        pluginTool: r => { r.data.tools = [{type:'function',function:{name:'weather'}}]; },
        variableTool: r => { r.data.tools = [{type:'function',function:{name:'mvu_VariableUpdate'}}]; },
        malformedTools: r => { r.data.tools = {}; },
        noTools: r => { r.data.tool_choice = 'none'; },
        required: r => { r.data.tool_choice = 'required'; },
        named: r => { r.data.tool_choice = {type:'function',function:{name:'weather'}}; },
        stopped: () => fire('GENERATION_STOPPED'),
        ended: () => fire('GENERATION_ENDED', ctx.chat.length),
        elapsed: () => { virtualNow += 61000; },
        otherChat: () => { ctx.chatId += '-other'; },
      })) {
        reset(); const req = cloned(); mutate(req); untouched(req, name);
      }
      reset(); untouched(cloned({bad:true}), '没有对应的提示来源');
      reset(); untouched(cloned({mutate:c=>{c[0]=copy(c[0]);}}), '组包完成前已丢失原件');
      reset(); const signal = {aborted:false};
      fire('GENERATION_STARTED','normal',{signal},false);
      const cancelled = cloned({begun:true}); signal.aborted=true;
      untouched(cancelled,'取消后迟到');
      reset(); untouched(cloned({automatic:true}), '自动触发');
      reset(); untouched(cloned({type:'quiet'}), '后台');
      reset(); fire('GENERATION_STARTED','normal',{},false); untouched(cloned(), '两个起点');
      reset(); const a = cloned(), b = cloned();
      untouched(b, '同时待发的相同回合 B'); untouched(a, '同时待发的相同回合 A');
      reset(); const main = cloned(), side = prepare(def(), {type:'quiet'});
      side.send(); untouched(main, '中间出现后台请求');
      reset(); const orig = prepare(oldRows(),opts), copied = cloned();
      untouched(copied, '另有待发原件'); orig.send();
      check(latest()?.trusted, '完整复制未获认领仍保留原件的引用关联');
    } finally {
      for (const key of ['chat_completion_source','function_calling','squash_system_messages'])
        if (saved[key]) Object.defineProperty(oai,key,saved[key]); else delete oai[key];
      if (canCall === undefined) delete ctx.canPerformToolCalls; else ctx.canPerformToolCalls = canCall;
      reset();
    }
  }
  const origSettings = sig(oai);
  checkRequestBaseline({ctx,oai,preset,reset,run,ai,user,api,history,src,sequence,pg,check});
  check(sig(oai)===origSettings,'对照结束后宿主设置不变');
  // 某些旧对话只有工具参数里还存着正文。只在请求副本中还原，不覆盖旧楼或第三方调用。
  {
    const name='hemini_reply', failure='Error: No tool with the name "hemini_reply" has been registered.';
    const body='她收起纸条。<UpdateVariable><JSONPatch>[]</JSONPatch></UpdateVariable>';
    const plugin={id:'plugin',type:'function',function:{name:'weather',arguments:'{}'}};
    for (const mode of ['旧楼','旧候选','混合插件','已有回复','缺失记录','残缺参数','回执不匹配']) {
      reset();
      const invocation={id:'old',name,error:true,result:failure};
      const extra=mode==='旧候选' ? {swipe_tool_calls:[{tool_invocations:[invocation]}]} :
        mode==='缺失记录' ? {} : {tool_invocations:[invocation]};
      ctx.chat=[user('请收好纸条。'),{...ai(''),is_system:true,extra},user('接着呢？')];
      const args=mode==='残缺参数' ? '{"reply_text":"未完' : sig({reply_text:body});
      const call={id:'old',type:'function',function:{name,arguments:args}};
      const mixed=mode==='混合插件', existing=mode==='已有回复';
      const rows=[history(1,ctx.chat[0].mes,'user'),
        history(2,'','assistant',{tool_calls:mixed?[call,plugin]:[call]}),
        history(3,failure,'tool',{tool_call_id:mode==='回执不匹配'?'other':'old'})];
      if (mixed) rows.push(history(4,'晴','tool',{tool_call_id:plugin.id}));
      if (existing) rows.push(history(4,'已有正文。'));
      rows.push(history(5,ctx.chat.at(-1).mes,'user'));
      const original=sig(ctx.chat), req=prepare(rows,{params:pg}), before=sig(req.chat);
      const data=req.send(), expected=[req.chat[0]];
      if (mixed) expected.push({...req.chat[1],tool_calls:[plugin]},req.chat[3]);
      expected.push({role:'assistant',content:existing?'已有正文。':body},req.chat.at(-1));
      const unchanged=['缺失记录','残缺参数','回执不匹配'].includes(mode);
      check(sig(data.messages)===(unchanged ? before : sig(expected)) && !data.tools && !data.tool_choice,
        '只从有对应失败记录的完整旧参数找回正文 · '+mode);
      check(sig(ctx.chat)===original && sig(req.chat)===before,'不改原聊天和宿主消息 · '+mode);
    }
    reset();
  }
  for(const side of ['quiet','impersonate']) {
    reset(); api.setConfig({wordMin:2800,wordMax:3500});
    fire('GENERATION_STARTED', side, {}, false);
    for (let i=0;i<5;i++) {
      run(sequence(),{params:pg});
      check(latest().trusted && latest().words?.min===2800 && latest().words?.max===3500 &&
        (i<3 || !latest().notes.some(n=>n.includes('多轮同时'))), side+' 失联不影响第 '+(i+1)+' 次篇幅，也不无限续期');
      virtualNow+=30000;
    }
    reset();
    fire('GENERATION_STARTED',side,{},false); fire('GENERATION_ENDED',ctx.chat.length);
    run(sequence(),{params:pg});
    check(!latest().notes.some(n=>n.includes('多轮同时')),side+' 提前结束不污染下一轮');
    reset();
    const signal={aborted:false};
    fire('GENERATION_STARTED',side,{signal},false); signal.aborted=true;
    run(sequence(),{params:pg});
    check(!latest().notes.some(n=>n.includes('多轮同时')),side+' 已取消不参与世界书归属判断');
  }
  reset(); api.setConfig({wordMin:1700,wordMax:2400});
  {
    reset();
    const begin = '外部说明\n<status_current_variables>\n', end = '\n</status_current_variables>\n保留结尾';
    const string = JSON.stringify(' 包含  双空格、"引号"、\\、换行\n和括号 } ');
    const raw = '{\r\n  "a": ' + string + ', "n": 91234567890123456789,\n  "n": -0.010e+2, "items": [ true, null, { } ]\n}';
    const flat = '{"a":' + string + ',"n":91234567890123456789,"n":-0.010e+2,"items":[true,null,{}]}';
    const block = begin+raw+end;
    const scene = (s,role='system',extra={}) => [...sequence(),history(5,s,role,extra)];
    const pair = prepare(scene(block),{params:pg}), out = pair.send();
    check(out.messages.at(-1).content===begin+flat+end && pair.before.at(-1).content===block &&
      latest().stateCompact===raw.length-flat.length, '变量快照只移除字符串以外的空白，保留转义、大数、重复键、结构与原件');
    for(const content of [block+block, begin+'{\n "x": 1, }'+end, '~~'+'~json\n'+block+'\n~~~',
      '<!--'+block+'-->', '<pre>'+block+'</pre>', begin+raw, block.replace('status_current_variables','example')])
      check(run(scene(content),{params:pg}).messages.at(-1).content===content,'不精简残缺、示例或歧义快照');
    for(const role of ['assistant','user'])
      check(run(scene(block,role),{params:pg}).messages.at(-1).content===block,'保留角色或玩家原话 '+role);
    check(run(scene(block,'system',{name:'第三方'}),{params:pg}).messages.at(-1).content===block,'保留带名字的其他系统消息');
    api.setConfig({clean:'off'});
    check(run(scene(block),{params:pg}).messages.at(-1).content===block,'关闭清理后不动状态');
    reset();
  }
  {
    const stamp=JSON.stringify(oai);
    const a='展馆甲在东街。', b='档案乙在右手。', c='今天下雨了。';
    const v=(id,type,body)=>card(id,{type,required:true,levels:{brief:body,standard:body,full:body}});
    const sendCards=entries=>packet(entries);
    const duplicateCount=d=>text(d).split(a).length-1;
    const initial=ctx.extensionPrompts;
    for (const cfg of [{},{world:true},{worldDelta:true},{world:true,worldDelta:true},{worldDelta:true,pluginSplit:true,stableCache:true}]){
      reset();api.setConfig(cfg);
      const activated=[a,b].map((content,i)=>({content,world:'画室',uid:i,order:i+10,constant:false,role:0,position:0}));
      const wi=sequence();wi.splice(2,0,src('worldInfoBefore',a+'\n'+b));
      const wiOnly=run(wi,{entries:activated,params:pg});
      const both=run(wi,{entries:activated,params:pg,packet:sendCards([v('甲','place',a),v('乙','item',b),v('丙','event',c)])});
      check(duplicateCount(wiOnly)===1 && duplicateCount(both)===1 && latest().context.stats.present===2 && text(both).includes(c),'合并世界书逐条去重且不漏掉新条目 '+JSON.stringify(cfg));
    }
    for (const flag of [false,true]){
      reset();api.setConfig({pluginSplit:flag});
      ctx.extensionPrompts={'4_vectors_data_bank':{value:a+'\n'+b,role:0,position:0}};
      const both=def();both.splice(1,0,src('vectorsDataBank',a+'\n'+b));
      const d=run(both,{packet:sendCards([v('甲','place',a),v('乙','item',b),v('丙','event',c)])});
      check(duplicateCount(d)===1 && latest().context.stats.present===2 && text(d).includes(c),'插件核对后只发送一次 '+flag);
    }
    if (initial===undefined)delete ctx.extensionPrompts;else ctx.extensionPrompts=initial;
    reset();
    const duplicate=run(def(),{packet:sendCards([v('甲','place',a),v('乙','item',a)])});
    check(duplicateCount(duplicate)===1,'同来源不同编号且三个档位原文完全相同只发一次');
    for(const prefix of [false,true]){
      reset();api.setConfig({prefix,stableCache:true,worldDelta:true});
      const event=[{content:a,world:'画室',uid:1,order:15,constant:false,role:0,position:0}];
      const reports=[];
      for(const active of [false,true,false]) {
        const req=sequence();
        if(active)req.splice(2,0,src('worldInfoBefore',a));
        const d=run(req,{entries:active?event:[],params:pg});
        reports.push({active,fixed:latest().prefixed||0,worldMoved:latest().moved,lcp:latest().prefixMatch?.common,tot:d.messages.length});
      }
      check(reports.every(r=>r.fixed===0) && reports[1].worldMoved===1 && reports.slice(1).every(r=>r.lcp>=8),'增量世界书开关前后固定规则不跳位 '+prefix);
    }
    check(stamp===JSON.stringify(oai),'合并去重不改玩家设置');reset();
  }

  {
    reset();
    const rule = prompt(fixed[0]), original = rule.content;
    const base = run(sequence(), {params:pg});
    check(base.messages.some(m=>m.content===original) && !latest().words, '原有玩家默认沿用 1700～2400 的完整原文');
    check(original.includes('目标约 2,000 字') && original.includes('临近 2,400 字') && !original.includes('1,968') && !original.includes('弹性区间'),'默认 2400 字保留目标约 2000 字与临近 2400 字自然收尾');
    const modest=run(sequence(),{params:{...pg,max_tokens:2048}});
    check(text(modest).includes(original) && modest.max_tokens===2048,
      '用户选的数值恰好等于默认范围，仍按原数值发出');
    for(const [a,b,n,avg,last] of [[700,1100,9,100,8],[3000,3800,32,106,28],[5000,8000,62,105,53],[2871,3610,31,105,27]]) {
      api.setConfig({wordMin:a,wordMax:b});
      const packet=run(sequence(),{params:pg}), body=text(packet);
      check(body.includes(`正文共 ${n} 个自然段，每段平均 ${avg} 字`) &&
        body.includes(`从第 ${last} 段开始收束，第 ${n} 段结束`) && !body.includes('<!--hm:') &&
        packet.max_tokens===pg.max_tokens && body.split('<length_target>').length===2,
        '一次生成按区间推算段落与结尾，沿用原格式和额度 '+a);
    }
    for(const a of [1,60,8000]){
      api.setConfig({wordMin:a,wordMax:a});
      const msg=text(run(sequence(),{params:pg}));
      check(msg.includes('纯正文固定 '+a.toLocaleString('en-US')+' 字') &&
        (a>100||!msg.includes('个自然段')), '上下限相同、超短正文只定一个字数 '+a);
    }
    api.setConfig({wordMin:600,wordMax:1000});
    const short=run(sequence(),{params:pg});
    const ruleText=short.messages.find(m=>m.content?.includes('<length_target>')).content;
    const extras = [{tools:[]},{response_format:{type:'text'}},{tools:[{type:'function',function:{name:'weather'}}],tool_choice:'auto'},
      {functions:[{name:'weather'}],function_call:'none'}];
    for (const opts of extras) {
      const draft=prepare(sequence(),{params:{...pg,...opts}}), data=draft.send();
      check(text(data).includes(ruleText) && !text(data).includes(original) &&
        Object.keys(opts).every(k=>data[k]===opts[k]) && draft.before.some(m=>m.content===original),
        '可选工具与纯文本声明保留原配置并使用自选篇幅 '+sig(opts));
    }
    for(const opts of [{response_format:{type:'json_object'}},{json_schema:{name:'task'}},{tool_choice:'required'},
      {function_call:{name:'weather'}},{responseSchema:{}},{responseMimeType:'application/json'}])
      check(text(run(sequence(),{params:{...pg,...opts}})).includes(original),'不干涉结构化与指定工具 '+sig(opts));
    const squash = oai.squash_system_messages;
    oai.squash_system_messages=true;
    try {
      const extra='\n其他条目  原样\n保留  ', merged=(s,id=fixed[0])=>[...sequence().slice(0,8),src(id,s)];
      const mergedDraft=prepare(merged(original+extra),{params:pg});
      const data=mergedDraft.send();
      check(data.messages.at(-1).content===ruleText+extra && mergedDraft.before.at(-1).content===original+extra &&
        !latest().trusted && !data.tools,'合并系统消息仅替换核对过的篇幅，保留其他配置与通道');
      for(const rows of [merged(original+extra,'worldInfoBefore'), merged(original+'\n'+original), merged(original+'我改过')])
        check(text(run(rows,{params:pg})).includes(original),'不改归属有疑问的系统消息');
      const edited=run(merged(original+extra),{params:pg,mutate:chat=>{chat.at(-1).content+='changed';}});
      check(edited.messages.at(-1).content===original+extra+'changed','不覆盖插件后续对篇幅所在段落的改动');
      const suffix='\n'+fixed.slice(1,5).map(k=>builtin(k).content).join('\n');
      const joined=merged('状态模板\n'+original+suffix,'chatHistory-5');
      const expanded=run(joined,{params:pg,mutate:chat=>{chat.at(-1).content='更新后的状态\n'+original+suffix;}});
      check(expanded.messages.at(-1).content==='更新后的状态\n'+ruleText+suffix,'合并后只更新原条目，保留已展开的状态及后续规则');
      const before = fixed.slice(-3).map(k=>builtin(k).content).join('\n')+'\n';
      const tail = merged(before+original+'\n标记',fixed.at(-3));
      check(run(tail,{params:pg}).messages.at(-1).content===before+ruleText+'\n标记','篇幅移至末尾后识别合并的出厂规则');
      const duplicate=run([...joined,src('worldInfoAfter',original)],{params:pg});
      check(!latest().words && !text(duplicate).includes(ruleText),'两个系统消息都有篇幅时不改写');
      activate(fixed[0],false);
      check(text(run(joined,{params:pg})).includes(original),'合并后关闭篇幅时也不改写');
      activate(fixed[0]);
    } finally {
      if(squash===undefined) delete oai.squash_system_messages; else oai.squash_system_messages=squash;
    }
    check(ruleText.includes('600～1,000 字') && ruleText.includes('临近 1,000 字') &&
      !/弹性区间|2,400|2,000/.test(ruleText) && ruleText.endsWith('</length_target>') &&
      short.max_tokens===pg.max_tokens,'短篇区间保留标签和输出额度，按上限自然收尾');
    api.setConfig({wordMin:3500,wordMax:4500});
    const config = api.getConfig();
    check(config.wordMin===3500 && config.wordMax===4500 && storage.get('hemini-protocol-cfg-v1')?.includes('4500'),
      '玩家选择只存本机，不改预设出厂文本');
    for (const type of ['normal','regenerate','swipe','continue']) {
      const req = prepare(sequence(), {type,params:pg});
      const data = req.send(), changed=data.messages.filter((m,i)=>m!==req.before[i]);
      check(changed.length===1 && changed[0].role==='system' && changed[0].content.includes('3,500～4,500') &&
        changed[0].content.includes('临近 4,500 字') && !/2,400|2,000|三四千/.test(changed[0].content) &&
        data.max_tokens===pg.max_tokens && rule.content===original && latest().words?.target===4000,
        type+' 只调整本次请求里的篇幅规则，保留其余消息、原始规则和 Token 配额');
    }
    check(!text(run(sequence(),{type:'quiet'})).includes('3,500'), '后台任务不加正文篇幅');
    for (const mode of ['lite','full']) {
      api.setConfig({mode});
      check(text(run(sequence(),{params:pg})).includes('3,500～4,500'),mode+' 下继续使用个性篇幅');
    }
    api.setConfig({mode:'off'});
    check(text(run(sequence())).includes(original),'无管理器时原生模式不在发包后改写内容');
    // 模拟酒馆接通管理器，恢复出厂文本后，首轮也应按保存值组装。
    const initial = oai.prompts;
    ctx.promptManager.serviceSettings = oai;
    try {
      fire('GENERATION_STARTED','normal',{},false);
      const native = prepare(sequence(),{begun:true,params:pg});
      check(native.send().messages === native.before && text(native.data).includes('3,500～4,500') &&
        !state().records.length && rule.content===original,'原生模式在组装前同步篇幅，不启动消息整理');
      api.setConfig({wordMin:700,wordMax:1100});
      check(prompt(fixed[0]).content.includes('700～1,100'),'原生模式下直接切换篇幅');
      api.setConfig({wordMin:3500,wordMax:4500});
    } finally { delete ctx.promptManager.serviceSettings; oai.prompts = initial; }
    api.setConfig({mode:'full'});
    ctx.promptManager.overriddenPrompts=[fixed[0]];
    check(text(run(sequence())).includes(original),'用户或插件已经覆盖规则时不改');
    delete ctx.promptManager.overriddenPrompts;
    rule.content += '自定义页尾';
    check(text(run(sequence())).includes(original+'自定义页尾'),'用户改过篇幅原文则原样保留');
    rule.content=original;
    activate(fixed[0],false);
    check(text(run(sequence())).includes(original),'篇幅开关关闭后不改写意外残留的规则');
    activate(fixed[0]);
    api.setConfig({prefix:true});
    check(text(run(sequence(),{params:pg})).includes('3,500～4,500') && latest()?.prefixed===fixed.length,
      '玩家篇幅不影响固定规则前移');
    const tail = sequence();
    tail.splice(tail.length-2,0,...tail.splice(8,1));
    const moved = run(tail,{params:pg});
    check(latest().prefixed===fixed.length && text(moved).includes('3,500～4,500') &&
      text(moved).indexOf('</slate_cot>') < text(moved).indexOf('<length_target>'),'新版篇幅位置兼容固定规则前移');
    const small=run(sequence(),{params:{...pg,max_tokens:2048}});
    check(small.max_tokens===2048 && latest().notes.some(s=>s.includes('3500～4500')) && !latest().notes.some(s=>s.includes('2000 字')),
      '低额度诊断使用实际自选范围，不代改输出额度');
    check(latest().words.max === 4500 && api.getConfig().wordMax===4500 && small.max_tokens===2048 &&
      text(small).includes('3,500～4,500'),'额度较低时原样发送自选范围，不代改额度');
    api.setConfig({wordMin:7000,wordMax:8000,wordLinked:true});
    const lowCap=run(sequence(),{params:pg});
    check(latest().words.max===8000 && latest().words.min===7000 && api.getConfig().wordMin===7000 &&
      text(lowCap).includes('7,000～8,000') && latest().notes.some(n=>n.includes('8192 Token')) &&
      lowCap.max_tokens===8192,'低额度只作提示，保留已锁的范围和最大输出值');
    api.setConfig({wordMin:7000,wordMax:10000,wordLinked:false});
    for(const pace of ['hemini_pace_slow','hemini_pace_very_slow']) {
      const enabled=oai.prompt_order.map(o=>o.order.find(x=>x.identifier===pace)?.enabled);
      const source=prompt(pace).content;
      try {
        activate(pace);
        const slow=()=>sequence().map(r=>r.identifier==='hemini_pace_normal'?builtin(pace):r);
        const req=run(slow(),{params:{...pg,max_tokens:65535}});
        check(text(req).includes('7,000～10,000 字') && text(req).includes('临近 10,000 字') &&
          text(req).includes('在本轮篇幅范围内写透当前一拍') && !text(req).includes('低于 2000 字') &&
          prompt(pace).content===source,pace+' 和自选长篇使用同一字数下限，仅修改发包副本');
        prompt(pace).content=source+'自定义节奏';
        check(text(run(slow(),{params:pg})).includes('低于 2000 字'),pace+' 手改规则保持原文');
      } finally {
        prompt(pace).content=source;
        oai.prompt_order.forEach((o,i)=>{const r=o.order.find(x=>x.identifier===pace); if(r) r.enabled=enabled[i];});
      }
    }
    api.setConfig({wordMin:8000,wordMax:8000,wordLinked:true});
    check(text(run(sequence(),{params:{...pg,max_tokens:65535}})).includes('8,000～8,000') &&
      latest().words.target===8000,'相同上下限得出单一目标');
    check(api.setConfig({wordMin:3000,wordMax:20001}).wordMax===20001 &&
      text(run(sequence(),{params:{...pg,max_tokens:65535}})).includes('20,001'),'超过两万字的目标按填写值发送');
    for (const n of [0,-1,4.5,'1e4',null,Number.MAX_SAFE_INTEGER+1,5000]) {
      const saved=api.setConfig({wordMin:n,wordMax:4000});
      check(saved.wordMin===1700 && saved.wordMax===2400,'无效的旧存储值回到原版区间 '+n);
    }
    reset();
    check(sig(base.messages)===sig(run(sequence(),{params:pg}).messages),'恢复默认后全包精确复原');
  }
  const clockRule = prompt('addon_scene_clock'), clockBody = clockRule.content;
  const inBackground = () => text(run(def(), { type: 'quiet' }));
  check(!inBackground().includes(clockBody), '内置规则能在后台单独隔离');
  clockRule.content = '手' + clockBody.slice(1);
  check(inBackground().includes(clockRule.content), '同对象等长改字立即生效，自定义内容不被当成出厂规则');
  clockRule.content = clockBody;
  check(!inBackground().includes(clockBody), '改回出厂原文后重新识别');
  ctx.promptManager.overriddenPrompts = ['addon_scene_clock'];
  check(inBackground().includes(clockBody), '正文未变时仍需检查本轮覆盖关系');
  delete ctx.promptManager.overriddenPrompts;
  activate('addon_scene_clock', false);
  check(inBackground().includes(clockBody), '同一规则关掉后不沿用上一轮归属');
  activate('addon_scene_clock');
  for (const type of ['normal', 'regenerate', 'swipe']) {
    reset(); api.setConfig({ prefix: true });
    const params = type==='normal' ? pg : {...pg,model:'another',chat_completion_source:type==='swipe'?'openai':'custom'};
    const p = prepare(sequence(), { params, type }), old = p.before.slice();
    const next = p.send().messages;
    const order = [...old.slice(0, 3), ...old.slice(8, -1), ...old.slice(3, 8), old.at(-1)];
    check(latest().prefixed === fixed.length && order.length === next.length &&
      order.every((m, i) => m === next[i]) && p.before.every((m, i) => m === old[i]) &&
      sig(oai) === origSettings, type + ' 前移仅改发送副本上的顺序，不增加、删减或改写任何原文');
  }
  {
    reset(); api.setConfig({ prefix: true });
    const withAntiCeo = sequence();
    const dictionPos = withAntiCeo.findIndex(r => r.identifier === 'hemini_modern_diction');
    withAntiCeo.splice(dictionPos + 1, 0, builtin('hemini_anti_ceo'));
    const pCeo = prepare(withAntiCeo, { params: pg, type: 'normal' });
    pCeo.send();
    check(latest().prefixed === fixed.length + 1, '防霸总化开启时同样兼容固定规则前移');
  }
  for (const [label, options, config, edit] of [
    ['手动关闭', {}, { prefix: false }], ['兼容模式', {}, { mode: 'lite' }],
    ['世界书分流', {}, { world: true }], ['深度重排', {}, { depth: true }],
    ['自定义合并消息', { params: { custom_prompt_post_processing: 'merge' } }],
    ['非流式', { params: { stream: false } }], ['小预算', { params: { max_tokens: 4096 } }],
    ['自定义停止词', { params: { stop: ['截止'] } }], ['工具', { params: { tools: [] } }],
    ['手动续写', { type: 'continue' }], ['后台触发', { automatic: true }],
    ['动态世界书', { entries: [{ content: '今日事项' }] }], ['适配器', { packet: packet([]) }],
    ['未识别来源', { bad: true }], ['玩家改写规则', {}, {}, a => { a[8].content += '用户补充'; }],
    ['插入自定义规则', {}, {}, a => a.splice(-3, 0, src('local', '用户规则'))],
    ['修改次序', {}, {}, a => { [a[8], a[9]] = [a[9], a[8]]; }],
    ['外部深度资料', {}, {}, a => a.splice(5, 0, history(9, '深度 3', 'system'))],
    ['多模态', {}, {}, a => { a[5].content = [{ type: 'text', text: '我说的话' }]; }],
    ['附加字段', {}, {}, a => { a[6].name = '原说话人'; }],
    ['移除标记', {}, {}, a => a.pop()], ['无历史起点', {}, {}, a => a.splice(3, 1)],
  ]) {
    reset(); api.setConfig({ prefix: true, ...config });
    const items = sequence();
    edit?.(items);
    const original = prepare(items, { ...options, params: { ...pg, ...options.params } });
    check(original.send().messages === original.before && !latest().prefixed, label + ' 保留原顺序');
    if (label === '小预算') check(latest().notes.some(s => s.includes('8192')) && original.data.max_tokens === 4096,
      'PG 低预算只在诊断中解释，不更改玩家上限');
  }
  reset();
  const invalid = prepare(oldRows());
  Object.freeze(invalid.data); invalid.send();
  check(invalid.data.messages === invalid.before && !state().records.length, '只读请求对象无部分写入');
  const hugeText = def(); hugeText[3].content = '大'.repeat(300000);
  const hp = prepare(hugeText);
  check(hp.send().messages === hp.before && !latest().bytes, '超长文本跳过缓存拷贝，不截断、不丢正文');

  // 总结的并发、回滚、超时和失效恢复。所有回复均合成，禁止外联。
  const makeLongChat = () => {
    reset();
    ctx.chat = [ai('开场'), ...Array.from({ length: 21 }, (_, i) => i % 2 ? ai('旧楼' + i) : user('玩家' + i))];
    se.updateCfg({ batchSize: 6, keepRecent: 4, autoEnabled: false, modelMode: 'main' });
    fire('CHAT_CHANGED');
  };
  const sample = JSON.stringify({ volume_summary: '窗前拾起一封信。', ledger: { timePlace: '周三', promises: '去海边' } });
  await testTurnState({api,se,ctx,win,fire,run,answer,latest,reset,makeLongChat,sample,check});
  const summary = () => ctx.chatMetadata.hemini_summary;
  const archive = () => extPrompts.hemini_memory_summary;
  const countHidden = () => ctx.chat.filter(m => m.is_system).length;
  const preserved = () => !countHidden() && !summary()?.volumes.length && !archive();
  {
    const before=oai.openai_max_tokens;
    makeLongChat();
    oai.openai_max_tokens=65535;
    ctx.chat.splice(9);
    se.updateCfg({autoEnabled:true,batchSize:12});
    api.setConfig({wordMin:6000,wordMax:8000});
    let calls=0;
    ctx.generateRaw=async()=>{calls++;return sample};
    const short=await se.summarizeNow(true);
    check(!short.ok&&!calls&&se.getBadge().autoThreshold===16000,'字数上限高但旧消息很短时不提前付费');
    ctx.chat[2].mes='水'.repeat(8000);
    ctx.chat[4].mes='山'.repeat(8000);
    activate('hemini_word_count_2000',false);
    check(se.getBadge().autoThreshold===24000 && !se.getBadge().autoReady,'关掉篇幅恢复默认自动总结条件');
    activate('hemini_word_count_2000');
    check(se.getBadge().autoReady && se.getBadge().batchCount===4 && se.getBadge().batchSize===12,'两条八千字旧回复加玩家发言即可提前成卷');
    const done=await se.summarizeNow(true);
    check(done.ok && calls===1 && countHidden()===4 && !ctx.chat[0].is_system && ctx.chat.slice(-4).every(m=>!m.is_system),
      '只归档整楼一次，保留原有开场和最近消息');
    makeLongChat();
    ctx.chat.splice(9);
    ctx.chat[2].mes='前'.repeat(18000);
    ctx.chat[3].mes='后'.repeat(7000);
    check(se.getBadge().autoReady && se.getBadge().batchCount===2 && se.getBadge().pendingCount===4,
      '下一整楼超出 24000 字时不等待满条数，不跳楼补位');
    if(before===undefined)delete oai.openai_max_tokens;else oai.openai_max_tokens=before;
  }
  makeLongChat();
  se.updateCfg({autoEnabled:true});
  ctx.chat.push(ai('测试变量的回复。'));
  const tailId=ctx.chat.length-1;
  const autoIds=()=>[...timers].filter(([,t])=>t.ms===1500).map(([id])=>id);
  fire('CHARACTER_MESSAGE_RENDERED',tailId);
  check(!autoIds().length,'单独重绘变量面板不会发起自动总结');
  fire('MESSAGE_RECEIVED',tailId,'normal');
  fire('CHARACTER_MESSAGE_RENDERED',tailId,'normal');
  const scheduled=autoIds();
  fire('CHARACTER_MESSAGE_RENDERED',tailId);
  fire('CHARACTER_MESSAGE_RENDERED',2);
  check(scheduled.length===1 && sig(scheduled)===sig(autoIds()),'正常收件只安排一次总结，MVU 重绘不延后也不重启计时');
  fire('CHAT_CHANGED');
  check(autoIds().length===1,'重载同一聊天不丢掉待触发的自动总结');
  ctx.chatId='chat-other';fire('CHAT_CHANGED');
  check(!autoIds().length,'切换聊天清除原自动总结任务');
  makeLongChat();
  let cleanedTranscript;
  ctx.chat[1].mes = '窗台<UpdateVariable>' + '值'.repeat(25000) + '</UpdateVariable><StatusPlaceHolderImpl/>';
  ctx.generateRaw = async ({prompt}) => {
    cleanedTranscript = prompt;
    return '<think>{"wrong":true}</think>\n<reasoning>{示例}</reasoning>\n' + sample;
  };
  check((await se.summarizeNow(false)).ok && ctx.chat[1].is_system && cleanedTranscript.includes('窗台') &&
    !/UpdateVariable|StatusPlaceHolderImpl/.test(cleanedTranscript) && ctx.chat[1].mes.includes('UpdateVariable'),
    '总结只去除副本上的变量块，思考内的大括号不干扰解析');
  makeLongChat();
  ctx.generateRaw = async () => '{"ledger":{}}';
  check((await se.summarizeNow(false)).msg.includes('volume_summary') && preserved(), '显示应用自身产生的可操作错误');
  ctx.generateRaw = async () => { throw Error('凭据与隐私不能显示'); };
  check(!(await se.summarizeNow(false)).msg.includes('凭据') && preserved(), '不透传外部异常内容');
  for (const m of ctx.chat.slice(1,-4)) m.extra = { media: [{}] };
  check(se.getBadge().pendingCount === 0 && se.getBadge().skippedCount === 17, '媒体楼不属于待总结分子，跳过数单列');
  makeLongChat(); saves = 0;
  ctx.generateRaw = async () => sample;
  const originalTexts = sig(ctx.chat.map(m => m.mes));
  run(); answer();
  check((await se.summarizeNow(false)).ok && countHidden() === 6 && !ctx.chat[0].is_system && !ctx.chat.at(-1).is_system &&
    summary().volumes[0].sources.length === 6 && saves === 1 && archive().includes('去海边'), '分批归档不吞全历史，单次保存并同步注入');
  ctx.chat.push(user()); run();
  check(latest().notes.some(t => t.includes('档案已更新')) && !latest().lcp && !state().ledgerSize, '档案版本变化后重建基线');
  await se.undoLastVolume();
  check(preserved() && saves === 2 && sig(ctx.chat.slice(0, 22).map(m => m.mes)) === originalTexts, '撤销恢复原文和隐藏状态');
  await se.summarizeNow(false); await se.summarizeNow(false);
  const oldN = ctx.chat.length;
  ctx.chat.splice(8); fire('MESSAGE_DELETED', 8);
  check(summary().volumes[0].id !== summary().volumes[1].id, '相邻快速归档必须使用独立卷编号');
  check(summary().volumes[1].invalid && countHidden() === 6 && archive().split('窗前').length === 2, '删到卷中间后解开受影响旧楼，仅保留上一卷');
  while (ctx.chat.length < oldN) ctx.chat.push(ai('新剧情'));
  se.syncInjection();
  check(se.getBadge().volumeCount === 1 && archive().split('窗前').length === 2, '新分支聊到旧长度不复活失效卷');
  ctx.chat[1].mes = '换一个结局'; fire('MESSAGE_EDITED', 1);
  check(!archive() && !countHidden(), '编辑已归档原文后释放相关隐藏楼层，后续过期账本不再注入');
  await se.pruneFutureVolumes(); check(!summary().volumes.length, '清理失效卷后保留可继续对话状态');
  makeLongChat(); await se.summarizeNow(false);
  ctx.chat.splice(3, 1); ctx.chat[8].is_system = true; fire('MESSAGE_DELETED', ctx.chat.length);
  check(!archive() && countHidden() === 1 && ctx.chat[8].is_system, '中间删楼后按归属释放，仅保留用户手动隐藏的消息');
  makeLongChat();
  let release;
  ctx.generateRaw = () => new Promise(resolve => { release = resolve; });
  const pending = se.summarizeNow(false);
  check(!(await se.summarizeNow(false)).ok && !countHidden(), '两次总结互不覆盖，等待时主聊天继续可用');
  ctx.chat[2].mes = '玩家后来改过'; release(sample);
  check(!(await pending).ok && preserved(), '等待时直接修改源楼，拒绝过期归档但保留全部正文');
  const switched = se.summarizeNow(false), oldMeta = ctx.chatMetadata;
  const releaseOld = release; makeLongChat(); releaseOld(sample);
  check(!(await switched).ok && preserved() && !oldMeta.hemini_summary, '等待时切换聊天不写入任一聊天');
  let rejectRemote;
  ctx.generateRaw = () => new Promise((_, reject) => { rejectRemote = reject; });
  const pendingRemote = se.summarizeNow(false);
  await advance(180000); await advance(300000);
  check(se.getBadge().busy && preserved(), '仍在等待归档服务时不按时长强制取消');
  rejectRemote(Error('HTTP 504 Gateway Timeout'));
  check(!(await pendingRemote).ok && preserved() && !se.getBadge().busy, '服务端实际超时后解除占用，保留原文');
  ctx.generateRaw = async () => '{"volume_summary":{}}';
  check(!(await se.summarizeNow(false)).ok && preserved(), '无效总结内容不能代替已写正文');
  makeLongChat();
  let attempts = 0;
  ctx.generateRaw = async () => { attempts++; throw Error('offline'); };
  await se.summarizeNow(true); await se.summarizeNow(true);
  check(attempts === 2 && preserved(), '偶发失败后，下一次新回复就自动重试');
  await se.summarizeNow(true);
  check(attempts === 2 && preserved(), '接着失败就让过一次新回复，不逐轮扣费');
  makeLongChat();
  for (let i = 1; i <= 15; i++) ctx.chat[i].extra = { media: [{ type: 'image' }] };
  check(!(await se.summarizeNow(true)).ok && attempts === 2 && preserved(), '跳过的媒体楼不计入自动总结付费门槛');
  makeLongChat();
  const save = ctx.saveChat; ctx.generateRaw = async () => sample;
  ctx.saveChat = async () => { throw Error('offline'); };
  check(!(await se.summarizeNow(false)).ok && preserved() && !ctx.chat[1].extra, '宿主保存异常时原位回滚，不遗留隐藏标记');
  ctx.saveChat = async () => false;
  check(!(await se.summarizeNow(false)).ok && preserved(), '显式保存失败不吞楼');
  ctx.saveChat = save; await se.summarizeNow(false);
  ctx.saveChat = async () => false; await se.undoLastVolume();
  check(countHidden() === 6 && summary()?.volumes.length === 1 && archive().includes('去海边'), '撤销失败不破坏原有档案');
  ctx.saveChat = save;
  makeLongChat();
  ctx.chat[1].mes = '长'.repeat(26000); ctx.chat[2].extra = { image: 'omit' };
  let largePrompt = '';
  ctx.generateRaw = async ({prompt}) => { largePrompt = prompt; return sample; };
  check((await se.summarizeNow(false)).ok && ctx.chat[1].is_system && largePrompt.includes(ctx.chat[1].mes)
    && !ctx.chat[2].is_system && countHidden()===1, '超长单楼完整单独归档，不吞掉含媒体的旧消息');
  ctx.generateRaw = async () => sample;
  makeLongChat();
  let sideCall;
  ctx.ConnectionManagerRequestService = { sendRequest: async (...args) => {
    sideCall = args; return { choices: [{ message: { content: sample } }] };
  } };
  se.updateCfg({ modelMode: 'profile', profileId: 'fixture' });
  check((await se.summarizeNow(false)).ok && sideCall[0] === 'fixture' && sideCall[3].includePreset === false &&
    sideCall[1].length === 2 && sideCall[3].stream === false, '独立副模型总结沿用原有两条提示，不夹带内置预设');
  reset();
  const updater = rt.getUpdater();
  const local = copy(preset);
  const remote = copy(preset);
  const customIds = ['user_first', 'user_mid_1', 'user_mid_2', 'user_last'];
  for (const identifier of customIds) local.prompts.push({ identifier, role: 'system', content: identifier, injection_depth: 0 });
  for (const [j, po] of local.prompt_order.entries()) {
    po.order.splice(1, 0, { identifier: customIds[1] }, { identifier: customIds[2] });
    po.order.unshift({ identifier: customIds[0] }); po.order.push({ identifier: customIds[3] });
    po.order.find(p => p.identifier === 'addon_scene_clock').enabled = !!j;
  }
  local.extensions.regex_scripts.splice(1, 0, { id: 'custom', disabled: true });
  const merged = updater.mergePresetData(local, remote, local);
  check(merged.mergedOrders.every((po, i) => sig(po.order.map(x => x.identifier)) === sig(local.prompt_order[i].order.map(x => x.identifier)) &&
    po.order.find(x => x.identifier === 'addon_scene_clock').enabled === !!i), '更新保留自建前、中、末尾位置及每套独立开关');
  check(merged.mergedRx[1].id === 'custom' && merged.mergedRx[1].disabled, '自定义正则在更新后保留顺序和开关');

  // 从文字到酒馆显示。把故障定位在回包、入楼还是显示这一层。
  const extraOrder = copy(remote);
  for (const po of extraOrder.prompt_order) po.order.unshift({ identifier: 'new-head', enabled: true });
  const front = updater.mergePresetData(local, extraOrder, local).mergedOrders;
  check(front.every(po => po.order[0].identifier === 'user_first' && po.order[1].identifier === 'new-head'),
    '新版增加第一条内置规则时仍然保留用户最前置的位置');
  for (const [raw, expected, hidden] of sampleCases) {
    const { html } = await render(preset.extensions.regex_scripts, raw, { depth: 0 });
    check(html.includes(expected) && (!hidden || !html.includes(hidden)), '残缺标签只影响对应模块 ' + expected);
  }
  const originalQuery = win.document.querySelector;
  win.document.querySelector = selector => selector.includes('.mes_text') ? {
    isConnected: true, querySelector: () => null,
    cloneNode: () => ({ querySelectorAll: () => [], querySelector: () => null, textContent: '' }),
  } : null;
  ctx.chat.push(user()); run(); answer('聊天记录里有这一段。');
  check(latest().result.classification === 'render_loss' && ctx.chat.at(-1).mes === '聊天记录里有这一段。', '显示层空白时只报疑似隐藏，不改原始楼层');
  win.document.querySelector = originalQuery;
  await testArchiveRecovery({ se, ctx, oai, check, reset, fire, timers, win, storage, extPrompts, advance });
  const { testArchiveMemory } = await import('./archive-memory.mjs');
  await testArchiveMemory({se,ctx,oai,win,storage,check,reset,fire,extPrompts,src,def,run,user,ai,text,latest,api});
  await testLongMemory({ api, ctx, se, oai, check, reset, src, def, run, prepare, fire, answer, history,
    latest, text, sig, state, user, ai, extPrompts, packet, card });
  const { testRetrievalGuard } = await import('./retrieval-guard.mjs');
  await testRetrievalGuard({ api, ctx, win, check, reset, prepare, fire, latest, packet, card, semantic, advance });
  // 负载基准。使用真实构建产物和事件路径，打印分位数，避免把机器调度抖动当作逻辑失败。
  const bench = (title, n, chars, context = null) => {
    const times = [], list = def();
    const body = '河风  ' + '文字'.repeat(Math.floor(chars / 2)) + clock;
    list.splice(3, 0, ...Array.from({ length: n }, (_, i) => history(i + 10, body, i % 2 ? 'user' : 'assistant')));
    for (let i = 0; i < 55; ++i) {
      const draft = prepare(list, { packet: context });
      const t0 = performance.now(); draft.send(); const ms = performance.now() - t0;
      if (i >= 5) times.push(ms);
    }
    times.sort((a, b) => a - b);
    console.log(title, '发包处理时间，中位数', times[25].toFixed(2), 'ms，P95', times[47].toFixed(2), 'ms');
    check(latest().trusted && latest().metrics.chars >= n * chars && state().records.length <= 3, title + '消息不丢失、记录有上限');
  };
  bench('普通 40 楼', 40, 780);
  bench('长对话 180 楼', 180, 980);
  bench('40 楼 + 512 条候选', 40, 780, huge);
  check(!sig(ctx.chatMetadata).includes('hemini_protocol') && ![...storage.keys()].some(k =>
    String(storage.get(k)).includes('窗边的猫') || String(storage.get(k)).includes('旧正文')), '多轮后无聊天和存储膨胀');
  const listenerCount = () => sig([...listeners].map(([k, handlers]) => [k, handlers.size]));
  const once = listenerCount(), oldAPI = api;
  api.start(); api.start();
  check(listenerCount() === once, '同一个运行实例重复启动也不会重复监听');
  storage.set('hemini-protocol-cfg-v1', '{');
  api.setConfig({ budget: 960 });
  check(JSON.parse(storage.get('hemini-protocol-cfg-v1') || '{}').budget===960, '重新保存设置可覆盖损坏的配置');
  api.action('defaults');
  check(noOldOptions(api.getConfig()),'恢复默认后不会恢复旧工具设置');
  api.setConfig({ ...oldPreferences, hooks:false, deepWorld:false, memory:'all' });
  const oldCfg = JSON.parse(storage.get('hemini-protocol-cfg-v1'));
  check(noOldOptions(oldCfg),'保存新设置不写入废弃的工具选项');
  storage.set('hemini-protocol-cfg-v1', sig({...oldCfg,...oldPreferences}));
  rt = startup(); api = rt.getProtocol();
  check(noOldOptions(api.getConfig()) && !api.getConfig().hooks &&
    !api.getConfig().deepWorld && api.getConfig().memory==='all', '重载旧设置忽略工具和防路由，不改变已有偏好');
  check(styles() === 1, '设置脚本热重载不会残留上一份样式');
  check(listenerCount() === once && win.fetch === fetchBefore && !oldAPI.offerContext([{}], packet([])), '热重载无重复监听、不接管 fetch、旧接口失效');
  run(); check(state().records.length === 1, '重新加载只生成一份记录');
  rt.dispose('test');
  check(styles() === 0, '卸载恢复原生思考显示');
  storage.set('hemini-hide-native-reasoning-v1', '0');
  rt = startup(); fire('CHAT_CHANGED');
  check(styles() === 0, '用户选择显示后重新加载会沿用这一选择');
  rt.dispose('test');
  // 新入口从完整成品另起两个实例。测试只使用合成回包，绝不访问网络。
  {
    storage.clear();
    rt = startup(); api = rt.getProtocol();
    try {
      check(!win.Response && !win.Function && win.fetch === fetchBefore, '无网络包装的测试宿主保持原入口');
      await checkDirectRequests({ ctx, oai, reset, prepare, ai, user, api, history, src, pg, check });
    } finally {
      rt.dispose('test');
    }
    storage.clear();
    storage.set('hemini-protocol-cfg-v1', sig(oldPreferences));
    const props = [[win,'Function'],[win,'Response'],[win,'Headers'],[win,'fetch'],[ctx,'canPerformToolCalls'],
      [ctx,'ToolManager'],[ctx,'registerFunctionTool'],[ctx,'unregisterFunctionTool'],[oai,'function_calling'],
      [oai,'chat_completion_source'],[oai,'squash_system_messages']].map(([obj,key]) => [obj,key,Object.getOwnPropertyDescriptor(obj,key)]);
    try {
      const sent = [], replies = [];
      const endpoint = '/api/backends/chat-completions/generate';
      Object.assign(win, { Function, Response, Headers, fetch: async (url,init) => {
        if (url !== endpoint) throw Error('测试禁止外联');
        sent.push(JSON.parse(init.body));
        const packet=sent.at(-1);
        const payload=packet.tools?.length && packet.tool_choice!=='none'
          ? {tool_calls:[{index:0,type:'function',id:'external',function:{name:'weather',arguments:'{"city":"上海"}'}}]}
          : {content:'模拟回包'};
        const finish_reason=payload.tool_calls ? 'tool_calls' : 'stop';
        const reply={choices:[{index:0,[packet.stream?'delta':'message']:{role:'assistant',...payload},finish_reason}]};
        const raw = packet.stream ? 'data: '+sig(reply)+'\n\ndata: [DONE]\n\n' : sig(reply);
        replies.push(raw);
        return new Response(raw,{headers:{'Content-Type':packet.stream?'text/event-stream':'application/json'}});
      }});
      const registered = [{name:'weather'}], registryChanges = [];
      ctx.ToolManager={tools:registered};
      ctx.registerFunctionTool = t=>registryChanges.push(['register',t]);
      ctx.unregisterFunctionTool = name=>registryChanges.push(['unregister',name]);
      Object.assign(oai, { function_calling:true, chat_completion_source:'custom', squash_system_messages:false });
      ctx.canPerformToolCalls = () => true;
      rt = startup(); api = rt.getProtocol();
      check(noOldOptions(api.getConfig()) && oai.function_calling, '旧的开启偏好失效，酒馆函数调用仍可用');
      const firstRequest=run(def(),{params:{...pg,stream:false}});
      check(!firstRequest.tools && !firstRequest.tool_choice && !sig(firstRequest).includes('hemini_reply'),
        '读入旧版配置后首个请求不带正文工具');
      await checkDirectRequests({ ctx, oai, reset, prepare, ai, user, api, history, src, pg, check,
        send: async data => {
          const count=sent.length;
          const result = await win.fetch(endpoint,{method:'POST',body:sig(data)});
          const raw = await result.text();
          check(sent.length===count+1,'每个请求只发出一次');
          check(raw===replies[count], '保留普通回复与第三方工具完整回包 · '+(data.stream?'流式':'非流式'));
          return sent.at(-1);
        }
      });
      reset();
      const request = (params={}, image=false) => {
        const rows = def();
        if (image) rows[6].content = [{type:'text',text:'图片测试'}, {type:'image_url',image_url:{url:'mock.png'}}];
        run(rows, { params:{ ...pg, stream:false, tools:[], ...params } });
        return latest();
      };
      request();
      const same=request();
      check(same.lcp && !same.lcp.providerChanged, '相同请求不误报缓存前缀变化');
      const media=request({},true);
      check(media.metrics.media===1 && !media.lcp, '图片附件跳过字节比较');
      const weather={type:'function',function:{name:'weather',parameters:{type:'object',properties:{}}}};
      oai.function_calling = false;
      ctx.canPerformToolCalls = () => false;
      for (const source of ['custom','openai','makersuite','claude']) {
        reset(); oai.chat_completion_source = source;
        const req = prepare(def(),{params:{...pg,stream:false,model:'test-model',chat_completion_source:source}});
        req.data.messages = copy(req.data.messages);
        const before = sig(req.data);
        req.send();
        check(sig(req.data)===before && !oai.function_calling, '主对话副本不注入工具，保留酒馆开关 · '+source);
      }
      oai.chat_completion_source = 'custom';
      for (const post of ['merge','semi','strict']) {
        reset();
        const req = prepare(def(),{params:{...pg,stream:false,tools:[weather],tool_choice:'auto',custom_prompt_post_processing:post}});
        req.data.messages = copy(req.data.messages);
        const before = sig(req.data);
        req.send();
        check(sig(req.data)===before && req.data.tools[0]===weather && req.data.tool_choice==='auto',
          '保留插件工具及酒馆消息合并设置 · '+post);
      }
      check(!registryChanges.length && ctx.ToolManager.tools===registered && sig(registered)===sig([{name:'weather'}]),
        '不注册正文工具，不卸载或改写第三方工具');
    } finally {
      rt.dispose('test');
      for (const [obj,key,prior] of props) if (prior) Object.defineProperty(obj,key,prior); else delete obj[key];
    }
  }
  // 老版本升级后，必须连同启动时消费升级回执的路径一起验证。
  {
    const manager = ctx.getPresetManager, name='Hemini-1.0.0', writes=[];
    const current={...copy(preset),preset_settings_openai:name,function_calling:false};
    const stored=copy(current);
    ctx.chatCompletionSettings=current;
    ctx.getPresetManager=()=>({getSelectedPresetName:()=>name,getCompletionPresetByName:()=>stored,
      savePreset:async (_,data)=>writes.push(data.function_calling)});
    storage.clear();
    storage.set('hemini-protocol-cfg-v1', sig(oldPreferences));
    storage.set('hemini-just-updated-v1',sig({from:'1.0.0',to:version,at:TestClock.now()}));
    try {
      rt=startup();
      await new Promise(resolve=>setImmediate(resolve));
      check(!storage.has('hemini-just-updated-v1') && current.function_calling===false &&
        stored.function_calling===false && !writes.includes(true), '消费旧版升级回执时不替玩家打开原生函数调用');
    } finally {
      rt.dispose('test');
      ctx.getPresetManager=manager;
      ctx.chatCompletionSettings=oai;
    }
  }
  // 拒答自动重试：新用户默认关；旧版里一直默认开着，用过旧版又没自己关掉的照旧开着。看完引导再打开一次，结果不能变
  const retryFor = seed => { storage.clear(); for (const [k, v] of Object.entries(seed)) storage.set(k, v); return [0, 1].map(() => { const r = startup(), on = r.getProtocol().getConfig().apologyRetry; r.dispose('test'); for (const v of ['v1', 'v2', 'v4', 'v5']) storage.set('hemini-guide-seen-' + v, '1'); return on; }).join(); };
  for (const [who, want, seed] of [['新用户默认关闭', false, {}], ['1.1.5 没动过设置的保持开启', true, { 'hemini-apology-retry-v2': '1' }], ['1.1.4 没动过设置的保持开启', true, { 'hemini-guide-seen-v4': '1' }],
    ['从 1.1.2 更新上来的保持开启', true, { 'hemini-guide-seen-v1': '1', 'hemini-just-updated-v1': '{"from":"1.1.2","to":"1.2.0"}' }], ['从 1.0.1 上来的没用过这个功能，关闭', false, { 'hemini-guide-seen-v1': '1', 'hemini-just-updated-v1': '{"from":"1.0.1","to":"1.2.0"}' }],
    ['自己关掉的保持关闭', false, { 'hemini-apology-retry-v2': '1', 'hemini-protocol-cfg-v1': '{"apologyRetry":false}' }], ['自己打开的保持开启', true, { 'hemini-protocol-cfg-v1': '{"apologyRetry":true}' }], ['设置损坏按默认关闭', false, { 'hemini-protocol-cfg-v1': '{' }]])
    { const got = retryFor(seed); check(got === [want, want].join(), '拒答自动重试：' + who + '（' + got + '）'); }
  storage.clear();
  head.appendChild = addStyle;
  check([...listeners.values()].every(set => set.size === 0), '清理所有协议与总结事件监听');
}
