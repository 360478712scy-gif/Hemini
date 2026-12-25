// 底栏只认完整预设。用同一份快捷组合做匹配，读取和渲染都不改用户开关。
function getR18Level(p) {
  for (let n = 0; n <= 3; n++) {
    const preset = {};
    applyR18Level(preset, n, !!p.hemini_r18_bdsm);
    if (Object.keys(preset).every(id => !!p[id] === preset[id])) return n;
  }
  if (p.hemini_r18_base && !p.hemini_r18_gear_1_slow && !p.hemini_r18_gear_2_conquest &&
      !p.hemini_r18_gear_3_wild && !p.hemini_r18_bdsm) return 'base';
  return 'custom';
}

// 底栏数字指快捷档。仅开底座时亮 0，用户主动点 0 仍会关闭全部条目。
function quickR18Level(p) {
  const lv = getR18Level(p);
  return lv === 'base' ? 0 : lv;
}

function r18Label(lv) {
  return lv === 'base' ? '仅底座' : lv === 'custom' ? '自定义' : lv + ' 档';
}
