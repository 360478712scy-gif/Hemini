// ── GitHub 自动更新与手动检查模块（静默检查 + SHA-256 校验 + 保留用户开关与参数） ──
// 本段由 build.mjs 拼进设置面板脚本尾部，复用同闭包内的 W / D / adapter / quickBar / cleanupFns 等。
const UPDATE_AUTO_KEY = 'hemini-auto-update-v1';
const UPDATE_META_KEY = 'hemini-update-meta-v1';
const UPDATE_JUST_KEY = 'hemini-just-updated-v1';
// 刚更新完那一次，旧面板留了张条子写着从哪一版来。下面读过就会收走，先抄一份，别处还要用
const CAME_FROM = (() => { try { return String(JSON.parse(W.localStorage.getItem(UPDATE_JUST_KEY) || '{}').from || ''); } catch { return ''; } })();
const UPDATE_CHECK_INTERVAL_MS = 3 * 60 * 60 * 1000;
const UPDATE_BOOT_DELAY_MS = 4000;
const UPDATE_FETCH_TIMEOUT_MS = 8000;
const PANEL_SCRIPT_ID = '8c14a9f0-31b2-4e7a-9c11-01a5b7d2e100';
const SAFE_PRESET_FILE_RE = /^Hemini-\d+\.\d+\.\d+\.json$/;
const SAFE_SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;
const SAFE_SHA256_RE = /^[0-9a-f]{64}$/i;

const updaterEngine = (() => {
  let busy = false;
  let phase = 'idle'; // idle | checking | available | uptodate | applying | applied | error
  let statusNote = '';
  let remoteManifest = null;
  let bootTimer = null;
  let retryTimer = null;
  let renameTimer = null;
  let retryCount = 0;
  let selectionEpoch = 0;

  // ST 按名称覆盖文件时，部分酒馆助手版本不会重新读取同名预设的脚本树。
  // 只在宿主确认导入、保存、切换完成，且两个副本都属于本次导入时才询问。
  function watchImports() {
    const live = () => W.SillyTavern?.getContext?.();
    const ctx = live(), bus = ctx?.eventSource, events = ctx?.eventTypes;
    if (!bus?.on || !(bus.removeListener || bus.off) || !events?.OAI_PRESET_CHANGED_AFTER) return;
    let pending, timer, awaitingSave;
    const helper = () => W.TavernHelper || SCRIPT_W?.TavernHelper;
    const single = scripts => {
      const panel = Array.isArray(scripts) && scripts.length === 1 && scripts[0];
      return panel?.type === 'script' && panel.id === PANEL_SCRIPT_ID && panel.enabled === true &&
        typeof panel.content === 'string' && panel.content.includes(HOST_ID) ? panel : null;
    };
    const selected = (c, name) => c?.mainApi === 'openai' &&
      c.chatCompletionSettings?.preset_settings_openai === name &&
      c.getPresetManager?.('openai')?.getSelectedPresetName?.() === name;
    const script = obj => single(obj?.extensions?.tavern_helper?.scripts);
    function prepare(e) {
      pending = null;
      awaitingSave = null;
      clearTimeout(timer);
      try {
        const name = e?.presetName, c = live();
        if (!name || !selected(c,name)) return;
        const next = script(validateRemotePreset(e.data)), old = script(c.chatCompletionSettings);
        if (!old || !next || old.content === next.content ||
            single(helper()?.getScriptTrees?.({type:'preset'}))?.content !== old.content) return;
        pending = {name, old:old.content, next:next.content};
        timer = setTimeout(()=>{ pending=null; },30000);
      } catch { /* 不是可单独核对的面板，交由宿主处理。 */ }
    }
    function stale(job) {
      const c=live(), th=helper();
      if (runtimeDisposed || selectionEpoch!==job.epoch || !selected(c,job.name) ||
          typeof th?.replaceScriptTrees!=='function') return;
      const preset=c.getPresetManager('openai').getCompletionPresetByName?.(job.name);
      const current=script(c.chatCompletionSettings), saved=script(preset);
      const active=single(th.getScriptTrees?.({type:'preset'}));
      if (current?.content===job.next && saved?.content===job.next && active?.content===job.old) return {c,th,active,saved,preset};
    }
    async function reconcile(job) {
      const warn = () => W.toastr?.warning?.('请先保存输入框里的草稿，刷新页面后再使用新预设。','Hemini 仍在使用旧面板',{timeOut:0,extendedTimeOut:0});
      try {
        const a=stale(job);
        if (!a) return;
        const {c}=a;
        if (!c.Popup?.show?.confirm || !c.POPUP_RESULT || Object.keys(a.preset.extensions.tavern_helper.variables||{}).length ||
            c.streamingProcessor && !c.streamingProcessor.isFinished) return warn();
        const choice=await c.Popup.show.confirm('加载刚导入的 Hemini 面板？',
          '同名预设已替换，当前页还在运行旧脚本。只在你信任这个文件时加载新面板。',
          {okButton:'加载新面板',cancelButton:'稍后刷新'});
        const b=stale(job);
        if (!b) return;
        if (choice!==c.POPUP_RESULT.AFFIRMATIVE || busy || b.c.streamingProcessor && !b.c.streamingProcessor.isFinished) return warn();
        await b.th.replaceScriptTrees([cloneJson(b.saved)],{type:'preset'});
        if (stale(job)) warn();
      } catch { if (!runtimeDisposed && selectionEpoch===job.epoch) warn(); }
    }
    function afterSave() {
      if (!awaitingSave) return;
      const job=awaitingSave;
      awaitingSave=null;
      clearTimeout(timer);
      timer=setTimeout(()=>reconcile(job),0);
    }
    const changed=()=>{
      ++selectionEpoch;
      const job=pending;
      pending=awaitingSave=null; clearTimeout(timer);
      if (job) {
        job.epoch=selectionEpoch;
        // 同名文件先写入，活动连接随后才落盘。先等酒馆的保存回执，
        // 避免玩家点「稍后刷新」立刻刷新时重新载入旧连接。旧宿主没有该事件时限时复查。
        awaitingSave=job;
        timer=setTimeout(afterSave,events.SETTINGS_UPDATED ? 3200 : 0);
      }
    };
    for(const [event,fn] of [[events.OAI_PRESET_IMPORT_READY,prepare],[events.OAI_PRESET_CHANGED_AFTER,changed],
        [events.SETTINGS_UPDATED,afterSave]]) {
      if (!event) continue;
      bus.on(event,fn);
      cleanupFns.push(()=>{clearTimeout(timer); pending=awaitingSave=null; (bus.removeListener || bus.off).call(bus,event,fn);});
    }
  }

  function readMeta() {
    try {
      const raw = W.localStorage.getItem(UPDATE_META_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch { return {}; }
  }

  function writeMeta(patch) {
    try {
      const next = { ...readMeta(), ...patch };
      W.localStorage.setItem(UPDATE_META_KEY, JSON.stringify(next));
      return next;
    } catch { return patch || {}; }
  }

  function readAutoUpdate() {
    return readBoolPref(UPDATE_AUTO_KEY, true);
  }

  function setAutoUpdate(on) {
    writeBoolPref(UPDATE_AUTO_KEY, !!on);
    notifyPanelRefresh();
    return !!on;
  }

  function compareSemver(a, b) {
    const ma = SAFE_SEMVER_RE.exec(String(a || '').trim());
    const mb = SAFE_SEMVER_RE.exec(String(b || '').trim());
    if (!ma || !mb) return 0;
    for (let i = 1; i <= 3; i++) {
      const da = Number(ma[i]);
      const db = Number(mb[i]);
      if (da !== db) return da > db ? 1 : -1;
    }
    return 0;
  }

  function formatRelTime(ts) {
    if (!ts || typeof ts !== 'number') return '尚未检查';
    const diff = Math.max(0, Date.now() - ts);
    if (diff < 60 * 1000) return '刚刚';
    if (diff < 60 * 60 * 1000) return Math.floor(diff / 60000) + ' 分钟前';
    if (diff < 24 * 60 * 60 * 1000) return Math.floor(diff / 3600000) + ' 小时前';
    const d = new Date(ts);
    const pad = n => String(n).padStart(2, '0');
    return (d.getMonth() + 1) + '-' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function buildSources(relPath, bustCache) {
    const q = bustCache ? ('?t=' + Date.now()) : '';
    const repo = UPDATE_REPO;
    const branch = UPDATE_BRANCH;
    return [
      'https://raw.githubusercontent.com/' + repo + '/' + branch + '/' + relPath + q,
      'https://cdn.jsdelivr.net/gh/' + repo + '@' + branch + '/' + relPath + q,
      'https://fastly.jsdelivr.net/gh/' + repo + '@' + branch + '/' + relPath + q,
    ];
  }

  async function fetchTextWithFallback(urls) {
    const fetchFn = (typeof W.fetch === 'function' ? W.fetch.bind(W) : (typeof fetch === 'function' ? fetch : null));
    if (!fetchFn) throw new Error('当前环境不支持网络请求');
    let lastErr = null;
    for (const url of urls) {
      let timer = null;
      try {
        const ctrl = typeof W.AbortController === 'function'
          ? new W.AbortController()
          : (typeof AbortController === 'function' ? new AbortController() : null);
        const opts = { cache: 'no-store' };
        if (ctrl) {
          opts.signal = ctrl.signal;
          timer = setTimeout(() => { try { ctrl.abort(); } catch { } }, UPDATE_FETCH_TIMEOUT_MS);
        }
        const res = await fetchFn(url, opts);
        if (timer) { clearTimeout(timer); timer = null; }
        if (!res || !res.ok) {
          lastErr = new Error('HTTP ' + (res ? res.status : 'unknown'));
          continue;
        }
        const text = await res.text();
        if (text && text.length) return { text, url };
        lastErr = new Error('远端返回空内容');
      } catch (err) {
        if (timer) { clearTimeout(timer); timer = null; }
        lastErr = err;
      }
    }
    throw lastErr || new Error('连接 GitHub 失败');
  }

  // 标准 FIPS 180-4 SHA-256（优先 WebCrypto，局域网 HTTP 无 crypto.subtle 时回退纯 JS 实现）
  const SHA256_K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];

  function encodeUtf8(str) {
    if (typeof W.TextEncoder === 'function') return new W.TextEncoder().encode(str);
    if (typeof TextEncoder === 'function') return new TextEncoder().encode(str);
    const out = [];
    for (let i = 0; i < str.length; i++) {
      let c = str.charCodeAt(i);
      if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
        const c2 = str.charCodeAt(++i);
        c = 0x10000 + ((c - 0xd800) << 10) + (c2 - 0xdc00);
      }
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
      else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
      else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
    return new Uint8Array(out);
  }

  function sha256Pure(bytes) {
    const bitLen = bytes.length * 8;
    const totalLen = Math.ceil((bytes.length + 9) / 64) * 64;
    const buf = new Uint8Array(totalLen);
    buf.set(bytes);
    buf[bytes.length] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(totalLen - 8, Math.floor(bitLen / 0x100000000), false);
    dv.setUint32(totalLen - 4, bitLen >>> 0, false);

    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
    let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    const w = new Uint32Array(64);

    for (let off = 0; off < totalLen; off += 64) {
      for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4, false);
      for (let i = 16; i < 64; i++) {
        const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
        const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let i = 0; i < 64; i++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0;
        d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
      h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
    }
    return [h0, h1, h2, h3, h4, h5, h6, h7].map(n => n.toString(16).padStart(8, '0')).join('');
  }

  async function sha256Hex(str) {
    const bytes = encodeUtf8(str);
    try {
      const subtle = (W.crypto && W.crypto.subtle) || (typeof crypto !== 'undefined' && crypto && crypto.subtle);
      if (subtle && typeof subtle.digest === 'function') {
        const digest = await subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
      }
    } catch { }
    return sha256Pure(bytes);
  }

  function validateManifest(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('版本清单格式无效');
    if (raw.name !== 'Hemini') throw new Error('版本清单项目名不匹配');
    if (!SAFE_SEMVER_RE.test(String(raw.version || ''))) throw new Error('版本号格式无效');
    if (!SAFE_PRESET_FILE_RE.test(String(raw.file || ''))) throw new Error('预设文件名不符合规范');
    if (!SAFE_SHA256_RE.test(String(raw.sha256 || ''))) throw new Error('缺少有效 SHA-256 校验值');
    const size = Number(raw.size);
    if (!Number.isFinite(size) || size < 10000 || size > 5000000) throw new Error('预设体积超出合理范围');
    return {
      version: String(raw.version),
      panelVersion: String(raw.panelVersion || ''),
      file: String(raw.file),
      sha256: String(raw.sha256).toLowerCase(),
      size,
      releasedAt: String(raw.releasedAt || ''),
      changelog: Array.isArray(raw.changelog) ? raw.changelog.map(x => String(x || '').trim()).filter(Boolean).slice(0, 8) : [],
      releaseUrl: String(raw.releaseUrl || ('https://github.com/' + UPDATE_REPO)),
    };
  }

  function validateRemotePreset(obj) {
    if (!obj || typeof obj !== 'object') throw new Error('远端预设 JSON 无效');
    if (!Array.isArray(obj.prompts) || !Array.isArray(obj.prompt_order) || !obj.prompt_order.length) {
      throw new Error('远端预设缺少 prompts 或 prompt_order');
    }
    const ids = new Set(obj.prompts.map(p => p && p.identifier).filter(Boolean));
    for (const coreId of CORE_SIGNATURE_IDS) {
      if (!ids.has(coreId)) throw new Error('远端预设缺少核心条目：' + coreId);
    }
    const rxList = obj.extensions && Array.isArray(obj.extensions.regex_scripts) ? obj.extensions.regex_scripts : null;
    if (!rxList || rxList.length < 10) throw new Error('远端预设内置正则数量异常');
    const thScripts = obj.extensions && obj.extensions.tavern_helper && Array.isArray(obj.extensions.tavern_helper.scripts)
      ? obj.extensions.tavern_helper.scripts
      : null;
    const panelSc = thScripts && thScripts.find(s => s && s.id === PANEL_SCRIPT_ID);
    if (!panelSc || typeof panelSc.content !== 'string' || panelSc.content.length < 10000 || !panelSc.content.includes(HOST_ID)) {
      throw new Error('远端预设缺少有效的设置面板脚本');
    }
    return obj;
  }

  function readPromptEnabledMap(presetLike, oaiLike) {
    const map = {};
    const absorb = src => {
      if (!src || typeof src !== 'object') return;
      if (Array.isArray(src.prompts)) {
        for (const p of src.prompts) {
          if (p && p.identifier && typeof p.enabled === 'boolean') map[p.identifier] = p.enabled;
        }
      }
      if (Array.isArray(src.prompt_order)) {
        const pick = cid => src.prompt_order.find(po => po && String(po.character_id) === String(cid) && Array.isArray(po.order));
        const chosen = pick(100001) || pick(100000) || src.prompt_order.find(po => po && Array.isArray(po.order));
        if (chosen) {
          for (const item of chosen.order) {
            if (item && item.identifier && typeof item.enabled === 'boolean') map[item.identifier] = item.enabled;
          }
        }
      }
    };
    absorb(presetLike);
    absorb(oaiLike);
    return map;
  }

  function cloneJson(v) {
    return JSON.parse(JSON.stringify(v));
  }

  // 原地合并新版预设：更新全部 Hemini 提示词/正则/脚本，同时完整保留用户已调好的开关、采样参数、自定义条目与自定义正则
  // 撤掉的规则：e004 第三方线路文本兼容
  const GONE_RULES = new Set(['8c14a9f0-31b2-4e7a-9c11-01a5b7d2e004']), stillUsed = l => (Array.isArray(l) ? l : []).filter(r => !GONE_RULES.has(String(r?.id)));
  function mergePresetData(localPreset, remotePreset, localOai) {
    const userEnabled = readPromptEnabledMap(localPreset, localOai);
    const remotePrompts = cloneJson(remotePreset.prompts);
    const remotePromptIds = new Set(remotePrompts.map(p => p && p.identifier).filter(Boolean));
    for (const p of remotePrompts) {
      if (p && p.identifier && Object.prototype.hasOwnProperty.call(userEnabled, p.identifier)) {
        p.enabled = !!userEnabled[p.identifier];
      }
    }
    const localPrompts = Array.isArray(localPreset && localPreset.prompts)
      ? localPreset.prompts
      : (Array.isArray(localOai && localOai.prompts) ? localOai.prompts : []);
    // 面板只动态渲染本版原厂篇幅。玩家在酒馆手写的同名正文也应跨后续升级保留。
    const wordId='hemini_word_count_2000';
    const localWord=localPrompts.find(p=>p?.identifier===wordId);
    const remoteWord=remotePrompts.find(p=>p?.identifier===wordId);
    if (remoteWord && typeof localWord?.content==='string' && !HeminiAdvanced.factoryText(localWord) && !HeminiWords.outdated(localWord.content))
      remoteWord.content=localWord.content;
    const customPrompts = [];
    for (const lp of localPrompts) {
      if (lp && lp.identifier && !remotePromptIds.has(lp.identifier)) {
        customPrompts.push(cloneJson(lp));
      }
    }
    // 以本地自建项右边第一条仍存在的内置项为锚点，保留前置、夹层、尾部与同组先后。
    function keepPlacement(remote, local, key) {
      const positions = new Map(remote.map((item, i) => [item?.[key], i]));
      const slots = Array.from({ length: remote.length + 1 }, () => []);
      const first = local.findIndex(x => x?.[key] && positions.has(x[key]));
      let slot = remote.length;
      for (let i = local.length - 1; i >= 0; --i) {
        const item = local[i];
        if (!item) continue;
        const id = item[key];
        if (id && positions.has(id)) slot = Math.min(slot, positions.get(id));
        else slots[i < first ? 0 : slot].push(cloneJson(item));
      }
      const out = [];
      for (let i = 0; i <= remote.length; i++) {
        out.push(...slots[i].reverse());
        if (i < remote.length) out.push(remote[i]);
      }
      return out;
    }
    const mergedPrompts = keepPlacement(remotePrompts, localPrompts, 'identifier');
    const buildOrderItems = (baseOrder, localOrderList) => {
      const local = Array.isArray(localOrderList) ? localOrderList : [];
      const switches = new Map(local.filter(i => i && typeof i.enabled === 'boolean').map(i => [i.identifier, i.enabled]));
      const items = keepPlacement(cloneJson(baseOrder || []), local, 'identifier');
      const seen = new Set();
      for (const it of items) {
        if (!it?.identifier) continue;
        seen.add(it.identifier);
        if (switches.has(it.identifier)) it.enabled = switches.get(it.identifier);
        else if (Object.prototype.hasOwnProperty.call(userEnabled, it.identifier)) it.enabled = !!userEnabled[it.identifier];
      }
      if (!local.length) for (const cp of customPrompts) {
        if (!seen.has(cp.identifier)) items.push({ identifier: cp.identifier, enabled: cp.enabled !== false });
      }
      return items;
    };

    const localOrders = Array.isArray(localPreset && localPreset.prompt_order)
      ? localPreset.prompt_order
      : (Array.isArray(localOai && localOai.prompt_order) ? localOai.prompt_order : []);
    const localOrderByCid = new Map(localOrders.filter(po => po && Array.isArray(po.order)).map(po => [String(po.character_id), po.order]));
    const remoteOrders = cloneJson(remotePreset.prompt_order);
    const mergedOrders = [];
    const seenCids = new Set();
    for (const rpo of remoteOrders) {
      if (!rpo || !Array.isArray(rpo.order)) continue;
      const cidKey = String(rpo.character_id);
      seenCids.add(cidKey);
      mergedOrders.push({
        character_id: rpo.character_id,
        order: buildOrderItems(rpo.order, localOrderByCid.get(cidKey)),
      });
    }
    const templateOrder = (remoteOrders.find(po => String(po.character_id) === '100001') || remoteOrders[0] || {}).order || [];
    for (const lpo of localOrders) {
      if (!lpo || !Array.isArray(lpo.order)) continue;
      const cidKey = String(lpo.character_id);
      if (seenCids.has(cidKey)) continue;
      seenCids.add(cidKey);
      mergedOrders.push({
        character_id: lpo.character_id,
        order: buildOrderItems(templateOrder, lpo.order),
      });
    }

    // 合并正则：保留用户每个正则的开关状态与自定义非 Hemini 正则
    const localRx = (localPreset && localPreset.extensions && Array.isArray(localPreset.extensions.regex_scripts))
      ? localPreset.extensions.regex_scripts
      : ((localOai && localOai.extensions && Array.isArray(localOai.extensions.regex_scripts)) ? localOai.extensions.regex_scripts : []);
    const userRxDisabled = new Map();
    for (const r of localRx) {
      if (r && r.id) userRxDisabled.set(String(r.id), !!r.disabled);
    }
    const remoteRx = cloneJson(remotePreset.extensions.regex_scripts);
    for (const r of remoteRx) {
      if (r && r.id && userRxDisabled.has(String(r.id))) {
        r.disabled = userRxDisabled.get(String(r.id));
      }
    }
    const mergedRx = keepPlacement(remoteRx, stillUsed(localRx), 'id');

    // 合并酒馆助手脚本：替换 Hemini 设置面板脚本，保留其余脚本与变量
    const localTh = (localPreset && localPreset.extensions && localPreset.extensions.tavern_helper)
      || (localOai && localOai.extensions && localOai.extensions.tavern_helper)
      || {};
    const localScripts = Array.isArray(localTh.scripts) ? localTh.scripts : [];
    const remoteScripts = cloneJson(remotePreset.extensions.tavern_helper.scripts);
    const remotePanel = remoteScripts.find(s => s && s.id === PANEL_SCRIPT_ID) || remoteScripts[0];
    const localPanel = localScripts.find(s => s && s.id === PANEL_SCRIPT_ID);
    if (localPanel && typeof localPanel.enabled === 'boolean') remotePanel.enabled = localPanel.enabled;
    const mergedScripts = keepPlacement([remotePanel], localScripts, 'id');
    const mergedVars = localTh && typeof localTh.variables === 'object' && localTh.variables
      ? cloneJson(localTh.variables)
      : (remotePreset.extensions.tavern_helper.variables ? cloneJson(remotePreset.extensions.tavern_helper.variables) : {});

    // 合并顶层字段：保留用户现有采样与客户端参数，补全远端新增字段
    const mergedPreset = {
      ...cloneJson(remotePreset),
      ...(localPreset && typeof localPreset === 'object' ? cloneJson(localPreset) : {}),
      prompts: mergedPrompts,
      prompt_order: mergedOrders,
      extensions: {
        ...((remotePreset.extensions && typeof remotePreset.extensions === 'object') ? cloneJson(remotePreset.extensions) : {}),
        ...((localPreset && localPreset.extensions && typeof localPreset.extensions === 'object') ? cloneJson(localPreset.extensions) : {}),
        regex_scripts: mergedRx,
        tavern_helper: {
          ...((localTh && typeof localTh === 'object') ? cloneJson(localTh) : {}),
          scripts: mergedScripts,
          variables: mergedVars,
        },
      },
    };
    return { mergedPreset, mergedPrompts, mergedOrders, mergedRx, mergedScripts };
  }

  function isBusyForSilentUpdate() {
    if (runtimeDisposed || busy) return true;
    if (activeTeardown) return true; // 设置面板正在打开
    if (summaryEngine.isBusy()) return true; // 正在总结，换脚本会丢掉已付费的结果
    try {
      if (D.getElementById(SUMMARY_HOST_ID)) return true; // 总结档案打开中
      if (typeof GUIDE_HOST_ID === 'string' && D.getElementById(GUIDE_HOST_ID)) return true; // 引导中
      const pre = D.getElementById('preloader');
      if (pre && W.getComputedStyle) {
        const cs = W.getComputedStyle(pre);
        if (cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity || 1) > 0.05) return true;
      }
      const stop = D.getElementById('mes_stop');
      if (stop && W.getComputedStyle) {
        const cs = W.getComputedStyle(stop);
        if (cs.display !== 'none' && cs.visibility !== 'hidden') return true;
      }
    } catch { }
    return false;
  }

  function toTavernRegex(r) {
    const pl = Array.isArray(r.placement) ? r.placement : [];
    return {
      id: r.id,
      script_name: r.scriptName,
      enabled: !r.disabled,
      find_regex: r.findRegex,
      trim_strings: Array.isArray(r.trimStrings) ? r.trimStrings : [],
      replace_string: r.replaceString || '',
      source: {
        user_input: pl.includes(1),
        ai_output: pl.includes(2),
        slash_command: pl.includes(3),
        world_info: pl.includes(5),
        reasoning: pl.includes(6),
      },
      destination: {
        display: !!r.markdownOnly,
        prompt: !!r.promptOnly,
      },
      run_on_edit: !!r.runOnEdit,
      min_depth: typeof r.minDepth === 'number' ? r.minDepth : null,
      max_depth: typeof r.maxDepth === 'number' ? r.maxDepth : null,
    };
  }

  async function applyManifest(manifest, opts) {
    const silent = !!(opts && opts.silent);
    if (busy || runtimeDisposed) return { ok: false, reason: 'busy' };
    if (!manifest) return { ok: false, reason: 'no_manifest' };

    const ctx = W.SillyTavern && typeof W.SillyTavern.getContext === 'function' ? W.SillyTavern.getContext() : null;
    const pm = ctx && typeof ctx.getPresetManager === 'function' ? ctx.getPresetManager('openai') : null;
    const oai = ctx && ctx.chatCompletionSettings;
    if (!ctx || !pm || !oai || typeof pm.savePreset !== 'function') {
      const msg = '当前环境未开放酒馆预设写入，请前往 GitHub 手动下载导入';
      if (!silent) {
        phase = 'error';
        statusNote = msg;
        notifyPanelRefresh();
        notifyPanelToast(msg, true);
      }
      return { ok: false, reason: 'readonly' };
    }

    const epoch = selectionEpoch;
    const liveEnv = await adapter.load();
    if (!liveEnv || liveEnv.kind !== 'st' || !liveEnv.isHemini) {
      return { ok: false, reason: 'not_hemini' };
    }
    const selected = () => String(pm.getSelectedPresetName?.() || liveEnv.presetName || '');
    const presetName = selected();
    if (!presetName) return { ok: false, reason: 'not_hemini' };
    const changed = () => runtimeDisposed || epoch !== selectionEpoch || selected() !== presetName ||
      W.SillyTavern.getContext()?.chatCompletionSettings !== oai;
    const cancel = () => {
      busy = false;
      phase = 'available';
      if (!runtimeDisposed) notifyPanelRefresh();
      return { ok:false, reason:'preset_changed' };
    };
    if (changed()) return cancel();

    busy = true;
    phase = 'applying';
    statusNote = '正在下载并校验 v' + manifest.version + '…';
    notifyPanelRefresh();

    try {
      const { text } = await fetchTextWithFallback(buildSources(manifest.file, false));
      const actualSha = await sha256Hex(text);
      if (actualSha !== manifest.sha256) {
        throw new Error('SHA-256 校验未通过，已中止写入');
      }
      const parsed = validateRemotePreset(JSON.parse(text));

      // 下载时玩家可能已切换预设。过期回执不能写进新选中的预设。
      if (changed()) return cancel();
      // 下载要几秒到十几秒。这期间开始聊天或总结，就等空闲再装，换脚本会丢掉正在接收的正文。
      if (silent) {
        busy = false;
        if (isBusyForSilentUpdate()) {
          phase = 'available';
          notifyPanelRefresh();
          scheduleSilentRetry();
          return { ok: true, hasUpdate: true, deferred: true, manifest };
        }
        busy = true;
      }
      // 同 ID 的旧面板可能不含工具模块，避免自动更新时移除这项功能。
      if (silent && HeminiToolBody) {
        const next = parsed.extensions.tavern_helper.scripts.find(s => s?.id === PANEL_SCRIPT_ID);
        if (!/^\/\/ @hemini-tool-body \d+\s*$/m.test(next.content)) {
          writeMeta({ noToolVersion: manifest.version });
          busy = false;
          phase = 'available';
          notifyPanelRefresh();
          return { ok: true, hasUpdate: true, manualOnly: true, manifest };
        }
      }
      const savedPreset = (presetName && typeof pm.getCompletionPresetByName === 'function')
        ? pm.getCompletionPresetByName(presetName)
        : null;
      const { mergedPreset, mergedPrompts, mergedOrders, mergedRx, mergedScripts } = mergePresetData(savedPreset, parsed, oai);

      // 1. 同步内存中的实时 oai_settings
      oai.prompts = cloneJson(mergedPrompts);
      oai.prompt_order = cloneJson(mergedOrders);
      if (!oai.extensions || typeof oai.extensions !== 'object') oai.extensions = {};
      oai.extensions.regex_scripts = cloneJson(mergedRx);
      oai.extensions.tavern_helper = cloneJson(mergedPreset.extensions.tavern_helper);

      // 2. 原地写入预设缓存对象并落盘到酒馆服务器
      if (savedPreset && typeof savedPreset === 'object') {
        Object.assign(savedPreset, mergedPreset);
        await pm.savePreset(presetName, savedPreset, { skipUpdate: true });
      } else if (presetName) {
        await pm.savePreset(presetName, mergedPreset, { skipUpdate: true });
      }

      // 3. 持久化客户端设置并刷新原生提示词管理器
      if (changed()) return cancel();
      if (typeof ctx.saveSettings === 'function') {
        try { await ctx.saveSettings(); } catch { if (!changed()) ctx.saveSettingsDebounced?.(); }
      } else if (typeof ctx.saveSettingsDebounced === 'function') {
        ctx.saveSettingsDebounced();
      }
      if (changed()) return cancel();
      if (adapter && typeof adapter.refreshPromptManager === 'function') {
        try { await adapter.refreshPromptManager(); } catch { }
      }

      // 4. 手动点击更新时同步刷新正则渲染（后台静默更新不打断当前楼层阅读）
      if (changed()) return cancel();
      const th = W.TavernHelper || (SCRIPT_W && SCRIPT_W.TavernHelper) || null;
      if (!silent && th && typeof th.replaceTavernRegexes === 'function') {
        try {
          await th.replaceTavernRegexes(mergedRx.map(toTavernRegex), { type: 'preset' });
        } catch { }
      }

      if (changed()) return cancel();
      writeMeta({
        lastUpdatedFrom: PRESET_VER,
        lastUpdatedTo: manifest.version,
        noToolVersion: '',
        lastUpdatedAt: Date.now(),
        latestVer: manifest.version,
        lastError: '',
      });
      try {
        W.localStorage.setItem(UPDATE_JUST_KEY, JSON.stringify({
          from: PRESET_VER,
          to: manifest.version,
          mode: silent ? 'auto' : 'manual',
          at: Date.now(),
        }));
      } catch { }

      phase = 'applied';
      statusNote = '已更新至 v' + manifest.version + '（开关与参数已保留）';
      busy = false;

      // 5. 最后热重载酒馆助手预设脚本，保持 Pinia 缓存一致并立即启用新版面板
      let hotReloaded = false;
      if (th && typeof th.replaceScriptTrees === 'function') {
        try {
          th.replaceScriptTrees(mergedScripts, { type: 'preset' });
          hotReloaded = true;
        } catch { }
      }
      if (!hotReloaded) {
        notifyPanelRefresh();
        notifyPanelToast('Hemini 已更新至 v' + manifest.version + '，刷新页面后生效', false);
      }
      return { ok: true, version: manifest.version, hotReloaded };
    } catch (err) {
      const msg = String((err && err.message) || err || '未知错误');
      writeMeta({ lastError: msg });
      busy = false;
      phase = 'error';
      statusNote = '更新失败：' + msg;
      notifyPanelRefresh();
      if (!silent) notifyPanelToast('更新失败：' + msg, true);
      return { ok: false, error: msg };
    }
  }

  async function checkForUpdate(opts) {
    if (WORKSHOP_TRIAL) { if (opts?.manual) W.toastr?.info('工坊体验版不检查正式更新。'); return {ok:true,skipped:true}; }
    const manual = !!(opts && opts.manual);
    const allowSilentApply = !!(opts && opts.allowSilentApply);
    if (busy || runtimeDisposed) return { ok: false, reason: 'busy' };

    const meta = readMeta();
    const pendingKnownUpdate = !!(meta.latestVer && compareSemver(meta.latestVer, PRESET_VER) > 0);
    const manualOnly = HeminiToolBody && meta.noToolVersion === meta.latestVer && !!meta.latestVer;
    if (!manual && meta.lastCheckAt && (Date.now() - meta.lastCheckAt) < UPDATE_CHECK_INTERVAL_MS && (manualOnly || !(pendingKnownUpdate && allowSilentApply && readAutoUpdate()))) {
      if (pendingKnownUpdate && !remoteManifest) {
        phase = 'available';
      }
      return { ok: true, skipped: true };
    }

    busy = true;
    phase = 'checking';
    statusNote = '正在连接 GitHub 检查最新版本…';
    if (manual) notifyPanelRefresh();

    try {
      const { text } = await fetchTextWithFallback(buildSources('manifest.json', true));
      const manifest = validateManifest(JSON.parse(text));
      const now = Date.now();
      remoteManifest = manifest;
      const cmp = compareSemver(manifest.version, PRESET_VER);
      writeMeta({
        lastCheckAt: now,
        latestVer: manifest.version,
        latestChangelog: manifest.changelog,
        lastError: '',
      });
      busy = false;

      if (cmp > 0) {
        phase = 'available';
        statusNote = '发现新版本 v' + manifest.version;
        notifyPanelRefresh();
        try { quickBar && quickBar.renderOnly(); } catch { }

        if (allowSilentApply && readAutoUpdate()) {
          if (isBusyForSilentUpdate()) {
            scheduleSilentRetry();
            return { ok: true, hasUpdate: true, deferred: true, manifest };
          }
          return await applyManifest(manifest, { silent: true });
        }
        if (manual) {
          notifyPanelToast('发现新版本 v' + manifest.version + '，可点击「立即更新」', false);
        }
        return { ok: true, hasUpdate: true, manifest };
      }

      phase = 'uptodate';
      statusNote = '当前已是最新版本 v' + PRESET_VER;
      notifyPanelRefresh();
      if (manual) notifyPanelToast('当前已是最新版本 v' + PRESET_VER, false);
      return { ok: true, hasUpdate: false, manifest };
    } catch (err) {
      const msg = String((err && err.message) || err || '网络异常');
      busy = false;
      phase = manual ? 'error' : 'idle';
      statusNote = manual ? ('检查失败：' + msg) : '';
      writeMeta({ lastError: manual ? msg : (meta.lastError || '') });
      if (manual) {
        notifyPanelRefresh();
        notifyPanelToast('检查更新失败：' + msg, true);
      }
      return { ok: false, error: msg };
    }
  }

  function scheduleSilentRetry() {
    if (retryTimer || runtimeDisposed || retryCount >= 3) return;
    retryCount += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (runtimeDisposed || !remoteManifest || !readAutoUpdate()) return;
      if (compareSemver(remoteManifest.version, PRESET_VER) <= 0) return;
      if (isBusyForSilentUpdate()) {
        scheduleSilentRetry();
        return;
      }
      applyManifest(remoteManifest, { silent: true });
    }, 30000);
  }

  // ── 预设名跟着版本走 ── 名字里带着旧版本号的（Hemini-1.1.5），更新后改成新的（Hemini-1.2.0）；玩家自己起的名字不动。
  // 更新是把新内容写进原来那个预设，而且动手的是玩家手里的旧脚本，它不会改名。所以新版每次启动都看一眼，对不上就补上。
  // 旧文件不马上删：别的设备上开着的旧页面一保存，设置就会被改回旧名字，那时旧文件要是没了，面板就跟着不见了。
  // 改名时只从下拉框里拿掉，记一笔（RENAMED）；下次打开、看见新名字确实存住了，再删
  const NAME_VER_RE = /^(\s*hemini[\s\-_·.]*v?)(\d+\.\d+\.\d+)(?![\d.]*\d)/i, RENAMED = 'hemini_renamed';
  function wantedName(name, taken = []) {
    const m = NAME_VER_RE.exec(String(name || '')); if (!m || compareSemver(PRESET_VER, m[2]) <= 0) return '';
    const used = new Set(taken.map(x => String(x).toLowerCase())), base = m[1] + PRESET_VER + name.slice(m[0].length); let next = base; for (let i = 2; used.has(next.toLowerCase()); i++) next = base + ' (' + i + ')'; return next;
  }
  // 这两段在酒馆自己的页面里跑：酒馆助手发现预设换了，可能把脚本重新加载一遍，我们这个小页面没了，剩下的几步也要做完
  const RENAME_JOB = `async (from, to, key, ver) => {
    const ctx = window.SillyTavern.getContext(), pm = ctx.getPresetManager('openai'), list = pm.getPresetList(), names = list.preset_names, at = names[from], oai = ctx.chatCompletionSettings, bus = ctx.eventSource, ev = ctx.eventTypes || ctx.event_types, sel = document.querySelector('#settings_preset_openai');
    const say = (e, x) => bus.emitAndWait ? bus.emitAndWait(e, x) : bus.emit(e, x), note = { apiId: 'openai', oldName: from, newName: to }, opt = v => [...sel?.options || []].find(o => o.value === String(v)), same = () => oai.preset_settings_openai === from && names[from] === at;
    if (at === undefined || Array.isArray(names) || !same() || !opt(at)) return '';
    await pm.savePreset(to, list.presets[at], { skipUpdate: true }); if (!same()) return '';
    if (names[to] !== undefined) { opt(names[to])?.remove(); delete names[to]; }
    opt(at).textContent = to; names[to] = at; delete names[from]; oai.preset_settings_openai = to; ctx.extensionSettings[key] = { from, to, ver, at: Date.now() };
    for (const p of ctx.extensionSettings.connectionManager?.profiles || []) if (p?.preset === from) p.preset = to;
    say(ev.PRESET_RENAMED_BEFORE, note); say(ev.OAI_PRESET_CHANGED_AFTER); say(ev.PRESET_RENAMED, note); ctx.saveSettingsDebounced(); return to;
  }`;
  const CLEAR_JOB = `async (from, key) => {
    const ctx = window.SillyTavern.getContext(), names = ctx.getPresetManager('openai').getPresetList().preset_names, bus = ctx.eventSource, ev = ctx.eventTypes || ctx.event_types, at = names[from];
    const r = await fetch('/api/presets/delete', { method: 'POST', headers: ctx.getRequestHeaders(), body: JSON.stringify({ apiId: 'openai', name: from }) }); if (!r.ok) return false;
    [...document.querySelectorAll('#settings_preset_openai option')].find(o => o.value === String(at) && o.textContent === from)?.remove(); delete names[from]; delete ctx.extensionSettings[key];
    if (ev.PRESET_DELETED) bus.emit(ev.PRESET_DELETED, { apiId: 'openai', name: from }); ctx.saveSettingsDebounced(); return true;
  }`;
  // 已经撤掉的规则。升级是玩家手里的旧面板执行的，它会把新版没有的规则当成玩家自己加的留下来，所以新面板一启动就自己收拾
  async function dropGone(left = 300) {
    if (runtimeDisposed) return;
    try {
      const ctx = adapter.getST(), oai = ctx?.chatCompletionSettings, pm = ctx?.getPresetManager?.('openai'), name = pm?.getSelectedPresetName?.(), kept = name && pm.getCompletionPresetByName?.(name), has = x => Array.isArray(x?.extensions?.regex_scripts) && x.extensions.regex_scripts.some(r => GONE_RULES.has(String(r?.id)));
      if (!kept || !ownScript(kept) || !has(oai) && !has(kept)) return;
      if (occupied()) { if (left > 0) await new Promise(r => { renameTimer = setTimeout(r, 1000); }); return left > 0 ? dropGone(left - 1) : undefined; }
      if (has(oai)) oai.extensions.regex_scripts = stillUsed(oai.extensions.regex_scripts);
      if (has(kept)) { kept.extensions.regex_scripts = stillUsed(kept.extensions.regex_scripts); await pm.savePreset(name, kept, { skipUpdate: true }); }
      ctx.saveSettingsDebounced?.();
    } catch (err) { console.warn('Hemini 清理旧规则', err); }
  }
  let named = null; const nameSettled = new Promise(r => { named = r; });
  const ownScript = (preset, ver = PRESET_VER) => !!preset?.extensions?.tavern_helper?.scripts?.some(x => x?.id === PANEL_SCRIPT_ID && String(x.content).includes("const PRESET_VER = '" + ver + "';"));
  const sameBody = (a, b) => !!a && !!b && ['prompts', 'prompt_order', 'temperature', 'top_p', 'openai_max_tokens', 'openai_max_context', 'reasoning_effort'].every(k => JSON.stringify(a[k]) === JSON.stringify(b[k])) && ['regex_scripts', 'tavern_helper'].every(k => JSON.stringify(a.extensions?.[k]) === JSON.stringify(b.extensions?.[k]));
  const occupied = () => { try { return !!activeTeardown || busy || summaryEngine.isBusy() || !!D.getElementById(SUMMARY_HOST_ID) || !!D.getElementById('mes_stop')?.getClientRects().length; } catch { return false; } };
  async function settleName(left = 300) {
    if (runtimeDisposed) return;
    try {
      const ctx = adapter.getST(), pm = ctx?.getPresetManager?.('openai'), ev = ctx?.eventTypes || ctx?.event_types, name = pm?.getSelectedPresetName?.(), names = pm?.getPresetList?.()?.preset_names, box = ctx?.extensionSettings;
      // 酒馆 1.13.5 以下没有改名的通知，别的扩展跟不上，就不动
      if (!name || !names || !box || !ev?.PRESET_RENAMED_BEFORE || !ev.OAI_PRESET_CHANGED_AFTER || ctx.mainApi !== 'openai') return named('');
      const past = box[RENAMED], plain = wantedName(name), had = plain && [past?.from === name ? past.to : '', Object.keys(names).find(x => x.toLowerCase() === plain.toLowerCase())].find(x => x && names[x] !== undefined);
      // 新名字那一份已经在了：和手上这份一字不差的才用同一个名字；有一点不同就另起一个，那里面可能有玩家自己加的条目，盖上去就找不回来了
      const to = !plain ? '' : had && sameBody(pm.getCompletionPresetByName?.(had), pm.getCompletionPresetByName?.(name)) ? had : wantedName(name, Object.keys(names));
      // 上次改名留在硬盘上的那一份：里面的脚本得是当时那一版的才算；玩家后来自己又导入的同名旧版，不碰
      const old = past?.to === name && past.ver && names[past.from] !== undefined && ownScript(pm.getCompletionPresetByName?.(past.from), past.ver) ? past.from : '', go = !!to && ownScript(pm.getCompletionPresetByName?.(name));
      if (!go && !old) return named('');
      if (occupied()) { if (left > 0) renameTimer = setTimeout(() => settleName(left - 1), 1000); else named(''); return; }
      if (old) await W.eval('(' + CLEAR_JOB + ')')(old, RENAMED); if (!go || runtimeDisposed) return named('');
      const done = await W.eval('(' + RENAME_JOB + ')')(name, to, RENAMED, PRESET_VER); named(done || ''); if (!runtimeDisposed && done) notifyPanelRefresh();
    } catch (err) { console.warn('Hemini 预设改名', err); named(''); }
  }

  function consumeJustUpdatedToast() {
    try {
      const raw = W.localStorage.getItem(UPDATE_JUST_KEY);
      if (!raw) return;
      W.localStorage.removeItem(UPDATE_JUST_KEY);
      const info = JSON.parse(raw);
      if (!info || info.to !== PRESET_VER) return;
      const age = Date.now() - Number(info.at);
      if (!Number.isFinite(age) || age < 0 || age > 60000) return;
      const prefix = info.mode === 'auto' ? 'Hemini 已自动更新至 v' : 'Hemini 已更新至 v';
      // 先等本次脚本完成注册，再检查用户是否关闭了工具正文。回执只消费一次。
      return Promise.resolve().then(async () => {
        const changed = typeof info.from === 'string' && info.from && await heminiCalling.enable(info.from);
        if (runtimeDisposed) return;
        const msg = prefix + PRESET_VER + (changed ? '，已为当前预设开启函数调用。' : '。');
        try { W.toastr?.success(msg, 'Hemini'); } catch { }
      });
    } catch { }
  }

  function hasUpdate() {
    if (remoteManifest && compareSemver(remoteManifest.version, PRESET_VER) > 0) return true;
    const meta = readMeta();
    return !!(meta.latestVer && compareSemver(meta.latestVer, PRESET_VER) > 0);
  }

  const newest = () => {
    const meta = readMeta();
    if (remoteManifest && compareSemver(remoteManifest.version, PRESET_VER) > 0) return remoteManifest.version;
    return meta.latestVer && compareSemver(meta.latestVer, PRESET_VER) > 0 ? meta.latestVer : '';
  };
  // 两行设置给「面板」页，版本小结给它右边那一页。
  function rows(locked) {
    const meta = readMeta(), next = newest();
    const losing = !!(HeminiToolBody && next && meta.noToolVersion === next);
    const row = (key, title, desc, control) => '<div class="set-row" data-setting="' + key + '"><div class="set-copy"><span class="set-title"><b>' +
      esc(title) + '</b></span><small>' + esc(desc) + '</small></div>' + control + '</div>';
    const press = (act, text, cls, off) => '<button type="button" class="' + cls + '" data-act="' + act + '"' + (off ? ' disabled' : '') + '>' + esc(text) + '</button>';
    const desc = ['checking', 'applying', 'error', 'applied'].includes(phase) ? statusNote :
      next ? '发现新版本 v' + next + '。安装时将校验文件，并保留已修改的开关和参数。' + (losing ? '该版本不含「工具正文」，更新后将移除此功能。' : '') :
      (phase === 'uptodate' ? '当前已是最新版本。' : '') + '上次检查：' + formatRelTime(meta.lastCheckAt) + '。';
    return {
      autoUpdate: row('autoUpdate', titleOf('autoUpdate'), hintOf('autoUpdate'), toggleSwitch('toggleAutoUpdate', readAutoUpdate(), titleOf('autoUpdate'), false)),
      updates: row('updates', titleOf('updates'), desc, '<div class="row-acts">' +
        (next ? press('applyUpdate', phase === 'applying' ? '更新中…' : losing ? '移除工具正文并更新' : '更新到 v' + next, 'primary', locked || busy) : '') +
        press('checkUpdate', phase === 'checking' ? '检查中…' : next ? '重新检查' : '检查更新', 'plain sm', busy) + '</div>'),
    };
  }
  function brief() {
    const meta = readMeta(), next = newest();
    const logs = remoteManifest?.changelog?.length ? remoteManifest.changelog : Array.isArray(meta.latestChangelog) ? meta.latestChangelog : [];
    return { version: PRESET_VER, next, logs: next ? logs : [] };
  }

  function start() {
    watchImports();
    Promise.resolve(consumeJustUpdatedToast()).catch(() => { }).then(() => dropGone()).then(() => HeminiWords.heal(adapter.getST())).catch(err => console.warn('Hemini 更新篇幅条目', err)).then(() => settleName());      // 越早越好：改名会让酒馆助手把脚本重新加载一次，趁加载画面还盖着、或者刚更新完那一下，就看不出来
    bootTimer = setTimeout(() => {
      bootTimer = null;
      if (runtimeDisposed) return;
      checkForUpdate({ manual: false, allowSilentApply: true });
    }, UPDATE_BOOT_DELAY_MS);
    cleanupFns.push(() => {
      if (bootTimer) { clearTimeout(bootTimer); bootTimer = null; }
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      clearTimeout(renameTimer);
    });
  }

  return {
    start,
    checkNow: () => checkForUpdate({ manual: true, allowSilentApply: false }),
    applyNow: async () => {
      if (remoteManifest && compareSemver(remoteManifest.version, PRESET_VER) > 0) {
        return await applyManifest(remoteManifest, { silent: false });
      }
      const r = await checkForUpdate({ manual: true, allowSilentApply: false });
      if (r && r.hasUpdate && r.manifest) return await applyManifest(r.manifest, { silent: false });
      return r;
    },
    checkSilent: () => checkForUpdate({ manual: false, allowSilentApply: true }),
    readAutoUpdate,
    setAutoUpdate,
    hasUpdate,
    rows,
    brief,
    compareSemver,
    sha256Hex,
    mergePresetData,
    wantedName,
    nameSettled,
    getState: () => ({ phase, busy, statusNote, remoteManifest, autoUpdate: readAutoUpdate(), version: PRESET_VER }),
  };
})();

if (typeof runtimeHandle === 'object' && runtimeHandle && typeof runtimeHandle.registerUpdater === 'function') {
  runtimeHandle.registerUpdater(updaterEngine);
}
// 副本不自动联网覆盖，也不清理原来的同名预设。
const WORKSHOP_TRIAL = false;
if (!WORKSHOP_TRIAL) updaterEngine.start();
