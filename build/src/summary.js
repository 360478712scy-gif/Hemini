const summaryEngine = (() => {
  const LEDGER_FIELDS = [
    ['timePlace', '当前时间与地点', '最近一次明确的时间、日期、天气与所处位置'],
    ['relations', '人物关系与态度', '重要角色对主角的称呼、信任/戒备、恩怨与情绪惯性'],
    ['inventory', '关键物品与状态', '持有道具、钱物余额、伤势、能力消耗与已变动的物件'],
    ['promises', '未决约定与伏笔', '尚未兑现的承诺、当前目标、欠账与已埋线索'],
    ['blindspots', '限知边界（保密项）', '谁还不知道什么秘密或底牌，避免后续角色隔空穿帮'],
  ];

  let busy = false, volumeSerial = 0;
  let pendingTask = null, revision = '', lastFailedBatch = '';
  const bindings = new WeakMap();
  const lengths = new WeakMap();
  // 只允许内部固定的错误说明进入面板，原始网络异常可能含地址、密钥或聊天内容。
  class ArchiveError extends Error {}
  const isHemini = ctx => Array.isArray(ctx?.chatCompletionSettings?.prompts) && CORE_SIGNATURE_IDS.every(id => ctx.chatCompletionSettings.prompts.some(p => p?.identifier === id));
  const chatKey = ctx => JSON.stringify([ctx?.chatId ?? ctx?.getCurrentChatId?.(), ctx?.characterId, ctx?.groupId]);
  const sourceStamp = m => heminiStamp(JSON.stringify([m?.is_user, m?.name, m?.mes, m?.swipe_id]));
  const storeStamp = s => heminiStamp(JSON.stringify(s || null));
  let autoTimer = null;
  let memoryPlan = null;
  let archiveSource;
  const capacity = ctx => [ctx.chatCompletionSettings?.openai_max_context,
    ctx.chatCompletionSettings?.openai_max_tokens].join('/');

  function emptyLedger() {
    return { timePlace: '', relations: '', inventory: '', promises: '', blindspots: '' };
  }

  function readCfg() {
    const def = { autoEnabled: false, batchSize: 12, keepRecent: 6, modelMode: 'main', profileId: '', customModel: '' };
    try {
      const raw = JSON.parse(W.localStorage.getItem(SUMMARY_CFG_KEY) || 'null');
      if (raw && typeof raw === 'object') {
        const pid = String(raw.profileId || '');
        const cmod = String(raw.customModel || '').trim();
        let mode = raw.modelMode;
        if (mode !== 'main' && mode !== 'profile' && mode !== 'custom') {
          mode = pid ? 'profile' : (cmod ? 'custom' : 'main');
        }
        return {
          autoEnabled: !!raw.autoEnabled,
          batchSize: clampNum(raw.batchSize ?? 12, 6, 40, 1, 0),
          keepRecent: clampNum(raw.keepRecent ?? 6, 4, 20, 1, 0),
          modelMode: mode,
          profileId: pid,
          customModel: cmod,
        };
      }
    } catch { }
    return def;
  }

  function writeCfg(next) {
    try { W.localStorage.setItem(SUMMARY_CFG_KEY, JSON.stringify(next)); } catch { }
  }

  function updateCfg(patch) {
    const cur = readCfg();
    const merged = { ...cur, ...(patch && typeof patch === 'object' ? patch : {}) };
    const clean = {
      autoEnabled: !!merged.autoEnabled,
      batchSize: clampNum(merged.batchSize ?? 12, 6, 40, 1, 0),
      keepRecent: clampNum(merged.keepRecent ?? 6, 4, 20, 1, 0),
      modelMode: (merged.modelMode === 'profile' || merged.modelMode === 'custom') ? merged.modelMode : 'main',
      profileId: String(merged.profileId || ''),
      customModel: String(merged.customModel || '').trim(),
    };
    writeCfg(clean);
    try { quickBar.renderOnly(); } catch { }
    renderModal();
    return clean;
  }

  function getCtx() {
    try { return W.SillyTavern && typeof W.SillyTavern.getContext === 'function' ? W.SillyTavern.getContext() : null; }
    catch { return null; }
  }

  // 打开面板、检查状态时不创建或补写存档。仅在用户变更成功时写入下一版。
  function getStore() {
    const s = getCtx()?.chatMetadata?.hemini_summary;
    if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
    return { ...s, volumes: Array.isArray(s.volumes) ? s.volumes : [] };
  }

  function getActiveVolumes(store, chatLen) {
    if (!store || !Array.isArray(store.volumes)) return [];
    return store.volumes.filter(v => v && !v.invalid && Number.isInteger(v.from) && v.from >= 1 &&
      Number.isInteger(v.to) && v.to >= v.from && v.to < chatLen);
  }

  function getStaleFutureVolumes(store, chatLen) {
    if (!store || !Array.isArray(store.volumes)) return [];
    return store.volumes.filter(v => v && (v.invalid || Number.isInteger(v.to) && v.to >= chatLen));
  }

  function effectiveLedger(store, chatLen) {
    if (!store) return emptyLedger();
    const stale = getStaleFutureVolumes(store, chatLen);
    if (stale.length) {
      const firstStale = stale.reduce((a, b) => (a.from <= b.from ? a : b));
      if (firstStale.prevLedger && typeof firstStale.prevLedger === 'object') {
        return { ...emptyLedger(), ...firstStale.prevLedger };
      }
      return emptyLedger();
    }
    return { ...emptyLedger(), ...(store.ledger || {}) };
  }

  function getLeakedFloors(store, chat) {
    if (!store || !Array.isArray(chat)) return [];
    const active = getActiveVolumes(store, chat.length);
    const leaked = [];
    for (const v of active) {
      const ids = Array.isArray(v.hiddenIds) ? v.hiddenIds : [];
      const kept = new Set(Array.isArray(v.stateKeptIds) ? v.stateKeptIds : []);
      for (const idx of ids) {
        if (kept.has(idx)) continue;
        if (idx > 0 && idx < chat.length && chat[idx] && !chat[idx].is_system) leaked.push(idx);
      }
    }
    return leaked;
  }

  function collectBatch(keepRecent) {
    const ctx = getCtx();
    const chat = ctx && Array.isArray(ctx.chat) ? ctx.chat : [];
    if (chat.length <= keepRecent + 1) return [];
    const visibleOld = [];
    const archived = new Set(getActiveVolumes(getStore(), chat.length).flatMap(v => v.hiddenIds || []));
    // 楼层 0（开场白）永久保留不隐藏，只统计 1..N 中当前仍发给模型的楼层
    for (let i = 1; i < chat.length; i++) {
      if (chat[i] && !chat[i].is_system && !archived.has(i)) visibleOld.push(i);
    }
    if (visibleOld.length <= keepRecent) return [];
    return visibleOld.slice(0, visibleOld.length - keepRecent);
  }

  const volumeChars = 24000;
  // 给下一条长回复留位置。按旧楼实际长度触发，不改玩家选的条数和保留楼数。
  function autoThreshold() {
    const cfg = externalProtocol?.getConfig?.(), ctx = getCtx(), settings = ctx?.chatCompletionSettings;
    if (!settings || !cfg || cfg.mode === 'off' || !(cfg.wordMax > 2400)) return volumeChars;
    const id = HeminiWords.id, enabled = adapter.readPromptMapFromOai(settings,ctx.characterId);
    const rule = settings.prompts?.find?.(p => p?.identifier === id);
    if (!enabled[id] || typeof rule?.content !== 'string' || rule.injection_position === 1 ||
        HeminiAdvanced.catalog(settings,{[id]:true},'',new Set()).get(rule.content.trim()) !== rule)
      return volumeChars;
    const {max} = HeminiWords.fit(cfg,settings.openai_max_tokens);
    return max > 2400 ? volumeChars - Math.min(max,volumeChars/2) : volumeChars;
  }
  // 以整楼为最小单位，保留超长楼、媒体及工具记录。自动总结一次只请求一批。
  function candidates(cfg, chat, countAll = false) {
    const batch = [], old = collectBatch(cfg.keepRecent);
    const threshold = autoThreshold();
    let size = 0, eligible = 0, full = false;
    for (const i of old) {
      const m = chat[i];
      if (m.extra?.media?.length || m.extra?.files?.length ||
          Object.getOwnPropertyDescriptor(m.extra || {}, 'image')?.value || Object.getOwnPropertyDescriptor(m.extra || {}, 'file')?.value ||
          m.extra?.tool_calls || m.extra?.tool_invocations ||
          typeof m.mes !== 'string' || m.mes.length > 64000) continue;
      let info = lengths.get(m);
      if (!info || info.source !== m.mes) {
        info = { source: m.mes, length: stripDirtyTags(m.mes).length };
        lengths.set(m, info);
      }
      const length = info.length + String(m.name || '').length + 24;
      if (!info.length || length > volumeChars) continue;
      eligible++;
      if (full) continue;
      // 下一楼放不下时不拆楼、不越过它去捡后面的短句。
      if (size + length > volumeChars) full = true;
      else {
        batch.push(i);
        size += length;
        full = size === volumeChars || batch.length === cfg.batchSize;
      }
      if (full && !countAll) break;
    }
    return { batch, eligible, skipped: old.length - eligible, threshold, size, ready: full || size >= threshold };
  }
  function nextBatch(cfg, chat, requireFull = false) {
    const { batch, ready } = candidates(cfg, chat);
    return requireFull && !ready ? [] : batch;
  }

  function stripDirtyTags(raw) {
    // 扫描一次，只移走完整模块。未闭合的标签不会吞掉后面的剧情。
    const text = String(raw || '');
    const src = externalProtocol?.getConfig?.().formatRepair ? HeminiDisplay.boundaries(text) : text;
    const re = /<(\/?)(think(?:ing)?|reasoning|options|mind(?:_log|_veil)?|clock|UpdateVariable|StatusPlaceHolderImpl)(?=[\s>]|\/\s*>)[^<>]*>/gi;
    let last = 0, open, depth = 0;
    const pieces = [];
    for (const m of src.matchAll(re)) {
      const tag = m[2].toLowerCase();
      if (/\/\s*>$/.test(m[0])) {
        if (!open && tag === 'statusplaceholderimpl') {
          pieces.push(src.slice(last,m.index)); last = m.index + m[0].length;
        }
      } else if (!open) {
        if (!m[1]) { open = { tag, index: m.index, from: m.index + m[0].length }; depth = 1; }
      } else if (tag === open.tag) {
        if (!m[1]) { depth++; continue; }
        if (--depth) continue;
        let prefix = src.slice(last, open.index);
        last = m.index + m[0].length;
        const fence = /(?:^|\n)[ \t]*\x60{3}[a-zA-Z]*\s*$/;
        if (fence.test(prefix)) {
          const end = /^\s*\x60{3}/.exec(src.slice(last));
          if (end) { prefix = prefix.replace(fence,'\n'); last += end[0].length; }
        }
        pieces.push(prefix);
        if (tag === 'clock') pieces.push('[时间地点：' + src.slice(open.from, m.index) + ']\n');
        open = null;
      }
    }
    pieces.push(src.slice(last));
    return pieces.join('').replace(/\n{3,}/g, '\n\n').trim();
  }

  function buildArchiveText(store, chatLen, vols = getActiveVolumes(store, chatLen)) {
    if (!store) return '';
    const l = effectiveLedger(store, chatLen);
    const hasLedger = LEDGER_FIELDS.some(([k]) => String(l[k] || '').trim());
    if (!vols.length && !hasLedger) return '';
    const lines = ['<hemini_story_archive>', '【剧情防遗忘档案：以下为已归档并隐藏的历史楼层权威记录，请保持前后事实一致并自然衔接最新对话】'];
    if (hasLedger) {
      lines.push('<story_ledger>');
      for (const [k, label] of LEDGER_FIELDS) {
        const val = String(l[k] || '').trim();
        if (val) lines.push('- ' + label + '：' + val);
      }
      lines.push('</story_ledger>');
    }
    if (vols.length) {
      lines.push('<archived_volumes>');
      for (const v of vols) {
        const txt = String(v.summary || '').trim();
        if (txt) lines.push('[第 ' + v.from + '～' + v.to + ' 楼] ' + txt);
      }
      lines.push('</archived_volumes>');
    }
    lines.push('</hemini_story_archive>');
    return lines.join('\n');
  }

  function syncInjection(cfg = externalProtocol?.getConfig?.()) {
    const ctx = getCtx();
    memoryPlan = null;
    if (!ctx || typeof ctx.setExtensionPrompt !== 'function') return;
    const chat = Array.isArray(ctx.chat) ? ctx.chat : [];
    const store = getStore();
    const vols = getActiveVolumes(store, chat.length);
    archiveSource = { key: chatKey(ctx), chat, store: ctx.chatMetadata?.hemini_summary, capacity: capacity(ctx),
      length: store?.volumes.length, chatLength: chat.length, metadata: ctx.chatMetadata,
      mode: cfg?.mode, memory: cfg?.memory, future: getStaleFutureVolumes(store, chat.length).length > 0 };
    const active = isHemini(ctx), all = active ? buildArchiveText(store, chat.length, vols) : '';
    let xml = all;
    if (active && vols.length && cfg && HeminiMemory.limitsFor(cfg)) {
      const plan = HeminiMemory.stage(vols, buildArchiveText(store, chat.length, []), ctx.chatCompletionSettings, cfg);
      xml = buildArchiveText(store, chat.length, plan.kept);
      memoryPlan = { ...plan, xml, chat, key: chatKey(ctx), metadata: ctx.chatMetadata };
    }
    revision = heminiStamp(all) + (all !== xml ? '/' + heminiStamp(xml) : '');
    for (const v of vols) if (!bindings.has(v)) {
      const ids = Array.isArray(v.hiddenIds) ? v.hiddenIds : [];
      bindings.set(v, ids.map(i => ({ row: chat[i], stamp: sourceStamp(chat[i]) })));
    }
    // position=0 (IN_PROMPT) 放到聊天历史前的系统区，缓存命中由服务商回执确认。
    try { ctx.setExtensionPrompt(SUMMARY_EXT_KEY, xml, 0, 0, false, 0); } catch { memoryPlan = archiveSource = null; }
  }

  // 宿主分配历史窗口之前，先让档案跟上模型和上下文长度的变化。
  function prepareArchive(ctx, cfg) {
    const last = archiveSource, store = ctx.chatMetadata?.hemini_summary;
    if (!store && !last?.store) return;
    if (!last || last.key !== chatKey(ctx) || last.chat !== ctx.chat || last.store !== store ||
        last.metadata !== ctx.chatMetadata || last.length !== store?.volumes?.length || last.capacity !== capacity(ctx) ||
        last.mode !== cfg.mode || last.memory !== cfg.memory || ctx.chat.length < last.chatLength ||
        (last.future && ctx.chat.length !== last.chatLength)) {
      validateSources();
      syncInjection(cfg);
    }
  }

  function getMemoryPlan(ctx, rows) {
    const p = memoryPlan;
    if (!ctx || !p || p.chat !== ctx.chat || p.metadata !== ctx.chatMetadata || p.key !== chatKey(ctx)) return null;
    if (p.xml && rows && !rows.some(r => r.id === SUMMARY_EXT_KEY && r.msg.role === 'system' && r.msg.content === p.xml)) return null;
    return p;
  }
  function recall(ctx, rows, options) {
    return HeminiMemory.recall(getMemoryPlan(ctx, rows), options);
  }

  function getBadge() {
    const cfg = readCfg();
    const ctx = getCtx();
    const chat = ctx && Array.isArray(ctx.chat) ? ctx.chat : [];
    const store = getStore();
    const activeVols = getActiveVolumes(store, chat.length);
    const staleVols = getStaleFutureVolumes(store, chat.length);
    const pending = candidates(cfg, chat, true);
    const leaked = getLeakedFloors(store, chat);
    let hiddenCount = 0;
    let activeCount = 0;
    for (let i = 0; i < chat.length; i++) {
      if (!chat[i]) continue;
      if (chat[i].is_system) hiddenCount++;
      else activeCount++;
    }
    return {
      busy,
      autoEnabled: cfg.autoEnabled,
      batchSize: cfg.batchSize,
      keepRecent: cfg.keepRecent,
      batchChars: pending.size, autoThreshold: pending.threshold, autoReady: pending.ready,
      protectedCount: activeVols.reduce((n,v) => n+(Array.isArray(v.stateKeptIds)
        ? v.stateKeptIds.filter(i => chat[i] && !chat[i].is_system).length : 0),0),
      pendingCount: pending.eligible, skippedCount: pending.skipped, batchCount: pending.batch.length,
      volumeCount: activeVols.length,
      staleCount: staleVols.length,
      hiddenCount,
      activeCount,
      leakCount: leaked.length,
    };
  }

  function listConnectionProfiles() {
    try {
      const ctx = getCtx();
      const cm = ctx && ctx.extensionSettings && ctx.extensionSettings.connectionManager;
      const profiles = cm && Array.isArray(cm.profiles) ? cm.profiles : [];
      return profiles.filter(p => p && p.id && p.name).map(p => ({
        id: String(p.id),
        name: String(p.name),
        model: String(p.model || ''),
      }));
    } catch { return []; }
  }

  // 酒馆有时把上游状态转成英文短句，连接管理器还会多包一层 cause。
  // 只用来匹配已知原因，绝不把异常文本、地址或请求内容写入界面、聊天或本地存储。
  function serviceFailure(error) {
    if (error instanceof ArchiveError) return error;
    const clues = [];
    for (let i=0,e=error; e && i<4; i++, e=e.cause || e.error) {
      if (typeof e === 'string') { clues.push(e.slice(0,512)); break; }
      const status = Number(e.status || e.statusCode || e.response?.status);
      if (status>=400 && status<=599) clues.push('http '+status);
      for (const key of ['name','message','code','type']) {
        if (typeof e[key]==='string') clues.push(e[key].slice(0,512));
      }
    }
    const clue=clues.join(' ').toLowerCase();
    const known = [
      [/context_length_exceeded|maximum context length|context (?:limit|window).*(?:exceed|too long)|input (?:token count|length).*exceed|prompt (?:is )?too long|上下文.{0,12}(?:超出|超限|过长)/,'输入超过模型容量。请减少每卷消息数，或换用容量更大的总结模型。'],
      [/payload too large|request entity too large|(?:http|status) 413\b/,'单次请求太大。请减少每卷消息数后再试。'],
      [/insufficient_quota|quota exceeded|exceeded your current quota|额度不足/,'总结模型额度不足，请检查账户额度。'],
      [/too many requests|rate[_ -]?limit|resource_exhausted|(?:http|status) 429\b|限流/,'请求过于频繁，请稍后再试。'],
      [/prompt was blocked|content[_ -]?filter|prohibited_content|blocked by (?:the )?safety|safety settings/,'服务商拦截了这次总结请求。'],
      [/profile.{0,60}(?:not found|does not exist)|invalid profile/,'找不到所选的连接配置，请重新选择。'],
      [/connection manager is not available/,'请先启用酒馆的连接管理扩展。'],
      [/unauthorized|forbidden|invalid[_ -]?api[_ -]?key|permission_denied|(?:http|status) 40[13]\b/,'未通过验证或没有权限，请检查总结连接和账号权限。'],
      [/model[_ -]?not[_ -]?found|model.{0,80}(?:does not exist|not found|is not supported)|unknown model/,'找不到可用的总结模型，请核对模型名称和连接。'],
      [/\bnot found\b|(?:http|status) 404\b/,'找不到接口或模型，请核对连接地址和模型名称。'],
      [/timeout|timed out|(?:http|status) (?:408|504)\b/,'总结连接超时，请稍后重试。'],
      [/failed to fetch|networkerror|network request failed|load failed|econnreset|econnrefused/,'无法连接总结服务，请检查网络和连接设置。'],
      [/no candidate|candidate text empty|no message generated/,'总结模型没有返回可用文本。'],
      [/bad request|invalid_request|unprocessable entity|(?:http|status) (?:400|422)\b/,'接口拒绝了这次请求，请核对模型及请求参数。'],
      [/bad gateway|internal server error|service unavailable|(?:http|status) 5\d\d\b/,'总结服务暂时不可用，请稍后再试。'],
      [/syntaxerror|invalid json|unexpected (?:token|end of json)/,'无法读取接口返回的数据，请检查连接配置。'],
    ];
    return new ArchiveError(known.find(([re])=>re.test(clue))?.[1] || '总结请求失败，未取得具体原因。请查看酒馆后台报错。');
  }

  function extractServiceText(res) {
    if (typeof res === 'string') return res;
    if (res?.error) throw serviceFailure(res.error);
    const choice=res?.choices?.[0], reason=String(choice?.finish_reason || res?.stop_reason || '').toLowerCase();
    if (/^(?:length|max_tokens|max_output_tokens)$/.test(reason))
      throw new ArchiveError('总结达到输出上限，未写入可能残缺的纪要。请减少每卷消息数。');
    if (/^(?:content_filter|safety|prohibited_content|blocked)$/.test(reason) || res?.promptFeedback?.blockReason)
      throw new ArchiveError('服务商拦截了这次总结请求。');
    if (choice?.message?.refusal) throw new ArchiveError('模型拒绝生成纪要。');
    const value = res?.content ?? choice?.message?.content ?? choice?.text;
    if (typeof value==='string') return value;
    if (Array.isArray(value)) return value.filter(x=>x?.type==='text' && typeof x.text==='string').map(x=>x.text).join('');
    return '';
  }

  // 同一批失败后不反复消耗额度。换总结模型或连接之后，下一次正常触发可以重新处理。
  function summaryTarget(ctx,cfg) {
    const oai=ctx.chatCompletionSettings || {};
    if (cfg.modelMode==='profile') {
      const profile=listConnectionProfiles().find(p=>p.id===cfg.profileId);
      return JSON.stringify(['profile',cfg.profileId,profile?.model]);
    }
    let model=cfg.customModel;
    if (cfg.modelMode==='main') {
      try { model=ctx.getChatCompletionModel?.() || oai.custom_model || oai.openai_model; } catch { model=''; }
    }
    const custom=oai.chat_completion_source==='custom';
    return JSON.stringify([cfg.modelMode,ctx.mainApi,oai.chat_completion_source,model,
      heminiStamp(String(custom ? oai.custom_url || '' : oai.reverse_proxy || ''))]);
  }

  async function callSummaryModel(systemPrompt, userPrompt, cfg, signal) {
    const ctx = getCtx();
    if (!ctx) throw new ArchiveError('未获取到 SillyTavern 上下文');
    if (cfg.modelMode === 'profile' && !cfg.profileId || cfg.modelMode === 'custom' && !cfg.customModel)
      throw new ArchiveError('尚未指定总结模型，已保留原文');
    const msgs = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ];
    if (cfg.modelMode === 'profile' && cfg.profileId) {
      if (!ctx.ConnectionManagerRequestService || typeof ctx.ConnectionManagerRequestService.sendRequest !== 'function') {
        throw new ArchiveError('当前酒馆未启用 Connection Manager 连接管理扩展');
      }
      const res = await ctx.ConnectionManagerRequestService.sendRequest(cfg.profileId, msgs, 2400, {
        includePreset: false,
        includeInstruct: false,
        stream: false,
        signal,
      });
      const out = extractServiceText(res);
      if (!out) throw new ArchiveError('独立连接配置未返回文本内容');
      return out;
    }
    if (cfg.modelMode === 'custom' && cfg.customModel) {
      if (!ctx.ChatCompletionService || typeof ctx.ChatCompletionService.processRequest !== 'function') {
        throw new ArchiveError('当前酒馆未提供 ChatCompletionService，请切回跟随主模型或使用 Connection Manager');
      }
      const oai = ctx.chatCompletionSettings || {};
      const res = await ctx.ChatCompletionService.processRequest({
        stream: false,
        messages: msgs,
        model: cfg.customModel,
        chat_completion_source: oai.chat_completion_source,
        max_tokens: 2400,
        temperature: 0.3,
        custom_url: oai.custom_url || undefined,
        reverse_proxy: oai.reverse_proxy || undefined,
        proxy_password: oai.proxy_password || undefined,
        vertexai_region: oai.vertexai_region || undefined,
        vertexai_express_project_id: oai.vertexai_express_project_id || undefined,
        vertexai_auth_mode: oai.vertexai_auth_mode || undefined,
      // 读取原始回执，以区分长度截断、服务商拦截与空文本。请求体和采样参数保持原样。
      }, {}, false, signal);
      const out = extractServiceText(res);
      if (!out) throw new ArchiveError('指定模型未返回文本内容');
      return out;
    }
    if (typeof ctx.generateRaw === 'function') {
      const text = await ctx.generateRaw({
        systemPrompt,
        prompt: userPrompt,
        trimNames: true,
      });
      return String(text || '');
    }
    throw new ArchiveError('当前环境未提供 generateRaw 总结接口');
  }

  function parseSummaryJson(rawText) {
    let s = String(rawText || '').trim();
    // 仅移除回答开头的完整思考块，不替换 JSON 值里的同名标签。
    while (/^<(?:thinking|think|reasoning)(?=[\s>])/i.test(s)) {
      const block = /^<(thinking|think|reasoning)(?=[\s>])[^<>]*>[\s\S]*?<\/\1\s*>\s*/i.exec(s);
      if (!block) throw new ArchiveError('总结回复中的思考块未闭合，未写入档案。');
      s = s.slice(block[0].length);
    }
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    const start = s.indexOf('{');
    const end = s.lastIndexOf('}');
    if (start >= 0 && end > start) s = s.slice(start, end + 1);
    let obj;
    try { obj = JSON.parse(s); }
    catch { throw new ArchiveError('总结模型未返回完整的 JSON，请检查输出是否被截断。'); }
    const value = obj?.volume_summary ?? obj?.summary;
    const vol = typeof value === 'string' && value.length <= 8000 ? value.trim() : '';
    if (!vol) throw new ArchiveError('模型返回缺少 volume_summary 内容');
    const rawL = (obj.ledger && typeof obj.ledger === 'object') ? obj.ledger : {};
    const ledger = {};
    for (const [k] of LEDGER_FIELDS) {
      if (typeof rawL[k] === 'string' && rawL[k].trim()) ledger[k] = rawL[k].trim();
    }
    return { volume_summary: vol, ledger };
  }

  function beginTask(ctx) {
    const task = { ctx, key: chatKey(ctx), chat: ctx.chat, metadata: ctx.chatMetadata,
      stamp: storeStamp(ctx.chatMetadata.hemini_summary), failure: '' };
    busy = true; pendingTask = task;
    return task;
  }
  function isCurrent(task) {
    const ctx = getCtx();
    return !runtimeDisposed && task === pendingTask && task.key === chatKey(ctx) && task.chat === ctx?.chat &&
      task.metadata === ctx.chatMetadata && isHemini(ctx);
  }
  function validTask(task) {
    return isCurrent(task) && task.stamp === storeStamp(task.metadata.hemini_summary);
  }
  function finishTask(task) {
    clearTimeout(task.timer);
    if (pendingTask !== task) return;
    pendingTask = null; busy = false;
    try { quickBar.renderOnly(); } catch { }
    renderModal();
    try { if (typeof activePanelRefresh === 'function') activePanelRefresh('archive'); } catch {}
  }
  function cancelTask() {
    const task = pendingTask;
    if (!task) return;
    pendingTask = null; busy = false;
    clearTimeout(task.timer);
    task.cancel?.();
  }
  function updateHidden(row, i, hidden, id) {
    row.is_system = !!hidden;
    if (id) { row.extra = { ...row.extra, hemini_archive: id }; }
    else if (row.extra?.hemini_archive) delete row.extra.hemini_archive;
    try {
      const el = D.querySelector('.mes[mesid="' + i + '"]');
      el?.setAttribute('is_system', hidden ? 'true' : 'false');
    } catch { }
  }

  // 新卷持久化短指纹。删楼、编辑或换分支时从第一处不一致开始失效，不能靠楼数长回来自动复活。
  // 旧卷无指纹时只信任当前页已观察到的楼层，不把重排后的索引当作所有权。
  function restoreState(chat,store) {
    const pc=externalProtocol?.getConfig?.();
    if (pc?.mode!=='full' || !pc.keepState) return;
    // 每卷只记对应状态最后一次出现的楼号，不缓存状态值。能恢复的必须仍是本卷亲自隐藏的原候选。
    const owned=new Map();
    let first=chat.length;
    for (const v of getActiveVolumes(store,chat.length)) {
      if (!v.id || !Array.isArray(v.stateCandidates) || !Array.isArray(v.sources) || !Array.isArray(v.hiddenIds)) continue;
      for (const i of v.stateCandidates) {
        if (!Number.isInteger(i) || i<v.from || i>v.to) continue;
        const row=chat[i], n=v.hiddenIds.indexOf(i);
        if (n<0 || !row?.is_system || row.is_user || row.extra?.hemini_archive!==v.id || sourceStamp(row)!==v.sources[n]) continue;
        owned.set(i,v);
        first=Math.min(first,i);
      }
    }
    if (!owned.size) return;
    for (const i of HeminiTurnState.protect(chat,first,owned,chat.length-1,HeminiTurnState.stateKeys(getCtx()))) {
      const v=owned.get(i);
      if (!v) continue;
      v.stateKeptIds=[...new Set([...(Array.isArray(v.stateKeptIds)?v.stateKeptIds:[]),i])];
      updateHidden(chat[i],i,false);
    }
  }

  function validateSources() {
    const ctx = getCtx(), chat = ctx?.chat, store = getStore();
    if (!isHemini(ctx) || !store || !Array.isArray(chat)) return;
    let invalid = false;
    const restore = new Set(), old = new Set();
    for (const v of store.volumes) {
      if (!v || typeof v !== 'object') continue;
      const observed = bindings.get(v), ids = Array.isArray(v.hiddenIds) ? v.hiddenIds : [];
      invalid ||= !!v.invalid || v.to >= chat.length || ids.some((i, n) => {
        if (!Number.isInteger(i) || i <= 0 || !chat[i]) return true;
        const stamp = v.sources?.[n] || observed?.[n]?.stamp;
        return !!stamp && stamp !== sourceStamp(chat[i]);
      });
      if (!invalid) continue;
      v.invalid = true;
      if (v.id) restore.add(v.id);
      if (!v.sources && observed) for (const item of observed) if (item.row) old.add(item.row);
    }
    if (invalid) for (let i = 1; i < chat.length; ++i) {
      const row = chat[i];
      if (row && (restore.has(row.extra?.hemini_archive) || old.has(row) && row.is_system)) updateHidden(row, i, false);
    }
    restoreState(chat,store);
  }

  async function applyChange(task, patch, ids = [], owner = '') {
    if (!validTask(task)) throw new ArchiveError('档案已变更');
    const { ctx, chat, metadata } = task;
    const before = metadata.hemini_summary;
    const next = { version: 1, ...before, ...patch };
    const flags = [];
    const save = ctx.saveChat || ctx.saveChatConditional || ctx.saveMetadata;
    if (typeof save !== 'function') throw new ArchiveError('酒馆没有保存接口');
    try {
      metadata.hemini_summary = next;
      for (const i of ids) {
        if (!Number.isInteger(i) || i < 1 || !chat[i]) continue;
        const row = chat[i], original = { row, i, system: row.is_system, had: Object.hasOwn(row, 'is_system'), extra: row.extra,
          hadExtra: Object.hasOwn(row, 'extra'), archive: row.extra?.hemini_archive };
        flags.push(original);
        updateHidden(row, i, !!owner, owner === true ? next.volumes.find(v => v.hiddenIds?.includes(i))?.id : owner);
      }
      syncInjection();
      // 当前酒馆的 saveMetadata 和 saveChat 同源。只请求一次，不把无返回值视为磁盘回执。
      if (await save.call(ctx) === false) throw new ArchiveError('保存失败');
    } catch (error) {
      task.failure = '酒馆保存失败，请检查存档。';
      if (metadata.hemini_summary === next) {
        if (before === undefined) delete metadata.hemini_summary;
        else metadata.hemini_summary = before;
        for (const f of flags) {
          const { row, i } = f;
          if (row.is_system !== !!owner) continue;
          if (isCurrent(task) && chat[i] === row) updateHidden(row, i, f.system, f.archive);
          if (f.had) row.is_system = f.system;
          else delete row.is_system;
          if (f.archive && f.extra) f.extra.hemini_archive = f.archive;
          if (f.hadExtra) row.extra = f.extra;
          else delete row.extra;
        }
        if (isCurrent(task)) syncInjection();
      }
      throw error;
    }
  }

  // 状态楼照常入卷和校验来源。只推迟隐藏，避免跳过旧楼，日后把旧事件当成新进展再次归档。
  // 新一卷保存时，只有原卷、原楼和当前候选仍完全匹配，才允许让位给更新的可见记录。
  function stateRetention(chat, prior, vol) {
    const pc=externalProtocol?.getConfig?.();
    const waiting = new Map();
    let first=vol.from;
    for (const v of prior) {
      if (!Array.isArray(v.stateKeptIds) || !Array.isArray(v.hiddenIds) || !Array.isArray(v.sources)) continue;
      for (const i of v.stateKeptIds) {
        const m=chat[i], n=v.hiddenIds.indexOf(i);
        if (!Number.isInteger(i) || i<1 || i>=vol.from || n<0 || !m || m.is_user || m.is_system ||
            m.extra?.hemini_archive || sourceStamp(m)!==v.sources[n]) continue;
        waiting.set(i,v);
        first=Math.min(first,i);
      }
    }
    const keys=HeminiTurnState.stateKeys(getCtx());
    const keep=pc?.mode==='full' && pc.keepState ? HeminiTurnState.protect(chat,first,null,chat.length-1,keys) : new Set();
    if (pc?.mode==='full' && pc.keepState) {
      const local=HeminiTurnState.protect(chat,vol.from,null,vol.to,keys);
      vol.stateCandidates=vol.hiddenIds.filter(i=>local.has(i));
    }
    const held=vol.hiddenIds.filter(i=>keep.has(i));
    if (held.length) vol.stateKeptIds=held;
    const hide=vol.hiddenIds.filter(i=>!keep.has(i));
    const volumes=prior.map(v=>{
      if (!Array.isArray(v.stateKeptIds)) return v;
      const active=[];
      for (const i of v.stateKeptIds) if (waiting.get(i)===v) {
        if (keep.has(i)) active.push(i);
        else hide.push(i);
      }
      const priorCandidates=Array.isArray(v.stateCandidates)?v.stateCandidates:[];
      return {...v,stateKeptIds:active,stateCandidates:[...new Set([...priorCandidates,...v.stateKeptIds])]};
    });
    return {volumes:[...volumes,vol],hide,held:held.length};
  }

  async function summarizeNow(isAuto) {
    if (busy) return { ok: false, msg: '正在总结中，请稍候' };
    const ctx = getCtx();
    const chat = ctx && Array.isArray(ctx.chat) ? ctx.chat : [];
    const cfg = readCfg();
    if (!isHemini(ctx) || !ctx?.chatMetadata) return { ok: false, msg: '当前聊天未使用 Hemini 或没有可用档案' };
    const batch = nextBatch(cfg, chat, isAuto);
    if (!batch.length) {
      const m = '暂无可总结旧楼（始终保留开场白与最近 ' + cfg.keepRecent + ' 楼）';
      if (!isAuto) setModalStatus(m, false);
      return { ok: false, msg: m };
    }
    const signature = batch.map(i => i + '/' + sourceStamp(chat[i])).join('|');
    const retryKey = summaryTarget(ctx,cfg) + '|' + signature;
    if (isAuto && lastFailedBatch === retryKey) return { ok: false, msg: '上次未成功，已保留原文' };
    const task = beginTask(ctx);
    setModalStatus('正在总结第 ' + batch[0] + '～' + batch[batch.length - 1] + ' 楼（共 ' + batch.length + ' 条）…', false);
    try { quickBar.renderOnly(); } catch { }
    renderModal();

    try {
      const store = getStore();
      const prevLedger = effectiveLedger(store, chat.length);
      const ledgerBlock = LEDGER_FIELDS.map(([k, label]) => '- ' + label + '：' + (prevLedger[k] || '暂无')).join('\n');
      const transcript = batch.map(idx => {
        const m = chat[idx];
        const who = m.is_user ? (m.name || '玩家') : (m.name || '角色');
        const cleaned = stripDirtyTags(m.mes || '');
        return '[第 ' + idx + ' 楼 · ' + who + ']\n' + cleaned;
      }).join('\n\n');

      const sysPrompt =
        '你是严谨的小说剧情档案员。你的任务是把一批旧对话压缩为客观、准确、防失忆的分卷纪要，并基于已有长期账本做增量更新。\n' +
        '核心要求：\n' +
        '1. 只输出纯 JSON 对象，不要额外寒暄或解释，字段固定为：{"volume_summary":"...","ledger":{"timePlace":"...","relations":"...","inventory":"...","promises":"...","blindspots":"..." } }\n' +
        '2. volume_summary：用 240～420 字按因果顺序写清本批次发生的具体事件、冲突结果、关键承诺与情绪转折，保留准确人名、地名、道具名与数字，不要用空洞抒情概括。\n' +
        '3. ledger：对照旧账本做增量合并更新——已发生变化的更新为最新状态，仍有效且本批次未提及的旧物品、旧约定、旧伏笔和限知秘密必须保留，不要静默删失；已兑现或失效的才移除或标为已结案。\n' +
        '4. blindspots 专记物理限知边界（例如某角色不知道的秘密或主角未公开的底牌），避免后续角色穿帮。';

      const userPrompt =
        '【当前已有长期状态账本】\n' + ledgerBlock + '\n\n' +
        '【本批次待归档楼层（第 ' + batch[0] + '～' + batch[batch.length - 1] + ' 楼）】\n' + transcript + '\n\n' +
        '请输出严格 JSON：';

      const controller = typeof W.AbortController==='function' ? new W.AbortController() : null;
      const raw = await Promise.race([callSummaryModel(sysPrompt, userPrompt, cfg,controller?.signal)
        .catch(error=>{ throw serviceFailure(error); }), new Promise((_, reject) => {
        task.cancel = (timeout=false) => {
          reject(new ArchiveError(timeout ? '等待总结超过 90 秒，请稍后再试或减少每卷消息数。' : '总结任务已过期'));
          controller?.abort();
        };
        task.timer = setTimeout(()=>task.cancel(true), 90000);
      })]);
      clearTimeout(task.timer);
      if (!validTask(task) || signature !== nextBatch(cfg, chat, isAuto).map(i => i + '/' + sourceStamp(chat[i])).join('|') ||
          JSON.stringify(cfg) !== JSON.stringify(readCfg())) throw new ArchiveError('聊天、资料或总结设置已变，忽略旧回执');
      const parsed = parseSummaryJson(raw);

      // 只在结果有效且仍属于同一聊天时提交。
      const mergedLedger = { ...prevLedger };
      for (const [k] of LEDGER_FIELDS) {
        if (parsed.ledger[k]) mergedLedger[k] = parsed.ledger[k];
      }
      let id;
      do { id = 'vol_' + Date.now() + '_' + (++volumeSerial); }
      while (store?.volumes.some(v => v?.id === id));
      const vol = {
        id,
        from: batch[0],
        to: batch[batch.length - 1],
        hiddenIds: batch.slice(),
        summary: parsed.volume_summary,
        prevLedger,
        createdAt: Date.now(),
        sources: batch.map(i => sourceStamp(chat[i])),
      };
      const {volumes,hide,held}=stateRetention(chat,getActiveVolumes(store,chat.length),vol);
      await applyChange(task,{volumes,ledger:mergedLedger},hide,true);
      lastFailedBatch = '';
      if (!isCurrent(task)) return { ok: true, msg: '已提交原聊天的归档' };

      const okMsg = (held ? '已归档第 ' : '已归档并隐藏第 ') + batch[0] + '～' + batch[batch.length - 1] +
        ' 楼（共 ' + batch.length + ' 条）' + (held ? '，其中 ' + held + ' 条保留最新状态' : '');
      setModalStatus(okMsg, false);
      if (isAuto) {
        try { quickBar.flash('自动总结完成：' + batch[0] + '～' + batch[batch.length - 1] + ' 楼已隐藏'); } catch { }
      }
      return { ok: true, msg: okMsg };
    } catch (err) {
      const errMsg = '第 ' + batch[0] + '～' + batch.at(-1) + ' 楼未归档，原文已保留。' +
        (task.failure || (err instanceof ArchiveError ? err.message : '处理档案时出错，请检查现有纪要和长期账本。'));
      if (!isCurrent(task)) return { ok: false, msg: errMsg };
      if (isAuto) lastFailedBatch = retryKey;
      setModalStatus(errMsg, true);
      if (isAuto) {
        try { quickBar.flash('自动总结失败，旧楼未改动'); } catch { }
      }
      return { ok: false, msg: errMsg };
    } finally {
      finishTask(task);
    }
  }

  async function editArchive(make) {
    if (busy) return;
    const ctx = getCtx();
    if (!isHemini(ctx) || !ctx?.chatMetadata) return;
    const task = beginTask(ctx);
    try {
      const store = getStore(), chat = ctx.chat;
      const volumes = getActiveVolumes(store, chat.length);
      const ledger = effectiveLedger(store, chat.length);
      const change = make({ store, volumes, ledger, chat });
      if (!change) return;
      await applyChange(task, { volumes, ledger, ...change.patch }, change.ids, change.owner);
      if (isCurrent(task)) {
        change.onSaved?.();
        setModalStatus(change.text, false);
      }
    } catch {
      if (isCurrent(task)) setModalStatus('档案未能保存，已保留原设置。', true);
    } finally { finishTask(task); }
  }

  function undoLastVolume() {
    return editArchive(({ store, volumes, chat }) => {
      if (!store?.volumes.length) return;
      const vol = volumes.pop();
      if (!vol) return { text: '已清理过期卷并回退账本状态' };
      const ids = (Array.isArray(vol.hiddenIds) ? vol.hiddenIds : []).filter((i, n) =>
        !vol.sources || chat[i]?.extra?.hemini_archive === vol.id && sourceStamp(chat[i]) === vol.sources[n]);
      return { ids, patch: { ledger: { ...emptyLedger(), ...vol.prevLedger } },
        text: '已撤销第 ' + vol.from + '～' + vol.to + ' 楼归档，并恢复对应原文楼层' };
    });
  }
  function repairHiddenFloors() {
    return editArchive(({ store, chat }) => {
      const ids = getLeakedFloors(store, chat);
      if (!ids.length) return;
      return { ids, owner: true, text: '已补齐隐藏 ' + ids.length + ' 条已归档旧楼' };
    });
  }
  function pruneFutureVolumes() {
    return editArchive(({ store, volumes }) => {
      if (!store) return;
      return { text: '已清理 ' + (store.volumes.length - volumes.length) + ' 条失效卷并回退账本' };
    });
  }
  const volumeKey = v => JSON.stringify([v.id ?? null, v.from, v.to]);
  // 模型写入与手工编辑共用同一处存盘及回滚。界面仅提交改过的字段，允许翻页后合并保存。
  function saveManualEdits(edits, onSaved) {
    if (!edits.size) return;
    return editArchive(({ volumes, ledger }) => {
      for (const [k] of LEDGER_FIELDS) {
        const key = 'ledger/' + k;
        if (edits.has(key)) ledger[k] = edits.get(key).trim();
      }
      let restored = false;
      const updated = volumes.map(v => {
        const key = volumeKey(v), note = 'vol/' + key, pin = 'pin/' + key;
        if (!edits.has(note) && !edits.has(pin)) return v;
        const next = { ...v };
        if (edits.has(note)) {
          const text = edits.get(note).trim();
          if (text) next.summary = text;
          else restored = true;
        }
        if (edits.has(pin)) {
          if (edits.get(pin)) next.pinned = true;
          else delete next.pinned;
        }
        return next;
      });
      return { patch: { volumes: updated }, text: restored ? hintOf('blank') : '已保存修改。', onSaved };
    });
  }
  function archiveView() {
    const cfg = readCfg(), ctx = getCtx(), chat = ctx?.chat || [];
    const store = getStore(), vols = getActiveVolumes(store, chat.length);
    const plan = ctx && getMemoryPlan(ctx);
    const badge = getBadge();
    return { cfg, badge, vols, ledger:effectiveLedger(store,chat.length),
      pool:new Set((plan?.pool || []).map(item => item.vol)), count:badge.batchCount, busy };
  }
  // 只读页仅提取当前聊天仍有效的分卷和账本。不要把楼层正文、来源指纹或其他卡的存档交给模板。
  function album() {
    const ctx = getCtx(), n = ctx?.chat?.length || 0;
    const s = isHemini(ctx) ? getStore() : null;
    const ledger = effectiveLedger(s, n);
    const text = value => typeof value === 'string' ? value.trim() : '';
    return {
      fields: LEDGER_FIELDS.map(([key, title]) => ({key,title,text:text(ledger[key])})),
      volumes: getActiveVolumes(s,n).map(({from,to,summary,pinned}) => ({from,to,summary:text(summary),pinned:pinned === true})),
    };
  }
  const { openModal, closeModal, renderModal, setModalStatus } = createArchiveUI({
    fields: LEDGER_FIELDS, volumeKey, view: archiveView, profiles: listConnectionProfiles,
    prepare: () => syncInjection(), updateCfg, setModel: customModel => writeCfg({ ...readCfg(), customModel }), save: saveManualEdits, run: () => summarizeNow(false),
    undo: undoLastVolume, repair: repairHiddenFloors, prune: pruneFutureVolumes,
  });

  function scheduleAutoCheck() {
    if (autoTimer) { try { clearTimeout(autoTimer); } catch { } autoTimer = null; }
    if (runtimeDisposed || busy) return;
    const cfg = readCfg();
    if (!cfg.autoEnabled) return;
    const scheduled = chatKey(getCtx());
    autoTimer = setTimeout(async () => {
      autoTimer = null;
      if (runtimeDisposed || busy) return;
      const liveCfg = readCfg();
      if (!liveCfg.autoEnabled) return;
      // 检查是否仍在生成中（避免与流式输出冲突）
      const stopBtn = D.getElementById('mes_stop');
      if (stopBtn && stopBtn.offsetParent !== null && W.getComputedStyle(stopBtn).display !== 'none') return;
      const liveEnv = await adapter.load().catch(() => null);
      if (!liveEnv || !liveEnv.isHemini || scheduled !== chatKey(getCtx()) || runtimeDisposed) return;
      if (readCfg().autoEnabled) await summarizeNow(true);
    }, 1500);
  }

  function start() {
    validateSources();
    syncInjection();
    const ctx = getCtx();
    const es = ctx && ctx.eventSource;
    const et = ctx && ctx.eventTypes;
    if (es && typeof es.on === 'function' && et) {
      const onChatSync = () => {
        validateSources();
        syncInjection();
        try { quickBar.renderOnly(); } catch { }
        try { if (typeof activePanelRefresh === 'function') activePanelRefresh('archive'); } catch {}
      };
      // MVU 更新变量时会重绘同一楼。只让新收件对应的候选触发一次自动总结。
      let pendingRender;
      const onReceived = id => {
        const msg = getCtx()?.chat?.[id];
        pendingRender = msg && !msg.is_user && !msg.is_system ? { msg, swipe: msg.swipe_id } : null;
      };
      if (et.MESSAGE_RECEIVED) {
        es.on(et.MESSAGE_RECEIVED, onReceived);
        cleanupFns.push(() => { try { (es.removeListener || es.off)?.call(es, et.MESSAGE_RECEIVED, onReceived); } catch { } });
      }
      const onAiRendered = id => {
        syncInjection();
        try { quickBar.renderOnly(); } catch { }
        if (et.MESSAGE_RECEIVED) {
          const chat = getCtx()?.chat, msg = chat?.[id];
          if (!pendingRender || pendingRender.msg !== msg || pendingRender.swipe !== msg.swipe_id ||
              id !== chat.length - 1) return;
          pendingRender = null;
        }
        scheduleAutoCheck();
      };
      if (et.CHARACTER_MESSAGE_RENDERED) {
        es.on(et.CHARACTER_MESSAGE_RENDERED, onAiRendered);
        cleanupFns.push(() => { try { (es.removeListener || es.off)?.call(es, et.CHARACTER_MESSAGE_RENDERED, onAiRendered); } catch { } });
      }
      const onSwitch = () => {
        pendingRender = null;
        clearTimeout(autoTimer); autoTimer = null;
        cancelTask(); closeModal(); lastFailedBatch = '';
        onChatSync();
      };
      for (const ev of [et.CHAT_CHANGED, et.OAI_PRESET_CHANGED_AFTER].filter(Boolean)) {
        es.on(ev, onSwitch);
        cleanupFns.push(() => { try { (es.removeListener || es.off)?.call(es, ev, onSwitch); } catch { } });
      }
      for (const ev of [et.MESSAGE_DELETED, et.MESSAGE_SWIPED, et.MESSAGE_EDITED, et.MESSAGE_UPDATED, et.MESSAGE_SWIPE_DELETED].filter(Boolean)) {
        es.on(ev, onChatSync);
        cleanupFns.push(() => { try { (es.removeListener || es.off)?.call(es, ev, onChatSync); } catch { } });
      }
    }
    cleanupFns.push(() => {
      if (autoTimer) { try { clearTimeout(autoTimer); } catch { } autoTimer = null; }
      cancelTask(); closeModal();
      const c = getCtx();
      if (c && typeof c.setExtensionPrompt === 'function') {
        try { c.setExtensionPrompt(SUMMARY_EXT_KEY, '', 0, 0, false, 0); } catch { }
      }
    });
  }

  return { start, syncInjection, prepareArchive, getMemoryPlan, recall, hasArchive: () => !!memoryPlan, getRevision: () => revision, isBusy: () => busy, getBadge, album, openModal, closeModal, summarizeNow, undoLastVolume, pruneFutureVolumes, repairHiddenFloors, buildArchiveText, readCfg, writeCfg, updateCfg, listProfiles: listConnectionProfiles };
})();
