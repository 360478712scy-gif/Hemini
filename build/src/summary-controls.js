// 设置面板与档案窗口共用总结模型的选项与实际设置，表单自身不发请求。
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
