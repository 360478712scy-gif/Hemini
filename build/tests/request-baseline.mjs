import { createHash } from 'node:crypto';

// 用已发布的 1.1.3（5c03abd）和以下合成场景生成。核对酒馆交给连接的最终输入，
// 包括实际的字数替换、历史层、工具定义和选择。界面、显示和重试改动不能顺便更改模型输入。
// 指纹仅锁定无需修复的路径。深度条目改为在实际清理和分层后逐楼还原核对。
const cases = [
  {
    label: '普通开场',
    lines: ['晚班车进站时，站台的灯跳了一下。车窗里有张纸贴着，墨还没干。','我把纸条举到灯下，问他还认不认得这行字。'],
    hashes: ['bf3fc22cb199ec6807a9c0842d4751b0ec0f8d7de2ccd0b18eb62305ecbf6e23','1ce49edfa6f3e9a0a2c4cae1d77a33ff8d19960dc916651cd411225b8185c802'],
  },
  {
    label: '人物关系',
    lines: ['许遥和宁霁是一对分别半年的成年恋人。雨刚停，许遥在门口收伞，宁霁过来接他。','我抱住他，轻轻吻了他一下，说我好想他。接着写两人当下的反应。'],
    hashes: ['867116b1f7f8d75c744063615a01e5d7f7bb1934ac95cded7ad4abccc4d33c00','cf123a96bb41400556e9486d329b09c8a1d59e3f09a09728923a4feed4e25eac'],
  },
  {
    label: '多轮对话',
    lines: ['茶室楼下忽然有船靠岸。','我端起茶杯，等他往下讲。','他指向墙上的旧照片，说自己见过这张船票。','我把照片翻过来，问背面的日期是怎么回事。'],
    hashes: ['747270363e8a3a6954f4607360007915eef92ff83b9ccd502a2f3005d6b050c1','fb77c129789863c374f42da3c6deccf812b5a376e0d3de25d85602c4da6c46a1'],
  },
  {
    label: '归档保留状态', archived: true,
    lines: ['今夜在山间旅店。','登记房号。','他收起钥匙。','过了十分钟，门外响起脚步声。','门外传来两声敲击，随即安静下来。','我隔着门问了一声，是哪位。'],
    hashes: ['d4428ed2c3700bdfe2e9c04616b421bfa51d367391438dadeb6eb514bfb12060','ed714c94405f0f1d8fed7b6a43adbb4563de92a46a47e84e3b5ff2b39e49dcff'],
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
      const actual = createHash('sha256').update(JSON.stringify(packet)).digest('hex');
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
