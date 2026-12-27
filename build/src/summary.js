const summaryEngine = (() => {
  const LEDGER_FIELDS = [
    ['timePlace', '当前时间与地点', '最近一次明确的时间、日期、天气与所处位置'],
    ['relations', '人物关系与态度', '重要角色对主角的称呼、信任/戒备、恩怨与情绪惯性'],
    ['inventory', '关键物品与状态', '持有道具、钱物余额、伤势、能力消耗与已变动的物件'],
    ['promises', '未决约定与伏笔', '尚未兑现的承诺、当前目标、欠账与已埋线索'],
    ['blindspots', '限知边界（保密项）', '谁还不知道什么秘密或底牌，避免后续角色隔空穿帮'],
  ];

  let busy = false, volumeSerial = 0;
  let pendingTask = null, revision = '';
  // 每个聊天、每个总结模型各记一份失败后的退让，刷新或换聊天后接着用。只存计数和固定文案。
  // wait 还要让过几次新回复，limit 是临时缩小的批次，lone 是连着几个单楼没成功。
  const HOLD_KEY = 'hemini-summary-hold-v1';
  const calm = () => ({ count: 0, wait: 0, limit: 0, why: '', good: 0, need: 3, grown: false, marked: false, ok: false, lone: 0, broke: 0, issue: '' });
  let holds = null;
  const bindings = new WeakMap();
  const lengths = new WeakMap();
  // 只允许内部固定的错误说明进入面板，原始网络异常可能含地址、密钥或聊天内容。
  // kind 决定下一步怎么自愈。net 是限流、断网和服务故障，过会儿再试。size 与 blocked 马上换小批。
  // temp 原因不明，连着两次就换小批。fatal 要玩家处理。stale 是被打断，不算失败。
  class ArchiveError extends Error {
    constructor(message, kind = 'temp') { super(message); this.kind = kind; }
  }
  const archiveTool = createArchiveTool(ArchiveError, serviceFailure, LEDGER_FIELDS);
  const independent = createArchiveService(ArchiveError, serviceFailure, extractServiceText, archiveTool, getCtx);
  const isHemini = ctx => Array.isArray(ctx?.chatCompletionSettings?.prompts) && CORE_SIGNATURE_IDS.every(id => ctx.chatCompletionSettings.prompts.some(p => p?.identifier === id));
  // 群聊每说一句都会换当前角色，不能算作换聊天。
  const chatKey = ctx => JSON.stringify([ctx?.chatId ?? ctx?.getCurrentChatId?.(), ctx?.groupId ? null : ctx?.characterId, ctx?.groupId]);
  // 只认说话方和正文。名字、候选号会被同步人设、宿主回填改掉，不代表剧情有变化。
  const textStamp = m => heminiStamp(JSON.stringify([!!m?.is_user, m?.mes]));
  // 存档里的 sources 沿用 1.1.4 的格式，宽松的另存在 prints，任一对得上就算没改。
  // 没刷新的旧页面打开同一聊天时只认旧格式，认不出就会停用整本，再总结一次便会盖掉原有纪要。
  const fullStamp = (m, id = m.swipe_id) => heminiStamp(JSON.stringify([m.is_user, m.name, m.mes, id]));
  const sameSource = (m, v, n) => !!m && [v.sources?.[n], v.prints?.[n]].some(stamp => !!stamp &&
    (stamp === textStamp(m) || [m.swipe_id, null, 0].some(id => stamp === fullStamp(m, id))));
  const markSources = (v, rows) => { v.sources = rows.map(m => fullStamp(m)); v.prints = rows.map(textStamp); };
  const storeStamp = s => heminiStamp(JSON.stringify(s || null));
  let autoTimer = null;
  let memoryPlan = null;
  let archiveSource;
  const capacity = ctx => [ctx.chatCompletionSettings?.openai_max_context,
    ctx.chatCompletionSettings?.openai_max_tokens].join('/');

  function emptyLedger() {
    return { timePlace: '', relations: '', inventory: '', promises: '', blindspots: '' };
  }

  // 设置在本机和酒馆各存一份，换浏览器或设备后照常归档。以改动较新的为准，
  // 避免没刷新的旧页面把关掉的开关改回去。旧版本机设置没有时间，在这台设备上照旧使用。
  function localCfg() {
    try {
      const raw = JSON.parse(W.localStorage.getItem(SUMMARY_CFG_KEY) || 'null');
      return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
    } catch { return null; }
  }
  function sharedCfg() {
    const raw = getCtx()?.extensionSettings?.[SUMMARY_CFG_KEY];
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
  }
  function storedCfg() {
    const here = localCfg(), there = sharedCfg();
    return here && (!there || !here.at || here.at >= (there.at || 0)) ? here : there;
  }
  function shareCfg(raw) {
    try {
      const ctx = getCtx();
      if (!ctx?.extensionSettings || typeof ctx.saveSettingsDebounced !== 'function') return;
      ctx.extensionSettings[SUMMARY_CFG_KEY] = { ...raw };
      ctx.saveSettingsDebounced();
    } catch { }
  }

  function readCfg() {
    const def = { autoEnabled: false, batchSize: 12, keepRecent: 6, modelMode: 'main', profileId: '', customModel: '' };
    try {
      const raw = storedCfg();
      if (raw) {
        const pid = String(raw.profileId || '');
        const cmod = String(raw.customModel || '').trim();
        let mode = raw.modelMode;
        if (mode !== 'main' && mode !== 'profile' && mode !== 'custom' && mode !== 'api') {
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
    const raw = { ...next, at: Date.now() };
    try { W.localStorage.setItem(SUMMARY_CFG_KEY, JSON.stringify(raw)); } catch { }
    shareCfg(raw);
  }

  function updateCfg(patch) {
    const cur = readCfg();
    const merged = { ...cur, ...(patch && typeof patch === 'object' ? patch : {}) };
    const clean = {
      autoEnabled: !!merged.autoEnabled,
      batchSize: clampNum(merged.batchSize ?? 12, 6, 40, 1, 0),
      keepRecent: clampNum(merged.keepRecent ?? 6, 4, 20, 1, 0),
      modelMode: ['profile','custom','api'].includes(merged.modelMode) ? merged.modelMode : 'main',
      profileId: String(merged.profileId || ''),
      customModel: String(merged.customModel || '').trim(),
    };
    if (cur.modelMode === 'api' && clean.modelMode !== 'api') independent.cancelList();
    writeCfg(clean);
    if (clean.autoEnabled !== cur.autoEnabled) saveHold(clean, calm());
    try { quickBar.renderOnly(); } catch { }
    renderModal();
    return clean;
  }

  function getCtx() {
    try { return typeof W.SillyTavern?.getContext === 'function' ? W.SillyTavern.getContext() : null; }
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
    // 中间一卷待重写时，后面的卷仍记着最新账本。只有末尾的卷失效才退回去。分卷始终按剧情先后排列。
    const active = new Set(getActiveVolumes(store, chatLen)), stales = new Set(getStaleFutureVolumes(store, chatLen));
    const last = store.volumes.findLastIndex(v => active.has(v));
    const stale = store.volumes.filter((v, i) => i > last && stales.has(v));
    if (stale.length) {
      const firstStale = stale[0];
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
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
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
    const later = getActiveVolumes(getStore(), chat.length).map(v => v.from);
    const {limit} = readHold(cfg), mark = targetStamp(cfg);
    let size = 0, eligible = 0, full = false, edge = 0;
    for (const i of old) {
      const m = chat[i];
      if (isSkipped(m, mark, later.length) || HeminiResponse.failedHistory(chat,i)) continue;
      if (m.extra?.media?.length || m.extra?.files?.length ||
          Object.getOwnPropertyDescriptor(m.extra || {}, 'image')?.value || Object.getOwnPropertyDescriptor(m.extra || {}, 'file')?.value ||
          m.extra?.tool_calls?.length || m.extra?.tool_invocations?.length ||
          typeof m.mes !== 'string') continue;
      let info = lengths.get(m);
      if (!info || info.source !== m.mes) {
        info = { source: m.mes, length: stripDirtyTags(m.mes,m.is_user).length };
        lengths.set(m, info);
      }
      const length = info.length + String(m.name || '').length + 24;
      if (!info.length) continue;
      eligible++;
      if (full) continue;
      // 补写中间一卷时止步于后一卷，楼号区间不交叉，也不等凑满条数。
      if (!batch.length) edge = Math.min(...later.filter(n => n > i), Infinity);
      else if (i > edge) {
        full = true;
        if (countAll) continue;
        break;
      }
      // 下一楼放不下时不拆楼、不越过它去捡后面的短句。
      if (batch.length && size + length > volumeChars) full = true;
      else {
        batch.push(i);
        size += length;
        full = size >= volumeChars || batch.length === cfg.batchSize;
      }
      if (full && !countAll) break;
    }
    if (batch.length && edge < chat.length) full = true;
    if (limit && batch.length > limit) batch.length = limit;
    return { batch, eligible, skipped: old.length - eligible, threshold, size, ready: full || size >= threshold };
  }
  // 单楼仍总结不了时记在该楼上，每个模型各记一份。改过正文就作废，之后每多三卷再试一次，最多三次。
  const targetStamp = cfg => heminiStamp(summaryTarget(getCtx() || {}, cfg));
  function isSkipped(m, target, volumes) {
    const note = m.extra?.hemini_skip?.[target];
    return !!note && note.s === textStamp(m) && !(note.n < 3 && volumes >= note.at + 3);
  }
  function skipRow(row, cfg, volumes) {
    const target = targetStamp(cfg), prior = row.extra?.hemini_skip || {}, stamp = textStamp(row);
    const n = prior[target]?.s === stamp ? prior[target].n + 1 : 1;
    const others = Object.entries(prior).filter(([k]) => k !== target).slice(-3);
    row.extra = { ...row.extra, hemini_skip: { ...Object.fromEntries(others), [target]: { s: stamp, n, at: volumes } } };
  }
  function readHold(cfg) {
    if (!holds) {
      holds = {};
      try { Object.assign(holds, JSON.parse(W.localStorage.getItem(HOLD_KEY) || '{}')); } catch { }
    }
    return { ...calm(), ...holds[heminiStamp(chatKey(getCtx()) + targetStamp(cfg))] };
  }
  function saveHold(cfg, next) {
    readHold(cfg);
    const key = heminiStamp(chatKey(getCtx()) + targetStamp(cfg));
    delete holds[key];
    if (JSON.stringify(next) !== JSON.stringify(calm())) holds[key] = next;
    holds = Object.fromEntries(Object.entries(holds).slice(-40));
    try { W.localStorage.setItem(HOLD_KEY, JSON.stringify(holds)); } catch { }
  }
  function nextBatch(cfg, chat, requireFull = false) {
    const { batch, ready } = candidates(cfg, chat);
    return requireFull && !ready ? [] : batch;
  }

  function stripDirtyTags(raw, user = false) {
    // 扫描一次，只移走完整模块。未闭合的标签不会吞掉后面的剧情。
    const original = String(raw || '');
    const repair = externalProtocol?.getConfig?.().formatRepair;
    const copy = !user && repair && original.includes('弱副词拐杖') ? heminiChecklistCopy(original,getCtx()?.chatCompletionSettings) : original;
    const text = user || typeof HeminiHistory==='undefined' ? original : HeminiHistory.panels(copy);
    const src = repair ? HeminiDisplay.boundaries(text,!user) : text;
    const re = /<(\/?)(think(?:ing)?|reasoning|lang_draft|options|mind(?:_log|_veil)?|clock|UpdateVariable|StatusPlaceHolderImpl)(?=[\s>]|\/\s*>)[^<>]*>/gi;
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

  // 账本与前一卷的自动写入结果完全一致，才允许用更短的全量原文代替重复转述。
  const ledgerStamp = ledger => heminiStamp(JSON.stringify(LEDGER_FIELDS.map(([k])=>ledger?.[k] || '')));
  function buildArchiveText(store, chatLen, vols = getActiveVolumes(store, chatLen), originals) {
    if (!store) return '';
    const l = effectiveLedger(store, chatLen);
    const hasLedger = LEDGER_FIELDS.some(([k]) => String(l[k] || '').trim());
    if (!vols.length && !hasLedger) return '';
    const lines = ['<hemini_story_archive>', '纪要写当时，账本截至归档。现状以此后原文中同一事项的最新变化为准，区分各人所知。'];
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
        const txt = originals?.get(v) || String(v.summary || '').trim();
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
      let originals;
      if (vols.length === store.volumes.length && vols.length === plan.kept.length &&
          vols.at(-1).autoLedger === ledgerStamp(store.ledger)) {
        // 只比较内容本身，不能靠去掉 XML 标题挤掉本来更短的纪要或账本。
        const cap = Math.min(plan.cap,AstraContext.cost(all));
        const length = AstraContext.cost(vols.map(v=>v.summary).join('\n') +
          LEDGER_FIELDS.map(([k])=>store.ledger?.[k] || '').join('\n'));
        const source = HeminiEvidence.originals(vols,chat,stripDirtyTags,sameSource,cfg.formatRepair,Math.min(cap,length));
        if (source.size === vols.length) {
          const plain = '<hemini_story_archive>\n归档原文，楼号由早到晚。同一事项以所问时点之前的最后一次确认为准。\n' +
            [...source.values()].map(t=>t.slice(t.indexOf('\n')+1)).join('\n') + '\n</hemini_story_archive>';
          if (AstraContext.cost(plain) <= cap) { originals = source; xml = plain; }
        }
      }
      if (!originals) {
        originals = HeminiEvidence.originals(plan.kept,chat,stripDirtyTags,sameSource,cfg.formatRepair);
        xml = buildArchiveText(store,chat.length,plan.kept,originals);
      }
      memoryPlan = { ...plan, token: Symbol('archive'), xml, chat, key: chatKey(ctx), metadata: ctx.chatMetadata,
        evidence:HeminiEvidence.prepare(vols,chat,stripDirtyTags,sameSource,cfg.formatRepair,originals) };
    }
    revision = heminiStamp(all) + (all !== xml ? '/' + heminiStamp(xml) : '');
    for (const v of vols) if (!bindings.has(v)) {
      const ids = Array.isArray(v.hiddenIds) ? v.hiddenIds : [];
      bindings.set(v, ids.map(i => ({ row: chat[i], stamp: textStamp(chat[i]) })));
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
    if (p.xml && rows && !rows.some(r => r.msg.role === 'system' && (r.archive === p.token || r.id === SUMMARY_EXT_KEY && r.msg.content === p.xml))) return null;
    return p;
  }
  function recall(ctx, rows, options) {
    return HeminiMemory.recall(getMemoryPlan(ctx, rows), options);
  }

  function getBadge() {
    const cfg = readCfg();
    const ctx = getCtx();
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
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
      // 换过模型、或已经没有可归档的楼，旧提醒就不再适用。
      issue: pending.batch.length ? readHold(cfg).issue : '',
      rewriteCount: staleVols.filter(v => v.invalid === 'changed').length,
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

  const inputBlocked = '服务商拦截了总结输入，未生成纪要。';
  const outputFiltered = '服务商过滤了总结输出，未写入纪要。';
  const summaryLimit = '总结达到输出上限，未写入可能残缺的纪要。请提高输出上限或减少每卷消息数。';
  function limitFailure(res) {
    const usage = res?.usage ?? res?.usageMetadata;
    const thoughts = usage?.completion_tokens_details?.reasoning_tokens ??
      usage?.output_tokens_details?.reasoning_tokens ?? usage?.thoughtsTokenCount;
    const detail = Number.isSafeInteger(thoughts) && thoughts > 0 ? '本次思考用了 ' + thoughts + ' Token。' : '';
    return new ArchiveError(summaryLimit + detail, 'size');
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
      for (const key of ['name','message','code','type','param']) {
        if (typeof e[key]==='string') clues.push(e[key].slice(0,512));
      }
    }
    const clue=clues.join(' ').toLowerCase();
    // “不支持 safety settings” 与 “prompt 被拦截” 都可能伴随 HTTP 400/403。
    if (/safety[_ -]?settings?|safety[_ -]?parameters?|content[_ -]?filter|安全设置|安全参数/.test(clue)) {
      if (/not (?:allowed|authorized|permitted)|permission|无权|没有权限|forbidden.{0,40}(?:change|modify|configure|set )/.test(clue))
        return new ArchiveError('当前账号无权修改安全设置，请核对连接权限和附加参数。', 'fatal');
      if (/unsupported|not (?:supported|available|recognized)|does(?: not|n['’]t) support|unknown (?:field|name|parameter)|unrecognized|invalid (?:value|parameter|argument)|不支持|参数无效/.test(clue))
        return new ArchiveError('总结模型不支持这项安全参数或参数值无效，请检查连接的附加参数。', 'fatal');
    }
    const known = [
      [/context_length_exceeded|maximum context length|context (?:limit|window).*(?:exceed|too long)|input (?:token count|length).*exceed|prompt (?:is )?too long|上下文.{0,12}(?:超出|超限|过长)/,'输入超过模型容量。请减少每卷消息数，或换用容量更大的总结模型。','size'],
      [/payload too large|request entity too large|(?:http|status) 413\b/,'单次请求太大。请减少每卷消息数后再试。','size'],
      [/insufficient_quota|quota exceeded|exceeded your current quota|额度不足/,'总结模型额度不足，请检查账户额度。','fatal'],
      [/too many requests|rate[_ -]?limit|resource_exhausted|(?:http|status) 429\b|限流/,'请求过于频繁，请稍后再试。','net'],
      [/(?:prompt|input|request) (?:was |is |has been )?(?:blocked|filtered)(?!.*block_reason_unspecified)|block[_ -]?reason["']?\s*[:=]\s*["']?(?:safety|blocklist|prohibited_content|other|image_safety)\b/,inputBlocked,'blocked'],
      [/(?:output|response|completion|candidate) (?:was |is |has been )?(?:filtered|blocked)|finish[_ -]?reason["']?\s*[:=]\s*["']?(?:safety|content_filter|prohibited_content|blocklist|recitation)\b/,outputFiltered,'blocked'],
      [/content[_ -]?filter|prohibited_content|blocked by (?:the )?safety/,'服务商报告内容过滤，未说明发生在输入还是输出。','blocked'],
      [/finish[_ -]?reason["']?\s*[:=]\s*["']?(?:length|max_tokens|max_output_tokens)\b/,summaryLimit,'size'],
      [/profile.{0,60}(?:not found|does not exist)|invalid profile/,'找不到所选的连接配置，请重新选择。','fatal'],
      [/connection manager is not available/,'请先启用酒馆的连接管理扩展。','fatal'],
      [/unauthorized|forbidden|invalid[_ -]?api[_ -]?key|permission_denied|(?:http|status) 40[13]\b/,'未通过验证或没有权限，请检查总结连接和账号权限。','fatal'],
      [/model[_ -]?not[_ -]?found|model.{0,80}(?:does not exist|not found|is not supported)|unknown model/,'找不到可用的总结模型，请核对模型名称和连接。','fatal'],
      [/\bnot found\b|(?:http|status) 404\b/,'找不到接口或模型，请核对连接地址和模型名称。','fatal'],
      [/timeout|timed out|(?:http|status) (?:408|504)\b/,'总结连接超时，请稍后重试。','net'],
      [/failed to fetch|networkerror|network request failed|load failed|econnreset|econnrefused/,'无法连接总结服务，请检查网络和连接设置。','net'],
      [/no candidate|candidate text empty|no message generated/,'总结模型没有返回可用文本。'],
      [/bad request|invalid_request|unprocessable entity|(?:http|status) (?:400|422)\b/,'接口拒绝了这次请求，请核对模型及请求参数。'],
      [/bad gateway|internal server error|service unavailable|(?:http|status) 5\d\d\b/,'总结服务暂时不可用，请稍后再试。','net'],
      [/syntaxerror|invalid json|unexpected (?:token|end of json)/,'无法读取接口返回的数据，请检查连接配置。'],
    ];
    const hit = known.find(([re])=>re.test(clue));
    if ((!hit || hit[2] == null) && !/http (?!400|422)\d{3}|safety|refusal|content_filter/.test(clue) &&
        /\b(?:tools?|tool_choice|tool_config|toolconfig|function[ _-]?calling|functiondeclarations|tool[ _-]?use)\b/.test(clue) &&
        /unsupported|not (?:supported|allowed|permitted|available|recognized)|does(?: not|n['’]t) support|unknown (?:field|name|parameter)|unrecognized|不支持/.test(clue))
      return /tool_choice/.test(clue) ? new ArchiveError('当前归档模型不支持指定工具的方式。','unsupportedTool') :
        new ArchiveError('当前归档模型不支持工具调用。','noTools');
    return new ArchiveError(hit?.[1] || '总结请求失败，未取得具体原因。请查看酒馆后台报错。', hit?.[2] || (/http (?:400|422)\b|invalid_request|unprocessable entity/.test(clue) ? 'config' : undefined));
  }

  // 先读与所选正文对应的结束原因。JSON 恰好闭合也不能覆盖明确的截断标记。
  function extractServiceText(res, ctx) {
    if (typeof res === 'string') return res;
    const choice = res?.choices?.[0], result = res?.results?.[0] ?? res?.[0];
    // 酒馆把 Gemini 的文字包成 choices，把归档函数和参数另放在 responseContent.parts。
    const candidate = res?.candidates?.[0] ?? (res?.responseContent && {content:res.responseContent});
    const feedback = res?.promptFeedback ?? res?.prompt_feedback;
    const block = String((feedback?.blockReason ?? feedback?.block_reason) || '').trim().toLowerCase();
    if (block && !/^(?:block_reason_unspecified|unspecified|0)$/.test(block)) throw new ArchiveError(inputBlocked, 'blocked');
    if (res?.error) throw serviceFailure(res);
    const output = Array.isArray(res?.output) ? res.output.filter(x => x?.type === 'message') : [];
    const blocks = output.flatMap(item => Array.isArray(item.content) ? item.content : []);
    if (blocks.some(b => b?.type === 'refusal')) throw new ArchiveError('模型拒绝生成纪要。','blocked');
    const values = [choice, candidate, res?.responseContent, result, res, ...output].filter(Boolean);
    const reasons = values.flatMap(x => [x.finish_reason, x.finishReason, x.stop_reason, x.native_finish_reason, x.incomplete_details?.reason])
      .filter(x => typeof x === 'string').map(x => x.trim().toLowerCase());
    if (choice?.message?.refusal || reasons.includes('refusal')) throw new ArchiveError('模型拒绝生成纪要。', 'blocked');
    if (reasons.some(r => /^(?:content_filter|safety|prohibited_content|blocked|blocklist|recitation|spii|image_safety|image_prohibited_content)$/.test(r)))
      throw new ArchiveError(outputFiltered, 'blocked');
    if (reasons.includes('model_context_window_exceeded')) throw serviceFailure('context_length_exceeded');
    if (reasons.some(r => /^(?:length|max_tokens|max_output_tokens|max_completion_tokens|max_length)$/.test(r)) ||
        values.some(x => x.truncated === true || x.stopped_limit === true)) throw limitFailure(res);
    if (values.some(x => x.status === 'incomplete') || reasons.some(r => /^(?:error|cancelled|canceled|abort|aborted|incomplete|disconnect(?:ed)?|network_error|timeout)$/.test(r)))
      throw new ArchiveError('总结响应中断，未写入纪要。请稍后重试。');
    const args = archiveTool.read(res,choice,candidate);
    if (args != null) return args;
    // 酒馆只取 Claude 回包的第一块。那一块是思考时外层为空，正文还在原始分块里。
    for (const value of [choice?.message?.content, choice?.text, result?.text, result?.content, res?.content,
      candidate?.content?.parts, candidate?.output, res?.output_text, blocks, res?.text, res?.response]) {
      const text = Array.isArray(value) ? value.filter(x => !x?.thought && (!x?.type || x.type === 'text' || x.type === 'output_text') &&
        typeof x?.text === 'string').map(x => x.text).join('') : value;
      if (typeof text === 'string' && text.trim()) return text;
    }
    // 主模型可能使用酒馆的文本补全接口。保留该接口特有的取文方式。
    return ctx?.extractMessageFromData?.(res, ctx.mainApi) || '';
  }

  function summaryTokens(oai) {
    const cap = Math.floor(Number(oai.openai_max_tokens));
    // 只给单独指定的总结请求留出思考额度，不改正文参数或酒馆的全局上限。
    return Number.isFinite(cap) && cap > 0 ? Math.max(8192, Math.min(cap, 16384)) : 8192;
  }

  function summaryEffort(source, model, options = {}) {
    if (source === 'makersuite' && /^gemini-4(?:-|$)/.test(model)) return { include_reasoning: true };
    const least = options.reasoning_effort === 'min' || options.reasoning_effort === 'minimal';
    // 1.19 的 custom 后端不会转发 PG 的顶层 reasoning_effort。
    // 附加请求体和排除项归玩家，保留原值，避免重排 YAML 或覆盖反代策略。
    // “假流式-”是同一模型的转发方式。“抗截断-”本来就快，降档后实测会漏要点，保持原样。
    if (source === 'custom' && /^(?:假流式-)?pg-gemini-(?!.*lite)[\w.-]+$/i.test(model) &&
        !options.custom_include_body?.trim() && !options.custom_exclude_body?.trim())
      return { custom_include_body: 'reasoning_effort: ' + (least ? 'minimal' : 'low') };
    if (!least && ['makersuite','vertexai'].includes(source) && /^gemini-(?:2\.5|3(?:\.\d+)?)-(?:pro|flash)\b/i.test(model))
      return { reasoning_effort: 'low' };
    return {};
  }

  // 与酒馆的自定义连接一致，只在发往该连接时展开本地宏。独立配置由连接管理器处理。
  function summaryConnection(ctx, oai) {
    const source = oai.chat_completion_source;
    if (source === 'custom') {
      const opts = { custom_url: oai.custom_url, custom_prompt_post_processing: oai.custom_prompt_post_processing };
      for (const key of ['custom_include_headers','custom_include_body','custom_exclude_body']) {
        const value = oai[key];
        if (typeof value === 'string' && value) opts[key] = ctx.substituteParams?.(value) ?? value;
      }
      return opts;
    }
    const fields = {
      vertexai: ['vertexai_region', 'vertexai_express_project_id', 'vertexai_auth_mode'],
      azure_openai: ['azure_base_url', 'azure_deployment_name', 'azure_api_version'],
      zai: ['zai_endpoint'], pollinations: ['pollinations_endpoint'], siliconflow: ['siliconflow_endpoint'], minimax: ['minimax_endpoint'],
    };
    const opts = { reverse_proxy: oai.reverse_proxy || undefined, proxy_password: oai.proxy_password || undefined };
    for (const key of fields[source] || []) if (oai[key] != null) opts[key] = oai[key];
    return opts;
  }

  // 失败后的退让只对当前模型和连接有效。换过之后，下一次正常触发会重新处理。
  const modeOf = cfg => cfg.modelMode === 'custom' && !cfg.customModel ? 'main' : cfg.modelMode;
  function summaryTarget(ctx,cfg) {
    if (cfg.modelMode === 'api') return 'api/' + independent.target();
    const oai=ctx.chatCompletionSettings || {};
    if (cfg.modelMode==='profile') {
      const profile=listConnectionProfiles().find(p=>p.id===cfg.profileId);
      return JSON.stringify(['profile',cfg.profileId,profile?.model]);
    }
    const mode=modeOf(cfg);
    let model=cfg.customModel;
    if (mode==='main') {
      try { model=ctx.getChatCompletionModel?.() || oai.custom_model || oai.openai_model; } catch { model=''; }
    }
    const custom=oai.chat_completion_source==='custom';
    const connection = custom ? [oai.custom_url, oai.custom_include_headers, oai.custom_include_body,
      oai.custom_exclude_body, oai.custom_prompt_post_processing] : [oai.reverse_proxy];
    return JSON.stringify([mode,ctx.mainApi,oai.chat_completion_source,model,
      heminiStamp(JSON.stringify(connection))]);
  }

  // 参数由酒馆按当前连接和模型组装，和正文同一套规则，不同模型的特殊要求都由它处理。
  // 自己发出请求，失败时酒馆不会弹窗，点停正文不会误伤，切换聊天时能真正取消，也读得到额度错误。
  async function sendOnConnection(ctx, messages, model, own, signal) {
    const mod = ctx.mainApi === 'openai' ? await adapter.loadStOpenAi().catch(() => null) : null;
    if (typeof mod?.createGenerationParameters !== 'function' || typeof ctx.getRequestHeaders !== 'function') return null;
    const { generate_data: data } = await mod.createGenerationParameters(ctx.chatCompletionSettings, model, 'quiet', messages);
    data.stream = false;
    // 反代适配等扩展靠这个事件调整请求，总结也照样经过。
    try { await ctx.eventSource?.emit?.(ctx.eventTypes?.CHAT_COMPLETION_SETTINGS_READY, data); } catch { }
    if (own) {
      const cap = summaryTokens(ctx.chatCompletionSettings);
      data[data.max_completion_tokens ? 'max_completion_tokens' : 'max_tokens'] = cap;
    }
    Object.assign(data, summaryEffort(data.chat_completion_source, data.model, { ...data, reasoning_effort: ctx.chatCompletionSettings.reasoning_effort }));
    return archiveTool.request(data, 'chat', signal, async payload => {
      const response = await W.fetch('/api/backends/chat-completions/generate', { method: 'POST', cache: 'no-cache',
        headers: ctx.getRequestHeaders(), body: JSON.stringify(payload), signal });
      const json = await response.json();
      if (json?.quota_error) throw serviceFailure('insufficient_quota');
      if (!response.ok || json?.error) throw serviceFailure({ status: response.ok ? 0 : response.status, error: json?.error || 'Bad Request',
        message: typeof json?.error === 'string' ? json.error : json?.error?.message });
      return json;
    });
  }

  async function callSummaryModel(systemPrompt, userPrompt, cfg, signal) {
    const ctx = getCtx();
    if (!ctx) throw new ArchiveError('未获取到 SillyTavern 上下文');
    if (cfg.modelMode === 'profile' && !cfg.profileId) throw new ArchiveError('尚未指定总结模型，已保留原文', 'fatal');
    const msgs = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ];
    if (cfg.modelMode === 'api')
      return independent.generate(msgs, summaryTokens(ctx.chatCompletionSettings || {}), signal);
    if (cfg.modelMode === 'profile' && cfg.profileId) {
      if (!ctx.ConnectionManagerRequestService || typeof ctx.ConnectionManagerRequestService.sendRequest !== 'function') {
        throw new ArchiveError('当前酒馆未启用 Connection Manager 连接管理扩展', 'fatal');
      }
      const profile = ctx.extensionSettings?.connectionManager?.profiles?.find(p => p?.id === cfg.profileId);
      const effort = profile?.mode === 'cc' ? summaryEffort(profile.api, profile.model, profile) : {};
      const send = options => ctx.ConnectionManagerRequestService.sendRequest(cfg.profileId, msgs, summaryTokens(ctx.chatCompletionSettings || {}), {
        extractData: false,
        includePreset: false,
        includeInstruct: false,
        stream: false,
        signal,
      }, options);
      const res = await (profile?.mode !== 'tc'
        ? archiveTool.request({...effort,chat_completion_source:profile?.api},'chat',signal,({chat_completion_source,...args})=>send(args))
        : send(effort));
      const out = extractServiceText(res);
      if (!out) throw new ArchiveError('独立连接配置未返回文本内容');
      return out;
    }
    const mode = modeOf(cfg), oai = ctx.chatCompletionSettings || {};
    let model = cfg.customModel;
    if (mode === 'main') { try { model = ctx.getChatCompletionModel?.() || ''; } catch { model = ''; } }
    if (model) {
      const res = await sendOnConnection(ctx, msgs, model, mode === 'custom', signal);
      if (res) {
        const out = extractServiceText(res, ctx);
        if (!out) throw new ArchiveError('总结模型未返回文本内容。');
        return out;
      }
    }
    if (mode === 'custom' || (archiveTool.enabled() && ctx.mainApi==='openai' && ctx.ChatCompletionService)) {
      if (!ctx.ChatCompletionService || typeof ctx.ChatCompletionService.processRequest !== 'function') {
        throw new ArchiveError('当前酒馆未提供 ChatCompletionService，请切回跟随主模型或使用 Connection Manager', 'fatal');
      }
      const connection = summaryConnection(ctx, oai);
      const res = await archiveTool.request({
        stream: false,
        messages: msgs,
        model: model || (oai.chat_completion_source==='custom' ? oai.custom_model : oai.openai_model),
        chat_completion_source: oai.chat_completion_source,
        max_tokens: summaryTokens(oai),
        temperature: 0.3,
        ...connection,
        ...summaryEffort(oai.chat_completion_source, model, connection),
      }, 'chat', signal, payload => ctx.ChatCompletionService.processRequest(payload, {}, false, signal));
      const out = extractServiceText(res);
      if (!out) throw new ArchiveError('指定模型未返回文本内容');
      return out;
    }
    const generate = typeof ctx.generateRawData === 'function' ? ctx.generateRawData : ctx.generateRaw;
    if (typeof generate === 'function') {
      const res = await generate.call(ctx, { systemPrompt, prompt: userPrompt, trimNames: true });
      const text = extractServiceText(res, ctx);
      if (!text) throw new ArchiveError('主模型未返回文本内容');
      return text;
    }
    throw new ArchiveError('当前环境未提供 generateRaw 总结接口');
  }

  // 模型常在纪要里直接写英文引号、换行，或写错逗号、冒号。只修这几种写法，没写完或串了栏的照旧拒收。
  const ledgerKeys = 'volume_summary|summary|ledger|timePlace|relations|inventory|promises|blindspots|events|at|key|fact';
  const nextKey = new RegExp('^\\s*[,，;；]?\\s*"(?:' + ledgerKeys + ')"\\s*[:：]');
  const leakedKey = new RegExp('"(?:' + ledgerKeys + ')"\\s*[:：]');
  function mendJson(text) {
    let out = '', open = false, value = false;
    const stack = [];
    for (let i = 0; i < text.length; i++) {
      const c = text[i], top = stack.at(-1);
      if (!open) {
        if (c === '"') {
          if (top === '{' && /["\d}\]]\s*$/.test(out)) out += ',';
          open = true; value = top === '[' || /:\s*$/.test(out);
        } else if (c === '{' || c === '[') stack.push(c);
        else if (c === '}' || c === ']') { stack.pop(); out = out.replace(/,\s*$/, ''); }
        out += '，；;'.includes(c) ? ',' : c === '：' ? ':' : c;
      } else if (c === '\\') {
        const next = text[i + 1];
        if (/["\\/bfnrt]/.test(next || '') || next === 'u' && /^[\da-f]{4}$/i.test(text.slice(i + 2, i + 6))) { out += c + next; i++; }
        else out += '\\\\';
      } else if (c === '"') {
        const rest = text.slice(i + 1, i + 160);
        const ends = !value ? /^\s*[:：]/.test(rest) : top === '[' ? /^\s*(?:\]|,\s*["\[{\]])/.test(rest) :
          /^\s*,?\s*}\s*(?:$|[}\],])/.test(rest) || nextKey.test(rest) || /^\s*,\s*"[^"\n]{1,24}"\s*:/.test(rest);
        if (ends) open = false;
        out += ends ? c : '\\"';
      } else out += c < ' ' ? (c === '\n' ? '\\n' : c === '\r' ? '' : c === '\t' ? '\\t' : ' ') : c;
    }
    return out;
  }
  const textsIn = o => typeof o === 'string' ? [o] : o && typeof o === 'object' ? [...Object.keys(o), ...Object.values(o).flatMap(textsIn)] : [];
  // 账本要的是文字。列表和分项照样收下，明确写“无”才清空，漏写或空白沿用旧内容。
  const blank = /^[（(]?(?:暂?无|没有|已清空)[）)]?[。.]?$/;
  function ledgerText(value) {
    if (typeof value === 'number') return String(value);
    if (!value || typeof value !== 'object') return typeof value === 'string' ? value.trim() : '';
    const rows = (Array.isArray(value) ? value.map(v => ['', ledgerText(v)]) : Object.entries(value).map(([k, v]) => [k + '：', ledgerText(v)])).filter(([, v]) => v);
    const real = rows.filter(([, v]) => !blank.test(v));
    return real.length ? real.map(([k, v]) => k + v).join('；') : rows.length ? '无' : '';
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
    // 可兼容前后的解释文字，但不能丢掉已开始而尚未闭合的下一段 JSON。
    if (start >= 0 && end > start && s.indexOf('{',end+1) === -1) s = s.slice(start, end + 1);
    let obj;
    try { obj = JSON.parse(s); }
    catch {
      try { obj = JSON.parse(mendJson(s)); } catch { }
      if (!obj?.ledger || typeof obj.ledger !== 'object' || textsIn(obj).some(t => leakedKey.test(t)))
        throw new ArchiveError('总结模型返回的格式不完整，这次没有写入。');
    }
    const value = obj?.volume_summary ?? obj?.summary;
    const vol = typeof value === 'string' && value.length <= 8000 ? value.trim() : '';
    if (!vol) throw new ArchiveError(value ? '总结模型写得过长或格式不对，这次没有写入。' : '模型返回缺少 volume_summary 内容');
    const rawL = (obj.ledger && typeof obj.ledger === 'object') ? obj.ledger : {};
    const ledger = {};
    for (const [k] of LEDGER_FIELDS) {
      const text = ledgerText(rawL[k]);
      if (text) ledger[k] = blank.test(text) ? '' : text;
    }
    return { volume_summary: vol, ledger, events:obj.events };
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
  // 页面重绘、改正则、重载聊天都会发“聊天已切换”。仍是同一份聊天和档案时，把任务接到新对象上继续等。
  function keepTask() {
    const task = pendingTask, ctx = getCtx();
    if (!task || runtimeDisposed || !isHemini(ctx) || task.key !== chatKey(ctx) || !ctx.chatMetadata ||
        task.stamp !== storeStamp(ctx.chatMetadata.hemini_summary)) return false;
    Object.assign(task, { ctx, chat: ctx.chat, metadata: ctx.chatMetadata });
    return true;
  }
  function finishTask(task) {
    if (pendingTask !== task) return;
    pendingTask = null; busy = false; unpark();
    try { quickBar.renderOnly(); } catch { }
    renderModal();
    try { if (typeof activePanelRefresh === 'function') activePanelRefresh('archive'); } catch {}
  }
  function cancelTask() {
    const task = pendingTask;
    if (!task) return;
    pendingTask = null; busy = false;
    task.cancel?.(); unpark();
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
        if (n<0 || !row?.is_system || row.is_user || row.extra?.hemini_archive!==v.id || !sameSource(row,v,n)) continue;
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

  // 给一卷里的每一楼找到现在的位置。隐藏的楼都带本卷标记，按先后顺序认领，正文只用来判断改没改。
  // 不能只凭正文找，玩家常有很多句一样的“继续”。seat 为 -1 表示已删除，changed 表示楼还在但正文改过。
  function locate(v, chat) {
    const ids = v.hiddenIds, kept = new Set(Array.isArray(v.stateKeptIds) ? v.stateKeptIds : []);
    const own = chat.flatMap((m, i) => i && m?.extra?.hemini_archive === v.id ? [i] : []);
    const need = ids.flatMap((id, n) => kept.has(id) ? [] : [n]), seats = ids.map(() => -1), changed = [];
    if (own.length === need.length) need.forEach((n, k) => { seats[n] = own[k]; });
    else {
      let k = 0;
      for (const n of need) {
        const at = own.findIndex((i, x) => x >= k && sameSource(chat[i], v, n));
        if (at >= 0) { seats[n] = own[at]; k = at + 1; }
      }
    }
    for (const n of need) if (seats[n] > 0 && !sameSource(chat[seats[n]], v, n)) changed.push(n);
    // 为保留状态而没隐藏的楼没有标记，只在前后两楼之间找。
    ids.forEach((id, n) => {
      if (!kept.has(id)) return;
      const back = seats.findLastIndex((x, i) => i < n && x > 0), next = seats.findIndex((x, i) => i > n && x > 0);
      const lo = back < 0 ? 0 : seats[back], hi = next < 0 ? chat.length : seats[next];
      const free = [];
      for (let i = lo + 1; i < hi; i++) if (chat[i] && !chat[i].is_user && !chat[i].extra?.hemini_archive) free.push(i);
      const guess = back >= 0 ? lo + id - ids[back] : next >= 0 ? hi - ids[next] + id : id;
      const same = free.filter(i => sameSource(chat[i], v, n)).sort((a, b) => Math.abs(a - guess) - Math.abs(b - guess))[0];
      if (same) seats[n] = same;
      else if (free.includes(guess)) { seats[n] = guess; changed.push(n); }
    });
    return { seats, changed };
  }

  // 新卷持久化短指纹。改旧楼、删中间的楼只重写所在的那一卷，其余分卷跟着新楼号走。
  // 删到末尾或换分支时，后面的卷仍会失效，不能靠楼数长回来自动复活。
  function validateSources() {
    const ctx = getCtx(), chat = ctx?.chat, store = getStore();
    if (!isHemini(ctx) || !store || !Array.isArray(chat)) return;
    resume(ctx, chat, store);
    const bare = id => !chat.some(m => m?.extra?.hemini_archive === id);
    const drop = [], edited = [], used = new Set(getActiveVolumes(store, chat.length).flatMap(v => v.hiddenIds || []));
    for (const v of store.volumes) {
      if (!v || typeof v !== 'object') continue;
      const observed = bindings.get(v), ids = Array.isArray(v.hiddenIds) ? v.hiddenIds : [];
      const own = Array.isArray(v.sources) && v.sources.length === ids.length && ids.length > 0;
      const inPlace = ids.every((i, n) => {
        if (!Number.isInteger(i) || i <= 0 || !chat[i]) return false;
        // 后面的楼补上来时，内容可能恰好也是“继续”。标记不对就不算原位。
        if (own && v.id && !v.invalid && chat[i].extra?.hemini_archive !== v.id && !v.stateKeptIds?.includes(i) &&
            !(chat[i].is_system && !chat[i].extra?.hemini_archive)) return false;
        if (own) return !v.sources[n] || sameSource(chat[i], v, n);
        const stamp = observed?.[n]?.stamp;
        return !stamp || stamp === textStamp(chat[i]);
      }) && !(v.to >= chat.length);
      if (inPlace) {
        // 旧版会连坐停用后面的卷。原文都还在就接着用，只复活有完整指纹且没被别卷占用的。
        if (v.invalid) {
          if (!own || !v.id || ids.some(i => used.has(i) || chat[i].is_system || chat[i].extra?.hemini_archive)) continue;
          delete v.invalid;
          const kept = new Set(Array.isArray(v.stateKeptIds) ? v.stateKeptIds : []);
          for (const i of ids) if (!kept.has(i)) updateHidden(chat[i], i, true, v.id);
        }
        if (own) {
          markSources(v, ids.map(i => chat[i]));
          // 别的工具整个换掉附加信息时会丢标记。原楼都在原位，就补回来。留作最新状态的楼是玩家自己藏的，不认领。
          if (v.id) for (const i of ids) if (chat[i].is_system && !chat[i].extra?.hemini_archive && !v.stateKeptIds?.includes(i)) updateHidden(chat[i], i, true, v.id);
        } else if (v.id && ids.length && !v.sources && ids.every(i => chat[i].is_system && !chat[i].extra?.hemini_archive ||
            chat[i].extra?.hemini_archive === v.id || v.stateKeptIds?.includes(i))) {
          // 很旧的分卷没有指纹。原楼都还按记录藏着，就补上指纹和归属，之后和新卷一样处理。
          markSources(v, ids.map(i => chat[i]));
          for (const i of ids) if (chat[i].is_system) updateHidden(chat[i], i, true, v.id);
        }
        continue;
      }
      if (v.invalid) continue;
      if (!own || !v.id) { drop.push(v); continue; }
      const { seats, changed } = locate(v, chat);
      // 末尾那一楼也没了，说明剧情已退回到这卷之前。中间少了楼就重写，固定或手写的纪要照旧保留。
      if (seats.at(-1) < 0) { drop.push(v); continue; }
      if (seats.some(i => i < 0) && !(v.pinned || v.manual)) { retire(v, chat); continue; }
      if (changed.length) edited.push([v, seats, changed.length / ids.length]);
      else move(v, seats, chat);
    }
    // 好几卷同时有近半的楼被改，是插件或批量替换在处理旧楼，不是玩家改剧情。保留纪要，只更新指纹。
    // 玩家固定或手写过的纪要也不自动重写。
    const bulk = edited.filter(([, , part]) => part >= 0.4).length > 1;
    for (const [v, seats, part] of edited) {
      if (bulk && part >= 0.4 || v.pinned || v.manual) move(v, seats, chat);
      else retire(v, chat);
    }
    release(drop, chat);
    restoreState(chat,store);
  }
  function move(v, seats, chat) {
    const to = new Map(v.hiddenIds.map((id, n) => [id, seats[n]])), live = seats.filter(i => i > 0);
    for (const key of ['stateKeptIds', 'stateCandidates']) if (Array.isArray(v[key])) v[key] = v[key].map(i => to.get(i)).filter(i => i > 0);
    if (Array.isArray(v.events)) v.events = v.events.flatMap(e => {
      const n = live.indexOf(seats[e?.n]);
      return n >= 0 && sameSource(chat[live[n]], v, e.n) ? [{ ...e, n }] : [];
    });
    v.hiddenIds = live;
    v.from = live[0]; v.to = live.at(-1);
    markSources(v, live.map(i => chat[i]));
    bindings.delete(v);
  }
  function retire(v, chat) {
    v.invalid = 'changed';
    // 带标记的楼随后统一放回。整卷都没有标记时才按指纹认，免得放出玩家自己藏的楼。
    if (chat.some(m => m?.extra?.hemini_archive === v.id)) return;
    v.hiddenIds.forEach((i, n) => {
      const row = chat[i];
      if (row?.is_system && !row.extra?.hemini_archive && sameSource(row, v, n)) updateHidden(row, i, false);
    });
  }
  // 只放回归档自己隐藏的楼。没有编号的旧卷，按本页观察到的那几条消息认领。
  function release(volumes, chat) {
    const rows = new Set();
    for (const v of volumes) {
      v.invalid ||= true;
      if (!v.sources) for (const item of bindings.get(v) || []) if (item.row) rows.add(item.row);
    }
    if (rows.size) chat.forEach((row, i) => { if (i && rows.has(row) && row.is_system) updateHidden(row, i, false); });
    sweep(getStore()?.volumes || [], chat);
  }
  // 带归档标记的楼必须属于一份有效纪要，否则就放回去。复制、移动、撤销都不会留下看不见的原文。
  function sweep(volumes, chat) {
    const owner = new Map();
    for (const v of volumes) if (v && !v.invalid && v.id) for (const i of v.hiddenIds || []) owner.set(i, v.id);
    chat.forEach((row, i) => {
      const id = row?.extra?.hemini_archive;
      if (i && id && owner.get(i) !== id) updateHidden(row, i, false);
    });
  }

  // 换到别的预设后，那边不会带上纪要。先把原文放回去，归属标记留着，换回来再收起。
  // 存盘会整份覆盖服务器上的聊天。先核对那边和本页一致，没刷新的旧页面就不存，免得盖掉新剧情。
  // 换预设时脚本所在的页面随时会被拆掉，所以整段交给酒馆页面执行。
  function saveQuietly(ctx) {
    try {
      const save = ctx.saveChat || ctx.saveChatConditional, who = ctx.characters?.[ctx.characterId], id = ctx.chatId ?? ctx.getCurrentChatId?.();
      const body = ctx.groupId ? { id } : { ch_name: who?.name, file_name: id, avatar_url: who?.avatar };
      const init = { method: 'POST', cache: 'no-cache', headers: ctx.getRequestHeaders(), body: JSON.stringify(body) };
      // 核对要等下载。这期间玩家可能已经点开别的聊天或重新加载，那时酒馆里是空的，存下去会把那份聊天写没。
      // 所以存盘前一刻再认一次，必须还是同一份聊天资料、同一个聊天数组、同样的楼数。
      W.Function('url', 'init', 'save', 'now', 'self', 'const { chat, chatMetadata: meta } = self, size = chat.length, last = chat[size - 1];' +
        'const text = last && last.mes, same = () => { const c = now(); return !!size && c.chatMetadata === meta && c.chat === chat && chat.length === size && chat[size - 1] === last && last.mes === text; };' +
        'return fetch(url, init).then(r => r.ok ? r.json() : null).then(rows => {' +
        'const list = Array.isArray(rows) ? rows.filter(m => m && typeof m.mes === "string") : [];' +
        'if (list.length === size && list[size - 1].mes === text && same()) return save.call(self); }).catch(() => {})')(
        ctx.groupId ? '/api/chats/group/get' : '/api/chats/get', init, save, W.SillyTavern.getContext, ctx);
    } catch { }
  }
  function suspend() {
    const ctx = getCtx(), chat = ctx?.chat, store = ctx?.chatMetadata?.hemini_summary;
    if (!Array.isArray(ctx?.chatCompletionSettings?.prompts) || isHemini(ctx) || !Array.isArray(chat) || !store || store.suspended) return;
    const ids = new Set(getActiveVolumes(getStore(), chat.length).map(v => v.id).filter(Boolean));
    let count = 0;
    chat.forEach((row, i) => {
      const id = row?.extra?.hemini_archive;
      if (row?.is_system && ids.has(id)) { updateHidden(row, i, false, id); count++; }
    });
    if (count) { store.suspended = true; saveQuietly(ctx); }
  }
  function resume(ctx, chat, store) {
    if (!store.suspended) return;
    const ids = new Set(store.volumes.filter(v => v && !v.invalid && v.id).map(v => v.id));
    chat.forEach((row, i) => {
      const id = row?.extra?.hemini_archive;
      if (i && row && !row.is_system && ids.has(id)) updateHidden(row, i, true, id);
    });
    delete ctx.chatMetadata.hemini_summary.suspended;
    saveQuietly(ctx);
  }

  // 中间一卷等着重写时，旧纪要和它之前的账本还有用。跟着原来的先后位置留下，重写成功才去掉。
  function keepWaiting(before, volumes, done) {
    const fresh = new Map(volumes.map(v => [v.id || v, v])), list = [];
    const old = Array.isArray(before) ? before : [];
    const last = old.findLastIndex(v => fresh.has(v?.id || v));
    old.forEach((v, i) => {
      const key = v?.id || v;
      if (fresh.has(key)) { list.push(fresh.get(key)); fresh.delete(key); }
      else if (v?.invalid === 'changed' && i < last && v !== done) list.push(v);
    });
    for (const v of fresh.values()) {
      const at = list.findIndex(x => !x.invalid && x.from > v.from);
      list.splice(at < 0 ? list.length : at, 0, v);
    }
    return list;
  }

  async function applyChange(task, patch, ids = [], owner = '', done = null) {
    if (!validTask(task)) throw new ArchiveError('档案已变更', 'stale');
    const { ctx, chat, metadata } = task;
    const before = metadata.hemini_summary;
    const next = { version: 1, ...before, ...patch };
    if (patch.volumes && done !== 'all') next.volumes = keepWaiting(before?.volumes, patch.volumes, done);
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
        updateHidden(row, i, !!owner, owner === true ? next.volumes.find(v => !v.invalid && v.hiddenIds?.includes(i))?.id : owner);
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
            m.extra?.hemini_archive || !sameSource(m,v,n)) continue;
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
      if (!Array.isArray(v.stateKeptIds) || v.from > vol.from) return v;
      const active=[];
      for (const i of v.stateKeptIds) if (waiting.get(i)===v) {
        if (keep.has(i)) active.push(i);
        else hide.push(i);
      } else if (i>=vol.from) active.push(i);
      const priorCandidates=Array.isArray(v.stateCandidates)?v.stateCandidates:[];
      return {...v,stateKeptIds:active,stateCandidates:[...new Set([...priorCandidates,...v.stateKeptIds])]};
    });
    return {volumes:[...volumes,vol].sort((a,b)=>a.from-b.from),hide,held:held.length};
  }

  // 这批楼都没动过，后面也还有足够的近期原文，就可以归档。
  // 允许暂时少两楼。重新生成或删掉最后一轮时，空位很快会补上。
  function stillOld(chat, batch, stamps) {
    if (!batch.every((i, n) => chat[i] && !chat[i].is_system && textStamp(chat[i]) === stamps[n])) return false;
    let recent = 0;
    for (let i = batch.at(-1) + 1; i < chat.length; i++) if (chat[i] && !chat[i].is_system) recent++;
    return recent >= readCfg().keepRecent - 2;
  }
  // 偶发失败在下一次回复后就重试。接着失败则让过 1、3、7 次新回复，之后每 8 次试一次。
  function easeOff(kind, text, batch, chat, cfg) {
    const hold = readHold(cfg), single = batch.length === 1;
    // 被打断不算失败。连着三次都被打断，多半另有原因，改按失败放慢。
    if (kind === 'stale' && ++hold.broke < 3) return saveHold(cfg, hold);
    const known = kind === 'blocked' || kind === 'size';
    const vague = kind === 'temp' && (hold.count > 0 || hold.grown);
    hold.good = 0;
    if (!known) hold.wait = Math.min(2 ** hold.count++ - 1, 7);
    if ((known || vague) && !single) {
      // 刚放大批次就失败，说明原来的大小合适。退回去，下次隔更久再试。
      if (hold.grown) hold.need = Math.min(hold.need * 2, 24);
      Object.assign(hold, { grown: false, limit: Math.ceil(batch.length / 2), why: kind });
      if (known) hold.wait = 0;
    } else if (known || vague && hold.ok) {
      // 单独一楼也不行。这一楼保留原文，后面的照常归档。连着很多楼都不行时逐渐放慢。
      skipRow(chat[batch[0]], cfg, getActiveVolumes(getStore(), chat.length).length);
      hold.marked = true; hold.lone++;
      // 这个模型在本聊天里成功过，说明接口没问题，不必按故障放慢。
      hold.wait = Math.max(known || hold.ok ? 0 : hold.wait, hold.lone > 15 ? 7 : hold.lone > 8 ? 3 : hold.lone > 4 ? 1 : 0);
    }
    if (hold.issue || ['fatal','config','noTools','unsupportedTool'].includes(kind) || hold.count > 3 || hold.lone > 4)
      hold.issue = text + (kind === 'net' && /频繁/.test(text) ? '一直这样也可能是额度用完，请检查账户。' : '');
    saveHold(cfg, hold);
  }
  function settle(batch, cfg) {
    const { limit, why, good, need, grown, marked } = readHold(cfg), next = { ...calm(), ok: true };
    if (limit) {
      Object.assign(next, { limit, why, need, good: good + 1 });
      // 找出被拦的那一楼后，下一楼能过就恢复原来的批次。批次过大造成的，连着成功几次再放大。
      if (why === 'blocked' ? marked || next.good > 1 : next.good >= need) {
        const size = why === 'blocked' ? cfg.batchSize : limit * 2;
        Object.assign(next, { good: 0, limit: size < cfg.batchSize ? size : 0, grown: why !== 'blocked' });
      }
    } else if (grown) next.need = 3;
    saveHold(cfg, next);
  }

  async function summarizeNow(isAuto) {
    if (busy) return { ok: false, msg: '正在总结中，请稍候' };
    const ctx = getCtx();
    const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
    const cfg = readCfg();
    if (!isHemini(ctx) || !ctx?.chatMetadata) return { ok: false, msg: '当前聊天未使用 Hemini 或没有可用档案' };
    validateSources();
    const batch = nextBatch(cfg, chat, isAuto);
    if (!batch.length) {
      const m = '暂无可总结旧楼（始终保留开场白与最近 ' + cfg.keepRecent + ' 楼）';
      if (!isAuto) setModalStatus(m, false);
      return { ok: false, msg: m };
    }
    const stamps = batch.map(i => textStamp(chat[i])), hold = readHold(cfg);
    // 连续失败后隔几次新回复再试，原文一直保留，不会放弃，也不会每轮都扣一次费。
    if (isAuto && hold.wait > 0) { hold.wait--; saveHold(cfg, hold); return { ok: false, msg: '稍后自动重试，原文已保留' }; }
    const task = beginTask(ctx);
    setModalStatus('正在总结第 ' + batch[0] + '～' + batch[batch.length - 1] + ' 楼（共 ' + batch.length + ' 条）…', false);
    try { quickBar.renderOnly(); } catch { }
    renderModal();

    try {
      const store = getStore();
      const active = getActiveVolumes(store, chat.length), next = active.find(v => v.from > batch[0]);
      // 补写中间一卷时，找到它要顶替的旧纪要。它记着改动前写了什么，以及那时候的账本。
      const old = store?.volumes.slice(store.volumes.findLastIndex(v => active.includes(v) && v.from < batch[0]) + 1,
        next ? store.volumes.indexOf(next) : undefined).find(v => v?.invalid);
      const prevLedger = effectiveLedger(store, chat.length);
      const prior = next ? old?.prevLedger || next.prevLedger || prevLedger : prevLedger;
      const ledgerBlock = LEDGER_FIELDS.map(([k, label]) => '- ' + label + '：' + (prior[k] || '暂无')).join('\n') +
        HeminiFacts.hint(next ? active.filter(v => v.to < batch[0]) : active);
      const transcript = batch.map(idx => {
        const m = chat[idx];
        const who = m.is_user ? (m.extra?.hemini_director ? '导演指示' : m.name || '玩家') : (m.name || '角色');
        const cleaned = stripDirtyTags(m.mes || '',m.is_user);
        return '[第 ' + idx + ' 楼 · ' + who + ']\n' + cleaned;
      }).join('\n\n');

      const sysPrompt =
        '你是严谨的小说剧情档案员。你的任务是把一批旧对话压缩为客观、准确、防失忆的分卷纪要，并基于已有长期账本做增量更新。\n' +
        '核心要求：\n' +
        '1. 只输出纯 JSON 对象，不要额外寒暄或解释，字段固定为：{"volume_summary":"...","ledger":{"timePlace":"...","relations":"...","inventory":"...","promises":"...","blindspots":"..."},"events":[{"at":楼号,"key":"人物及具体事项","fact":"本次变化与结果"}]}\n' +
        '2. volume_summary：用 240～420 字按因果顺序写清本批次发生的具体事件、冲突结果、关键承诺与情绪转折，保留准确人名、地名、道具名与数字，不要用空洞抒情概括。\n' +
        '3. ledger：对照旧账本做增量合并更新——已发生变化的更新为最新状态，仍有效且本批次未提及的旧物品、旧约定、旧伏笔和限知秘密必须保留，不要静默删失；已完成或取消的事项保留简短结果，区分已发生、计划与猜测。\n' +
        '4. blindspots 专记物理限知边界（例如某角色不知道的秘密或主角未公开的底牌），避免后续角色穿帮。\n' +
        '5. 五栏各写一段，同栏内不同事项用分号隔开。先合并重复和已结案的内容，合计尽量在 800 字以内；仍有效的约定、秘密和物品放不下时，宁可超出也不要删。本批次没提到的栏照抄旧内容，原有内容已全部失效才写“无”。\n' +
        '6. events 只列本批发生的重要变化，按先后记下来源楼号 at、事项名 key 和简短事实 fact。同一事项沿用原名，分次发生的不同事项分别命名。写清谁在何时做了什么、条件、结果和知情范围。没有变化就填 []。引用台词用「」。' +
        (batch.some(i => chat[i].is_user && chat[i].extra?.hemini_director) ? '\n7. 标为“导演指示”的楼层是故事外指令，不计作任何角色的言行，也不把指令本身写进纪要和账本。指令相关内容一律以正文实际写出的为准，未落实或与正文不符的部分直接忽略。' : '');

      const userPrompt =
        '【当前已有长期状态账本】\n' + ledgerBlock + '\n\n' +
        '【本批次待归档楼层（第 ' + batch[0] + '～' + batch[batch.length - 1] + ' 楼）】\n' + transcript + '\n\n' +
        (next ? '这是重写较早的一段，上面是本段开始前的账本。以本批原文为准。' + (old?.summary ? '玩家改过这段原文，改动前的纪要是：' + old.summary + '\n' : '\n') +
          'ledger 更新到本批结束为止。旧纪要仅供定位改动，已被改写的事实以原文为准。\n' : '') + '请输出严格 JSON：';

      // 等模型正常返回。切换聊天或卸载时立即释放任务，兼容不响应取消信号的连接。
      const controller = typeof W.AbortController === 'function' ? new W.AbortController() : null;
      const cancelled = new Promise((_, reject) => {
        task.cancel = () => {
          reject(new ArchiveError('总结任务已过期', 'stale'));
          controller?.abort();
        };
      });
      const raw = await Promise.race([cancelled, callSummaryModel(sysPrompt, userPrompt, cfg, controller?.signal)
        .catch(error => { throw serviceFailure(error); })]);
      // 只核对开工时选定的这批楼。继续聊天、重抽或改设置都不影响它。
      if (validTask(task) && readCfg().keepRecent > cfg.keepRecent && !stillOld(task.chat, batch, stamps))
        throw new ArchiveError('已增加保留原文条数，本批仍保留在近期对话中。','stale');
      if (!validTask(task) || !stillOld(task.chat, batch, stamps)) throw new ArchiveError('这几楼在总结期间有改动。', 'stale');
      const parsed = parseSummaryJson(raw), live = task.chat;

      // 只在结果有效且仍属于同一聊天时提交。
      const events = HeminiFacts.parse(parsed.events, batch, live);
      let id;
      do { id = 'vol_' + Date.now() + '_' + (++volumeSerial); }
      while (store?.volumes.some(v => v?.id === id));
      const vol = {
        id,
        from: batch[0],
        to: batch[batch.length - 1],
        hiddenIds: batch.slice(),
        summary: parsed.volume_summary,
        prevLedger: prior,
        ...(events.length ? { events } : {}),
        createdAt: Date.now(),
      };
      markSources(vol, batch.map(i => live[i]));
      const {volumes,hide,held}=stateRetention(live,getActiveVolumes(getStore(),live.length),vol);
      const patch = HeminiFacts.ledger(prevLedger, parsed.ledger, prior, next, volumes, old && !next ? store.ledger : null);
      // 手写账本、旧版存档和中途改卷不推断来源。保留原有两层，原始内容随时可在档案中查看。
      if (!next && !old && (active.length ? active.at(-1).autoLedger === ledgerStamp(prevLedger)
          : !LEDGER_FIELDS.some(([k])=>prevLedger[k]))) vol.autoLedger = ledgerStamp(patch.ledger);
      await applyChange(task,patch,hide,true,old);
      if (isCurrent(task)) settle(batch, cfg);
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
      const told = readHold(cfg).issue;
      let kind = task.failure ? 'net' : err?.kind || 'temp';
      // 走酒馆原生接口时，点停正文会连带停掉总结。确实收到过停止信号才这样认定。
      if (task.stopped && kind !== 'blocked') kind = 'stale';
      easeOff(kind, errMsg, batch, task.chat, cfg);
      const smaller = readHold(cfg).limit && kind !== 'net' && kind !== 'fatal';
      setModalStatus(kind === 'stale' ? (err?.message?.startsWith('已增加保留') ? errMsg : '总结被打断，原文已保留。') : errMsg + (cfg.autoEnabled ? '稍后会自动再试。' : smaller ? '再点一次会换成更小的一批。' : ''), true);
      // 能自己恢复的失败不打扰玩家。确实要处理时提醒一次，原因留在底栏和档案窗口里。
      const {issue} = readHold(cfg);
      if (isAuto && issue && !told) notifyPanelToast('本次自动归档未完成。' + issue, true);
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
      await applyChange(task, { volumes, ledger, ...change.patch }, change.ids, change.owner, change.done);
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
      const ids = vol.id && vol.sources ? chat.flatMap((m, i) => i && m?.extra?.hemini_archive === vol.id ? [i] : []) :
        Array.isArray(vol.hiddenIds) ? vol.hiddenIds : [];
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
      return { done: 'all', text: '已清理 ' + (store.volumes.length - volumes.length) + ' 条失效卷并回退账本' };
    });
  }
  const volumeKey = v => JSON.stringify([v.id ?? null, v.from, v.to]);
  // 模型写入与手工编辑共用同一处存盘及回滚。界面仅提交改过的字段，允许翻页后合并保存。
  // 正在归档时先记着，按聊天分开放：这一轮忙完就写进去；中途换到别的聊天，等回到原来那一份再写
  const draftScope = ctx => JSON.stringify([chatKey(ctx), ctx?.groupId ? null : ctx?.characters?.[ctx?.characterId]?.avatar, ctx?.chatMetadata?.integrity]);
  const draftSource = () => {
    const store = getStore(), n = getCtx()?.chat?.length || 0;
    return storeStamp([getActiveVolumes(store,n), effectiveLedger(store,n)]);
  };
  const parked = new Map();
  function unpark() {
    const ctx = getCtx(), key = draftScope(ctx), pending = parked.get(key);
    for (const [id,entry] of parked) if (id !== key || !isHemini(ctx)) entry.away = true;
    if (!pending || busy || runtimeDisposed || !isHemini(ctx) || !ctx.chatMetadata) return;
    parked.delete(key);
    // 本次归档结束时照常合并玩家改动。中途已切走的需匹配原档案版本。
    if (pending.away && pending.source !== draftSource()) return;
    void saveManualEdits(pending.edits, pending.onSaved, pending.onFinish);
  }
  function saveManualEdits(edits, onSaved, onFinish) {
    if (!edits.size) return;
    if (busy) {
      const key = draftScope(getCtx()), prior = parked.get(key);
      parked.set(key, {edits:new Map([...(prior?.edits || []), ...edits]), onSaved, onFinish, source:draftSource()});
      return;
    }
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
          if (text) { next.summary = text; next.manual = true; delete next.events; }
          else restored = true;
        }
        if (edits.has(pin)) {
          if (edits.get(pin)) next.pinned = true;
          else delete next.pinned;
        }
        return next;
      });
      return { patch: { volumes: updated }, text: restored ? hintOf('blank') : '已保存修改。', onSaved };
    }).finally(onFinish);
  }
  function archiveView() {
    const cfg = readCfg(), ctx = getCtx(), chat = ctx?.chat || [];
    const store = getStore(), vols = getActiveVolumes(store, chat.length);
    const plan = ctx && getMemoryPlan(ctx);
    const badge = getBadge();
    return { cfg, badge, vols, lens:chat.map(m => String(m?.mes || '').length), ledger:effectiveLedger(store,chat.length),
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
    fields: LEDGER_FIELDS, volumeKey, profiles: listConnectionProfiles,
    scope: () => draftScope(getCtx()),
    view() {
      const state = archiveView();
      return { ...state, scope:draftScope(getCtx()), source:storeStamp([state.vols, state.ledger]) };
    },
    prepare: () => { syncInjection(); }, updateCfg, setModel: customModel => writeCfg({ ...readCfg(), customModel }), save: saveManualEdits, run: () => summarizeNow(false),
    undo: undoLastVolume, repair: repairHiddenFloors, prune: pruneFutureVolumes,
  });

  function scheduleAutoCheck() {
    if (autoTimer) { try { clearTimeout(autoTimer); } catch { } autoTimer = null; }
    if (runtimeDisposed || busy) return;
    const cfg = readCfg();
    if (!cfg.autoEnabled) return;
    const scheduled = chatKey(getCtx());
    const check = async () => {
      autoTimer = null;
      if (runtimeDisposed || busy) return;
      const liveCfg = readCfg();
      if (!liveCfg.autoEnabled || scheduled !== chatKey(getCtx())) return;
      // 仍在生成就等它结束，不放弃这一次检查。
      const stopBtn = D.getElementById('mes_stop');
      if (stopBtn && stopBtn.offsetParent !== null && W.getComputedStyle(stopBtn).display !== 'none') {
        autoTimer = setTimeout(check, 1500);
        return;
      }
      const liveEnv = await adapter.load().catch(() => null);
      if (!liveEnv || !liveEnv.isHemini || scheduled !== chatKey(getCtx()) || runtimeDisposed) return;
      if (readCfg().autoEnabled) await summarizeNow(true);
    };
    autoTimer = setTimeout(check, 1500);
  }

  function start() {
    const here = localCfg(), there = sharedCfg();
    if (here && (!there || here.at > (there.at || 0))) shareCfg(here);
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
      // MVU 更新变量时会重绘同一楼，重绘前没有收件，不触发总结。
      // 不核对楼号和候选号。非流式时宿主在收件后才补候选号，脚本一次写两楼时事件楼号会错一位。
      const floor = () => { const ctx = getCtx(); return chatKey(ctx) + '/' + (ctx?.chat?.length || 0); };
      let fresh = false, seen = floor();
      const onReceived = () => { fresh = true; };
      // 有些前端卡写完楼层只重载聊天，或什么事件都不发。看到同一聊天变长了就补查一次。
      const onGrown = () => {
        const last = seen;
        seen = floor();
        if (last && last !== seen && last.slice(0, last.lastIndexOf('/')) === seen.slice(0, seen.lastIndexOf('/')) &&
            Number(seen.slice(seen.lastIndexOf('/') + 1)) > Number(last.slice(last.lastIndexOf('/') + 1))) scheduleAutoCheck();
      };
      // 导演视角下，玩家写的是场外的安排，不是主角的言行。发出去的那一刻就记在那一楼上，归档时才分得清；中途换过视角也不会混
      if (et.MESSAGE_SENT) {
        const directing = () => { const s = getCtx().chatCompletionSettings, o = (s.prompt_order || []).find(x => String(x.character_id) === '100001') || s.prompt_order?.[0]; return !!o?.order?.some(x => x.identifier === 'hemini_pov_director' && x.enabled); };
        const onSent = id => { try { const m = getCtx().chat[id]; if (m?.is_user && directing()) (m.extra ||= {}).hemini_director = 1; } catch { } };
        es.on(et.MESSAGE_SENT, onSent); cleanupFns.push(() => { try { (es.removeListener || es.off)?.call(es, et.MESSAGE_SENT, onSent); } catch { } });
      }
      if (et.GENERATION_STOPPED) {
        const onStop = () => { if (pendingTask) pendingTask.stopped = true; };
        es.on(et.GENERATION_STOPPED, onStop);
        cleanupFns.push(() => { try { (es.removeListener || es.off)?.call(es, et.GENERATION_STOPPED, onStop); } catch { } });
      }
      let helperTimer;
      const onHelper = () => {
        clearTimeout(helperTimer);
        helperTimer = setTimeout(() => { if (!runtimeDisposed && !fresh) onGrown(); }, 2000);
      };
      if (et.MESSAGE_RECEIVED) {
        es.on(et.MESSAGE_RECEIVED, onReceived);
        cleanupFns.push(() => { try { (es.removeListener || es.off)?.call(es, et.MESSAGE_RECEIVED, onReceived); } catch { } });
      }
      const onAiRendered = () => {
        // 复制、移动和脚本静默改楼都不发事件，收到回复时一并核对。
        validateSources(); syncInjection();
        try { quickBar.renderOnly(); } catch { }
        if (et.MESSAGE_RECEIVED && !fresh) return;
        fresh = false; seen = floor();
        scheduleAutoCheck();
      };
      es.on('js_generation_ended', onHelper);
      cleanupFns.push(() => {
        clearTimeout(helperTimer);
        try { (es.removeListener || es.off)?.call(es, 'js_generation_ended', onHelper); } catch { }
      });
      if (et.CHARACTER_MESSAGE_RENDERED) {
        es.on(et.CHARACTER_MESSAGE_RENDERED, onAiRendered);
        cleanupFns.push(() => { try { (es.removeListener || es.off)?.call(es, et.CHARACTER_MESSAGE_RENDERED, onAiRendered); } catch { } });
      }
      const onSwitch = () => {
        fresh = false;
        suspend();
        const same = !!seen && seen.startsWith(chatKey(getCtx()) + '/');
        if (!same) { clearTimeout(autoTimer); autoTimer = null; }
        if (!same || !isHemini(getCtx())) closeModal(false);
        onChatSync();
        if (!keepTask()) cancelTask();
        unpark(); renderModal();
        if (same) onGrown();
        else seen = floor();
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
      independent.dispose(); cancelTask(); closeModal(false); suspend();
      const c = getCtx();
      if (c && typeof c.setExtensionPrompt === 'function') {
        try { c.setExtensionPrompt(SUMMARY_EXT_KEY, '', 0, 0, false, 0); } catch { }
      }
    });
  }

  const api = { services:independent.services, view:independent.view, models:independent.models, cancelList:independent.cancelList,
    save(form) {
      if (busy || readCfg().modelMode !== 'api') throw new ArchiveError('请等当前总结完成，再选择独立 API。');
      const current = independent.save(form);
      saveHold(readCfg(), calm());
      return current;
    },
    forget() { return independent.forget(); },
    message:err => err instanceof ArchiveError ? err.message : '连接失败，请核对接口设置。' };
  return { start, api, storyText:stripDirtyTags, syncInjection, prepareArchive, getMemoryPlan, recall, hasArchive: () => !!memoryPlan, getRevision: () => revision, isBusy: () => busy, getBadge, album, openModal, closeModal, summarizeNow, undoLastVolume, pruneFutureVolumes, repairHiddenFloors, buildArchiveText, readCfg, writeCfg, updateCfg, listProfiles: listConnectionProfiles };
})();
