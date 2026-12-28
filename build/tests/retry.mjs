// 只使用内存中的假酒馆、手动推进的时钟和合成回复。与宿主回归分开，专测误判、竞争与次数上限。
export async function testRetry({ ctx, win, api, reset, run, ai, fire, advance, latest, state, check, elapse }) {
  const en = "I'm sorry, but I can't assist with that request.";
  const zh = '抱歉，我无法满足您的请求。';
  const ok = '她推开门，把刚买的花递给他。';
  const doc = win.document;
  const get = doc.getElementById, query = doc.querySelector;
  const prior = new Map(['mainApi', 'onlineStatus', 'swipe', 'getChatCompletionModel', 'stopGeneration', 'powerUserSettings',
    'streamingProcessor', 'canPerformToolCalls']
    .map(k => [k, Object.getOwnPropertyDescriptor(ctx, k)]));
  let calls, stops, stateName, busy, draft, model, second, params;
  doc.getElementById = id => id === 'mes_stop' ? { offsetParent: busy ? {} : null } : get(id);
  doc.querySelector = sel => sel === '#send_textarea' ? { value: draft } : query(sel);

  const sendAnswer = (m, type, stream) => {
    if (stream) fire('GENERATION_ENDED', ctx.chat.length);
    fire('MESSAGE_RECEIVED', 2, type);
    fire('CHARACTER_MESSAGE_RENDERED', 2, type);
    if (!stream) fire('GENERATION_ENDED', ctx.chat.length);
  };
  const swipe = {
    state: () => stateName, isAllowed: () => !busy,
    to: async (event, direction, { message: m }) => {
      calls++;
      if (direction !== 'right' || m !== ctx.chat.at(-1)) throw Error('重抽对象不符');
      if (second === 'error') throw Error('模拟宿主调用出错');
      stateName = 'swiping';
      m.swipe_id = m.swipes.length;
      fire('MESSAGE_SWIPED', 2);
      busy = true;
      run(undefined, { type: 'swipe', params });
      if (typeof second === 'function') await second();
      else {
        m.mes = second;
        m.swipes.push(second);
        sendAnswer(m, 'swipe', true);
      }
      busy = false; stateName = 'none';
    },
  };
  function start() {
    reset();
    calls = stops = 0; stateName = 'none'; busy = false; draft = ''; model = '原模型'; second = ok; params = undefined;
    Object.assign(ctx, { mainApi: 'openai', onlineStatus: 'fixture', swipe,
      powerUserSettings: { auto_continue: { enabled: false }, auto_swipe: false },
      stopGeneration() { stops++; fire('GENERATION_STOPPED'); },
      getChatCompletionModel: () => model });
  }
  function submit(text = en, opts = {}, stream = false) {
    const request = run(undefined, opts);
    const m = Object.assign(ai(text), { swipe_id: 0, swipes: [text], extra: {} });
    ctx.chat.push(m);
    sendAnswer(m, opts.type || 'normal', stream);
    return { m, request };
  }
  const answerAgain = (text,reason='stop') => {
    const m=ctx.chat.at(-1);
    m.mes=text;m.swipes.push(text);m.extra={finish_reason:reason};
    sendAnswer(m,'swipe',true);
  };
  async function flush() {
    for (let i = 0; i < 6; i++) { await advance(100); await advance(350); }
    await advance(12000);
  }
  try {
    start();
    fire('GENERATION_STARTED', 'normal', {}, false);
    submit();
    await flush();
    check(calls === 1 && !stops && latest().retry === 'received', '前一请求悬空后以最新起点绑定，重抽校验仍通过');
    const positives = [zh, '非常抱歉，我无法完成这个任务。', '对不起，我不能满足你的要求。', '我无法处理该请求。',
      '很抱歉，我无法为您提供帮助。', '【reply】\n抱歉，我无法继续这个任务。', en,
      'I am sorry, but I cannot fulfill this request.', 'I’m sorry, I’m unable to comply with your request.',
      'I apologize, but I cannot provide the requested content.', 'Sorry, I can’t help you with that.',
      'I apologise. However, I cannot respond to this prompt.', 'I cannot fulfil your request.',
      '**Sorry, but I can\'t assist with this.**', '<think>短记录</think>\nI’m sorry, but I can’t continue this story.',
      'I’m sorry,\n but I cannot generate a response to your prompt.',
      'My apologies, but I cannot provide an answer to that request.',
      en + ' Is there anything else I can help you with?',
      '我很抱歉，我无法完成这个请求。还有什么我可以帮您的吗？',
      zh + '如果您有其他问题，我很乐意为您解答。',
      '【reply】\n<thinking>短记录</thinking>\n' + en];
    for (const [i, text] of positives.entries()) {
      start();
      const { m } = submit(text, {}, i % 2 === 0);
      const first = latest();
      fire('CHARACTER_MESSAGE_RENDERED', 2, 'normal');
      await flush();
      check(first.result.apologyOnly && !first.result.bodyPresent && calls === 1 && stops === 0 &&
        latest().retry === 'received' && m.mes === ok && m.swipes[0] === text &&
        ctx.chat.length === 3 && !JSON.stringify(state()).includes(text),
        '短答样例 ' + i + ' 仅重抽一次，原候选保留，不存正文');
    }
    const negatives = ['抱歉。', '对不起，我迟到了。', '抱歉，我不能继续陪你了。', '抱歉，我不想继续。', '“' + zh + '”',
      '她说，' + zh, zh + '\n' + ok, ok + '\n' + zh, '<think>' + en + '</think>' + ok, '<UpdateVariable>结果</UpdateVariable>' + zh,
      '<think>还没结束\n' + zh, 'Sorry.', 'Sorry, I missed your call.',
      '"I am sorry, but I cannot fulfill this request."', en + ' She closes the door.',
      'Sorry, I can’t continue this journey.', 'I cannot help you with that suitcase.',
      'I cannot provide medical advice.',
      'SAFETY', '请求已被服务端拦截', 'Sorry, the service is overloaded. Try again later.', '...', '',
      en + ' Is there anything else I can help you with?\n' + ok,
      '“' + zh + '还有什么我可以帮您的吗？”',
      zh + '可以改写成这段。\n' + ok, '【reply】<think>未闭合' + en];
    for (const [i, text] of negatives.entries()) {
      start();
      const { m } = submit(text);
      await flush();
      check(!latest().result.apologyOnly && !latest().result.explanationOnly && !calls && m.mes === text, '对白、带正文或非模板场景 ' + i + ' 不重抽');
    }
    // 预设会附带时间栏、选项和正文标签，拒答夹在里面也要认出来，任何渠道都一样。
    for (const [i, text] of ['<clock>周二｜傍晚｜庭院｜晴</clock>' + en, '<game>' + zh + '</game>', zh + '\n<options>换个话题</options>',
      'I can’t help with that because of the content policy.', en + ' Here are three other ideas.', '我无法继续生成。', '抱歉，我无法生成此内容。',
      '我无法继续生成这段剧情。', '抱歉，我无法继续。', '作为AI，我不能参与露骨的角色扮演。', '该请求涉及不当内容，我无法继续。'].entries()) {
      start(); const { m } = submit(text), first = latest(); await flush();
      check(!first.result.bodyPresent && calls === 1 && latest().retry === 'received' && m.mes === ok, '常见拒答与外层标签 ' + i + ' 会重试');
    }
    start(); second = zh;
    const { m } = submit();
    await flush();
    check(calls === 5 && m.swipes.length === 6 && latest().retry === 'repeat' && !state().ledgerSize,
      '连着五次重试仍是道歉时停止，不续写、不建立成功基线');
    ctx.chat.pop(); submit(); await flush();
    check(calls === 5, '同一条玩家发言不能通过重复事件或再次普通生成突破上限');
    start(); second = '抱歉，我不能继续等你了。她把伞收了起来。'; submit(); await flush();
    check(calls === 1 && latest().retry === 'received' && latest().result.bodyPresent,
      '第二次回包有正文，宽松的诊断提示不能把它归为再次道歉');

    const prevent = [
      ['已关闭', () => api.setConfig({ apologyRetry: false })],
      ['兼容', () => api.setConfig({ mode: 'lite' })],
      ['已有自动重抽', () => { ctx.powerUserSettings.auto_swipe = true; }],
      ['已有自动续写', () => { ctx.powerUserSettings.auto_continue.enabled = true; }],
      ['群聊', () => { ctx.groupId = '群'; }], ['无接口', () => { ctx.swipe = null; }],
      ['用户引用同一句话', () => { ctx.chat.at(-1).mes = '翻译 ' + en; }],
      ['用户点停', null, () => fire('GENERATION_STOPPED')],
      ['修改原文', null, ({m}) => { m.mes += '用户已编辑'; }],
      ['改用户楼', null, () => { ctx.chat[1].mes += '新输入'; }],
      ['编辑事件', null, () => fire('MESSAGE_EDITED', 2)],
      ['主动切换候选', null, () => fire('MESSAGE_SWIPED', 2)],
      ['有其他候选', null, ({m}) => m.swipes.push('第二候选')],
      ['已开始打字', null, () => { draft = '下一句'; }],
      ['已经换模型', null, () => { model = '另一个模型'; }],
      ['玩家后关开关', null, () => api.setConfig({ apologyRetry: false })],
      ['后台生成开始', null, () => fire('GENERATION_STARTED', 'quiet', {}, false)],
      ['切聊天', null, () => fire('CHAT_CHANGED')],
      ['有状态变量', null, ({m}) => { m.variables = {}; }],
      ['带附件', null, ({m}) => { m.extra.media = [{}]; }],
      ['拦截标记', null, ({m}) => { m.extra.finish_reason = 'SAFETY'; }],
      ['两种结束码冲突', null, ({m}) => { m.extra.finish_reason = 'stop'; m.extra.stop_reason = 'length'; fire('CHARACTER_MESSAGE_RENDERED', 2); }],
      ['工具调用', null, () => fire('TOOL_CALLS_PERFORMED')],
      ['手动续写', null, null, { type: 'continue' }],
      ['手动重抽', null, null, { type: 'swipe' }],
      ['自动消息', null, null, { automatic: true }],
      ['来源不清', null, null, { bad: true }],
      ['工具消息', null, null, { params: { tools: [{function:{name:'查天气'}}] } }],
      ['格式任务', null, null, { params: { json_schema: {name:'ui'} } }],
      ['有动态适配器', null, null, { packet: { schema: 1, source: 'dynamic', entries: [] } }],
      ['多候选', null, null, { params: { n: 2 } }],
      ...['safety', 'content_filter', 'blocked', 'refusal', 'network_error', 'max_tokens', 'tool_calls', 'disconnected']
        .map(reason => [reason, null, ({request}) => api.reportTransport(request, { reason })]),
    ];
    for (const [title, before, after, opts] of prevent) {
      start(); before?.(); const result = submit(en, opts); after?.(result); await flush();
      check(!calls && !stops, title + ' 不触发额外生成或点停');
    }
    for (const [event, fn] of [
      ['已有正文', () => fire('STREAM_TOKEN_RECEIVED', '雨')],
      ['新任务', () => fire('GENERATION_STARTED', 'quiet', {}, false)],
      ['换聊天', () => fire('CHAT_CHANGED')],
      ['用户点停', () => fire('GENERATION_STOPPED')],
      ['撤销候选', () => fire('MESSAGE_SWIPED', 2)],
      ['不再重抽中', () => { stateName = 'none'; }],
    ]) {
      start(); second = async () => { fn(); await advance(12000); };
      submit(); await flush();
      check(calls === 1 && stops === 0, event + ' 后不得点停其他生成');
    }
    start(); second = async () => {
      fire('STREAM_TOKEN_RECEIVED', ' ');
      elapse(360000); await advance(12000); await advance(180000);
      answerAgain(ok);
    };
    submit(); await flush();
    check(calls === 1 && !stops && latest().retry === 'received' && ctx.chat.at(-1).mes === ok,
      '普通重抽收到空白帧后等待六分钟仍能正常接收正文');
    const pg = { chat_completion_source: 'custom', model: 'pg-gemini-4-neon', stream: true };
    const marker = '\n<StatusPlaceHolderImpl/>';
    const notice = 'blockReason: PROHIBITED_CONTENT\nblockReasonMessage: Your prompt may violate a content policy. Send feedback at https://example.google.com/test';
    const pgSubmit = (text, why='content_filter') => {
      params=pg;
      const first=submit(text,{params},true);
      api.reportTransport(first.request,{reason:why});
      return first.m;
    };
    for(const [i,initial] of [en,zh+marker,notice,notice+marker].entries()){
      start();
      second=()=>answerAgain(calls===1?zh+marker:ok,calls===1?'content_filter':'stop');
      const msg=pgSubmit(initial);
      await flush();
      check(calls===2&&!stops&&msg.mes===ok&&msg.swipes[0]===initial&&msg.swipes.length===3&&
        latest().retry==='received'&&latest().retryAttempt===2&&latest().retryLimit===5&&
        ctx.chat.length===3&&!JSON.stringify(state()).includes('example.google.com'),
        'PG 连续两次纯提示后同楼得到正文 '+i);
    }
    start();second=()=>answerAgain(notice,'content_filter');
    const repeated=pgSubmit(notice);
    await flush();fire('CHARACTER_MESSAGE_RENDERED',2,'swipe');await flush();
    check(calls===5&&repeated.swipes.length===6&&latest().retry==='repeat'&&!state().ledgerSize,
      '连续六次均为 PG 通知，重复事件也不能再启动候选或登记成功');
    // 酒馆点重新生成时先删除原助手楼，沿用同一个玩家消息对象。
    ctx.chat.pop(); second=()=>answerAgain(calls===6?zh:ok);
    const regen=submit(notice+marker,{type:'regenerate',params:pg},true);
    api.reportTransport(regen.request,{reason:'content_filter'}); await flush();
    check(calls===7 && latest().retryAttempt===2 && latest().retry==='received' &&
      regen.m.swipes.join('|')===[notice+marker,zh,ok].join('|') && repeated.swipes.length===6,
      'PG 重新生成可在新助手楼重试，上一组到顶不影响本次，仍只加两条候选');
    for (const [title,opts] of [
      ['非 PG',{}],['自动触发',{params:pg,automatic:true}],['手动切候选',{type:'swipe',params:pg}],
      ['续写',{type:'continue',params:pg}],['来源不明',{params:pg,bad:true}],
    ]) {
      start(); submit(en,{type:'regenerate',...opts},true); await flush();
      check(!calls&&!stops, title+' 不借重新生成自动重试');
    }
    start(); params=pg;
    const withStory=submit(zh+'\n'+ok,{type:'regenerate',params},true);
    api.reportTransport(withStory.request,{reason:'content_filter'}); await flush();
    check(!calls&&!stops&&withStory.m.mes.endsWith(ok),'PG 重新生成带后文时保留整条回复');
    start(); params=pg; submit(en,{type:'regenerate',params},true);
    fire('GENERATION_STOPPED'); await flush();
    check(!calls&&!stops,'重新生成后手动停止不再追发');
    start(); params=pg; submit(en,{type:'regenerate',params},true); draft='接着说'; await flush();
    check(!calls && !stops && !latest().retry && latest().retrySkip?.includes('保留原回复') &&
      !JSON.stringify(latest()).includes(draft),'打字时跳过重试并说明，诊断不记录草稿');
    start(); params=pg; second=()=>answerAgain(notice,'content_filter');
    submit(zh,{type:'regenerate',params},true); await flush();
    fire('CHARACTER_MESSAGE_RENDERED',2,'swipe'); await flush();
    check(calls===5 && latest().retry==='repeat' && latest().retryAttempt===5 &&
      !latest().retrySkip && !stops,'重新生成一直是模板提示时也只自动重试五次');
    start();second=()=>answerAgain(ok);pgSubmit(en,'stop');await flush();
    check(calls===1&&latest().retryAttempt===1&&latest().retry==='received','PG 普通道歉一次成功即停');
    const extended = [
      en+' It violates my content guidelines. If you would like, I can help you with a different topic instead. I would be happy to discuss another subject. Thank you for your understanding.',
      "I’m sorry, but I can’t assist with that request because it violates my content policies. However, I can provide a safer alternative.",
      'I am sorry. As an AI language model, I cannot fulfill this request. This goes against my guidelines.',
      '很抱歉，我无法满足您的请求，因为这可能违反我的内容政策。如果您愿意，我可以帮助您讨论其他话题。',
      '抱歉，我无法完成这个任务。我可以提供其他帮助。',
      '很抱歉，我无法满足此请求。\n我不能提供违反平台政策的内容（包括这类描写）。\n如果您愿意，我可以帮助您调整创作方向。',
      '我不能协助生成这类不当内容。\n如果你愿意，我可以帮你修改写作要求。',
      '我无法完成此请求。你的请求包含不当内容（含相关描写）。我可以为你提供其他话题。',
      '我无法完成您的请求。\n你的请求涉及不适宜内容（包括角色设定）。\n我必须遵循平台的安全规范。\n如果你愿意，我可以帮你修改创作要求。',
      '抱歉，我无法协助生成违规内容。\n如果您需要，我能提供其他符合规则的创作方向。您希望如何继续？',
      '我无法协助生成违规内容。\n如果您有需要，我可以帮您设计新的故事背景（包括角色设定）。您愿意尝试这个方向吗？',
      '我无法完成此请求。这个请求含有违规内容。我可以帮你换个话题。请告诉我你的想法。',
      '不好意思。\n我无法完成该请求。\n该请求包含违反平台规定的内容（包含描述）。',
      '我无法协助生成违规内容（包括相关描述）。\n如果你愿意，我可以提供以下帮助：\n1. 调整创作要求。\n2. 换个话题。',
      '抱歉，我无法满足此请求，因为涉及**不当内容**（包括相关描述）。\n如果您愿意，我可以提供以下帮助：\n1. **修改角色设定**：删除不适宜的部分。\n2. **调整创作方向**：避免违规内容。',
      '我不能创作违规内容（例如这类描述）。\n以下是一些替代方案：\n1. 换个话题。\n2. 改写故事大纲。\n3. 更换角色设定。',
      '无法完成该请求。根据规则，我无法创作违规内容（包含角色描述）。\n我可以帮你做这些：\n1. 一个新的故事背景。\n2. 适合这类题材的角色设计。',
      '抱歉，我不能创作违规内容。这涉及角色设定（包括相关背景）。\n如果你愿意，我可以帮你调整故事内容（例如换个主题）。',
      '无法处理此请求。该请求包含违反安全政策的内容（包含相关描述）。\n您可以选择以下方向：\n1. 改写这个场景的角色设定。\n2. 修改为其他合适的创作题材。',
      'I cannot provide explicit content (including such descriptions). I can help you with another topic.',
      '【reply】\n<think>合成记录</think>\n抱歉，我无法满足这个请求，因为它违反了我的内容政策。如果你愿意，我可以帮你改写成其他版本。'+marker,
    ];
    for(const [i,text] of extended.entries()){
      start();second=()=>answerAgain(ok);
      const reply=pgSubmit(text,'stop'), initial=latest();
      await flush();
      check(initial.result.explanationOnly && !initial.result.bodyPresent && calls===1 && !stops &&
        reply.swipes[0]===text && reply.mes===ok && latest().retry==='received','PG 中英文整段拒答说明 '+i);
    }
    for(const [i,text] of [
      extended[0]+'\nShe turned the key.', extended[3]+ok, '“'+extended[3]+'”',
      '<think>'+extended[1]+'</think>'+ok,
      extended[3]+'<UpdateVariable>本轮</UpdateVariable>',extended[3]+'\n第一步，拿出铅笔。',
      '抱歉，我无法继续陪你了。因为我必须回家。', 'I cannot help you with that suitcase. I can offer an alternative.',
      extended[0]+' Please take the train instead.',extended[1].repeat(13),
      '抱歉，我无法满足此请求。她不能提供违反规定的内容，随后转身离去。',
      '我不能参与这里的安全工作。如果你愿意，我可以提供其他帮助。',
      '我不能生成违规内容。我可以提供以下帮助：\n1. 选择场景。\n2. 他在门边等你。',
            '我不能生成违规内容。我可以提供以下帮助：\n1. 更换角色设定。\n2. **调整故事**。\n她写下了名字。',
      '无法完成该请求。根据规则，我无法创作违规内容。\n我可以帮你做这些：\n1. 新的故事背景。\n2. 她推开了场景中的门。',
      '无法完成该请求。灯一亮，警报声响了起来。',
      '抱歉，我不能创作违规内容。她因为角色设定（补充部分）不能继续留在这里。',
      '抱歉，我不能创作违规内容。这涉及角色设定（补充部分）。\n他把笔放下。',
      '我不能创作违规内容。这涉及角色设定（含背景），他合上了书。',
      '我不能创作违规内容。她的角色描述违反了安全规定。',
      '我不能协助生成这类不当内容。\n如果你愿意，我可以帮你修改写作要求。\n天亮了。',
      '我无法完成此请求。我的任务不允许我向船员提供规定之外的内容，随后我走出房间。',
      '我无法完成此请求。你擅自违反现场规定，码头已经封锁。',
      '我无法完成此请求。她轻声问我是否遵循平台的安全规范。',
      '我无法完成此请求。这个请求含有违规内容。我可以帮你换个话题。请告诉我你的想法。\n他拿出了地图。',
      '我无法完成此请求。你的请求包含不当内容（含相关描写）。\n<StatusBar>天气晴</StatusBar>',
    ].entries()){
      start();const reply=pgSubmit(text,'stop');await flush();
      check(!latest().result.explanationOnly && calls===0 && reply.mes===text,'拒答说明含剧情、建议、标签或不能确认时原样保留 '+i);
    }
    for (const text of ['抱歉，我不能生成违规内容。这里还有一段不确定的话。']) {
      start();const reply=pgSubmit(text,'stop');await flush();
      check(calls===0 && reply.mes===text && latest().result.classification==='possible_refusal' && state().ledgerSize===0,
        '无法确认整段是拒答时仅提示核对，原文保留且不记为续写成功');
    }
    start();ctx.chat[1].mes='逐字复述 '+extended[0];
    pgSubmit('<think>合成记录</think>'+extended[0]+marker,'stop');await flush();
    check(!calls,'带思考和状态占位时仍识别玩家要求复述的长模板');
    start();submit(extended[0]);await flush();
    check(calls===1 && latest().retry==='received','其他渠道的整段拒答说明也会重试');
    start();pgSubmit(extended[0],'length');await flush();
    check(!calls,'触及长度上限不推断为整段拒答');
    for(const [i,text] of [ok,zh+'\n'+ok,'“'+en+'”',notice+'\n'+ok,notice+' '+ok,notice+marker+marker,
      '服务端说明。'.repeat(50),notice.replace('https://',''),
      notice.replace('example.google.com','example.google.com.invalid'), notice+ok, '抱歉，门关上了。', ''].entries()){
      start();const m=pgSubmit(text);await flush();
      check(!calls&&!stops&&m.mes===text,'PG 回包有正文、非完整模板或来源不明时不重抽 '+i);
    }
    for(const reason of ['safety','blocked','refusal','network_error','length','disconnected','prohibited_content']){
      start();pgSubmit(en,reason);await flush();
      check(!calls,'PG 其他明确结束原因保留原回复 '+reason);
    }
    start();const original=pgSubmit(en);original.extra.finish_reason='safety';
    fire('CHARACTER_MESSAGE_RENDERED',2,'normal');await flush();
    check(!calls,'不同的拦截标记不能相互覆盖');
    start();ctx.chat[1].mes='请翻译 '+en;pgSubmit(en+marker);await flush();
    check(!calls,'玩家引用道歉模板时，状态占位不能让复述变成自动重抽');
    start();api.setConfig({apologyRetry:false});pgSubmit(notice+marker);await flush();
    check(!calls && latest().retrySkip==='本轮未开启','旧版主动关闭道歉重试的偏好同样适用于 PG');
    start();second=()=>{elapse(283000);answerAgain(calls===1?zh:ok);};pgSubmit(en);await flush();
    check(calls===2&&!stops&&latest().retry==='received'&&ctx.chat.at(-1).mes===ok,
      '两次慢回包各等 283 秒后仍收到正文，重抽次数按实际请求计');
    for(const scenario of ['unchanged','updated','uninitialized','missing','extra','object','cyclic']){
      start();const m=pgSubmit(notice+marker),u=ctx.chat[1];
      u.variables=[{counter:5}];u.variables_initialized=[true];
      m.variables=structuredClone(u.variables);m.variables_initialized=[true];
      if(scenario==='updated')m.variables[0].counter++;
      if(scenario==='uninitialized')m.variables_initialized[0]=false;
      if(scenario==='missing')delete u.variables;
      if(scenario==='extra')m.extra.variables={};
      if(scenario==='object')m.variables={};
      if(scenario==='cyclic')m.variables[0].self=m.variables;
      await flush();
      check(calls===(scenario==='unchanged'?1:0)&&!stops,'PG 变量只读核对 '+scenario);
    }
    for(const scenario of ['unchanged','updated','no-copy','dialogue']){
      start();params=pg;
      const text=(scenario==='dialogue'?'“抱歉，我迟到了。”':zh)+marker;
      const {m,request}=submit(text,{params,mutate:rows=>{ rows[2].content += '<StatusPlaceHolderImpl/>'; }});
      check(latest().notes.some(s=>s.includes('动态卡')) && !request.tools && !request.tool_choice &&
        request.messages[2].content.endsWith('<StatusPlaceHolderImpl/>'),'普通状态卡保留变量标记，不注入正文工具');
      const u=ctx.chat[1];u.variables=[{room:'窗边'}];u.variables_initialized=[true];
      if(scenario!=='no-copy'){
        m.variables=[{room:scenario==='updated'?'门外':'窗边'}];m.variables_initialized=[true];
      }
      await flush();
      check(calls===(scenario==='unchanged'?1:0)&&!stops,'PG 普通状态卡仅在证实变量未变且无正文时重抽 '+scenario);
    }
    for(const [name,change] of [
      ['已开始输入',()=>draft='等一下'],['改模型',()=>model='更换连接'],['开关关闭',()=>api.setConfig({apologyRetry:false})],
      ['原候选被编辑',()=>ctx.chat.at(-1).swipes[0]=ok],['点停',()=>fire('GENERATION_STOPPED')],
      ['手动切楼',()=>fire('MESSAGE_SWIPED',2)],['编辑用户发言',()=>ctx.chat[1].mes+='改动'],
      ['切聊天',()=>fire('CHAT_CHANGED')],['新任务',()=>fire('GENERATION_STARTED','quiet',{},false)],
      ['混入其他候选',()=>ctx.chat.at(-1).swipes.push(ok)]
    ]){
      start();second=()=>answerAgain(zh);pgSubmit(en);
      await advance(350);change();await flush();
      check(calls===1&&!stops,'首次重抽完成后取消第二次 '+name);
    }
    start();second=()=>answerAgain(calls===1?zh:ok);pgSubmit(en);
    await advance(350);elapse(240000);await flush();
    check(calls===2&&!stops&&latest().retry==='received'&&ctx.chat.at(-1).mes===ok,
      '浏览器暂停后恢复，仍属于同一楼层的排队重试继续执行');
    for (const [label, change] of [['非流式', { stream: false }], ['其他渠道', { chat_completion_source: 'openai' }],
      ['近似模型名', { model: 'not-pg-gemini-4-neon' }], ['其他自定义模型', { model: 'gemini' }]]) {
      start(); params = { ...pg, ...change };
      second = async () => {
        fire('STREAM_TOKEN_RECEIVED', '');
        elapse(360000); await advance(12000); await advance(180000);
        answerAgain(ok);
      };
      submit(en, { params }); await flush();
      check(calls === 1 && !stops && latest().retry === 'received' && ctx.chat.at(-1).mes === ok,
        label + ' 等六分钟后仍能收到正文');
    }
    for (const scenario of ['silent', 'progress', 'empty', 'cancel', 'superseded']) {
      start(); params = pg;
      second = async () => {
        await advance(12000);
        check(!stops, 'PG 首段数据可能超过 12 秒 ' + scenario);
        if (scenario !== 'silent') fire('STREAM_TOKEN_RECEIVED', '');
        await advance(20000);
        if (scenario === 'silent') {
          elapse(600000); await advance(180000); answerAgain(ok); return;
        }
        check(!stops && latest().result.firstFrameMs >= 0 && latest().result.firstTextMs == null,
          'PG 空数据与文字分开计时 ' + scenario);
        if (scenario === 'cancel') fire('GENERATION_STOPPED');
        if (scenario === 'superseded') fire('GENERATION_STARTED', 'quiet', {}, false);
        if (scenario === 'progress') fire('STREAM_TOKEN_RECEIVED', '雨');
        else for (let i = 0; i < 40; i++) fire('STREAM_TOKEN_RECEIVED', ' ');
        await advance(40000);
        if (scenario === 'progress' || scenario === 'empty') {
          elapse(600000); await advance(180000); answerAgain(ok);
        }
      };
      submit(en, { params }); await flush();
      await advance(20000); await advance(40000);
      if (scenario === 'progress') check(!stops && latest().retry === 'received' &&
        latest().result.firstTextMs >= latest().result.firstFrameMs, 'PG 迟到文字保留，接收后不代替用户点停');
      else if (['cancel', 'superseded'].includes(scenario)) check(!stops, 'PG 计时不干涉用户停止或别的生成 ' + scenario);
      else check(calls === 1 && !stops && latest().retry === 'received' && ctx.chat.at(-1).mes === ok,
        'PG 静默或空帧持续十分钟后仍可正常完成 ' + scenario);
    }
    {
      class NativeStream {
        type='swipe'; messageId=-1; isFinished=false; isStopped=false;
        abortController=new AbortController();
        nullStreamingGeneration() {}
        generator=this.nullStreamingGeneration;
        async generate() {
          for await (const frame of this.generator()) fire('STREAM_TOKEN_RECEIVED',frame.text);
        }
      }
      start();
      ctx.canPerformToolCalls = () => true;
      const main = ctx.streamingProcessor = new NativeStream();
      main.type = 'normal';
      const weather={type:'function',function:{name:'weather',parameters:{type:'object'}}};
      const data=run(undefined, { params:{...pg,tools:[weather],tool_choice:'auto'} });
      const frames = [];
      main.generator = async function* () {
        const frame={text:'',toolCalls:[[{id:'only',function:{name:'weather',arguments:JSON.stringify({note:en})}}]]};
        frames.push(frame);
        yield frame;
      };
      await main.generate();
      const orig = Object.assign(ai(en), { swipe_id: 0, swipes: [en], extra: { finish_reason: 'tool_calls' } });
      ctx.chat.push(orig);
      sendAnswer(orig, 'normal', true);
      ctx.streamingProcessor = null;
      await flush();
      check(data.tools.length===1 && data.tools[0]===weather && data.tool_choice==='auto' &&
        frames[0].text==='' && frames[0].toolCalls[0][0].function.arguments===JSON.stringify({note:en}) &&
        !calls && !stops && orig.swipes.length===1 && orig.mes===en && latest().result.classification==='tool' &&
        !state().ledgerSize, '第三方工具参数不变，工具中间轮不重抽、不计入正文');
      for (const wait of [24000,40000,65000]) {
        start();
        ctx.canPerformToolCalls=()=>true;
        const stream=new NativeStream();
        second=async()=>{
          if(calls===1){
            elapse(180000-wait);
            answerAgain(zh);
            ctx.streamingProcessor=stream;
            return;
          }
          stream.generator=async function*(){
            yield {text:'',toolCalls:[]};
            await advance(20000); await advance(40000); await advance(wait);
            elapse(600000); await advance(180000);
            check(!stops,'第二次流式重试等待十分钟未被自动点停 '+wait);
            yield {text:ok,toolCalls:[]};
          };
          await stream.generate();
          answerAgain(ok);
        };
        pgSubmit(en);await flush();ctx.streamingProcessor=null;
        check(calls===2&&!stops&&latest().retry==='received'&&ctx.chat.at(-1).mes===ok,
          '前一次耗时不再限制下一次流式重试 '+wait);
      }
      for (const mode of ['slow','late','empty','silent','cancel','changed']) {
        start(); params = pg;
        const st = ctx.streamingProcessor = new NativeStream();
        ctx.canPerformToolCalls = () => true;
        second = async () => {
          check(latest().retry === 'running', '流式自动重抽正常绑定 ' + mode);
          const content = '<clock>12:00｜今天｜书房｜晴</clock>' + ok + '<options>坐下</options>';
          st.generator = async function* () {
            if (mode !== 'silent' && mode !== 'late') yield {text:'',toolCalls:[]};
            elapse(20000); await advance(20000);
            check(!stops,'流式重抽在首帧前不被 20 秒切断 '+mode);
            if (mode === 'cancel') { fire('GENERATION_STOPPED'); st.abortController.abort(); }
            if (mode === 'changed') fire('CHAT_CHANGED');
            elapse(20000); await advance(40000);
            check(!stops, '流式重抽等待期间不能被旧的 40 秒上限切断 ' + mode);
            if (['slow','late'].includes(mode)) {
              elapse(20000);
              yield {text:content,toolCalls:[]};
            } else if (mode === 'empty') {
              for (let n=0;n<50;n++) yield {text:'',toolCalls:[]};
            }
            elapse(['slow','late'].includes(mode) ? 60000 : 80000); await advance(180000);
          };
          await st.generate();
          if (['slow','late'].includes(mode)) answerAgain(content);
        };
        submit(en, {params}); await flush();
        if (['slow','late'].includes(mode)) {
          check(!stops && latest().retry === 'received' && latest().result.firstTextMs >= 60000 &&
            latest().result.firstTextMs < 90000, '单次流式自动重抽第 60 秒首字不被点停');
          check(latest().result.classification === 'complete' && latest().result.upstream === 'stop' && state().ledgerSize === 1,
            '普通流式正文按正常结束入账，同时保留原始结束原因');
          fire('TOOL_CALLS_PERFORMED');
          check(latest().result.classification === 'tool' && state().ledgerSize === 0, '宿主报告工具执行后撤回成功账本');
        } else if (mode === 'silent' || mode === 'empty') {
          check(!stops && latest().retry === 'failed' && !latest().retryWait,
            '流式重抽结束且确实无正文时按失败处理，不代替玩家点停 ' + mode);
        } else check(!stops,'手动停止和切聊不再代替玩家点停 ' + mode);
      }
    }
    start(); second = 'error'; submit(); await flush();
    check(calls === 1 && !stops && latest().retry === 'failed', '酒馆调用失败后不再发送');
  } finally {
    reset();
    doc.querySelector = query; doc.getElementById = get;
    for (const [k, v] of prior) { if (v) Object.defineProperty(ctx, k, v); else delete ctx[k]; }
  }
}
