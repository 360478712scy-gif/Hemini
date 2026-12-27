// Hemini 原生请求协议。仅主动启用的语义检索可能短暂等待。缺少证据就把控制权交还酒馆。
const protocolEngine = (() => {
  const KEY = 'hemini-protocol-cfg-v1';
  const TOOL_PARTS = ['toolForms','toolContext','toolHistory','toolSession','toolCoexist','toolDirectives','forwardEffort'];
  const DEFAULT = { mode: 'full', memory: 'auto', scenes: false, clean: 'standard', isolate: true, context: true, budget: 2048, apologyRetry: false, formatRepair: true,
    ...Object.fromEntries(Object.keys(HeminiAdvanced.switches).map(k => [k, false])), retrieval: true, keepState: true, deepWorld: true, hooks: true,
    ...(HeminiToolBody ? { toolBody: true, lightRoute: true } : {}) };
  const mainTypes = new Set(['normal', 'swipe', 'regenerate', 'continue']);
  const sideTypes = new Set(['quiet', 'impersonate']);
  const kind = type => type == null || type === '' ? 'normal' : String(type);
  const ctxNow = adapter.getST;
  const diag = HeminiDiagnostics, response = HeminiResponse, adv = HeminiAdvanced;
  const semantic = createSemanticSearch();
  const ui = createProtocolUI(semantic);
  const modelUI = createModelUI(semantic, refresh);
  let stoppedTicket = -1;
  const stream = createStreamRecovery(ctxNow, t => t === active() && t.ticket === lastMainTicket && config.mode === 'full');
  let moduleST, scope, stage, current, previous, summaryRevision;
  let canRepair = false;
  let enabled = true, started = false, capture = false, serial = 0, cycle = 0, streak = 0, tick = 0;
  let lateTimer, continueTimer, refreshTimer, lastMainTicket = 0;
  let bags = new WeakMap(), links = new WeakMap(), hints = new WeakMap(), receipts = new WeakMap();
  const records = [], ledger = new Map(), variableRequests = new Map();
  // 原生宿主只换数组。有些扩展还会复制每条消息，引用全部丢失时仅认本轮已核实的一个候选。
  const awaiting = new Set();
  let cloneSlot, cloneTimer;
  function clearClone() {
    if (cloneSlot) clearTimeout(cloneTimer);
    cloneSlot = null;
  }
  let isolation = {}, skipped = 0, anchorPending = false;
  const config = readConfig();
  const retry = createApologyRetry({ ctxNow, active, refresh,
    read: () => ({ ticket: tick, enabled: enabled && !runtimeDisposed && config.mode === 'full' && config.apologyRetry }) });

  function normalize(input = {}) {
    const cfg = { ...DEFAULT, ...HeminiWords.config(input) };
    if (['auto','focus','all'].includes(input.memory)) cfg.memory = input.memory;
    if (['full', 'lite', 'off'].includes(input.mode)) cfg.mode = input.mode;
    if (['off', 'light', 'standard', 'deep'].includes(input.clean)) cfg.clean = input.clean;
    for (const key of Object.keys(DEFAULT)) if (typeof DEFAULT[key] === 'boolean' && typeof input[key] === 'boolean') cfg[key] = input[key];
    // 旧版子开关只作为运行时派生值，旧存档和方案不能单独覆盖。
    if (HeminiToolBody) for (const key of TOOL_PARTS) cfg[key] = cfg.toolBody;
    if (Number.isFinite(input.budget)) cfg.budget = clampNum(input.budget, 0, 8192, 1, 0);
    return cfg;
  }
  // 道歉自动重试从这一版起默认关闭。以前一直默认开着，所以用过旧版、又没自己关掉的人，照旧开着；头一次打开时记下来，以后就按记下的算
  // 1.0.1 没有这个功能；它和 1.1.0～1.1.3 只留下 v1 的引导记号，分不开，就看旧面板更新完留的那张条子写着从哪一版来
  function usedOld() { return ['hemini-apology-retry-v2', 'hemini-guide-seen-v2', 'hemini-guide-seen-v3', 'hemini-guide-seen-v4'].some(k => W.localStorage.getItem(k)) || /^1\.1\./.test(CAME_FROM); }
  function readConfig() {
    let saved, cfg;
    try { saved = JSON.parse(W.localStorage.getItem(KEY) || '{}') || {}; cfg = normalize(saved); }
    catch { return normalize(); }
    try {
      if (typeof saved.apologyRetry !== 'boolean') {
        cfg.apologyRetry = usedOld();
        W.localStorage.setItem(KEY, JSON.stringify({ ...saved, apologyRetry: cfg.apologyRetry }));
      }
    } catch { /* 浏览器不让保存时，沿用读到的设置。 */ }
    return cfg;
  }
  // 排版跟随本机当前聊天，不写聊天文件，也不混进可分享的预设方案。
  function routeKey(ctx) {
    const chat = ctx?.chatId ?? ctx?.getCurrentChatId?.();
    if (!chat || ctx.groupId != null) return '';
    const card = ctx.characters?.[ctx.characterId]?.avatar ?? ctx.characterId;
    return 'hemini-route-v1-' + heminiStamp(JSON.stringify([card, chat]));
  }
  function routeLayout(key) {
    if (!key) return null;
    try {
      const value = Number(W.localStorage.getItem(key));
      return Number.isInteger(value) && value >= 0 && value <= 7 ? value : 0;
    } catch { return 0; }
  }
  // 上一轮正常空回或等到超时还没出字，手动重抽同一轮时临时换一次排版。
  // 不发起请求、不改保存的排版、模型或连接。后续普通对话恢复原有缓存前缀。
  let lastLayout;
  function selectLayout(ctx, data, turn, draft, on) {
    const last=lastLayout;
    lastLayout=null;
    if (!on) return 0;
    const key=routeKey(ctx), base=routeLayout(key) || 0;
    if (!key || !turn.pg || draft.mixed || draft.ambiguous || !ctx.chat[turn.floor]?.is_user) return base;
    const connection=heminiStamp(JSON.stringify([data.custom_url, data.model, data.custom_prompt_post_processing]));
    const prior=records[1], timedOut=prior?.result?.waitTimeout==='first';
    const next=lastLayout={key,connection,base,layout:base,id:turn.report.id,stamp:turn.stamp,floor:turn.floor};
    if (last && last.id===prior?.id && prior.channel?.sent && prior.channel.layered && !prior.result?.stopped &&
        !turn.automatic && ['swipe','regenerate'].includes(turn.type) && last.key===key && last.connection===connection &&
        last.stamp===turn.stamp && last.floor===turn.floor && last.base===base &&
        (timedOut || typeof heminiErrorLog!=='undefined' && heminiErrorLog.stats?.(prior.id)?.row?.emptyStop)) {
      next.layout=last.layout%7+1;
      if (next.layout===base) next.layout=next.layout%7+1;
      const reason=timedOut ? '上次等待正文超时' : '上次接口正常结束但没有正文';
      turn.report.notes.push(reason+'，本次重抽临时使用排版 '+next.layout+'。');
    }
    return next.layout;
  }
  function changeRoute(which) {
    const ctx = ctxNow(), key = routeKey(ctx);
    if (!key || !HeminiToolBody) return;
    const restore = which === 'restore';
    if (!restore && (which !== 'next' || config.mode !== 'full' || !config.toolBody || !config.lightRoute)) return;
    const layout = restore ? 0 : routeLayout(key) % 7 + 1;
    try {
      if (restore) W.localStorage.removeItem(key);
      else W.localStorage.setItem(key, String(layout));
    } catch {
      notifyPanelToast('浏览器未能保存排版，原设置保持不变。', true);
      return;
    }
    refresh();
    notifyPanelToast(restore ? '本聊天已恢复默认排版。' : '下次分层发送将使用排版 ' + layout + '。');
  }

  function setConfig(patch) {
    if (!enabled) return;
    const next = normalize({ ...config, ...patch });
    const archiveChanged = next.mode !== config.mode || next.memory !== config.memory;
    if (next.mode !== config.mode) reset();
    else semantic.cancel('query');
    if (previous && ['worldDelta','pluginSplit','stableCache','toolBody'].some(k=>next[k]!==config[k]))
      delete previous.layers;
    Object.assign(config, next);
    if (archiveChanged) {
      semantic.cancel('build');
      try { summaryEngine.syncInjection(config); } catch { skipped++; }
    }
    if (!next.apologyRetry) retry.cancelPending();
    if (!next.reconnect) clearTimeout(continueTimer);
    try {
      // 兼容旧脚本。缺少工具模块时也不抹掉已有偏好。
      const stored = { ...next };
      if (HeminiToolBody) {
        for (const key of TOOL_PARTS) delete stored[key];
      } else {
        let prior;
        try { prior = JSON.parse(W.localStorage.getItem(KEY) || '{}'); }
        catch { /* 旧值损坏也允许重新保存。 */ }
        for (const key of ['toolBody','lightRoute',...TOOL_PARTS]) if (typeof prior?.[key] === 'boolean') stored[key] = prior[key];
      }
      W.localStorage.setItem(KEY, JSON.stringify(stored));
    }
    catch { notifyPanelToast('浏览器限制存储，本次设置只在当前页面生效。', true); }
    refresh();
    return { ...config };
  }

  function refresh() {
    if (!refreshTimer) refreshTimer = setTimeout(() => {
      refreshTimer = null;
      if (!runtimeDisposed && enabled) { notifyPanelRefresh(); ui.refresh(); }
    }, 80);
  }
  function reanchor() {
    previous = null; summaryRevision = undefined; ledger.clear(); streak = 0; cycle++;
    if (current) current.baselineExpired = true;
  }
  function clearPreview(r) {
    delete r.preview;
    if (r.context) for (const x of r.context.selected) delete x.name;
  }
  function reset(changedChat = false) {
    if (changedChat) { modelUI.close(); semantic.cancel(); }
    else semantic.cancel('query');
    HeminiScenes.clear();
    HeminiToolBody?.clear();
    retry.cancel();
    stream.clear();
    reanchor();
    clearTimeout(lateTimer); clearTimeout(continueTimer);
    current = null; stage = null; scope = null; variableRequests.clear();
    clearClone(); awaiting.clear();
    records.length = 0; isolation = {}; skipped = 0; capture = false; anchorPending = false;
    bags = new WeakMap(); links = new WeakMap(); hints = new WeakMap(); receipts = new WeakMap();
    ui.clear(); refresh();
  }
  function getEnv() {
    const ctx = ctxNow(), settings = ctx?.chatCompletionSettings;
    if (!ctx || !Array.isArray(ctx.chat) || !Array.isArray(settings?.prompts)) return null;
    if (!CORE_SIGNATURE_IDS.every(id => settings.prompts.some(p => p?.identifier === id))) return null;
    const key = JSON.stringify([ctx.chatId ?? ctx.getCurrentChatId?.(), ctx.characterId, ctx.groupId]);
    if (!scope || scope.key !== key || scope.chat !== ctx.chat) {
      if (scope) reset(true);
      scope = { key, chat: ctx.chat };
    }
    return { ctx, settings, scope };
  }
  function live() {
    if (!enabled || runtimeDisposed || config.mode === 'off') return null;
    const env = getEnv();
    if (!env && scope) reset();
    return env;
  }
  function listen(ctx, name, fn) {
    listenEvent(ctx, ctx.eventTypes?.[name], fn);
  }
  function listenEvent(ctx, event, fn, always = false) {
    const es = ctx.eventSource;
    if (!event || !es?.on || !(es.removeListener || es.off)) return;
    const safe = (...args) => {
      if (!enabled || runtimeDisposed || (!always && config.mode === 'off')) return;
      try {
        const pending = fn(...args);
        if (pending?.then) return pending.catch(() => { skipped++; });
      } catch { skipped++; }
    };
    es.on(event, safe);
    cleanupFns.push(() => { try { (es.removeListener || es.off).call(es, event, safe); } catch { } });
  }

  // 每轮绑定到酒馆实际生成的数组及消息对象。绝不从上轮全局 promptManager 按文本猜来源。
  function onStart(type, args, dry) {
    if (dry) return;
    const env = live();
    if (!env) return;
    HeminiToolBody?.retireLegacy?.(env.ctx);
    clearTimeout(continueTimer);
    const at = Date.now();
    clearClone();
    // PROMPT_READY 后 stage 可能已清空，但原请求仍在等待 SETTINGS_READY。
    for (const r of awaiting) if (r.bound || r.signal?.aborted || at - r.at > 60000) awaiting.delete(r);
    const request = { type: kind(type), automatic: !!args?.automatic_trigger, ticket: ++tick, at, signal:args?.signal };
    semantic.cancel('query');
    if (mainTypes.has(request.type)) {
      // 酒馆在插件执行完后另起一轮 normal 或 swipe。回执只归紧接着的主生成。
      const batch = env.scope.pluginBatch;
      if (batch) {
        if (batch.ticket || !['normal', 'swipe'].includes(request.type)) delete env.scope.pluginBatch;
        else batch.ticket = request.ticket;
      }
      lastMainTicket = request.ticket; stream.clear();
      try { summaryEngine.prepareArchive(env.ctx, config); } catch { skipped++; }
    }
    retry.started(request, env.ctx);
    request.exclusive = !awaiting.size && ['normal','regenerate','swipe'].includes(type);
    awaiting.add(request);
    // PROMPT_READY 没有 type。若两次生成先后起步，直到 SETTINGS_READY 才能按真实类型认领。
    // 世界书事件没有请求标识，重叠窗口内一律不借用。已出现多份同类草稿时只观察。
    // 等待期限属于各自的起点。新发言不能给失联的后台请求续期。
    const waiting = stage && stage.scope === env.scope && stage.requests.length < 8
      ? stage.requests.filter(r => !r.bound && !r.signal?.aborted && at-r.at <= 60000) : [];
    stage = { scope: env.scope, requests: [...waiting, request], readyCount: 0,
      remaining: waiting.length ? Math.min(waiting.length, stage.remaining) + 1 : 1,
      mixed: waiting.length > 0, at, worlds: waiting.length ? null : [] };
  }
  const loreOf = payload => ['characterLore','chatLore','globalLore','personaLore'].flatMap(k=>Array.isArray(payload?.[k])?payload[k]:[]);
  function onWorldLoaded(payload) {
    if (config.context && config.mode==='full') { const c=ctxNow(); AstraContext.warm(loreOf(payload), String(c?.name1||''), String(c?.name2||'')); }
    if (config.mode!=='full' || !stage || stage.mixed || stage.readyCount ||
        stage.requests.length!==1 || stage.scope!==scope || Date.now()-stage.at>60000) return;
    const req=stage.requests[0];
    if (req.automatic || req.ticket!==tick || req.ticket===stoppedTicket ||
        !['normal','regenerate','swipe'].includes(req.type)) return;
    const env=live();
    if (!env || env.scope!==stage?.scope || env.ctx.groupId!=null || env.ctx.mainApi!=='openai') return;
    if (!stage.lorePool) stage.lorePool=loreOf(payload);
    if (!config.deepWorld || stage.scanned) return;
    stage.scanned=true;
    stage.worldScan=HeminiTurnState.scan(payload);
  }
  function onWorld(entries) {
    if (!stage || stage.scope !== scope || !stage.worlds) return;
    // [] 表示未触发，null 表示无法确定。不能把无法核对的助手注入当成普通旧楼。
    stage.worlds = !stage.worlds.length && Array.isArray(entries) && entries.length <= 256 && Date.now() - stage.at <= 60000
      ? entries.slice() : null;
  }
  function flatten(pm) {
    const out = [];
    let slots = 0;
    function visit(item, depth) {
      if (!item || depth > 6 || typeof item !== 'object') return false;
      const children = Array.isArray(item) ? item : item.getCollection?.() || item.collection;
      if (Array.isArray(children)) {
        // ST 按条目原位置写入，深度注入会留下空槽。只跳过缺失的索引，不能把未知对象当成有效来源。
        slots += children.length;
        if (slots > 8192) return false;
        for (let i = 0; i < children.length; i++) {
          if (Object.hasOwn(children, i) && !visit(children[i], depth + 1)) return false;
        }
      } else if (typeof item.content === 'string' || Array.isArray(item.content) || item.tool_calls) {
        if (out.length >= 2048) return false;
        out.push(item);
      }
      return true;
    }
    return visit(pm.messages, 0) ? out : [];
  }
  function extraAnalysis() {
    try { return W.Mvu?.isDuringExtraAnalysis?.() === true; }
    catch { return false; }
  }
  function variableTaskName(m) {
    if (m.role !== 'system' || typeof m.content !== 'string') return '';
    const line = m.content.slice(m.content.lastIndexOf('\n') + 1).trim();
    return /^use `(mvu_VariableUpdate_[\w-]+)` tool to update variables\.$/.exec(line)?.[1] || '';
  }
  // 助手有时到 SETTINGS_READY 之后才填 schema。先核对 MVU 的三处注入，仅暂存任务指纹和编号。
  function rememberVariableRequest(id, mode, args) {
    if (mode !== 'generate' || typeof id !== 'string' || !id || id.length > 128 || args?.generation_id !== id ||
        !Array.isArray(args.injects) || args.injects.length !== 3 || !extraAnalysis() || !live()) return;
    const [task, open, close] = args.injects;
    if (!args.injects.every(m => m?.role === 'system' && m.position === 'in_chat' && m.should_scan === false) ||
        open.depth !== 2 || open.content !== '<past_observe>' || close.depth !== 1 || close.content !== '</past_observe>' ||
        task.depth !== 0 || typeof task.content !== 'string' || !task.content || task.content.length > 65536) return;
    if (variableRequests.size >= 16) variableRequests.delete(variableRequests.keys().next().value);
    variableRequests.set(id, { at: Date.now(), stamp: heminiStamp(task.content), length: task.content.length,
      tool: variableTaskName(task) });
  }
  function matchVariableRequest(messages) {
    if (!variableRequests.size) return;
    const start = messages.findIndex(m => m?.role === 'system' && m.content === '<past_observe>');
    if (start < 0) return;
    const end = messages.findIndex((m,i) => i > start && m?.role === 'system' && m.content === '</past_observe>');
    if (end < 0) return;
    for (const [id, req] of variableRequests) {
      if (Date.now() - req.at > 60000) continue;
      if (messages.some((m,i) => i > end && m?.role === 'system' && typeof m.content === 'string' &&
          m.content.length === req.length && heminiStamp(m.content) === req.stamp)) return id;
    }
  }
  function onPrompt(event) {
    if (!event || event.dryRun || !Array.isArray(event.chat) || !event.chat.length || event.chat.length > 2048) return;
    const env = live();
    if (!env) return;
    clearClone();
    // 变量解析和下次正文可能重叠。明确的额外任务不能消耗已经开始的正文请求。
    const extra = extraAnalysis();
    const variableId = extra ? matchVariableRequest(event.chat) : undefined;
    const pending = variableId ? null : stage;
    if (pending) {
      if (pending.scope !== env.scope || Date.now() - pending.at > 120000) return;
      pending.readyCount++;
      if (--pending.remaining === 0) stage = null;
    } else if (!extra || !config.isolate || event.chat.some(m => links.has(m))) return;
    // 酒馆助手的额外解析没有原生生成起点。只保留这一份草稿的来源，不创建主回合或借用其票号。
    const origin = pending || { helper: true, variableId, scope: env.scope, at: Date.now(), messages: event.chat.slice() };
    const draft = { ...origin, group: pending, pins: new WeakMap(), overrides: new Set(), ready: false };
    bags.set(event.chat, draft);
    let items = [];
    try {
      const pm = moduleST?.promptManager || env.ctx.promptManager;
      draft.overrides = new Set(pm?.overriddenPrompts || []);
      if (pm?.messages) items = flatten(pm);
    } catch { /* 来源不可读时仍绑定本轮，降为只观察，不借用上一轮记录。 */ }
    // ST 1.19 的 getChat 会丢弃无工具调用的空串，有些适配器则保留。
    // 以实际发包为准，仍须逐项核对角色、内容、名字与工具对象。
    if (items.length > event.chat.length) items = items.filter(it => it.content !== '' || it.tool_calls);
    const ok = items.length === event.chat.length && items.every((it, i) => {
      const m = event.chat[i];
      return m && m.role === it.role && m.content === it.content && (m.name || '') === (it.name || '') &&
        (!it.tool_calls || it.tool_calls === m.tool_calls);
    });
    draft.valid = ok && !env.settings.squash_system_messages;
    // 合并系统消息后，原有标识可能只剩首条。只认领本轮完整、独立成行的档案片段。
    if (ok && pending && !extra) {
      const plan = summaryEngine.getMemoryPlan(env.ctx);
      if (plan?.xml) {
        const matches = event.chat.filter((m, i) => {
          if (m.role !== 'system' || m.name || typeof m.content !== 'string') return false;
          if (draft.valid) return items[i].identifier === SUMMARY_EXT_KEY && m.content.trim() === plan.xml;
          const lines = '\n' + m.content.trim().replace(/\r\n/g, '\n') + '\n';
          const block = '\n' + plan.xml.replace(/\r\n/g, '\n') + '\n';
          return lines.includes(block) && lines.indexOf(block) === lines.lastIndexOf(block);
        });
        if (matches.length === 1) draft.archive = { token:plan.token, msg:matches[0], text:matches[0].content.trim() };
      }
    }
    if (env.settings.squash_system_messages && pending) {
      // 合并只可靠地保留第一条的标识。分别核验篇幅和开场，不解锁重排、工具或后台隔离。
      draft.mergedWords = HeminiWords.captureMerged(event.chat, ok ? items : []);
      const first = event.chat.find(m => m?.role !== 'system');
      if (first?.role === 'assistant' && typeof first.content === 'string' && first.content.length >= 4096)
        draft.mergedPage = { msg:first, text:first.content };
    }
    const req = pending?.requests[0];
    if (!extra && draft.valid && !draft.mixed && req?.exclusive && !req.automatic && req.ticket === tick &&
        env.ctx.groupId == null && env.ctx.mainApi === 'openai' && env.settings.chat_completion_source &&
        config.mode === 'full' && config.toolBody &&
        new Set(event.chat).size === event.chat.length && event.chat.every(plainMessage)) {
      cloneSlot = { draft, source: env.settings.chat_completion_source, originals: event.chat.slice(), names: event.chat.map(m => m.name) };
      cloneTimer = setTimeout(clearClone, 60000);
    }
    for (const [i, msg] of event.chat.entries()) {
      if (!msg || typeof msg !== 'object') continue;
      links.set(msg, draft);
      if (draft.valid) draft.pins.set(msg, { id: items[i].identifier || '', role: msg.role, text: msg.content,
        parts: Array.isArray(msg.content) ? msg.content.map(p => p?.type === 'text' ? p.text : p) : null });
    }
  }
  function onAfter(data, dry) {
    if (dry || !Array.isArray(data?.prompt)) return;
    const draft = bags.get(data.prompt);
    if (cloneSlot && (draft !== cloneSlot.draft || draft.ready || data.prompt.length !== cloneSlot.originals.length ||
        cloneSlot.originals.some((m,i) => data.prompt[i] !== m))) clearClone();
    if (!draft || draft.scope !== scope || draft.used) return;
    draft.ready = true;
    draft.packets = hints.get(data.prompt) || [];
    hints.delete(data.prompt);
  }

  // 卡片适配器在 PROMPT_READY 或 GENERATE_AFTER_DATA 传数组引用。只接受当前轮次的显式资料。
  function offerContext(prompt, packet) {
    try {
      if (!enabled || runtimeDisposed || config.mode !== 'full' || !Array.isArray(prompt) || !prompt.length ||
        packet?.schema !== 1 || typeof packet.source !== 'string' || !/^[\w.\-\u3400-\u9fff]{1,72}$/u.test(packet.source)) return false;
      const draft = bags.get(prompt);
      if (draft?.used || (draft && draft.scope !== scope)) return false;
      const packets = draft?.packets || hints.get(prompt) || [];
      if (packets.length >= 8) return false;
      packets.push(packet);
      if (!draft?.packets) hints.set(prompt, packets);
      return true;
    } catch { return false; }
  }
  // 仅比较宿主生成的纯文本行。保留姓名、顺序、角色、完整字符串；遇到额外字段交还原路径。
  function plainMessage(m) {
    return m && typeof m === 'object' && ['user','assistant','system'].includes(m.role) && typeof m.content === 'string' &&
      (!('name' in m) || typeof m.name === 'string') && Object.hasOwn(m,'role') && Object.hasOwn(m,'content') &&
      Reflect.ownKeys(m).every(k => k === 'role' || k === 'content' || k === 'name');
  }
  function matchClone(slot, data, env) {
    const { draft, originals, names } = slot, req = draft.requests[0], messages = data.messages;
    if (!draft.ready || draft.used || draft.scope !== env.scope || req.type !== data.type || req.ticket !== tick ||
        env.settings.squash_system_messages ||
        req.ticket === stoppedTicket || req.signal?.aborted || Date.now() - req.at > 60000 || extraAnalysis() ||
        config.mode !== 'full' || !config.toolBody || env.ctx.mainApi !== 'openai' || env.ctx.groupId != null ||
        slot.source !== env.settings.chat_completion_source || slot.source !== data.chat_completion_source ||
        !HeminiToolBody.canJoin(data) || data.toolConfig != null || data.tool_config != null ||
        data.parallel_tool_calls != null || adv.hasFormat({...data,tools:null,tool_choice:null}) || data.n > 1 || data.request_images || data.enable_web_search ||
        messages.length !== originals.length || new Set(messages).size !== messages.length) return null;
    for (const [i, msg] of messages.entries()) {
      const src = originals[i], pin = draft.pins.get(src);
      if (!pin || Object.hasOwn(src,'name') !== Object.hasOwn(msg,'name') || links.get(src) !== draft || !plainMessage(msg) || !plainMessage(src) ||
          msg.role !== pin.role || msg.content !== pin.text || msg.name !== names[i] ||
          src.role !== pin.role || src.content !== pin.text || src.name !== names[i]) return null;
    }
    for (const [i, msg] of messages.entries()) draft.pins.set(msg, draft.pins.get(originals[i]));
    return draft;
  }
  function bind(messages, env, type, helper, slot, data) {
    let draft = null;
    for (const msg of messages) {
      const candidate = links.get(msg);
      if (!candidate) continue;
      if (draft && candidate !== draft) return null;
      draft = candidate;
    }
    if (!draft && slot) draft = matchClone(slot, data, env);
    if (!draft || !draft.ready || draft.used || draft.scope !== env.scope) return null;
    if (draft.helper) {
      if (draft !== helper || !draft.valid || Date.now() - draft.at > 60000 || messages.length !== draft.messages.length ||
          !messages.every((m,i) => m === draft.messages[i] && m.role === draft.pins.get(m)?.role &&
            m.content === draft.pins.get(m)?.text && typeof m.content === 'string')) return null;
      draft.used = true;
      return draft;
    }
    const matches = draft.requests.filter(r => r.type === type);
    const request = matches.findLast(r => !r.bound);
    if (!request || request.signal?.aborted) return null;
    request.bound = true;
    awaiting.delete(request);
    draft.ticket = request.ticket;
    draft.automatic = request.automatic;
    draft.ambiguous = matches.length > 1 && draft.group.readyCount > 1;
    // 只有一份草稿时，先前同类起点没有产生发包。认领最新一轮，不继承旧世界书。
    // 若已看到多份同类草稿，无法判断它们的先后，保留原请求。
    if (matches.length > 1 && !draft.ambiguous) {
      const stale = matches.filter(r => !r.bound);
      for (const r of stale) r.bound = true;
      draft.mixed = draft.requests.some(r => r.type !== type);
      if (stage === draft.group) {
        stage.remaining -= stale.length;
        if (stage.remaining <= 0) stage = null;
      }
    }
    // SETTINGS_READY 给出真实类型。只有一份主请求时，旁边的 quiet / impersonate
    // 不妨碍认领正文。无请求编号的世界书仍保持原位，不挪用后台资料。
    if (draft.mixed && mainTypes.has(type) && !draft.ambiguous && request.ticket === lastMainTicket &&
        draft.requests.every(r => r.type === type || sideTypes.has(r.type))) {
      draft.sideOverlap = true;
      draft.mixed = false;
    }
    draft.used = true;
    return draft;
  }
  function materialize(messages, draft) {
    return messages.map(msg => {
      const pin = draft.pins.get(msg);
      const known = pin && msg.role === pin.role && msg.content === pin.text && (!pin.parts ||
        (pin.parts.length === msg.content.length && pin.parts.every((t, i) => {
          const p = msg.content[i];
          return (p?.type === 'text' ? p.text : p) === t;
        })));
      const a = draft.archive;
      const archive = a && msg === a.msg && msg.role === 'system' && !msg.name &&
        typeof msg.content === 'string' && msg.content.trim() === a.text ? a.token : null;
      return { msg, id: known ? pin.id : '', archive };
    });
  }

  // 变量工具可以挂在普通聊天上。只凭工具名或 required 都不能把主对话当成变量任务。
  function isMvuTask(data, helper = false) {
    const schema = data.json_schema?.name || data.response_format?.json_schema?.name;
    if (/^mvu_json_patch$/i.test(schema || '')) return true;
    if (typeof data.model === 'string' && /^mvu-pi-prompt-capture:\S+$/.test(data.model)) return true;
    // 助手先注册 auto，MVU 在稍后的监听中设 required。普通生成不能凭 auto 进入后台。
    if (data.tool_choice !== 'required' && !(helper && data.tool_choice === 'auto')) return false;
    if (!Array.isArray(data.tools) || data.tools.length !== 1) return false;
    const tool = data.tools[0], fn = tool?.function;
    if (tool?.type !== 'function' || typeof fn?.name !== 'string' ||
        !/^mvu_VariableUpdate_[\w-]+$/.test(fn.name) || fn.parameters?.properties?.delta?.type !== 'string') return false;
    // MVU 额外解析在系统任务末尾写入本次实例的工具名，用户发言、历史示例均不作依据。
    return data.messages.some(m => variableTaskName(m) === fn.name);
  }

  function route(data, type) {
    if (sideTypes.has(type)) return type;
    if (!mainTypes.has(type)) return 'other';
    // 工具列表只表示可调用的能力。MVU 也会在普通剧情回合注册变量工具。
    if (isMvuTask(data)) return 'mvu';
    if (data.messages.some(m => m?.role === 'system' && typeof m.content === 'string' &&
        /^\s*(?:<!--\s*)?mvu-pi-prompt-capture:/i.test(m.content))) return 'mvu';
    return '';
  }

  function isVariableHelper(draft, data) {
    if (!config.isolate || !extraAnalysis()) return false;
    const req = variableRequests.get(draft.variableId);
    if (draft.variableId && !req) return false;
    if (isMvuTask(data, true)) return true;
    // 聊天与格式化解析不会声明函数。只有可核对的助手任务才允许走无工具路径。
    return !!req && !req.tool && (data.tools == null || Array.isArray(data.tools) && !data.tools.length) &&
      (data.tool_choice == null || ['none','auto'].includes(data.tool_choice)) && !data.response_format && !data.json_schema;
  }

  function lastUser(chat, end = chat.length) {
    for (let i = end - 1; i >= 0; --i) if (chat[i]?.is_user && !chat[i]?.is_system) return i;
    return -1;
  }
  const userStamp = m => heminiStamp(typeof m?.mes === 'string' ? m.mes : '');
  function stateOf(rows) {
    return rows.some(r => !r.owner && !['user', 'tool'].includes(r.msg.role) &&
      (r.msg.tool_calls || /^(?:EJS 模板|数据库|柏宝书|变量或状态|动态宏)$/.test(AstraContext.sourceTag(r.id, r.msg.content))));
  }

  function restrictedTurn(ctx, rows, data, type, allowMerged = false) {
    return !!(ctx.groupId || type === 'continue' || adv.hasFormat(data) || data.n > 1 ||
      data.request_images || rows.some(r => r.msg.role === 'tool' || r.msg.tool_calls) ||
      rows.at(-1)?.msg.role === 'assistant' || (!allowMerged && ctx.chatCompletionSettings.squash_system_messages));
  }
  function recentOf(chat, floor) {
    const recent=[];
    for (let i=Math.max(0,floor-4);i<floor;i++) {
      const m=chat[i];
      if (m && !m.is_system && !response.failedHistory(chat,i)) {
        const raw=String(m.mes || '');
        const text=m.is_user ? raw : (summaryEngine.storyText?.(raw) ?? raw);
        if (text) recent.push(text.slice(-1200));
      }
    }
    return recent.join('\n');
  }
  function enrich(rows, draft, env, report, data, floor, prior) {
    const { ctx, settings } = env;
    const format = adv.hasFormat(data);
    const restricted = restrictedTurn(ctx, rows, data, report.type);
    const full = config.mode === 'full' && !restricted;
    const declared = full && config.context && !draft.packets?.length ? AstraContext.fromCard(ctx) : null;
    const packets = declared ? [declared] : draft.packets || [];
    const stateful = stateOf(rows) || packets.some(p => p.stateful === true);
    const allowState = full && config.context && packets.length === 1 && packets[0].stateSnapshot === true &&
      rows.some(r => r.msg.role === 'system' && r.msg.content === packets[0].stateText &&
        typeof r.msg.content === 'string' && r.msg.content.length > 0);

    if (restricted) report.notes.push('群聊、续写、工具、预填或格式限制，本轮保留原消息顺序。');
    if (stateful) report.notes.push('检测到动态卡或插件，保留原生注入位置。');
    // 酒馆给深度注入也分配 chatHistory-N，组包后没有 injected 标志。
    // 混有助手角色注入时，仅按聊天原文核对旧网页面板，不能按编号猜测来源。
    const ambiguous = !draft.worlds || settings.prompts.some(p => p?.role === 'assistant' && +p.injection_position === 1 && p.content) ||
      Object.values(ctx.extensionPrompts || {}).some(p => p && +p.position === 1 && +p.role === 2 && p.value) ||
      draft.worlds.some(w => w && +w.position === 4 && +w.role === 2);
    if (ambiguous && config.clean !== 'off') report.notes.push('助手消息可能混有深度资料，仅精简与历史记录相符的旧面板。');
    const allowHistory = !format && HeminiHistory.clean(rows, config, settings, report, allowState, ctx.extensionSettings, draft, ambiguous ? ctx : null);
    if (!full) return { rows, restricted: true };

    const slot = list => list.findLastIndex(r => diag.isHistory(r) && ['user', 'assistant'].includes(r.msg.role)) + 1;
    const index = slot(rows);
    let schema;
    if (config.structured && packets.length) schema = adv.schema(data, packets, report);
    if (!index) return { rows, schema, restricted: true };
    if (config.hooks) {
      const targets = rows.filter(r => r.owner === 'hemini_slate_cot');
      if (targets.length === 1) {
        const steps = AstraContext.thinking(rows.filter(r => r.msg.role === 'system' &&
          ['charDescription', 'charPersonality', 'scenario', 'worldInfoBefore', 'worldInfoAfter'].includes(r.id))
          .map(r => r.msg.content));
        if (steps.length) {
          const dest = targets[0];
          dest.msg = { ...dest.msg, content: [dest.msg.content, ...steps.map(s => s.line)].join('\n') };
          report.hooks = steps.map(s => s.order);
        }
      }
    }
    const fixedLayout=config.world || config.depth || config.worldDelta || config.pluginSplit;
    if (config.prefix && fixedLayout)
      report.notes.push('已启用资料分流或深度调整，固定规则保留原位，避免开头随条目触发来回变化。');
    if (config.prefix && !fixedLayout && !stateful && !ambiguous && !draft.mixed && !draft.automatic && !draft.worlds.length &&
        !packets.length && !schema && !report.hooks.length)
      rows = adv.prefix(rows, data, report);
    if (config.scenes && allowHistory && !stateful && !draft.mixed && !draft.automatic && !packets.length &&
        floor > 1 && !ctx.chat.some(m => m?.variables || m?.extra?.variables)) {
      const scenes = HeminiScenes.condense(rows, config, settings, data);
      if (scenes) report.scenes = scenes;
    }
    const addCards = config.context && packets.length && config.budget > 0;
    const refs = addCards ? HeminiLayers.references(rows,ctx,draft.worlds) : null;
    let layers, pluginTail = [];
    if ((config.worldDelta || config.pluginSplit || config.stableCache) &&
        !ambiguous && !stateful && !schema && !draft.mixed && !draft.automatic && !data.enable_web_search &&
        !data.custom_prompt_post_processing && data.toolConfig==null && data.tool_config==null && data.parallel_tool_calls==null) {
      try {
        layers = HeminiLayers.begin(rows, config, ctx, data, report, prior);
        if (layers && config.pluginSplit) {
          const plugin = layers.extract(rows);
          rows = plugin.rows; pluginTail = plugin.tail;
        }
      } catch { layers = null; report.notes.push('无法核对资料来源，保留原有整理方式。'); }
    }
    let insert = report.prefixed || pluginTail.length ? slot(rows) : index;
    if (!stateful && draft.worlds && (config.world || config.depth || layers?.group)) {
      const moved = adv.relocate(rows, draft.worlds, config, report, layers?.group);
      rows = moved.rows;
      insert = slot(rows);
      rows.splice(insert, 0, ...moved.tail.map(r => ({ ...r, tail: true })));
      insert += moved.tail.length;
    }
    if (pluginTail.length) {
      rows.splice(insert, 0, ...pluginTail);
      insert += pluginTail.length;
    }
    const addMemory = HeminiMemory.limitsFor(config) && summaryEngine.hasArchive();
    // draft.worlds 是空的（null）表示这一轮弄不清酒馆用了哪几条：不补，免得把已经在的又塞一遍
    const addWorldRecall = config.context && config.budget > 0 && !stateful && !!draft.worlds && Array.isArray(draft.lorePool) && draft.lorePool.length > 0;
    if (addCards || addMemory || addWorldRecall) {
      const chat = ctx.chat;
      const input = floor >= 0 ? chat[floor].mes : '';
      const recent = recentOf(chat, floor);
      // 所有追加资料共享同一份可用额度。先分配本轮事实，发送时则把历史放在当前事实之前。
      const { existing, budget, free, overhead } = AstraContext.room(rows, Number(settings.openai_max_context), data, config.budget);
      let available = free, cardText, separated;
      if (addCards) {
        const hints = config.retrieval ? packets.flatMap(p => Array.isArray(p.rankHints) ? p.rankHints.slice(0, 64) : []) : [];
        for (const text of refs.parts) existing.add(text);
        const plan = AstraContext.plan(packets, { input, recent, existing, bundles:refs.bundles, hints, budget, ranked: draft.ranked });
        report.context = { stats: plan.stats, selected: plan.cards.map(c => ({
          level: c.level, type: c.type, cost: c.cost, reasons: c.reasons,
          ...(capture ? { name: diag.safeText(c.name) } : {}) })) };
        if (plan.stats.limited) report.notes.push('本轮最多检查 512 条候选资料。');
        if (plan.stats.clipped) report.notes.push('有必要资料超出本轮预算。已跳过超额内容，原对话照常发送。');
        if (plan.content && !existing.has(plan.content)) {
          cardText = plan.content;
          separated = layers?.cards(plan, available, overhead, budget);
          available = Math.max(0, available - (separated?.cost ?? (AstraContext.cost(cardText) + overhead)));
          for (const group of separated?.groups || []) existing.add(group.msg.content);
          existing.add(cardText);
          for (const card of plan.cards) existing.add(card.text);
        }
      }
      if (addMemory) {
        // 开场表单和单独传递世界书需要保留原有的 2048 余量。新召回不能把配对挤掉。
        if (config.toolBody && data.stream && data.chat_completion_source === 'custom' &&
            !!heminiPgBaseModel(data.model) && (config.toolContext ||
              (config.toolForms || config.toolSession) && HeminiSession.supported(data.model)) && rows.some(r => r.world)) available = Math.max(0, available - 2048);
        const recall = summaryEngine.recall(ctx, rows, { input, recent, available, existing, cfg: config, ranked: draft.ranked });
        if (recall) {
          report.memory = recall.stats;
          if (recall.content && !existing.has(recall.content)) {
            rows.splice(insert++, 0, { id: '@recall', tail: true, msg: { role: 'system', content: recall.content } });
            existing.add(recall.content);
            available = Math.max(0,available - recall.stats.used - overhead);
          }
        }
      }
      if (separated) rows.splice(insert, 0, ...separated.groups);
      else if (cardText) rows.splice(insert, 0, { id: '@card', tail: true, msg: { role: 'system', content: cardText } });
      if (addWorldRecall && available > 128) {
        const wbPlan = AstraContext.fromWorldBook(draft.lorePool, draft.worlds, {
          input, recent, existing, budget: Math.min(config.budget, available), limit: 3,
          userName: String(ctx.name1 || ''), charName: String(ctx.name2 || ''),
          who: String(ctx.characters?.[ctx.characterId]?.avatar || '').replace(/\.[^.]*$/, ''),
        });
        report.worldRecall = wbPlan.stats;
        if (wbPlan.content && !existing.has(wbPlan.content)) {
          rows.splice(insert++, 0, { id: '@astra_wb', tail: true, msg: { role: 'system', content: wbPlan.content } });
          existing.add(wbPlan.content);
        }
      }
    }
    if (config.echoRadar && !draft.mixed && !draft.automatic && typeof HeminiEchoRadar !== 'undefined') {
      const radar = HeminiEchoRadar.analyze(rows, { ctx, floor, worlds: draft.worlds });
      if (radar?.content) {
        report.echoRadar = radar.stats;
        rows.splice(insert++, 0, { id: '@echo_radar', tail: true, msg: { role: 'system', content: radar.content } });
      }
    }
    // 区分动态卡与一次性插件供稿。只有前者可能在 PG 返回纯提示、状态未变化时重新按原生候选生成。
    const stateOnly = stateful && !schema && !packets.length;
    // 这里的来源编号已在清理前核对。只把本轮准备发出的副本交给实验功能。
    if ((config.toolHistory || config.toolSession) && config.toolBody && !ambiguous && !schema && !draft.mixed && !draft.ambiguous)
      draft.pairRows = rows;
    return { rows, schema, stateOnly, layers, restricted: stateful || !!schema || !!draft.packets?.length, staticCard: !!declared };
  }
  function commit(data, rows, schema) {
    const messages = rows.map(r => r.msg);
    const changed = messages.length !== data.messages.length || messages.some((m, i) => m !== data.messages[i]);
    if (!messages.length || !changed && !schema) return;
    // 先完成所有计算和可写性检查，最后一次性提交草稿。绝不改写宿主原始消息对象。
    const desc = Object.getOwnPropertyDescriptor(data, 'messages');
    if (changed && !desc?.writable || schema && (!Object.isExtensible(data) || 'json_schema' in data)) return false;
    if (schema) data.json_schema = schema;
    try { if (changed) data.messages = messages; }
    catch (e) { if (schema) delete data.json_schema; throw e; }
  }

  // 流式、入楼与结束事件没有请求编号。只有认领新主请求后才解除旧归属。
  function detachMain() {
    const baseline = { previous, streak };
    stream.clearWait(current);
    if (current && !current.result.ended && !current.result.received && !current.result.stopped)
      current.result.classification = 'superseded';
    clearTimeout(lateTimer); clearTimeout(continueTimer);
    if (records.length) clearPreview(records[0]);
    current = null; previous = null; streak = 0;
    refresh();
    return baseline;
  }
  function onSettingsReady(data) {
    if (!Array.isArray(data?.messages) || receipts.has(data)) return;
    const env = live();
    if (!env) return;
    const slot = cloneSlot;
    clearClone();
    const time = Date.now(), type = kind(data.type);
    const unmatched = () => {
      // 外部扩展可直接发 SETTINGS_READY。既无起点又无有效归属的包不能终止主回合。
      if (!data.type || !mainTypes.has(type) || (current && lastMainTicket <= current.ticket)) return;
      detachMain(); skipped++;
    };
    if (!data.messages.length || !data.messages.every(m => m && typeof m === 'object')) {
      unmatched();
      return;
    }
    const first = links.get(data.messages[0]);
    const helper = first?.helper ? first : null;
    if (helper && (type !== 'normal' || !isVariableHelper(helper, data))) return;
    const background = helper ? 'mvu' : route(data, type);
    let draft = data.messages.length<=2048 && bind(data.messages, env, type, helper, background ? null : slot, data);
    if (helper && !draft) return;
    if (background && background !== 'other') isolation[background] = (isolation[background] || 0) + 1;
    if (background) {
      if (draft && background!=='other') return processSettings(data,env,type,time,draft,background);
      return;
    }
    // 有的插件复制或重建整份消息。只有本轮主生成起点可以补认，后台任务不能占用它。
    const ticket=draft?.ticket ?? [...awaiting].find(r=>r.ticket===lastMainTicket &&
      r.type===type && !r.bound && !r.signal?.aborted &&
      (data.type || (data.messages.some(m=>links.get(m)?.requests?.includes(r)) ||
        (r.signal && r.signal===env.ctx.streamingProcessor?.abortController?.signal))))?.ticket;
    const main=ticket && ticket!==stoppedTicket && mainTypes.has(type) && config.mode==='full' &&
      config.toolBody && HeminiToolBody;
    if (!draft && !main) { unmatched(); return; }
    const processor=env.ctx.streamingProcessor;
    const complete=()=>{
      if (!main || receipts.get(data)?.report.channel?.path==='pending' || scope!==env.scope ||
          stoppedTicket===ticket || runtimeDisposed || !enabled || !config.toolBody || config.mode!=='full' ||
          (data.stream && (ctxNow()?.streamingProcessor!==processor || processor?.abortController?.signal?.aborted)) ||
          route(data,kind(data.type))) return;
      // 检索期间消息被改写、原件只读、没有条目标识等情况，仅对最终请求副本补工具。
      const ctx=env.ctx, t=receipts.get(data) || {type,ticket,scope:env.scope,at:time,automatic:true,
        floor:lastUser(ctx.chat),result:response.outcome(),report:{type,mode:'full',trusted:false,notes:[]}};
      HeminiToolBody.configure(ctx,data,t,{mixed:true},{...config,requireBody:true},{},stream.clearWait);
      receipts.set(data,t);
      for (const r of awaiting) if (r.ticket===ticket) { r.bound=true; awaiting.delete(r); }
    };
    if (!draft) {
      for (const r of awaiting) if (r.ticket===ticket) { r.bound=true; awaiting.delete(r); }
      // 保留本轮诊断，但不让重建的消息参与历史清理、条目移动和状态更新。
      draft={ticket, pins:new WeakMap(), overrides:new Set(), packets:[], valid:false, mixed:true, rebuilt:true, automatic:true};
    }
    let work;
    try { work=processSettings(data,env,type,time,draft,background); }
    finally { if (!work?.then) complete(); }
    if (work?.then) return work.finally(complete);
    return work;
  }
  function processSettings(data,env,type,time,draft,background) {
    const baseline = background ? null : detachMain();
    const { settings, ctx } = env;
    let rows = materialize(data.messages, draft);
    const map = adapter.readPromptMapFromOai(settings, ctx.characterId);
    const known = adv.catalog(settings, map, String(ctx.name1 || ''), draft.overrides);
    adv.identify(rows, known);
    const trusted = !draft.ambiguous && draft.valid && rows.some(r => r.owner || diag.isHistory(r));
    if (background) {
      if (trusted && config.isolate) {
        const filtered = rows.filter(r => !r.owner);
        if (filtered.some(r => r.msg.role !== 'tool' && (r.msg.content || r.msg.tool_calls)) &&
          commit(data, filtered) !== false) isolation.stripped = (isolation.stripped || 0) + rows.length - filtered.length;
      }
      refresh(); return;
    }

    if (!draft.ambiguous && !draft.mixed && settings.squash_system_messages && draft.mergedWords)
      HeminiWords.identifyMerged(rows, draft.mergedWords, known);
    const chat = ctx.chat, floor = lastUser(chat);
    const at = rows.findLastIndex(r => r.msg.role !== 'system'), wi = ctx.extensionPrompts?.customDepthWI_0_1;
    if (wi?.role === 1 && wi.position === 1 && wi.depth === 0 && typeof wi.value === 'string' && wi.value.trim() &&
        rows[at]?.msg.role === 'user' && rows[at - 1]?.msg.role === 'user' && rows[at - 1].msg.content === chat[floor]?.mes &&
        draft.pins.get(rows[at].msg)?.text?.trim?.() === wi.value.trim()) rows[at].world = true;
    // 工具和合并消息只限制重排。能核对本轮原档案和玩家消息时，仍可在本地补充摘录。
    const last = rows[at]?.msg, sentText = Array.isArray(last?.content)
      ? last.content.filter(p=>p?.type==='text').map(p=>p.text).join('') : last?.content;
    const mergedMemory = (settings.squash_system_messages || trusted && restrictedTurn(ctx,rows,data,type)) &&
      !draft.ambiguous && !draft.mixed && !draft.automatic && draft.ticket === tick && floor >= 0 &&
      last?.role === 'user' && typeof sentText==='string' && sentText.trim()===chat[floor]?.mes?.trim?.() &&
      type!=='continue' && !data.json_schema && !data.response_format && !data.responseSchema && !data.responseMimeType &&
      rows.some(r=>r.archive) && !!summaryEngine.getMemoryPlan(ctx,rows);
    const finish = () => finishMain({ env, data, draft, baseline, rows, map, known, time, type, trusted, floor, mergedMemory });
    const model = semantic.state();
    const processor = ctx.streamingProcessor;
    const aborted = () => processor?.abortController?.signal?.aborted || processor?.isStopped || processor?.isFinished;
    // 空工具列表和默认选择没有占用检索。只对检索判断归一化，不改写实际请求。
    const initialChoice = data.tool_choice;
    const retrievalData = () => (!data.tools || (Array.isArray(data.tools) && !data.tools.length)) &&
      (data.tool_choice == null || data.tool_choice === 'auto') ? {...data,tools:null,tool_choice:null} : data;
    const taken = () => adv.hasFormat(retrievalData()) ||
      data.toolConfig != null || data.tool_config != null || data.parallel_tool_calls != null;
    if ((!trusted && !mergedMemory) || (!model.embed && !model.rank) || config.mode !== 'full' || floor < 0 || draft.mixed ||
        draft.automatic || draft.ticket !== tick || taken() || aborted() || restrictedTurn(ctx, rows, retrievalData(), type, mergedMemory) ||
        rows.some(r => typeof r.msg.content !== 'string')) return finish();
    const pool = summaryEngine.getMemoryPlan(ctx, rows)?.pool || [];
    const packets = trusted && model.cards && config.context && config.budget ? (draft.packets?.length ?
      draft.packets : [AstraContext.fromCard(ctx)].filter(Boolean)) : [];
    if (!pool.length && !packets.length) return finish();
    const player = chat[floor], input = player.mes, recent = recentOf(chat, floor), before = cycle;
    const messageId = processor?.messageId;
    // 仅取当前已发送的玩家原话。深度为零的世界书也可能是最后一条 user。
    const sent = mergedMemory ? rows[at].msg.content : rows.findLast(r => !r.world && diag.isHistory(r) && r.msg.role === 'user')?.msg.content;
    if (typeof input !== 'string' || !input.trim() || sent?.trim() !== input.trim()) return finish();
    const messages = data.messages, request = messages.map(m => ({ m, role: m.role, text: m.content, name: m.name }));
    const { model: provider, stream: streaming, chat_completion_source: source } = data;
    const signal = processor?.abortController?.signal;
    const stop = () => { if (tick === draft.ticket) semantic.cancel('query'); };
    signal?.addEventListener?.('abort', stop, { once: true });
    // 检索超时仍走原流程。停止、换流、切聊或其他插件接管请求后不再提交旧草稿。
    return semantic.search({ input, recent, pool, packets }).catch(() => null).then(result => {
      const now = live();
      if (before !== cycle || draft.ticket !== tick || draft.ticket === stoppedTicket || now?.scope !== env.scope ||
          now.ctx.streamingProcessor !== processor || processor?.abortController?.signal !== signal ||
          processor?.messageId !== messageId || signal?.aborted || aborted() || taken() || data.tool_choice !== initialChoice ||
          data.model !== provider || data.stream !== streaming || data.chat_completion_source !== source ||
          kind(data.type) !== type || restrictedTurn(now.ctx, rows, retrievalData(), type, mergedMemory) ||
          chat[floor] !== player || player.mes !== input || lastUser(chat) !== floor ||
          data.messages !== messages || messages.length !== request.length ||
          request.some(({ m, role, text, name }, i) => m !== messages[i] || role !== m.role || text !== m.content || name !== m.name)) return;
      draft.ranked = result?.picked;
      draft.semantic = result?.stats;
      return finish();
    }).finally(() => signal?.removeEventListener?.('abort', stop));
  }

  // 关掉选项时，别的条目里顺带提到的“选项”也不发，免得模型照着写。只改这一次发出去的，存着的条目不动
  const OPTION_WORDS = [[' → <options>选项 → ', ' → '], ['、选项与卡片变量/状态块）', '与卡片变量/状态块）'], ['、<options>、变量与状态栏', '、变量与状态栏'], ['提及标签只写英文名如 options）', '提及标签只写英文名）'],
    ['（在引导选项与角色卡末尾结算标签之前）', '（在角色卡末尾结算标签之前）'], [' → <options> → 卡片末尾变量/状态栏', ' → 卡片末尾变量/状态栏'], ['<clock>、<options> 顺次共存，正文与 <options> 结束后', '<clock> 顺次共存，正文结束后'],
    [/2\. 行动选项（若开 <options>）：[^\n]*\n3\. /, '2. ']];
  function hushOptions(rows, map) {
    if (map.addon_guided_options === true) return;
    for (const r of rows) {
      const was = r.msg.content; if (!r.owner || typeof was !== 'string' || !was.includes('选项') && !was.includes('options')) continue;
      const now = OPTION_WORDS.reduce((t, [a, b]) => t.replace(a, b), was); if (now !== was) r.msg = { ...r.msg, content: now };
    }
  }

  function finishMain({ env, data, draft, baseline, rows, map, known, time, type, trusted, floor, mergedMemory }) {
    const { ctx } = env, chat = ctx.chat;
    const report = { id: ++serial, type, floor, notes: [], cleaned: 0, saved: 0, moved: 0, hooks: [],
      result: response.outcome(), trusted, mode: config.mode };
    if (draft.semantic) report.semantic = draft.semantic;
    if (config.deepWorld && draft.scanned && !draft.worldScan && !draft.mixed)
      report.notes.push('本轮没有扩展扫描。已有深度、酒馆自动扩搜或条目条件优先。');
    if (draft.worldScan && !draft.mixed) {
      report.worldScan = draft.worldScan;
      const {count,from,depth,delegated} = draft.worldScan;
      if (delegated) report.notes.push(delegated+' 条世界书候选含独立深度、条件、宏或特殊位置，沿用酒馆原扫描规则。');
      if (count) report.notes.push(count+' 条世界书候选从回看 '+from+' 楼扩大到 '+depth+' 楼。实际触发和取舍由酒馆决定。');
    }
    const revision = summaryEngine.getRevision?.() || '';
    if (summaryRevision != null && revision !== summaryRevision) {
      reanchor(); baseline.previous = null; report.notes.push('剧情档案已更新，重新建立比较基线。');
    }
    summaryRevision = revision;
    if (draft.rebuilt) report.notes.push('使用最终生成的消息，原有顺序和附件保持不变。');
    else if (draft.mixed || draft.sideOverlap) report.notes.push(draft.ambiguous ? '同类请求同时开始，本轮只观察。' : '多轮同时开始，世界书留在原位。');
    const merged = !trusted && rows.some(r => r.wordPart);
    if ((trusted || merged) && !draft.mixed && HeminiWords.acceptsText(data))
      HeminiWords.apply(rows, config, report, AstraContext.outputLimit(data), known);
    if (!draft.mixed) hushOptions(rows, map);
    const plan = trusted ? enrich(rows, draft, env, report, data, floor, baseline.previous) : { rows, restricted: true };
    // 有插件工具或酒馆已合并系统消息时，工具和资料原样保留。只核对旧回复，不参与重排。
    if ((!trusted || adv.hasFormat(data)) && !draft.mixed && !draft.ambiguous && config.mode==='full' &&
        mainTypes.has(type) && !data.json_schema && !data.response_format && !data.responseSchema && !data.responseMimeType)
      HeminiHistory.clean(rows,config,env.settings,report,false,ctx.extensionSettings,draft,ctx);
    if (mergedMemory && config.mode === 'full' && !report.memory) {
      const measured = rows.map(r=>r.msg.tool_calls ?
        {msg:{role:r.msg.role,content:(r.msg.content || '') + JSON.stringify(r.msg.tool_calls)}} : r);
      const room = AstraContext.room(measured, Number(env.settings.openai_max_context), data, config.budget);
      const existing=room.existing, free=Math.max(0,room.free-(data.tools ? AstraContext.cost(JSON.stringify(data.tools)) : 0));
      const recall = summaryEngine.recall(ctx, rows, { input:chat[floor].mes, recent:recentOf(chat, floor),
        available:free, existing, cfg:config, ranked:draft.ranked });
      if (recall) report.memory = recall.stats;
      if (recall?.content && !existing.has(recall.content)) {
        const insert = rows.findLastIndex(r => r.msg.role === 'user') + 1;
        rows.splice(insert, 0, { id:'@recall', tail:true, msg:{ role:'system', content:recall.content } });
      }
    }
    const mergedPage = draft.mergedPage && env.settings.squash_system_messages;
    if ((trusted || merged || mergedPage) && !draft.mixed && !draft.ambiguous && !draft.automatic &&
        !plan.schema && !draft.packets?.length && !restrictedTurn(ctx, rows, data, type, merged || mergedPage)) {
      if (mergedPage && config.mode === 'full' && config.toolForms && config.clean !== 'off')
        HeminiToolBody?.compactMerged?.(ctx, plan.rows, draft, floor, report);
      if ((trusted || merged) && (config.clean === 'standard' || config.clean === 'deep'))
        HeminiHistory.compactState(plan.rows, report);
    }
    if (!trusted && !draft.ambiguous && !draft.rebuilt) report.notes.push(mergedMemory || merged || report.mergedForm != null ?
      '酒馆已合并系统消息，保留消息顺序。' : '酒馆条目来源不明确，保留消息顺序。');
    const snap = diag.describe(plan.rows, data, report, capture, Number(env.settings.openai_max_context));
    if (config.mode === 'full') {
      diag.compare(baseline.previous, snap, report);
      const prior = lastUser(chat, floor);
      const base = ledger.get(prior);
      report.base = base && base.stamp === userStamp(chat[prior]) ? prior : null;
      report.delta = diag.delta(report.base == null ? null : base.dynamic, snap.dynamic);
      if (report.lcp && !report.lcp.stable && baseline.previous?.prefixCount)
        report.notes.push('前部资料已变化，按最新设定发送。');
    }
    if (commit(data, plan.rows, plan.schema) === false) { skipped++; return; }
    // 酒馆 1.20.1 把这个值转为 includeThoughts。仅调整这次生成，保留玩家的显示设置。
    if (data.chat_completion_source === 'makersuite' && /^gemini-4(?:-|$)/.test(data.model) &&
        data.include_reasoning === false && Object.getOwnPropertyDescriptor(data, 'include_reasoning')?.writable)
      data.include_reasoning = true;
    if (plan.schema) report.structured = true;
    anchorPending = false;
    if (config.mode === 'full') previous = draft.ambiguous ? null : snap;
    streak = report.lcp?.stable && !report.lcp?.providerChanged ? baseline.streak + 1 : 0;
    report.streak = streak;
    records.unshift(report); records.length = Math.min(records.length, 3);
    const stateKeys = HeminiTurnState.stateKeys(ctx, trusted ? draft.packets : []);
    const engineState = !!(HeminiTurnState.engineBits(chat[floor-1],stateKeys) || HeminiTurnState.engineBits(chat[floor],stateKeys));
    const guarded = draft.mixed || plan.restricted || engineState || map.addon_mvu_force === true;
    const pg = data.chat_completion_source === 'custom' && !!heminiPgBaseModel(data.model);
    current = { scope, stateKeys, report, result: report.result, type, at: time, ticket: draft.ticket, cycle, floor,
      pg, pgStream: data.stream === true && pg,
      // 普通插图和状态栏也能打开同步提示。只允许未写入聊天、无变量副作用的工具正文走静默处理。
      pgDisplayOnly: pg && !engineState && map.addon_mvu_force===true && !draft.mixed && !plan.restricted && !plan.staticCard &&
        !chat[floor]?.variables && !chat[floor]?.extra?.variables && !HeminiTurnState.hasRecord(chat[floor-1]),
      pgStateOnly: pg && !engineState && plan.stateOnly && !draft.mixed && map.addon_mvu_force !== true,
      stamp: userStamp(chat[floor]), dynamic: snap.dynamic, automatic: draft.automatic,
      restricted: guarded || plan.staticCard, allowSwipe: !guarded, chatLen: chat.length,
      expected: { pg, formatRepair:config.formatRepair, cardLead:response.cardLead(ctx),
        slate: !!(map.hemini_slate_cot || map.hemini_cot_full_mode) && data.messages.some(m =>
          m.role === 'system' && typeof m.content === 'string' && /<(?:slate_cot|cot_full_mode)\b/i.test(m.content)),
        options: !!map.addon_guided_options, clock: !!map.addon_scene_clock } };
    receipts.set(data, current);
    if (!draft.ambiguous && !draft.mixed && draft.ticket === lastMainTicket)
      try { heminiErrorLog.claim(current, data, ctx.streamingProcessor); } catch { }
    report.channel = { path: 'direct', stream: data.stream === true };
    if (HeminiToolBody) {
      const lightRoute = config.toolBody && config.lightRoute;
      const channelConfig = { ...config, requireBody: config.mode === 'full' && config.toolBody && mainTypes.has(type), stableCache: config.stableCache && !!plan.layers, lightRoute,
        routeLayout: selectLayout(ctx,data,current,draft,lightRoute) };
      try { HeminiToolBody.configure(ctx, data, current, draft, channelConfig, snap, stream.clearWait); }
      catch { report.channel.reason = '工具配置未完成'; }
      if (report.channel.layered && lightRoute) report.channel.routeLayout=channelConfig.routeLayout;
      if (snap.toolForm || snap.toolHistory) report.streak = streak = 0;
      if (report.lcp && !report.lcp.providerChanged) {
        // 只有分层对话记录排版编号。0 是默认排版，与没有编号的直发分开判断。
        const prev = baseline.previous;
        const wasLayered = Number.isInteger(prev.routeLayout), layered = Number.isInteger(snap.routeLayout);
        const switched = wasLayered !== layered || prev.toolBody !== snap.toolBody ||
          prev.toolContext !== snap.toolContext || prev.sharedTools !== snap.sharedTools || prev.effort !== snap.effort;
        if (switched || (wasLayered && layered && prev.routeLayout !== snap.routeLayout)) {
          report.lcp.providerChanged = true;
          report.streak = streak = 0;
          report.notes.push(switched ? '工具正文通道或思考强度切换，不能据此前缀推算缓存。' :
            '请求开头的排版已变化，旧缓存可能无法复用。');
        }
      }
    }
    if (report.mergedForm != null) report.channel[floor === 1 ? 'form' : 'formHistory'] = true;
    try { plan.layers?.finish(snap); }
    catch { delete snap.layers; report.notes.push('本轮未记录资料变化和前缀。'); }
    const coexist = report.channel.shared;
    current.guarded = heminiGuard.expect(current, { refresh, usage: value => diag.usage(value),
      enabled: () => !coexist && enabled && !runtimeDisposed && config.mode !== 'off' && config.apologyRetry });
    retry.bound(current, ctx);
    stream.bind(current, ctx, data);
    report.ms = Date.now() - time;
    refresh();
  }

  function active() {
    if (!current || current.scope !== scope) return null;
    const env = live();
    if (!env || !current || current.scope !== env.scope || current.stamp !== userStamp(env.ctx.chat[current.floor])) return null;
    return current;
  }
  function recordAccepted(t) {
    const o = t.result;
    if (t.cycle !== cycle || t.baselineExpired || config.mode !== 'full' || t.floor < 0 ||
        !o.received || !o.bodyPresent || o.stopped || o.tool || o.possibleRefusal ||
        o.conflict || o.failed || ['blocked', 'length', 'tool', 'disconnect', 'error'].includes(response.completion(o, t.report.channel))) return;
    if (!t.report.trusted) return;
    ledger.set(t.floor, { stamp: t.stamp, dynamic: t.dynamic, id: t.report.id });
    if (ledger.size > 24) ledger.delete(ledger.keys().next().value);
  }
  function review(t) {
    if (current !== t) return;
    response.finish(t.result, t.report.channel);
    if (t.ticket === tick && (t.result.failed || ['length','disconnect','error'].includes(t.result.upstream)))
      stream.show(t, ctxNow());
    if (ledger.get(t.floor)?.id === t.report.id) ledger.delete(t.floor);
    recordAccepted(t);
    retry.review(t);
    try { heminiErrorLog.turn(t); } catch { }
    refresh();
    if (!config.reconnect || !t.authorized || t.retried || t.ticket !== tick || config.mode !== 'full') return;
    clearTimeout(continueTimer);
    continueTimer = setTimeout(() => {
      try {
        if (t !== active() || t.ticket !== tick || t.cycle !== cycle || !config.reconnect || !t.reply) return;
        const ctx = ctxNow();
        if (!adv.canContinue(t, ctx, t.reply)) return;
        t.retried = true;
        t.report.notes.push('适配器确认断流，已请酒馆续写一次。');
        Promise.resolve(ctx.generate('continue')).catch(() => {
          if (enabled && !runtimeDisposed) { t.report.notes.push('续写请求未成功，保留已有正文。'); refresh(); }
        });
      } catch { /* 续写可选，不传播到宿主 */ }
    }, 900);
  }

  function reportUsage(data, value) {
    try {
      const t = receipts.get(data);
      if (!t || t !== active() || t.result.stopped || t.cycle !== cycle) return false;
      const counts = diag.usage(value);
      if (!counts) return false;
      const prior = t.report.usage || {};
      const next = { ...prior, ...counts };
      if (counts.input != null && counts.input !== prior.input && counts.cached == null) delete next.cached;
      t.report.usage = next;
      refresh();
      return true;
    } catch { return false; }
  }
  function reportTransport(data, hint) {
    try {
      if (hint?.usage || hint?.usageMetadata) reportUsage(data, hint);
      const t = receipts.get(data);
      if (!t || t !== active() || t.result.stopped) return false;
      if (!response.evidence(t.result, hint)) {
        if (t.result.conflict) { t.authorized = false; review(t); }
        return false;
      }
      t.authorized = config.reconnect && hint.allowContinue === true && t.result.upstream === 'disconnect';
      review(t);
      return true;
    } catch { return false; }
  }
  function onStream(value) {
    const t = current;
    if (!t || t.result.stopped || t.result.ended || typeof value !== 'string') return;
    t.result.classification = 'streaming';
    t.result.streamChars = value.length;
    if (t.result.firstFrameMs == null) t.result.firstFrameMs = Math.max(0, Date.now() - t.at);
    if (t.result.firstTextMs == null && /\S/.test(value)) t.result.firstTextMs = Math.max(0, Date.now() - t.at);
    retry.progress(t, value);
    if (t.report.channel.path === 'pending') {
      if (t.result.firstTextMs == null) stream.wait(t, ctxNow());
      else stream.clearWait(t);
    }
  }
  // MVU 可能先把初始变量复制给新候选。写入前事件只证明本候选进入过处理，不证明字段更新成功。
  const mvuBeforeWrite = 'mag_before_message_update';
  function onMvuWrite(event) {
    const t = active(), id = event?.message_id, swipe = event?.swipe_id;
    if (!t || !Number.isInteger(id) || id <= t.floor || !Number.isInteger(swipe) || swipe < 0) return;
    const chat = t.scope.chat, m = chat[id];
    if (id !== chat.length - 1 || !m || m.is_user || m.is_system || (t.reply && m !== t.reply) ||
        (m.swipe_id ?? 0) !== swipe) return;
    t.variableTarget = { msg: m, swipe };
  }
  // 变量扩展有时在最终渲染后才完成回写，接下来的 MESSAGE_UPDATED 会使当前回合失效。
  // 清理前只补登记这条回复、同一候选已有记录的事实。绝不重复发出收件事件。
  function noteVariableWrite(id) {
    const t=active(), target=t?.variableTarget;
    if (!target || !Number.isInteger(id) || id!==t.scope.chat.length-1 || !t.result.received ||
        t.result.stopped || W.Mvu?.events?.BEFORE_MESSAGE_UPDATE!==mvuBeforeWrite) return;
    const m=t.scope.chat[id];
    if (m!==t.reply || target.msg!==m || m.is_user || m.is_system || (m.swipe_id??0)!==target.swipe ||
        t.replySwipe!==target.swipe || userStamp(m)!==t.replyStamp) return;
    t.result.variableProcessing=true;
    t.result.variableRecord=HeminiTurnState.hasRecord(m);
  }
  function onMessage(id, type, rendered) {
    const t = active();
    if (!t || !Number.isInteger(id) || id <= t.floor || (type && kind(type) !== t.type &&
        !(type === 'appendFinal' && t.report.channel?.restored) &&
        !(t.type === 'continue' && ['append', 'appendFinal'].includes(type)) && !(type === 'normal' && ['swipe', 'regenerate'].includes(t.type)))) return;
    const ctx = ctxNow(), chat = ctx.chat, m = chat[id];
    // 酒馆助手重绘变量面板时只传楼号，不能把原楼的重绘认作新的收件。
    if (rendered && !type && !t.reply && ctx.eventTypes?.MESSAGE_RECEIVED) return;
    if (!m || m.is_user || id !== chat.length - 1 || id < t.chatLen - 1 || id > t.chatLen ||
        (t.type === 'normal' && id < t.chatLen && !m.extra?.tool_invocations)) return;
    if (t.reply && t.reply !== m) return;
    stream.clearWait(t);
    HeminiToolBody?.missed?.(t);
    t.reply = m;
    t.replyStamp = userStamp(m);
    t.replySwipe = m.swipe_id ?? 0;
    if (t.ticket === tick) stream.observe(t, ctx);
    response.read(t.result, m, t.expected, rendered);
    try {
      if (W.Mvu?.events?.BEFORE_MESSAGE_UPDATE === mvuBeforeWrite) {
        const target = t.variableTarget;
        t.result.variableProcessing = target?.msg === m && target.swipe === (m.swipe_id ?? 0);
      }
    } catch { /* 插件卸载时仍按酒馆的收件继续。 */ }
    if (rendered) response.checkView(t.result, id);
    review(t);
  }
  function onEnd() {
    clearClone();
    // 尚无草稿就结束的独立后台请求，不留到下一次世界书扫描。
    if (stage?.requests.length === 1 && !stage.readyCount && sideTypes.has(stage.requests[0].type) &&
        (!current || current.result.ended)) { stage = null; return; }
    const t = active();
    if (!t || t.result.ended) return;
    HeminiToolBody?.clear(t);
    stream.clearWait(t);
    t.result.ended = true;
    if (t.ticket === tick) stream.observe(t, ctxNow());
    if (!t.result.stopped) HeminiToolBody?.missed?.(t);
    const channel=t.report.channel;
    // 1.19 在通知收件前就会发生成结束事件。外部处理器接手插件续轮时，
    // 只以已结束的本轮流及其实际新建的助手楼为依据，不把未观察到分片当作断流。
    if (channel.path==='pending' && channel.sent && channel.stream && !channel.frames && t.pluginFollowup &&
        !t.result.stopped && !t.result.failed && !['error','disconnect','blocked','length'].includes(t.result.upstream)) {
      const processor=ctxNow()?.streamingProcessor, chat=t.scope.chat, last=chat.at(-1);
      if (processor?.isFinished && !processor.isStopped && !processor.abortController?.signal?.aborted &&
          processor.messageId===chat.length-1 && chat.length===t.chatLen+1 && last && !last.is_user && !last.is_system &&
          !last.extra?.tool_invocations?.length && last.mes && last.mes!=='...' && response.inspect(last.mes,t.expected).bodyPresent)
        channel.path='external';
    }
    if (t.report.channel.path === 'pending') {
      t.report.channel.path = t.result.stopped ? 'stopped' : 'error';
      if (!t.result.stopped) t.report.channel.incomplete = t.result.failed = true;
    }
    clearTimeout(lateTimer);
    lateTimer = setTimeout(() => {
      if (t !== active()) return;
      // 角色卡会在首次渲染后再替换内容。等同一楼的渲染结束，再确认正文是否可见。
      if (t.mainTools && t.reply && t.reply===t.scope.chat.at(-1) && t.replyStamp===userStamp(t.reply) &&
          t.replySwipe===(t.reply.swipe_id ?? 0) && t.result.bodyPresent)
        response.checkView(t.result, t.scope.chat.length-1);
      review(t);
    }, 100);
  }
  function onStop(id) {
    clearClone();
    // 酒馆助手取消并行分析时带请求编号。酒馆的手动停止无参数，仍立即生效。
    if (variableRequests.has(id) && Date.now() - variableRequests.get(id).at < 600000) return;
    stoppedTicket = tick;
    if (scope) delete scope.pluginBatch;
    semantic.cancel('query');
    HeminiToolBody?.clear();
    retry.cancel();
    stream.clear();
    stage = null;
    clearTimeout(continueTimer);
    const t = active();
    if (!t) return;
    t.retryChecked = true;
    if (t.report.channel.path === 'pending') t.report.channel.path = 'stopped';
    if (t.result.ended && !t.authorized) return;
    t.result.stopped = true; t.result.ended = true; t.authorized = false;
    review(t);
  }
  function invalidate(id) {
    clearClone();
    semantic.cancel('query');
    HeminiScenes.clear();
    if (!scope) return;
    stream.clear();
    clearTimeout(continueTimer);
    const chat = scope.chat;
    const from = Number.isInteger(id) && id >= 0 ? id : 0;
    const anchor = chat[from]?.is_user ? from : Math.max(0, lastUser(chat, from));
    for (const floor of ledger.keys()) if (floor >= anchor) ledger.delete(floor);
    if (current && current.floor >= anchor) {
      current.authorized = false; current.baselineExpired = true;
      if (current.reply || from <= current.floor) current = null;
    }
    for (const r of records) clearPreview(r);
    previous = null; streak = 0;
    refresh();
  }
  function start() {
    if (started || !enabled || runtimeDisposed) return;
    const ctx = ctxNow();
    if (!ctx?.eventSource || !ctx.eventTypes) return;
    started = true;
    HeminiToolBody?.retireLegacy?.(ctx);
    try { canRepair = HeminiDisplay.install(ctx, () => enabled && config.formatRepair); }
    catch { canRepair = false; }
    try { summaryEngine.syncInjection(config); } catch { skipped++; }
    if (!ctx.promptManager) void adapter.loadStOpenAi().then(m => { if (enabled && !runtimeDisposed) moduleST = m; }).catch(() => {});
    listen(ctx, 'GENERATION_STARTED', onStart);
    listenEvent(ctx, 'js_generation_requested', rememberVariableRequest);
    listenEvent(ctx, 'js_generation_ended', (_, id) => variableRequests.delete(id));
    if (!ctx.eventTypes.GENERATION_STARTED) listen(ctx, 'GENERATION_AFTER_COMMANDS', onStart);
    listen(ctx, 'WORLDINFO_ENTRIES_LOADED', onWorldLoaded);
    listen(ctx, 'WORLD_INFO_ACTIVATED', onWorld);
    listen(ctx, 'CHAT_COMPLETION_PROMPT_READY', onPrompt);
    listen(ctx, 'GENERATE_AFTER_DATA', onAfter);
    listen(ctx, 'CHAT_COMPLETION_SETTINGS_READY', onSettingsReady);
    listen(ctx, 'STREAM_TOKEN_RECEIVED', onStream);
    listenEvent(ctx, mvuBeforeWrite, onMvuWrite);
    listen(ctx, 'MESSAGE_RECEIVED', (i, type) => onMessage(i, type, false));
    listen(ctx, 'CHARACTER_MESSAGE_RENDERED', (i, type) => onMessage(i, type, true));
    listen(ctx, 'GENERATION_STOPPED', onStop);
    listen(ctx, 'GENERATION_ENDED', onEnd);
    listen(ctx, 'TOOL_CALLS_PERFORMED', calls => {
      if (scope && lastMainTicket !== stoppedTicket && Array.isArray(calls) && calls.length) {
        // 只记编号和工具名，参数、返回值及正文不另存。
        scope.pluginBatch = { calls: calls.map(c => ({ id: c?.id, name: c?.name })) };
      }
      const t = active(); if (t) { t.result.tool = true; t.authorized = false; review(t); }
    });
    for (const ev of ['MESSAGE_DELETED', 'MESSAGE_EDITED', 'MESSAGE_UPDATED', 'MESSAGE_SWIPED', 'MESSAGE_SWIPE_DELETED'])
      listen(ctx, ev, id => {
        if (ev==='MESSAGE_UPDATED') { try { noteVariableWrite(id); } catch {} }
        retry.invalidate(ev, id); invalidate(id);
      });
    listenEvent(ctx, ctx.eventTypes.CHAT_CHANGED, () => reset(true), true);
    listen(ctx, 'OAI_PRESET_CHANGED_AFTER', () => { modelUI.close(); reset(); });
    for (const ev of ['MAIN_API_CHANGED', 'CHATCOMPLETION_SOURCE_CHANGED']) listen(ctx, ev, () => { clearClone(); stream.clear(); });
  }
  function action(name, arg) {
    if (name === 'routeLayout') return changeRoute(arg);
    if (name === 'enableCalling') {
      return heminiCalling.enable().then(ok => {
        if (!runtimeDisposed) notifyPanelToast(ok ? '当前预设已开启函数调用。' : '未能确认保存，请检查酒馆的「启用函数调用」。', !ok);
      });
    }
    if (name === 'mode') setConfig({ mode: arg });
    else if (name === 'memory') setConfig({ memory: arg });
    else if (name === 'models') modelUI.open(typeof arg === 'function' ? arg : null);
    else if (name === 'clean') setConfig({ clean: arg });
    else if (name === 'reset') { reanchor(); anchorPending = true; refresh(); }
    else if (name === 'defaults') { reset(); setConfig(DEFAULT); }
    else if (name === 'capture') {
      capture = !capture && config.mode !== 'off';
      for (const r of records) clearPreview(r);
      refresh();
    } else if (name === 'flag' && Object.hasOwn(config, arg) && typeof config[arg] === 'boolean') setConfig({ [arg]: !config[arg] });
    else if (name === 'logSave') heminiErrorLog.save().then(done => { if (!runtimeDisposed) notifyPanelToast(done ? '已导出最近一份错误日志。' : '暂无可导出的错误日志。', !done); });
    else if (name === 'summary') summaryEngine.openModal();
    else if (name === 'open') ui.open(arg);
  }
  function snapshot(brief = false) {
    return JSON.parse(JSON.stringify({ config, canRepair, capture, skipped, isolation, anchorPending, routeLayout: routeLayout(routeKey(ctxNow())), records: brief ? records.slice(0, 1).map(r => ({
        result: { classification: r.result.classification }, channel: r.channel, retry: r.retry, lcp: r.lcp })) : records, ledgerSize: ledger.size,
      connected: !!ctxNow()?.eventTypes?.CHAT_COMPLETION_SETTINGS_READY }));
  }
  const api = { start, action, snapshot, setConfig, reanchor, offerContext, reportTransport, reportUsage,
    getConfig: () => ({ ...config }), retrievalState: semantic.state, parts: ui.parts, brief: ui.brief,
    open: tab => ui.open(tab), close: () => ui.close() };
  ui.connect(api);
  cleanupFns.push(() => {
    enabled = false; reset(true); ui.close();
    clearTimeout(refreshTimer); clearTimeout(lateTimer); clearTimeout(continueTimer);
    runtimeHandle.registerProtocol(null);
  });
  return api;
})();
runtimeHandle.registerProtocol(protocolEngine);
try { protocolEngine.start(); } catch { /* 缺少原生事件接口时保持原生发送 */ }
