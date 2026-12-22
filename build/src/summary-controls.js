// 设置面板与档案管理共用总结模型的选项与实际设置，表单自身不发请求。
function summaryModelPicker(cfg, profiles, attr = 'data-sa') {
  const selected = cfg.modelMode === 'profile' ? 'profile:' + cfg.profileId : cfg.modelMode;
  const modes = [['main','跟随对话模型'],['custom','同一连接，另选模型'],
    ...profiles.map(p => ['profile:' + p.id, p.name + (p.model ? ' · ' + p.model : '')])];
  const missing = !modes.some(([id]) => id === selected);
  const items = (missing ? '<option selected disabled>原连接不可用，请重新选择</option>' : '') +
    modes.map(([id,name]) => '<option value="' + esc(id) + '"' + (selected === id ? ' selected' : '') +
      '>' + esc(name) + '</option>').join('');
  return '<div class="sum-model-col"><select class="sum-select" ' + attr + '="modelSel" aria-label="总结模型">' + items + '</select>' +
    (selected === 'custom' ? '<input type="text" class="sum-input" ' + attr + '="customModel" aria-label="自定义模型名" value="' +
      esc(cfg.customModel) + '" placeholder="填写服务提供的模型名">' : '') + '</div>';
}

function summaryControls(locked = false) {
  const c = summaryEngine.readCfg();
  const row = (key,html) =>
    '<div class="set-row' + (key === 'side' ? ' stack-sm' : '') + '" data-setting="' + key + '"><div class="set-copy">' +
    '<span class="set-title"><b>' + esc(titleOf(key)) + '</b></span><small>' + esc(hintOf(key)) + '</small></div>' + html + '</div>';
  const step = (k, label, n, min, max) => {
    const adjust = delta => '<button type="button" class="plain" data-act="archive|' + k + '|' + delta +
      '" aria-label="' + (delta < 0 ? '减少' : '增加') + esc(titleOf(label)) + '"' +
      (locked || (delta < 0 ? c[k] <= min : c[k] >= max) ? ' disabled' : '') + '>' + (delta < 0 ? '−' : '+') + '</button>';
    return '<div class="sum-step">' + adjust(-n) + '<span>' + c[k] + '</span>' + adjust(n) + '</div>';
  };
  return '<div class="sum-cfg">' +
    row('auto', toggleSwitch('archive|auto', c.autoEnabled, titleOf('auto'), locked)) +
    row('side',summaryModelPicker(c, summaryEngine.listProfiles(), 'data-summary').replace(/<(select|input) /g,locked ? '<$1 disabled ' : '<$1 ')) +
    row('batch', step('batchSize','batch',2,6,40)) + row('keep',step('keepRecent','keep',1,4,20)) +
    '</div>';
}
function changeArchiveSetting(k, delta) {
  const c = summaryEngine.readCfg();
  if (k === 'auto') summaryEngine.updateCfg({autoEnabled:!c.autoEnabled});
  else if (k === 'keepRecent' || k === 'batchSize') summaryEngine.updateCfg({[k]:c[k]+Number(delta)});
}
function summarySelection(el) {
  if (el?.disabled || !el?.dataset?.summary) return false;
  const v = el.value;
  if (el.dataset.summary === 'modelSel') {
    summaryEngine.updateCfg(v.startsWith('profile:') ? {modelMode:'profile',profileId:v.slice(8)} : {modelMode:v,profileId:''});
    return true;
  }
  if (el.dataset.summary === 'customModel') {
    const cfg = summaryEngine.readCfg();
    if (cfg.modelMode === 'custom') summaryEngine.updateCfg({customModel:v.trim()});
  }
  return false;
}
function entranceRow(id) {
  const copy = '<span class="set-title"><b>' + esc(titleOf(id)) + '</b></span><small>' + esc(hintOf(id)) + '</small>';
  const icon = svgIcon(id);
  const left = '<span class="door-icon">' + icon + '</span><div class="set-copy">' + copy + '</div>';
  const sw = toggleSwitch('entry|'+id, heminiEntrances.has(id), titleOf(id), heminiEntrances.isLocked(id));
  return '<div class="set-row door-row" data-setting="' + id + '">' + left +
    sw + '</div>';
}
