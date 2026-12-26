// 归档模型只在剧情档案的归档设置里配置。
function summaryModelPicker(cfg, profiles) {
  const selected = cfg.modelMode === 'profile' ? 'profile:' + cfg.profileId : cfg.modelMode;
  const modes = [['main','跟随对话模型'],['custom','同一连接，另选模型'],['api','独立 API'],
    ...profiles.map(p => ['profile:' + p.id, p.name + (p.model ? ' · ' + p.model : '')])];
  const missing = !modes.some(([id]) => id === selected);
  const items = (missing ? '<option selected disabled>原连接不可用，请重新选择</option>' : '') +
    modes.map(([id,name]) => '<option value="' + esc(id) + '"' + (selected === id ? ' selected' : '') +
      '>' + esc(name) + '</option>').join('');
  const connection = selected === 'api' && summaryEngine.api.view();
  const label = connection && (connection.enabled ? connection.model : connection.model ? '重新连接 · ' + connection.model : '设置连接');
  return '<div class="sum-model-col"><select class="sum-select" data-sa="modelSel" aria-label="总结模型">' + items + '</select>' +
    (selected === 'custom' ? '<input type="text" class="sum-input" data-sa="customModel" aria-label="自定义模型名" value="' +
      esc(cfg.customModel) + '" placeholder="填写服务提供的模型名">' :
      connection ? '<button type="button" class="arc-model" data-sa="editApi" aria-label="设置独立 API 连接" title="' +
        esc(label) + '"><span>' + esc(label) + '</span></button>' : '') + '</div>';
}

function changeArchiveSetting(k, delta) {
  const c = summaryEngine.readCfg();
  if (k === 'auto') summaryEngine.updateCfg({autoEnabled:!c.autoEnabled});
  else if (k === 'keepRecent' || k === 'batchSize') summaryEngine.updateCfg({[k]:c[k]+Number(delta)});
}
function summaryApiFields() {
  const api = summaryEngine.api, c = api.view();
  const opts = api.services.map(([k,label]) => '<option value="' + esc(k) + '"' + (k === c.provider ? ' selected' : '') + '>' + esc(label) + '</option>').join('');
  const field = (k,label,value,type='text') => '<input type="' + type + '" class="sum-input" autocomplete="' + (k === 'key' ? 'new-password' : 'off') +
    '" autocapitalize="off" spellcheck="false" data-sapi="' + k + '" aria-label="' + esc(label) + '" placeholder="' + esc(label) +
    '"' + (k === 'key' ? '' : ' value="' + esc(value) + '"') + '>';
  const key = c.keyed ? '密钥已填写，输入可更换' : 'API 密钥（本页有效）';
  const line = (title, control) => '<div class="set-row stack-sm"><div class="set-copy"><span class="set-title"><b>' +
    title + '</b></span></div><div class="sum-model-col">' + control + '</div></div>';
  return '<div class="sum-cfg" data-island data-sapi-form data-key="independent-' + c.revision + '">' +
    line('接口类型','<select class="sum-select" data-sapi="provider" aria-label="接口类型">' + opts + '</select>') +
    line('API 地址',field('url','API 基础地址',c.url)) +
    line('API 密钥',field('key',key,'','password')) +
    line('归档模型','<div class="arc-pick"><select class="sum-select" data-sapi="list" aria-label="可用模型" hidden></select>' +
      field('model','模型名称',c.model) + '<button class="quiet" type="button" data-sapi="fetch">获取模型</button></div>') +
    '<p class="p-note" role="status" aria-live="polite" data-sapi="message">' +
    (c.enabled ? '密钥只在本页有效。刷新后请重新连接。' : '归档时，待总结的对话和账本会发往此地址。密钥只在本页有效。') + '</p>' +
    '<div class="sum-acts"><button class="quiet" type="button" data-sa="backApi">返回</button>' +
    '<button class="quiet" type="button" data-sapi="forget"' + (c.enabled ? '' : ' hidden') + '>断开连接</button>' +
    '<button class="primary" type="button" data-sapi="save">保存连接</button></div></div>';
}
function bindSummaryApi(dialog, done) {
  const api = summaryEngine.api;
  const loads = new WeakMap();
  const field = (box, name) => box.querySelector('[data-sapi="' + name + '"]');
  const read = box => Object.fromEntries(['provider','url','key','model'].map(k => [k,field(box,k).value]));
  const keyHint = (box,c) => {
    const el = field(box,'key');
    el.value = '';
    el.placeholder = c.keyed ? '密钥已填写，输入可更换' : 'API 密钥（本页有效）';
    el.setAttribute('aria-label',el.placeholder);
  };
  function resetList(box) {
    loads.delete(box);
    api.cancelList();
    const list = field(box,'list');
    list.hidden = true;
    field(box,'model').hidden = false;
    list.replaceChildren();
    field(box,'fetch').disabled = false;
  }
  dialog.addEventListener('input', e => {
    const k = e.target.dataset?.sapi, box = e.target.closest?.('[data-sapi-form]');
    if (!box || !['url','key','model'].includes(k)) return;
    if (k === 'url') keyHint(box,{});
    if (k !== 'model') resetList(box);
    field(box,'list').value = '';
    field(box,'message').textContent = '保存连接后，新的设置才会生效。';
  });
  dialog.addEventListener('change', e => {
    const k = e.target.dataset?.sapi, box = e.target.closest?.('[data-sapi-form]');
    if (!box) return;
    if (k === 'provider') {
      const c = api.view(e.target.value);
      resetList(box);
      field(box,'url').value = c.url;
      field(box,'model').value = c.model;
      keyHint(box,c);
    } else if (k === 'list') {
      if (e.target.value) field(box,'model').value = e.target.value;
      else { resetList(box); field(box,'model').focus(); }
    }
    else return;
    field(box,'message').textContent = '保存连接后，新的设置才会生效。';
  });
  dialog.addEventListener('click', async e => {
    const b = e.target.closest?.('button[data-sapi]'), box = b?.closest('[data-sapi-form]');
    if (!box || b.disabled) return;
    if (summaryEngine.isBusy()) { field(box,'message').textContent = '正在归档，请等本次归档完成后再试。'; return; }
    const msg = field(box,'message'), k = b.dataset.sapi, form = read(box);
    const ticket = {};
    try {
      if (k === 'fetch') {
        resetList(box);
        loads.set(box,ticket);
        b.disabled = true; msg.textContent = '正在获取模型…';
        const list = field(box,'list'), names = await api.models(form);
        if (!box.isConnected || loads.get(box) !== ticket) return;
        for (const id of ['', ...names]) {
          const opt = D.createElement('option');
          opt.value = id; opt.textContent = id || '手动填写模型名称'; list.appendChild(opt);
        }
        if (names.includes(form.model)) list.value = form.model;
        if (!names.includes(form.model)) {
          const first = D.createElement('option');
          first.textContent = '选择模型'; first.disabled = true;
          list.prepend(first); list.selectedIndex = 0;
        }
        field(box,'model').hidden = true;
        list.hidden = false;
        msg.textContent = '可选 ' + names.length + ' 个模型。选择后请保存连接。';
      } else if (k === 'save') {
        const list = field(box,'list');
        if (!list.hidden && (list.selectedIndex < 0 || list.selectedOptions[0]?.disabled || !list.value)) { msg.textContent = '请先选择模型或切换为手动填写。'; return; }
        const c = api.save(form);
        if (loads.has(box)) resetList(box);
        keyHint(box,c);
        field(box,'url').value = c.url;
        field(box,'model').value = c.model;
        field(box,'forget').hidden = false;
        done('连接已保存。刷新页面后请重新连接。');
      } else if (k === 'forget') {
        api.forget(); resetList(box); keyHint(box,{}); b.hidden = true;
        done('连接已断开，密钥已清除。');
      }
    } catch (err) {
      if (k !== 'fetch' || loads.get(box) === ticket) {
        const hint = api.message(err);
        msg.textContent = hint + (k === 'fetch' && !hint.includes('手动填写') ? '也可以手动填写模型。' : '');
      }
    } finally {
      if (loads.get(box) === ticket) { loads.delete(box); b.disabled = false; }
    }
  });
}
