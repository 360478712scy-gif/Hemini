  // ── 取景框与指引线（SVG） ──
  function svgEl(tag, attrs) {
    const el = D.createElementNS(SVGNS, tag);
    for (const k in attrs) el.setAttribute(k, attrs[k]);
    return el;
  }
  function rectPath(r) {
    return 'M' + r.left + ' ' + r.top + 'H' + r.right + 'V' + r.bottom + 'H' + r.left + 'Z';
  }
  function cornerPath(r) {
    const L = Math.max(5, Math.min(12, r.width / 3, r.height / 3));
    const { left: x1, top: y1, right: x2, bottom: y2 } = r;
    return 'M' + x1 + ' ' + (y1 + L) + 'V' + y1 + 'H' + (x1 + L) +
      'M' + (x2 - L) + ' ' + y1 + 'H' + x2 + 'V' + (y1 + L) +
      'M' + x2 + ' ' + (y2 - L) + 'V' + y2 + 'H' + (x2 - L) +
      'M' + (x1 + L) + ' ' + y2 + 'H' + x1 + 'V' + (y2 - L);
  }
  function drawFocus(key, r) {
    const signature = key + ':' + !!r;
    if (inkKey !== signature) {
      inkKey = signature;
      inkEl.replaceChildren();
      if (!r) return;
      const g = svgEl('g',{class:'g-ring'});
      const corners = svgEl('g',{class:'g-corners'});
      corners.appendChild(svgEl('path',{}));
      g.append(svgEl('path',{class:'g-hair',pathLength:1}),corners);
      const arrow = svgEl('g',{class:'g-arrow'});
      arrow.append(svgEl('path',{class:'g-line',pathLength:1}),svgEl('path',{class:'g-head'}),
        svgEl('circle',{class:'g-pin',r:2.5}));
      inkEl.append(g,arrow);
    }
    if (!r) return;
    inkEl.querySelector('.g-hair').setAttribute('d',rectPath(r));
    inkEl.querySelector('.g-corners path').setAttribute('d',cornerPath(r));
  }
  function drawArrow(card, ring) {
    const a = inkEl.querySelector('.g-arrow');
    if (!a) return;
    const geo = ring && arrowGeo(card, ring);
    a.style.display = geo ? '' : 'none';
    if (!geo) return;
    a.querySelector('.g-line').setAttribute('d', geo.line);
    a.querySelector('.g-head').setAttribute('d', geo.head);
    const pin = a.querySelector('.g-pin');
    pin.setAttribute('cx', String(geo.sx));
    pin.setAttribute('cy', String(geo.sy));
  }
  function arrowGeo(c, r) {
    const cx = (r.left + r.right) / 2;
    const cy = (r.top + r.bottom) / 2;
    const cMid = c.x + c.w / 2;
    let S;
    let n1;
    if (c.edge) {
      // 分区提示用短直线。把端点对准按钮中心，靠近屏幕边缘时也不绕弯。
      const vertical = c.edge==='above' || c.edge==='below';
      const sign = c.edge==='above' || c.edge==='left' ? 1 : -1;
      S = vertical ?
        {x:clamp(cx,c.x+9,c.x+c.w-9), y:sign>0 ? c.y+c.h : c.y} :
        {x:sign>0 ? c.x+c.w : c.x, y:clamp(cy,c.y+9,c.y+c.h-9)};
      n1 = vertical ? {x:0,y:sign} : {x:sign,y:0};
    } else if (c.beside) {
      S = { x:c.x-4, y:clamp(cy,c.y+32,c.y+c.h-34) };
      n1 = { x:-1, y:0 };
    } else if (r.top >= c.y + c.h - 1 || r.bottom <= c.y + 1) {
      const below = r.top >= c.y + c.h - 1;
      let sx = clamp(cx, c.x + 40, c.x + c.w - 40);
      if (Math.abs(sx - cx) < 48) sx = clamp(cx + (cx <= cMid ? 72 : -72), c.x + 40, c.x + c.w - 40);
      S = { x: sx, y: below ? c.y + c.h + 4 : c.y - 4 };
      n1 = { x: 0, y: below ? 1 : -1 };
    } else {
      const right = r.left >= c.x + c.w - 1;
      S = { x: right ? c.x + c.w + 4 : c.x - 4, y: clamp(cy, c.y + 34, c.y + c.h - 34 - 56) };
      n1 = { x: right ? 1 : -1, y: 0 };
    }
    let E;
    let n2;
    const ex = clamp(cx, r.left + 8, r.right - 8);
    if (c.beside && r.width < 140 && S.y > r.bottom+48) {
      E = { x:ex, y:r.bottom+4 }; n2 = { x:0, y:1 };
    }
    else if (c.beside) { E = { x:r.right+4, y:cy }; n2 = { x:1, y:0 }; }
    else if (S.y <= r.top) { E = { x: ex, y: r.top - 4 }; n2 = { x: 0, y: -1 }; }
    else if (S.y >= r.bottom) { E = { x: ex, y: r.bottom + 4 }; n2 = { x: 0, y: 1 }; }
    else if (S.x <= r.left) { E = { x: r.left - 4, y: cy }; n2 = { x: -1, y: 0 }; }
    else { E = { x: r.right + 4, y: cy }; n2 = { x: 1, y: 0 }; }
    const d = Math.hypot(E.x - S.x, E.y - S.y);
    if (d < 22 || (S.x > r.left && S.x < r.right && Math.abs(S.y - E.y) < 12)) return null;
    const k = Math.min(120, d * .55, c.beside ? (S.x-E.x)*.72 : Infinity);
    const c1 = { x: S.x + n1.x * k, y: S.y + n1.y * k };
    const c2 = { x: E.x + n2.x * k, y: E.y + n2.y * k };
    const f = v => Math.round(v * 10) / 10;
    let dx = E.x - c2.x;
    let dy = E.y - c2.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const h = 8;
    const ang = .5;
    const p1 = { x: E.x - h * (dx * Math.cos(ang) - dy * Math.sin(ang)), y: E.y - h * (dy * Math.cos(ang) + dx * Math.sin(ang)) };
    const p2 = { x: E.x - h * (dx * Math.cos(-ang) - dy * Math.sin(-ang)), y: E.y - h * (dy * Math.cos(-ang) + dx * Math.sin(-ang)) };
    return {
      sx: f(S.x), sy: f(S.y),
      line: 'M' + f(S.x) + ' ' + f(S.y) + 'C' + f(c1.x) + ' ' + f(c1.y) + ' ' + f(c2.x) + ' ' + f(c2.y) + ' ' + f(E.x) + ' ' + f(E.y),
      head: 'M' + f(p1.x) + ' ' + f(p1.y) + 'L' + f(E.x) + ' ' + f(E.y) + 'L' + f(p2.x) + ' ' + f(p2.y),
    };
  }

  // 遮罩跟随控件移动。需要点击分区或显示独立窗口时，点击范围立即就位。
  function paintShade() {
    if (!shadeEl) return;
    const W0 = Math.ceil(vw());
    const H0 = Math.ceil(vh());
    let d = 'M0 0H' + W0 + 'V' + H0 + 'H0Z';
    const c = shadeCur;
    if (c && c.w > .5 && c.h > .5) {
      const f = v => Math.round(v * 10) / 10;
      d += 'M' + f(c.x) + ' ' + f(c.y) + 'V' + f(c.y + c.h) + 'H' + f(c.x + c.w) + 'V' + f(c.y) + 'Z';
    }
    shadeEl.setAttribute('d', d);
  }
  function stepShade(now) {
    shadeRaf = 0;
    if (!dlg || !shadeTo) return;
    const k = shadeDur > 0 ? Math.min(1, (now - shadeT0) / shadeDur) : 1;
    const e = 1 - Math.pow(1 - k, 3);
    const a = shadeFrom;
    const b = shadeTo;
    shadeCur = { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, w: a.w + (b.w - a.w) * e, h: a.h + (b.h - a.h) * e };
    paintShade();
    if (k < 1) shadeRaf = W.requestAnimationFrame(stepShade);
  }
  function setHole(r) {
    const cur = shadeCur;
    const to = r
      ? { x: r.left, y: r.top, w: r.width, h: r.height }
      : (cur && cur.w > .5 ? { x: cur.x + cur.w / 2, y: cur.y + cur.h / 2, w: 0, h: 0 } : { x: vw() / 2, y: vh() / 2, w: 0, h: 0 });
    if (!r && (!cur || cur.w <= .5)) {
      shadeCur = to;
      shadeTo = to;
      paintShade();
      return;
    }
    const prev = shadeTo;
    if (prev && Math.abs(prev.x - to.x) < .5 && Math.abs(prev.y - to.y) < .5 && Math.abs(prev.w - to.w) < .5 && Math.abs(prev.h - to.h) < .5) {
      if (!shadeRaf) paintShade();
      return;
    }
    const instant = reduced() || dlg.classList.contains('instant') || dlg.classList.contains('is-gate') || !r;
    // 从“没有洞”展开时，从目标中心一点张开
    shadeFrom = cur && cur.w > .5 ? { ...cur } : { x: to.x + to.w / 2, y: to.y + to.h / 2, w: 0, h: 0 };
    shadeTo = to;
    shadeT0 = W.performance.now();
    shadeDur = instant ? 0 : (dlg.classList.contains('tracking') ? 90 : 300);
    if (shadeDur === 0) {
      shadeCur = { ...to };
      paintShade();
      return;
    }
    if (!shadeRaf) shadeRaf = W.requestAnimationFrame(stepShade);
  }
