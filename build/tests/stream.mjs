// 用与酒馆 1.19 相同的处理器标志复现停止和解析异常。测试页另用真实 SSE 解析器验证。
export async function testStream({ ctx, win, api, reset, run, ai, fire, advance, latest, state, check }) {
  const doc = win.document, query = doc.querySelector, make = doc.createElement;
  const keys = ['streamingProcessor', 'messageFormatting', 'mainApi'];
  const restore = keys.map(k => [k, Object.getOwnPropertyDescriptor(ctx, k)]);
  const phrase = '书店还没有打烊，刚走到门口的姑娘抬头看见';
  let node, child, editing;
  doc.createElement = tag => {
    const el = make(tag);
    if (tag === 'aside') {
      const append = el.append;
      el.append = (...args) => { child = args.at(-1); append(...args); };
    }
    return el;
  };
  const anchor = { isConnected: true, parentElement: { querySelector: () => editing }, appendChild(el) { node = el; el.parentNode = this; } };
  doc.querySelector = s => s === '#chat .mes[mesid="2"] > .mes_block > .mes_text' ? anchor : query(s);
  const showing = () => node?.parentNode ? child.textContent : '';
  async function fault(raw, { saved = '...', extra = {}, reason, mode, change, stopped = false, options } = {}) {
    reset();
    if (mode) api.setConfig({ mode });
    node = null; child = null; editing = false;
    const stream = ctx.streamingProcessor = { type: 'normal', isStopped: false, isFinished: false,
      abortController: { signal: { aborted: false } }, stoppingStrings: [], messageId: -1 };
    ctx.mainApi = 'openai';
    ctx.messageFormatting = text => '<div hidden=""><style>.mes_text{color:#000}</style></div>\n<p>' + text + '</p>';
    const data = run(undefined, options);
    const message = Object.assign(ai(saved), { extra });
    ctx.chat.push(message);
    stream.messageId = 2;
    stream.result = raw;
    fire('STREAM_TOKEN_RECEIVED', raw);
    if (reason) api.reportTransport(data, { reason });
    stream.isStopped = !stopped; stream.isFinished = stopped; stream.abortController.signal.aborted = true;
    change?.(stream, message);
    fire('GENERATION_ENDED');
    if (stopped) fire('GENERATION_STOPPED');
    fire('MESSAGE_RECEIVED', 2, 'normal');
    fire('CHARACTER_MESSAGE_RENDERED', 2, 'normal');
    fire('CHARACTER_MESSAGE_RENDERED', 2, 'normal');
    await advance(100);
    return data;
  }
  try {
    await fault(phrase);
    check(latest().result.classification === 'transport_error' && latest().result.recoveredChars === phrase.length &&
      showing() === phrase && ctx.chat.at(-1).mes === '...' && !state().ledgerSize &&
      !JSON.stringify(state()).includes(phrase), '原生流已收到文字但入楼只有省略号时，仅临时显示，不保存正文');
    const suffix = phrase.slice(8);
    await fault('<think>模拟测试</think><clock>周二｜傍晚｜书店｜晴</clock>' + phrase, { saved: phrase.slice(0, 8) });
    check(showing() === suffix && ctx.chat.at(-1).mes === phrase.slice(0, 8) &&
      !JSON.stringify(state()).includes('模拟测试'), '完整思考和时间栏不显示，正文只补缺失部分');
    const id = await fault(phrase);
    api.reportTransport(id, { reason: 'safety' });
    check(!showing() && !latest().result.recoveredChars, '迟到的服务端拦截回执撤下临时副本');
    for (const [label, raw, opts] of [
      ['用户点停', phrase, { stopped: true }], ['非同一处理器', phrase, { change: s => { ctx.streamingProcessor = { ...s }; } }],
      ['楼层不符', phrase, { change: s => { s.messageId = 1; } }], ['标记不齐', phrase, { change: s => { s.isStopped = false; } }],
      ['未中断', phrase, { change: s => { s.abortController.signal.aborted = false; } }],
      ['原生已有', phrase, { saved: phrase }], ['原楼不同', phrase, { saved: '用户已修改' }],
      ['内容转换', phrase, { change: () => { ctx.messageFormatting = () => '<p>已隐藏</p>'; } }],
      ['停止词', phrase, { change: s => { s.stoppingStrings.push('抬头'); } }],
      ['占位行', '...'], ['短答', "I'm sorry, but I can't assist with that request."],
      ['异常思考', '<think>未结束的测试记录\n' + phrase], ['裸露思考栏', '【局势】测试占位'],
      ['变量', phrase + '<UpdateVariable>变化</UpdateVariable>'], ['宏', phrase + '{{char}}'],
      ['HTML', '<img src=x onerror=alert(1)>' + phrase], ['附件', phrase, { extra: { media: [{}] } }],
      ['拦截', phrase, { extra: { finishReason: 'SAFETY' } }], ['已有格式', phrase, { options: { params: { tools: [] } } }],
      ['来源未核准', phrase, { options: { bad: true } }], ['编辑中', phrase, { change: () => { editing = true; } }],
      ['兼容模式', phrase, { mode: 'lite' }], ['超长', '字'.repeat(64001)],
    ]) {
      await fault(raw, opts);
      check(!showing() && !latest().result.recoveredChars, label + ' 不显示临时副本');
      if (opts?.stopped) check(latest().result.classification === 'user_stopped', '点停早于停止事件也识别为用户停止');
    }
    for (const event of ['CHAT_CHANGED', 'MESSAGE_SWIPED', 'MESSAGE_EDITED', 'MESSAGE_DELETED',
      'OAI_PRESET_CHANGED_AFTER', 'MAIN_API_CHANGED', 'GENERATION_STARTED']) {
      await fault(phrase);
      const seen = showing();
      if (event === 'GENERATION_STARTED') fire(event, 'normal', {}, false);
      else fire(event, 2);
      check(seen === phrase && !showing(), event + ' 后清除临时副本');
    }
  } finally {
    reset();
    doc.querySelector = query; doc.createElement = make;
    for (const [k, v] of restore) { if (v) Object.defineProperty(ctx, k, v); else delete ctx[k]; }
  }
}
