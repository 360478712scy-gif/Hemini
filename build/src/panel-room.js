// ── 清单 ── 每间屋子是一张清单：一行一项，右边就是现在的值，左右一拨就改。点中哪一行，旁边那扇窗讲明白它，并当场给你看效果。
const rowBox = new Map();   // 这一屏里每一项：长什么样、现在是几、往两边拨会变成什么
const partsOf = html => { const t = D.createElement('template'); t.innerHTML = html; return t.content; };
function readRow(el) {
  const radios = [...el.querySelectorAll('[role=radio]')], sw = el.querySelector('[role=switch]'), steps = [...el.querySelectorAll('.step-btn')], sel = el.querySelector('select'), go = [...el.querySelectorAll('button[data-act]')].find(b => !b.getAttribute('role') && !b.classList.contains('step-btn')), key = el.dataset.setting;
  const name = b => b.dataset.name || b.querySelector('b')?.textContent || b.textContent;
  if (key==='style' && draft.style && !radios.some(b=>b.getAttribute('aria-checked')==='true'))
    return {kind:'open', text:draft.style.name};
  if (radios.length) { const i = radios.findIndex(b => b.getAttribute('aria-checked') === 'true'); return { kind: 'pick', i, n: radios.length, acts: radios.map(b => b.disabled ? '' : b.dataset.act), text: i < 0 ? (radios.every(b => b.disabled) ? '不使用' : '自定义') : name(radios[i]) }; }
  // 自己的方案和内置的都对得上时，写自己起的名字
  if (key === 'schemes') { const mine = [...el.querySelectorAll('.kit .scheme')], b = [...mine, ...[...el.querySelectorAll('.scheme')].filter(x => !mine.includes(x))], i = b.findIndex(x => x.getAttribute('aria-pressed') === 'true'), from = heminiKits.last; return { kind: 'open', text: i >= 0 ? name(b[i]) : from ? from.name + '（已修改）' : '自定义' }; }
  if (sw) return { kind: 'switch', on: sw.getAttribute('aria-checked') === 'true', acts: [sw.disabled ? '' : sw.dataset.act], sw: sw.outerHTML };
  if (steps.length) return { kind: 'step', acts: steps.map(b => b.disabled ? '' : b.dataset.act), text: ((el.querySelector('output') || el.querySelector('.sum-step span'))?.textContent || '').replace(/(\d)([\u4e00-\u9fff])/, '$1 $2') };
  if (sel) return { kind: 'open', text: sel.selectedOptions[0]?.textContent || '' };
  return { kind: go ? 'go' : 'open', acts: [go && !go.disabled ? go.dataset.act : ''], text: go?.textContent || '' };
}
// groups: [{ title, fold, note, html }]
function rowsOf(groups) {
  rowBox.clear();
  const rows=groups.filter(g => g.html).map(g => {
    const box = partsOf(g.html), rows = [...box.querySelectorAll('.set-row[data-setting]')].filter(x => !x.parentElement?.closest('.set-row'));
    for (const el of rows) rowBox.set(el.dataset.setting, { ...readRow(el), el, html: el.outerHTML, group: g });
    return { ...g, keys: rows.map(x => x.dataset.setting) };
  }).filter(g => g.keys.length);
  const pins=groups[0]?.pins;
  if (!pins?.length) return rows;
  const slots=new Map();
  for (const [id,d] of pins) {
    const html=row(id,toggleSwitch('workEntry|'+id,d.entry.enabled,titleOf(id),isLocked()));
    const el=partsOf(html).firstElementChild;
    rowBox.set(id,{...readRow(el),el,html});
    const [dir,where]=d.location.pos.split('.');
    const key=where && !rowBox.has(where)?'last':d.location.pos;
    if (!slots.has(key)) slots.set(key,[]);
    slots.get(key).push(id);
  }
  for (const g of rows) g.keys=g.keys.flatMap(k=>[...(slots.get('before.'+k)||[]),k,...(slots.get('after.'+k)||[])]);
  if (slots.has('first')) rows.unshift({title:'创意工坊',keys:slots.get('first')});
  if (slots.has('last')) rows.push({title:'创意工坊',keys:slots.get('last')});
  return rows;
}
const isOpen = g => !g.fold || ui.folds.has(g.fold);
const visibleKeys = groups => groups.flatMap(g => isOpen(g) ? g.keys : []);
function itemHtml(key, at, n) {
  const r = rowBox.get(key), on = key === at, nudge = (dir, act) => '<button type="button" class="nudge ' + (dir < 0 ? 'l' : 'r') + '" tabindex="-1" data-act="nudge|' + key + '|' + dir + '" aria-label="' + (dir < 0 ? '上一个' : '下一个') + '"' + (act ? '' : ' disabled') + '></button>';
  const v = r.kind === 'pick' ? nudge(-1, r.i !== 0) + '<b>' + esc(r.text) + '</b>' + nudge(1, r.i !== r.n - 1) : r.kind === 'step' ? nudge(-1, r.acts[0]) + '<b>' + esc(r.text) + '</b>' + nudge(1, r.acts[1]) :
    r.kind === 'switch' ? '<b>' + (r.on ? '开' : '关') + '</b>' + r.sw.replace('<button ', '<button tabindex="-1" ') : '<b>' + esc(r.text) + '</b><i class="more-i"></i>';
  return '<div class="item' + (r.kind === 'switch' && !r.on ? ' off' : '') + '" data-setting="' + key + '" data-kind="' + r.kind + '" style="--i:' + n + '"' + (on ? ' data-at' : '') + '><button type="button" class="item-b" data-act="look|' + key + '" aria-current="' + on + '" tabindex="' + (on ? 0 : -1) + '"><span>' + esc(titleOf(key)) + '</span></button><div class="item-v">' + v + '</div></div>';
}
function listHtml(groups, at) {
  let n = 0;
  return groups.map(g => {
    const open = isOpen(g), head = g.title ? (g.fold ? '<button type="button" class="cut fold" data-act="fold|' + g.fold + '" data-key="cut-' + g.fold + '" aria-expanded="' + open + '" style="--i:' + n++ + '"><span>' + esc(g.title) + '</span><small>' + esc(g.note || '') + '</small></button>' : '<h3 class="cut" data-key="cut-' + esc(g.title) + '" style="--i:' + n++ + '"><span>' + esc(g.title) + '</span></h3>') : '';
    return head + (open ? g.keys.map(k => itemHtml(k, at, n++)).join('') : '');
  }).join('');
}
// 选中的那一格是同一块琥珀，在清单上滑过去
function slideCursor() {
  const on = listEl.querySelector('.item[data-at]'), c = listEl.querySelector('.cursor'); if (!c) return; c.toggleAttribute('data-on', !!on);
  if (on) { c.style.transform = 'translateY(' + on.offsetTop + 'px)'; c.style.height = on.offsetHeight + 'px'; }
}
function lookAt(key, { focus = false, quiet = false } = {}) {
  if (!rowBox.has(key) || ui.at[ui.tab] === key) { if (focus) listEl.querySelector('.item[data-setting="' + key + '"] .item-b')?.focus(); return; }
  ui.at[ui.tab] = key; trying = ''; if (!quiet) heminiSound.play('move'); render({ card: true, quiet }); if (focus) listEl.querySelector('.item[data-setting="' + key + '"] .item-b')?.focus({ preventScroll: true });
  listEl.querySelector('.item[data-at]')?.scrollIntoView({ block: 'nearest' });
}
// 往哪边拨，新的值就从哪边滑进来
function slideValue(key, dir) { if (!calmNow()) listEl.querySelector('.item[data-setting="' + key + '"] .item-v b')?.animate([{ transform: 'translateX(' + dir * 16 + 'px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 190, easing: 'cubic-bezier(.2,.8,.2,1)' }); }
function nudge(key, dir) {
  const r = rowBox.get(key); if (!r) return; if (ui.at[ui.tab] !== key) { ui.at[ui.tab] = key; }
  if (r.kind === 'pick') { const to = r.i < 0 ? 0 : r.i + dir, act = r.acts[to]; if (act) { handleAction(act); return slideValue(key, dir); } }
  if (r.kind === 'step') { const act = r.acts[dir < 0 ? 0 : 1]; if (act) { handleAction(act); return slideValue(key, dir); } }
  if (r.kind === 'switch' && r.acts[0] && r.on !== dir > 0) return handleAction(r.acts[0]);
  render({ card: true });
}
// 往旁边拨之前先看一眼：把“下一个”换成真正的选项
const actOf = act => { const [cmd, key, dir] = act.split('|'); if (cmd !== 'nudge') return act; const r = rowBox.get(key); return !r ? '' : r.kind === 'pick' ? r.acts[(r.i < 0 ? -1 : r.i) + Number(dir)] || '' : ''; };

// ── 配点 ── 现在这套写法偏向哪边，六个方向一眼看清。指着别的选项时，虚线是换过去以后的样子
const AXES = [['自主', '玩家对主角的控制程度'], ['推进', '剧情推进的幅度'], ['篇幅', '单条回复的长度'], ['对白', '对话所占的比例'], ['细腻', '描写的细致程度'], ['尺度', '亲密场景的描写程度']];
function buildOf(s) {
  const pace = { hemini_pace_very_slow: .14, hemini_pace_slow: .38, hemini_pace_normal: .64, hemini_pace_fast: 1 }[s.pace] ?? .64, fine = { style_1_bright_shuangwen: .42, style_2_light_novel: .54, style_3_witty_slice: .50, style_4_ambiguous_tension: 1, style_5_punchy_webnovel: .26 }[s.style] ?? .5;
  return [{ hemini_agency_strict: 1, hemini_agency_semi: .62, hemini_agency_full: .2 }[s.agency] ?? .62, pace, s.words ? Math.min(1, Math.max(.12, (s.words[0] + s.words[1]) / 2 / 3600)) : 1, s.dialogue ? .86 : .38, Math.min(1, fine + (s.natural ? .06 : -.04) + (s.persona ? .06 : 0)), (s.level || 0) / 3];
}
const radarAt = (i, v, r = 78, cx = 130, cy = 104) => [(cx + Math.sin(i * Math.PI / 3) * r * v).toFixed(1), (cy - Math.cos(i * Math.PI / 3) * r * v).toFixed(1)];
const radarPts = (vals, r, cx, cy) => vals.map((v, i) => radarAt(i, .10 + v * .90, r, cx, cy).join()).join(' ');
function radarHtml() {
  const ring = k => '<polygon class="web" points="' + AXES.map((_, i) => radarAt(i, k).join()).join(' ') + '"/>', spoke = AXES.map((_, i) => { const [x, y] = radarAt(i, 1); return '<path class="web" d="M130 104L' + x + ' ' + y + '"/>'; }).join('');
  const name = AXES.map(([n], i) => { const [x, y] = radarAt(i, 1.24); return '<text x="' + x + '" y="' + (Number(y) + 5) + '" text-anchor="middle">' + n + '</text>'; }).join('');
  return '<svg viewBox="0 0 260 210" role="img" aria-label="当前写作设置概览">' + ring(1) + ring(.68) + ring(.36) + spoke + '<polygon class="ghost"/><polygon class="now"/><g class="dots">' + AXES.map(() => '<circle r="3"/>').join('') + '</g>' + name + '</svg>';
}
let build = null, buildTo = null, buildRaf = 0;
function drawBuild(state, ghost) {
  const svg = selfEl.querySelector('.radar svg'); if (!svg) return; const to = buildOf(state); if (!build || calmNow()) build = to.slice(); buildTo = to;
  const paint = () => { svg.querySelector('.now').setAttribute('points', radarPts(build)); svg.querySelectorAll('.dots circle').forEach((c, i) => { const [x, y] = radarAt(i, .10 + build[i] * .90); c.setAttribute('cx', x); c.setAttribute('cy', y); }); };
  const g = svg.querySelector('.ghost'); g.toggleAttribute('data-on', !!ghost); if (ghost) g.setAttribute('points', radarPts(buildOf(ghost)));
  const step = () => { buildRaf = 0; let far = 0; build = build.map((v, i) => { const d = buildTo[i] - v; far = Math.max(far, Math.abs(d)); return v + d * .2; }); paint(); if (far > .003 && !disposed) buildRaf = W.requestAnimationFrame(step); }; paint(); if (!buildRaf) buildRaf = W.requestAnimationFrame(step);
}
const miniRadar = vals => '<svg class="mini" viewBox="0 0 44 44" aria-hidden="true"><polygon class="web" points="' + AXES.map((_, i) => radarAt(i, 1, 20, 22, 22).join()).join(' ') + '"/><polygon class="now" points="' + radarPts(vals, 20, 22, 22) + '"/></svg>';

// ── 左边那扇窗：你正在玩的这一局 ── 封面、名字、走到哪儿了；下半截跟着屋子换
function gameNow() {
  const c = adapter.getST(), g = c?.groupId != null && c.groups?.find(x => String(x.id) === String(c.groupId)), ch = !g && c?.characters?.[c.characterId], chat = (c?.chat || []).filter(m => m && !m.is_system), words = chat.reduce((n, m) => n + String(m.mes || '').replace(/<think[\s\S]*?<\/think(?:ing)?>|<[^>]*>/gi, '').replace(/\s/g, '').length, 0);
  const last = [...chat].reverse().find(m => !m.is_user), tag = /<(?:clock|scene_time)>\s*([^<]{2,160}?)\s*<\/(?:clock|scene_time)>/i.exec(String(last?.mes || '')), when = tag ? tag[1].split(/[|｜]/).map(x => x.trim()) : [];
  const face = ch?.avatar && ch.avatar !== 'none' ? ch.avatar : g ? g.avatar_url || g.members?.[0] : '';
  return { name: g?.name || ch?.name || '', src: !face ? '' : /^(https?:|\/|data:|blob:)/.test(face) ? face : '/characters/' + encodeURIComponent(face), floors: chat.length, words, time: when[0] || '', place: when[2] || when[1] || '', crowd: g?.members?.length || 0 };
}
function selfHtml(room) {
  const g = gameNow(), n = v => v >= 10000 ? (v / 10000).toFixed(1) + ' 万' : v.toLocaleString('zh-CN'), facts = [g.crowd ? g.crowd + ' 位成员' : '', g.floors ? '第 ' + g.floors + ' 层' : '', g.words ? n(g.words) + ' 字' : '', g.time && g.place ? g.time + ' ' + g.place : g.time].filter(Boolean);
  return '<div class="holo" data-key="holo" data-island="holo"></div><div class="self-t" data-key="self-t"><h3>' + esc(g.name || '未选择角色卡') + '</h3><p>' + (facts.length ? facts.map(x => '<span>' + esc(x) + '</span>').join('') : '<span>' + (g.name ? '尚未开始对话' : '请先选择一张角色卡。') + '</span>') + '</p></div><div class="self-b" data-key="self-' + room + '">' + (SELF[room]?.() || '') + '</div>';
}
const SELF = {
  write: () => '<div class="radar" data-key="radar" data-island="radar"></div>',
  reader() { const s = sampleState(), slots = [['clock', '时间栏', s.clock], ['slate', '思维链', s.slate], ['text', '正文', true], ['mind', '心声', s.mind !== 'off'], ['options', '选项', s.options], ['bar', '底栏', true]]; return '<h4>回复组成</h4><div class="slots">' + slots.map(([k, n, on]) => '<span' + (on ? ' data-on' : '') + '>' + svgIcon(SLOT_ICON[k]) + '<b>' + n + '</b></span>').join('') + '</div>'; },
  memory() { const p = packOf(); return '<h4>本轮上下文</h4><div class="gauge"><i style="--v:' + p.fill.toFixed(3) + '"></i></div><p class="gauge-t"><b>' + Math.max(1, Math.round(p.fill * 100)) + '%</b><span>' + p.say.split('，').map(esc).join('<br>') + '</span></p>'; },
  engine() { const b = externalProtocol?.brief?.(); return b ? '<h4>上次回复</h4><p class="lately-t' + (b.bad ? ' bad' : '') + '">' + esc(b.title) + '</p><p class="dim">' + esc(b.text) + '</p>' : '<h4>上次回复</h4><p class="dim">当前页面暂无回复记录。</p>'; },
  wake() { const up = externalUpdater?.brief?.(); return '<h4>当前预设</h4><p class="lately-t">' + esc(env.presetName || 'Hemini') + '</p><p class="dim">' + (env.kind === 'st' ? '修改将保存到该预设。' : env.kind === 'lt' ? '修改仅对当前对话生效。' : '当前环境仅支持查看。') + (up ? '<br>版本 ' + esc(up.version) : '') + '</p>'; },
};
const SLOT_ICON = { clock: 'sClock', slate: 'sList', text: 'sText', mind: 'sMind', options: 'sPick', bar: 'bar' };
