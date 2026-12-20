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

function renderIntimate(locked, draft) {
  const p = draft.prompts;
  const lv = getR18Level(p);
  const cards = [
    ['hemini_r18_gear_1_slow', '慢火温存', '放慢节奏，分阶段描写情绪和触感。'],
    ['hemini_r18_gear_2_conquest', '强势征服', '加快节奏，突出主动引导与交锋。'],
    ['hemini_r18_gear_3_wild', '狂野极限', '增加高强度描写。底栏 3 档会同时选中「强势征服」。'],
  ].map(([id, title, desc]) =>
    '<button type="button" class="mode-card rose" role="checkbox" aria-checked="' + !!p[id] + '" data-act="prompt|' + id + '"' + (locked ? ' disabled' : '') + '>' +
      '<span class="mode-copy">' +
        '<span class="set-title"><b>' + esc(title) + '</b></span>' +
        '<small>' + esc(desc) + '</small>' +
      '</span>' +
      '<span class="style-mark" aria-hidden="true">' + svgIcon('check') + '</span>' +
    '</button>'
  ).join('');

  function row(act, checked, title, desc, key) {
    return '<div class="set-row" data-setting="' + key + '">' +
      '<div class="set-copy"><span class="set-title"><b>' + esc(title) + '</b></span><small>' + esc(desc) + '</small></div>' +
      toggleSwitch(act, !!checked, title, locked) +
    '</div>';
  }

  return '<div class="sec-lbl"><span>亲密细调</span>' +
      '<span class="tag' + (lv === 0 ? '' : ' rose') + '" aria-live="polite">' + r18Label(lv) + '</span>' +
      (lv === 0 ? '' : '<button type="button" class="plain sm grave sec-act" data-act="r18lv|0"' + (locked ? ' disabled' : '') + '>全部关闭</button>') +
    '</div>' +
    '<p class="sec-note">底栏数字切换整套组合。这里逐项调整，保存后生效。</p>' +
    row('prompt|hemini_r18_base', p.hemini_r18_base, 'R18 底座', '单开底座时底栏也亮 0。点 0 会全部关闭。', 'intBase') +
    '<div class="sec-lbl">描写风格 · 可多选</div>' +
    '<div class="mode-list" data-setting="intChoices" role="group" aria-label="描写风格">' + cards + '</div>' +
    (p.hemini_r18_gear_1_slow && p.hemini_r18_gear_2_conquest ?
      '<p class="sec-note">「慢火」和「强势」对节奏的要求不同。可以保留混搭，想让节奏更稳定时选一个即可。</p>' : '') +
    row('prompt|hemini_r18_bdsm', p.hemini_r18_bdsm, '当前组合 · BDSM', '保存后写入当前预设，不改变快捷档偏好。', 'intBdsm') +
    '<div class="sec-lbl">底栏快捷档<span class="tag">仅本机</span></div>' +
    row('r18bdsm', draft.bdsmPref, '快捷 3 档包含 BDSM', '保存后，下次点底栏 3 时生效。当前组合不变。', 'intPref');
}
