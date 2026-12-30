  // ── 发布页 ── 先把文件放进来，类型自己认；再写名称和介绍，配截图。左边的盒子跟着变，写完是什么样当场就看得到。整段拼在 workshop.js 里
  // 原版、没勾选的改动和对照结果只在当前窗口里；存草稿和发布时，只取作品本身
  const draftInfo = new WeakMap(), pendingDiff = new WeakMap(), packs = new WeakMap();
  function packed(d) {
    if (!d.sample) return []; const had = packs.get(d); if (had && had.raw === d.sample) return had.items; const items = JSON.parse(d.sample).items;
    if (!Array.isArray(items) || !items.length || items.some(p => !p || p.kind === 'pack' || !Object.hasOwn(KINDS, p.kind) || typeof p.content !== 'string' || !p.content.trim())) throw Error('组合包内容不完整，请检查文件。');
    if (items.length > 12) throw Error('组合包最多包含 12 项。'); packs.set(d, { raw: d.sample, items }); return items;
  }
  const repack = items => items.length ? JSON.stringify({ format: 'hemini-pack-1', items }) : '';
  const coverOf = d => d.upload ? url(d.upload) : d.pic || (d.cover ? HOLD + d.cover : '');
  const studio = (() => {
    const A = heminiAssets, E = heminiEntries, parse = look.parse, title = e => e.prompt?.name || e.name || e.id, uuid = () => W.crypto?.randomUUID?.() || Math.random().toString(36).slice(2);
    const cmd = (id, t, cl = 'txt', attr = '') => act('studio|' + id, t, cl, attr);
    const option = (v, t, now) => '<option value="' + esc(v) + '"' + (now === v ? ' selected' : '') + '>' + esc(t) + '</option>';
    const select = (field, name, opts, value) => '<label class="field"><span>' + name + '</span><span class="pick">' + '<select data-wk="' + field + '" aria-label="' + name + '">' + opts.map(([v, t]) => option(v, t, value)).join('') + '</select>' + ico('sort') + '</span></label>';
    const input = (field, name, value, n, tip = '') => '<label class="field"><span>' + name + '</span><input data-wk="' + field + '" aria-label="' + name + '" value="' + esc(value) + '" maxlength="' + n + '" placeholder="' + esc(tip) + '"></label>';
    const area = (field, name, value, tip = '', cls = '') => '<label class="field ' + cls + '"><span>' + name + '</span><textarea data-wk="' + field + '" data-key="' + field + '" spellcheck="false" aria-label="' + name + '" placeholder="' + esc(tip) + '">' + esc(value) + '</textarea></label>';
    const seg = (cmd_, all, now, name) => '<div class="seg" role="radiogroup" aria-label="' + name + '">' + all.map(([k, t]) => act(cmd_ + '|' + k, t, '', ' role="radio" aria-checked="' + (now === k) + '"')).join('') + '</div>';
    const MODES = [['prompt', '添加提示词'], ['target', '开关预设条目'], ['entries', '替换条目内容'], ['css', '修改面板样式'], ['chatCss', '修改酒馆样式']], ROLES = [['system', '系统'], ['user', '用户'], ['assistant', '助手']], TYPED = [['text', '提示词'], ['css', '界面样式'], ['script', '脚本']], WRITTEN = TYPED.map(x => x[0]);

    // ── 草稿的编辑状态 ──
    function remember(d, model = {}) {
      const s = { base: workFactory, index: 0, find: '', ...model }; s.list = E.source(s.base).prompts; s.order = E.source(s.base).order; s.original = new Map(s.list.map(p => [p.identifier, p]));
      if (d.kind === 'patch' && !s.diff) { const v = A.patch(parse(d.sample)); s.diff = { base: v?.base || s.base.name, rows: (v?.entries || []).map(entry => ({ entry, fields: [{ add: '新增', replace: '修改', remove: '移除' }[entry.op]], selected: true })) }; }
      if (d.kind === 'panel' && !s.panel) { const v = parse(d.sample); s.panel = v?.format === A.schema.panel && Array.isArray(v.controls) ? v : { format: A.schema.panel, title: '', tab: 'new', controls: [] }; }
      draftInfo.set(d, s); return s;
    }
    const state = d => draftInfo.get(d) || remember(d);
    const commit = (d, s = state(d)) => { if (d.kind === 'patch') d.sample = E.pack(s.diff); else if (d.kind === 'panel') d.sample = s.panel.controls.length || s.panel.css?.trim() ? JSON.stringify(s.panel) : ''; };
    function accept(d, next) { const base = draftInfo.get(d)?.base || workFactory, diff = pendingDiff.get(next); Object.assign(d, next, { cat: A.category(next.kind), began: true }); remember(d, { base, diff }); }
    // 从头写：换一种做法时，原来那种里写的先留着，换回来还在
    function begin(d, kind) {
      if (!Object.hasOwn(KINDS, kind)) return; const s = state(d), held = s.held || new Map(); if (d.kind) held.set(d.kind, { s, sample: d.sample }); const back = held.get(kind); const same = WRITTEN.includes(kind) && WRITTEN.includes(d.kind);
      d.kind = kind; d.cat = A.category(kind); d.began = true; if (!same) d.sample = back?.sample || ''; if (back && !same) draftInfo.set(d, back.s); else remember(d, { base: s.base }); state(d).held = held;
    }
    function clear(d) { Object.assign(d, { kind: 'text', cat: 1, sample: '', began: false, kit: '' }); draftInfo.delete(d); }
    function asBase(d, v, name) { const base = heminiInput.baseline(v, clip(name, 100)); if (d.kind !== 'patch' || !d.began) begin(d, 'patch'); const s = state(d); remember(d, { base, held: s.held, diff: s.diff }); }
    function entryFor(s, id) {
      const j = s.order.findIndex(q => q.identifier === id), p = s.original.get(id); if (!p) throw Error('请先选择要修改的条目。');
      const e = { id, op: 'replace', prompt: A.normalizePrompt(p), fallback: j < 0 ? true : s.order[j].enabled }; if (j >= 0) { e.index = j; if (j) e.after = s.order[j - 1].identifier; if (j + 1 < s.order.length) e.before = s.order[j + 1].identifier; } return e;
    }

    // ── 改预设条目 ── 左边是改动清单，右边是正在改的这一条
    function finder(s, used, empty) {
      const w = s.find.trim().toLowerCase(), on = new Map(s.order.map(o => [o.identifier, o.enabled])), l = s.list.filter(p => !p.marker && !used.has(p.identifier) && (!w || (p.name + '\n' + p.content).toLowerCase().includes(w))), byOrder = new Map(s.order.map((o, i) => [o.identifier, i])); l.sort((a, b) => (byOrder.get(a.identifier) ?? 999) - (byOrder.get(b.identifier) ?? 999));
      return '<div class="pf" data-key="finder"><div class="pf-hd"><label class="find">' + ico('find') + '<input type="search" data-wk="find" value="' + esc(s.find) + '" placeholder="按名称或内容查找条目" aria-label="查找条目"></label>' + (empty ? '' : cmd('unpick', '取消', 'line')) + '</div><ul class="pf-l">' + l.map(p => '<li data-key="pf-' + esc(p.identifier) + '">' + cmd('take|' + esc(p.identifier), '<b>' + esc(p.name) + '</b><small>' + esc(look.cutTo(p.content.replace(/<[^>]{1,60}>/g, '').replace(/\s+/g, ' ').trim(), 60)) + '</small>' + (on.get(p.identifier) ? '' : '<i>默认关闭</i>'), 'pf-i') + '</li>').join('') + '</ul>' + (l.length ? '' : '<p class="dim">没有找到，换个词试试。</p>') + '</div>';
    }
    function patch(d, s) {
      const rows = s.diff.rows, r = rows[s.index], e = r?.entry, p = e?.prompt, old = e && s.original.get(e.id), n = rows.filter(q => q.selected).length;
      const foot = '<p class="pe-base">对照 ' + esc(s.base.name) + cmd('base', '更换原版') + '</p>';
      if (!rows.length) return '<div class="pe one" data-key="pe0">' + finder(s, new Map(), true) + '<div class="pe-or">' + cmd('add', ico('plus') + '新建条目', 'line') + act('load', ico('up') + '导入改好的预设', 'line') + '</div>' + foot + '</div>';
      const list = '<div class="pe-l" data-key="pel"><div class="pe-hd"><b>改动</b><small>已选 ' + n + ' / ' + rows.length + '</small>' + (rows.length > 3 ? cmd(n === rows.length ? 'none' : 'all', n === rows.length ? '全不选' : '全选') : '') + '</div>' + (s.diff.variant ? '<p class="dim">文件里有两套顺序，使用的是 ' + esc(s.diff.variant) + '。</p>' : '') + '<ul class="ws-rows" data-key="changed">' + rows.map(({ entry: t, fields, selected }, i) => '<li data-key="choice-' + i + '"' + (i === s.index && !s.picking ? ' class="chosen"' : '') + '>' + cmd('pick|' + i, ico('ok'), 'ws-check', ' role="checkbox" aria-label="包含 ' + esc(title(t)) + '" aria-checked="' + !!selected + '"') + cmd('edit|' + i, '<b>' + esc(title(t)) + '</b><small>' + esc([...new Set(fields)].join('、')) + '</small>', 'ws-row', ' aria-pressed="' + (i === s.index) + '"') + '</li>').join('') + '</ul><div class="pe-or">' + cmd('pickmore', ico('plus') + '选择条目', 'line') + cmd('add', ico('plus') + '新建条目', 'line') + '</div>' + foot + '</div>';
      const found = s.list.map(q => [q.identifier, q.name]);
      const side = s.picking ? finder(s, new Map(rows.map(q => [q.entry.id, 1]))) : !e ? '' : !p ? '<div class="ws-edit" data-key="edit-' + s.index + '"><div class="pe-hd"><b>' + esc(title(e)) + '</b>' + cmd('drop', '取消这项改动') + '</div><p class="dim">安装后不再发送这一条，停用作品即可恢复。</p></div>' :
        '<div class="ws-edit" data-key="edit-' + s.index + '"><div class="two">' + input('entryName', '条目名称', p.name, 256) + (e.op==='add' ? select('entryOn','默认状态',[['on','开启'],['off','关闭']], (e.enabled ?? e.fallback ?? true)?'on':'off') :
        select('entryOn', '安装后', [['auto', '沿用当前开关'], ['on', '开启'], ['off', '关闭']], e.enabled === undefined ? 'auto' : e.enabled ? 'on' : 'off')) + '</div>' +
        (e.op==='add' ? '<div class="two" data-key="entry-panel">'+select('entryTab','加入预设面板',entryTabs,e.panel?.tab || 'write')+
          (e.panel?.tab==='hidden'?'':select('entryPlace','面板位置',entryPlaces(e.panel?.tab || 'write'),e.panel?.pos || 'last'))+'</div>' : '') +
        (p.marker ? '<p class="dim">这一条的内容由酒馆填入，可以调整名称、位置和开关。</p>' : area('entryContent', '条目内容', p.content, '填写发给模型的提示词', 'big')) +
        (old && !p.marker && old.content !== p.content ? '<div class="fold" data-key="cmp"' + (ui.folds.has('cmp') ? '' : ' data-on') + '>' + act('fold|cmp', ico('sort') + '<b>和原文对照</b>', 'fold-h', ' aria-expanded="' + !ui.folds.has('cmp') + '"') + (ui.folds.has('cmp') ? '' : '<div class="fold-b">' + look.diff(old.content, p.content) + '</div>') + '</div>' : '') +
        '<div class="fold" data-key="pos"' + (ui.folds.has('pos') ? ' data-on' : '') + '>' + act('fold|pos', ico('sort') + '<b>角色与位置</b>', 'fold-h', ' aria-expanded="' + ui.folds.has('pos') + '"') + (!ui.folds.has('pos') ? '' : '<div class="fold-b two">' + (p.marker ? '' : select('role', '消息角色', ROLES, p.role) + select('position', '插入方式', [['0', '按排列顺序'], ['1', '指定深度']], String(p.injection_position))) + (p.injection_position === 1 ? input('depth', '深度', p.injection_depth, 6) + input('rank', '同一深度的顺序', p.injection_order, 6) : '') + select('after', '排在哪一条后面', [['', '保留原位'], ['@start', '放在最前面'], ...found.filter(([id]) => id !== e.id)], e.move ? e.after || '@start' : '') + '</div>') + '</div>' +
        '<div class="ws-ft">' + cmd('drop', '取消这项改动', 'txt grave') + '</div></div>';
      return '<div class="pe" data-key="pe1">' + list + side + '</div>';
    }

    // ── 做面板开关 ──
    const mode = c => { const used = MODES.filter(([k]) => Object.hasOwn(c, k)); return used.length > 1 || c.entries && (c.entries.length !== 1 || !c.entries[0].prompt || c.entries[0].op !== 'replace') ? 'multi' : used[0]?.[0] || 'prompt'; };
    function panel(d, s) {
      const v = s.panel, l = v.controls, c = l[s.index], m = c && mode(c), e = c?.entries?.[0], names = s.list.map(q => [q.identifier, q.name]), plain = s.list.filter(q => !q.marker).map(q => [q.identifier, q.name]), folded = (k, name, body) => '<div class="fold" data-key="' + k + '"' + (ui.folds.has(k) ? ' data-on' : '') + '>' + act('fold|' + k, ico('sort') + '<b>' + name + '</b>', 'fold-h', ' aria-expanded="' + ui.folds.has(k) + '"') + (ui.folds.has(k) ? '<div class="fold-b">' + body() + '</div>' : '') + '</div>';
      return '<div class="pn-top two" data-key="pntop">' + input('title', '分区标题', v.title, 36, '例如：场景设置') + select('tab', '放在哪里', [['new', '单独一页'], ...TABS.map(a => [a.key, '「' + a.label + '」页'])], v.tab || 'new') + '</div><div class="pe" data-key="pe2"><div class="pe-l" data-key="pel"><div class="pe-hd"><b>开关</b><small>' + l.length + ' 个</small></div><ul class="ws-rows" data-key="switches">' + l.map((q, i) => '<li data-key="control-' + i + '"' + (s.index === i ? ' class="chosen"' : '') + '>' + cmd('edit|' + i, '<b>' + esc(q.label || '未命名开关') + '</b><small>' + (MODES.find(([k]) => k === mode(q))?.[1] || '多项操作') + '</small>', 'ws-row', ' aria-pressed="' + (i === s.index) + '"') + '</li>').join('') + '</ul><div class="pe-or">' + cmd('plus', ico('plus') + '添加开关', 'line') + '</div></div>' +
        (c ? '<div class="ws-edit" data-key="control-edit-' + s.index + '"><div class="two">' + input('label', '开关名称', c.label, 60, '例如：显示场景时间') + select('default', '初始状态', [['0', '关闭'], ['1', '开启']], c.default ? '1' : '0') + '</div>' + input('hint', '说明', c.hint || '', 600, '打开后会怎样') +
          (m === 'multi' ? '<p class="dim">这个开关包含多项操作，请在下方的作品文件中编辑。</p>' : select('mode', '开关的作用', MODES, m) + (m === 'target' ? select('target', '控制哪一条', names, c.target) : m === 'entries' ? select('replace', '替换哪一条', plain, e.id) + area('replacement', '开启后的内容', e.prompt.content, '', 'big') : area('action', m === 'prompt' ? '开启后添加的提示词' : '开启后的 CSS', c[m] || '', m === 'prompt' ? '填写需要加入的文字' : m === 'css' ? '.hub { --fill: #49877d; }' : '#chat { line-height: 1.8; }', 'big' + (m === 'prompt' ? '' : ' code')))) + '<div class="ws-ft">' + cmd('drop', '移除开关', 'txt grave') + '</div></div>' : '<p class="dim pe-tip">添加一个开关，再选择它控制的条目、提示词或样式。</p>') + '</div>' +
        folded('skin', '面板样式', () => area('skin', '面板 CSS', v.css || '', '安装后持续生效', 'big code')) + folded('raw', '作品文件', () => area('raw', '面板 JSON', s.raw ?? JSON.stringify(v, null, 2), '', 'big code') + cmd('applyJson', '应用修改', 'line'));
    }

    // ── 输入 ──
    function set(d, field, value) {
      const s = state(d); if (field === 'find') { s.find = value; return; }
      if (d.kind === 'patch') {
        const r = s.diff.rows[s.index], e = r?.entry, p = e?.prompt; if (!p) return; if (field === 'entryName') p.name = value; if (field === 'role') p.role = value; if (field === 'entryContent') p.content = value; if (field === 'entryOn') { if (value === 'auto') delete e.enabled; else e.enabled = value === 'on'; } if (field === 'position') p.injection_position = +value;
        if (e.op==='add' && field==='entryTab') e.panel={tab:value,pos:'last'};
        if (e.op==='add' && field==='entryPlace') e.panel={tab:e.panel?.tab || 'write',pos:value};
        if (field === 'rank' || field === 'depth') { if (!/^\d{1,6}$/.test(value)) throw Error('请输入 0 至 999999 的整数。'); p[field === 'rank' ? 'injection_order' : 'injection_depth'] = +value; }
        if (field === 'after') { const l = s.order.filter(o => o.identifier !== e.id), i = l.findIndex(o => o.identifier === value) + 1; delete e.after; delete e.before; delete e.move; delete e.index; if (value) { e.move = true; e.index = i; if (i) e.after = l[i - 1].identifier; if (i < l.length) e.before = l[i].identifier; } else if (s.original.has(e.id)) { const base = entryFor(s, e.id); for (const k of ['before', 'after', 'index']) if (k in base) e[k] = base[k]; } }
        if (e.op === 'replace' && !r.fields.includes('修改') && !r.fields.includes('文字')) r.fields.push('修改'); r.selected = true;
      } else if (d.kind === 'panel') {
        const v = s.panel, c = v.controls[s.index]; if (['title', 'tab'].includes(field)) v[field] = value; else if (field === 'skin') v.css = value; else if (field === 'raw') { s.raw = value; return; } else if (!c) return; else if (['label', 'hint'].includes(field)) c[field] = value; else if (field === 'default') c.default = value === '1';
        else if (field === 'mode') { for (const [k] of MODES) delete c[k]; if (value === 'target') c.target = s.list[0].identifier; else if (value === 'entries') c.entries = [entryFor(s, s.list.find(p => !p.marker).identifier)]; else c[value] = ''; } else if (field === 'target') c.target = value; else if (field === 'replace') c.entries = [entryFor(s, value)]; else if (field === 'replacement') c.entries[0].prompt.content = value; else if (field === 'action') c[mode(c)] = value;
      }
      commit(d, s);
    }
    function action(d, what, n, root) {
      const s = state(d), rows = s.diff?.rows || s.panel?.controls || [], idx = Number(n);
      if (what === 'edit' && rows[idx]) { s.index = idx; s.picking = false; return; } if (what === 'pickmore') { s.picking = true; s.find = ''; return; } if (what === 'unpick') { s.picking = false; return; }
      if (what === 'take') { const at = rows.findIndex(r => r.entry.id === n), r = { entry: entryFor(s, n), fields: [], selected: true }; if (at >= 0) { if (rows[at].entry.op === 'remove') rows[at] = r; s.index = at; rows[at].selected = true; } else { s.index = rows.length; rows.push(r); } s.picking = false; s.find = ''; }
      else if (what === 'add') { const id = 'wk-' + uuid(), prompt = A.normalizePrompt({ identifier: id, name: '新条目', content: '' }); s.index = rows.length; s.picking = false; rows.push({ entry: { id, op: 'add', prompt, enabled: true, fallback: true, before: 'chatHistory' }, fields: ['新增'], selected: true }); }
      else if (what === 'plus') { s.index = rows.length; rows.push({ id: 'c' + uuid(), label: '', hint: '', default: false, prompt: '' }); } else if (what === 'drop') { rows.splice(s.index, 1); s.index = Math.max(0, Math.min(s.index, rows.length - 1)); }
      else if (what === 'applyJson') { const v = A.panel(parse(root.querySelector('[data-wk=raw]').value)); if (!v) throw Error('请检查分区标题、开关名称和开关作用。'); s.panel = v; s.index = 0; delete s.raw; } else if (what === 'all' || what === 'none') rows.forEach(r => { r.selected = what === 'all'; }); else if (what === 'pick' && rows[idx]) rows[idx].selected = !rows[idx].selected;
      commit(d, s);
    }
    function final(d) {
      if (d.kind === 'patch') { const s = state(d); commit(d, s); if (!d.sample) throw Error('请至少选择一项改动。'); for (const r of s.diff.rows) if (r.selected && r.entry.prompt) { if (!r.entry.prompt.name.trim()) throw Error('请填写条目名称。'); const o = s.original.get(r.entry.id); if (r.entry.op === 'replace' && r.entry.enabled === undefined && !r.entry.move && o && JSON.stringify(A.normalizePrompt(o)) === JSON.stringify(r.entry.prompt)) throw Error('「' + title(r.entry) + '」尚未改动，请修改后再发布，或取消勾选。'); } }
      if (d.kind === 'panel') { const s = state(d); if (s.raw !== undefined) throw Error('作品文件有未应用的修改，请先点「应用修改」。'); const v = A.panel(s.panel); if (!v) throw Error('请填写分区标题、开关名称和开关的作用。'); d.sample = JSON.stringify(v); }
      if (d.kind === 'text' && /^\s*\{/.test(d.sample) && A.guess(parse(d.sample)) === 'preset') throw Error('这是一份完整的预设，请用「放入文件」导入，只会提取改动过的条目。'); d.cat = A.category(d.kind); checkContent(d.sample);
    }

    // ── 一页的样子 ──
    const TIP = { text: '写下要附加的提示词。生成回复时生效，不改动预设。', css: '粘贴 CSS，会应用到酒馆界面。', script: '粘贴 JavaScript 代码，或放入酒馆助手导出的脚本。' };
    const START = [['patch', 'pen', '修改预设条目', '选择条目修改，安装后替换原条目'], ['text', 'c1', '编写文字或代码', '提示词、界面样式或脚本'], ['panel', 'c5', '制作面板开关', '为 Hemini 设置面板添加开关'], ['kit', 'c6', '分享预设方案', '从「我的方案」中选择']];
    function stuff(d) {
      if (!d.began) return '<section class="sheet stuff" data-key="stuff"><button type="button" class="dropbox ws-load" data-act="load">' + ico('up') + '<b>放入作品文件</b><small>拖入或点击选择文件。自动识别类型，一次放入多个会合并为组合包。</small><span class="bits"><span>角色卡</span><span>世界书</span><span>预设</span><span>主题</span><span>背景图</span><span>正则</span><span>脚本</span><span>快速回复</span><span>人设</span></span></button><p class="or"><span>或直接制作</span></p><div class="starts">' + START.map(([k, i, t, s]) => act('start|' + k, ico(i) + '<b>' + t + '</b><small>' + s + '</small>', 'start')).join('') + '</div></section>';
      const p = { kind: d.kind, content: d.sample, name: d.name }, typed = WRITTEN.includes(d.kind); let body = '';
      if (typed) body = seg('set|kind', TYPED, d.kind, '类型') + '<textarea name="sample" data-key="body" data-island class="' + (d.kind === 'text' ? '' : 'code') + '" placeholder="' + TIP[d.kind] + '" spellcheck="false"></textarea>'; else if (d.kind === 'patch') body = patch(d, state(d)); else if (d.kind === 'panel') body = panel(d, state(d));
      else if (d.kind === 'pack') body = '<ul class="items" data-key="items">' + packed(d).map((q, i) => '<li data-key="it-' + i + '" style="--c:' + HUES[A.category(q.kind)] + '"><i class="dot2"></i><b>' + esc(q.name) + '</b><small>' + [KINDS[q.kind], look.sizeOf(q)].filter(Boolean).join(' · ') + '</small>' + act('unpack|' + i, '移除', 'txt') + '</li>').join('') + '</ul>' + act('load', ico('plus') + '继续添加文件', 'line');
      else if (d.kind === 'kit') body = '<div class="kits" data-key="kits">' + (heminiKits.list().map(k => act('kit|' + k.id, esc(k.name), '', ' aria-pressed="' + (d.kit === k.id) + '"')).join('') || '<p class="dim">还没有保存过方案。可以在 Hemini 设置的「预设方案」中保存，或放入方案文件。</p>') + '</div>' + (d.sample ? look.one(p, 'w', 0) : '');
      else body = d.sample ? look.one(p, 'w', 0) : '';
      return '<section class="sheet stuff" data-key="stuff"><header class="sh-hd"><h3>作品内容</h3><span class="kindly" style="--c:' + HUES[d.cat] + '">' + ico('c' + d.cat) + KINDS[d.kind] + '</span><small>' + (typed || !d.sample ? '' : look.sizeOf(p)) + '</small><span class="sh-side">' + (['patch', 'kit'].includes(d.kind) || typed && d.sample.trim() ? '' : act('load', d.sample ? '更换文件' : '放入文件', 'txt amber')) + (!['pack', 'patch', 'panel', 'kit'].includes(d.kind) && d.sample.trim() ? act('bundle', '再加一项', 'txt amber') : '') + act('restart', '重新选择', 'txt') + '</span></header>' + body + '</section>';
    }
    const field = (name, t, note, inside) => '<label class="field"><span>' + t + (note ? '<small>' + note + '</small>' : '') + '</span>' + inside + '</label>';
    const covers = d => { const now = coverOf(d), face_ = !now && d.kind === 'card' && look.portrait(parse(d.sample)); return '<div class="arts" data-key="covers">' + Array.from({ length: COVERS }, (_, i) => act('art|' + i, auto(d, i), '', ' aria-label="自动封面 ' + (i + 1) + '" aria-pressed="' + (!now && d.art === i) + '"')).join('') + '</div><div class="art-go">' + act('upload', (now ? '<img src="' + esc(now) + '" alt="">' : ico('up')) + '<span>' + (now ? '更换封面' : '上传封面') + '</span>', 'line', ' aria-pressed="' + !!now + '"') + (face_ ? act('studio|portrait', '用角色头像', 'line') : '') + '</div>'; };
    function lacks(d) { return [!d.sample.trim() && '作品内容', !d.name.trim() && '名称', !d.desc.trim() && '简介'].filter(Boolean); }
    function form() {
      const d = ui.draft, up = d.id && !d.shelf, miss = lacks(d), off = ui.sending ? ' disabled' : '';
      return '<div class="crumb" data-key="crumb">' + act('leave', ico('back') + '返回', 'bk') + '</div><form class="write" data-key="write" autocomplete="off"><aside class="wr-c" data-key="wrc">' + podium3({ ...d, pic: d.pic || '' }, '包装预览，左右方向键可旋转') + covers(d) + '</aside><div class="wr-m" data-key="wrm">' + head(up ? '编辑作品' : '发布作品') + stuff(d) +
        '<section class="sheet intro" data-key="intro"><header class="sh-hd"><h3>名称与介绍</h3></header><div class="two">' + field('name', '作品名称', '', '<input name="name" maxlength="30" value="' + esc(d.name) + '" placeholder="最多 30 个字">') + field('keywords', '标签', '用空格分隔', '<input name="keywords" maxlength="90" value="' + esc(d.keywords) + '" placeholder="例如：日常 治愈">') + '</div>' + field('desc', '简介', '', '<input name="desc" maxlength="58" value="' + esc(d.desc) + '" placeholder="一句话说明作品的作用，最多 58 个字">') + field('about', '详细介绍', '可选', '<textarea name="about" maxlength="600" placeholder="玩法、用法和注意事项">' + esc(d.about) + '</textarea>') + (up ? field('change', '更新说明', '只改展示资料时可留空，版本号不变', '<input name="change" maxlength="80" value="' + esc(d.change) + '" placeholder="这一版更新了什么">') : '') + '</section>' +
        requirementsEditor(d) +
        '<section class="sheet pics" data-key="pics"><header class="sh-hd"><h3>效果截图</h3><small>可选，横图、竖图和长截图都可以</small></header>' + gallery.edit(d) + '</section>' +
        '<section class="sheet rest" data-key="rest">' + '<div class="fold" data-key="trial"' + (ui.folds.has('trial') ? ' data-on' : '') + '>' + act('fold|trial', ico('sort') + '<b>试读文字</b><small>可选，放一段启用后的回复</small>', 'fold-h', ' aria-expanded="' + ui.folds.has('trial') + '"') + (ui.folds.has('trial') ? '<div class="fold-b"><textarea name="trial" maxlength="1200" aria-label="试读文字" placeholder="粘贴一段启用后的回复">' + esc(d.trial) + '</textarea></div>' : '') + '</div><div class="pref mini"><div><b>成人向作品</b><small>包含成人内容时必须开启，仅对已允许显示的用户可见。</small></div>' + flip('set|adult', d.adult, '成人向作品') + '</div></section>' +
        '<div class="wr-bar" data-key="bar"><p>' + (ui.sending ? '正在检查作品' : miss.length ? '还需填写：' + miss.join('、') : '请提前遮挡截图中的账号、密钥和私人对话。') + '</p><div class="wr-go">' + act('local', '存到本机', 'line', off) + act('publish', ui.sending ? '正在发布' : up ? '保存修改' : '发布', 'go', off) + '</div></div></div></form>';
    }
    return { form, begin, clear, accept, asBase, set, action, final, state, lacks, WRITTEN };
  })();
  // 看内容认类型：后缀只当参考。所有文件都认得了才交给表单；组合包按实际提交的 JSON 计算大小，包括引号和换行转义
  async function readFiles(d, files, choices = new Map()) {
    if (files.length > 12) throw Error('组合包最多包含 12 项。'); const got = [], big = () => Error('作品内容超过 20 MiB，请缩小后重试。'); let bytes = 0;
    for (const q of files) {
      const wrap = files.length === 1 && /\.json$/i.test(q.name); if (q.size > (wrap ? 6 * MAX_CONTENT + 2 * 1024 * 1024 : MAX_CONTENT + 3)) throw big();      // 本地导出的 JSON 可能另带封面，或包含转义的换行和引号
      if (heminiInput.imageKind(q.name) || /\.charx$/i.test(q.name)) {
        const buf = new Uint8Array(await q.arrayBuffer()), image = /\.charx$/i.test(q.name) ? await heminiCharX.read(buf) : heminiInput.visual(buf, q.name); checkContent(image.content); bytes += new TextEncoder().encode(image.content).length; if (bytes > MAX_CONTENT) throw big();
        got.push({ name: clip(image.title || q.name.replace(/\.\w+$/, ''), 40), kind: image.kind, content: image.content }); continue;
      }
      let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(await q.arrayBuffer()); } catch { throw Error('文件读取失败，请确认文件使用 UTF-8 编码。'); } if (!t.trim()) throw Error('文件内容为空：' + q.name);
      let v = null; if (/\.json$/i.test(q.name) || /^\s*[[{]/.test(t)) try { v = JSON.parse(t); } catch { if (/\.json$/i.test(q.name)) throw Error('JSON 格式有误：' + q.name); }
      if (v?.format === 'hemini-local-work-1') {
        if (files.length !== 1) throw Error('请单独导入工坊导出的作品。'); const w = v.work; checkContent(w?.sample); const kind = w.kind === 'visual' ? 'css' : w.kind; if (!Object.hasOwn(KINDS, kind)) throw Error('无法识别作品类型。');
        const next = { requires:requirements(w.requires), name: clip(w.name, 30), desc: clip(w.desc, 58), sample: w.sample, adult: !!w.adult, kind }; if (kind === 'pack') packed(next); next.cat = heminiAssets.category(kind); if (Number.isInteger(w.art)) next.art = Math.abs(w.art) % COVERS; for (const [k, n] of [['about', 600], ['keywords', 90], ['before', 800], ['trial', 1200]]) next[k] = clip(w[k], n);
        next.parts = (Array.isArray(w.parts) ? w.parts : []).slice(0, 6).map(p => clip(p, 16)); next.shots = [];
        if (w.shots != null) { if (!Array.isArray(w.shots) || w.shots.length > 6) throw Error('作品的截图列表无效。'); for (const s of w.shots) { if (!okCover(s?.upload)) throw Error('第 ' + (next.shots.length + 1) + ' 张截图无效。'); next.shots.push({ upload: await gallery.encode(s.upload), caption: clip(s.caption, 48) }); } }
        Object.assign(next, { upload: null, cover: '', pic: '', face: '' }); if (okCover(w.upload)) next.upload = await shrink(w.upload); return next;
      }
      let picked; try { picked = heminiInput.convert(q.name, t, v, draftInfo.get(d)?.base || workFactory, choices.get(q)); } catch (e) { if (e.people) e.personFile = q; throw e; }
      const { kind, content, diff, title } = picked; bytes += diff ? new TextEncoder().encode(content).length : q.size; if (bytes > MAX_CONTENT + files.length * 3) throw big(); if (kind === 'pack' && files.length > 1) throw Error('请单独导入组合包。');
      if (diff && (files.length > 1 || d.bundle) && !content) throw Error('这份预设只改动了开关或移除了条目，请单独导入，再勾选需要的改动。'); const one = { name: clip(title || q.name.replace(/\.\w+$/, ''), 40), kind, content }; if (diff) pendingDiff.set(one, diff); got.push(one);
    }
    const first = got[0], held = !d.sample?.trim() ? [] : d.kind === 'pack' ? packed(d) : d.bundle ? [{ name: d.name?.trim() || KINDS[d.kind], kind: d.kind, content: d.sample }] : []; let next; if (first.kind === 'pack' && held.length) throw Error('组合包里不能再添加组合包。');
    if (files.length > 1 || held.length) { const items = [...held, ...got]; if (items.length > 12) throw Error('组合包最多包含 12 项。'); next = { kind: 'pack', sample: repack(items) }; } else { next = { kind: first.kind, sample: first.content }; if (!d.name?.trim()) next.name = clip(first.name, 30); }
    next.cat = heminiAssets.category(next.kind); if (next.kind === 'patch' && pendingDiff.has(first)) pendingDiff.set(next, pendingDiff.get(first)); if (next.sample || !pendingDiff.has(next)) checkContent(next.sample); if (next.kind === 'pack' && first.kind === 'pack') packed(next); return next;
  }
