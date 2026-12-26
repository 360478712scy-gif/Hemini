  // ── 盒子 ── 每件作品是一只有厚度的包装盒：正面是封面，上沿一条分类色带，书脊写名字，背面写说明。整段拼在 workshop.js 里
  // 没有封面的作品，按名字和分类的颜色画一张。字的大小和位置都是算出来的，长名字、英文名也不会叠在一起
  const autoCover = (() => {
    const FONT = 'PingFang SC,HarmonyOS Sans SC,MiSans,Microsoft YaHei,Noto Sans CJK SC,Noto Sans SC,sans-serif', cache = new Map();
    const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), mix = (a, b, k) => '#' + hex(a).map((v, i) => Math.round(v + (hex(b)[i] - v) * k).toString(16).padStart(2, '0')).join('');
    const seedOf = s => { let h = 7; for (const c of s) h = (h * 33 + c.codePointAt(0)) % 9973; return h; };
    const wide = c => /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]/.test(c) ? 1 : /[A-Z0-9MW@]/.test(c) ? .66 : /[ il.,'|:;!-]/.test(c) ? .32 : .54, span = t => [...t].reduce((n, c) => n + wide(c), 0);
    // 拆成一个个不能再断的小段：中文一字一段，英文和数字整个词一段
    const words = t => t.match(/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]|[^\s\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]+|\s+/g) || ['未命名'];
    function wrap(t, size, width) {
      const out = []; let row = '';
      for (let w of words(t)) {
        // 长词按完整码点折行，防止把表情的两个 UTF-16 单元分到两行。
        while (span(w) * size > width) {
          const chars = [...w]; if (chars.length < 2) break;
          let n = chars.length - 1;
          while (n > 1 && span(row + chars.slice(0, n).join('')) * size > width) n--;
          const part = chars.slice(0, n).join('');
          if (span(row + part) * size > width && row) { out.push(row); row = ''; continue; }
          out.push(row + part); row = ''; w = w.slice(part.length);
        }
        if (row && span(row + w) * size > width) { out.push(row.trimEnd()); row = w.trimStart(); } else row += w;
      }
      if (row.trim()) out.push(row.trimEnd()); return out.length ? out : ['未命名'];
    }
    // 从大到小试，放得进这块地方就用这个字号。末行只剩一个字时再缩一点，免得孤零零的
    function fit(t, w, h, max, min = 15, lead = 1.16) { for (let s = max; s >= min; s -= 2) { const l = wrap(t, s, w); if (l.length * s * lead <= h && !(l.length > 1 && [...l.at(-1)].length === 1 && [...t].length > 2 && s > max * .55)) return { s, l, lead }; } const l = wrap(t, min, w); return { s: min, l: l.slice(0, Math.max(1, Math.floor(h / (min * lead)))), lead }; }
    const line = (t, x, y, s, fill, more = '') => '<text x="' + x + '" y="' + y.toFixed(1) + '" font-size="' + s + '" fill="' + fill + '"' + more + '>' + esc(t) + '</text>';
    const block = (f, x, y, fill, more = '') => f.l.map((t, i) => line(t, x, y + f.s * .88 + i * f.s * f.lead, f.s, fill, more)).join(''), tall = f => f.l.length * f.s * f.lead;
    const by = (a, x, y, fill, more = '') => line(a, x, y, 15, fill, ' font-weight="500" letter-spacing="1"' + more);
    // 等高线：和这家店的货架是同一种起伏
    const ridges = (n, from, gap, seed, color, w = 1.6) => Array.from({ length: n }, (_, i) => { const y = from + i * gap, p = [[0, 0]]; for (let x = 0; x <= 300; x += 50) p.push([x, y + Math.sin(x / 62 + seed + i * .32) * (16 - i * .8) + Math.cos(x / 34 + seed * 1.7) * 6]); p.shift(); let d = 'M' + p[0][0] + ' ' + p[0][1].toFixed(1); for (let j = 1; j < p.length; j++) { const [a, b] = [p[j - 1], p[j]], m = (a[0] + b[0]) / 2; d += 'C' + m + ' ' + a[1].toFixed(1) + ' ' + m + ' ' + b[1].toFixed(1) + ' ' + b[0] + ' ' + b[1].toFixed(1); } return '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="' + w + '" opacity="' + (1 - i / n * .7).toFixed(2) + '"/>'; }).join('');
    const PAPER = '#f2ede1', INK = '#15191e', STYLE = [
      // 大字压在等高线上
      (t, a, c, k) => { const f = fit(t, 244, 210, 104); return '<rect width="300" height="400" fill="' + c + '"/><rect y="250" width="300" height="150" fill="' + mix(c, INK, .34) + '"/>' + ridges(9, 262, 15, k, mix(c, '#ffffff', .46)) + block(f, 28, 34, '#ffffff', ' font-weight="800"') + by(a, 28, 372, '#ffffff', ' opacity=".86"'); },
      // 米色纸，一轮圆日
      (t, a, c, k) => { const f = fit(t, 236, 150, 72), y = 356 - tall(f) - 34; return '<rect width="300" height="400" fill="' + PAPER + '"/><circle cx="' + (110 + k % 7 * 14) + '" cy="136" r="92" fill="' + c + '"/><path d="M0 ' + (y - 22) + 'H300" stroke="' + mix(PAPER, INK, .24) + '" stroke-width="1.4"/>' + block(f, 32, y, INK, ' font-weight="760"') + by(a, 32, 372, mix(INK, PAPER, .3)); },
      // 竖排签条
      (t, a, c, k) => { const l = [...t.replace(/\s+/g, '')], latin = l.some(x => wide(x) < 1), rows = latin ? 0 : l.length <= 7 ? l.length : Math.ceil(l.length / Math.ceil(l.length / 7)); if (!rows) return STYLE[0](t, a, c, k); const cols = Math.ceil(l.length / rows), s = Math.min(58, 296 / rows / 1.1, 108 / cols), W0 = cols * s * 1.16 + 34, x0 = 300 - 30 - W0; return '<rect width="300" height="400" fill="' + mix(c, INK, .16) + '"/>' + Array.from({ length: 12 }, (_, i) => '<path d="M' + (-40 + i * 34) + ' 400L' + (60 + i * 34) + ' 0" stroke="' + mix(c, '#ffffff', .2) + '" stroke-width="1.2" opacity=".55"/>').join('') + '<rect x="' + x0 + '" y="0" width="' + W0 + '" height="' + (rows * s * 1.1 + 62) + '" fill="' + PAPER + '"/>' + l.map((ch, i) => line(ch, (x0 + W0 - 17 - s - Math.floor(i / rows) * s * 1.16).toFixed(1), 34 + s * .88 + (i % rows) * s * 1.1, s, INK, ' font-weight="760"')).join('') + by(a, 28, 372, '#ffffff', ' opacity=".86"'); },
      // 上下两截，字骑在分界线上
      (t, a, c, k) => { const f = fit(t, 244, 180, 88), y = 200 - tall(f) / 2, up = mix(c, '#ffffff', .1), id = 'k' + k; return '<defs><clipPath id="' + id + 'a"><rect width="300" height="200"/></clipPath><clipPath id="' + id + 'b"><rect y="200" width="300" height="200"/></clipPath></defs><rect width="300" height="400" fill="' + PAPER + '"/><rect width="300" height="200" fill="' + up + '"/><g clip-path="url(#' + id + 'a)">' + block(f, 28, y, '#ffffff', ' font-weight="800"') + '</g><g clip-path="url(#' + id + 'b)">' + block(f, 28, y, mix(c, INK, .3), ' font-weight="800"') + '</g><path d="M0 200H300" stroke="' + INK + '" stroke-width="1.6"/>' + by(a, 28, 372, mix(INK, PAPER, .25)); },
      // 深色底，一组同心圆
      (t, a, c, k) => { const f = fit(t, 244, 132, 60), cx = 60 + k % 5 * 45; return '<rect width="300" height="400" fill="' + INK + '"/>' + Array.from({ length: 9 }, (_, i) => '<circle cx="' + cx + '" cy="298" r="' + (26 + i * 25) + '" fill="none" stroke="' + mix(c, '#ffffff', .22) + '" stroke-width="' + (i % 3 ? 1.4 : 5) + '" opacity="' + (1 - i * .085).toFixed(2) + '"/>').join('') + '<circle cx="' + cx + '" cy="298" r="13" fill="' + mix(c, '#ffffff', .4) + '"/><rect width="300" height="' + (tall(f) + 62).toFixed(0) + '" fill="' + INK + '"/>' + block(f, 28, 34, '#ffffff', ' font-weight="760"') + by(a, 28, 372, '#ffffff', ' opacity=".8"'); },
      // 整面分类色，头一个字放到最大
      (t, a, c, k) => { const l = [...t], big = l[0], rest = l.slice(1).join('').trim(), f = rest ? fit(rest, 244, 74, 40, 14) : { l: [], s: 0, lead: 1 }, s = wide(big) === 1 ? 250 : 300; return '<rect width="300" height="400" fill="' + c + '"/><rect width="300" height="400" fill="' + INK + '" opacity=".10"/>' + line(big, 150, 238, s, '#ffffff', ' font-weight="800" text-anchor="middle"') + block(f, 28, 268, '#ffffff', ' font-weight="700"') + by(a, 28, 372, '#ffffff', ' opacity=".86"'); }
    ];
    return (name, author, cat, style) => {
      const t = String(name || '').replace(/[\uD800-\uDFFF]/gu, '').trim() || '未命名', k = Math.abs(style | 0) % STYLE.length, key = [t, author, cat, k].join('\n'); if (cache.has(key)) return cache.get(key); if (cache.size > 400) cache.clear();
      const u = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 400" width="300" height="400" font-family="' + FONT + '">' + STYLE[k](t, clip(author || '', 12), HUES[cat] || HUES[1], seedOf(t)) + '</svg>'); cache.set(key, u); return u;
    };
  })();
  const COVERS = 6, autoSrc = (x, k = x.art) => autoCover(x.name, x.author, x.cat, k), auto = (x, k) => '<img src="' + autoSrc(x, k) + '" alt="" draggable="false" decoding="async">';
  const urls = new Map(), url = s => { if (!s) return ''; let u = urls.get(s); if (!u) try { const [h, d] = s.split(','), raw = W.atob(d), b = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) b[i] = raw.charCodeAt(i); u = W.URL.createObjectURL(new W.Blob([b], { type: h.slice(5, h.indexOf(';')) })); urls.set(s, u); } catch { u = s; } return u; };
  // 草稿里的图用完就放掉，不一直占着内存
  const freeUrls = () => { for (const u of urls.values()) if (/^blob:/.test(u)) try { W.URL.revokeObjectURL(u); } catch { } urls.clear(); }; cleanupFns.push(freeUrls);
  const coverSrc = x => okCover(x.upload) ? url(x.upload) : x.cover ? HOLD + x.cover : x.pic || '';
  const pic = x => { const s = coverSrc(x); return s ? '<img src="' + esc(s) + '" alt="" draggable="false" decoding="async" loading="lazy"' + (x.veil ? ' class="veil"' : '') + ' data-for="' + esc(x.id || '') + '">' : auto(x); };
  const band = x => '<em>' + ico('c' + x.cat) + CATS[x.cat] + '</em>';
  const box = (x, back, sticker = '') => '<span class="box" style="--c:' + HUES[x.cat] + '"><span class="b3"><span class="b-f">' + pic(x) + band(x) + '</span><span class="b-l"><b>' + esc(x.name) + '</b></span><span class="b-r"></span><span class="b-t"></span>' +
    (back ? '<span class="b-k">' + band(x) + '<b>' + esc(x.name) + '</b><p>' + esc(x.about || x.desc || '') + '</p>' + (x.parts?.length ? '<ul>' + x.parts.map(p => '<li>' + esc(p) + '</li>').join('') + '</ul>' : '') + '<small>' + esc(x.author) + (x.version ? '<i>v' + esc(x.version) + '</i>' : '') + '</small></span>' : '') + sticker + '</span></span>';
  // 小图只要一张正面：列表、排行、分类里用，不带侧面
  const flat = x => '<span class="flat" style="--c:' + HUES[x.cat] + '">' + pic(x) + '</span>';
  // 台上的光圈：按盒子的透视算出每一点落在哪儿，再直接画线，斜着看也没有锯齿。后半圈垫在盒子底下，前半圈在它前面
  const rimOf = side => '<svg class="rim ' + side + '" aria-hidden="true"><path/><path class="in"/><path class="deg"/></svg>', plate = '<i class="base"></i>';
  const podium3 = (x, label) => '<div class="spin" data-key="spin" data-spin tabindex="0" role="img" aria-label="' + esc(label) + '">' + rimOf('bk') + '<div class="tilt">' + plate + box(x, 1) + '</div>' + rimOf('fr') + '</div>';
  function drawRim(el, tilt = 7) {
    const bw = el.querySelector('.box')?.offsetWidth, w = el.clientWidth, h = el.clientHeight; if (!bw || !w) return; const FAR = 1500, oy = bw * 1.5613, ey = h * .42, a = tilt * Math.PI / 180, sin = Math.sin(a), cos = Math.cos(a);
    const at = (r, t) => { const X = r * bw * Math.cos(t), z = r * bw * Math.sin(t) - bw * .085, k = FAR / (FAR - z * cos); return (w / 2 + X * k).toFixed(2) + ' ' + (ey + (oy + z * sin - ey) * k).toFixed(2); }, arc = (r, from) => { let d = 'M' + at(r, from); for (let i = 1; i <= 40; i++) d += 'L' + at(r, from + Math.PI * i / 40); return d; };
    for (const [cls, from] of [['bk', Math.PI], ['fr', 0]]) { const p = el.querySelectorAll('.rim.' + cls + ' path'); if (p.length < 3) continue; p[0].setAttribute('d', arc(.72, from)); p[1].setAttribute('d', arc(.615, from)); let d = ''; for (let i = 0; i < 18; i++) { const t = from + Math.PI * (i + .5) / 18; d += 'M' + at(.645, t) + 'L' + at(.688, t); } p[2].setAttribute('d', d); }
  }

  // ── 首页的展台 ── 七件立在一圈光盘上，转到正前方的那件写在左边
  const wrapN = (d, n) => { d = ((d % n) + n) % n; return d > n / 2 ? d - n : d; };
  function stand(el, l, { covers, calm, chosen, opened }) {
    const n = l.length; let a = ui.spin, to = a, v = 0, raf = 0, last = 0, open = 1, held = null, dead = false;
    el.innerHTML = '<div class="ring"><i class="dial"></i><i class="dial b"><svg viewBox="-100 -100 200 200" preserveAspectRatio="none" aria-hidden="true"><circle r="97" pathLength="360"/><circle r="95.6" pathLength="360" class="long"/></svg></i>' + l.map((x, i) => '<button type="button" class="hold" data-i="' + i + '" tabindex="-1" aria-label="' + esc(x.name) + '">' + covers[i] + '</button>').join('') + '</div><div class="ticks"' + (n < 2 ? ' hidden' : '') + '>' + l.map((x, i) => '<button type="button" data-i="' + i + '" aria-label="第 ' + (i + 1) + ' 件，' + esc(x.name) + '"></button>').join('') + '</div>';
    const holds = [...el.querySelectorAll('.hold')], ticks = [...el.querySelectorAll('.ticks button')], face = el.querySelector('.dial.b svg');
    let bw = 0; const place = () => {
      bw ||= holds[0]?.offsetWidth || 240; const X = bw * 2.3 * open, Z = bw * 2.6;
      holds.forEach((h, i) => { const d = wrapN(i - a, n), th = d * .489, x = Math.sin(th) * X, z = (Math.cos(th) - 1) * Z - (1 - open) * 500, near = Math.max(0, 1 - Math.abs(d)); h.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + ((1 - open) * 60).toFixed(1) + 'px,' + z.toFixed(1) + 'px) rotateY(' + (th * 35.5).toFixed(2) + 'deg)'; h.style.setProperty('--far', Math.min(1, Math.abs(d) / 3).toFixed(3)); h.toggleAttribute('data-on', near > .5); h.style.opacity = Math.min(1, open * 1.6 - Math.abs(d) * .12 * (open < 1 ? 1 : 0)).toFixed(2); });
      face.style.transform = 'rotate(' + (-a * 28).toFixed(2) + 'deg)'; const on = ((Math.round(a) % n) + n) % n; ticks.forEach((t, i) => t.setAttribute('aria-pressed', String(i === on)));
    };
    const tick = ts => { raf = 0; if (dead) return; const dt = Math.min(.04, (ts - (last || ts - 16)) / 1000); last = ts; if (held) return place(); v += ((to - a) * 118 - v * 17) * dt; a += v * dt; if (Math.abs(to - a) < .0006 && Math.abs(v) < .004) { a = to; v = 0; last = 0; } else raf = W.requestAnimationFrame(tick); place(); };
    const go = () => { if (calm()) { a = to; place(); } else raf ||= W.requestAnimationFrame(tick); }, tell = () => { const i = ((Math.round(to) % n) + n) % n; if (i !== ui.spin) { ui.spin = i; chosen(l[i], i); } };
    const spin = i => { const d = wrapN(i - to, n); if (!d) return false; to += d; heminiSound.play('move', .5); tell(); go(); return true; };
    el.onpointerdown = e => { if (e.button) return; held = { x: e.clientX, a, t: e.timeStamp, id: e.pointerId, far: 0, v: 0 }; };
    el.onpointermove = e => { if (!held || held.id !== e.pointerId) return; const dx = e.clientX - held.x; if (Math.abs(dx) > 5 && !held.far) { held.far = 1; el.setPointerCapture?.(e.pointerId); el.setAttribute('data-grab', ''); } if (!held.far) return; const next = held.a - dx / 230; held.v = held.v * .6 + (next - a) / Math.max(1, e.timeStamp - held.t) * 400; held.t = e.timeStamp; const was = Math.round(a); a = next; if (Math.round(a) !== was) heminiSound.play('step', .5); place(); };
    const drop = e => { if (!held || held.id !== e.pointerId) return; const h = held; held = null; el.removeAttribute('data-grab'); if (!h.far) return; el.dataset.dragged = '1'; setTimeout(() => delete el.dataset.dragged, 0); v = h.v; to = Math.round(a + h.v * .28); last = 0; tell(); go(); }; el.onpointerup = drop; el.onpointercancel = drop;
    el.onclick = e => { if (el.dataset.dragged) return e.stopPropagation(); const b = e.target.closest('[data-i]'); if (b && !spin(+b.dataset.i) && b.classList.contains('hold')) { e.stopPropagation(); opened(l[+b.dataset.i], b); } };
    return { el, list: l, covers, place() { bw = 0; place(); }, step: d => spin((((ui.spin + d) % n) + n) % n), now: () => holds[ui.spin],
      unfold() { if (calm()) return; open = 0; a = to - 2.2; v = 0; const t0 = W.performance.now(), f = t => { if (dead) return; const k = Math.min(1, Math.max(0, (t - t0) / 900)); open = 1 - Math.pow(1 - k, 3); place(); if (k < 1) W.requestAnimationFrame(f); }; f(t0); go(); }, stop() { dead = true; W.cancelAnimationFrame(raf); } };
  }
  // 详情和发布页里的那只：拿在手里转着看
  function pivot(el, calm) {
    const b3 = () => el.querySelector('.b3'), tilt = () => el.querySelector('.tilt'); let y = -24, x = 7, ty = y, v = 0, raf = 0, held = null, dead = false; const place = () => { const b = b3(), t = tilt(); if (b) { b.style.transform = 'rotateY(' + y.toFixed(2) + 'deg)'; el.toggleAttribute('data-back', Math.cos(y * Math.PI / 180) < .06); } if (t) t.style.transform = 'rotateX(' + (-x).toFixed(2) + 'deg)'; drawRim(el, x); };
    const tick = () => { raf = 0; if (dead || held) return; if (Math.abs(v) > .05) { y += v; v *= .945; ty = y; } else { v = 0; y += (ty - y) * .13; x += (7 - x) * .10; } place(); if (v || Math.abs(ty - y) > .05 || Math.abs(x - 7) > .05) raf = W.requestAnimationFrame(tick); }, go = () => { if (calm()) { y = ty; place(); } else raf ||= W.requestAnimationFrame(tick); };
    el.onpointerdown = e => { if (e.button) return; held = { x: e.clientX, y: e.clientY, y0: y, x0: x, last: e.clientX, id: e.pointerId }; v = 0; el.setPointerCapture?.(e.pointerId); el.setAttribute('data-grab', ''); };
    el.onpointermove = e => { if (!held || e.pointerId !== held.id) return; y = held.y0 + (e.clientX - held.x) * .55; x = Math.max(2, Math.min(26, held.x0 + (e.clientY - held.y) * .16)); v = (e.clientX - held.last) * .4; held.last = e.clientX; place(); };
    const drop = e => { if (!held || e.pointerId !== held.id) return; held = null; el.removeAttribute('data-grab'); ty = y; go(); }; el.onpointerup = drop; el.onpointercancel = drop; el.ondblclick = () => { v = 0; ty = Math.round((y + 24) / 360) * 360 - 24; go(); };
    return { el, place, step(d) { v = 0; ty += d * 45; go(); }, from(a) { y = a; go(); }, stop() { dead = true; W.cancelAnimationFrame(raf); } };
  }
