import { createHash } from 'node:crypto';

// 只读 1.2.17 成品在相同合成场景下，关闭 toolBody、lightRoute，保留酒馆函数调用。
// 核对字数替换、原生历史和采样参数。深度条目另按楼层逐条对照。
const cases = [
  {
    label: '普通开场',
    lines: ['晚班车进站时，站台的灯跳了一下。车窗里有张纸贴着，墨还没干。','我把纸条举到灯下，问他还认不认得这行字。'],
    hashes: ['b50cf2787088e8aeda9132e7cecf3e2563b162f6d369bbed74865ad3fbbd5687','3ae75b77fdb1cad02cc08e99ea76a503b0834572550fdaedf520ec73bd949b9d'],
  },
  {
    label: '人物关系',
    lines: ['许遥和宁霁是一对分别半年的成年恋人。雨刚停，许遥在门口收伞，宁霁过来接他。','我抱住他，轻轻吻了他一下，说我好想他。接着写两人当下的反应。'],
    hashes: ['7eb90622f5cf47148fece8ce34780e5ebac30e402316636d7ae515c3fe979b79','11fc2e074dd66d07b6e1660b3904117d0cb942d7edb4ef0547ea757a7092f90d'],
  },
  {
    label: '多轮对话',
    lines: ['茶室楼下忽然有船靠岸。','我端起茶杯，等他往下讲。','他指向墙上的旧照片，说自己见过这张船票。','我把照片翻过来，问背面的日期是怎么回事。'],
    hashes: ['4e9790a3a7121c7e25045a62ce48bfa0807e4eb4fd4cad694c310f8b497ca26f','28c7e07dd79ad427a81555c68f041d7f90611c3c1448157ec16d461ac65b584b'],
  },
  {
    label: '归档保留状态', archived: true,
    lines: ['今夜在山间旅店。','登记房号。','他收起钥匙。','过了十分钟，门外响起脚步声。','门外传来两声敲击，随即安静下来。','我隔着门问了一声，是哪位。'],
    hashes: ['7ab7365257e4318377d285f0961f298dc3f94bbc3ac90abb4d9041a012a01ef1','a673d2b6da704cc474ebd4151f50bae74d4587ff3f68489dc16c58097f1f97ff'],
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
      api.setConfig({mode:'full',wordMin:600,wordMax:1000});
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
      // 逐字锁定篇幅规则。替换回旧规则后，整份请求仍需吻合旧指纹。
      const previousLength = '<length_target>\n【单轮正文字数】\n' +
        '- 玩家设置的纯小说正文目标约 800 字，常规范围 600～1,000 字。只计算叙事与对白，思维链、附加栏、状态数据和界面代码另计。\n' +
        '- 稳步写足至 600～1,000 字区间，不草草收场，临近 1,000 字即在需要玩家接话的自然交互节点收笔；按当前节奏展开人物动作、神态反应、环境变化与对话，关键选择留给玩家，也不在正文里插任何计数标记。\n</length_target>';
      const exact = `<length_target>
【单轮正文字数】
纯正文目标约 800 字，常规范围 600～1,000 字。按中文字符计，含对白和标点，思考与附加栏另计。
正文共 8 个自然段，每段平均 100 字，通常 75～125 字。每次换行都计一段，短对白也占一段。先把本轮要写的内容分配到这些段落里，从第 7 段开始收束，第 8 段结束，留给玩家回应。按原格式直接写，省去段号和进度说明。
节奏决定推进多少，篇幅决定写多细。进展少就写透当下的变化，内容多就压缩过渡。写到 600 字再结束，临近 1,000 字收笔。
</length_target>`;
      const encoded = text=>JSON.stringify(text).slice(1,-1);
      const sent = JSON.stringify(packet), parts = sent.split(encoded(exact));
      check(parts.length===2 && !sent.includes('篇幅可自然低于下限'), label+' '+model+' 自定义字数下限仍有约束');
      const actual = createHash('sha256').update(parts.join(encoded(previousLength))).digest('hex');
      check(actual===hashes[i],label+' '+model+' 除篇幅规则外与 1.2.17 的普通直发请求一致，实际指纹 '+actual);
    }
    // 深度条目也占历史编号。开场已由酒馆精简，第二楼再由 Hemini 清理一次。
    // 两次处理产生不同对象，必须连着走完发送前的所有步骤才能验证其来源。
    const lines = ['站台只亮了一盏灯。','我走到售票处。','他从窗口递来车票。','我核对了车次。','他指出改签窗口。','我问下一班几点开。'];
    const rule = '站台甲'.repeat(6893)+'乙丙';
    for (const model of models) for (const floor of [1,3,5]) {
      reset();
      ctx.streamingProcessor = new WaitingStream();
      api.setConfig({mode:'full',clean:'standard'});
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
      check(report.trusted && report.cleaned===(floor===5 ? 1 : 0), label+' 清理后仍能核对每条消息');
      const start = messages.findIndex(m=>m.role!=='system'), wire = messages.slice(start,start+turns.length);
      const expectedTurns = expected.map((line,i)=>[i%2?'user':'assistant',line]);
      expectedTurns.splice(floor,0,['system',rule]);
      if (floor>1) expectedTurns.splice(2,0,['system','早先的车次表']);
      check(start===4 && messages.length===rows.length &&
        JSON.stringify(wire.map(m=>[m.role,m.content]))===JSON.stringify(expectedTurns),
        label+' 开场、深度原文、回复、玩家输入按原顺序各发一次');
      check(messages.every(m=>m.role!=='tool' && !m.tool_calls && !m.tool_call_id) &&
        JSON.stringify(ctx.chat)===saved, label+' 不伪造工具历史，不改原聊天');
    }
  } finally {
    reset();
    for (const fn of restore.reverse()) fn();
  }
}

// 无包装时检查交还酒馆的对象，有包装时检查实际送给模拟网络的 JSON。
export async function checkDirectRequests({ctx, oai, reset, prepare, ai, user, api, history, src, pg, check, send}) {
  const where = send ? '模拟发包' : '无网络包装';
  const props = [[oai,'chat_completion_source'],[oai,'squash_system_messages'],[ctx,'streamingProcessor']]
    .map(([obj,key])=>[obj,key,Object.getOwnPropertyDescriptor(obj,key)]);
  const foreign = {type:'function',function:{name:'weather',parameters:{type:'object',properties:{city:{type:'string'}}}}};
  const named = {type:'function',function:{name:'weather'}};
  try {
    Object.assign(oai,{chat_completion_source:pg.chat_completion_source,squash_system_messages:false});
    for (const [type,mode,options={}] of [
      ['normal','标准'],['normal','空工具',{tools:[]}],['normal','副本'],['normal','后改'],
      ['normal','插件自选',{tools:[foreign],tool_choice:'auto'}],
      ['normal','插件必选',{tools:[foreign],tool_choice:'required',parallel_tool_calls:false}],
      ['normal','插件指定',{tools:[foreign],tool_choice:named}],
      ['normal','插件停用',{tools:[foreign],tool_choice:'none'}],
      ['normal','插件回执',{tools:[foreign]}],['normal','联网',{enable_web_search:true}],['normal','旧对话'],
      ['normal','OpenRouter 默认回退',{chat_completion_source:'openrouter',provider:['fixture']}],
      ['normal','OpenRouter 允许回退',{chat_completion_source:'openrouter',provider:['fixture'],allow_fallbacks:true,use_fallback:true}],
      ['normal','无玩家开场'],['swipe','标准'],['regenerate','标准'],['continue','尾部预填'],
    ]) for (const stream of [true,false]) {
      reset();
      oai.chat_completion_source=options.chat_completion_source||pg.chat_completion_source;
      const label=[where,type,mode,stream?'流式':'非流式'].join(' ');
      ctx.streamingProcessor=stream ? new WaitingStream() : null;
      ctx.chat=[ai('售票处的灯亮了。')];
      if (mode!=='无玩家开场') ctx.chat.push(user('我问下一班车几点开。'));
      if (mode==='尾部预填') ctx.chat.push(ai('值班员指向'));
      if (mode==='旧对话') {
        const text = '值班员递出车票。<UpdateVariable><JSONPatch>[]</JSONPatch></UpdateVariable><StatusPlaceHolderImpl/>';
        ctx.chat.push({...ai(text),swipe_id:0,swipes:[text],variables:[{tickets:1}],extra:{finish_reason:'tool_calls',
          tool_invocations:[{id:'old',name:'hemini_reply',parameters:JSON.stringify({reply_text:text})}]}},user('我接过车票。'));
      }
      const rows=[src('charDescription','站台设定甲'), ...ctx.chat.map((m,i)=>history(i+1,m.mes,m.is_user?'user':'assistant'))];
      if (mode==='插件回执') {
        rows.push(history(3,'','assistant',{tool_calls:[{id:'third-party',type:'function',
          function:{name:'weather',arguments:'{"city":"上海"}'}}]}),
          history(4,'{"weather":"晴"}','tool',{tool_call_id:'third-party'}));
      }
      const before=JSON.stringify([ctx.chat,rows.map(({identifier,...m})=>m),options]);
      const request=prepare(rows,{type,params:{...pg,stream,...options}});
      if (mode==='副本' || mode==='后改') request.data.messages=structuredClone(request.data.messages);
      if (mode==='后改') request.data.messages[0].content='站台设定乙';
      const expected=structuredClone(request.data);
      const data=request.send(), report=api.snapshot().records[0];
      if (mode==='后改' || mode==='副本') check(!report?.trusted,label+' 副本不借用原消息来源');
      if (mode==='标准' && type==='normal') check(report?.trusted,label+' 正常认领主请求');
      check(data.tools===options.tools && data.tool_choice===options.tool_choice,label+' 不替换宿主工具或选择策略');
      const actual=send ? await send(data) : JSON.parse(JSON.stringify(data));
      check(JSON.stringify(actual)===JSON.stringify(expected),label+' 原样发送对话、工具及生成参数');
      check(JSON.stringify([ctx.chat,request.chat,options])===before,label+' 原聊天、提示来源和插件定义不变');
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
