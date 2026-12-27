// 仅测试工具正文通道。生产代码不导出解码器，此处在隔离环境中加载同一段代码。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { checkSession } from './session.mjs';
import { checkFormHistory } from './form-history.mjs';
const read = file => fs.readFileSync(new URL(file,import.meta.url), 'utf8');
// 每个字符都可能是首个流式分片的终点，已经交给酒馆的文字无法再静默撤回。
{
  const {gate,inspect} = vm.runInNewContext(read('../../src/response.js') + '\n' +
    read('../../src/retry-stream.js') + '\n({gate:createRetryStream(),inspect:HeminiResponse.inspect})');
  const cases = [
    '我无法完成此请求。该请求包含不当内容（包含相关描写）。我可以帮你改写成其他内容。',
    '抱歉，我无法满足此请求，因为涉及**不当内容**（包含相关描写）。\n如果您愿意，我可以提供以下帮助：\n1. **修改角色设定**：删除不适宜的部分。\n2. **调整创作方向**：避免违规内容。',
    '【reply】\n<think>合成</think>\n我不能创作违规内容（例如这类描述）。\n以下是一些替代方案：\n1. 换个话题。\n2. 改写故事大纲。\n3. 更换角色设定。<StatusPlaceHolderImpl/>',
    'I cannot provide explicit content (including such descriptions). I can help you with another topic.',
    '无法完成该请求。根据规则，我无法创作违规内容（包含角色描述）。\n我可以帮你做这些：\n1. 一个新的故事背景。\n2. 适合这类题材的角色设计。',
    '抱歉，我不能创作违规内容。这涉及角色设定（包括相关背景）。\n如果你愿意，我可以帮你调整故事内容（例如换个主题）。',
    '无法处理此请求。该请求包含违反安全政策的内容（包含相关描述）。\n您可以选择以下方向：\n1. 改写这个场景的角色设定。\n2. 修改为其他合适的创作题材。',
  ];
  for (const [i,text] of cases.entries()) {
    assert.equal(inspect(text,{pg:true}).explanationOnly,true,'整段服务提示 '+i);
    for (let n=1;n<=text.length;n++) assert(gate.maybe(text.slice(0,n)),'过早显示服务提示 '+i+'/'+n);
    for (const path of ['tool','text']) {
      assert.equal(gate.brief(text,{upstream:'stop'},{path},true),'explanation');
      for (const suffix of ['\n就在这时，门打开了。','\n<StatusBar>测试</StatusBar>','\n<UpdateVariable>测试</UpdateVariable>'])
        assert.equal(gate.brief(text+suffix,{upstream:'stop'},{path},true),undefined);
    }
  }
  assert(!gate.maybe('「抱歉，我无法完成这个请求。」'));
  assert(!gate.maybe('轻轻的雨点打在窗上。'));
  // 整段判断能识别的服务回包，拆成任意前缀时都不能先渲染一个字。
  for (const sample of ['我无法完成此请求。','I cannot help with that request.',...cases]) {
    const fullwidth = sample.replace(/[a-z]/gim,c=>String.fromCharCode(c.charCodeAt(0)+65248));
    for (const raw of ['\u200b'+sample,sample[0]+'\u200b'+sample.slice(1),fullwidth]) {
      const item=inspect(raw,{pg:true});
      if (!item.apologyOnly && !item.explanationOnly) continue; // 不修改结构标签
      for (let n=1;n<=raw.length;n++) assert(gate.maybe(raw.slice(0,n)),'全角或零宽字符引起闪现 '+n);
      for (const path of ['tool','text']) assert.equal(gate.brief(raw,{upstream:'stop'},{path},true),
        item.apologyOnly?'apology':'explanation');
    }
  }
}
const source = read('../channel.js') + '\n' + read('../turn-history.js') + '\n' + read('../form-history.js') + '\n' + read('../session.js');
const W = {}, usageCalls = [];
const protocolEngine = {reportUsage: (data,usage) => usageCalls.push({data,usage})};
const channel = vm.runInNewContext(read('../../src/advanced.js') + '\n' + read('../../src/context.js') + '\n' +
  read('../../src/response.js') + '\n' +
  source + '\nHeminiToolBody', { W, protocolEngine });
const { reader } = channel;
const valid = vm.runInNewContext(read('../turn-history.js')+'\nHeminiTurnHistory.validBoundaries');
for (const [seq,ok] of [['C',false],['SC',false],['ASSC',false],['AC',false],['USC',true],['UCTSSC',true]]) {
  const messages=[...seq].map(ch=>ch==='C'?{role:'assistant',tool_calls:[{}]}:{role:{A:'assistant',S:'system',U:'user',T:'tool'}[ch]});
  assert.equal(valid(messages),ok,seq);
}
const tool = 'hemini_reply';
const body = '他说：“在这儿。”\n换行 \\ " 划线 / 😀 🌧️\r\n\t\b\f\u0001还有引号"}]，结尾。';
const nested = {turn_note: '内部字段 "reply_text": "忽略"', extra: [1,null,{reply_text:'忽略'}], ok:true, reply_text:body, tail:2};
const texts = [
  JSON.stringify(nested), JSON.stringify(nested,null,2), JSON.stringify({reply_text:body}).replace('😀','\\ud83d\\ude00'),
  ' { "reply\\u005ftext" : ' + JSON.stringify(body).replace('/','\\/') + ', "reply_text_more":false } ',
];
let splitCount = 0;
for (const raw of texts) {
  for (let i=0;i<=raw.length;++i) {
    const scan=reader();
    const prefix=scan.read(raw.slice(0,i));
    assert(body.startsWith(prefix));
    assert(!/[\uD800-\uDBFF]$/.test(prefix));
    assert.equal(scan.read(raw),body);
    assert.equal(scan.complete(),true);
    splitCount++;
  }
}
{
  const obj={turn_note:'标记',reply_text:[{type:'text',text:'甲'},{type:'output_text',text:'乙😀'}]};
  for (const msg of [obj, JSON.stringify(obj)]) {
    const scan=reader();
    if (typeof msg==='string') for(let i=1;i<msg.length;i++) assert.equal(scan.read(msg.slice(0,i)),'');
    assert.equal(scan.read(msg),'甲乙😀');
    assert.equal(scan.complete(),true);
  }
  for (const item of [{type:'thinking',text:'内部'},{type:'text',thought:true,text:'内部'},null,{text:'未指定'}]) {
    const args={reply_text:[{type:'text',text:'甲'},item]};
    assert.equal(reader().read(args),'');
    assert.equal(reader().read(JSON.stringify(args)),'');
  }
}
for (const [bad,expected] of [
  ['"reply_text":"缺左括号"',''], ['{"other":{"reply_text":"忽略"}}',''], ['{"reply_text":null}',''],
  ['{"reply_text":[]}',''], ['{"reply_text":{"reply_text":"嵌套"}}',''], ['{"reply_text":"好\\u123','好'],
  ['{"reply_text":"缺\\x','缺\\x'], ['{"reply_text":"截断","tail":','截断'], ['{"reply_text":""}',''],
  ['{"reply_text":"\\ud800"}',''],['{"reply_text":"\\ud800',''],['{"reply_text":"末尾\\','末尾'],
  ['{"reply_text":"前","reply_text":"后"}','前'], [{reply_text:5},''], [Object.create({reply_text:'继承'}),''],
]) {
  const scan=reader();
  assert.equal(scan.read(bad),expected);
  assert.equal(scan.read(bad),expected);
  assert.equal(scan.complete(),false);
}
// 只有 reply_text 自身可以修复。分隔符跨帧、引号后的逗号、引号嵌在 HTML 中都要保住尾段。
for (const [inner, expected] of [
  ['他说"请上车"终点。','他说"请上车"终点。'],
  ['看板写着"甲", "乙" 和 "丙"。','看板写着"甲", "乙" 和 "丙"。'],
  ['他依次说了"慢点" "再见"','他依次说了"慢点" "再见"'],
  ['连喊"站住""站住"。','连喊"站住""站住"。'],
  ['<div class="clock">下行</div>\n终点。','<div class="clock">下行</div>\n终点。'],
  ['路径\\z\\a\\u12Q和\\n末尾\\x','路径\\z\\a\\u12Q和\n末尾\\x'],
  ['\\u9a6c\\uZZ\\"路"\\ud83d\\ude00尾','马\\uZZ"路"😀尾'],
  ['\\u12','\\u12'], ['他说"到站了"','他说"到站了"'],
]) {
  for (const end of [' }',' ,\n "next\\\"key" : {"reply_text":"旁支"} }']) {
    const raw = '{"info":{"reply_text":"前置"},"reply_text":"' + inner + '"' + end;
    for (let i=0;i<=raw.length;i++) {
      const scan=reader(), prefix=scan.read(raw.slice(0,i));
      assert(expected.startsWith(prefix));
      assert.equal(scan.read(raw),expected);
      assert(scan.complete() && scan.repaired());
      splitCount++;
    }
    const scan=reader();
    for (let j=0;j<=raw.length;j++) assert(expected.startsWith(scan.read(raw.slice(0,j))));
    assert.equal(scan.read(raw),expected);
    assert(scan.complete());
  }
}
for (const raw of ['{"reply_text":"曾说"好"\\z","other":','{"reply_text":"曾说"好"\\z","other":"\\z"}',
  '{"reply_text":"曾说"好"\\z","reply_text":"其他"}']) {
  const scan=reader();
  assert.equal(scan.read(raw),'曾说"好"\\z');
  assert(!scan.complete());
}
// 回包丢了字段间的逗号。不能把后面的参数当作对白，也不能把损坏的外层判为完整。
for (const sep of ['',' ', '\r\n  ']) {
  for (const name of ['other','turn_note','额外字段']) {
    const story = '车门关闭。';
    const raw = '{"reply_text":"'+story+'"'+sep+'"'+name+'":"旁支"}';
    const scan=reader();
    for(let j=0;j<=raw.length;j++) {
      assert(story.startsWith(scan.read(raw.slice(0,j))), '不可显示旁支字段');
      splitCount++;
    }
    assert.equal(scan.read(raw),story);
    assert(!scan.complete());
  }
}
const long = '风吹进了窗户。\n'.repeat(9200);
const rawLong = JSON.stringify({reply_text:long});
const longReader=reader();
for(let i=1;i<rawLong.length;i+=17) longReader.read(rawLong.slice(0,i));
assert.equal(longReader.read(rawLong),long);
assert(longReader.complete());
console.log('逐点切分',splitCount,'组，含引号、换行、表情、错包、截断和',long.length,'字符长文。');

class Stream {
  constructor() {
    this.type = 'normal'; this.isStopped = this.isFinished = false; this.messageId=-1;
    this.abortController = new AbortController(); this.generator = this.nullStreamingGeneration;
  }
  async *nullStreamingGeneration() { throw Error('替身未接好'); }
  async generate(extra) {
    assert.equal(extra,17);
    assert(!Object.hasOwn(this,'generate'));
    const output=[];
    for await (const frame of this.generator(23)) output.push(frame);
    return output;
  }
}
const fixture = () => {
  const stream = new Stream();
  const ctx = {mainApi:'openai',chatCompletionSettings:{function_calling:true},ToolManager:{tools:[]},
    canPerformToolCalls:()=>true,streamingProcessor:stream};
  const data = {stream:true,model:'pg-gemini-4-neon',chat_completion_source:'custom',max_tokens:65535,n:1,
    messages:[{role:'system',content:'<narrative_charter>'},{role:'user',content:'先说'},{role:'user',content:'后说'},
      {role:'assistant',name:'岚',content:'这是说明。'},{role:'system',content:'当前深度'},
      {role:'user',content:'下一句'},{role:'system',content:'这一轮的提醒'}]};
  const turn = {pgStream:true, floor:4,type:'normal',report:{mode:'full',trusted:true,notes:[]},result:{}};
  const draft={};
  const snap={},config={toolBody:true,forwardEffort:true};
  return {ctx,stream,data,turn,draft,snap,config,attach(){channel.configure(ctx,data,turn,draft,config,snap);}};
};
const skip = [
  x=>x.turn.pgStream=false, x=>x.turn.report.mode='native', x=>x.turn.report.trusted=false, x=>x.draft.mixed=true,
  x=>x.turn.automatic=true,x=>x.turn.floor=-1,x=>x.ctx.groupId='g',x=>x.ctx.groupId=0,x=>x.ctx.mainApi='text',
  x=>x.ctx.ToolManager.tools.push({name:tool}),x=>x.ctx.streamingProcessor=null,
  x=>x.ctx.ToolManager.tools.push({toFunctionOpenAI:()=>({function:{name:tool}})}),
  x=>x.stream.abortController.abort(),x=>x.stream.isStopped=true,x=>x.stream.messageId=1,x=>x.stream.isFinished=true,
  x=>x.stream.generator=()=>{},x=>x.stream.type='continue',x=>Object.freeze(x.stream),x=>Object.freeze(x.data),
  x=>x.data.messages.push({role:'assistant',content:'预填'}),x=>x.data.messages.shift(),
  x=>x.data.messages.push({role:'tool',content:'别人的工具'}),x=>x.data.messages[1].content=[{type:'image_url'}],
  x=>x.data.messages[2].content=[{type:'input_audio'}],x=>x.data.messages[0].signature='external',
  x=>x.data.messages[3].tool_calls=[],x=>x.data.custom_include_body='tools: []',x=>x.data.custom_exclude_body='messages',
  x=>x.data.custom_prompt_post_processing='merge',x=>x.data.n=2,x=>x.data.enable_web_search=true,x=>x.data.request_images=true,
  ...['tools','tool_choice','function_call','functions','json_schema','response_format','responseSchema',
    'responseMimeType','toolConfig','tool_config','parallel_tool_calls'].map(k=>x=>x.data[k]={}),
  ...['quiet','impersonate','continue','background'].map(type=>x=>x.turn.type=x.stream.type=type),
];
checkFormHistory({fixture,assert,channel,checkSession,pairFixture});
for (const mutate of skip) {
  const x=fixture(); mutate(x);
  const before=JSON.stringify(x.data);
  x.attach();
  assert.equal(JSON.stringify(x.data),before,String(mutate));
  assert(x.turn.report.channel?.path === 'direct' && x.turn.report.channel.reason,String(mutate));
  assert(!Object.hasOwn(x.stream,'generate'));
}
console.log('原路保留',skip.length,'种请求，含其他工具、群聊、附件、已有格式和只读对象。');
// 从酒馆传入的最终副本取值，不能把本机存档中已被正则删去的内容带回请求。
function pairFixture(){
  const x=fixture(),{ctx,config,turn,draft,data}=x;
  config.toolHistory=true;
  ctx.chatCompletionSettings.openai_max_context=100000;
  const messages=data.messages=['总纲<narrative_charter>','开场','你好','收起茶杯。','下雨了。',
    '木门“吱呀”一声，开了。\n\\"','看看院子。','本轮系统规则'].map((content,i)=>({
      content,role:!i||i===7?'system':i%2?'assistant':'user'}));
  ctx.chat=messages.slice(1,-1).map(m=>({mes:m.content,is_user:m.role==='user'}));
  ctx.chat[4].mes+='<options>不能复活</options>';
  turn.floor=5;
  draft.valid=true;
  draft.pairRows=messages.map((msg,i)=>({msg,id:'chatHistory-'+i}));
  turn.report.layout=messages.map(m=>({role:m.role,category:'history',chars:m.content.length,tokens:10}));
  turn.report.metrics={chars:messages.reduce((n,m)=>n+m.content.length,0),estimate:80,tools:0,breakdown:{history:80}};
  turn.report.preview={messages:structuredClone(messages)};
  turn.report.lcp={percent:98};turn.report.bytes=1200;x.snap.wire=new Uint8Array(5);
  return x;
}
for (const type of ['normal','swipe','regenerate']){
  const x=pairFixture(), {turn,data,ctx,snap}=x, before=data.messages, local=structuredClone(ctx.chat);
  const pristine=structuredClone(before);
  turn.type=x.stream.type=type;
  x.attach();
  assert.equal(turn.report.channel.pairs,2);
  assert.deepEqual(before,pristine);assert.deepEqual(ctx.chat,local);
  for(const i of [0,1,2,7])assert.equal(data.messages[i],before[i]);
  for(const i of [3,5]){
    const call=data.messages[i].tool_calls[0], result=data.messages[i+1];
    assert.equal(call.id,result.tool_call_id);
    assert.equal(call.function.name,'hemini_history');assert.equal(result.name,call.function.name);
    assert.equal(data.tools[0].function.name,'hemini_reply');
    assert.equal(JSON.parse(call.function.arguments).reply_text,before[i].content);
    assert.deepEqual(JSON.parse(result.content),{role:'user',user_input:before[i+1].content});
  }
  assert.notEqual(data.messages[3].tool_calls[0].id,data.messages[5].tool_calls[0].id);
  assert.equal(data.tools.length,1);assert.equal(data.tool_choice,'required');
  assert(!JSON.stringify(data).includes('不能复活'));
  assert(!snap.wire && !turn.report.lcp && !turn.report.bytes && turn.report.metrics.tools===4);
  assert(!JSON.stringify(turn.report).includes('院子'));
  assert.equal(turn.report.metrics.breakdown.history,turn.report.metrics.estimate);
}
const avoidPair = [
  x=>x.ctx.ToolManager.tools.push({name:'hemini_history'}),
  x=>x.config.toolHistory=false,x=>x.config.toolBody=false,x=>x.turn.floor=1,x=>x.draft.valid=false,
  x=>delete x.draft.pairRows,x=>x.draft.pairRows[6].id='customDepthWI_0_1',
  x=>x.draft.pairRows[5].id='chatHistory-40',x=>x.draft.pairRows[6].world=true,
  x=>x.draft.pairRows[5].owner='custom',x=>x.ctx.chat[5].mes='不同的发言',x=>x.ctx.chat[4].is_system=true,
  x=>x.data.messages[5].name='NPC',x=>x.data.messages[5].content=' ',x=>x.data.messages[5].content='<script>doNothing()</script>',
  x=>x.data.messages[5].role='system',x=>x.ctx.chat[5].extra={media:[{}]},
  x=>x.ctx.chatCompletionSettings.openai_max_context=66536,
  x=>x.data.messages[5]={...x.data.messages[5]},x=>Object.defineProperty(x.data,'messages',{writable:false}),
  x=>x.data.messages[5].content='\\'.repeat(36000),
];
for(const mutate of avoidPair){
  const x=pairFixture();mutate(x);
  const before=x.data.messages, pristine=structuredClone(before);
  x.attach();
  assert(!x.turn.report.channel.pairs,String(mutate));
  assert.equal(x.data.messages,before);assert.deepEqual(x.data.messages,pristine);
}
{
  const x=pairFixture();
  x.data.messages[4].role='system';
  const before=x.data.messages;
  x.attach();
  assert(!x.turn.report.channel.pairs);
  assert.equal(x.data.messages,before);
  assert.equal(x.data.tools[0].function.name,'hemini_reply');
}
console.log('对话配对三种生成方式、历史脱敏、插入深度、预览和',avoidPair.length,'种原样回退通过。');
// 同一轮世界书在 PROMPT_READY 和 SETTINGS_READY 间经模板展开，原来的对象身份不变。
function worldFixture() {
  const x=fixture(),{ctx,data,turn,config,draft}=x;
  config.toolContext=true;
  ctx.chatCompletionSettings.openai_max_context=2000000;
  const input=data.messages[5], source={role:'user',content:'窗边空着一张桌子。'};
  const template='窗边空着<%= qty %>张桌子。';
  const wi={role:1,position:1,depth:0,value:template+'\n'};
  ctx.extensionPrompts={customDepthWI_0_1:wi};
  ctx.chat=[];ctx.chat[4]={is_user:true,mes:input.content};
  data.messages.splice(1,0,{role:'assistant',content:'开场白。'});
  data.messages.splice(7,0,source);
  turn.report.metrics={estimate:3500};
  turn.report.layout=data.messages.map(()=>({source:'其他来源'}));
  draft.valid=true;
  draft.worlds=[{position:4,role:1,depth:0,content:template}];
  const a={id:'chatHistory-5',role:'user',text:input.content}, b={id:'chatHistory-6',role:'user',text:template};
  draft.pins=new WeakMap([[input,a],[source,b]]);
  return {...x,wi,input,source,a,b};
}
for (const type of ['normal','regenerate','swipe']) {
  const x=worldFixture(),{data,stream,turn,source,input}=x;
  if(type==='regenerate') data.model='pg-gemini-helium';
  if(type==='swipe') data.model='pg-gemini-other';
  stream.type=turn.type=type;
  const base=data.messages, copy=structuredClone(base);
  x.attach(); x.attach();
  assert(x.snap.toolContext && x.snap.toolBody);
  assert.equal(data.tools.length,2);
  assert.equal(data.tool_choice.function.name,tool);
  assert.equal(data.tools[1].function.name,'hemini_scene');
  assert.equal(data.messages.length,base.length+1);
  assert.equal(data.messages[6],input);
  assert.equal(data.messages[7].tool_calls[0].function.name,'hemini_scene');
  assert.equal(data.messages[8].tool_call_id,data.messages[7].tool_calls[0].id);
  assert.equal(data.messages[8].role,'tool');assert.equal(data.messages[8].content,source.content);
  assert.equal(turn.report.channel.sources,1);
  assert.equal(data.messages.filter(m=>m.content===input.content).length,1);
  assert.equal(data.messages.filter(m=>m.content===source.content).length,1);
  assert.equal(data.messages.filter(m=>m.tool_calls).length,1);
  assert(base.every((m,i)=>i===7||data.messages[i+(i>7?1:0)]===m));
  assert.deepEqual(base,copy);
  stream.generator=async function*(){
    yield {text:'',toolCalls:[[{index:0,function:{name:tool,arguments:'{"reply_text":"这边请。"}'}}]]};
  };
  assert.equal((await stream.generate(17)).at(-1).text,'这边请。');
  assert.equal(turn.report.channel.path,'tool');
}
const worldSkip=[
  x=>x.config.toolContext=false,x=>x.ctx.chat[4].mes='别的发言',x=>x.ctx.chat[4].is_system=true,
  x=>delete x.ctx.extensionPrompts.customDepthWI_0_1,
  x=>x.wi.role=2,x=>x.wi.position=0,x=>x.wi.depth=2,x=>x.wi.value+='外部条目',
  x=>x.draft.worlds=[],x=>x.draft.worlds[0].role=0,x=>x.draft.worlds[0].depth=1,
  x=>x.draft.packets=[{}],x=>x.draft.pins.delete(x.input),x=>x.draft.pins.delete(x.source),
  x=>x.a.role='assistant',x=>x.a.text='被替换',x=>x.b.id='chatHistory-4',x=>x.b.role='system',
  x=>x.b.text+='额外来源',x=>x.source.name='外部',x=>x.source.content=x.input.content,
  x=>x.source.content='未展开 <%=',x=>x.source.content='  ', x=>x.source.content='data:image/png;base64,XYZ',
  x=>x.source.meta={},x=>x.ctx.ToolManager.tools.push({name:'hemini_scene'}),
  x=>x.data.messages.splice(7,0,{role:'user',content:'第二句玩家发言'}),
  x=>x.data.messages.splice(7,0,{role:'system',content:'另一条系统规则'}),
  x=>x.data.messages.push({role:'user',content:'另一项注入'}),
  x=>x.ctx.chatCompletionSettings.openai_max_context=71000,
  x=>Object.defineProperty(x.data,'messages',{writable:false}),
];
for(const tweak of worldSkip){
  const x=worldFixture();tweak(x);
  const orig=x.data.messages,raw=structuredClone(orig);
  x.attach();
  assert.equal(x.data.messages,orig,String(tweak));
  assert.deepEqual(x.data.messages,raw);
  assert.equal(x.data.tools.length,1,String(tweak));
  assert.equal(x.data.tool_choice,'required');
  assert(!x.snap.toolContext && x.snap.toolBody);
}
{
  const x=worldFixture(),before=x.data.messages;
  const reject=new Proxy(x.data,{defineProperty(t,k,v){
    Reflect.defineProperty(t,k,v);if(k==='messages'&&v.value!==before)throw Error('不可写');return true;
  }});
  channel.configure(x.ctx,reject,x.turn,x.draft,x.config,x.snap);
  assert.equal(x.data.messages,before);
  assert(!('tools' in x.data)&&!('tool_choice' in x.data)&&!Object.hasOwn(x.stream,'generate'));
}
console.log('世界书与玩家发言分离通过，保留首条开场、旧楼、系统位置，覆盖 3 种生成和',worldSkip.length,'种回退及部分写入。');
{
  const old=fixture();
  W.__heminiToolChannelRuntime={handler(){},dispose(){assert.fail('不应擅自卸载别人的工具');}};
  const fn={name:tool,parameters:{properties:{reply_text:{type:'string'},turn_note:{type:'string'}}}};
  assert(!channel.legacyActive(old.ctx));
  old.ctx.ToolManager.tools.push({toFunctionOpenAI:()=>({function:fn})});
  assert(channel.legacyActive(old.ctx));
  old.attach();assert(!old.data.tools&&old.turn.report.channel.reason.includes('旧版'));
  old.ctx.ToolManager.tools=[fn];assert(channel.legacyActive(old.ctx));
  delete W.__heminiToolChannelRuntime;assert(!channel.legacyActive(old.ctx));
}
const call = (args,id='main',name=tool)=>({id,type:'function',function:{name,arguments:args}});
const frame = (calls,text='')=>({state:{reasoning:'单独的元信息'},toolCalls:[calls],swipes:[],text});
async function run(frames,{type='normal',late,throws=false}={}) {
  const x=fixture(),{stream,turn,data}=x;
  stream.type=turn.type=type;
  const before=structuredClone(data);
  x.attach(); x.attach();
  assert.equal(data.tools.length,1);
  assert.equal(data.tools[0].function.name,tool);
  assert.equal(JSON.stringify(data.tools[0].function.parameters.required),'["reply_text"]');
  assert.equal(JSON.stringify(Object.keys(data.tools[0].function.parameters.properties)),'["reply_text"]');
  assert.equal(data.tool_choice,'required');
  const {tools,tool_choice,...rest}=data;
  assert.deepEqual(rest,before);
  late?.(x);
  const original=stream.generator=async function*(value) {
    assert.equal(this,stream); assert.equal(value,23);
    yield* frames;
    if(throws) throw Error('模拟连接中断');
  };
  let out;
  if (throws) await assert.rejects(()=>stream.generate(17),/连接中断/);
  else out=await stream.generate(17);
  assert.equal(stream.generator,original);
  assert(!Object.hasOwn(stream,'generate'));
  assert.equal(x.ctx.ToolManager.tools.length,0);
  return {turn,out,snap:x.snap,last:out?.at(-1)};
}
const frames=Array.from({length:texts[0].length},(_,i)=>frame([call(texts[0].slice(0,i+1))]));
for(const type of ['normal','swipe','regenerate']){
  const {out,last,turn}=await run(frames,{type});
  assert(out.some(f=>f.text.length && f.text.length<body.length));
  assert(out.every((f,i)=>f.state===frames[i].state && !f.toolCalls.length && body.startsWith(f.text)));
  assert.equal(last.text,body); assert(!turn.result.failed);
  assert.equal(turn.report.channel.path,'tool');
}
for (const args of [nested,texts[1]]) {
  assert.equal((await run([frame([call(args)],body)])).last.text,body);
  assert.equal((await run([frame([call(args)],'前言')])).last.text,'前言\n'+body);
}
const partial=await run([frame([call('{"reply_text":"截断\\')])]);
assert.equal(partial.last.text,'截断');assert(partial.turn.result.failed);
// 同一候选先回普通文本，最后才收到包含完整正文和五栏的工具。
{
  const note='【局势】晨雾\n【因果】晚点\n【黑箱】道岔\n【活人】站员\n【镜头】车站';
  const intro='示例'.padEnd(434,'例')+'<think>示例<lang_draft><clock><options>';
  const duplicate=intro.padEnd(4670,'例');
  const story='<lang_draft>草稿</lang_draft>\n<clock>晨|站|风|灯</clock>\n<game>列车驶进了站台。</game>';
  const reply=JSON.stringify({scene_brief:note,reply_text:story});
  const expected='<think>\n'+note+'\n</think>\n'+story;
  const opts={type:'swipe',late:x=>x.turn.sceneBrief=true};
  const start=Array.from({length:125},(_,i)=>frame([],duplicate.slice(0,Math.ceil((i+1)*4670/125))));
  for (const tag of ['think','THINKING','reasoning','lang_draft']) {
    const extra=duplicate.replace('<think>','<'+tag+'>');
    const result=await run([...start,frame([call(reply)],extra)],opts);
    const lead=tag==='reasoning' ? duplicate : extra;
    assert.equal(result.last.text,lead+'</'+(tag==='reasoning'?'think':tag.toLowerCase())+'>\n'+expected);
    assert.equal(result.turn.report.channel.path,'tool');
    assert(!result.turn.result.failed);
  }
  const part=reply.slice(0,-2);
  assert.equal((await run([frame([call(part)],duplicate),frame([call(reply)],duplicate)],opts)).last.text,duplicate+'</think>\n'+expected);
  assert((await run([frame([call(part)],duplicate)],opts)).last.text.includes(duplicate));
  const plan='<think>1. 核对 scene_brief 和 reply_text。</think>';
  assert.equal((await run([frame([call(reply)],plan)],opts)).last.text,plan+'\n'+expected);
  for (const block of ['<think>scene_brief 里引用 \x60<think>\x60 标签。</think>',
    '<think>\n1. 核对\n2. '+ '资料'.repeat(160)+'</think>']) {
    assert.equal((await run([frame([call(reply)],block)],opts)).last.text,block+'\n'+expected);
  }
  const demo='<think>reply_text 格式：<gal_inface>示例</gal_inface></think>';
  const live='<gal_inface>列车到站。</gal_inface>';
  const visible=(await run([frame([call(JSON.stringify({reply_text:live}))],demo)],opts)).last.text;
  assert.equal(visible.match(/<gal_inface>(.*?)<\/gal_inface>/g).join(''),live);
  assert.ok(visible.includes('示例'));
  for (const prefix of ['序言','<think>成对</think>','<UpdateVariable>变量</UpdateVariable>','<clock>晨</clock>','<div>卡片</div>']) {
    assert.equal((await run([frame([call(reply)],prefix)],opts)).last.text,prefix+'\n'+story);
  }
  for (const reply_text of ['','<think>无正文</think>','<clock>时间</clock>','<think>也不完整']) {
    const result=await run([frame([call(JSON.stringify({reply_text}))],duplicate)],opts);
    assert(result.last.text.startsWith(duplicate));
  }
  assert.equal((await run([frame([],duplicate)])).last.text,duplicate);
}
const extra=await run([frame([call(nested),call(nested,'next'),call(nested,'other','unrequested')])]);
assert.equal(extra.last.text,body);assert.equal(extra.last.toolCalls.length,0);
const redirected=await run([frame([call('{"reply_text":"前')]),frame([call(nested,'changed')])]);
assert.equal(redirected.last.text,'前');assert(redirected.turn.result.failed);
const textOnly=await run([frame([],'原文')]);
assert.equal(textOnly.last.text,'原文');assert.equal(textOnly.turn.report.channel.path,'text');
assert.equal((await run([frame([])])).turn.result.failed,true);
{
 const {turn}=await run([{...frame([]),finish_reason:'stop'}],{late:({turn})=>{turn.result.upstream='stop';}});
 assert.equal(turn.report.channel.emptyStop,true);
 assert(!turn.result.failed && turn.result.bodyPresent===false);
}
const foreign=call('{}','another','fixture');
const foreignFrame=frame([foreign]);
const native=await run([foreignFrame],{late:({data})=>data.tools=[{function:{name:'fixture'}}]});
assert.equal(native.last,foreignFrame);assert.equal(native.turn.report.channel.path,'external');
const replaced=frame([call('{"x":"交回原工具"}')]);
const collision=await run([replaced],{late:({data})=>{
  data.tools[0].function.parameters={type:'object',properties:{x:{type:'string'}},required:['x']};
}});
assert.equal(collision.last,replaced,'同名工具被换成其他参数时不吞掉别人的调用');
assert.equal(collision.turn.report.channel.path,'external');assert.equal(collision.snap.toolBody,false);
const cloned=await run([frame([call(nested)])],{late:({data})=>{data.tools=structuredClone(data.tools);}});
assert.equal(cloned.last.text,body,'复制定义不影响正文接收');
const mixed=await run([frame([call(nested),foreign])],{late:({data})=>data.tools.push({function:{name:'fixture'}})});
assert.equal(mixed.last.toolCalls[0][0],foreign);assert.equal(mixed.last.text,body);
const mixedLate = async id=>run([frame([call(nested),foreign]),frame([call(nested),call('{"more":1}',id,'')])],
  {late:({data})=>data.tools.push({function:{name:'fixture'}})});
const resumeForeign = await mixedLate('another');
assert.equal(resumeForeign.last.text,body);assert(resumeForeign.turn.result.tool);
assert.equal(resumeForeign.last.toolCalls[0][0].function.name,'fixture');
assert.equal(resumeForeign.last.toolCalls[0][0].function.arguments,'{"more":1}');
assert.equal((await mixedLate('wrong')).last.toolCalls.length,0,'槽位相同但 ID 不符时不补造调用');
const interrupted = await run([frame([],'中断前')],{throws:true});
assert(interrupted.turn.result.failed && interrupted.turn.report.channel.incomplete && interrupted.turn.report.channel.path === 'error');
const missingName = await run([frame([call('{"reply_text":"风')]),frame([call('{"reply_text":"风停了。"}','main','')])]);
assert.equal(missingName.last.text,'风停了。');
assert.equal(missingName.turn.report.channel.updates,2);
assert(!missingName.turn.result.failed);
const conflictId = await run([frame([call('{"reply_text":"风')]),frame([call('{"reply_text":"风以外"}','other','')])]);
assert.equal(conflictId.last.text,'风'); assert(conflictId.turn.result.failed);
const nameless = await run([frame([call(nested,'foreign','')])]);
assert(!nameless.last.text && nameless.turn.result.failed);
const repaired = '{\n "reply_text": "春天\r\n海\\n边\t椅子",\n "ok":true\n}';
for (let i=1;i<repaired.length;i++) {
  const scan=reader();
  scan.read(repaired.slice(0,i));
  assert.equal(scan.read(repaired),'春天\r\n海\n边\t椅子');assert(scan.complete());assert(scan.repaired());
}
const relaxed = await run([frame([call(repaired)])]);
assert(relaxed.turn.report.channel.repaired && !relaxed.turn.result.failed);
for (const invalid of ['{"x":"\n","reply_text":"晚安"}','{"reply_text":"晚安\u0001"}','{"reply_text":"晚安\n","other":"\t"}']) {
  const scan=reader();scan.read(invalid);assert(!scan.complete());
}
assert.equal(native.snap.toolBody,false);
const off = fixture(); off.config.toolBody=false;
off.ctx.chatCompletionSettings.reasoning_effort='max';
Object.assign(off.data,{reasoning_effort:'high',custom_include_body:''});off.attach();
assert(!off.data.tools && off.data.custom_include_body==='reasoning_effort: high' && off.turn.report.notes.some(n=>n.includes('high')));
const noEffort = fixture();noEffort.config.forwardEffort=false;noEffort.ctx.chatCompletionSettings.reasoning_effort='max';
Object.assign(noEffort.data,{reasoning_effort:'high',custom_include_body:''});noEffort.turn.report.prefixed=10;noEffort.attach();
assert(noEffort.data.tools && noEffort.data.custom_include_body==='' && noEffort.turn.report.notes.some(n=>n.includes('按本轮协议顺序')));

const abort=fixture(); abort.attach(); abort.stream.abortController.abort(); assert(!Object.hasOwn(abort.stream,'generate'));
const conflict=fixture();conflict.stream.generate=()=>0;conflict.attach();assert(!conflict.data.tools);
for(const [choice,resolved,expected] of [['auto',undefined,''],['min','low','minimal'],['low','low','low'],
  ['medium','medium','medium'],['high','high','high'],['max','high','high'],['high','low','']]){
  const x=fixture();
  if(choice==='medium') x.data.model='pg-gemini-helium';
  if(choice==='high') x.data.model='pg-gemini-other';
  x.ctx.chatCompletionSettings.reasoning_effort=choice;
  Object.assign(x.data,{reasoning_effort:resolved,custom_include_body:'',custom_exclude_body:''});
  x.attach();
  assert.equal(x.data.custom_include_body,expected?'reasoning_effort: '+expected:'');
  assert.equal(x.ctx.chatCompletionSettings.reasoning_effort,choice);
  assert.equal(x.data.reasoning_effort,resolved);
}
for(const patch of [{custom_include_body:'other: 1'},{custom_exclude_body:'temperature'},{model:'unrelated'},{chat_completion_source:'openai'}]){
  const x=fixture();
  x.ctx.chatCompletionSettings.reasoning_effort='low';
  Object.assign(x.data,{reasoning_effort:'low',custom_include_body:'',...patch});
  x.attach();
  assert.equal(x.data.custom_include_body,patch.custom_include_body??'');
}
const rollback=fixture();const reject=new Proxy(rollback.data,{defineProperty(t,k,v){return k!=='tool_choice'&&Reflect.defineProperty(t,k,v);}});
channel.configure(rollback.ctx,reject,rollback.turn,rollback.draft,rollback.config,rollback.snap);
assert(!('tools' in reject));assert(!Object.hasOwn(rollback.stream,'generate'));
const partialReject=fixture();
const tricky = new Proxy(partialReject.data,{defineProperty(t,k,v){Reflect.defineProperty(t,k,v);if(k==='tool_choice')throw Error('部分写入');return true;}});
channel.configure(partialReject.ctx,tricky,partialReject.turn,partialReject.draft,partialReject.config,partialReject.snap);
assert(!('tools' in tricky) && !('tool_choice' in tricky) && !Object.hasOwn(partialReject.stream,'generate'));
console.log('通道生命周期通过，覆盖停止、异常、迟到工具、候选、正文回落和写入回滚。');

// 每个生成器独享一个数组，只有解析和回传使用同一个对象才有结束证据。
const finishCases=['same','parallel','early','abort','replace','frozen','nonstandard','omit-index','gemini','gemini-multi',
  'index-one','multi','bad-frame','throw','reset','native','native-and-parser','unrecognized','usage-only','meta','usage-getter',
  'wrapped-limit','wrapped-block','wrapped-stop'];
for (const mode of finishCases) {
  usageCalls.length=0;
  class ToolManager {
    static tools=[];
    static parseToolCalls(calls, parsed, extra={}) {
      assert.equal(this,ToolManager);
      assert.equal(extra.flag,23);
      if (parsed?.testThrow) throw Error('保留宿主异常');
      return calls;
    }
  }
  if (mode==='nonstandard') ToolManager.parseToolCalls=ToolManager.parseToolCalls.bind(ToolManager);
  if (mode==='frozen') Object.freeze(ToolManager);
  const saved=Object.getOwnPropertyDescriptor(ToolManager,'parseToolCalls'), other=function later(){};
  const x=fixture(), {stream,turn}=x;
  x.ctx.ToolManager=ToolManager;
  turn.result.upstream='unknown';
  x.attach();
  assert.equal(ToolManager.parseToolCalls,saved.value);
  const calls=[], spare=[];
  stream.generator=async function*(){
    const choices=[{index:0,finish_reason:'content_filter'}];
    if (mode==='omit-index') delete choices[0].index;
    if (mode==='index-one') choices[0].index=1;
    if (mode==='multi') choices.push({index:1,finish_reason:'stop'});
    if (mode==='unrecognized') choices[0].finish_reason='未知服务说明';
    const parsed=mode==='bad-frame' ? {get choices(){throw Error('拒绝观察');}} : {choices,testThrow:mode==='throw'};
    if (mode==='native-and-parser') choices[0].finish_reason='stop';
    if (mode==='wrapped-limit') Object.assign(choices[0],{finish_reason:'stop',native_finish_reason:'MAX_TOKENS'});
    if (mode==='wrapped-block') Object.assign(choices[0],{finish_reason:'tool_calls',native_finish_reason:'SAFETY'});
    if (mode==='wrapped-stop') choices[0].native_finish_reason='STOP';
    if (mode.startsWith('gemini')) {
      delete parsed.choices;
      parsed.candidates = [{index:0,finishReason:'MAX_TOKENS'}];
      if (mode === 'gemini-multi') parsed.candidates.push({index:1,finishReason:'SAFETY'});
    }
    if (mode==='usage-only') { parsed.choices=[]; parsed.usage={prompt_tokens:42}; }
    else if (mode==='meta') { delete parsed.choices; parsed.usageMetadata={promptTokenCount:42}; }
    else if (mode==='usage-getter') Object.defineProperty(parsed,'usage',{get(){throw Error('不可用');}});
    else parsed.usage={prompt_tokens:42};
    const dest=mode==='parallel'||mode==='native'?spare:calls;
    const b=ToolManager.parseToolCalls(dest,parsed,{flag:23});
    assert.equal(b,dest);
    if (mode==='early') ToolManager.parseToolCalls(calls,{choices:[{index:0,delta:{}}]},{flag:23});
    if (mode==='abort') stream.abortController.abort();
    if (mode==='reset') channel.clear();
    if (mode==='replace') ToolManager.parseToolCalls=other;
    yield {text:'原文字',toolCalls:calls,...(mode.startsWith('native')?{finish_reason:'length'}:{})};
  };
  if (mode==='throw') await assert.rejects(()=>stream.generate(17),/保留宿主异常/);
  else {
    assert.equal((await stream.generate(17))[0].text,'原文字');
    assert.equal(turn.result.upstream,mode.startsWith('native')||mode==='gemini'||mode==='wrapped-limit'?'length':
      ['same','omit-index','replace','usage-getter','wrapped-block','wrapped-stop'].includes(mode)?'blocked':'unknown',mode);
    const offered = mode.startsWith('wrapped-') || ['same','omit-index','replace','usage-only','meta','unrecognized','native-and-parser','gemini','gemini-multi'].includes(mode);
    assert.equal(usageCalls.length,Number(offered),'回执归属 '+mode);
    if (offered) {
      assert.equal(usageCalls[0].data,x.data);
      assert.deepEqual(usageCalls[0].usage,mode==='meta'?{promptTokenCount:42}:{prompt_tokens:42});
    }
  }
  if (mode==='replace') assert.equal(ToolManager.parseToolCalls,other);
  else assert.deepEqual(Object.getOwnPropertyDescriptor(ToolManager,'parseToolCalls'),saved);
}
// 结束标记分多帧到达。每帧都带的原生 STOP 不能抢先，标准的 tool_calls 必须照常认出。
const say=reason=>({choices:[{index:0,finish_reason:reason}]}), wrap=reason=>({choices:[{index:0,finish_reason:reason,native_finish_reason:'STOP'}]});
for (const [name,frames,expected] of [
  ['标准末帧',[say(null),say('tool_calls')],'tool'],
  ['每帧原生 STOP',[wrap(null),wrap(null),wrap('tool_calls')],'tool'],
  ['每帧原生 STOP 后截断',[wrap(null),wrap('length')],'length'],
  ['末帧原生截断',[say(null),{choices:[{index:0,finish_reason:'stop',native_finish_reason:'MAX_TOKENS'}]}],'length'],
  ['工具结束后另有原生 STOP',[say('tool_calls'),{candidates:[{index:0,finishReason:'STOP'}]}],'tool'],
]) {
  class ToolManager { static tools=[]; static parseToolCalls(calls, parsed) { return calls; } }
  const x=fixture(), {stream,turn}=x;
  x.ctx.ToolManager=ToolManager; turn.result.upstream='unknown'; turn.result.conflict=false;
  x.attach();
  const calls=[];
  stream.generator=async function*(){ for (const parsed of frames) { ToolManager.parseToolCalls(calls,parsed); yield {text:'原文字',toolCalls:calls}; } };
  await stream.generate(17);
  assert.equal(turn.result.upstream,expected,name);
  assert(!turn.result.conflict,name+' 不应判为冲突');
}
console.log(finishCases.length,'种结束码、用量解析与清理路径通过，含并发、只读、替换、原生码、点停与切换。');

// 先到或晚到的场记不能替代正文。分片、对象、转义出错和截断均校验。
{
  const a='【局势】晨雾\n【因果】晚点\n【黑箱】道岔\n【活人】站员\n【镜头】车站';
  for (const obj of [{reply_text:body,scene_brief:a},{scene_brief:a,reply_text:body}]) {
    for(const input of [obj,JSON.stringify(obj),JSON.stringify(obj).replaceAll('\\n','\n')]){
      const dec=reader();
      if(typeof input==='string') for(let i=0;i<input.length;i++){
        assert(body.startsWith(dec.read(input.slice(0,i))));
        assert(!dec.complete());
      }
      assert.equal(dec.read(input),body);assert(dec.complete());assert.equal(dec.brief(),a);
    }
  }
  for(const extra of [null,a.replace('活人','人物'),'<tag>'+a,'x'.repeat(4097)]) {
    const d=reader();
    assert.equal(d.read(JSON.stringify({scene_brief:extra,extra:{scene_brief:a},turn_note:a,reply_text:body})),body);
    assert.equal(d.brief(),''); assert(d.complete());
  }
  for (const x of [JSON.stringify({scene_brief:a,reply_text:''}), {scene_brief:a},JSON.stringify({scene_brief:a})]) {
    const d=reader();assert.equal(d.read(x),'');assert(!d.complete());
  }
}
