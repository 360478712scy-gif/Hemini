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
  let modalHost = null, releaseTheme, restoreFocus;
  let modalRoot = null;
  let modalStatus = { text: '', err: false };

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
      for (const idx of ids) {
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

  // 以整楼为最小单位，保留超长楼、媒体及工具记录。自动总结一次只请求一批。
  function candidates(cfg, chat, countAll = false) {
    const batch = [], old = collectBatch(cfg.keepRecent);
    let size = 0, eligible = 0;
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
      if (!info.length || length > 24000) continue;
      eligible++;
      size += length;
      if (size <= 24000 && eligible <= cfg.batchSize) batch.push(i);
      if (!countAll && eligible >= cfg.batchSize) break;
    }
    return { batch, eligible, skipped: old.length - eligible };
  }
  function nextBatch(cfg, chat, requireFull = false) {
    const { batch, eligible } = candidates(cfg, chat);
    return requireFull && eligible < cfg.batchSize ? [] : batch;
  }

  function stripDirtyTags(raw) {
    // 扫描一次，只移走完整模块。未闭合的标签不会吞掉后面的剧情。
    const src = String(raw || '');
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

  function buildArchiveText(store, chatLen) {
    if (!store) return '';
    const vols = getActiveVolumes(store, chatLen);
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

  function syncInjection() {
    const ctx = getCtx();
    if (!ctx || typeof ctx.setExtensionPrompt !== 'function') return;
    const chat = Array.isArray(ctx.chat) ? ctx.chat : [];
    const store = getStore();
    const xml = isHemini(ctx) ? buildArchiveText(store, chat.length) : '';
    revision = heminiStamp(xml);
    for (const v of getActiveVolumes(store, chat.length)) if (!bindings.has(v)) {
      const ids = Array.isArray(v.hiddenIds) ? v.hiddenIds : [];
      bindings.set(v, ids.map(i => ({ row: chat[i], stamp: sourceStamp(chat[i]) })));
    }
    // position=0 (IN_PROMPT) 注入在 main 之后、chatHistory 之前的稳定系统区，不干扰近因规则且享前缀缓存
    try { ctx.setExtensionPrompt(SUMMARY_EXT_KEY, xml, 0, 0, false, 0); } catch { }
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

  function extractServiceText(res) {
    if (typeof res === 'string') return res;
    if (res && typeof res.content === 'string') return res.content;
    if (res && res.choices && res.choices[0] && res.choices[0].message) return String(res.choices[0].message.content || '');
    return '';
  }

  async function callSummaryModel(systemPrompt, userPrompt, cfg) {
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
      }, {}, true);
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
    if (isAuto && lastFailedBatch === signature) return { ok: false, msg: '上次未成功，已保留原文' };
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

      const raw = await Promise.race([callSummaryModel(sysPrompt, userPrompt, cfg), new Promise((_, reject) => {
        task.cancel = () => reject(new ArchiveError('总结任务已过期'));
        task.timer = setTimeout(task.cancel, 90000);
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
      await applyChange(task, { volumes: [...getActiveVolumes(store, chat.length), vol], ledger: mergedLedger }, batch, vol.id);
      lastFailedBatch = '';
      if (!isCurrent(task)) return { ok: true, msg: '已提交原聊天的归档' };

      const okMsg = '已归档并隐藏第 ' + batch[0] + '～' + batch[batch.length - 1] + ' 楼（共 ' + batch.length + ' 条）';
      setModalStatus(okMsg, false);
      if (isAuto) {
        try { quickBar.flash('自动总结完成：' + batch[0] + '～' + batch[batch.length - 1] + ' 楼已隐藏'); } catch { }
      }
      return { ok: true, msg: okMsg };
    } catch (err) {
      const errMsg = '本次总结未完成，保留原对话。' + (task.failure || (err instanceof ArchiveError ? err.message : '请核对模型配置、返回格式或聊天是否变化。'));
      if (!isCurrent(task)) return { ok: false, msg: errMsg };
      if (isAuto) lastFailedBatch = signature;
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
      if (isCurrent(task)) setModalStatus(change.text, false);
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
  function saveManualEdits() {
    if (!modalRoot) return;
    return editArchive(({ volumes, ledger }) => {
      for (const [k] of LEDGER_FIELDS) {
        const ta = modalRoot.querySelector('textarea[data-ledger="' + k + '"]');
        if (ta) ledger[k] = ta.value.trim();
      }
      const fields = [...modalRoot.querySelectorAll('textarea[data-vol]')];
      const updated = volumes.map(v => {
        const ta = fields.find(el => el.dataset.vol === String(v.id));
        return ta ? { ...v, summary: ta.value.trim() } : v;
      });
      return { patch: { volumes: updated }, text: '修改已提交，下轮会使用新档案。' };
    });
  }

  function setModalStatus(text, err) {
    modalStatus = { text: text || '', err: !!err };
    if (!modalRoot) return;
    const el = modalRoot.getElementById('sum-msg');
    if (el) {
      el.className = 'sum-msg' + (modalStatus.err ? ' err' : '');
      el.textContent = modalStatus.text;
    }
  }

  function closeModal() {
    if (modalHost) {
      try {
        const d = modalRoot && modalRoot.querySelector('dialog');
        if (d && d.open) d.close();
      } catch { }
      try { modalHost.remove(); } catch { }
      releaseTheme?.(); releaseTheme = null;
      modalHost = null;
      modalRoot = null;
      restoreFocus?.(); restoreFocus = null;
    }
  }

  function renderModal() {
    if (!modalHost || !modalRoot) return;
    const cfg = readCfg();
    const badge = getBadge();
    const ctx = getCtx();
    const chat = ctx && Array.isArray(ctx.chat) ? ctx.chat : [];
    const store = getStore() || { ledger: emptyLedger(), volumes: [] };
    const vols = getActiveVolumes(store, chat.length);
    const effLedger = effectiveLedger(store, chat.length);
    const profiles = listConnectionProfiles();
    const count = badge.batchCount;
    // 控件刷新不能丢掉同一聊天内正在改的账本和纪要。按卷 ID 匹配，不按位置覆盖新卷。
    const keyOf = el => el?.dataset?.ledger ? 'ledger/' + el.dataset.ledger :
      el?.dataset?.vol ? 'vol/' + el.dataset.vol : el?.dataset?.sa;
    const focused = modalRoot.activeElement, focusKey = keyOf(focused);
    const edits = new Map();
    for (const ta of modalRoot.querySelectorAll('textarea')) {
      if (ta.value !== ta.defaultValue) edits.set(keyOf(ta), ta.value);
    }

    const sub = modalRoot.getElementById('sum-sub');
    if (sub) {
      sub.textContent = '已归档 ' + badge.volumeCount + ' 卷 · 已隐藏 ' + badge.hiddenCount + ' 楼 · 活跃 ' + badge.activeCount + ' 楼 · 待总结 ' + badge.pendingCount + '/' + badge.batchSize + ' 楼' +
        (badge.skippedCount ? ' · 跳过 ' + badge.skippedCount + ' 楼（附件、工具、空白或过长）' : '');
    }

    const banners = [];
    if (badge.leakCount > 0) {
      banners.push(
        '<div class="sum-banner"><span>检测到 ' + badge.leakCount + ' 条已总结旧楼处于可见状态，可能与摘要重复发给模型。</span>' +
        '<button type="button" class="quiet" data-sa="repair">重新隐藏</button></div>'
      );
    }
    if (badge.staleCount > 0) {
      banners.push(
        '<div class="sum-banner"><span>旧楼已变动，已停用 ' + badge.staleCount + ' 卷过期纪要。</span>' +
        '<button type="button" class="quiet grave" data-sa="prune">清理过期卷</button></div>'
      );
    }

    const selVal = cfg.modelMode === 'profile' && cfg.profileId
      ? ('profile:' + cfg.profileId)
      : (cfg.modelMode === 'custom' ? 'custom' : 'main');
    const missingProfile = cfg.modelMode === 'profile' && !profiles.some(pr => pr.id === cfg.profileId);
    const profOpts =
      (missingProfile ? '<option value="" selected disabled>原连接不可用，请重选</option>' : '') +
      '<option value="main"' + (selVal === 'main' && !missingProfile ? ' selected' : '') + '>跟随当前主模型（默认）</option>' +
      '<option value="custom"' + (selVal === 'custom' ? ' selected' : '') + '>同渠道自定义模型 ID…</option>' +
      profiles.map(pr => {
        const val = 'profile:' + pr.id;
        const lbl = '连接配置：' + pr.name + (pr.model ? (' (' + pr.model + ')') : '');
        return '<option value="' + esc(val) + '"' + (selVal === val ? ' selected' : '') + '>' + esc(lbl) + '</option>';
      }).join('');

    const ledgerHtml = LEDGER_FIELDS.map(([k, label, ph]) =>
      '<div class="sum-field">' +
        '<label for="field-' + k + '">' + esc(label) + '</label>' +
        '<textarea id="field-' + k + '" data-ledger="' + k + '" placeholder="' + esc(ph) + '">' + esc(effLedger[k] || '') + '</textarea>' +
      '</div>'
    ).join('');

    const volsHtml = vols.length
      ? vols.map((v, i) =>
          '<div class="sum-vol">' +
            '<div class="sum-vol-hd"><b>第 ' + (i + 1) + ' 卷 · 第 ' + v.from + '～' + v.to + ' 楼</b><small>已隐藏 ' + ((v.hiddenIds && v.hiddenIds.length) || (v.to - v.from + 1)) + ' 条旧消息</small></div>' +
            '<textarea aria-label="第 ' + (i + 1) + ' 卷纪要" data-vol="' + esc(v.id) + '">' + esc(v.summary || '') + '</textarea>' +
          '</div>'
        ).join('')
      : '<div class="sum-empty">当前聊天尚无归档分卷。保留近期原文后，攒够 ' + cfg.batchSize + ' 楼旧消息即可自动归档，需先开启自动总结。</div>';

    const body = modalRoot.getElementById('sum-body');
    const scroll = body?.scrollTop || 0;
    if (body) {
      body.innerHTML =
        banners.join('') +
        '<div class="sec-lbl">总结设置</div>' +
        '<div class="sum-cfg">' +
          '<div class="set-row">' +
            '<div class="set-copy"><span class="set-title"><b>自动总结</b></span><small>每归档一批，额外调用一次模型。</small></div>' +
            '<button type="button" class="sw-btn' + (cfg.autoEnabled ? ' active' : '') + '" role="switch" aria-checked="' + (cfg.autoEnabled ? 'true' : 'false') + '" data-sa="toggleAuto" aria-label="自动总结"><span aria-hidden="true" class="sw-knob"></span></button>' +
          '</div>' +
          '<div class="set-row stack-sm">' +
            '<div class="set-copy"><span class="set-title"><b>总结模型</b></span><small>可用主模型，也可以单独指定。</small></div>' +
            '<div class="sum-model-col">' +
              '<select class="sum-select" data-sa="modelSel" aria-label="总结模型">' + profOpts + '</select>' +
              (cfg.modelMode === 'custom'
                ? '<input type="text" class="sum-input" data-sa="customModel" aria-label="自定模型 ID" value="' + esc(cfg.customModel) + '" placeholder="填模型 ID，如 gemini-helium">'
                : '') +
            '</div>' +
          '</div>' +
          '<div class="set-row">' +
            '<div class="set-copy"><span class="set-title"><b>每批楼数</b></span><small>每批 6～40 楼。</small></div>' +
            '<div class="sum-step">' +
              '<button type="button" class="plain" data-sa="stepBatch|-2" aria-label="减少触发楼数">−</button>' +
              '<span>' + cfg.batchSize + '</span>' +
              '<button type="button" class="plain" data-sa="stepBatch|2" aria-label="增加触发楼数">+</button>' +
            '</div>' +
          '</div>' +
          '<div class="set-row">' +
            '<div class="set-copy"><span class="set-title"><b>保留近期原文</b></span><small>开场白和最近 4～20 楼保留原文。</small></div>' +
            '<div class="sum-step">' +
              '<button type="button" class="plain" data-sa="stepKeep|-1" aria-label="减少保留楼数">−</button>' +
              '<span>' + cfg.keepRecent + '</span>' +
              '<button type="button" class="plain" data-sa="stepKeep|1" aria-label="增加保留楼数">+</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
        '<div class="sec-lbl">长期账本</div>' +
        '<div class="sum-ledger">' + ledgerHtml + '</div>' +
        '<div class="sec-lbl">分卷纪要</div>' +
        volsHtml;
    }

    const ft = modalRoot.getElementById('sum-ft');
    const hint = !busy && !count ? badge.skippedCount ? '旧楼中含附件、工具、空白或过长内容，已保留原文。' : '开场白和最近 ' + cfg.keepRecent + ' 楼保留原文，暂无可归档的旧楼。' : '';
    if (ft) {
      ft.innerHTML =
        '<span id="sum-msg" role="status" class="sum-msg' + (modalStatus.err ? ' err' : '') + '">' + esc(modalStatus.text || hint) + '</span>' +
        '<div class="sum-acts">' +
          (vols.length ? '<button type="button" class="quiet grave" data-sa="undo"' + (busy ? ' disabled' : '') + '>撤销上卷</button>' : '') +
          '<button type="button" class="plain" data-sa="saveManual"' + (busy ? ' disabled' : '') + '>保存修改</button>' +
          '<button type="button" class="primary" data-sa="runNow"' + (busy || !count ? ' disabled' : '') + '>' + (busy ? '正在总结…' : (count ? '立即总结（' + count + ' 楼）' : '立即总结')) + '</button>' +
        '</div>';
    }
    for (const ta of modalRoot.querySelectorAll('textarea')) {
      const val = edits.get(keyOf(ta));
      if (val !== undefined && val.trim() !== ta.defaultValue) ta.value = val;
    }
    if (focusKey) {
      const next = [...modalRoot.querySelectorAll('[data-sa],textarea')].find(el => keyOf(el) === focusKey);
      if (next && !next.disabled) {
        next.focus({ preventScroll: true });
        if (next.tagName === 'TEXTAREA') next.setSelectionRange(focused.selectionStart, focused.selectionEnd);
      }
    }
    if (body) body.scrollTop = scroll;
  }

  function openModal() {
    if (modalHost) { closeModal(); return; }
    syncInjection();
    modalStatus = { text: '', err: false };
    const stale = D.getElementById(SUMMARY_HOST_ID);
    if (stale) stale.remove();
    restoreFocus = sheetReturnFocus();
    modalHost = D.createElement('div');
    modalHost.id = SUMMARY_HOST_ID;
    releaseTheme = sheetTheme(modalHost);
    modalRoot = modalHost.attachShadow({ mode: 'open' });
    const st = D.createElement('style');
    st.textContent = WINDOW_CSS;
    const dlg = D.createElement('dialog');
    dlg.className = 'hm-sheet hm-archive';
    dlg.setAttribute('aria-label', 'Hemini 剧情总结与防遗忘档案');
    dlg.innerHTML =
      '<div class="dialogue">' +
        '<header><div class="hd-title"><h2 id="sum-title" tabindex="-1">剧情总结档案</h2><span id="sum-sub" class="hd-meta"></span></div><button type="button" class="close-btn" data-sa="close" aria-label="关闭">×</button></header>' +
        '<main id="sum-body" class="detail"></main>' +
        '<footer id="sum-ft" class="modal-foot"></footer>' +
      '</div>';
    modalRoot.append(st, dlg);
    D.body.appendChild(modalHost);

    dlg.addEventListener('pointerdown', () => { modalHost.dataset.input = 'pointer'; });
    dlg.addEventListener('keydown', () => { modalHost.dataset.input = 'keyboard'; });
    dlg.addEventListener('cancel', e => { e.preventDefault(); closeModal(); });
    dlg.addEventListener('click', e => {
      if (e.target === dlg) { closeModal(); return; }
      const btn = e.target && e.target.closest ? e.target.closest('[data-sa]') : null;
      if (!btn || btn.disabled) return;
      const act = btn.getAttribute('data-sa') || '';
      if (act === 'close') { closeModal(); return; }
      if (act === 'toggleAuto') {
        const c = readCfg();
        c.autoEnabled = !c.autoEnabled;
        writeCfg(c);
        setModalStatus(c.autoEnabled ? '已开启自动总结（达标后静默归档并隐藏旧楼）' : '已关闭自动总结', false);
        try { quickBar.renderOnly(); } catch { }
        renderModal();
        return;
      }
      if (act.startsWith('stepBatch|')) {
        const c = readCfg();
        c.batchSize = clampNum(c.batchSize + Number(act.split('|')[1]), 6, 40, 1, 0);
        writeCfg(c);
        try { quickBar.renderOnly(); } catch { }
        renderModal();
        return;
      }
      if (act.startsWith('stepKeep|')) {
        const c = readCfg();
        c.keepRecent = clampNum(c.keepRecent + Number(act.split('|')[1]), 4, 20, 1, 0);
        writeCfg(c);
        try { quickBar.renderOnly(); } catch { }
        renderModal();
        return;
      }
      if (act === 'runNow') { summarizeNow(false); return; }
      if (act === 'undo') { undoLastVolume(); return; }
      if (act === 'repair') { repairHiddenFloors(); return; }
      if (act === 'prune') { pruneFutureVolumes(); return; }
      if (act === 'saveManual') { saveManualEdits(); return; }
    });
    dlg.addEventListener('change', e => {
      const sel = e.target && e.target.matches && e.target.matches('select[data-sa="modelSel"]') ? e.target : null;
      if (sel) {
        const v = String(sel.value || 'main');
        const c = readCfg();
        if (v === 'main') {
          c.modelMode = 'main';
          c.profileId = '';
          setModalStatus('已切回跟随当前主模型', false);
        } else if (v === 'custom') {
          c.modelMode = 'custom';
          c.profileId = '';
          setModalStatus('请填写同渠道轻量模型 ID（如 gemini-helium）', false);
        } else if (v.startsWith('profile:')) {
          c.modelMode = 'profile';
          c.profileId = v.slice(8);
          setModalStatus('已切换 Connection Manager 独立总结连接', false);
        }
        writeCfg(c);
        renderModal();
        return;
      }
      const inp = e.target && e.target.matches && e.target.matches('input[data-sa="customModel"]') ? e.target : null;
      if (inp) {
        const c = readCfg();
        c.customModel = String(inp.value || '').trim();
        writeCfg(c);
        setModalStatus(c.customModel ? ('总结模型已设为：' + c.customModel) : '填入模型 ID 后生效', false);
      }
    });

    renderModal();
    dlg.showModal();
    watchHeminiScroll(dlg);
    const titleEl = modalRoot.getElementById('sum-title');
    if (titleEl) titleEl.focus({ preventScroll: true });
  }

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
      };
      const onAiRendered = () => {
        syncInjection();
        try { quickBar.renderOnly(); } catch { }
        scheduleAutoCheck();
      };
      if (et.CHARACTER_MESSAGE_RENDERED) {
        es.on(et.CHARACTER_MESSAGE_RENDERED, onAiRendered);
        cleanupFns.push(() => { try { (es.removeListener || es.off)?.call(es, et.CHARACTER_MESSAGE_RENDERED, onAiRendered); } catch { } });
      }
      const onSwitch = () => {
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

  return { start, syncInjection, getRevision: () => revision, getBadge, openModal, closeModal, summarizeNow, undoLastVolume, pruneFutureVolumes, repairHiddenFloors, buildArchiveText, readCfg, writeCfg, updateCfg, listProfiles: listConnectionProfiles };
})();
