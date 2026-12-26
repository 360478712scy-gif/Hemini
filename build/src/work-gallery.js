  // ── 效果截图 ── 草稿里用 upload，存到本机用 file，已发布用 key。作品本体不含这些字段。整段拼在 workshop.js 里
  // 页面上摆的是现做的小图（六张原图一起解码要占上百 MB 内存，手机会直接卡住），点开才读原图
  const gallery = (() => {
    const max = 6, captionMax = 48, bytes = 700 * 1024, HIGH = 720;
    const fileOK = s => typeof s === 'string' && /^hemini-workshop-[\w-]+\.(?:png|jpg|jpeg|webp|avif)$/.test(s), keyOK = s => typeof s === 'string' && /^[0-9a-f]{40}$/.test(s);
    function parse(value, source) {
      const list = [];
      for (const item of (Array.isArray(value) ? value : []).slice(0, max)) {
        const caption = clip(item?.caption, captionMax);
        if (keyOK(item?.key)) list.push({ key: item.key, caption });
        else if (source !== 'cloud' && fileOK(item?.file)) list.push({ file: item.file, caption });
        else if (source === 'draft' && okCover(item?.upload)) list.push({ upload: item.upload, caption });
      }
      return list;
    }
    const src = s => keyOK(s.key) ? heminiCloud.cover(s.key) : fileOK(s.file) ? HOLD + s.file : okCover(s.upload) ? url(s.upload) : '', idOf = s => s.key || s.file || s.upload || '';
    const text = f => new Promise((ok, no) => { const r = new W.FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(Error('图片读取失败。')); r.readAsDataURL(f); });
    // 重新绘制一遍再上传：去掉拍摄地点、角色卡内嵌资料这类附带信息。保持原比例，手机长截图也能放大看
    async function encode(input) {
      const img = new W.Image(); img.src = input;
      try { await img.decode(); } catch { throw Error('图片无法读取，请选用 PNG、JPG 或 WebP。'); }
      const w = img.naturalWidth, h = img.naturalHeight;
      if (!w || !h) throw Error('这张图片没有可供预览的内容。');
      const canvas = D.createElement('canvas');
      let k = Math.min(1, 2560 / w, 4096 / h, Math.sqrt(4200000 / (w * h)));
      for (let i = 0; i < 7; i++, k *= .79) {
        canvas.width = Math.max(1, Math.round(w * k)); canvas.height = Math.max(1, Math.round(h * k));
        const g = canvas.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, canvas.width, canvas.height);
        for (const q of [.93, .81, .7]) {
          let f = await new Promise(ok => canvas.toBlob(ok, 'image/webp', q));
          if (!f || f.type !== 'image/webp') f = await new Promise(ok => canvas.toBlob(ok, 'image/jpeg', q));
          if (f && f.size <= bytes) return text(f);
        }
      }
      throw Error('图片处理失败，请缩小尺寸后重试。');
    }
    async function files(list, current) {
      if (!list.length || list.length + current.length > max) throw Error(current.length >= max ? '最多放 6 张截图。' : '最多放 6 张截图，还可以加 ' + (max - current.length) + ' 张。');
      const result = [...current];
      for (const f of list) {
        if (!/^image\/(?:png|jpeg|webp)$/.test(f.type) || f.size > 20 * 1024 * 1024) throw Error('请选择单张 20 MiB 以内的 PNG、JPG 或 WebP 图片。');
        const handle = W.URL.createObjectURL(f);
        try {
          const upload = await encode(handle);
          if (result.some(s => s.upload === upload)) throw Error('有重复的图片，请去掉后重试。');
          result.push({ upload, caption: '' });
        } finally { W.URL.revokeObjectURL(handle); }
      }
      return result;
    }
    const data = async s => okCover(s.upload) ? s.upload : text(await good200(await W.fetch(src(s))).blob());

    // ── 小图 ── 一张一张做，做好的留着，来回翻页不重做
    const thumbs = new Map(), small = s => { const t = thumbs.get(idOf(s)); return t?.url ? t : null; };
    let queue = Promise.resolve();
    async function reduce(s) {
      const from = src(s), out = { url: from, r: 1.6 }, blob = await good200(await W.fetch(from)).blob();
      try {
        const b = await W.createImageBitmap(blob), k = Math.min(1, HIGH / b.height, 1280 / b.width);
        out.r = b.width / b.height;
        if (k < .8 || blob.size > 220000) {
          const c = D.createElement('canvas'); c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k));
          const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(b, 0, 0, c.width, c.height);
          const f = await new Promise(ok => c.toBlob(ok, 'image/webp', .88)); if (f) out.url = W.URL.createObjectURL(f);
        }
        b.close();
      } catch { const i = new W.Image(); i.src = from; await i.decode(); out.r = i.naturalWidth / i.naturalHeight; }
      return out;
    }
    function make(s) {
      const id = idOf(s), had = thumbs.get(id); if (had) return had.url ? Promise.resolve(had) : had.job;
      const job = queue.then(() => reduce(s)).then(t => { thumbs.set(id, t); return t; });
      thumbs.set(id, { job }); queue = job.catch(() => { thumbs.delete(id); }); return job;
    }
    cleanupFns.push(() => { eye?.disconnect(); eye = null; for (const t of thumbs.values()) if (/^blob:/.test(t.url || '')) W.URL.revokeObjectURL(t.url); thumbs.clear(); });

    // ── 一排截图 ── 高度统一，宽度跟着图走：横图、竖图、手机长截图放在一起都不裁、不留黑边。太长太扁的收一收，点开是完整的
    const ratio = r => Math.max(.46, Math.min(2.1, r || 1.6)).toFixed(4);
    const cell = (s, i) => { const t = small(s); return act('shot-open|' + i, t ? '<img src="' + esc(t.url) + '" alt="' + esc(s.caption || '截图 ' + (i + 1)) + '" draggable="false" decoding="async">' : '<i class="sh-wait"></i>', 'shot', ' data-shot="' + i + '" style="--r:' + ratio(t?.r) + '" aria-label="放大第 ' + (i + 1) + ' 张截图' + (s.caption ? '，' + esc(s.caption) : '') + '"'); };
    const show = (l = []) => !l.length ? '' : '<section class="shots" data-key="gallery"><header class="sec-hd"><h3>效果截图</h3><small>' + l.length + ' 张</small>' + (l.length > 1 ? '<span class="turns" data-turns="reel">' + act('reel|-1', ico('back'), 'nudge', ' aria-label="向前"') + act('reel|1', ico('next'), 'nudge', ' aria-label="向后"') + '</span>' : '') + '</header>' +
      '<div class="reel" data-key="reel">' + l.map((s, i) => '<figure data-key="sh-' + i + '">' + cell(s, i) + (s.caption ? '<figcaption>' + esc(s.caption) + '</figcaption>' : '') + '</figure>').join('') + '</div></section>';
    function edit(d) {
      const l = d.shots || [], tool = (i, op, icon, label, off) => act('shot-' + op + '|' + i, ico(icon), 'sh-t', ' aria-label="第 ' + (i + 1) + ' 张' + label + '" title="' + label + '"' + (off ? ' disabled' : ''));
      return '<div class="reel edit" data-key="shots">' + l.map((s, i) => '<figure data-key="se-' + i + '">' + cell(s, i) + '<div class="sh-bar">' + tool(i, 'up', 'back', '前移', !i) + tool(i, 'down', 'next', '后移', i === l.length - 1) + tool(i, 'remove', 'bin', '移除') + '</div><input maxlength="' + captionMax + '" data-caption="' + i + '" value="' + esc(s.caption) + '" aria-label="第 ' + (i + 1) + ' 张截图的说明" placeholder="添加说明"></figure>').join('') +
        (l.length < max ? act('shot-add', ico('plus') + '<b>添加截图</b><small>' + (l.length ? l.length + ' / ' + max : '最多 ' + max + ' 张') + '</small>', 'sh-add', ' data-shots=""') : '') + '</div>';
    }
    // 还没有小图的，滑到附近才做
    let eye = null;
    async function paint(el, s, current) {
      let t; try { t = await make(s); } catch { if (current() && !el.querySelector('img')) el.innerHTML = '<span class="sh-bad">图片加载失败</span>'; return; }
      if (!current()) return;
      const im = D.createElement('img'); im.alt = s.caption || ''; im.draggable = false; im.decoding = 'async'; im.src = t.url; await im.decode().catch(() => { });
      if (!current()) return; el.style.setProperty('--r', ratio(t.r)); if (el.querySelector('img')) return; el.replaceChildren(im);
      if (!heminiFx.calm()) im.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' }); el.closest('.reel')?.dispatchEvent(new W.Event('scroll'));
    }
    function hydrate(root, list = []) {
      eye?.disconnect(); eye = null; const wait = [...root.querySelectorAll('[data-shot]')].filter(c => !c.querySelector('img')); if (!wait.length) return;
      // 删图和排序会复用同一位置的节点，旧观察器和未完成的解码都不能写入新一轮。
      const watcher = new W.IntersectionObserver(es => {
        if (eye !== watcher) return;
        for (const { target: el, isIntersecting } of es) if (isIntersecting) {
          watcher.unobserve(el);
          const index = +el.dataset.shot, s = list[index]; if (!s) continue;
          const id = idOf(s);
          paint(el, s, () => eye === watcher && el.isConnected && +el.dataset.shot === index && list[index] && idOf(list[index]) === id);
        }
      }, { rootMargin: '300px' });
      eye = watcher; wait.forEach(c => watcher.observe(c));
    }

    // ── 看大图 ── 从那张小图的位置放大出来，关掉时缩回去。点一下放大，滚轮或两指缩放，按住拖动；左右划换一张，上下划关掉
    function viewer(home) {
      const box = D.createElement('div'); box.className = 'lens'; box.hidden = true; box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', '效果截图'); home.append(box);
      const go = (k, icon, label, cls) => '<button type="button" class="' + cls + '" data-ln="' + k + '" aria-label="' + label + '">' + icon + '</button>', one = '<div class="ln-cell"><img alt="" draggable="false"></div>';
      box.innerHTML = '<div class="ln-bg"></div><div class="ln-track">' + one.repeat(3) + '</div><span class="ln-n" aria-live="polite"></span>' + go('close', '', '关闭', 'x ln-x') + go('prev', ico('back'), '上一张', 'ln-go') + go('next', ico('next'), '下一张', 'ln-go nx') + '<footer class="ln-ft"><p></p><div class="ln-row" role="tablist" aria-label="全部截图"></div></footer>';
      const $ = s => box.querySelector(s), track = $('.ln-track'), cells = [...box.querySelectorAll('.ln-cell')], bg = $('.ln-bg'), num = $('.ln-n'), cap = $('.ln-ft p'), row = $('.ln-row'), trim = [...box.querySelectorAll('.ln-go,.ln-ft,.ln-n,.ln-x')];
      let l = [], i = 0, origin = null, size = [], z = 1, x = 0, y = 0, slide = 0, busy = false, raf = 0, on = false;
      const at = k => ((k % l.length) + l.length) % l.length, img = () => cells[1].firstChild, EASE = 'cubic-bezier(.22,1,.36,1)';
      const room = () => { const w = W.innerWidth, h = W.innerHeight, low = h < 480, side = w > 760 ? 84 : 10, top = low ? 10 : 62; return { w, h, y: top, bw: w - side * 2, bh: h - top - (low ? 10 : l.length > 1 ? 122 : 62) }; };
      // 一般的图完整放进屏幕；手机长截图按宽度放，从顶上往下看
      function base(k) {
        const r = room(), s = size[k] || { w: 1600, h: 1000 }, long = s.w / s.h < .42 && r.h > 480, f = long ? Math.min(1, Math.min(r.bw, 560) / s.w) : Math.min(r.bw / s.w, r.bh / s.h, 2), w = s.w * f, h = s.h * f;
        return { w, h, long, left: (r.w - w) / 2, top: long ? r.y : r.y + (r.bh - h) / 2 };
      }
      const lay = (c, k) => { const b = base(k), s = c.firstChild.style; s.width = b.w.toFixed(1) + 'px'; s.height = b.h.toFixed(1) + 'px'; s.left = b.left.toFixed(1) + 'px'; s.top = b.top.toFixed(1) + 'px'; };
      function limit() {
        const b = base(i), r = room(), w = b.w * z, h = b.h * z, mx = Math.max(0, (w - r.w) / 2 + 30), cy = b.top + b.h / 2, up = r.h - 24 - (cy + h / 2), dn = r.y - (cy - h / 2);
        x = w <= r.w ? 0 : Math.max(-mx, Math.min(mx, x)); y = h <= r.bh + 1 ? 0 : Math.max(Math.min(up, 0), Math.min(Math.max(dn, 0), y));
      }
      const put = () => { raf = 0; img().style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0) scale(' + z.toFixed(4) + ')'; track.style.transform = slide ? 'translate3d(' + slide.toFixed(1) + 'px,0,0)' : ''; box.toggleAttribute('data-zoom', z > 1.01); }, soon = () => { raf ||= W.requestAnimationFrame(put); };
      const glide = () => { const im = img(); if (!heminiFx.calm()) { im.style.transition = 'transform .24s ' + EASE; setTimeout(() => { im.style.transition = ''; }, 260); } put(); };
      function fill(c, k) {
        const im = c.firstChild; im.style.transform = im.style.transition = ''; c.hidden = l.length < 2 && c !== cells[1]; if (c.hidden) { im.removeAttribute('src'); return; }
        const s = l[k], t = small(s), full = src(s), mark = String(k); size[k] ||= t ? { w: t.r * 1600, h: 1600 } : null; im.alt = s.caption || '截图 ' + (k + 1);
        if (im.dataset.k !== mark) { im.dataset.k = mark; im.src = t?.url || full; } lay(c, k); if (size[k]?.real) { im.src = full; return; }
        const big = new W.Image(); big.src = full; big.decode().then(() => { if (!on || l[k] !== s) return; size[k] = { w: big.naturalWidth, h: big.naturalHeight, real: true }; const now = cells.find(q => q.firstChild.dataset.k === mark); if (!now) return; now.firstChild.src = full; lay(now, k); if (now === cells[1]) { limit(); soon(); } }, () => { });
      }
      function draw() {
        z = 1; x = y = slide = 0; [i - 1, i, i + 1].forEach((k, c) => { delete cells[c].firstChild.dataset.k; fill(cells[c], at(k)); }); num.textContent = l.length > 1 ? (i + 1) + ' / ' + l.length : ''; cap.textContent = l[i].caption || '';
        [...row.children].forEach((b, k) => b.setAttribute('aria-selected', String(k === i))); row.children[i]?.scrollIntoView({ block: 'nearest', inline: 'center' }); put();
      }
      function step(d) {
        if (busy || l.length < 2) return; const from = slide, to = -d * (W.innerWidth + 40), end = () => { busy = false; if (!on) return; i = at(i + d); draw(); }; heminiSound.play('move', .4); if (heminiFx.calm()) return end();
        busy = true; track.animate([{ transform: 'translate3d(' + from + 'px,0,0)' }, { transform: 'translate3d(' + to + 'px,0,0)' }], { duration: 300, easing: EASE }).finished.then(end, end);
      }
      function zoom(to, cx = W.innerWidth / 2, cy = W.innerHeight / 2, smooth = true) {
        const b = base(i), k = Math.max(1, Math.min(6, to)), f = k / z; x += (cx - b.left - b.w / 2 - x) * (1 - f); y += (cy - b.top - b.h / 2 - y) * (1 - f); z = k; if (z <= 1.01) { z = 1; x = 0; if (!b.long) y = 0; } limit(); smooth ? glide() : soon();
      }
      const spot = () => { const r = origin?.isConnected ? origin.getBoundingClientRect() : null; return r && r.width > 9 && r.bottom > 0 && r.top < W.innerHeight && r.right > 0 && r.left < W.innerWidth ? r : null; };
      function fly(back) {
        const r = spot(), b = base(i), o = { duration: back ? 260 : 340, easing: EASE, fill: back ? 'both' : 'none' }, fade = back ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 1 }];
        if (heminiFx.calm() || !r) return box.animate(fade, { ...o, duration: 160 }).finished;
        const k = Math.max(r.width / b.w, r.height / b.h), A = { transform: 'translate3d(' + (r.left + r.width / 2 - b.left - b.w / 2).toFixed(1) + 'px,' + (r.top + r.height / 2 - b.top - b.h / 2 + (b.long ? (b.h * k - r.height) / 2 : 0)).toFixed(1) + 'px,0) scale(' + k.toFixed(4) + ')', opacity: back ? .2 : 1 }, B = { transform: 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0) scale(' + z.toFixed(4) + ')', opacity: 1 };
        bg.animate(fade, o); for (const e of trim) e.animate(fade, { ...o, delay: back ? 0 : 120, fill: 'both' }); return img().animate(back ? [B, A] : [A, B], o).finished;
      }
      function close() {
        if (!on) return; on = false; heminiSound.play('undo', .4); origin = home.querySelector('.in:not([hidden]) [data-shot="' + i + '"]') || origin;
        fly(true).catch(() => { }).then(() => { box.hidden = true; for (const e of [box, bg, track, img(), ...trim]) e.getAnimations().forEach(a => a.cancel()); bg.style.opacity = ''; for (const c of cells) { c.firstChild.removeAttribute('src'); delete c.firstChild.dataset.k; } size = []; l = []; if (origin?.isConnected) origin.focus({ preventScroll: true }); });
      }
      box.addEventListener('click', e => { e.stopPropagation(); const k = e.target.closest('[data-ln]')?.dataset.ln; if (!k || !on) return; if (k === 'close') close(); else if (k === 'prev' || k === 'next') step(k === 'next' ? 1 : -1); else if (+k !== i && !busy) { i = +k; draw(); } });
      // 一根手指（或鼠标）管拖动，两根管缩放
      const pts = new Map(); let hold = null, tap = 0;
      track.addEventListener('pointerdown', e => {
        if (e.button || busy || !on) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); track.setPointerCapture?.(e.pointerId); const [a, b] = [...pts.values()], pic = e.target.nodeName === 'IMG';
        hold = b ? { two: true, d: Math.hypot(a.x - b.x, a.y - b.y), z } : { px: e.clientX, py: e.clientY, x, y, t: e.timeStamp, way: '', pic }; img().style.transition = '';
      });
      track.addEventListener('pointermove', e => {
        const p = pts.get(e.pointerId); if (!p || !hold) return; p.x = e.clientX; p.y = e.clientY;
        if (hold.two) { const [a, b] = [...pts.values()]; if (b) zoom(hold.z * Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, hold.d), (a.x + b.x) / 2, (a.y + b.y) / 2, false); return; }
        const dx = e.clientX - hold.px, dy = e.clientY - hold.py;
        if (!hold.way) { if (Math.hypot(dx, dy) < 6) return; hold.way = z > 1.01 ? 'pan' : Math.abs(dx) > Math.abs(dy) ? l.length > 1 ? 'turn' : 'none' : base(i).long ? 'pan' : 'shut'; box.setAttribute('data-grab', ''); }
        if (hold.way === 'pan') { x = hold.x + dx; y = hold.y + dy; limit(); } else if (hold.way === 'turn') slide = dx; else if (hold.way === 'shut') { y = dy; bg.style.opacity = Math.max(.35, 1 - Math.abs(dy) / 500); } soon();
      });
      const up = e => {
        if (!pts.delete(e.pointerId)) return; box.removeAttribute('data-grab'); const s = hold; hold = null; if (!s || !on) return; if (s.two) return pts.clear();
        const dx = e.clientX - s.px, dy = e.clientY - s.py, quick = e.timeStamp - s.t < 260;
        if (!s.way) { if (e.type !== 'pointerup') return; if (!s.pic) return close(); if (e.pointerType === 'touch') { if (e.timeStamp - tap < 320) { tap = 0; zoom(z > 1.01 ? 1 : 2.4, e.clientX, e.clientY); } else tap = e.timeStamp; return; } return zoom(z > 1.01 ? 1 : Math.max(1.8, Math.min(4, (size[i]?.w || 0) / base(i).w)), e.clientX, e.clientY); }
        if (s.way === 'turn') { if (Math.abs(dx) > W.innerWidth * .22 || quick && Math.abs(dx) > 40) return step(dx < 0 ? 1 : -1); const from = slide; slide = 0; put(); if (!heminiFx.calm()) track.animate([{ transform: 'translate3d(' + from + 'px,0,0)' }, { transform: 'none' }], { duration: 220, easing: EASE }); }
        if (s.way === 'shut') { if (Math.abs(dy) > 110 || quick && Math.abs(dy) > 50) return close(); bg.style.opacity = ''; y = 0; glide(); }
      }; track.addEventListener('pointerup', up); track.addEventListener('pointercancel', up);
      box.addEventListener('wheel', e => { e.preventDefault(); if (!on) return; if (!e.ctrlKey && (base(i).long || z > 1.01 && e.deltaMode === 0 && Math.abs(e.deltaY) < 40)) { x -= e.deltaX; y -= e.deltaY; limit(); return soon(); } zoom(z * Math.exp(-e.deltaY * (e.ctrlKey ? .012 : .0028)), e.clientX, e.clientY, false); }, { passive: false });
      const fit = () => { if (!on) return; [i - 1, i, i + 1].forEach((k, c) => { if (!cells[c].hidden) lay(cells[c], at(k)); }); limit(); put(); }; W.addEventListener('resize', fit);
      return {
        stop() { W.removeEventListener('resize', fit); }, get live() { return on; },
        open(list, index, from) {
          if (!list?.[index] || on) return; on = true; l = list; i = index; origin = from; size = []; row.hidden = l.length < 2; box.toggleAttribute('data-one', l.length < 2);
          row.innerHTML = l.map((s, k) => '<button type="button" role="tab" data-ln="' + k + '" aria-label="第 ' + (k + 1) + ' 张">' + (small(s) ? '<img src="' + esc(small(s).url) + '" alt="" draggable="false">' : '') + '</button>').join('');
          box.hidden = false; draw(); heminiSound.play('window', .5); fly(false).catch(() => { }); $('.ln-x').focus({ preventScroll: true });
        },
        keys(e) {
          if (!on) return false; const k = { ArrowLeft: () => step(-1), ArrowRight: () => step(1), ArrowUp: () => { y += 90; limit(); glide(); }, ArrowDown: () => { y -= 90; limit(); glide(); }, Escape: close, '+': () => zoom(z * 1.5), '=': () => zoom(z * 1.5), '-': () => zoom(z / 1.5), 0: () => zoom(1) }[e.key];
          if (k) { e.preventDefault(); k(); } if (e.key === 'Tab') { e.preventDefault(); const b = [...box.querySelectorAll('button')].filter(q => q.getClientRects().length), n = b.indexOf(box.getRootNode().activeElement); b[(n + (e.shiftKey ? -1 : 1) + b.length) % b.length]?.focus(); } return true;
        }
      };
    }
    return { max, parse, files, encode, data, edit, show, viewer, src, hydrate };
  })();
