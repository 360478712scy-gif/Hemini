// 档案窗口与聊天存盘分离。每页只构建 6 个纪要输入框，草稿跟随卷 ID。
function createArchiveUI(port) {
  const PAGE = 6;
  const sections = { volumes:'分卷纪要', ledger:'长期账本', settings:'归档设置' };
  let host, root, release, restore, state, draft;
  const find = s => root?.querySelector(s);
  const btn = (id, text, cls = 'quiet', attr = '') =>
    '<button type="button" class="' + cls + '" data-sa="' + esc(id) + '"' + attr + '>' + esc(text) + '</button>';
  const note = text => '<p class="p-note">' + esc(text) + '</p>';
  const title = text => '<div class="sec-lbl">' + esc(text) + '</div>';
  const row = (id, control, stack = false) => '<div class="set-row' + (stack ? ' stack-sm' : '') + '">' +
    '<div class="set-copy"><span class="set-title"><b>' + esc(titleOf(id)) + '</b></span><small>' +
    esc(hintOf(id)) + '</small></div>' + control + '</div>';
  function setModalStatus(text, err = false) {
    if (!draft) return;
    draft.message = text || '';
    draft.err = err;
    const status = find('#sum-msg');
    if (status) {
      status.classList.toggle('err',!!err);
      status.textContent = text || (draft.edits.size ? hintOf('needSave') : '');
    }
    const save = find('[data-sa="saveManual"]');
    if (save) save.disabled = state.busy || !draft.edits.size;
  }
  function edit(key, value, original) {
    if (value === original) draft.edits.delete(key);
    else draft.edits.set(key,value);
    setModalStatus('');
  }
  function closeModal() {
    if (!host) return;
    const dialog = find('dialog');
    if (dialog?.open) dialog.close();
    host.remove(); release?.(); restore?.();
    host = root = release = restore = state = draft = null;
  }
  function options(cfg) {
    const selected = cfg.modelMode === 'profile' ? 'profile:' + cfg.profileId : cfg.modelMode;
    const modes = [['main','跟随对话模型'],['custom','同一连接，另选模型'],
      ...port.profiles().map(p => ['profile:' + p.id, p.name + (p.model ? ' · ' + p.model : '')])];
    const missing = !modes.some(([id]) => id === selected);
    const items = (missing ? '<option selected disabled>原连接不可用，请重新选择</option>' : '') +
      modes.map(([id,name]) => '<option value="' + esc(id) + '"' + (selected === id ? ' selected' : '') +
        '>' + esc(name) + '</option>').join('');
    return '<div class="sum-model-col"><select class="sum-select" data-sa="modelSel" aria-label="总结模型">' + items + '</select>' +
      (selected === 'custom' ? '<input type="text" class="sum-input" data-sa="customModel" aria-label="自定义模型名" value="' +
        esc(cfg.customModel) + '" placeholder="填写服务提供的模型名">' : '') + '</div>';
  }
  function settings() {
    const c = state.cfg;
    const step = (act,label,value,n,min,max) => {
      const adjust = d => btn(act + '|' + d, d < 0 ? '−' : '+', 'plain',
        ' aria-label="' + (d < 0 ? '减少' : '增加') + esc(label) + '"' +
        (d < 0 && value <= min || d > 0 && value >= max ? ' disabled' : ''));
      return '<div class="sum-step">' + adjust(-n) + '<span>' + value + '</span>' + adjust(n) + '</div>';
    };
    return '<div class="sec-lbl">归档方式<span class="tag teal">即时</span></div><div class="sum-cfg">' +
      row('auto',toggleSwitch('toggleAuto',c.autoEnabled,titleOf('auto'),state.busy).replace('data-act=', 'data-sa=')) +
      row('side',options(c),true) +
      row('batch',step('stepBatch','每批条数',c.batchSize,2,6,40)) +
      row('keep',step('stepKeep','保留条数',c.keepRecent,1,4,20)) +
      (state.vols.length ? row('undo',btn('undo','撤销归档','quiet grave',state.busy ? ' disabled' : '')) : '') +
      '</div>' + note('每卷最多约 24,000 字。' + (c.autoEnabled ?
        '待归档内容达到 ' + c.batchSize + ' 条、约 ' + state.badge.autoThreshold.toLocaleString('zh-CN') +
        ' 字，或下一条放不下时，会自动整理一卷。' : '自动归档已关闭。') +
        '不拆分消息，开场与最近 ' + c.keepRecent + ' 条保留。');
  }
  function ledger() {
    return note(hintOf('ledger')) + '<div class="sum-ledger">' + port.fields.map(([k]) =>
      '<div class="sum-field"><label for="field-' + k + '">' + esc(titleOf(k)) + '</label>' +
        '<textarea id="field-' + k + '" data-ledger="' + k + '" placeholder="' + esc(hintOf(k)) + '">' +
        esc(state.ledger[k] || '') + '</textarea></div>').join('') + '</div>';
  }
  const pinned = v => draft.edits.get('pin/' + port.volumeKey(v)) ?? v.pinned === true;
  function volumeRow(v,number) {
    const key = port.volumeKey(v), flag = pinned(v);
    return '<div class="sum-vol"><div class="sum-vol-hd"><div><b>第 ' + number + ' 卷 · 第 ' + v.from + '～' + v.to + ' 楼</b>' +
      '<small>' + esc(titleOf(state.pool.has(v) ? 'available' : 'resident')) + '</small></div>' +
      btn('pin',flag ? '取消固定' : '固定此卷','quiet',' data-pin="' + esc(key) +
        '" data-saved="' + (v.pinned === true) + '" aria-pressed="' + flag + '"') + '</div>' +
      '<textarea aria-label="第 ' + number + ' 卷纪要" data-vol="' + esc(key) + '">' + esc(v.summary || '') + '</textarea></div>';
  }
  function restoreFields(container) {
    for (const input of container.querySelectorAll('textarea')) {
      const key = input.hasAttribute('data-vol') ? 'vol/' + input.dataset.vol : 'ledger/' + input.dataset.ledger;
      if (draft.edits.has(key)) input.value = draft.edits.get(key);
    }
  }
  function list() {
    const target = find('#sum-list');
    if (!target) return;
    const q = draft.query.trim().normalize('NFKC').toLowerCase();
    const exact = q.match(/^(?:第\s*)?(\d+)\s*卷?$/);
    const ids = [];
    for (let i = state.vols.length - 1; i >= 0; i--) {
      const v = state.vols[i];
      if (draft.pins && !pinned(v)) continue;
      if (exact && Number(exact[1]) !== i + 1) continue;
      if (!exact && q && !String(draft.edits.get('vol/' + port.volumeKey(v)) ?? v.summary ?? '')
          .normalize('NFKC').toLowerCase().includes(q)) continue;
      ids.push(i);
    }
    const pages = Math.ceil(ids.length / PAGE);
    draft.page = Math.max(0,Math.min(pages - 1,draft.page));
    const from = draft.page * PAGE;
    const nav = pages > 1 ? '<div class="sum-pagination">' +
      btn('page|-1','上一页','quiet',!draft.page ? ' disabled' : '') +
      '<span>' + (draft.page + 1) + ' / ' + pages + ' 页</span>' +
      btn('page|1','下一页','quiet',draft.page + 1 >= pages ? ' disabled' : '') + '</div>' : '';
    target.innerHTML = ids.length ?
      '<div class="sum-count"><span role="status">共 ' + ids.length + ' 卷</span>' + nav + '</div>' +
      ids.slice(from,from + PAGE).map(i => volumeRow(state.vols[i],i+1)).join('') :
      note(hintOf('notFound'));
    restoreFields(target);
  }
  function volumes() {
    if (!state.vols.length) return title(titleOf('empty')) + note(hintOf('empty'));
    return '<div class="sum-find"><label class="lab-search">' + svgIcon('find') +
      '<input type="search" data-sa="lookup" aria-label="查找分卷" maxlength="120" autocomplete="off" placeholder="' +
      esc(hintOf('lookup')) + '" value="' + esc(draft.query) + '"></label>' +
      btn('pins',titleOf('pinOnly'),'plain',' aria-pressed="' + draft.pins + '"') + '</div>' +
      note(hintOf('pin')) + '<div id="sum-list"></div>';
  }
  function renderModal(reset = false) {
    if (!root) return;
    const body = find('#sum-body'), top = reset ? 0 : body.scrollTop, active = root.activeElement;
    const focus = active?.dataset.sa;
    const field = active?.tagName === 'TEXTAREA' && !reset ? {
      key:active.dataset.vol ?? active.dataset.ledger, start:active.selectionStart, end:active.selectionEnd
    } : null;
    state = port.view();
    const {badge,count,busy} = state;
    draft.tab ??= state.vols.length ? 'volumes' : 'settings';
    find('#sum-sub').textContent = '已归档 ' + badge.volumeCount + ' 卷 · 待归档 ' + badge.pendingCount + ' 条' +
      (badge.protectedCount ? ' · 保留状态 ' + badge.protectedCount + ' 条' : '') +
      (badge.skippedCount ? ' · 跳过 ' + badge.skippedCount + ' 条' : '');
    for (const b of root.querySelectorAll('[data-sa^="tab|"]'))
      b.setAttribute('aria-pressed', String(b.dataset.sa === 'tab|' + draft.tab));
    const banner = (text,button) => '<div class="sum-banner"><span>' + esc(text) + '</span>' + button + '</div>';
    body.innerHTML =
      (badge.leakCount ? banner(badge.leakCount + ' 条已归档消息仍会随对话发送。', btn('repair','重新隐藏')) : '') +
      (badge.staleCount ? banner('原文已变更，' + badge.staleCount + ' 卷纪要已停用。', btn('prune','清理过期卷','quiet grave')) : '') +
      ({settings,ledger,volumes})[draft.tab]();
    if (draft.tab === 'volumes') list();
    else restoreFields(body);
    const hint = !busy && !count && draft.tab === 'settings' ? '开场白和最近 ' + state.cfg.keepRecent + ' 条消息保留原文。' : '';
    find('#sum-ft').innerHTML = '<span id="sum-msg" role="status" class="sum-msg"></span>' +
      '<div class="sum-acts">' + btn('saveManual','保存修改','plain') +
        btn('runNow',busy ? '正在处理…' : count ? '立即归档（' + count + ' 条）' : '立即归档','primary',
          busy || !count ? ' disabled' : '') + '</div>';
    const message = draft.message;
    setModalStatus(message || (draft.edits.size ? '' : hint),draft.err);
    draft.message = message;
    if (field && !active.isConnected) {
      const ta = [...body.querySelectorAll('textarea')].find(t => (t.dataset.vol ?? t.dataset.ledger) === field.key);
      if (ta) { ta.focus({preventScroll:true}); ta.setSelectionRange(field.start, field.end); }
    } else if (focus && !active.isConnected) {
      const next = [...root.querySelectorAll('[data-sa]')].find(el => el.dataset.sa === focus && !el.disabled);
      next?.focus({preventScroll:true});
    }
    body.scrollTop = top;
  }
  function handleAction(e) {
    if (e.target === find('dialog')) return closeModal();
    const b = e.target.closest('button[data-sa]');
    if (!b || b.disabled) return;
    const [action,arg] = b.dataset.sa.split('|');
    switch (action) {
      case 'close': return closeModal();
      case 'tab':
        draft.tab = arg;
        if (!state.busy) setModalStatus('');
        return renderModal(true);
      case 'page': {
        draft.page += +arg;
        list();
        find('#sum-body').scrollTop = 0;
        const next = find('[data-sa="' + b.dataset.sa + '"]:enabled') || find('[data-sa="lookup"]');
        next?.focus({preventScroll:true});
        break;
      }
      case 'pins':
        draft.pins = !draft.pins;
        b.setAttribute('aria-pressed',String(draft.pins));
        draft.page = 0; list(); break;
      case 'pin': {
        const value = b.getAttribute('aria-pressed') !== 'true';
        b.setAttribute('aria-pressed',String(value));
        b.textContent = value ? '取消固定' : '固定此卷';
        edit('pin/' + b.dataset.pin,value,b.dataset.saved === 'true');
        if (draft.pins && !value) list();
        break;
      }
      case 'saveManual': {
        const owner = draft, edits = new Map(owner.edits);
        return port.save(edits, () => {
          if (owner !== draft) return;
          for (const [key,value] of edits) if (draft.edits.get(key) === value) draft.edits.delete(key);
        });
      }
      case 'toggleAuto': return port.updateCfg({ autoEnabled:!state.cfg.autoEnabled });
      case 'stepBatch': return port.updateCfg({ batchSize:state.cfg.batchSize + +arg });
      case 'stepKeep': return port.updateCfg({ keepRecent:state.cfg.keepRecent + +arg });
      case 'undo': case 'runNow': case 'repair': case 'prune':
        return port[action === 'runNow' ? 'run' : action]();
    }
  }
  function openModal() {
    if (host) { closeModal(); return; }
    port.prepare();
    draft = {tab:null, page:0, query:'', pins:false, edits:new Map(), err:false, message:''};
    D.getElementById(SUMMARY_HOST_ID)?.remove();
    restore = sheetReturnFocus();
    host = D.createElement('div'); host.id = SUMMARY_HOST_ID;
    release = sheetTheme(host);
    root = host.attachShadow({ mode:'open' });
    const style = D.createElement('style'); style.textContent = WINDOW_CSS;
    const d = D.createElement('dialog');
    d.className = 'hm-sheet hm-archive'; d.setAttribute('aria-labelledby','sum-title');
    d.innerHTML = '<div class="dialogue"><header><div class="hd-title"><h2 id="sum-title" tabindex="-1">剧情档案</h2>' +
      '<span id="sum-sub" class="hd-meta"></span></div>' + btn('close','×','close-btn',' aria-label="关闭"') + '</header>' +
      '<nav class="p-tabs" aria-label="档案分区">' + Object.entries(sections).map(([k,v]) => btn('tab|' + k,v,'')).join('') + '</nav>' +
      '<main id="sum-body" class="detail"></main><footer id="sum-ft" class="modal-foot"></footer></div>';
    root.append(style,d); D.body.appendChild(host);
    d.addEventListener('pointerdown', () => { host.dataset.input = 'pointer'; });
    d.addEventListener('keydown', () => { host.dataset.input = 'keyboard'; });
    d.addEventListener('cancel', e => { e.preventDefault(); closeModal(); });
    d.addEventListener('click',handleAction);
    d.addEventListener('input', e => {
      const el = e.target;
      if (el.dataset.sa === 'lookup') {
        draft.query = el.value; draft.page = 0; list();
      } else if (el.tagName === 'TEXTAREA') {
        edit(el.hasAttribute('data-vol') ? 'vol/' + el.dataset.vol : 'ledger/' + el.dataset.ledger,el.value,el.defaultValue);
      }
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
    renderModal();
    d.showModal(); watchHeminiScroll(d);
    find('#sum-title').focus({preventScroll:true});
  }
  return { openModal, closeModal, renderModal, setModalStatus };
}
