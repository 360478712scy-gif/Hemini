// 剧情档案的界面。整屏四块玻璃：顶上是整个故事的天际线，左边挑卷，中间读和改，右边是长期账本。
// 和聊天存盘分开：这里只管显示和草稿，写回去一律走 port。字直接点进去就能改，草稿跟着卷走，翻来翻去不会丢；没存就关窗，会替玩家存上。
function createArchiveUI(port) {
  const sections = { volumes:'分卷纪要', ledger:'长期账本', settings:'归档设置' };
  let host, root, release, restore, state, draft, out = false, off = null;
  // 关窗先保留本页草稿。只在原聊天、原分支和原版档案里接续。
  const drafts = new Map();
  const find = s => root?.querySelector(s);
  const btn = (id, text, cls = 'quiet', attr = '') =>
    '<button type="button" class="' + cls + '" data-sa="' + esc(id) + '"' + attr + '>' + esc(text) + '</button>';
  const note = text => '<p class="p-note">' + esc(text) + '</p>';
  const row = (id, control, stack = false, hint = hintOf(id)) => '<div class="set-row' + (stack ? ' stack-sm' : '') + '">' +
    '<div class="set-copy"><span class="set-title"><b>' + esc(titleOf(id)) + '</b></span><small>' +
    esc(hint) + '</small></div>' + control + '</div>';
  const two = n => String(n).padStart(2,'0');
  const pinned = v => draft.edits.get('pin/' + port.volumeKey(v)) ?? v.pinned === true;
  const words = v => String(draft.edits.get('vol/' + port.volumeKey(v)) ?? v.summary ?? '');
  function setModalStatus(text, err = false) {
    if (!draft) return;
    draft.message = text || ''; draft.err = err;
    const status = find('#sum-msg'), dirty = draft.edits.size > 0;
    if (status) { status.classList.toggle('err',!!err); status.textContent = text || (dirty ? hintOf('needSave') : draft.hint || ''); }
    for (const k of ['saveManual','drop']) { const b = find('[data-sa="' + k + '"]'); if (b) { b.hidden = !dirty; b.disabled = state.busy; } }
  }
  function edit(key, value, original) {
    if (value === original) draft.edits.delete(key);
    else draft.edits.set(key,value);
    setModalStatus('');
  }
  function save(owner = draft) {
    if (owner.scope !== port.scope()) return;
    const edits = new Map(owner.edits);
    if (owner.saving?.size === edits.size && [...edits].every(([k,v]) => owner.saving.get(k) === v)) return;
    owner.saving = edits;
    const saved = () => {
      for (const [key,value] of edits) if (owner.edits.get(key) === value) owner.edits.delete(key);
      if (!owner.edits.size && drafts.get(owner.scope) === owner) drafts.delete(owner.scope);
    };
    return port.save(edits, saved, () => {
      if (owner.saving === edits) owner.saving = null;
      if (!draft && drafts.get(owner.scope) === owner && owner.scope === port.scope() && owner.edits.size)
        notifyPanelToast('本次修改未能保存，重开档案可继续编辑。', true);
    });
  }
  function resumeDraft() {
    if (draft.scope == null) draft.scope = state.scope;
    if (state.scope !== draft.scope || draft.edits.size) return false;
    const old = drafts.get(draft.scope);
    if (!old) return false;
    // 保存过程中可能短暂显示待提交的值。等结果确定再判断是否同一版。
    if (old.source !== state.source) {
      if (!state.busy) drafts.delete(draft.scope);
      return false;
    }
    drafts.delete(draft.scope);
    draft.edits = old.edits;
    draft.tab = old.tab;
    draft.at = old.at;
    return true;
  }
  function closeModal(keep = true) {
    if (!host) return; off?.(); off = null;
    summaryEngine.api.cancelList();
    if (draft.edits.size) {
      drafts.set(draft.scope, draft);
      if (keep) save();
    }
    const dialog = find('dialog');
    if (dialog?.open) { heminiForm.unsheet(dialog); dialog.close(); }
    host.remove(); release?.(); notifyPanelRefresh(); restore?.();
    host = root = release = restore = state = draft = null;
  }
  // 主面板和剧情档案共用同一个连接编辑器，不在归档模型配置里保存第二份。
  function vectorRow() {
    const current = externalProtocol?.retrievalState?.() || {};
    const cfg = externalProtocol?.getConfig?.();
    const hint = current.embed
      ? cfg?.mode !== 'full' ? '模型已接入。请将「消息整理」设为「满血」。'
        : cfg?.memory === 'all' ? '模型已接入。当前已发送全部纪要，无需检索。'
        : '已接入向量模型，已缓存 ' + current.size + ' 条向量。'
      : current.configured ? '已保存模型地址，连接后即可检索。'
        : '按意思查找相关剧情，换个说法也能找回旧事。';
    return row('semantic',btn('models',current.embed || current.configured || current.rank ? '管理' : '接入','plain',
      ' aria-label="配置向量化召回"'),false,hint);
  }
  function settings() {
    const c = state.cfg;
    if (draft.connection && c.modelMode === 'api') return summaryApiFields();
    const step = (act,label,value,n,min,max) => {
      const adjust = d => btn(act + '|' + d, d < 0 ? '−' : '+', 'plain',
        ' aria-label="' + (d < 0 ? '减少' : '增加') + esc(label) + '"' +
        (d < 0 && value <= min || d > 0 && value >= max ? ' disabled' : ''));
      return '<div class="sum-step">' + adjust(-n) + '<span>' + value + '</span>' + adjust(n) + '</div>';
    };
    return '<div class="sum-cfg">' +
      row('auto',toggleSwitch('toggleAuto',c.autoEnabled,titleOf('auto'),false).replace('data-act=', 'data-sa=')) +
      vectorRow() +
      row('side',summaryModelPicker(c, port.profiles()).replace(/<(select|input|button) /g, state.busy ? '<$1 disabled ' : '<$1 '),true) +
      row('batch',step('stepBatch','每批条数',c.batchSize,2,6,40)) +
      row('keep',step('stepKeep','保留条数',c.keepRecent,1,4,20)) +
      (state.vols.length ? row('undo',btn('undo','撤销归档','quiet grave',state.busy ? ' disabled' : '')) : '') +
      '</div>' + note('常规每卷约 24,000 字，超长单楼单独成卷。开场白与最近 ' + c.keepRecent + ' 条消息始终保留原文。' + (c.autoEnabled ?
        '待归档内容达到 ' + c.batchSize + ' 条、约 ' + state.badge.autoThreshold.toLocaleString('zh-CN') +
        ' 字，或下一条消息超出单卷容量时，自动归档一卷。' : '自动归档当前已关闭。'));
  }
  // 整个故事从头到尾画成一排楼：一层消息一座，写得越长楼越高；同一卷的连成一片街区，还没归档的只有轮廓，最近留着原文的是青色。楼层太多就几层并一座
  function skyline() {
    const vols = state.vols, len = state.lens.length, last = len - 1, keep = Math.max(1, len - state.cfg.keepRecent), most = Math.sqrt(Math.max(200, ...state.lens)), out = [], near = new Set(draft.ids), step = Math.max(1, Math.ceil(last / 260));
    const town = (a,b) => { let d = ''; const n = Math.ceil((b - a + 1) / step); for (let k = 0; k < n; k++) { const h = 100 - 14 - 84 * Math.min(1,Math.sqrt(Math.max(...state.lens.slice(a + k * step,Math.min(b,a + k * step + step - 1) + 1))) / most); d += 'M' + k + ' 100V' + h.toFixed(1) + 'h.8V100'; } return '<svg viewBox="0 0 ' + n + ' 100" preserveAspectRatio="none"><path d="' + d + '"/></svg>'; };
    const gap = (a,b) => { if (b < a) return; const cut = Math.min(b, keep - 1); if (cut >= a) out.push(['wait',a,cut]); if (b >= Math.max(a,keep)) out.push(['keep',Math.max(a,keep),b]); };
    let at = 1; [...vols.keys()].sort((a,b) => vols[a].from - vols[b].from).forEach(i => { const v = vols[i]; gap(at,v.from - 1); out.push([i,v.from,v.to]); at = Math.max(at,v.to + 1); }); gap(at,last);
    return out.map(([k,a,b],j) => { const css = '--n:' + (b - a + 1) + ';--i:' + (j / Math.max(1,out.length)).toFixed(3); if (typeof k === 'string') return '<span class="' + k + '" style="' + css + '">' + town(a,b) + '</span>';
      return '<button type="button" tabindex="-1" class="vol' + (pinned(vols[k]) ? ' pin' : '') + (near.has(k) ? '' : ' dim') + '" data-sa="go|' + k + '" aria-label="第 ' + (k + 1) + ' 卷" aria-current="' + (k === draft.at) + '" style="' + css + '">' + town(a,b) + '</button>'; }).join('');
  }
  function axis() {
    const v = state.vols[draft.at];
    return '<span>' + (v && draft.tab === 'volumes' ? '<b>第 ' + (draft.at + 1) + ' 卷</b>　第 ' + v.from + '～' + v.to + ' 楼' : '第 1 楼') + '</span><span><i></i>已整理<i class="w"></i>待整理<i class="k"></i>保留原文　　共 ' + Math.max(0,state.lens.length - 1) + ' 楼</span>';
  }
  function match() {
    const q = draft.query.trim().normalize('NFKC').toLowerCase(), exact = q.match(/^(?:第\s*)?(\d+)\s*卷?$/), ids = [];
    for (let i = state.vols.length - 1; i >= 0; i--) {
      const v = state.vols[i];
      if (draft.pins && !pinned(v)) continue;
      if (exact && Number(exact[1]) !== i + 1) continue;
      if (!exact && q && !words(v).normalize('NFKC').toLowerCase().includes(q)) continue;
      ids.push(i);
    }
    return ids;
  }
  // 列表里的那一行小字：搜到了就从搜到的地方开始写
  function peek(v) {
    const t = words(v).replace(/\s+/g,' ').trim(), q = draft.query.trim(), at = q && !/^(?:第\s*)?\d+\s*卷?$/.test(q) ? t.toLowerCase().indexOf(q.toLowerCase()) : -1;
    return at < 0 ? esc(t.slice(0,60)) : (at > 6 ? '…' : '') + esc(t.slice(Math.max(0,at - 6),at)) + '<mark>' + esc(t.slice(at,at + q.length)) + '</mark>' + esc(t.slice(at + q.length,at + q.length + 40));
  }
  function list() {
    const box = find('#sum-list'); if (!box) return;
    draft.ids = match(); const spot = draft.ids.indexOf(draft.at);
    heminiMorph(box, !draft.ids.length ? state.vols.length ? '<p class="arc-none">' + esc(hintOf('notFound')) + '</p>' : '' :
      (spot >= 0 ? '<div class="arc-cur" data-key="cur" style="--at:' + spot + '"></div>' : '') + draft.ids.map(i => { const v = state.vols[i];
        return '<button type="button" class="arc-v" role="option" data-key="v' + i + '" data-sa="go|' + i + '" aria-selected="' + (i === draft.at) + '" tabindex="' + (i === draft.at || spot < 0 && i === draft.ids[0] ? 0 : -1) + '"><i>' + two(i + 1) + '</i><b>第 ' + v.from + '～' + v.to + ' 楼</b>' + (pinned(v) ? '<em></em>' : '<s hidden></s>') + '<span>' + peek(v) + '</span></button>'; }).join(''));
    heminiMorph(find('.arc-sky'), skyline()); find('.arc-sky').classList.toggle('busy',!!state.busy); find('.arc-axis').innerHTML = axis();
  }
  function reader() {
    const v = state.vols[draft.at];
    if (!v) return '<div class="arc-page arc-void" data-key="void"><b>00</b><h3>' + esc(titleOf('empty')) + '</h3><p>' + esc(!state.badge.pendingCount ? '当前消息较少，尚无可归档内容。' : state.cfg.autoEnabled ? '已有 ' + state.badge.pendingCount + ' 条消息待归档，满 ' + state.cfg.batchSize + ' 条后自动整理为第一卷。' : '已有 ' + state.badge.pendingCount + ' 条消息可归档，点击「立即归档」整理第一卷，或在「归档设置」中开启自动归档。') + '</p></div>';
    const key = port.volumeKey(v), flag = pinned(v), no = draft.at + 1;
    return '<article class="arc-page" data-key="p' + esc(key) + '"' + (draft.turn ? ' data-in' : '') + '><div class="arc-hd"><b>' + two(no) + '</b><div><h3>第 ' + v.from + '～' + v.to + ' 楼</h3><small>' +
      esc(state.pool.has(v) && !flag ? hintOf('available') : hintOf('resident')) + '</small></div>' +
      btn('pin',flag ? '已固定' : '固定','arc-pin',' data-pin="' + esc(key) + '" data-saved="' + (v.pinned === true) + '" aria-pressed="' + flag + '" title="' + esc(hintOf('pin')) + '"') + '</div>' +
      '<textarea class="arc-ink" spellcheck="false" aria-label="第 ' + no + ' 卷纪要" data-vol="' + esc(key) + '">' + esc(v.summary || '') + '</textarea></article>';
  }
  const book = () => port.fields.map(([k]) => '<div data-key="f' + k + '"><label for="field-' + k + '">' + esc(titleOf(k)) + '</label><textarea class="arc-ink" spellcheck="false" rows="1" id="field-' + k + '" data-ledger="' + k + '" placeholder="' + esc(hintOf(k)) + '">' + esc(state.ledger[k] || '') + '</textarea></div>').join('');
  // 字有多少，格子就多高
  const grow = t => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; };
  function fields(box) {
    for (const t of box.querySelectorAll('textarea')) { const key = t.hasAttribute('data-vol') ? 'vol/' + t.dataset.vol : 'ledger/' + t.dataset.ledger, want = draft.edits.get(key) ?? t.defaultValue; if (t.value !== want) t.value = want; grow(t); }
  }
  function go(i, jump) {
    if (!state.vols[i]) return;
    if (draft.connection) { summaryEngine.api.cancelList(); draft.connection = false; }
    draft.tab = 'volumes'; if (i !== draft.at) { draft.at = i; draft.turn = true; heminiSound.play('step', i / state.vols.length); }
    renderModal(true); const r = find('.arc-v[aria-selected=true]'); r?.scrollIntoView({ block:'nearest' }); if (jump) r?.focus({ preventScroll:true });
  }
  function renderModal(reset = false) {
    if (!root) return;
    const body = find('#sum-body'), top = reset ? 0 : body.scrollTop, had = state?.vols.length, newest = !state || draft.at === had - 1, cur = state?.vols[draft.at], writing = root.activeElement?.matches('#sum-body textarea') || !!cur && draft.edits.has('vol/' + port.volumeKey(cur));
    state = port.view();
    const {badge,count,busy} = state;
    const resumed = resumeDraft();
    if (resumed || !draft.edits.size) draft.source = state.source;
    draft.tab ??= 'volumes';
    if (state.cfg.modelMode !== 'api') draft.connection = false;
    find('dialog').toggleAttribute('data-connection', !!draft.connection);
    if (!resumed && newest && !writing && state.vols.length !== had || !state.vols[draft.at]) { draft.at = state.vols.length - 1; draft.turn = had != null; }      // 正看着最新一卷时又归档了一卷，就跟过去；正在改字的不跟，免得把写到一半的那一卷换走
    find('dialog').dataset.tab = draft.tab;
    find('#sum-sub').textContent = '已归档 ' + badge.volumeCount + ' 卷 · 待归档 ' + badge.pendingCount + ' 条' +
      (badge.protectedCount ? ' · 保留状态 ' + badge.protectedCount + ' 条' : '') +
      (badge.skippedCount ? ' · 跳过 ' + badge.skippedCount + ' 条' : '');
    for (const b of root.querySelectorAll('[data-sa^="tab|"]')) b.setAttribute('aria-pressed', String(b.dataset.sa === 'tab|' + draft.tab));
    const banner = (text,button) => '<div class="sum-banner"><span>' + esc(text) + '</span>' + button + '</div>';
    list();
    const set = draft.tab === 'settings'; find('.arc-m').dataset.page = set ? 'settings' : 'volumes';
    heminiMorph(body, (badge.leakCount ? banner(badge.leakCount + ' 条已归档消息仍会随对话发送。', btn('repair','重新隐藏')) : '') +
      (state.cfg.autoEnabled ? badge.rewriteCount ? banner('有 ' + badge.rewriteCount + ' 卷的原文改过，之后会自动重写。','') : '' :
        badge.staleCount ? banner('原文已变更，' + badge.staleCount + ' 卷纪要已停用。', btn('prune','清理过期卷','quiet grave')) : '') +
      (set ? '<div data-key="set">' + settings() + '</div>' : reader())); draft.turn = false; fields(body);
    const shelf = find('.arc-book'); heminiMorph(shelf, book()); fields(shelf);
    draft.hint = !busy && !count && set ? '开场白和最近 ' + state.cfg.keepRecent + ' 条消息保留原文。' : '';
    heminiMorph(find('#sum-ft'), '<span id="sum-msg" role="status" class="sum-msg"></span><div class="sum-acts">' + btn('drop','放弃修改','quiet',' hidden') + btn('saveManual','保存修改','primary',' hidden') +
        btn('runNow',busy ? '正在处理…' : count ? '立即归档（' + count + ' 条）' : '立即归档','plain',busy || !count || draft.connection ? ' disabled' : '') + '</div>');
    const message = draft.message, issue = !message && !draft.edits.size && !busy && badge.issue;
    setModalStatus(message || (draft.edits.size ? '' : issue ? issue + (state.cfg.autoEnabled ? '处理好后会自动继续。' : '') : ''),draft.err || !!issue);
    if (issue) draft.err = false;
    draft.message = message;
    body.scrollTop = top;
  }
  function connection(show, message = '') {
    summaryEngine.api.cancelList();
    draft.connection = show;
    draft.message = message; draft.err = false;
    renderModal(true);
    const el = find(show ? '[data-sapi="provider"]' : '[data-sa="editApi"]');
    el?.focus({preventScroll:true});
    el?.scrollIntoView({block:'nearest'});
  }
  function handleAction(e) {
    if (!e.target.closest('.fw-win')) return out ? closeModal() : undefined;      // 按下、松开都在窗外才算点外面；从字里往外拖着选字，不算
    const b = e.target.closest('button[data-sa]');
    if (!b || b.disabled) return;
    const [action,arg] = b.dataset.sa.split('|');
    switch (action) {
      case 'close': return closeModal();
      case 'models': {
        const owner = draft;
        externalProtocol?.action('models', () => {
          if (draft === owner && host && draft.tab === 'settings' && !draft.connection) renderModal();
        });
        return;
      }
      case 'editApi': return connection(true);
      case 'backApi': return connection(false);
      case 'tab':
        if (draft.tab === arg) return draft.connection ? connection(false) : undefined;
        if (draft.connection) { summaryEngine.api.cancelList(); draft.connection = false; }
        draft.tab = arg; draft.turn = true;
        if (!state.busy) setModalStatus('');
        return renderModal(true);
      case 'go': return go(+arg, b.matches('.arc-v'));
      case 'pins':
        draft.pins = !draft.pins; b.setAttribute('aria-pressed',String(draft.pins)); return list();
      case 'pin': {
        const value = b.getAttribute('aria-pressed') !== 'true';
        edit('pin/' + b.dataset.pin,value,b.dataset.saved === 'true');
        return renderModal();
      }
      case 'drop': draft.edits.clear(); return renderModal();
      case 'saveManual': return save();
      case 'toggleAuto': return port.updateCfg({ autoEnabled:!state.cfg.autoEnabled });
      case 'stepBatch': return port.updateCfg({ batchSize:state.cfg.batchSize + +arg });
      case 'stepKeep': return port.updateCfg({ keepRecent:state.cfg.keepRecent + +arg });
      case 'undo': case 'runNow': case 'repair': case 'prune':
        return port[action === 'runNow' ? 'run' : action]();
    }
  }
  // 焦点始终留在窗里：掉到页面上的话，方向键会传给后面的酒馆，翻掉、甚至重新生成最新一条回复
  const seat = () => (find('.arc-v[aria-selected=true]') || find('#sum-title'))?.focus({ preventScroll:true });
  function openModal() {
    if (host) { closeModal(); return; }
    port.prepare();
    draft = {tab:null, at:-1, ids:[], query:'', pins:false, edits:new Map(), err:false, message:'', hint:'', turn:false};
    D.getElementById(SUMMARY_HOST_ID)?.remove();
    restore = sheetReturnFocus();
    host = D.createElement('div'); host.id = SUMMARY_HOST_ID;
    release = sheetTheme(host);
    root = host.attachShadow({ mode:'open' });
    const style = D.createElement('style'); style.textContent = WINDOW_CSS + '\n' + /* @arc-css */"";
    const d = D.createElement('dialog');
    d.className = 'fw arc'; d.setAttribute('aria-labelledby','sum-title'); d.setAttribute('data-rise','');
    d.innerHTML = '<div class="fw-deck"><section class="fw-win arc-t"><h2 id="sum-title" tabindex="-1">剧情档案<small id="sum-sub"></small></h2><nav class="arc-nav" aria-label="档案分区">' + Object.entries(sections).map(([k,v]) => btn('tab|' + k,v,'')).join('') + '</nav>' +
      '<div class="arc-sky" aria-hidden="true"></div><div class="arc-axis"></div>' + btn('close','','fw-x',' aria-label="关闭"') + '</section>' +
      '<section class="fw-win arc-l" data-side="l"><div class="arc-find"><input type="search" data-sa="lookup" aria-label="查找分卷" maxlength="120" autocomplete="off" placeholder="' + esc(hintOf('lookup')) + '">' + btn('pins','','',' aria-pressed="false" aria-label="' + esc(titleOf('pinOnly')) + '" title="' + esc(titleOf('pinOnly')) + '"') + '</div><div id="sum-list" class="arc-list" role="listbox" aria-label="分卷"></div></section>' +
      '<section class="fw-win arc-m hm-sheet"><main id="sum-body" class="detail"></main><footer id="sum-ft" class="modal-foot"></footer></section>' +
      '<section class="fw-win arc-r" data-side="r"><header><h3>' + sections.ledger + '</h3><small>' + esc('可点击修改') + '</small></header><div class="arc-book"></div></section></div>';
    root.append(style,d); heminiLayer().appendChild(host);
    d.addEventListener('cancel', e => { e.preventDefault(); const a = root.activeElement; if (a?.matches('textarea,.arc-find input')) seat(); else if (draft.connection) connection(false); else closeModal(); });
    d.addEventListener('pointerdown', e => { out = !e.target.closest('.fw-win'); }, true);
    bindSummaryApi(d, text => connection(false,text));
    d.addEventListener('click',handleAction);
    d.addEventListener('input', e => {
      const el = e.target;
      if (el.dataset.sa === 'lookup') { draft.query = el.value; list(); }
      else if (el.tagName === 'TEXTAREA') { grow(el); edit(el.hasAttribute('data-vol') ? 'vol/' + el.dataset.vol : 'ledger/' + el.dataset.ledger,el.value,el.defaultValue); }
    });
    // 上下、左右键换卷；正在打字时不抢
    d.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.isComposing && e.target.dataset?.sa === 'lookup' && draft.ids.length) { e.preventDefault(); go(draft.ids.includes(draft.at) ? draft.at : draft.ids[0]); return; }      // 搜到以后按回车，直接翻到第一条
      const way = { ArrowUp:-1, ArrowDown:1, ArrowLeft:1, ArrowRight:-1 }[e.key]; if (!way || e.altKey || e.ctrlKey || e.metaKey || draft.tab !== 'volumes' || root.activeElement?.matches('textarea,select,input:not([data-sa=lookup])')) return; if (root.activeElement?.matches('input') && /Left|Right/.test(e.key)) return;
      const next = draft.ids[draft.ids.indexOf(draft.at) + way]; if (next == null) return; e.preventDefault(); go(next, !root.activeElement?.matches('input'));
    });
    d.addEventListener('change', e => {
      const el = e.target;
      if (el.dataset.sa === 'modelSel') {
        const v = el.value;
        port.updateCfg(v.startsWith('profile:') ? { modelMode:'profile', profileId:v.slice(8) } : {modelMode:v,profileId:''});
      } else if (el.dataset.sa === 'customModel') {
        const value = el.value.trim();
        // 失焦时只改配置，不重建整个表单，以免吞掉落在另一个控件上的点击。
        port.setModel(value);
        setModalStatus(value ? '已保存总结模型。' : '未指定模型，跟随当前对话。');
      }
    });
    renderModal(); heminiSound.play('window');
    heminiForm.sheet(d); for (const q of ['.detail','.arc-book','.arc-list']) watchHeminiScroll(d,q); for (const b of [find('#sum-body'),find('.arc-book')]) fields(b);
    W.setTimeout(() => d.removeAttribute('data-rise'),2200);
    const stray = e => { if (e.target !== D.body && e.target !== D.documentElement || e.key === 'Escape') return; e.stopPropagation(); seat(); }; D.addEventListener('keydown',stray,true);
    // 窗变宽变窄、手机转了方向，字会重新折行，格子的高度跟着重量一遍。只看宽度，不然自己改高度又会叫醒自己
    const wide = new Map(), eye = W.ResizeObserver ? new W.ResizeObserver(l => { for (const { target:b } of l) { const w = b.clientWidth, was = wide.get(b); wide.set(b,w); if (w && w !== was) b.querySelectorAll('textarea').forEach(grow); } }) : null; for (const b of [find('#sum-body'),find('.arc-book')]) eye?.observe(b);
    off = () => { D.removeEventListener('keydown',stray,true); eye?.disconnect(); };
    find('#sum-title').focus({preventScroll:true});
  }
  return { openModal, closeModal, renderModal, setModalStatus };
}
