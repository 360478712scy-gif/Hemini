// 在打包后的事件处理器里慢放检索，确保异步结果不会抢回已经交给其他插件的主请求。
export async function testRetrievalGuard({ api, ctx, win, check, reset, prepare, fire, latest, packet, card, semantic, advance }) {
  const previous = { fetch: win.fetch, AbortController: win.AbortController };
  const previousProcessor = ctx.streamingProcessor;
  const requests = [];
  let respond;
  win.AbortController = AbortController;
  win.fetch = (_, opts) => new Promise(resolve => {
    const data = JSON.parse(opts.body);
    requests.push(data.input);
    respond = () => resolve({ ok: true, json: () => ({data: data.input.map((_,index) => ({index, embedding:[0,1]}))}) });
  });
  const config = {embed: {on:true, model:'fixture',url:'http://127.0.0.1:17331'}, cards:true};
  const pending = (extra={}) => {
    ctx.streamingProcessor = { abortController:new AbortController(),isStopped:false,isFinished:false };
    const request = prepare(undefined,{packet:packet([card('旅人'),card('未解锁',{locked:true}),card('不可见',{visible:false})]), ...extra});
    const done = fire('CHAT_COMPLETION_SETTINGS_READY',request.data);
    if (!done || !respond) throw Error('未进入检索等待路径');
    return { request, done, stream:ctx.streamingProcessor };
  };
  try {
    reset();
    semantic.configure(config);
    let item = pending();
    respond(); await item.done;
    check(semantic.state().size === 1 && latest()?.semantic?.indexed === 1 && requests[0].length === 2 &&
      !/未解锁|不可见/.test(JSON.stringify(requests)), '仅可见的资料可进入模型和索引');
    for (const name of ['MESSAGE_SWIPED','MESSAGE_EDITED','MESSAGE_UPDATED','MESSAGE_SWIPE_DELETED']) {
      fire(name,1);
      item = pending();
      respond(); await item.done;
      check(semantic.state().size === 1 && latest()?.semantic?.reused === 1 && requests.at(-1).length === 1,
        name + ' 后只重查当前发言，不重建索引');
    }
    const indexed = semantic.state().size;
    const late = [
      ['换流', () => { ctx.streamingProcessor = {...ctx.streamingProcessor}; }],
      ['中断信号', (s) => s.abortController.abort()],
      ['换控制器', s => { s.abortController = new AbortController(); }],
      ['换候选', s => { s.messageId = 12; }],
      ['换玩家楼', () => { ctx.chat[1] = {...ctx.chat[1]}; }],
      ['新发言', () => { ctx.chat.push({...ctx.chat[1]}); }],
      ['点停', (s) => { s.isStopped=true; }],
      ['停止事件', () => fire('GENERATION_STOPPED')],
      ['结束', (s) => { s.isFinished=true; }],
      ['其他插件添加工具', (_,d) => { d.tools=[{function:{name:'fixture_tool'}}]; }],
      ['更换工具策略', (_,d) => { d.tool_choice='auto'; }],
      ['改写消息', (_,d) => { d.messages[0].content+='新内容'; }],
      ['交换消息数组', (_,d) => { d.messages=[...d.messages]; }],
      ['切换聊天', () => fire('CHAT_CHANGED')],
    ];
    for (const [name, change] of late) {
      reset();
      item = pending();
      const data = item.request.data;
      change(item.stream,data);
      const frozen = JSON.stringify(data);
      respond(); await item.done;
      check(!latest() && frozen === JSON.stringify(data), name + ' 后不接管请求或落入错误诊断');
    }
    check(indexed === 1 && semantic.state().size === indexed, '切聊保留已建索引，迟到向量不会回写');
    reset();
    item = pending();
    await advance(1000); await item.done;
    check(latest()?.semantic?.timeout && latest()?.trusted && latest()?.context && semantic.state().size === indexed,
      '检索超时仍处理本轮普通请求');
    respond();
    const count = requests.length;
    const normal = prepare(undefined,{params:{tools:[{function:{name:'other'}}]},packet:packet([card('旅人')])});
    normal.send();
    check(requests.length === count && normal.data.tools[0].function.name === 'other','工具已占用时不外发检索');
  } finally {
    Object.assign(win,previous);
    ctx.streamingProcessor = previousProcessor;
    semantic.configure({});
    reset();
  }
}
