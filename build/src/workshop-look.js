  // ── 内容一览 ── 把一件作品里装的东西画成看得懂的样子：角色卡看人物和开场白，主题看配色，条目看改了哪几句。
  // 详情页和发布页用同一份。原文随时能展开看，大作品分页显示。整段拼在 workshop.js 里
  const look = (() => {
    const A = heminiAssets, parse = s => { try { return JSON.parse(s); } catch { return null; } };
    const cutTo = (t, n) => { t = String(t ?? ''); return t.length > n ? t.slice(0, n).trimEnd() + '…' : t; }, tidy = t => String(t ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/\{\{char\}\}/gi, '角色').replace(/\{\{user\}\}/gi, '你').trim();
    const paras = (t, n = 4000) => cutTo(t, n).split(/\n+/).filter(l => l.trim()).map(p => '<p>' + esc(p) + '</p>').join('');
    const fold = (key, head, body, note = '') => { const on = ui.folds.has(key); return '<div class="fold" data-key="f-' + esc(key) + '"' + (on ? ' data-on' : '') + '>' + act('fold|' + key, ico('sort') + '<b>' + head + '</b>' + (note ? '<small>' + note + '</small>' : ''), 'fold-h', ' aria-expanded="' + on + '"') + (on ? '<div class="fold-b">' + body() + '</div>' : '') + '</div>'; };
    const more = (n, unit) => n > 0 ? '<p class="dim">另有 ' + n + ' ' + unit + '</p>' : '', chips = l => '<p class="bits">' + l.map(t => '<span>' + esc(t) + '</span>').join('') + '</p>', facts = l => '<dl class="kv">' + l.filter(([, v]) => v !== '' && v != null).map(([k, v]) => '<div><dt>' + esc(k) + '</dt><dd>' + esc(v) + '</dd></div>').join('') + '</dl>';

    // ── 对照 ── 按行比，改过的那几行再标出具体换了哪些字；没动的长段收起来
    function lines(a, b) {
      const x = a.split('\n'), y = b.split('\n'), out = []; let s = 0, e = 0; while (s < x.length && s < y.length && x[s] === y[s]) s++; while (e < x.length - s && e < y.length - s && x.at(-1 - e) === y.at(-1 - e)) e++;
      const p = x.slice(s, x.length - e), q = y.slice(s, y.length - e); for (const t of x.slice(0, s)) out.push([' ', t]);
      if (p.length * q.length > 160000) { for (const t of p) out.push(['-', t]); for (const t of q) out.push(['+', t]); }
      else {
        const w = q.length + 1, d = new Uint16Array((p.length + 1) * w); for (let i = p.length; i--;) for (let j = q.length; j--;) d[i * w + j] = p[i] === q[j] ? d[(i + 1) * w + j + 1] + 1 : Math.max(d[(i + 1) * w + j], d[i * w + j + 1]);
        let i = 0, j = 0; while (i < p.length || j < q.length) if (i < p.length && j < q.length && p[i] === q[j]) { out.push([' ', p[i]]); i++; j++; } else if (i < p.length && (j >= q.length || d[(i + 1) * w + j] >= d[i * w + j + 1])) out.push(['-', p[i++]]); else out.push(['+', q[j++]]);
      }
      for (const t of x.slice(x.length - e)) out.push([' ', t]); return out;
    }
    const inline = (a, b) => { let i = 0, j = 0; const n = Math.min(a.length, b.length); while (i < n && a[i] === b[i]) i++; while (j < n - i && a.at(-1 - j) === b.at(-1 - j)) j++; if (i + j < Math.max(a.length, b.length) * .3) return [esc(a), esc(b)]; const m = t => esc(t.slice(0, i)) + '<mark>' + esc(t.slice(i, t.length - j)) + '</mark>' + esc(t.slice(t.length - j)); return [m(a), m(b)]; };
    function diff(a, b) {
      a = String(a ?? ''); b = String(b ?? ''); if (a === b) return ''; const l = lines(a, b), rows = []; if (l.length > 1500) return '<div class="df"><p class="dim">内容较长，请查看原文对照。</p></div>';
      for (let i = 0; i < l.length;) {
        if (l[i][0] === ' ') { let j = i; while (j < l.length && l[j][0] === ' ') j++; const n = j - i, head = i ? 1 : 0, tail = j < l.length ? 1 : 0, put = k => rows.push('<p>' + (esc(l[k][1]) || '&nbsp;') + '</p>'); if (n > head + tail + 1) { if (head) put(i); rows.push('<p class="gap">' + (n - head - tail) + ' 行未改动</p>'); if (tail) put(j - 1); } else for (let k = i; k < j; k++) put(k); i = j; continue; }
        const del = [], add = []; while (i < l.length && l[i][0] !== ' ') { (l[i][0] === '-' ? del : add).push(l[i][1]); i++; } const pair = del.length === add.length ? del.map((t, k) => inline(t, add[k])) : null;
        del.forEach((t, k) => rows.push('<p class="del">' + ((pair ? pair[k][0] : esc(t)) || '&nbsp;') + '</p>')); add.forEach((t, k) => rows.push('<p class="add">' + ((pair ? pair[k][1] : esc(t)) || '&nbsp;') + '</p>'));
      }
      return '<div class="df">' + rows.join('') + '</div>';
    }

    // ── 原文 ── 大作品只画当前这一页；复制、导出、安装用的都是完整的原文
    const PAGE_CHARS = 32768, cut = (s, i) => { const c = s.charCodeAt(i); return c >= 0xdc00 && c <= 0xdfff || c === 10 && s.charCodeAt(i - 1) === 13 ? i - 1 : i; };
    function raw(p, key, i, max = 2400) {
      const t = p.content, all = ui.open.has(key), pages = t.length > 4 * PAGE_CHARS ? Math.ceil(t.length / PAGE_CHARS) : 1, at = Math.min(ui.open.get(key) || 0, pages - 1), go = (n, s) => act('unfold|' + key + '|' + n, s, 'txt');
      const now = !all && t.length > max ? t.slice(0, cut(t, max)) : pages === 1 ? t : t.slice(cut(t, at * PAGE_CHARS), cut(t, (at + 1) * PAGE_CHARS)), short_ = !all && t.length > max;
      return '<div class="raw" data-key="raw-' + esc(key) + '"' + (short_ ? ' data-cut' : '') + '>' + (p.kind === 'text' ? '<div class="rd">' + paras(now, Infinity) + '</div>' : '<pre tabindex="0">' + esc(now) + '</pre>') + '<div class="raw-ft">' + (short_ ? go(0, pages > 1 ? '分页阅读全文' : '展开全文') : pages > 1 ? (at ? go(at - 1, '上一页') : '') + '<small>' + (at + 1) + ' / ' + pages + '</small>' + (at + 1 < pages ? go(at + 1, '下一页') : '') : '') + act('copyPart|' + i, '复制', 'txt') + '</div></div>';
    }

    // ── 各种材料 ──
    const portrait = v => { const p = A.portraitOf(v); return p ? url('data:' + p.mime + ';base64,' + p.data) : ''; };
    const safeColor = v => A.themeColor(v, W.CSS);
    const roleOf = r => ({ user: '用户', system: '系统', assistant: '助手' })[r] || '系统';
    const SEE = {
      text: (p, k, i) => raw(p, k, i, 900), css: (p, k, i) => raw(p, k, i, 900),
      script(p, k, i) { const l = heminiSplit.scripts(p.content) || [], b = l.flatMap(s => (s.button?.buttons || []).filter(q => q.visible).map(q => q.name)).filter(Boolean); return (l.length > 1 || l[0]?.name ? facts([['脚本', l.map(s => s.name || p.name).join('、')], ['按钮', b.join('、')]]) : b.length ? facts([['按钮', b.join('、')]]) : '') + raw(p, k, i, 700); },
      regex(p) { const l = heminiSplit.regexes(p.content) || []; return '<ul class="rows2">' + l.slice(0, 12).map(r => '<li><b>' + esc(r.scriptName || '未命名') + '</b><small>' + (r.promptOnly ? '只改发给模型的内容' : r.markdownOnly ? '只改显示' : '改写消息原文') + '</small><code>' + esc(cutTo(r.findRegex, 160)) + '</code></li>').join('') + '</ul>' + more(l.length - 12, '条'); },
      world(p, k) { const v = heminiSplit.world(p.content), l = Object.values(v?.entries || {}); return l.slice(0, 10).map((e, n) => { const keys = [].concat(e.key || e.keys || []).filter(t => typeof t === 'string'), name = e.comment || keys[0] || '第 ' + (n + 1) + ' 条'; return fold(k + '.' + n, esc(cutTo(name, 40)), () => (keys.length ? chips(keys.slice(0, 12)) : '') + '<div class="rd">' + paras(e.content, 3000) + '</div>', keys.length ? esc(cutTo(keys.slice(0, 3).join('、'), 30)) : e.constant ? '始终生效' : ''); }).join('') + more(l.length - 10, '条'); },
      theme(p) { const v = parse(p.content) || {}, c = k => safeColor(v[k + '_color']), vars = [['t', c('main_text')], ['i', c('italics_text')], ['q', c('quote_text')], ['g', c('chat_tint')], ['u', c('user_mes_blur_tint')], ['b', c('bot_mes_blur_tint')], ['e', c('border')]].filter(x => x[1]).map(([k, x]) => '--' + k + ':' + esc(x)).join(';'), sw = [['正文', 'main_text'], ['强调', 'italics_text'], ['对白', 'quote_text'], ['聊天底色', 'chat_tint']].filter(x => c(x[1])); return '<div class="th" style="' + vars + '"><div class="th-m"><i></i><div><b>栖木</b><p>雨停了，屋檐还在滴水。<em>她把伞靠在门边。</em></p><p><q>“进来坐，茶刚好。”</q></p></div></div><div class="th-m me"><i></i><div><b>你</b><p>我点点头，跟着走了进去。</p></div></div></div><p class="sws">' + sw.map(([n, k]) => '<span><i style="background:' + esc(c(k)) + '"></i>' + n + '</span>').join('') + '</p>' + (v.custom_css?.trim() ? '<p class="dim">另含 ' + num(v.custom_css.length) + ' 字自定义样式，示意图中未显示。</p>' : ''); },
      background(p) { const v = parse(p.content); return v ? '<div class="bgp"><img src="' + esc(url('data:' + v.mime + ';base64,' + v.data)) + '" alt="聊天背景" loading="lazy" decoding="async"></div>' : ''; },
      card(p, k) {
        const v = A.inspect('card', parse(p.content)); if (!v) return ''; const c = v.character.data || v.character, src = portrait(v), first = tidy(c.first_mes), more_ = c.alternate_greetings || [], book = c.character_book?.entries || [];
        return '<div class="cd">' + (src ? '<img src="' + esc(src) + '" alt="' + esc(c.name) + '" loading="lazy" decoding="async">' : '') + '<div><h5>' + esc(c.name) + '</h5>' + facts([['开场白', (1 + more_.length) + ' 段'], ['世界书', book.length ? book.length + ' 条' : ''], ['附带图片', v.files?.length ? v.files.length + ' 张' : ''], ['作者备注', cutTo(tidy(c.creator_notes), 120)]]) + (Array.isArray(c.tags) && c.tags.length ? chips(c.tags.filter(t => typeof t === 'string').slice(0, 10)) : '') + '</div></div>' +
          (first ? '<h5 class="sub">开场白</h5><div class="rd quote">' + paras(first, ui.folds.has(k + '.first') ? 6000 : 260) + '</div>' + (first.length > 260 ? act('fold|' + k + '.first', ui.folds.has(k + '.first') ? '收起' : '展开全文', 'txt amber') : '') : '') +
          (more_.length ? more_.slice(0, 8).map((t, n) => fold(k + '.g' + n, '开场白 ' + (n + 2), () => '<div class="rd">' + paras(tidy(t), 6000) + '</div>', esc(cutTo(tidy(t).replace(/\s+/g, ' '), 26)))).join('') + more(more_.length - 8, '段') : '');
      },
      patch(p, k) {
        const v = A.inspect('patch', parse(p.content)); if (!v) return ''; const cur = new Map((heminiWorkLayer.view()?.prompts || workFactory.prompts).map(q => [q.identifier, q])), at = heminiWorkLayer.view()?.owners;
        return v.entries.slice(0, 60).map((e, n) => { const old = cur.get(e.id) || workFactory.prompts.find(q => q.identifier === e.id), kind = e.op === 'remove' ? '移除' : e.op === 'add' || !old ? '新增' : '修改', who = at?.get(e.id)?.owner, on = who && had(who); return fold(k + '.' + n, '<i class="tag2 ' + ({ 移除: 'del', 新增: 'add', 修改: '' })[kind] + '">' + kind + '</i>' + esc(cutTo(e.prompt?.name || e.name || e.id, 40)), () => e.op === 'remove' ? '<p class="dim">安装后不再发送这一条，停用作品即可恢复。</p>' : (on ? '<p class="dim">这一条目前由「' + esc(on.name) + '」提供。</p>' : '') + (old && old.content && e.prompt.content !== old.content ? diff(old.content, e.prompt.content) : old && old.content === e.prompt.content ? '<p class="dim">文字没有变化，只调整了开关、位置或名称。</p>' : '<div class="rd">' + paras(e.prompt.content, 8000) + '</div>'), (e.enabled === undefined ? '' : e.enabled ? '默认开启' : '默认关闭') + (e.move ? (e.enabled === undefined ? '' : ' · ') + '调整位置' : '')); }).join('') + more(v.entries.length - 60, '条');
      },
      panel(p) { const v = A.inspect('panel', parse(p.content)); return v ? '<ul class="pn">' + v.controls.slice(0, 40).map(c => '<li><span><b>' + esc(c.label) + '</b>' + (c.hint ? '<small>' + esc(c.hint) + '</small>' : '') + '</span><i class="sw' + (c.default ? ' on' : '') + '" role="img" aria-label="' + (c.default ? '默认开启' : '默认关闭') + '"></i></li>').join('') + '</ul>' + more(v.controls.length - 40, '个开关') + (v.css ? '<p class="dim">同时调整面板的样式。</p>' : '') : ''; },
      quick(p) { const v = A.inspect('quick', parse(p.content)); return v ? '<p class="qr">' + v.qrList.slice(0, 24).map(q => '<span title="' + esc(cutTo(q.message, 200)) + '">' + esc(q.label || '未命名') + '</span>').join('') + '</p>' + more(v.qrList.length - 24, '个') : ''; },
      persona(p) { const v = A.inspect('persona', parse(p.content)); return v ? facts([['名称', v.name], ['称号', v.title || '']]) + '<div class="rd">' + paras(v.description, 3000) + '</div>' : ''; },
      template(p, k, i) { const v = A.inspect('template', parse(p.content)); return v ? facts([['名称', v.name], ['用在', A.types[v.api]]]) + raw({ kind: 'json', content: JSON.stringify(v.settings, null, 2) }, k, i, 500) : ''; },
      sampler(p) { const v = A.inspect('sampler', parse(p.content)), n = { temp: '温度', top_p: 'Top P', top_k: 'Top K', min_p: 'Min P', rep_pen: '重复惩罚', freq_pen: '频率惩罚', presence_pen: '存在惩罚' }; return v ? facts([['名称', v.name], ...Object.entries(n).map(([k, t]) => [t, v.settings[k] ?? ''])]) : ''; },
      kit(p) { const v = heminiSplit.kit(p.content); if (!v) return ''; const names = new Map(workFactory.prompts.map(q => [q.identifier, q.name])), l = Object.entries(v.state.prompts || {}), pick = on => l.filter(([, x]) => !!x === on).map(([id]) => names.get(id)).filter(Boolean), a = pick(true), b = pick(false); return (a.length ? '<h5 class="sub">开启</h5>' + chips(a.slice(0, 40)) : '') + (b.length ? '<h5 class="sub">关闭</h5>' + chips(b.slice(0, 40)) : '') + (!a.length && !b.length ? '<p class="dim">包含 ' + l.length + ' 项开关和参数。</p>' : ''); }
    };
    const SIZE = { world: c => Object.keys(heminiSplit.world(c)?.entries || {}).length + ' 条', regex: c => (heminiSplit.regexes(c)?.length || 0) + ' 条', patch: c => (parse(c)?.entries?.length || 0) + ' 条', panel: c => (parse(c)?.controls?.length || 0) + ' 个开关', quick: c => ((v => (v?.qrList || v?.quickReplySlots || []).length)(parse(c))) + ' 个按钮', card: c => { const v = A.inspect('card', parse(c)); return v ? esc((v.character.data || v.character).name) : ''; } };
    const sizeOf = p => { try { return SIZE[p.kind] ? SIZE[p.kind](p.content) : /^(text|css|script)$/.test(p.kind) ? short(p.content.length) + ' 字' : ''; } catch { return ''; } };
    // 拆好的几样留着，来回重画不重拆
    const kept_ = new WeakMap(), partsOf = (x, b) => { let l = kept_.get(b); if (!l) kept_.set(b, l = x.kind === 'pack' ? heminiWorks.piecesOf(x, b) : [{ kind: x.kind, name: '', content: b.content, i: 0 }]); return l; };
    function one(p, k, i) { let h = ''; try { h = SEE[p.kind]?.(p, k, i) || ''; } catch { } return h || '<p class="dim">无法识别这份内容，请查看原文。</p>' + raw(p, k, i); }
    function show(x, b) {
      const l = partsOf(x, b); if (x.kind !== 'pack') return '<section class="sheet" data-key="look"><header class="sh-hd"><h3>作品内容</h3><small>' + [KINDS[x.kind], sizeOf(l[0])].filter(Boolean).join(' · ') + '</small></header>' + one(l[0], 'c0', 0) + '</section>';
      return '<section class="sheet" data-key="look"><header class="sh-hd"><h3>作品内容</h3><small>共 ' + l.length + ' 项，一起安装</small></header>' + l.map((p, i) => { const k = 'p' + i; return '<div class="part" data-key="part' + i + '" style="--c:' + HUES[A.category(p.kind)] + '">' + fold(k, '<i class="dot2"></i>' + esc(p.name || KINDS[p.kind]), () => one(p, 'c' + i, i), [KINDS[p.kind], sizeOf(p)].filter(Boolean).join(' · ')) + '</div>'; }).join('') + '</section>';
    }
    return { show, one, diff, raw, sizeOf, partsOf, parse, paras, portrait, cutTo, facts, roleOf };
  })();
