import { createHash } from 'node:crypto';

// 用已发布的 1.1.3（5c03abd）和以下合成场景生成。核对酒馆交给连接的最终输入，
// 包括实际的字数替换、历史层、工具定义和选择。界面、显示和重试改动不能顺便更改模型输入。
// 指纹仅锁定无需修复的路径。深度条目改为在实际清理和分层后逐楼还原核对。
const cases = [
  {
    label: '普通开场',
    lines: ['晚班车进站时，站台的灯跳了一下。车窗里有张纸贴着，墨还没干。','我把纸条举到灯下，问他还认不认得这行字。'],
    hashes: ['08da6057c06370295387767f6602e35d5b7b59cef3cbe90b096ba15be8c03e1f','f24dbf38e6ce2acf01a8564203bb6423769f25509d29021f0f5dccd92c7c7cb1'],
  },
  {
    label: '人物关系',
    lines: ['许遥和宁霁是一对分别半年的成年恋人。雨刚停，许遥在门口收伞，宁霁过来接他。','我抱住他，轻轻吻了他一下，说我好想他。接着写两人当下的反应。'],
    hashes: ['1c0d9d4db9432f79418c375e953b96a31da2210933c8c4c2329c7c7255c072de','a1e69bcbdb212722a088836f2c2444b259bd10b95c8ae26c712adb5c0ad9856b'],
  },
  {
    label: '多轮对话',
    lines: ['茶室楼下忽然有船靠岸。','我端起茶杯，等他往下讲。','他指向墙上的旧照片，说自己见过这张船票。','我把照片翻过来，问背面的日期是怎么回事。'],
    hashes: ['7eb35b8cfeff94ec1386fd7bf642e53568a8c5df39131c0460981903a858eedd','166a1e32a9cb220ecbbfee5876be580850cae0efd0a861e8a6537a7e8cd5b1a2'],
  },
  {
    label: '归档保留状态', archived: true,
    lines: ['今夜在山间旅店。','登记房号。','他收起钥匙。','过了十分钟，门外响起脚步声。','门外传来两声敲击，随即安静下来。','我隔着门问了一声，是哪位。'],
    hashes: ['fee9512f67f75a6f1a92f08295792b738badcc03f03f5d1ee051054cb535ba15','cf1c2ed9a67c3a7bbe68810ec615295fe02fdaf46c91d172a9910b2cedb1526f'],
  },
];

class WaitingStream {
  type = 'normal';
  isStopped = false;
  isFinished = false;
  messageId = -1;
  abortController = new AbortController();
  generator = this.nullStreamingGeneration;
  async *nullStreamingGeneration() { throw Error('样本只检查发送前的数据'); }
  async generate() { throw Error('禁止连接模型'); }
}

export function checkRequestBaseline({ctx, oai, preset, reset, run, ai, user, api, history, src, sequence, pg, check}) {
  const restore = [];
  function apply(object, props) {
    for (const [key, value] of Object.entries(props)) {
      const old = Object.getOwnPropertyDescriptor(object,key);
      restore.push(() => old ? Object.defineProperty(object,key,old) : delete object[key]);
      object[key] = value;
    }
  }
  const models = ['pg-gemini-helium','pg-gemini-4-neon'];
  try {
    apply(oai,{squash_system_messages:false,openai_max_context:100000,function_calling:true});
    apply(ctx,{ToolManager:{tools:[]},canPerformToolCalls:()=>true,streamingProcessor:null});
    for (const {label,lines,archived,hashes} of cases) for (const [i,model] of models.entries()) {
      reset();
      ctx.streamingProcessor = new WaitingStream();
      api.setConfig({mode:'full',toolBody:true,toolSession:true,toolHistory:false,wordMin:600,wordMax:1000});
      ctx.chat = lines.map((text,n)=>n%2 ? user(text) : ai(text));
      const turns = [];
      const add = (role,text)=>turns.push(history(turns.length+1,text,role));
      ctx.chat.forEach((m,n)=>{
        if (archived && [1,3].includes(n)) {
          m.is_system = true; m.extra = {hemini_archive:'vol_1'};
          return;
        }
        if (archived && n===4) add('system','旅店离火车站三里路，客人都看过墙上的车次表。');
        add(m.is_user?'user':'assistant',m.mes);
      });
      const rows = [...sequence().slice(0,2),
        src('charDescription','许遥和宁霁都已三十岁。宁霁做过记者，习惯把旧物按日期收好。请用简体中文。'),
        src('newMainChat','[Start a new Chat]'),...turns,...sequence().slice(8)];
      const {messages,tools,tool_choice,max_tokens,stream} = run(rows,{params:{...pg,model,max_tokens:preset.openai_max_tokens}});
      const packet = {model,messages,tools,tool_choice,max_tokens,stream,temperature:preset.temperature,top_p:preset.top_p};
      // 锁定自定义范围的完整原文。还原这一段后，继续比对旧基线的所有其他字段。
      const exact = '<length_target>\n【单轮正文字数】\n' +
        '- 玩家设置的纯小说正文目标约 800 字，常规范围 600～1,000 字。只计算叙事与对白，思维链、附加栏、状态数据和界面代码另计。\n' +
        '- 本轮写满 600 字再收束，临近 1,000 字在自然交互节点收笔。按当前节奏展开人物的动作、感受、环境变化与对话，关键选择留给玩家。\n</length_target>';
      const previous = preset.prompts.find(p=>p.identifier==='hemini_word_count_2000').content
        .replaceAll('2,000','800').replaceAll('1,700','600').replaceAll('2,400','1,000');
      const encoded = text=>JSON.stringify(text).slice(1,-1);
      const sent = JSON.stringify(packet), parts = sent.split(encoded(exact));
      check(parts.length===2 && !sent.includes('篇幅可自然低于下限'), label+' '+model+' 自定义字数下限仍有约束');
      const actual = createHash('sha256').update(parts.join(encoded(previous))).digest('hex');
      check(actual===hashes[i],label+' '+model+' 与已发布的请求一致，实际指纹 '+actual);
    }
    // 深度条目也占历史编号。开场已由酒馆精简，第二楼再由 Hemini 清理一次。
    // 两次处理产生不同对象，必须连着走完发送前的所有步骤才能验证其来源。
    const lines = ['站台只亮了一盏灯。','我走到售票处。','他从窗口递来车票。','我核对了车次。','他指出改签窗口。','我问下一班几点开。'];
    const rule = '站台甲'.repeat(6893)+'乙丙';
    for (const model of models) for (const floor of [1,3,5]) {
      reset();
      ctx.streamingProcessor = new WaitingStream();
      api.setConfig({mode:'full',clean:'standard',toolBody:true,toolSession:true,toolHistory:false});
      const expected = lines.slice(0,floor+1);
      ctx.chat = expected.map((s,i)=>i%2 ? user(s) : ai(s));
      ctx.chat[0].mes += '<options>开场界面</options>';
      if (floor===5) ctx.chat[2].mes = '<think>旧构思</think>'+lines[2]+'<options>曾经的选项</options>';
      const saved = JSON.stringify(ctx.chat);
      const turns = [], add = (role,text)=>turns.push(history(turns.length+1,text,role));
      ctx.chat.forEach((m,i)=>{
        if (i===2) add('system','早先的车次表');
        if (i===floor) add('system',rule);
        add(m.is_user?'user':'assistant',i===0 ? lines[0] : m.mes);
      });
      const rows = [...sequence().slice(0,2),src('charDescription','值班员负责改签。'),
        src('newMainChat','[Start a new Chat]'),...turns,...sequence().slice(8)];
      const {messages} = run(rows,{params:{...pg,model,max_tokens:preset.openai_max_tokens}});
      const report = api.snapshot().records[0], label = model+' 深度条目第 '+floor+' 楼';
      check(report.channel?.session?.depth && (floor!==5 || report.cleaned===1),
        label+' 清理后仍能核对每条消息 '+(report.channel?.sessionSkip||''));
      const start = messages.findIndex(m=>m.role!=='system'), wire = messages.slice(start);
      check(start>0 && wire[0].role==='user' && wire.at(-1).role==='tool' && wire.slice(1).every((m,i)=>
        i%2===0 ? m.role==='assistant' && m.tool_calls?.length===1 :
          m.role==='tool' && m.tool_call_id===wire[i].tool_calls[0].id),label+' 每次调用与紧随的返回值配对');
      const systems = messages.slice(0,start).map(m=>m.content);
      check(systems.filter(s=>s===rule).length===1 && (floor===1 ||
        systems.filter(s=>s==='早先的车次表').length===1 && systems.indexOf('早先的车次表')<systems.indexOf(rule)),
        label+' 深度条目保留全文与次序');
      const restored = [];
      for (let i=1;i<wire.length;i+=2) {
        const args = JSON.parse(wire[i].tool_calls[0].function.arguments), result = JSON.parse(wire[i+1].content);
        for (const text of [args.game_content,result.opening?.game_content,result.game_content,result.user_input])
          if (text!==undefined) restored.push(text);
      }
      check(JSON.stringify(restored)===JSON.stringify(expected) && !JSON.stringify(wire).includes('站台甲') &&
        JSON.stringify(ctx.chat)===saved,label+' 开场、历次回复、玩家输入按原顺序各发一次，原聊天不改写');
    }
  } finally {
    reset();
    for (const fn of restore.reverse()) fn();
  }
}

// 新分层走成品入口。无包装时读宿主实际拿到的对象，有包装时只看最后交给模拟网络的 JSON。
export async function checkLayeredRequests({ctx, oai, reset, prepare, ai, user, api, history, src, pg, check, send}) {
  const where = send ? '模拟发包' : '无网络包装';
  const props = [[oai,'chat_completion_source'],[oai,'squash_system_messages'],[ctx,'streamingProcessor']]
    .map(([obj,key])=>[obj,key,Object.getOwnPropertyDescriptor(obj,key)]);
  const foreign = {type:'function',function:{name:'weather',parameters:{type:'object',properties:{}}}};
  try {
    Object.assign(oai,{chat_completion_source:pg.chat_completion_source,squash_system_messages:false});
    for (const [type,mode] of [
      ['normal','标准'],['normal','流式'],['normal','副本'],['normal','后改'],['normal','共用工具'],
      ['normal','无玩家开场'],['swipe','标准'],['regenerate','标准'],['continue','尾部预填'],
    ]) {
      reset();
      api.setConfig({mode:'full',toolBody:true,lightRoute:false});
      const label=where+' '+type+' '+mode;
      const stream=mode==='流式', opening=mode==='无玩家开场', prefill=mode==='尾部预填';
      ctx.streamingProcessor=stream ? new WaitingStream() : null;
      ctx.chat=[ai('售票处的灯亮了。')];
      if (!opening) ctx.chat.push(user('我问下一班车几点开。'));
      if (prefill) ctx.chat.push(ai('值班员指向'));
      const rows=[src('charDescription','站台设定甲'), ...ctx.chat.map((m,i)=>history(i+1,m.mes,m.is_user?'user':'assistant'))];
      const request=prepare(rows,{type,params:{...pg,stream,tools:mode==='共用工具'?[foreign]:[]}});
      const before=JSON.stringify([ctx.chat,request.chat,foreign]);
      if (mode==='副本' || mode==='后改') request.data.messages=structuredClone(request.data.messages);
      if (mode==='后改') request.data.messages[0].content='站台设定乙';
      const data=request.send(), report=api.snapshot().records[0];
      check(report?.channel.layered===true && report.channel.path==='pending' &&
        (send ? report.channel.sent===false : report.channel.compat===true),label+' 分层已交给正确的发送入口');
      if (mode==='后改') check(report?.trusted===false,label+' 更新后的副本不借用旧的消息来源');
      const actual=send ? await send(data) : JSON.parse(JSON.stringify(data));
      const names=actual.tools?.map(t=>t.function?.name);
      check(JSON.stringify(names)===JSON.stringify([...(mode==='共用工具'?['weather']:[]),'soliumbra_reply','context']) &&
        actual.tool_choice==='required' && actual.stream===stream,label+' 保留插件和正文工具、必选策略与流式参数');
      const ms=actual.messages, init=ms.find(m=>m.tool_call_id==='call_init_context_00'), tail=ms.at(-1);
      const calls=ms.flatMap((m,i)=>m.tool_calls?.map(t=>[t,ms[i+1]])||[]);
      check(calls.length>=2 && calls.every(([call,response])=>response?.role==='tool' && response.tool_call_id===call.id) &&
        init?.content.includes(mode==='后改'?'站台设定乙':'站台设定甲') && tail?.tool_call_id==='call_sync_final',
        label+' 初始资料和最终同步齐全，每个工具调用与回执配对');
      const sync=tail?.tool_call_id==='call_sync_final' ? JSON.parse(tail.content) : null;
      const past=calls.filter(([call])=>call.function.name==='soliumbra_reply')
        .map(([call,reply])=>[JSON.parse(call.function.arguments).game_content,JSON.parse(reply.content).user_input]);
      check(sync && (opening||prefill ? !Object.hasOwn(sync,'user_input') : sync.user_input===ctx.chat[1].mes) &&
        JSON.stringify(past)===JSON.stringify([[ctx.chat[0].mes,prefill?ctx.chat[1].mes:''],...(prefill?[[ctx.chat[2].mes,'']]:[])]),
        label+' 逐条还原历史，末尾没有玩家发言时不冒用旧输入');
      check(JSON.stringify([ctx.chat,request.chat,foreign])===before,label+' 原聊天、提示来源和插件定义不变');
    }
    for (const type of ['quiet','impersonate']) {
      reset();
      const data=prepare([src('custom_last','合成后台任务')],{type,params:{...pg,stream:false,tools:[foreign]}}).send();
      const actual=send ? await send(data) : data;
      check(!api.snapshot().records.length && actual.tools.length===1 && actual.tools[0].function.name==='weather' &&
        !actual.tool_choice && actual.messages[0].content==='合成后台任务',where+' '+type+' 与主对话隔离');
    }
  } finally {
    reset();
    for (const [obj,key,old] of props) if (old) Object.defineProperty(obj,key,old); else delete obj[key];
  }
}
