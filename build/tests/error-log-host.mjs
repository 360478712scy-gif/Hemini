// 真酒馆里的静默重试与报错日志。回包全部由本机替身生成，逐种制造失败，再核对聊天、提示和导出的文件。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

export async function testErrorLog({ page, errors, shots }) {
  const story = '她推开门，把刚买的花递给他。外面下雨了，伞还滴着水。'.repeat(8), no = '抱歉，我无法继续生成这段内容。';
  let plan = [], sent = [];
  const rows = list => list.map(x => 'data: ' + (typeof x === 'string' ? x : JSON.stringify(x)) + '\n\n').join('');
  const plain = (text, end = 'stop') => rows([...text.match(/[\s\S]{1,8}/g) || []].map(content => ({ choices: [{ index: 0, delta: { content } }] }))) + (end ? rows([{ choices: [{ index: 0, delta: {}, finish_reason: end }], usage: { prompt_tokens: 900, completion_tokens: 30 } }, '[DONE]']) : '');
  const tool = text => rows([{ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'soliumbra_reply', arguments: '' } }] } }] },
    ...JSON.stringify({ game_content: text }).match(/[\s\S]{1,8}/g).map(x => ({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: x } }] } }] })), { choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }, '[DONE]']);
  await page.route('**/api/backends/chat-completions/generate', async route => {
    const d = route.request().postDataJSON(), step = plan[Math.min(sent.length, plan.length - 1)];
    sent.push(d);
    if (step === 'abort') return route.abort('connectionreset');
    if (step.wait) await new Promise(r => setTimeout(r, step.wait));
    try { await route.fulfill(step.json ? { status: step.status || 200, json: step.json } : { contentType: 'text/event-stream', body: step.body ?? (d.tools && step.end === undefined ? tool(step.text) : plain(step.text, step.end)) }); } catch { /* 玩家已点停。 */ }
  });
  const list = () => page.evaluate(async () => { const x = window.__heminiPanelRuntime; await x.errorLog.ready(); return x.errorLog.list(); });
  const turn = () => page.evaluate(() => window.__heminiPanelRuntime.getProtocol().snapshot().records[0]);
  const last = () => page.evaluate(() => { const m = SillyTavern.getContext().chat.at(-1); return { text: m.mes, user: m.is_user, swipes: m.swipes?.length || 1, at: m.swipe_id ?? 0 }; });
  async function play(steps, { type = 'normal', text = '继续往下写。', stream = true, model = 'gpt-4o-mini' } = {}) {
    plan = steps; sent = [];
    await page.evaluate(async ({ type, text, stream, model }) => {
      const st = await import('/script.js'), ctx = SillyTavern.getContext(), s = ctx.chatCompletionSettings;
      if (/^(?:抗截断-|假流式-)?pg-/i.test(model)) Object.assign(s, { chat_completion_source: 'custom', custom_url: 'http://127.0.0.1:1', custom_model: model, custom_prompt_post_processing: '', function_calling: true });
      else Object.assign(s, { chat_completion_source: 'openai', openai_model: model });
      st.setOnlineStatus('fixture'); s.stream_openai = stream;
      if (type === 'normal') document.querySelector('#send_textarea').value = text;
      try { if (type === 'swipe') await ctx.swipe.to(null, 'right', { message: ctx.chat.at(-1), forceDuration: 0 }); else await ctx.generate(type); } catch { }
    }, { type, text, stream, model });
    await page.waitForTimeout(2100);
  }
  // 清掉失败后留下的玩家楼，让下一例从同一处开始。
  const tidy = () => page.evaluate(async () => { const ctx = SillyTavern.getContext(); while (ctx.chat.length > 1) await ctx.deleteLastMessage(); document.querySelector('#send_textarea').value = ''; await window.__heminiPanelRuntime.errorLog.clear(); });
  const toastText = () => page.evaluate(() => document.querySelector('#toast-container')?.innerText || '');

  // 模拟插件在协议处理前或处理后删掉发包类型。真实酒馆发包，429 只由本地替身返回。
  for (const first of [true, false]) for (const stream of [true, false]) {
    await tidy();
    await page.evaluate(first => {
      const c = SillyTavern.getContext(), es = c.eventSource, ev = c.eventTypes.CHAT_COMPLETION_SETTINGS_READY;
      const stripType = data => { delete data.type; };
      if (first) es.makeFirst(ev, stripType); else es.on(ev, stripType);
      window.detachTypeTest = () => { es.removeListener(ev, stripType); delete window.detachTypeTest; };
    }, first);
    try {
      await play([{ status: 429, json: { error: { message: 'fixture error' } } }], { model: 'pg-gemini-4-neon', stream });
      assert.equal(sent.length, 1);
      assert(!sent[0].type && sent[0].tools?.length);
      assert.deepEqual((await list()).map(l => l.source), ['正文'], '主轮删 type 后的来源');
    } finally { await page.evaluate(() => window.detachTypeTest()); }
  }

  // 一、道歉在后台重发，聊天里只有正常回复
  for (const [name, opts] of [['普通流式', {}], ['普通非流式', { stream: false }], ['PG 工具正文', { model: 'pg-gemini-4-neon' }], ['带前缀的 PG 模型', { model: '抗截断-pg-gemini-4-neon' }]]) {
    await tidy();
    const steps = opts.stream === false ? [no, '我无法生成此内容。', story].map(s => ({ json: { choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: s } }] } })) : [{ text: no }, { text: '我无法生成此内容。' }, { text: story }];
    await play(steps, opts);
    const m = await last(), r = await turn();
    assert.equal(sent.length, 3, name + ' 发送次数'); assert(m.text.includes('她推开门') && !m.text.includes('无法') && m.swipes === 1, name + ' ' + JSON.stringify(m));
    assert.deepEqual([r.retry, r.retryAttempt, r.retryLimit], ['received', 2, 5], name);
    const receipt=await page.evaluate(async()=>{
      const protocol=window.__heminiPanelRuntime.getProtocol();
      await protocol.open('health');
      const root=document.querySelector('#hemini-protocol-host').shadowRoot;
      const t=root.querySelector('.detail').textContent;
      protocol.close();
      return { attempts:t.includes('发送 3 次'), first:t.includes('首次 · 疑似文本拒答'), last:t.includes('最终 · 收到正文') };
    });
    assert.deepEqual(receipt,{attempts:true,first:true,last:true},name+' 首次和最终结果应分别记录');
    const logs = await list(); assert(logs.length === 1 && logs[0].recovered && /道歉/.test(logs[0].title), name + ' 日志 ' + JSON.stringify(logs));
  }
  console.log('道歉静默重发通过，覆盖普通流式、非流式、PG 工具正文和带前缀的模型，聊天只留下正常回复。');

  // 二、以前会被挡掉的情况
  await play([{ text: no }, { text: story }], { type: 'swipe' });
  let m = await last(); assert(sent.length === 2 && m.text.includes('她推开门') && m.at === m.swipes - 1, '手动重抽 ' + JSON.stringify([sent.length, m]));
  await play([{ text: no }, { text: story }], { type: 'regenerate' }); assert.equal(sent.length, 2, '重新生成');
  await tidy();
  await page.evaluate(() => { const c = SillyTavern.getContext(); c.chat[0].variables = [{ stat_data: { 好感: 3 } }]; c.chat[0].variables_initialized = [true]; });
  await play([{ text: no }, { text: story }], { model: 'pg-gemini-4-neon' });
  m = await last(); assert(sent.length === 2 && m.text.includes('她推开门') && m.swipes === 1, '带变量的卡 ' + JSON.stringify([sent.length, m]));
  await tidy();
  const drafting = play([{ text: no, wait: 700 }, { text: story }]);
  await page.waitForTimeout(350); await page.evaluate(() => { document.querySelector('#send_textarea').value = '我先打几个字'; }); await drafting;
  assert.equal(sent.length, 2, '输入框里有草稿'); assert.equal(await page.evaluate(() => document.querySelector('#send_textarea').value), '我先打几个字', '草稿保留');
  console.log('手动重抽、重新生成、带变量的卡、输入框有草稿时都会静默重试。');

  // 三、一直道歉
  await tidy(); await play([{ text: no }]);
  assert.equal(sent.length, 6, '最多重试五次'); assert.equal((await turn()).retry, 'repeat');
  const notice = page.locator('#chat .last_mes [data-hemini-diagnosis]');
  assert.match(await notice.innerText(), /已为你自动重试5次/);
  if (shots) await page.screenshot({ path: path.join(shots, '日志-重试到顶.png') });
  const [file] = await Promise.all([page.waitForEvent('download'), notice.getByRole('button', { name: '导出错误日志' }).click()]);
  assert.match(file.suggestedFilename(), /^Hemini错误日志_\d{4}-\d{4}_模型道歉或拒答\.txt$/);
  const text = fs.readFileSync(await file.path(), 'utf8');
  for (const part of ['问题：模型道歉或拒答', 'Hemini：' + JSON.parse(fs.readFileSync(new URL('../version.json', import.meta.url), 'utf8')).version, '酒馆：SillyTavern', '酒馆助手：', '【第 6 次请求，共 6 次】', no, '── 原始返回 ──', '── 发送的内容 ──', '继续往下写。', '写进聊天的内容']) assert(text.includes(part), '导出文件缺少 ' + part);
  assert(!/ey[A-Z]|sk-[a-z0-9]{12}/.test(text));
  if (shots) fs.writeFileSync(path.join(shots, '日志样例.txt'), text);
  console.log('重试到顶后只提示一次，一键导出的文件含结论、环境、六次请求和完整输入输出，' + Math.round(text.length / 1024) + ' KB。');

  // 四、逐种制造失败
  const cases = [
    ['接口报错 429', { json: { error: { message: 'Resource has been exhausted' } }, status: 429 }, {}],
    ['没有连上接口', 'abort', {}],
    ['服务返回错误', { body: rows([{ error: { message: 'upstream overloaded', code: 503 } }]) }, {}],
    ['服务返回错误', { json: { error: { message: 'context too long' } } }, { stream: false }],
    ['回复被截断，达到输出上限', { text: story, end: 'length' }, {}],
    ['回复没收完就断了', { text: story, end: '' }, {}],
    ['没有返回正文', { text: '', end: 'stop' }, {}],
    ['内容被服务商拦截', { body: rows([{ choices: [{ index: 0, delta: {}, finish_reason: 'content_filter' }] }, '[DONE]']) }, { model: 'pg-gemini-4-neon' }],
  ];
  for (const [title, step, opts] of cases) {
    await tidy(); await play([step], opts);
    const logs = await list(); assert.deepEqual(logs.map(x => x.title), [title], title + ' ' + JSON.stringify([logs, await toastText()]));
    const body = await page.evaluate(id => window.__heminiPanelRuntime.errorLog.text(id), logs[0].id);
    assert(body.includes('继续往下写。') && body.includes('开始生成') && body.includes('第三方扩展'), title + ' 内容不全');
    if (/429|没有连上|服务返回/.test(title)) assert(/弹窗（error）/.test(body), title + ' 缺少弹窗记录');
  }
  await tidy();
  const proxy = await page.evaluate(() => { const s = SillyTavern.getContext().chatCompletionSettings, old = s.reverse_proxy; s.reverse_proxy = '填错的地址'; return old; });
  await play([{ text: story }]);
  await page.evaluate(old => { SillyTavern.getContext().chatCompletionSettings.reverse_proxy = old; }, proxy);
  assert.deepEqual([sent.length, (await list()).map(x => x.title)], [0, ['请求没有发出去就失败了']], '反代地址填错');
  // 当预设开启时间或选项时，正常样例也要带齐协议要求的块。
  await tidy(); await play([{ text: '<clock>12:00</clock>'+story+'<options>1. 上车\n2. 等候</options>' }]);
  assert.equal((await list()).length, 0, '正常回复不留日志');
  console.log('报错、断网、服务错误、截断、断流、空回复、拦截和组装失败共 9 种情况都有日志，正常回复不留。');

  // 五、点停止
  await tidy();
  const stopping = play([{ text: no }, { text: story, wait: 5000 }]);
  await page.waitForFunction(() => window.__heminiPanelRuntime.getProtocol().snapshot().records[0]?.retry === 'running');
  await page.evaluate(() => SillyTavern.getContext().stopGeneration()); await stopping; await page.waitForTimeout(600);
  assert(sent.length >= 1 && sent.length <= 2, '停止后不追发'); assert.equal((await turn()).retry, 'interrupted');

  // 六、只留十份，刷新后还在
  await tidy();
  for (let i = 0; i < 12; i++) { plan = [{ json: { error: { message: 'x' + i } }, status: 500 }]; sent = []; await page.evaluate(async () => { document.querySelector('#send_textarea').value = '再来'; try { await SillyTavern.getContext().generate('normal'); } catch { } }); await page.waitForTimeout(1750); }
  assert.equal((await list()).length, 10, '只留十份');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__heminiPanelRuntime?.getProtocol?.() && !document.querySelector('#loader')?.offsetParent);
  assert.equal((await list()).length, 10, '刷新后还在');

  // 七、界面
  for (const width of [1100, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.evaluate(() => window.__heminiPanelRuntime.getProtocol().open('logs')); await page.waitForTimeout(350);
    const box = await page.evaluate(() => { const r = document.querySelector('#hemini-protocol-host').shadowRoot, d = r.querySelector('.detail'), tabs = r.querySelector('.p-tabs');
      return { rows: r.querySelectorAll('[data-p^="logSave|"]').length, wide: d.scrollWidth - d.clientWidth, tabs: tabs.scrollWidth - tabs.clientWidth, small: [...r.querySelectorAll('.p-tabs button')].some(b => b.scrollWidth > b.clientWidth + 1) }; });
    assert.equal(box.rows, 11, '十份加全部导出'); assert(box.wide <= 0, width + ' 宽时横向溢出 ' + JSON.stringify(box));
    if (shots) await page.screenshot({ path: path.join(shots, '日志-列表-' + width + '.png') });
    console.log(width, JSON.stringify(box));
    await page.evaluate(() => window.__heminiPanelRuntime.getProtocol().close());
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  const [all] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.__heminiPanelRuntime.errorLog.save('all'))]);
  assert.match(all.suggestedFilename(), /共10份\.txt$/);

  // 八、换走脚本后网络接口恢复原样
  assert.equal(await page.evaluate(() => { window.__heminiPanelRuntime.dispose(); return /hook\.take/.test(Function.prototype.toString.call(window.fetch)); }), false, '卸载后撤下网络外壳');
  assert.deepEqual(errors.filter(x => !/429|500|Failed to load|net::|Got response status|Chat Completion|Generation|object Object|upstream|context too long|Resource has been/i.test(String(x))), []);
  console.log('点停、十份上限、刷新保留、三种宽度、全部导出和卸载恢复通过。');
}
