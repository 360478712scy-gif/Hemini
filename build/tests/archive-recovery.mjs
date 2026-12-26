// 自动总结的自愈。每一项都对应玩家不该动手处理的情况，回复均为合成内容。
export async function testArchiveRecovery({ se, ctx, oai, check, reset, fire, timers, win, storage, extPrompts, advance }) {
  const user = mes => ({ is_user: true, name: '玩家', mes, extra: {} });
  const ai = mes => ({ is_user: false, name: '角色', mes, extra: {}, swipe_id: 0 });
  const sum = () => ctx.chatMetadata.hemini_summary, ledgerOf = () => se.album().fields;
  const hidden = () => ctx.chat.flatMap((m, i) => m.is_system ? [i] : []);
  const ranges = () => se.album().volumes.map(v => v.from + '-' + v.to).join();
  const pending = () => [...timers.values()].filter(t => t.ms === 1500).length;
  const auto = () => se.summarizeNow(true), manual = () => se.summarizeNow(false);
  const reply = (n, ledger = { timePlace: '第' + n + '天' }) => JSON.stringify({ volume_summary: '纪要' + n, ledger });
  let calls = [], count = 0;
  const answer = fn => { calls = []; count = 0; ctx.generateRaw = async arg => { calls.push(arg.prompt); return fn(++count, arg); }; };
  const open = (n = 21, cfg = {}) => {
    reset();
    ctx.chat = [ai('开场'), ...Array.from({ length: n }, (_, i) => (i % 2 ? ai : user)('第' + (i + 1) + '楼的剧情'))];
    se.updateCfg({ batchSize: 6, keepRecent: 4, autoEnabled: false, modelMode: 'main', customModel: '', profileId: '', ...cfg });
    fire('CHAT_CHANGED');
  };
  const ready = () => { open(); se.updateCfg({ autoEnabled: true }); if (pending()) throw Error('测试起点不应有待触发的总结'); };
  const three = async () => { open(24); answer(n => reply(n)); await manual(); await manual(); await manual(); };
  const oldRaw = ctx.generateRaw;

  // 触发
  ready();
  ctx.chat.push({ is_user: false, name: '角色', mes: '非流式回复', extra: {} });
  fire('MESSAGE_RECEIVED', 22, 'normal'); ctx.chat[22].swipe_id = 0; fire('CHARACTER_MESSAGE_RENDERED', 22, 'normal');
  check(pending() === 1, '非流式回复收件后才补候选号，仍会触发自动总结');
  ready();
  ctx.chat.push(user('脚本代写'), ai('脚本回复'));
  fire('MESSAGE_RECEIVED', 22, 'extension'); fire('CHARACTER_MESSAGE_RENDERED', 22, 'extension');
  check(pending() === 1, '脚本一次写两楼、事件楼号错位时也会触发');
  ready();
  ctx.chat.push(user('脚本代写'), ai('脚本回复')); fire('CHAT_CHANGED');
  check(pending() === 1, '脚本写完只重载聊天时也会触发');
  ready();
  ctx.chat.push(user('脚本代写'), ai('脚本回复')); fire('js_generation_ended', '', 'x');
  await advance(2000);
  check(pending() === 1, '脚本静默写楼时，由助手的生成结束事件补查');
  ready(); fire('CHAT_CHANGED');
  check(!pending(), '单纯重载没有新楼的聊天不会触发');

  // 重试与退让
  open(); answer(n => { if (n === 1) throw Error('Too Many Requests'); return reply(n); });
  check(!(await auto()).ok && !se.getBadge().issue, '偶发限流不打扰玩家');
  check((await auto()).ok && ranges() === '1-6', '下一次回复自动补上');
  open(); answer(() => { throw Error('Failed to fetch'); });
  const tried = [];
  for (let i = 1; i <= 24; i++) { const n = count; await auto(); if (count > n) tried.push(i); }
  check(tried.join() === '1,2,4,8,16,24', '持续断网时逐渐放慢，但不会停摆 ' + tried);
  check(se.getBadge().issue.includes('无法连接') && !hidden().length, '连着失败才显示原因，原文保留');
  answer(n => reply(n)); let healed = 0;
  while (!(await auto()).ok && healed < 10) healed++;
  check(healed <= 7 && ranges() === '1-6' && !se.getBadge().issue, '网络恢复后自动续上并撤下提醒');
  open(); answer(() => { throw Error('insufficient_quota'); }); await auto();
  check(se.getBadge().issue.includes('额度'), '额度用完要玩家处理，第一次就提示');
  se.updateCfg({ autoEnabled: true });
  check(!se.getBadge().issue, '重新打开自动归档会清掉旧提醒');
  open(); answer(n => { if (n < 3) { fire('GENERATION_STOPPED'); throw Error('Cancelled by stop event'); } return reply(n); });
  await auto(); await auto();
  check(!se.getBadge().issue && (await auto()).ok && count === 3, '点停正文只算打断，不计入失败');
  open(); answer(() => { fire('GENERATION_STOPPED'); throw Error('Cancelled by stop event'); });
  for (let i = 0; i < 16; i++) await auto();
  check(count <= 8 && se.getBadge().issue, '每次都被打断时也会放慢并提示 ' + count);
  open(); answer(() => { throw Error('This operation was aborted'); });
  for (let i = 0; i < 16; i++) await auto();
  check(count <= 6 && se.getBadge().issue, '上游自己中断不会被当成玩家点停 ' + count);
  // 旧版在三分钟或五分钟后强制取消。自动和手动任务都应等到实际返回。
  const waitLong = async () => {
    // 这里的模拟时钟按定时器间隔精确匹配，两个旧上限都要单独触发。
    for (const ms of [180000, 300000, 600000]) await advance(ms);
  };
  for (const start of [auto, manual]) {
    open();
    let resolve;
    answer(() => new Promise(done => { resolve = done; }));
    const run = start();
    await waitLong();
    check(se.getBadge().busy && count === 1 && !hidden().length, '等待十分钟仍只请求一次，原文保留');
    resolve(reply(1));
    check((await run).ok && !se.isBusy() && ranges() === '1-6', '迟到的完整总结正常归档');
  }
  {
    open();
    let resolve;
    answer(() => new Promise(done => { resolve = done; }));
    const run = manual(), id = ctx.chatId;
    await waitLong();
    ctx.chatId = 'another-chat'; fire('CHAT_CHANGED');
    check(!se.isBusy() && !(await run).ok, '玩家切换聊天时立即释放仍在等待的归档任务');
    resolve(reply(1)); await advance(1);
    ctx.chatId = id; fire('CHAT_CHANGED');
    check(!hidden().length && !ranges(), '已取消的归档结果不再写入原聊天');
  }

  // 内容被拦
  open(); ctx.chat[5].mes = '敏感片段';
  answer((n, { prompt }) => { if (prompt.includes('敏感片段')) throw Error('Prompt was blocked due to : SAFETY'); return reply(n); });
  for (let i = 0; i < 14; i++) await auto();
  check(!ctx.chat[5].is_system && hidden().includes(1) && hidden().includes(6) && !se.getBadge().issue,
    '一楼被拦时自动拆小批，留下那一楼，其余照常归档 ' + ranges());
  const blockedCalls = count; for (let i = 0; i < 4; i++) await auto();
  check(count === blockedCalls, '被拦的那楼不再反复请求');
  oai.openai_model = 'another-model'; ctx.getChatCompletionModel = () => 'another-model';
  answer(n => reply(n)); await auto();
  check(ctx.chat[5].is_system && calls.length === 1, '换过总结模型后，跳过的那楼会重新归档');
  delete ctx.getChatCompletionModel;
  open(); answer(() => { throw Error('Prompt was blocked due to : SAFETY'); });
  for (let i = 0; i < 40; i++) await auto();
  check(count <= 18 && se.getBadge().issue, '渠道全部拦截时放慢并提示 ' + count);
  answer(n => reply(n));
  for (let i = 0; i < 40; i++) { ctx.chat.push(user('新话' + i), ai('新回' + i)); await auto(); }
  check(!se.getBadge().issue && hidden().length >= ctx.chat.length - 12 && !ctx.chat.slice(1, 9).some(m => !m.is_system),
    '渠道恢复后，之前跳过的楼也会补上 ' + hidden().length + '/' + ctx.chat.length);
  // 真实上游常常只剩一句 Bad Request。第 5 楼有问题，或一次装不下 4 楼以上。
  for (const [name, bad] of [['一楼有问题', p => p.includes('敏感片段')], ['一次装不下', p => (p.match(/^\[第 /gm) || []).length > 4]]) {
    open(); ctx.chat[5].mes = '敏感片段';
    answer((n, { prompt }) => { if (bad(prompt)) throw Error('Bad Request'); return reply(n); });
    for (let i = 0; i < 40; i++) { ctx.chat.push(user('新话' + i), ai('新回' + i)); await auto(); }
    check(hidden().length > 70 && count < 45, '报错不说原因时也会换小批，' + name + ' ' + hidden().length + ' 楼 / ' + count + ' 次');
  }
  open(45); for (let i = 5; i < 15; i++) ctx.chat[i].mes = '敏感片段' + i;
  answer((n, { prompt }) => { if (prompt.includes('敏感片段')) throw Error('Prompt was blocked due to : SAFETY'); return reply(n); });
  for (let i = 0; i < 60; i++) await auto();
  check(ctx.chat[20].is_system && ctx.chat[38].is_system && !ctx.chat[9].is_system, '连着十楼被拦也能越过去，后面照常归档 ' + ranges());
  open(); answer(() => { throw Error('坏掉的接口'); }); let spent = 0;
  for (let i = 0; i < 40; i++) { if (i % 5 === 4) { fire('CHAT_CHANGED'); const id = ctx.chatId; ctx.chatId = 'elsewhere'; fire('CHAT_CHANGED'); ctx.chatId = id; fire('CHAT_CHANGED'); } await auto(); }
  check(count <= 9 && se.getBadge().issue, '常换聊天、常刷新也不会重新开始扣费 ' + count);

  // 等待期间的正常操作
  const during = async (act, n = 21, cfg = {}) => {
    open(n, cfg); let give; answer(() => new Promise(r => { give = r; }));
    const run = manual(); await Promise.resolve(); act(); give(reply(1)); return run;
  };
  check((await during(() => ctx.chat.push(user('继续'), ai('继续')), 12, { batchSize: 12 })).ok && ranges() === '1-8', '批次没装满时继续聊天，结果照常写入');
  check((await during(() => se.updateCfg({ batchSize: 10, keepRecent: 6 }))).ok, '等待时改设置只影响下一批');
  check((await during(() => ctx.chat.pop(), 10)).ok, '等待时重新生成最后一楼不作废');
  const cut = await during(() => ctx.chat.splice(7), 10);
  check(!cut.ok && !hidden().length && !se.getBadge().issue, '等待时退回很多楼就放弃这次结果');
  check((await during(() => {
    // 宿主重载同一聊天会换掉消息和聊天资料对象，内容不变。
    ctx.chat = structuredClone(ctx.chat); ctx.chatMetadata = structuredClone(ctx.chatMetadata); fire('CHAT_CHANGED');
  })).ok && ranges() === '1-6' && hidden().length === 6, '等待时页面重绘或重载同一聊天，结果照常写入');

  // 旧楼改动只影响所在的一卷
  await three(); check(ranges() === '1-6,7-12,13-18' && hidden().length === 18, '三卷建好');
  ctx.chat[8].mes = '改过的剧情'; fire('MESSAGE_EDITED', 8);
  check(ranges() === '1-6,13-18' && hidden().length === 12 && ledgerOf()[0].text === '第3天', '改一楼只放回那一卷，其余分卷和账本保留 ' + ranges());
  answer(() => reply('补', { timePlace: '不该写入' }));
  check((await auto()).ok && ranges() === '1-6,7-12,13-18' && calls[0].includes('改过的剧情') && calls[0].includes('重写较早的一段') && calls[0].includes('改动前的纪要是：纪要2'), '下一次回复自动重写那一卷，并排回原位');
  check(ledgerOf()[0].text === '第3天' && sum().volumes[1].prevLedger.timePlace === '第1天' && hidden().length === 18, '补写旧卷不倒退账本');
  open(24); answer(n => reply(n, { timePlace: '第' + n + '天', inventory: '车票；怀表摔碎了；雨伞' })); for (let i = 0; i < 3; i++) await manual();
  ctx.chat[8].mes = '怀表修好了'; fire('MESSAGE_EDITED', 8);
  answer(() => reply('补', { timePlace: '不该写入', inventory: '车票；怀表修好了；雨伞', promises: '无' })); await auto();
  check(ledgerOf()[2].text === '车票；怀表修好了；雨伞' && ledgerOf()[0].text === '第3天', '重写旧卷时一并订正账本里过时的内容');
  ctx.chat.splice(9); fire('MESSAGE_DELETED', 9);
  check(ledgerOf()[0].text === '第1天', '重写过的卷之后再退回剧情，账本回到那一卷之前');
  open(24); for (const m of ctx.chat) if (m.is_user) m.mes = '继续'; answer(n => reply(n)); for (let i = 0; i < 3; i++) await manual();
  ctx.chat[7].mes = '我拔剑刺了过去'; fire('MESSAGE_EDITED', 7);
  check(ranges() === '1-6,13-18' && !ctx.chat[7].is_system, '玩家总说“继续”时，改其中一句也能认准 ' + ranges());
  await auto(); check(calls.at(-1).includes('我拔剑刺了过去') && ranges() === '1-6,7-12,13-18', '改过的那句会进新纪要');
  open(24); for (const m of ctx.chat) if (m.is_user) m.mes = '继续'; answer(n => reply(n)); for (let i = 0; i < 3; i++) await manual();
  ctx.chat.splice(3, 2); fire('MESSAGE_DELETED', ctx.chat.length);
  check(ranges() === '5-10,11-16', '一次删掉一问一答，只影响所在的卷 ' + ranges());
  await three(); ctx.chat.splice(10, 0, structuredClone(ctx.chat[9])); ctx.chat[10].mes = '复制后改写'; fire('MESSAGE_UPDATED', 9);
  check(!ctx.chat.some((m, i) => m.extra?.hemini_archive && !sum().volumes.some(v => !v.invalid && v.id === m.extra.hemini_archive && v.hiddenIds.includes(i))),
    '复制归档楼不会留下看不见的原文 ' + ranges());
  await three(); ctx.chat.splice(9, 1); fire('MESSAGE_DELETED', ctx.chat.length);
  check(ranges() === '1-6,12-17' && hidden().join() === '1,2,3,4,5,6,12,13,14,15,16,17', '删掉旧楼后，后面的卷跟着新楼号走 ' + ranges());
  answer(() => reply('补')); await auto();
  check(ranges() === '1-6,7-11,12-17' && hidden().length === 17, '剩下的几楼自动补写成一卷');
  await three(); ctx.chat.splice(1, 1); fire('MESSAGE_DELETED', ctx.chat.length);
  check(ranges() === '6-11,12-17', '删第一楼也不连坐');
  await three();
  for (const m of ctx.chat) if (m.is_user) m.name = '改名后的玩家';
  for (const m of ctx.chat) m.swipe_id ??= 0;
  fire('CHAT_CHANGED');
  check(ranges() === '1-6,7-12,13-18' && hidden().length === 18, '同步人设名、宿主回填候选号都不影响档案');
  await three(); for (const m of ctx.chat.slice(1)) m.mes += '（插件附注）'; fire('MESSAGE_UPDATED', 3);
  check(ranges() === '1-6,7-12,13-18' && hidden().length === 18, '插件批量改写旧楼时保留纪要，不会一次放回所有原文');
  await three(); sum().volumes[1].pinned = true; ctx.chat[8].mes = '改过的剧情'; fire('MESSAGE_EDITED', 8);
  check(ranges() === '1-6,7-12,13-18', '玩家固定过的纪要不自动重写');
  await three(); ctx.chat.splice(14); fire('MESSAGE_DELETED', 14);
  check(ranges() === '1-6,7-12' && ledgerOf()[0].text === '第2天' && !ctx.chat[13].is_system, '退回剧情时仍撤销后面的卷和账本');

  // 旧版存档
  const legacy = m => { const s = JSON.stringify([m.is_user, m.name, m.mes, m.swipe_id]); let a = 2166136261, b = 5381;
    for (let i = 0; i < s.length; ++i) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b, 33) ^ c; } return [s.length, a >>> 0, b >>> 0].join('.'); };
  await three();
  for (const v of sum().volumes) v.sources = v.hiddenIds.map(i => legacy(ctx.chat[i]));
  fire('CHAT_CHANGED');
  const oldKnows = () => sum().volumes.filter(v => !v.invalid).every(v => v.hiddenIds.every((i, n) => v.sources[n] === legacy(ctx.chat[i])));
  check(ranges() === '1-6,7-12,13-18' && oldKnows() && sum().volumes[0].prints.length === 6, '旧版指纹照常承认，并补上宽松指纹');
  for (const v of sum().volumes) v.sources = v.hiddenIds.map(i => legacy(ctx.chat[i]));
  ctx.chat.splice(2, 1); fire('MESSAGE_DELETED', ctx.chat.length);
  check(ranges() === '6-11,12-17' && oldKnows(), '旧版指纹的分卷也能跟着新楼号走 ' + ranges());
  await three(); for (const m of ctx.chat) if (m.is_user) m.name = '又改了名'; fire('CHAT_CHANGED');
  check(ranges() === '1-6,7-12,13-18' && oldKnows(), '新归档和改名后的指纹，没刷新的 1.1.4 页面也认得，不会停用整本');
  await three();
  for (const v of sum().volumes.slice(1)) { v.invalid = true; for (const i of v.hiddenIds) { ctx.chat[i].is_system = false; delete ctx.chat[i].extra.hemini_archive; } }
  fire('CHAT_CHANGED');
  check(ranges() === '1-6,7-12,13-18' && hidden().length === 18, '旧版连坐停用、原文未动的分卷自动恢复');

  // 换预设
  await three(); const mine = oai.prompts;
  oai.prompts = [{ identifier: 'main' }]; fire('OAI_PRESET_CHANGED_AFTER');
  check(!hidden().length && !extPrompts.hemini_memory_summary && sum().volumes.length === 3, '换到别的预设时放回全部原文');
  ctx.chat.push(user('别处聊的'), ai('别处回的'));
  oai.prompts = mine; fire('OAI_PRESET_CHANGED_AFTER');
  check(ranges() === '1-6,7-12,13-18' && hidden().length === 18 && !sum().suspended && extPrompts.hemini_memory_summary, '换回来自动收起，档案照旧');
  await three(); oai.prompts = [{ identifier: 'main' }]; fire('OAI_PRESET_CHANGED_AFTER');
  ctx.chat.splice(1, 8); oai.prompts = mine; fire('OAI_PRESET_CHANGED_AFTER');
  check(ranges() === '5-10' && hidden().length === 6 && !se.getBadge().leakCount, '在别的预设下删过楼，换回来仍能收好 ' + ranges());

  // 换预设后的补存要先向服务器核对。核对途中点开别的聊天，酒馆那时是空的，绝不能存。
  {
    const keep = ['fetch', 'Function'].map(k => [k, win[k]]), prior = [ctx.saveChat, ctx.getRequestHeaders, ctx.characters, ctx.chatMetadata];
    for (const leave of [false, true, 'reload']) {
      await three();
      let answerBack, saves = 0;
      const list = structuredClone(ctx.chat.map(m => ({ mes: m.mes })));
      win.Function = Function; ctx.getRequestHeaders = () => ({}); ctx.characters = [{ name: '角色', avatar: 'a.png' }];
      const oldFetch = globalThis.fetch;
      globalThis.fetch = () => new Promise(done => { answerBack = () => done({ ok: true, json: async () => list }); });
      const count = async () => { saves++; }; ctx.saveChat = count;
      oai.prompts = [{ identifier: 'main' }]; fire('OAI_PRESET_CHANGED_AFTER'); oai.prompts = mine;
      const before = saves, chat = ctx.chat, meta = ctx.chatMetadata;
      if (leave === true) { ctx.chat = []; ctx.chatMetadata = {}; }
      if (leave === 'reload') { ctx.chatMetadata = {}; chat.length = 0; }
      answerBack?.(); await new Promise(r => setTimeout(r, 5));
      check(!!answerBack && saves - before === (leave ? 0 : 1), leave ? '核对途中离开或重载聊天时不存盘，不会写成空聊天 ' + leave : '核对一致时照常补存');
      globalThis.fetch = oldFetch; ctx.chat = chat; ctx.chatMetadata = meta;
    }
    [ctx.saveChat, ctx.getRequestHeaders, ctx.characters, ctx.chatMetadata] = prior;
    for (const [k, v] of keep) v === undefined ? delete win[k] : win[k] = v;
  }

  // 群聊每说一句就换当前角色
  ready(); ctx.groupId = 'g1'; ctx.characterId = '0'; fire('CHAT_CHANGED');
  ctx.chat.push(ai('成员甲说话')); fire('MESSAGE_RECEIVED', 22, 'normal'); fire('CHARACTER_MESSAGE_RENDERED', 22, 'normal');
  ctx.characterId = undefined; answer(n => reply(n));
  await advance(1500);
  check(count === 1 && ranges() === '1-6', '群聊也会自动归档 ' + count);
  ctx.groupId = null; ctx.characterId = 5;

  // 回复格式
  const kept = async (raw, base = {}) => {
    open(); ctx.chatMetadata.hemini_summary = { version: 1, volumes: [], ledger: { inventory: '旧物品', promises: '旧约定', ...base } };
    answer(() => raw); const r = await manual(); return { ok: r.ok, msg: r.msg, text: se.album().volumes[0]?.summary, l: sum().ledger };
  };
  const q = await kept('{"volume_summary":"站长说"明天再来"，旅客离开。","ledger":{"timePlace":"站台"}}');
  check(q.ok && q.text === '站长说"明天再来"，旅客离开。' && q.l.timePlace === '站台', '台词里的英文引号不再让整卷作废');
  check((await kept('{"volume_summary":"他说"好", 然后离开","ledger":{"timePlace":"站台"}}')).text === '他说"好", 然后离开', '引号后紧跟英文逗号仍能分清');
  check((await kept('```json\n{"volume_summary":"第一行\n第二行","ledger":{"timePlace":"站台",},}\n```')).text === '第一行\n第二行', '真实换行和多余逗号可以读取');
  check(!(await kept('{"volume_summary":"写到一半')).ok && !(await kept('{"volume_summary":"完整","ledger":{"timePlace":"半')).ok, '没写完的回复仍不写入');
  const wrong = await kept('{"volume_summary":"离开","ledger":{"timePlace":"站台"，"relations":"信任"\n"inventory"："车票"}}');
  check(wrong.ok && wrong.l.timePlace === '站台' && wrong.l.relations === '信任' && wrong.l.inventory === '车票', '标点写成全角或漏了逗号，也不会串栏');
  check(!(await kept('{"volume_summary":"离开","ledger":{"timePlace":"站台”,"relations":"信任"}}')).ok, '分不清边界时拒收，不把下一栏吞进来');
  check((await kept('{"volume_summary":"弹出[系统："任务完成"]，他收起手机。","ledger":{"relations":{"站长":"信任","乘客":"怀疑"}}}')).l.relations === '站长：信任；乘客：怀疑', '面板式引号和分项账本一起出现也能读');
  const list = await kept('{"volume_summary":"离开","ledger":{"inventory":["车票","怀表"],"relations":{"站长":"信任"},"promises":""}}');
  check(list.l.inventory === '车票；怀表' && list.l.relations === '站长：信任' && list.l.promises === '旧约定', '账本写成列表或分项也收下，留空沿用旧内容');
  check((await kept('{"volume_summary":"离开","ledger":{"promises":"无"}}')).l.promises === '', '明确写“无”才清空');
  open(); answer(() => ({ choices: [{ message: { content: '' } }], content: [{ type: 'thinking', thinking: '略' }, { type: 'text', text: reply(1) }] }));
  check((await manual()).ok, '回包第一块是思考时，从后面的正文块取纪要');
  open(21, { modelMode: 'custom', customModel: '' }); answer(n => reply(n));
  check((await manual()).ok && count === 1, '另选模型留空时跟随当前对话');

  // 设置跨设备
  ctx.extensionSettings ||= {}; const save = ctx.saveSettingsDebounced; let saved = 0; ctx.saveSettingsDebounced = () => { saved++; };
  se.updateCfg({ autoEnabled: true, batchSize: 14 });
  const stale = { ...ctx.extensionSettings['hemini-summary-cfg-v1'] }; se.updateCfg({ autoEnabled: false });
  ctx.extensionSettings['hemini-summary-cfg-v1'] = { ...stale, at: 1 };
  check(!se.readCfg().autoEnabled, '没刷新的旧页面不能把关掉的开关改回去');
  se.updateCfg({ autoEnabled: true }); saved = 1;
  storage.delete('hemini-summary-cfg-v1');
  check(saved === 1 && se.readCfg().autoEnabled && se.readCfg().batchSize === 14, '清掉浏览器缓存或换设备后，自动归档设置还在');
  delete ctx.extensionSettings['hemini-summary-cfg-v1'];
  if (save) ctx.saveSettingsDebounced = save; else delete ctx.saveSettingsDebounced;
  ctx.generateRaw = oldRaw;
  se.updateCfg({ batchSize: 6, keepRecent: 4, autoEnabled: false, modelMode: 'main', customModel: '', profileId: '' });
}
