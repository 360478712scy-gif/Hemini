// ── 创意工坊 ── 浮城里的一家大店：进门是展台，往下是一层层货架。
// 每件作品是一只有厚度的盒子：正面是作者自己的封面，上沿一条色带写分类，书脊写名字，背面写说明。
// 点一下，盒子从货架上飞到跟前，可以转着看；装上，它就缩进左边“已安装”那颗圆钮里。
// 这个文件管开关、走动、点按和安装；别的分在旁边几份里，打包时拼到下面对应的位置：
//   workshop-data.js 数据　workshop-box.js 盒子和展台　workshop-pages.js 各个页面　workshop-look.js 内容一览
//   work-gallery.js 截图　work-studio.js 发布页　work-drafts.js 草稿
// 作品、评价、点赞、下载量来自线上工坊（cloud.js）；装上以后落到酒馆的哪里，见 works.js。
const heminiShop = (() => {
  const OLD = 'hemini-workshop-local-preview-v1';
  const STREET = /* @shop-street */{}, TERMS = /* @shop-terms */{}, { cats: CATS, hues: HUES, kinds: KINDS, inside: INSIDE, caps: CAPS } = /* @shop-works */{ cats: [], hues: [], kinds: {}, inside: [], caps: {} };
  const RAIL = [['home', '发现', 'home'], ['rank', '排行', 'rank'], ['saved', '收藏', 'mark'], ['installed', '已安装', 'box'], ['own', '我的作品', 'pen'], ['settings', '设置', 'gear']];
  const ORDERS = { votes: '点赞最多', weekly: '本周热门', recent: '最新上架', downloads: '下载最多' };
  const LINE = {
    home: 'M4 13 7 4H25L28 13 M4 13C4 17.4 10 17.4 10 13C10 17.4 16 17.4 16 13C16 17.4 22 17.4 22 13C22 17.4 28 17.4 28 13 M6 17.5V28H26V17.5 M13 28V21.5H19V28', rank: 'M4 28V17H11.5V28 M11.5 28V7H20.5V28 M20.5 28V13H28V28 M2 28H30', mark: 'M7 4H25V29L16 23 7 29Z', box: 'M4 9H28V28H4Z M2 4H30V9H2Z M12 14H20', pen: 'M6 26 8 19 22 5 27 10 13 24Z M18 9 23 14 M4 29H28',
    gear: 'M16 11A5 5 0 1 0 16.01 11 M16 3V7 M16 25V29 M3 16H7 M25 16H29 M6.8 6.8 9.6 9.6 M22.4 22.4 25.2 25.2 M6.8 25.2 9.6 22.4 M22.4 9.6 25.2 6.8', heart: 'M16 27C10 22 4 17 4 11A6 6 0 0 1 16 9A6 6 0 0 1 28 11C28 17 22 22 16 27Z', down: 'M16 4V20 M9 13 16 20 23 13 M5 27H27', find: 'M23 14A9 9 0 1 1 5 14A9 9 0 1 1 23 14 M21 21L29 29', ok: 'M6 16 13 23 26 9',
    sort: 'M7 12 16 21 25 12', up: 'M16 28V12 M9 19 16 12 23 19 M5 5H27', back: 'M20 6 10 16 20 26', next: 'M12 6 22 16 12 26', plus: 'M16 6V26 M6 16H26', bin: 'M5 9H27 M12 9V5H20V9 M8 9 9.5 27H22.5L24 9 M13.5 14V22 M18.5 14V22',
    c1: 'M27 4C18 8 12 13 10 18C7.6 19 5.6 22 6 27C11 27.4 14 25.6 15 23C20 21 24.6 13 27 4Z M10 18 15 23', c2: 'M5 3H27V29H5Z M16 7A4 4 0 1 0 16.01 7 M9 24C9 15 23 15 23 24', c3: 'M16 3A13 13 0 1 1 15.99 3 M21.6 10.4 18.4 18.4 10.4 21.6 13.6 13.6Z', c4: 'M4 5H28V27H4Z M4 11H28 M9 16.5H18 M9 21.5H15 M23 16.5V21.5', c5: 'M5 12H11.5C9.4 6 18.6 6 16.5 12H23V17.5C29 15.4 29 24.6 23 22.5V28H5Z', c6: 'M3 11 16 4 29 11 16 18Z M3 17 16 24 29 17 M3 22.5 16 29.5 29 22.5'
  };
  const ico = n => '<svg class="glyph" viewBox="0 0 32 32" aria-hidden="true"><path d="' + LINE[n] + '"/></svg>', num = n => Number(n).toLocaleString('en-US'), short = n => n < 10000 ? num(n) : (n / 10000).toFixed(1).replace(/\.0$/, '') + ' 万', clip = (s, n) => String(s ?? '').slice(0, n).replace(/[\uD800-\uDBFF]$/u, '').replace(/[\uD800-\uDFFF]/gu, '\uFFFD');

/* @data */
/* @drafts */
/* @box */
/* @pages */
/* @look */
/* @gallery */
/* @studio */
  const PAGE = { home, browse, saved: browse, rank, installed, own, settings: prefs, write: studio.form, work: () => work(find(ui.id)) };

  let shopSheet = null;
  function dressUp(host) {
    const root = host.attachShadow({ mode: 'open' }), css = () => WINDOW_CSS + '\n' + /* @shop-css */"";
    try { if (!shopSheet) { shopSheet = new W.CSSStyleSheet(); shopSheet.replaceSync(css()); } root.adoptedStyleSheets = [shopSheet]; } catch { shopSheet = null; const st = D.createElement('style'); st.textContent = css(); root.append(st); }
    applyTheme(host); return root;
  }
  const FRAME = () => '<div class="still" aria-hidden="true"></div><canvas class="street" aria-hidden="true"></canvas><div class="shade" aria-hidden="true"></div><main class="page"><div class="in" data-home></div><div class="in" data-rest hidden></div></main><nav class="rail" aria-label="工坊分区"></nav>' +
    '<header class="top"><div class="brand" aria-hidden="true">' + svgIcon('emblem') + '<b>HEMINI</b><i></i><span>创意工坊</span></div><div class="seek"><label>' + ico('find') + '<input type="search" class="seek-in" maxlength="60" placeholder="搜索作品、作者或标签" aria-label="搜索作品、作者或标签"><kbd aria-hidden="true">/</kbd></label><div class="hint" hidden></div></div><div class="tools">' + act('write', ico('pen') + '<span>发布作品</span>', 'tool') + act('panel', svgIcon('emblem') + '<span>Hemini 设置</span>', 'tool') + '</div><button type="button" class="x" data-act="close" aria-label="关闭"></button></header>';

  // 同一酒馆可以轮流登录不同工坊账号。访客与各账号分别记住选择，不跟随作品同步。
  const viewerId = () => heminiCloud.me.login && heminiCloud.me.id ? 'u-' + heminiCloud.me.id : 'guest';
  function readChoice() {
    const value = data.visibility?.[viewerId()];
    data.adultAsked = typeof value === 'boolean';
    data.adult = value === true;
  }
  function rememberChoice(value) {
    data.visibility = { ...data.visibility, [viewerId()]:value };
    readChoice(); persist();
  }
  async function showAddon() {
    data = restore(); readChoice();
    if (!data.adult) {
      const ctx = adapter.getST(), title = '该插件是成人向作品，是否打开成人向作品显示？';
      const hint = '打开后，工坊也会显示其他成人向作品。可在工坊设置中关闭。';
      const ok = ctx?.Popup?.show?.confirm
        ? await ctx.Popup.show.confirm(title, hint, { okButton:'已满 18 岁，打开显示', cancelButton:'取消' }) === (ctx.POPUP_RESULT?.AFFIRMATIVE ?? 1)
        : W.confirm(title + '\n' + hint);
      if (!ok || runtimeDisposed) return;
      rememberChoice(true);
    }
    show({ v:'browse', addon:true });
  }
  function show(to = {}) {
    if (ui?.leaving) ui.end(); if (ui || runtimeDisposed) return; if (activeTeardown) try { activeTeardown(false); } catch { }
    data = restore(); readChoice(); readSavedTheme(); const back = seatNow(), host = D.createElement('div'); host.id = 'hemini-shop-host'; const root = dressUp(host), day = host.classList.contains('light-ink');
    const dlg = D.createElement('dialog'); dlg.className = 'mall' + (day ? ' day' : ''); dlg.setAttribute('aria-label', '创意工坊'); dlg.tabIndex = -1; dlg.innerHTML = FRAME();
    const ask = D.createElement('dialog'); ask.className = 'confirm-dlg'; ask.setAttribute('aria-label', '确认操作'); const note = D.createElement('div'); note.className = 'hm-toast'; note.setAttribute('role', 'status'); note.hidden = true; try { note.setAttribute('popover', 'manual'); } catch { }
    const viewer = gallery.viewer(dlg), file = D.createElement('input'); file.type = 'file'; file.hidden = true; root.append(dlg, ask, note, file); heminiLayer().append(host);
    const $ = s => dlg.querySelector(s), page = $('.page'), homeBox = $('[data-home]'), restBox = $('[data-rest]'), rail = $('.rail'), seek = $('.seek-in'), hint = $('.hint'), calm = () => heminiFx.calm(), hover = W.matchMedia?.('(hover: hover)').matches;
    ui = { v: Object.hasOwn(PAGE, to.v || '') && to.v !== 'write' && to.v !== 'work' ? to.v : 'home', root: to.root || 'home', cat: to.addon ? heminiAssets.category('script') : 0, addon: !!to.addon, kind: '', order: 'votes', term: '', id: '', maker: '', side: 'after', draft: null, slide: {}, spin: 0, trail: [], many: BATCH, open: new Map(), folds: new Set(), host };
    let body = homeBox, part = !calm(), gone = false, hush = 0, yes = null, decline = null, timer = 0, at = 0, cases = [], ring = null, turn = null, coach = null; const wait = (fn, ms) => setTimeout(() => { if (!gone) fn(); }, ms);
    // 上架后只按工坊编号打开详情。等清单时如果玩家已转去别处，留在新页面。
    function locateAddon() {
      if (!ui.addon || !heminiAddon.workId || ui.v !== 'browse' || ui.term || ui.kind || ui.cat !== heminiAssets.category('script')) return false;
      const item = shown().find(x => x.id === heminiAddon.workId);
      if (!item) return false;
      ui.addon = false;
      open(item.id);
      return true;
    }
    ui.tell = t => { if (!gone) toast(t, true); }; ui.redraw = () => { if (gone || ui.draft || locateAddon()) return; if (ui.v === 'work' && !find(ui.id) && net !== 'load') goto('home'); else draw(); };

    // ── 街景 ──
    const scene = url(STREET[day ? 'day' : 'night']), street = heminiStreet.create($('.street'), { src: scene, day, calm, fail: () => $('.street')?.remove(), ready: () => $('.street')?.setAttribute('data-on', '') }); $('.still').style.backgroundImage = 'url("' + scene + '")';
    function gaze(jump) {
      const s = page.scrollTop, k = Math.min(1, s / 420), tall = W.innerWidth < 760, h = ui.v === 'home', w = ui.v === 'work' || ui.v === 'write'; dlg.toggleAttribute('data-down', s > 24);
      street.aim(h ? { x: tall ? .5 : W.innerWidth <= 1160 ? .73 : .675, y: (tall ? .22 : .30) - k * .10, s: tall ? 1.1 : .72, ox: 0, cz: k * .5, b: k * 4.4, f: 3.4, d: 1 } : w ? { x: tall ? .5 : .27, y: .34 - k * .06, s: .80, ox: 0, cz: .35 + k * .3, b: 2.6 + k * 1.8, f: 2, d: 1 } : { x: .54, y: .27 - k * .08, s: .74, ox: 0, cz: .2 + k * .3, b: 3.4 + k, f: 1, d: 1 }, jump);
    }

    // ── 画 ──
    // 账号表单里正在填的字：重画前收好，画完放回去。只在内存里，离开表单就忘掉
    const typed = () => { const f = body.querySelector('.acct[data-form]'); if (f && f.dataset.form === ui.acct) ui.acctHeld = Object.fromEntries([...f.querySelectorAll('input')].map(i => [i.name, i.value])); return ui.acctHeld; };
    const shotsNow = () => ui.draft ? ui.draft.shots : ui.v === 'work' ? (x => x?.shelf ? x.shots : info.get(ui.id)?.shots)(find(ui.id)) || [] : [];
    // 正文不拼进每次重画的内容里，单独对到输入框上；玩家正在写的那一格不动
    let editor = null, edited = null;
    function fillForm() {
      const d = ui.draft; for (const e of body.querySelectorAll('[data-caption]')) if (e !== root.activeElement) e.value = d.shots[+e.dataset.caption]?.caption || '';
      for (const e of body.querySelectorAll('[data-wk]')) { if (e === root.activeElement) continue; if (e.tagName === 'SELECT') { const o = e.querySelector('option[selected]'); if (o) e.value = o.value; } else if (e.value !== e.defaultValue) e.value = e.defaultValue; }
      for (const n of ['about', 'trial']) { const e = body.querySelector('textarea[name=' + n + ']'); if (e && e !== root.activeElement && e.value !== d[n]) e.value = d[n]; }
      const el = body.querySelector('textarea[name=sample]'); if (el && (editor !== el || edited !== d.sample)) { editor = el; edited = d.sample; el.value = edited; }
    }
    // 详情回包会重画甚至替换书封。每次重画后重新认领落点，直到这一趟动画结束。
    let transfer = null;
    function releaseFlight() {
      const t = transfer;
      if (!t) return;
      transfer = null;
      if (t.to) t.to.style.visibility = t.original;
      t.node.remove();
    }
    function maskLanding() {
      const t = transfer;
      if (!t) return;
      const dest = t.front ? body.querySelector('.spin .box') :
        t.inRing ? ring?.now()?.querySelector('.box') :
        t.to?.isConnected ? t.to : body.querySelector(t.selector);
      if (!dest || (t.inRing && ring?.list[ui.spin]?.id !== t.id)) return releaseFlight();
      if (dest !== t.to) { t.to.style.visibility = t.original; t.original = dest.style.visibility; t.to = dest; }
      dest.style.visibility = 'hidden';
    }
    function draw({ turned = false } = {}) {
      if (gone) return; typed(); if (ui.v === 'work' && !find(ui.id)) ui.v = 'home'; dlg.dataset.v = ui.v;
      const b = ui.v === 'home' ? homeBox : restBox; if (b !== body) { body = b; homeBox.hidden = b !== homeBox; restBox.hidden = b !== restBox; if (b === homeBox) restBox.replaceChildren(); }
      const n = stale().length, on = ui.v === 'write' ? 'own' : ui.v === 'browse' || ui.v === 'work' ? ui.root || 'home' : ui.v;
      heminiMorph(rail, RAIL.map(([k, t, i], j) => '<button type="button" class="orb" style="--i:' + j + '" data-act="go|' + k + '" aria-current="' + (on === k ? 'page' : 'false') + '"><span class="orb-i">' + ico(i) + '</span><span class="orb-t">' + t + '</span>' + (k === 'installed' && n ? '<i class="dot" title="' + n + ' 件可更新">' + n + '</i>' : '') + '</button>').join(''));
      heminiMorph(body, PAGE[ui.v](ui.v === 'home' && part)); if (ui.draft) fillForm(); else editor = edited = null;
      if (seek.value.trim() !== ui.term && root.activeElement !== seek) seek.value = ui.term; if (turned) { body.classList.remove('turn'); void body.offsetWidth; body.classList.add('turn'); }
      mount(); maskLanding(); measure(); gallery.hydrate(body, shotsNow()); watch(); reel();
    }
    // 走出屏幕的盒子只留正面，回来再补上侧面；货架快翻到底了，再往下接着摆
    const far = new W.IntersectionObserver(es => { for (const e of es) if (e.target.hasAttribute('data-tail')) { if (e.isIntersecting && !gone) { ui.many += BATCH; draw(); } } else e.target.toggleAttribute('data-far', !e.isIntersecting); }, { root: page, rootMargin: '260px 0px' }), seen = new WeakSet();
    function watch() { for (const e of body.querySelectorAll('.good:not(.void),[data-tail]')) if (!seen.has(e)) { seen.add(e); far.observe(e); } }
    // 橱窗有没有进深，要看眼睛在哪儿：视线永远在屏幕中间，货架往上走，就先看见台面、再看见顶板
    const colsOf = el => +W.getComputedStyle(el).getPropertyValue('--cols') || 7;
    function measure() {
      for (const el of body.querySelectorAll('.case')) {      // 一行没摆满的，用空格子补齐
        const tr = el.querySelector('.track'), cols = colsOf(el), n = tr.querySelectorAll('.good:not(.void)').length, want = !Number.isInteger(cols) ? 0 : el.classList.contains('wide') ? (cols - n % cols) % cols : Math.max(0, cols - n), had_ = [...tr.querySelectorAll('.void')]; had_.slice(want).forEach(v => v.remove());
        for (let i = had_.length; i < want; i++) { const v = D.createElement('i'); v.className = 'good void'; v.setAttribute('aria-hidden', 'true'); v.innerHTML = '<i class="g-tag"></i>'; tr.append(v); }
      }
      const t = page.scrollTop, o = page.getBoundingClientRect().top; cases = [...body.querySelectorAll('.case')].map(el => ({ el, top: el.getBoundingClientRect().top - o + t, h: el.offsetHeight }));
      for (const c of cases) { const k = c.el.dataset.case, n = +c.el.dataset.n, max = Math.max(0, n - colsOf(c.el)); if (!k) continue; if ((ui.slide[k] || 0) > max) { ui.slide[k] = max; c.el.querySelector('.track').style.setProperty('--at', max); } const [a, b] = body.querySelectorAll('[data-turns="' + k + '"] .nudge'); if (a) { a.disabled = !(ui.slide[k] > 0); b.disabled = (ui.slide[k] || 0) >= max; a.parentNode.hidden = !max; } }
      gazeCases();
    }
    function gazeCases() { const t = page.scrollTop, h = page.clientHeight; for (const c of cases) if (c.top < t + h + 60 && c.top + c.h > t - 60) c.el.style.perspectiveOrigin = '50% ' + Math.round(t + h * .46 - c.top) + 'px'; }
    // 截图那一排：到头了就收起那一边的箭头；用鼠标可以按住拖
    function reel() {
      const el = body.querySelector('.reel'); if (!el) return; const tell = () => { const max = el.scrollWidth - el.clientWidth, [a, b] = body.querySelectorAll('[data-turns=reel] .nudge'); if (!a) return; a.disabled = el.scrollLeft < 6; b.disabled = el.scrollLeft > max - 6; a.parentNode.hidden = max < 6; }; tell(); if (el.dataset.ready) return; el.dataset.ready = '1'; el.addEventListener('scroll', tell, { passive: true }); if (el.classList.contains('edit')) return;
      let h = null; el.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && !e.button) h = { x: e.clientX, s: el.scrollLeft, id: e.pointerId, far: 0 }; }); el.addEventListener('pointermove', e => { if (!h) return; const dx = e.clientX - h.x; if (!h.far && Math.abs(dx) > 6) { h.far = 1; el.setPointerCapture(h.id); el.setAttribute('data-grab', ''); } if (h.far) el.scrollLeft = h.s - dx; }); const up = () => { if (h?.far) { hush = W.performance.now() + 60; el.removeAttribute('data-grab'); } h = null; }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    }
    // 电脑带不动就自动减一档：动的时候量每一帧隔多久，连着慢就收掉盒子的侧面和会动的背景，摆法和内容都不变。这次打开酒馆期间记着
    let beats = [], beat = 0; const ease = () => { lite = true; dlg.setAttribute('data-lite', ''); street.end(); $('.street')?.remove(); };
    const pulse = ms => { if (lite || gone || calm()) return; const until = W.performance.now() + ms, t = n => { if (gone || lite) return; if (beat && n - beat < 400) beats.push(n - beat); beat = n; if (beats.length >= 45 || beats.length >= 14 && beats.reduce((x, y) => x + y, 0) > 900) { const m = beats.splice(0).sort((a, b) => a - b), k = m[m.length >> 1]; if (k > (m.length < 45 ? 45 : 30)) return ease(); } if (n < until) W.requestAnimationFrame(t); else beat = 0; }; if (!beat) W.requestAnimationFrame(t); };
    let ticking = 0; page.addEventListener('scroll', () => { ticking ||= W.requestAnimationFrame(() => { ticking = 0; if (!gone) { gaze(); gazeCases(); pulse(300); } }); }, { passive: true });

    // ── 展台和手里那只盒子 ──
    function mount() {
      const el = body.querySelector('.stand'); if (el) {
        // 刷新清单会创建新对象。封面和顺序没变时只换数据，保留拖动、焦点和动画进度。
        const now = heroes(), covers = now.map(x => box(x));
        if (ring?.el === el && now.length === ring.list.length &&
            now.every((x, i) => x.id === ring.list[i].id && covers[i] === ring.covers[i])) {
          now.forEach((x, i) => { ring.list[i] = x; });
        } else {
          ring?.stop();
          ui.spin = Math.min(ui.spin, Math.max(0, now.length - 1));
          ring = stand(el, now, { covers, calm, opened: (x, b) => open(x.id, b), chosen(x, i) {
            const s = body.querySelector('.h-say'); if (!s) return;
            heminiMorph(s, say(x, i)); s.classList.remove('new'); void s.offsetWidth; s.classList.add('new');
          } });
        }
        ring.place();
        const x = ring.list[ui.spin]; if (x) heminiMorph(body.querySelector('.h-say'), say(x, ui.spin));
      }
      const sp = body.querySelector('[data-spin]'); if (!sp) { turn?.stop(); turn = null; } else if (turn?.el !== sp) { turn?.stop(); turn = pivot(sp, calm); } turn?.place(); const g = body.querySelector('.plinth'); if (g) drawRim(g);
    }

    // ── 走动 ── 每一页记住从哪儿来、翻到了哪儿，返回时放回原处
    const snap = () => ({ v: ui.v, cat: ui.cat, kind: ui.kind, order: ui.order, term: ui.term, id: ui.id, maker: ui.maker, root: ui.root, many: ui.many, scroll: page.scrollTop });
    function visit(to, { keep = true, sound = 'page', top = 0, still = false } = {}) {
      ui.addon = false;
      releaseFlight(); if (to.v !== 'installed') ui.keptOrder = null; keepDraft(); if (keep && ui.v !== 'write') { ui.trail.push(snap()); if (ui.trail.length > 30) ui.trail.shift(); } part = false; Object.assign(ui, { needs:null, draft: null, was: null, cat: 0, kind: '', many: BATCH, order: 'votes', term: '', id: '', maker: '', side: 'after', acct: '', acctHeld: null, acctWhy: '', acctBad: '', lost: '' }, to);
      ui.open.clear(); ui.folds.clear(); if (to.v === 'work') ui.folds.add('p0'); hint.hidden = true; if (sound) heminiSound.play(sound); draw({ turned: !still }); if (still) body.classList.remove('turn'); page.scrollTop = top; measure(); gaze();
    }
    const goto = k => { if (ui.v === k && !ui.term && !ui.draft) { page.scrollTo({ top: 0, behavior: calm() ? 'instant' : 'smooth' }); return; } ui.trail = []; visit({ v: k, root: k, order: k === 'rank' ? 'weekly' : 'votes' }, { keep: false }); };
    const BOXY = '.box,.flat', boxNear = b => b?.closest?.('[data-id],.hold,.rk')?.querySelector(BOXY) || b?.querySelector?.(BOXY);
    function open(id, from) { const x = find(id); if (!x || ui.v === 'work' && ui.id === id) return; const src = boxNear(from), r = src?.getBoundingClientRect(); visit({ v: 'work', id, root: ui.root || (ui.v === 'browse' ? 'home' : ui.v) }, { sound: 'window' }); const to = body.querySelector('.spin .box'); if (r?.width > 9 && to) flight(x, r, to.getBoundingClientRect(), to, 1); fill(x); }
    async function fill(x, again) { if (!x || x.shelf || currentDetails(x) && !again) return; ui.lost = ''; try { await open_(x, again); } catch (e) { ui.lost = x.id; ui.lostWhy = e.message; } if (!gone && ui.v === 'work' && ui.id === x.id) draw(); }
    function leave() {
      const t = ui.trail.pop(), id = ui.v === 'work' ? ui.id : '', r = id && body.querySelector('.spin .box')?.getBoundingClientRect(); if (!t) return goto(ui.draft ? 'own' : 'home'); const { scroll, ...s } = t; visit(s, { keep: false, top: scroll, still: !!id && !calm() }); if (!id || !r || r.bottom <= 0) return;
      const seen_ = b => { const q = b.getBoundingClientRect(); return q.width > 9 && q.top > 40 && q.bottom < W.innerHeight + 60 && q.left > 60 && q.right < W.innerWidth; }, to = (ui.v === 'home' && ring && ring.list[ui.spin]?.id === id && scroll < 200 ? ring.now()?.querySelector('.box') : null) || [...body.querySelectorAll('[data-id="' + id + '"] :is(' + BOXY + '),.rk[data-act="open|' + id + '"] .flat')].find(seen_); if (to) flight(find(id), r, to.getBoundingClientRect(), to, 0);
    }
    // 盒子离开货架，飞到跟前；放回去时原路退回
    const lift = (x, w, h) => { const g = D.createElement('div'); g.className = 'flight'; g.innerHTML = box(x); g.style.cssText = '--bw:' + w + 'px;width:' + w + 'px;height:' + h + 'px'; dlg.append(g); return g; };
    function flight(x, a, b, real, front) {
      if (!x || calm() || !b.width || !a.width || !real.offsetWidth) return;
      releaseFlight();
      const g = lift(x, real.offsetWidth, real.offsetHeight);
      const trip = transfer = { node:g, id:x.id, front, inRing:!!real.closest('.hold'), to:real, original:real.style.visibility,
        selector:'[data-id="' + x.id + '"] :is(.box,.flat),.rk[data-act="open|' + x.id + '"] .flat' };
      maskLanding();
      const k = a.width / real.offsetWidth, k1 = b.width / real.offsetWidth, P = (q, s) => 'translate3d(' + q.left.toFixed(1) + 'px,' + q.top.toFixed(1) + 'px,0) scale(' + s.toFixed(4) + ')', mid = { left: (a.left + b.left) / 2, top: Math.min(a.top, b.top) * .55 + (a.top + b.top) / 2 * .45 - 20 }, ms = front ? 620 : 480, REST = 'rotateX(-7deg) rotateY(-24deg)';
      g.querySelector('.b3').animate(front ? [{ transform: 'rotateX(0) rotateY(0)' }, { transform: 'rotateX(-8deg) rotateY(38deg)', offset: .45 }, { transform: REST }] : [{ transform: REST }, { transform: 'rotateX(0) rotateY(0)' }], { duration: ms, easing: 'cubic-bezier(.3,.1,.2,1)', fill: 'both' });
      g.animate([{ transform: P(a, k) }, { transform: P(mid, (k + k1) / 2 * 1.06), offset: .5 }, { transform: P(b, k1) }], { duration: ms, easing: 'cubic-bezier(.4,0,.15,1)', fill: 'both' }).finished.catch(() => { }).then(() => { if (transfer === trip) releaseFlight(); });
    }
    // 装上：盒子缩成一小格，划一道弧落进左边“已安装”
    function parcel(x, btn) {
      const orb = rail.querySelectorAll('.orb-i')[3], b = orb?.getBoundingClientRect(), src = btn?.closest('.good,.rk,.pod,li')?.querySelector(BOXY) || (ui.v === 'home' && btn?.closest('.h-say') ? ring?.now()?.querySelector('.box') : null) || body.querySelector('.spin .box'), a = src?.getBoundingClientRect(); if (calm() || !a?.width || !b?.width) return; const g = lift(x, a.width, a.height);
      const X = b.left + b.width / 2 - a.width / 2, Y = b.top + b.height / 2 - a.height / 2, s1 = 26 / a.width, K = [0, .2, .4, .6, .8, 1].map(t => { const q = 1 - t, mx = a.left * .4 + X * .6, my = Math.min(a.top, Y) - 90; return { transform: 'translate3d(' + (q * q * a.left + 2 * q * t * mx + t * t * X).toFixed(1) + 'px,' + (q * q * a.top + 2 * q * t * my + t * t * Y).toFixed(1) + 'px,0) scale(' + (1 + (s1 - 1) * Math.pow(t, .8)).toFixed(3) + ')', opacity: t === 1 ? .2 : 1 }; });
      g.querySelector('.b3').animate([{ transform: 'rotateY(0)' }, { transform: 'rotateX(-14deg) rotateY(300deg)' }], { duration: 700, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'both' }); g.animate(K, { duration: 700, easing: 'cubic-bezier(.45,0,.5,1)', fill: 'both' }).finished.catch(() => { }).then(() => { g.remove(); if (gone) return; orb.animate([{ boxShadow: '0 0 0 0 rgba(240,176,83,.8)' }, { boxShadow: '0 0 0 18px rgba(240,176,83,0)' }], { duration: 560 }); orb.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.16)' }, { transform: 'scale(1)' }], { duration: 380, easing: 'ease-out' }); heminiSound.play('drop'); });
    }

    // ── 回话和小窗 ──
    function toast(t, bad) { clearTimeout(timer); note.textContent = t; note.classList.toggle('err', !!bad); note.hidden = false; try { note.showPopover?.(); } catch { } note.classList.add('show'); if (bad) heminiSound.play('bad'); timer = setTimeout(() => { note.classList.remove('show'); timer = setTimeout(() => { try { note.hidePopover?.(); } catch { } note.hidden = true; }, 220); }, bad ? 3400 : 2300); }
    // o.run 返回 false 时不关
    function confirm(o) { yes = o.run || null; decline = o.decline || null; ask.className = 'confirm-dlg' + (o.wide ? ' wide' : ''); ask.innerHTML = '<div class="dialogue"><header><div class="hd-title"><h2>' + o.title + '</h2></div></header><div class="detail">' + (o.html || '<p class="confirm-copy">' + o.text + '</p>') + '</div><footer class="modal-foot">' + (o.ok ? '<button type="button" class="verdict yes' + (o.calm ? '' : ' danger') + '" data-act="yes"><i></i>' + o.ok + '</button>' : '') + '<button type="button" class="verdict no" data-act="no"><i></i>' + (o.no || '取消') + '</button></footer></div>'; heminiForm.sheet(ask); ask.querySelector(o.calm && !o.focusNo ? '.yes,.no' : '.no').focus(); }
    function dismiss() { const f = decline; unask(); f?.(); }
    function unask() { yes = decline = null; if (ask.open) { heminiForm.unsheet(ask); ask.close(); } }
    // 使用条例：第一次来时先确认一遍；以后在设置里随时能看
    const articles = () => TERMS.parts.map(([h, l], i) => '<h4>' + '一二三四五六七八九'[i] + '、' + h + '</h4>' + l.map((p, j) => '<p><i>' + (j + 1) + '</i>' + esc(p) + '</p>').join('')).join('');
    function terms(then) {
      if (!then) return confirm({ title: TERMS.title, wide: 1, calm: 1, no: '关闭', html: '<div class="terms full" tabindex="0"><p class="date">' + TERMS.date + '</p>' + articles() + '</div>' });
      confirm({ title: TERMS.title, wide: 1, calm: 1, ok: '同意并继续', no: '暂不使用', html: '<div class="terms"><dl>' + TERMS.brief.map(([t, p]) => '<div><dt>' + t + '</dt><dd>' + esc(p) + '</dd></div>').join('') + '</dl><details><summary>查看完整条例</summary><div class="full" tabindex="0">' + articles() + '</div></details><label class="agree"><input type="checkbox"><span>' + TERMS.confirm + '</span></label></div>',
        run() { const c = ask.querySelector('.agree input'); if (!c.checked) { c.closest('.agree').setAttribute('data-miss', ''); c.focus(); heminiSound.play('bad'); return false; } heminiCloud.agree(); heminiSound.play('win'); then(); } });
    }
    const allowed = then => heminiCloud.agreed ? then() : terms(then);

    // ── 发布 ── 草稿存在本机，刷新页面还在
    const blank = () => ({ requires: [], shots: [], art: 0, cat: 1, kind: 'text', name: '', desc: '', sample: '', about: '', keywords: '', trial: '', before: '', change: '', parts: [], adult: false, began: false });
    const draftsReady = draftPending ? Promise.resolve() : draftStore.read().then(v => { if (v && !draftPending) { drafts = v; if (!gone && ui.v === 'own') draw(); } });
    async function saveDrafts() { draftPending = true; const ok = await draftStore.write(drafts); draftPending = !ok; return ok; }
    const lineage = Symbol('workshop-draft');
    let opening = 0;
    async function write(x) {
      if (ui.v === 'write' && ui.draft && (ui.draft.id || 'new') === (x?.id || 'new')) return;
      const request = ++opening, pageBefore = ui.v, draftBefore = ui.draft, workBefore = ui.id;
      const stale = () => gone || request !== opening || ui.v !== pageBefore || ui.draft !== draftBefore || ui.id !== workBefore;
      await draftsReady; if (stale()) return;
      const saved = drafts[x?.id || 'new']; let from;
      if (x && !saved) {
        const pending = !!x.report?.next;
        if (!x.shelf && (pending || !currentDetails(x))) toast('正在读取作品内容');
        let b;
        try { [x, b] = await forEdit(x); } catch (e) { if (!stale()) toast(e.message, true); return; }
        if (stale()) return;
        from = { id: x.id, shelf: !!x.shelf, name: x.name, desc: x.desc, kind: x.kind, adult: x.adult, art: x.art, keywords: x.keywords, cover: x.cover || '', pic: x.pic || '', face: x.face || '', autoCover: !!x.autoCover, requires: requirements(b.requires), shots: b.shots || [], about: b.about || '', sample: b.content || '', trial: b.sample || '', before: b.before || '', parts: b.parts || [], change: pending ? b.change || '' : '', version: x.version, began: true };
      }
      if (saved) saved[lineage] ||= {};
      const d = { ...blank(), ...(saved || from || {}) };
      if (!Object.hasOwn(KINDS, d.kind)) d.kind = 'text';
      d.cat = heminiAssets.category(d.kind); d.began ||= !!d.sample?.trim();
      if (saved && x && !Object.hasOwn(saved,'requires')) {
        try { d.requires = requirements((await open_(x)).requires); }
        catch { return toast('暂时无法核对前置作品，请稍后再编辑。',true); }
        if (stale()) return;
      } else d.requires = requirements(d.requires);
      d.shots = gallery.parse(d.shots, 'draft');
      for (const shot of d.shots) {
        const receipt = saved?.shots?.find(s => samePicture(s, shot))?.receipt;
        if (receipt) shot.receipt = receipt;
      }
      visit({ v: 'write', root: 'own', draft: d, reqSearch:'' }); ui.was = { ...d }; if (d.trial) ui.folds.add('trial'); draw();
    }
    function keepDraft() { const d = ui.draft; if (d && Object.keys(d).some(k => d[k] !== ui.was?.[k])) { drafts[d.id || 'new'] = { ...d }; saveDrafts().then(ok => { if (!gone) toast(ok ? '草稿已保存' : '本机存储空间不足，草稿仅本次有效。'); }); } }
    // 封面和截图：原图旁边再附一张 24 像素宽的小图。成人向作品的图在查清之前，别人看到的是这张小图放大后的马赛克
    async function sendPicture(src, adult, path = 'cover') {
      const img = new W.Image(); img.src = src; await img.decode(); const c = D.createElement('canvas'), k = Math.min(24 / img.naturalWidth, 40 / img.naturalHeight); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k)); const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, c.width, c.height);
      const tiny = await new Promise(r => c.toBlob(r, 'image/png')), [h, b] = src.split(','), raw = W.atob(b), u = new Uint8Array(raw.length); for (let i = 0; i < raw.length; i++) u[i] = raw.charCodeAt(i); const f = new W.FormData(); f.set('image', new W.Blob([u], { type: h.slice(5, h.indexOf(';')) })); f.set('tiny', tiny); f.set('adult', adult ? '1' : '0'); const v = await heminiCloud.ask('PUT', path, { raw: f, wait: 60000 }); return v.cover || v.key;
    }
    const asData = asImageData, readBack = async src => asData(await good200(await W.fetch(src)).blob());
    let sending = false; const busy = on => { sending = on; if (!gone && ui) ui.sending = on; };
    const samePicture = (a, b) => !!a && (b.upload ? a.upload === b.upload : b.file && a.file === b.file);
    const currentParts = d => d.kind === 'pack' ? packed(d).slice(0, 6).map(p => clip(p.name || KINDS[p.kind], 16)) : d.parts;
    // 发送期间仍可返回、换作品或继续写。只允许当初那份未变的草稿自动跳转。
    function saving(source) {
      source[lineage] ||= {};
      const snapshot = { ...source }, key = source.id || 'new';
      const active = () => !gone && ui?.draft === source;
      const unchanged = d => d && Object.keys({...snapshot,...d}).every(k => k === 'coverReceipt' || d[k] === snapshot[k]);
      function finish(id, shelf) {
        const same = active() && unchanged(source);
        const belongs = d => d?.[lineage] === source[lineage];
        const stored = drafts[key], live = belongs(ui?.draft) ? ui.draft : null;
        const pending = live || (belongs(stored) ? stored : null);
        if (same || (!live && pending && unchanged(pending))) {
          if (belongs(stored) || active()) { Reflect.deleteProperty(drafts,key); saveDrafts(); }
        } else if (pending) {
          // 发布期间继续编辑或离开又回来，仍然更新同一件作品。
          pending.id = id; pending.shelf = shelf;
          if (shelf) pending.version = find(id)?.version;
          if (key !== id && belongs(stored)) Reflect.deleteProperty(drafts,key);
          drafts[id] = { ...pending }; saveDrafts();
        }
        return same;
      }
      return { snapshot, active, finish };
    }
    async function localSave(d) {
      if (sending) return;
      const job = saving(d); busy(true); draw();
      try {
        const id = await shelve({ ...job.snapshot, author: signed(), parts: currentParts(job.snapshot) }, d.shelf ? find(d.id) : null);
        busy(false);
        if (!job.finish(id, true)) { if (!gone) draw(); return; }
        ui.draft = null; ui.trail = [{ v: 'own', root: 'own', scroll: 0 }]; visit({ v: 'work', id, root: 'own' }, { keep: false, sound: 'win' }); turn?.from(-384); toast(job.snapshot.shelf && job.snapshot.id !== id ? '原作品已更新，草稿已另存为副本' : '已存到「我的作品」');
      } catch (e) { busy(false); if (!gone) { draw(); if (job.active()) toast(e.message || '保存失败', true); } }
    }
    const goField = n => { const e = body.querySelector(n === 'sample' ? '[name=sample],.dropbox,.stuff' : '[name=' + n + ']'); e?.scrollIntoView({ block: 'center', behavior: calm() ? 'instant' : 'smooth' }); e?.focus?.({ preventScroll: true }); };
    function publish(local = false) {
      const d = ui.draft; if (!d || sending) return; if (ui.reading) return toast('文件还在处理中，请稍后再试。'); const miss = [['sample', '作品内容'], ['name', '作品名称'], ['desc', '简介']].find(([k]) => !String(d[k] || '').trim() && !(k === 'sample' && ['patch', 'panel'].includes(d.kind) && d.began)); if (miss) { toast('请填写' + miss[1] + '。', true); return goField(miss[0]); }
      try { studio.final(d); if (d.kind === 'pack') packed(d); } catch (e) { return toast(e.message, true); } if (local) return localSave(d); allowed(() => !gone && ui?.draft === d && !ui.reading && !sending && send(d));
    }
    async function send(source) {
      const job = saving(source), d = job.snapshot, author = signed(), local = d.shelf ? stock.find(x => x.id === d.id) : null, up = d.id && !d.shelf;
      busy(true); draw(); let v;
      // 留着原图用于预览、保存到本机。短期内重试复用上传编号，换图后另传。
      const receiptKey = r => r && /^[0-9a-f]{40}$/.test(r.key) && Date.now() - r.at < 86400000 ? r.key : '';
      const receipt = key => ({ key, at: Date.now() });
      try {
        let cover = d.face || '';
        if (okCover(d.upload) || d.cover) {
          cover = receiptKey(d.coverReceipt) || await sendPicture(okCover(d.upload) ? d.upload : await shrink(await readBack(HOLD + d.cover)), d.adult);
          if (source.upload === d.upload && source.cover === d.cover && !receiptKey(d.coverReceipt)) source.coverReceipt = receipt(cover);
        }
        const shots = [];
        for (const s of d.shots) {
          const key = s.key || receiptKey(s.receipt) || await sendPicture(await gallery.data(s), d.adult, 'media');
          if (!s.key && !receiptKey(s.receipt)) {
            const live = source.shots.find(q => samePicture(q, s));
            if (live) live.receipt = receipt(key);
          }
          if (shots.some(x => x.key === key)) throw Error('截图有重复，请移除其中一张。');
          shots.push({ key, caption: s.caption });
        }
        v = await heminiCloud.ask(up ? 'PUT' : 'POST', 'works' + (up ? '/' + d.id : ''), { wait: 90000, body: { name: d.name.trim(), author, cat: d.cat, kind: d.kind, summary: d.desc.trim(), about: d.about, content: d.sample, sample: d.trial, before: d.before, change: d.change, parts: currentParts(d), keywords: d.keywords, adult: d.adult, art: d.art, cover, shots, requires:d.requires } });
      } catch (e) {
        busy(false);
        if (e.fields?.shots) for (const s of source.shots) delete s.receipt;
        if (job.active()) { drafts[d.id || 'new'] = { ...source }; saveDrafts(); }
        if (gone || !ui) return;
        draw(); if (!job.active()) return;
        const k = Object.keys(e.fields || {})[0], n = { summary: 'desc', content: 'sample' }[k] || k; toast(e.message, true); if (n) goField(n); return;
      }
      busy(false); info.delete(v.id);
      const x = fromCloud({ ...v, state: v.kept ? 'live' : v.state, report: v.kept ? { next: v } : v });
      myWorks = [x, ...myWorks.filter(y => y.id !== x.id)]; myIds.add(x.id); wares = wares.filter(y => y.id !== x.id); if (x.state === 'live') wares.unshift(x);
      if (!job.finish(x.id, false)) { if (!gone) draw(); return; }
      if (local) change(l => l.filter(y => y.id !== local.id || y.version !== d.version)).then(() => discardMedia(local)).catch(() => { });
      ui.draft = null; ui.trail = [{ v: 'own', root: 'own', scroll: 0 }]; visit({ v: 'work', id: x.id, root: 'own' }, { keep: false, sound: v.state === 'hold' ? 'bad' : 'win' }); turn?.from(-384); fill(x, true);
      toast(v.state === 'hold' ? '未通过检查，请查看原因' : v.state === 'wait' ? '正在检查，完成后自动上架' : v.same ? '内容没有变化' : v.presentation ? '作品资料已保存' : up ? '新版本已发布' : '已发布', v.state === 'hold');
    }
    // 文件一个接一个地读，读的时候不让发布
    let line_in = Promise.resolve();
    function take(f, kind, choices = new Map()) { const d = ui?.draft; if (!d || sending || gone) return; ui.reading = (ui.reading || 0) + 1; draw(); line_in = line_in.then(() => gone || ui?.draft !== d ? 0 : importFile(d, f, kind, choices)).catch(e => { if (!gone) toast(e.message || '文件读取失败', true); }).finally(() => { if (!ui) return; ui.reading = Math.max(0, (ui.reading || 1) - 1); if (!gone && ui.draft === d) draw(); }); return line_in; }
    async function importFile(d, f, kind, choices) {
      const still = () => !gone && ui?.draft === d && !sending, list = [].concat(f); try {
        if (kind === 'cover') { const q = list[0]; if (!/^image\/(png|jpeg|webp)$/.test(q.type) || q.size > 20971520) throw Error('请选择 20 MiB 以内的 PNG、JPG 或 WebP 图片。'); const small = await shrink(await asData(q)).catch(() => { throw Error('图片读取失败，请更换一张。'); }); if (still()) Object.assign(d, { upload: small, cover: '', pic: '', face: '', autoCover: false, coverReceipt: null }); return; }
        if (kind === 'shots') { const had_ = d.shots, l = await gallery.files(list, had_); if (still()) d.shots = [...d.shots, ...l.slice(had_.length)].slice(0, gallery.max); return; }
        if (kind === 'base') { if (list[0].size > 6 * MAX_CONTENT) throw Error('对照文件过大。'); const v = JSON.parse(await list[0].text()); if (still()) { studio.asBase(d, v, list[0].name); toast('原版已更换，请导入改好的预设。'); } return; }
        const was = d.sample, priorName = d.name; d.bundle = kind === 'bundle'; let next; try { next = await readFiles(d, list, choices); } finally { delete d.bundle; } if (!still()) return; if (d.sample !== was) throw Error('作品内容已变，请重新选择文件。'); const diff = pendingDiff.get(next); cardTitle(d, next, priorName); studio.accept(d, next); if (Object.hasOwn(next, 'upload')) { d.autoCover = false; d.coverReceipt = null; } for (const e of body.querySelectorAll('[name]')) if (Object.hasOwn(next, e.name) && e.name !== 'sample') e.value = d[e.name];
        heminiSound.play('drop'); toast(diff ? '找到 ' + diff.rows.length + ' 项改动，请勾选要发布的' : next.kind === 'pack' ? '已合成组合包，共 ' + packed(d).length + ' 项' : '已识别为' + KINDS[d.kind]); await dressCover(d, still);
      } catch (e) {
        if (gone) return; if (!e.people || !e.personFile) throw e;
        confirm({ title: '选择人设', calm: 1, ok: '使用这个人设', html: '<p class="confirm-copy">文件包含多个人设，每件作品只能放入一个。</p><label class="field"><span class="pick"><select data-persona aria-label="选择人设">' + e.people.map(([id, n], i) => '<option value="' + i + '">' + esc(n) + '</option>').join('') + '</select></span></label>', run() { choices.set(e.personFile, e.people[+ask.querySelector('[data-persona]').value][0]); void take(list, kind, choices); } });
      }
    }
    function cardTitle(d, next, priorName) {
      // 切换角色时只替换自动填写的标题。读大文件期间手动输入的内容也保留。
      if (d.name !== priorName) { delete next.name; return; }
      if (next.kind === 'card' && !Object.hasOwn(next, 'upload')) {
        if (d.autoTitle && d.name === d.autoTitle && !next.name) {
          const card = look.parse(next.sample)?.character;
          next.name = clip(card?.data?.name || card?.name || '', 30);
        }
        if (next.name) d.autoTitle = next.name;
      } else if (next.name) d.autoTitle = '';
    }
    function resetContent(d) {
      studio.clear(d);
      if (d.autoCover) Object.assign(d, { upload: null, cover: '', pic: '', face: '', autoCover: false, coverReceipt: null });
      if (d.autoTitle && d.name === d.autoTitle) {
        d.name = d.autoTitle = '';
        const name = body.querySelector('[name=name]'); if (name) name.value = '';
      }
    }
    // 角色卡自带头像、背景本来就是图：还没选封面的，直接拿来当封面
    async function dressCover(d, still, force) {
      if (coverOf(d) && !d.autoCover && !force) return;
      const sample = d.sample, kind = d.kind, prior = d.upload, art = d.art;
      const v = kind === 'card' || kind === 'background' ? look.parse(sample) : null;
      const src = !v ? '' : kind === 'card' ? look.portrait(v) : 'data:' + v.mime + ';base64,' + v.data;
      const small = src && await shrink(src).catch(() => '');
      if ((small || d.autoCover) && still() && d.sample === sample && d.kind === kind && d.upload === prior && d.art === art)
        Object.assign(d, { upload: small || null, cover: '', pic: '', face: '', autoCover: !!small, coverReceipt: null });
    }
    async function out(x) {
      let b, upload = null; const shots = [];
      try { b = await open_(x); } catch (e) { return toast(e.message, true); }
      try {
        if (x.cover) upload = await readBack(HOLD + x.cover);
        else if (x.face) upload = await originalImage({ key: x.face });
        for (const s of b.shots || []) shots.push({ upload: await originalImage(s), caption: s.caption });
      } catch { return toast('截图读取失败，请稍后重试。', true); }
      const { name, desc, kind, art, cat, adult, author, version, keywords } = x, f = new W.Blob([JSON.stringify({ format: 'hemini-local-work-1', work: { name, desc, sample: b.content, trial: b.sample, kind, art, cat, adult, author, version, about: b.about, keywords, parts: b.parts, change: b.change, before: b.before, requires:requirements(b.requires), upload, shots } }, null, 2)], { type: 'application/json' }), a = D.createElement('a'); a.href = W.URL.createObjectURL(f); a.download = name.replace(/[\\/:*?"<>|]/g, '_') + '.json'; a.click(); setTimeout(() => W.URL.revokeObjectURL(a.href), 10000);
    }

    // ── 装、停、更新 ──
    const SAID = { patch: '已安装，下条回复生效', panel: '已安装，可在 Hemini 设置中查看', card: '已导入到角色列表', background: '已更换聊天背景', theme: '已应用主题', quick: '已导入，请在「快速回复」中启用', text: '已安装，下条回复生效', regex: '已安装，当前聊天已更新', world: '已安装，世界书已全局启用', css: '已安装', script: '已安装并开始运行', kit: '已添加至「我的方案」', pack: '已全部安装', persona: '已新增用户人设', template: '已导入，请在高级格式中选用', sampler: '已导入，请在文本补全预设中选用' }, KEEN = ['quick', 'cardCode', 'net', 'chat', 'settings', 'kill', 'plant', 'remote', 'drift', 'secret', 'eval', 'murky', 'wasm'];
    // 和装的时候同意过的比，多了什么：新的权限、新的网址
    const fresher = (now, was) => (now || []).filter(c => { if (!KEEN.includes(c.id)) return false; const o = (was || []).find(q => q.id === c.id); return !o || (o.sum && c.sum && o.sum !== c.sum) || (c.hosts || []).some(h => !(o.hosts || []).includes(h)) || (c.more || 0) > (o.more || 0); });
    // 要读聊天、联网、改东西的，装之前列给他看一眼；更新时多出来的权限也要再问一次；没有这些的直接装
    function needFirst(x, refs, btn, installed = false) {
      const issue = refs?.length && heminiWorks.missing(x.id,refs);
      if (!issue) return false;
      if (ui.v !== 'work' || ui.id !== x.id) open(x.id,btn);
      ui.needs = installed ? refs : null;
      draw();
      const spot = (installed && body.querySelector('[data-key="current-needs"]')) || body.querySelector('[data-key="requirements"]');
      if (spot) spot.scrollIntoView({block:'center',behavior:calm()?'instant':'smooth'});
      const target = find(issue.id);
      const msg = issue.why === '循环依赖' ? '前置作品存在循环依赖，请联系作者。'
        : !target && net==='ok' ? '所需前置已下架，请联系作者。'
        : target?.adult && !data.adult ? '前置作品为成人向，当前设置已隐藏。'
        : '请先安装并启用所需的前置作品。';
      toast(msg,true);
      return true;
    }
    async function apply(cmd, x, btn, confirmed = false) {
      const it = had(x.id);
      if (cmd === 'install') { const same = it?.version === x.version && !x.shelf && !it.loadError; if (BADGE[x.state] || same || x.busy) return; let b; x.busy = true; try { b = await open_(x, true); } catch (e) { if (!gone) toast('安装失败：' + (e.message || e), true); return; } finally { x.busy = false; } if (gone || olderWork(x) || needFirst(x,b.requires,btn)) return; const l = x.shelf ? [] : fresher(x.caps, it?.caps); if (!l.length) return put_(x, btn, false, b); return confirm({ title: (it ? '更新「' : '安装「') + esc(x.name) + '」', calm: 1, ok: it ? '更新' : '安装', html: '<div class="grant"><p>' + (it ? '新版本增加了以下权限：' : '此作品包含代码，运行后可以：') + '</p>' + capList(l) + '</div>', run() { put_(x, btn, false, b); } }); }
      if (!it) return;
      if (cmd === 'roll' && it.previous && needFirst(x,it.prevMeta?.requires,btn,true)) return;
      if (cmd === 'toggle' && !it.enabled && needFirst(x,it.requires,btn,true)) return;
      if (!confirmed && (cmd==='uninstall'||cmd==='toggle' && it.enabled)) {
        const using = Object.values(heminiWorks.items()).filter(t=>t.enabled && t.requires?.includes(x.id));
        const action = cmd==='uninstall' ? '卸载' : '停用';
        if (using.length) return confirm({title:action+'「'+esc(x.name)+'」',text:'「'+using.map(t=>esc(t.name)).join('」「')+'」需要这件作品，'+action+'后可能无法正常使用。',ok:'仍然'+action,run:()=>apply(cmd,x,btn,true)});
      }
      if (cmd === 'uninstall') { heminiSound.play('pick'); return doing(() => heminiWorks.remove(x.id), r => r?.kept?.length ? '已卸载。' + r.kept.join('、') + '曾被修改，已保留。' : '已卸载'); } if (cmd === 'toggle') { heminiSound.play('switch', it.enabled ? 0 : 1); return doing(() => heminiWorks.toggle(x.id, !it.enabled), it.enabled ? '已停用' : '已启用'); } if (cmd === 'roll' && it.previous) { heminiSound.play('undo'); return doing(() => heminiWorks.back(x.id), '已恢复到 v' + it.previous); }
    }
    async function doing(fn, words) { try { const r = await fn(); heminiCloud.soon(); if (gone) return; draw(); toast(typeof words === 'function' ? words(r) : words); } catch (e) { if (!gone) { draw(); toast(e.message || String(e), true); } } }
    async function put_(x, btn, quiet, got) {
      const it = had(x.id); if (x.busy) return; x.busy = true; hush = W.performance.now() + 450; if (!quiet) parcel(x, btn);
      try { const b = got || await open_(x, true), { talk, notes, hosts, passed, hash, listedAt, shots, version, ...core } = b; if (olderWork(x)) return false; const done = await heminiWorks.install(x, core); if (!x.shelf) heminiCloud.ask('POST', 'works/' + x.id + '/install').then(() => { if (it) return; x.downloads++; if (!gone && !ui.draft) draw(); }, () => { }); heminiCloud.soon(); if (gone) return true; draw(); if (!quiet) { heminiSound.play('win'); toast(it ? '已更新到 v' + x.version + (done.kept?.length ? '。' + done.kept.join('、') + '曾被修改，已保留。' : '') : SAID[x.kind]); } return true; }
      catch (e) { if (!gone) { draw(); toast('安装失败：' + (e.message || e), true); } return false; } finally { x.busy = false; }
    }
    async function renew() { let n = 0, more = 0, blocked = 0; for (const y of stale()) { let b; try { b = await open_(y, true); } catch { continue; } if (stateOf(y) !== 'old') continue; if (b.requires?.length && heminiWorks.missing(y.id,b.requires)) blocked++; else if (fresher(y.caps, had(y.id)?.caps).length) more++; else if (await put_(y, null, true, b)) n++; } if (gone || !n && !more && !blocked) return; if (n) heminiSound.play('win'); draw(); toast((n ? '已更新 ' + n + ' 件作品' : '') + (more ? (n ? '。另有 ' : '有 ') + more + ' 件作品增加了权限，请逐件更新。' : '') + (blocked ? ' 有 '+blocked+' 件作品需要先处理前置，请打开详情。' : '')); }
    function favour(cmd, x, btn) {
      const like = cmd === 'like', l = like ? data.liked : data.saved, i = l.indexOf(x.id), on = i < 0, tally = d => { x.likes = Math.max(0, x.likes + d); x.week = Math.max(0, x.week + d); }; on ? l.push(x.id) : l.splice(i, 1); if (!like) (data.marks ||= {})[x.id] = on ? Date.now() : -Date.now(); persist(); heminiSound.play('pick'); if (on && btn && !calm()) heminiFx.burst(btn.getBoundingClientRect(), host);
      if (like) { tally(on ? 1 : -1); heminiCloud.ask('POST', 'works/' + x.id + '/like', { body: { on } }).then(v => { x.likes = v.likes; x.week = v.week; if (!gone) draw(); }, e => { const j = l.indexOf(x.id); on ? j >= 0 && l.splice(j, 1) : j < 0 && l.push(x.id); tally(on ? -1 : 1); persist(); if (!gone) { draw(); toast(e.message, true); } }); } draw(); if (!like) toast(on ? '已收藏' : '已取消收藏');
    }
    function flipView(k) {
      if (ui.side === k) return; const el = body.querySelector('.d-text'), before = el.innerHTML, h0 = el.offsetHeight; ui.side = k; heminiSound.play('switch', k === 'after' ? 1 : 0); draw(); const next = body.querySelector('.d-text'); if (calm() || !next) return;
      // 一道光从上往下扫过去，扫到哪儿，字就换到哪儿
      const old_ = D.createElement('div'); old_.className = 'd-text ghost'; old_.innerHTML = before; const beam = D.createElement('i'); beam.className = 'scan'; next.append(old_, beam); const o = { duration: 620, easing: 'cubic-bezier(.4,0,.3,1)', fill: 'both' }, done = () => { old_.remove(); beam.remove(); }; next.animate([{ height: h0 + 'px' }, { height: next.offsetHeight + 'px' }], { duration: 420, easing: 'cubic-bezier(.3,0,.2,1)' }); old_.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(100% 0 0 0)' }], o); beam.animate([{ top: '0%', opacity: 1 }, { top: '100%', opacity: 1, offset: .96 }, { top: '100%', opacity: 0 }], o).finished.then(done, done);
    }
    function slide(k, d) { const c = cases.find(q => q.el.dataset.case === k); if (!c) return; const cols = colsOf(c.el), max = Math.max(0, +c.el.dataset.n - cols), was = ui.slide[k] || 0, now = Math.max(0, Math.min(max, was + d * Math.max(1, cols - 1))); if (now === was) return; ui.slide[k] = now; heminiSound.play('move', .5); c.el.querySelector('.track').style.setProperty('--at', now); measure(); }

    // ── 账号 ──
    async function enter(k) {
      if (ui.acctBusy) return; const v = typed(), no = (n, t) => { ui.acctWhy = t; ui.acctBad = n; draw(); body.querySelector('.acct [name=' + n + ']')?.focus(); heminiSound.play('bad'); };
      if ('login' in v && !/^[\p{L}\p{N}_-]{2,20}$/u.test(v.login.trim())) return no('login', '账号名需为 2 到 20 个字符，可使用文字、数字、下划线和短横线。'); if (k !== 'login' && v.pass.length < 8) return no('pass', '密码至少 8 位。'); if (k === 'login' && !v.pass) return no('pass', '请输入密码。'); if (k === 'signup' && v.pass !== v.again) return no('again', '两次输入的密码不一致。');
      ui.acctBusy = true; ui.acctWhy = ui.acctBad = ''; draw();
      try { let r; if (k === 'signup') {
          r = await heminiCloud.signup(v.login.trim(), v.pass);
          if (data.adultAsked) rememberChoice(data.adult);
        } else if (k === 'login') r = await heminiCloud.login(v.login.trim(), v.pass); else if (k === 'rescue') r = await heminiCloud.rescue(v.login.trim(), v.code.trim(), v.pass); else await heminiCloud.repass(v.old, v.pass); if (r?.rescue) { data.rescue = r.rescue; persist(); } if (gone || !ui) { if (r?.rescue) try { W.toastr?.info('恢复码已保留，请打开创意工坊设置查看并保存。', '创意工坊', { timeOut: 12000 }); } catch { } return; }
        if (k === 'login' || k === 'rescue') {
          readChoice();
          if (!data.adultAsked) wait(visibilityChoice,100);
        }
        ui.acctBusy = false; ui.acct = ''; ui.acctHeld = null; ui.code = r?.rescue || ''; heminiSound.play('win'); draw(); toast({ signup: '账号已注册', login: '已登录', rescue: '密码已重设', repass: '密码已修改' }[k]); if (k !== 'repass') { await mineNow(); await syncNow(); } }
      catch (e) { if (gone || !ui) return; ui.acctBusy = false; no(Object.keys(e.fields || {})[0] || (k === 'repass' ? 'old' : k === 'rescue' ? 'code' : 'login'), e.message); }
    }
    async function syncNow(loud) { ui.syncing = true; if (!gone) draw(); try { const synced = await heminiCloud.sync(); if (synced && loud && !gone) toast('同步完成'); } catch (e) { if (!gone && e.code !== 'switched') toast('同步失败：' + e.message, true); } if (ui) ui.syncing = false; if (!gone) draw(); }
    const forget = () => { readChoice(); data.author = ''; data.authorOwner = ''; myWorks = []; myIds = new Set(); data.liked = []; persist(); };
    function acct(a) { if (a === 'coded') { ui.code = ''; Reflect.deleteProperty(data, 'rescue'); persist(); heminiSound.play('pick'); return draw(); } if (a === 'signup' && !heminiCloud.agreed) return terms(() => acct('signup')); const name = body.querySelector('.acct [name=login]')?.value; ui.acct = a; ui.acctHeld = a && name ? { login: name } : null; ui.acctWhy = ui.acctBad = ''; heminiSound.play('page'); draw(); body.querySelector('.acct input')?.focus(); }

    // ── 每一颗按钮 ──
    const ACCEPT = '.charx,.png,.webp,.jpeg,.jpg,.json,.txt,.md,.js,.mjs,.css,image/png,image/jpeg,image/webp,text/plain,application/json', PICS = 'image/jpeg,image/png,image/webp', pick = (k, accept, many) => { file.accept = accept; file.multiple = !!many; file.dataset.k = k; file.click(); }, copied = p => p?.then(() => toast('已复制'), () => toast('复制失败，请手动复制', true));
    const DO = {
      none() { }, close(a, b, e) { close(e); }, panel(a, b, e) { close(e); setTimeout(() => { if (!runtimeDisposed) openPanel(); }, 240); }, go: a => goto(a), home: () => goto('home'), back: () => leave(), leave: () => leave(), open: (a, b, e, btn) => open(a, btn), again() { net = net === 'load' ? net : 'off'; stockUp(); draw(); },
      cat(a) { if (ui.v === 'home' || ui.v === 'work') return visit({ v: 'browse', cat: +a, root: 'home' }); ui.cat = +a; ui.kind = ''; ui.many = BATCH; heminiSound.play('page'); draw({ turned: true }); }, kind(a) { ui.kind = a; ui.many = BATCH; heminiSound.play('page'); draw({ turned: true }); },
      order: a => visit({ v: 'browse', order: a, root: 'home' }), tag: a => visit({ v: 'browse', term: a, root: 'home' }), maker: a => visit({ v: 'browse', maker: a, root: ui.root || 'home' }), clear() { ui.cat = 0; ui.kind = ''; ui.term = ''; seek.value = ''; draw({ turned: true }); },
      rank(a) { if (ui.v !== 'rank') return visit({ v: 'rank', order: a, root: 'rank' }); ui.order = a; heminiSound.play('page'); draw({ turned: true }); }, slide: (a, b) => slide(a, +b), reel(a) { const el = body.querySelector('.reel'); if (!el) return; heminiSound.play('move', .4); el.scrollBy({ left: +a * el.clientWidth * .8, behavior: calm() ? 'instant' : 'smooth' }); },
      like: (a, b, e, btn, x) => x && favour('like', x, btn), save: (a, b, e, btn, x) => x && favour('save', x, btn), install: (a, b, e, btn, x) => x && apply('install', x, btn), toggle: (a, b, e, btn, x) => x && apply('toggle', x, btn), uninstall: (a, b, e, btn, x) => x && apply('uninstall', x, btn), roll: (a, b, e, btn, x) => x && apply('roll', x, btn), renew: () => void renew(), prefer: (a, b, e, btn, x) => x && doing(() => heminiWorks.prefer(x.id), '已优先使用「' + x.name + '」'),
      view: a => flipView(a), fold(a) { ui.folds.has(a) ? ui.folds.delete(a) : ui.folds.add(a); heminiSound.play('pick'); draw(); }, unfold(a, b) { ui.open.set(a, +b || 0); draw(); const el = body.querySelector('[data-key="raw-' + a + '"] :is(pre,.rd)'); if (el) el.scrollTop = 0; },
      copyPart(a) { const x = find(ui.id), b = ui.draft ? null : x?.shelf ? x : info.get(ui.id), t = ui.draft ? ui.draft.sample : x && b ? look.partsOf(x, b)[+a]?.content : ''; if (!t || !W.navigator.clipboard) return toast('无法复制，请手动复制。', true); copied(W.navigator.clipboard.writeText(t)); }, copy: a => copied(W.navigator.clipboard?.writeText(a)), reload: (a, b, e, btn, x) => void fill(x, true),
      speak(a) { const i = body.querySelector('[name=speak]'), t = i?.value.trim(); if (!t) return i?.focus(); allowed(async () => { try { const v = await heminiCloud.ask('POST', 'works/' + a + '/talks', { body: { text: t, name: signed() } }); info.get(a)?.talk.unshift(v); if (gone) return; i.value = ''; heminiSound.play('pick'); draw(); toast('评价已发表'); } catch (e) { if (!gone) toast(e.message, true); } }); },
      hush(a, b) { heminiCloud.ask('DELETE', 'talks/' + b).then(() => { const q = info.get(a); if (q) q.talk = q.talk.filter(t => t.id !== b); if (gone) return; heminiSound.play('pick'); draw(); }, e => { if (!gone) toast(e.message, true); }); },
      plea(a, b, e, btn) { const i = body.querySelector('[name=plea]'), t = i?.value.trim(); if (!t) return i?.focus(); btn.disabled = true; heminiCloud.ask('POST', 'works/' + a + '/recheck', { body: { text: t }, wait: 60000 }).then(async v => { if (v.ok) await mineNow(); if (gone) return; info.delete(a); draw(); fill(find(a), true); heminiSound.play(v.ok ? 'win' : 'bad'); toast(v.ok ? '复核通过，作品已上架' : v.why, !v.ok); }, err => { if (!gone) { draw(); toast(err.message, true); } }).finally(() => { btn.disabled = false; }); },
      report(a) { confirm({ title: '举报作品', ok: '提交', html: '<div class="report"><div class="chips" role="radiogroup">' + [['code', '代码有害'], ['minor', '涉及未成年人'], ['cover', '封面违规'], ['steal', '侵犯版权'], ['other', '其他']].map(([k, t], i) => '<label><input type="radio" name="why" value="' + k + '"' + (i ? '' : ' checked') + '><span>' + t + '</span></label>').join('') + '</div><textarea maxlength="300" placeholder="补充说明（可选）"></textarea></div>', run() { const why = ask.querySelector('[name=why]:checked').value, text = ask.querySelector('textarea').value; heminiCloud.ask('POST', 'works/' + a + '/report', { body: { why, text } }).then(() => { if (!gone) toast('已提交举报'); }, e => { if (!gone) toast(e.message, true); }); } }); },
      remove(a, b, e, btn, x) { if (x) confirm({ title: '删除作品', text: '将' + (x.shelf ? '从本机删除' : '从创意工坊下架并删除') + '「' + esc(x.name) + '」，无法恢复。' + (x.shelf ? '' : '已安装的玩家可以继续使用。'), ok: '删除', async run() { try { if (x.shelf) { await change(l => l.filter(y => y.id !== a)); discardMedia(x); } else { await heminiCloud.ask('DELETE', 'works/' + a); myWorks = myWorks.filter(y => y.id !== a); wares = wares.filter(y => y.id !== a); myIds.delete(a); } } catch (err) { if (!gone) toast('删除失败：' + (err.message || err), true); return; } Reflect.deleteProperty(drafts, a); saveDrafts(); if (gone) return; goto('own'); toast('作品已删除'); } }); },
      terms: () => terms(), tour: () => void (ui.draft ? Promise.resolve() : write(null)).then(() => ui?.lesson(true)), cli: () => confirm({ title: '使用命令行发布', wide: 1, calm: 1, no: '关闭', html: '<div class="cli"><p>适合使用命令行或 AI 助手发布作品，需要 Node.js 18 或更高版本。</p>' + [['下载工具', 'curl -O ' + heminiCloud.page('/hemini-workshop.mjs')], ['查看说明', 'node hemini-workshop.mjs guide'], ['发布作品', 'node hemini-workshop.mjs publish ./作品文件夹']].map(([t, c]) => '<div><span>' + t + '</span><code>' + esc(c) + '</code>' + act('copy|' + c, '复制', 'txt') + '</div>').join('') + '</div>' }),
      // 账号
      acct: a => acct(a), acctgo: a => void enter(a), sync: () => void syncNow(true), adult() { const flip_ = () => { rememberChoice(!data.adult); heminiSound.play('switch', data.adult ? 1 : 0); draw(); }; data.adult ? flip_() : allowed(flip_); }, signout: () => confirm({ title: '退出登录', text: '退出后，本机的预设方案、收藏和已安装的作品会保留，但不再同步。', ok: '退出登录', run() { heminiCloud.logout().then(ok => { if (!ok) return; forget(); if (!gone) { draw(); toast('已退出登录'); } }); } }),
      erase() { const t = '<p class="confirm-copy">将永久删除账号、同步内容、评价和点赞，并下架已发布的全部作品，无法恢复。本机的预设方案和已安装的作品不受影响。</p>'; confirm({ title: '注销账号', ok: '注销账号', html: t + (heminiCloud.me.login ? '<label class="field"><span>输入密码以确认</span><input name="pass" type="password" maxlength="60" autocomplete="current-password"></label>' : ''), run() { heminiCloud.close(ask.querySelector('[name=pass]')?.value || '').then(() => { forget(); if (!gone) { draw(); toast('账号已注销'); stockUp(); } }, e => { if (!gone) toast(e.message, true); }); } }); },
      // 发布页
      write: () => void write(null).then(() => ui?.lesson()), edit: (a, b, e, btn, x) => x && void write(x), export: (a, b, e, btn, x) => x && void out(x), publish: () => publish(), local: () => publish(true), load: () => pick('many', ACCEPT, true), bundle: () => pick('bundle', ACCEPT, true), upload: () => pick('cover', PICS), 'shot-add': () => pick('shots', PICS, true),
      art(a) { Object.assign(ui.draft, { art: +a, upload: null, cover: '', pic: '', face: '', autoCover: false, coverReceipt: null }); heminiSound.play('move', .5); draw(); }, start(a) { studio.begin(ui.draft, a); heminiSound.play('page'); draw(); body.querySelector('.stuff :is(textarea,input)')?.focus({ preventScroll: true }); }, restart() { const d = ui.draft, go = () => { resetContent(d); heminiSound.play('undo'); draw(); }; d.sample.trim() ? confirm({ title: '重新选择内容', text: '将清空当前作品内容，保留名称、介绍和截图。', ok: '清空并重选', run: go }) : go(); },
      set(a, b) { const d = ui.draft; if (a === 'adult') d.adult = !d.adult; else if (a === 'kind' && d.kind !== b) studio.begin(d, b); heminiSound.play('pick'); draw(); }, kit(a) { const k = heminiKits.get(a), d = ui.draft; if (!k || !d) return; Object.assign(d, { kit: a, sample: JSON.stringify({ name: k.name, state: k.state }, null, 1) }); if (!d.name.trim()) d.name = clip(k.name, 30); heminiSound.play('pick'); draw(); }, unpack(a) { const l = packed(ui.draft).slice(); l.splice(+a, 1); ui.draft.sample = repack(l); if (!l.length) studio.clear(ui.draft); heminiSound.play('pick'); draw(); },
      'req-add'(id) {
        const d = ui.draft;
        if (!d || sending || id===d.id || d.requires.includes(id) || d.requires.length>=12 || !shown().some(x=>x.id===id)) return;
        d.requires=[...d.requires,id]; ui.reqSearch=''; heminiSound.play('pick'); draw();
      },
      'req-remove'(id) {
        const d = ui.draft;
        if (!d || sending) return;
        d.requires=d.requires.filter(k=>k!==id); heminiSound.play('pick'); draw();
      },
      'shot-open': (a, b, e, btn) => viewer.open(shotsNow(), +a, btn), 'shot-up': a => swapShot(+a, +a - 1), 'shot-down': a => swapShot(+a, +a + 1), 'shot-remove'(a) { const d = ui.draft; if (!d || sending) return; d.shots = d.shots.filter((s, i) => i !== +a); heminiSound.play('pick'); draw(); },
      studio(a, b) { const d = ui.draft; if (!d || sending) return; if (a === 'base') return pick('base', '.json,application/json'); if (a === 'portrait') return void dressCover(d, () => !gone && ui.draft === d, true).then(() => { if (!gone) draw(); }); try { studio.action(d, a, b, body); heminiSound.play('pick'); draw(); } catch (err) { toast(err.message, true); } }
    };
    function swapShot(i, j) { const d = ui.draft; if (!d?.shots[i] || !d.shots[j] || i === j || sending) return; const l = d.shots.slice(), [s] = l.splice(i, 1); l.splice(j, 0, s); d.shots = l; heminiSound.play('move', .5); draw(); }
    root.addEventListener('click', e => {
      const b = e.target.closest?.('[data-act]'); if (!b || b.disabled) return; const [cmd, a, c] = b.dataset.act.split('|'); if (/^(open|shot-open)$/.test(cmd) && W.performance.now() < hush) return;
      if (cmd === 'no') return dismiss(); if (cmd === 'yes') { const f = yes; if (f && f() === false) return; if (ask.open && yes === f) unask(); return; } if (Object.hasOwn(DO, cmd)) DO[cmd](a, c, e, b, a && find(a));
    });

    // ── 填写 ── 打字时不重画正在写的那一格，别的地方（盒子、对照）稍等一下再跟上
    const later = ms => { clearTimeout(at); at = setTimeout(() => { if (!gone && ui.draft) draw(); }, ms); };
    root.addEventListener('input', e => {
      const t = e.target; if (t === seek) { if (!e.isComposing) search(); return; } if (t.name === 'findRequired') { ui.reqSearch=t.value; if(!e.isComposing) later(80); return; } if (t.name === 'author') { data.author = t.value.trim(); data.authorOwner = heminiCloud.me.id || ''; persist(); heminiCloud.rename(data.author); return; } t.closest('.agree')?.removeAttribute('data-miss'); const d = ui?.draft; if (!d) return;
      if (t.hasAttribute('data-caption')) { d.shots = d.shots.map((s, i) => i === +t.dataset.caption ? { ...s, caption: clip(t.value, 48) } : s); return; }
      if (t.dataset.wk) { if (t.tagName === 'SELECT') return; try { studio.set(d, t.dataset.wk, t.value); } catch (err) { if (!['rank', 'depth'].includes(t.dataset.wk)) toast(err.message, true); } return e.isComposing ? 0 : later(t.dataset.wk === 'find' ? 60 : 320); }
      if (t.name && Object.hasOwn(d, t.name)) { if (t.name === 'name') d.autoTitle = ''; d[t.name] = t.value; if (t === editor) edited = d.sample; later(t === editor ? 400 : 90); }
    });
    root.addEventListener('change', e => {
      const t = e.target, d = ui?.draft; if (t === file) { const l = [...file.files || []], k = file.dataset.k; file.value = ''; if (l.length) take(k === 'cover' || k === 'base' ? l[0] : l, k); return; } if (t.closest('.order')) { ui.order = t.value; heminiSound.play('page'); return draw({ turned: true }); }
      if (d && !sending && t.hasAttribute('data-wk')) try { studio.set(d, t.dataset.wk, t.value); if (t.tagName === 'SELECT' || t.dataset.wk === 'raw') draw(); } catch (err) { toast(err.message, true); }
    });
    root.addEventListener('compositionend', e => { if (e.target === seek) search(); else if (ui?.draft && e.target.dataset?.wk) later(120); });
    // 粘贴：图片当截图；把整份酒馆文件的内容贴进来，也按文件认
    root.addEventListener('paste', e => { const d = ui?.draft; if (!d || sending) return; const pics = [...e.clipboardData?.files || []].filter(f => /^image\//.test(f.type)); if (pics.length) { e.preventDefault(); return void take(pics, 'shots'); } if (e.target.name !== 'sample' || e.target.value.trim()) return; const t = e.clipboardData?.getData('text') || ''; if (!/^\s*[[{]/.test(t)) return; try { if (typeof JSON.parse(t) !== 'object') return; } catch { return; } e.preventDefault(); void take([new W.File([t], '粘贴的内容.json', { type: 'application/json' })], 'many'); });
    let dragged = -1; const spotOf = e => e.target.closest?.('.pics') ? 'shots' : e.target.closest?.('.wr-c') ? 'cover' : 'many', glow = k => { for (const [q, s] of [['shots', '.sh-add,.pics'], ['cover', '.wr-c'], ['many', '.stuff']]) for (const n of body.querySelectorAll(s)) n.toggleAttribute('data-drop', q === k); };
    root.addEventListener('dragstart', e => { const f = e.target.closest?.('.reel.edit figure'); if (!f) return; dragged = [...f.parentNode.children].indexOf(f); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', ''); }); root.addEventListener('dragend', () => { dragged = -1; });
    root.addEventListener('dragover', e => { if (!ui?.draft) return; if (dragged >= 0 && e.target.closest?.('.reel.edit figure')) return e.preventDefault(); if (!e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); e.stopPropagation(); glow(spotOf(e)); }); root.addEventListener('dragleave', e => { if (!e.relatedTarget || !root.contains(e.relatedTarget)) glow(''); });
    root.addEventListener('drop', e => { if (!ui?.draft) return; const f = e.target.closest?.('.reel.edit figure'); if (dragged >= 0 && f) { e.preventDefault(); swapShot(dragged, [...f.parentNode.children].indexOf(f)); dragged = -1; return; } if (!e.dataTransfer?.files.length) return; e.preventDefault(); e.stopPropagation(); glow(''); const k = spotOf(e), l = [...e.dataTransfer.files]; take(k === 'cover' ? l[0] : l, k); });
    // 封面解不开（比如很旧的浏览器）：换成自动排的那张
    root.addEventListener('error', e => { const i = e.target; if (i?.nodeName === 'IMG' && i.dataset.for !== undefined) { const x = find(i.dataset.for); if (x) { i.removeAttribute('data-for'); i.src = autoSrc(x); } } }, true);
    dlg.addEventListener('submit', e => { e.preventDefault(); if (e.target.classList.contains('speak')) DO.speak(ui.id); if (e.target.classList.contains('plea')) e.target.querySelector('[data-act]').click(); if (e.target.dataset.form) enter(e.target.dataset.form); });

    // ── 搜索 ── 打字就出结果；空着点进去，给几个常用标签
    function search() { const t = seek.value.trim(); hint.hidden = !!t; if (t === ui.term) return; if (!['browse', 'saved', 'installed'].includes(ui.v) || ui.maker) { if (t) visit({ v: 'browse', term: t, root: 'home' }, { sound: '' }); return; } ui.term = t; ui.many = BATCH; if (ui.cat && !list().length && list({ ...ui, cat: 0, kind: '' }).length) { ui.cat = 0; ui.kind = ''; } draw(); page.scrollTop = 0; }      // 这一类里没有、别处有的，直接看全部
    function tips() { if (seek.value.trim()) return; const m = new Map(); for (const x of shown()) for (const k of String(x.keywords || '').split(/\s+/)) if (k && !CATS.includes(k)) m.set(k, (m.get(k) || 0) + 1 + weekly(x) / 4000); if (!m.size) return; hint.innerHTML = '<small>常用标签</small><p class="tags">' + [...m].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k]) => act('tag|' + k, esc(k))).join('') + '</p>'; hint.hidden = false; }
    seek.addEventListener('focus', tips); dlg.addEventListener('pointerdown', e => { if (!e.target.closest('.seek')) hint.hidden = true; });

    // ── 按键 ── 工坊开着的时候，按键全归它，不漏到底下的酒馆。挂在最外面，这样焦点掉了快捷键也照样能用
    function near(d) {
      const all = [...body.querySelectorAll('.g-box,.rk-b,.bay,.maker')].filter(b => { const r = b.getBoundingClientRect(); return r.width && r.right > 60 && r.left < W.innerWidth; }), t = root.activeElement; if (!all.includes(t)) return all.find(b => b.getBoundingClientRect().top > 76); const c = q => { const r = q.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, [x, y] = c(t); let best = null, m = 1e9;
      for (const b of all) { if (b === t) continue; const [u, v] = c(b), dx = u - x, dy = v - y, side = d === 'l' || d === 'r', far_ = d === 'l' ? -dx : d === 'r' ? dx : d === 'u' ? -dy : dy, off = side ? Math.abs(dy) : Math.abs(dx); if (far_ < 8 || side && off > 60) continue; const s = far_ + off * 2; if (s < m) { m = s; best = b; } } return best;
    }
    const picking = () => { try { return !!root.querySelector('select:open'); } catch { return false; } };
    const keys = e => {
      if (heminiPick.open) return; if (picking()) return e.stopImmediatePropagation();   // 下拉展开着，上下键和回车归它
      if (gone) return; e.stopImmediatePropagation(); if (e.isComposing) return; const t = root.activeElement, typing = t?.matches?.('input:not([type=file]),textarea,select'); if (viewer.keys(e)) return; if (ask.open) { if (e.key === 'Escape') { e.preventDefault(); dismiss(); } return; } if (coach && e.key === 'Escape') { e.preventDefault(); coach.stop(); return; }
      if (e.key === 'Escape') { e.preventDefault(); if (t === seek) { const had_ = !!seek.value; seek.value = ''; hint.hidden = true; seek.blur(); if (had_ && ui.term) search(); return; } if (typing) return t.blur(); if (ui.acct) return acct(''); if (ui.draft || ui.v === 'work' || ui.maker || ui.trail.length && ui.v === 'browse') return leave(); return close(); }
      if (e.metaKey || e.ctrlKey || e.altKey) return; if (e.key === '/' && !typing) { e.preventDefault(); seek.focus(); return seek.select(); } if (e.key === 'Enter' && t === seek) { e.preventDefault(); hint.hidden = true; near()?.focus(); return; } if (typing) return; if (/^[1-6]$/.test(e.key)) return goto(RAIL[e.key - 1][0]);
      const d = { ArrowLeft: 'l', ArrowRight: 'r', ArrowUp: 'u', ArrowDown: 'd' }[e.key], way = d === 'l' ? -1 : 1, side = d === 'l' || d === 'r'; if (!d) return; if (turn && t === turn.el && side) { e.preventDefault(); return turn.step(way); } if (ring && ui.v === 'home' && page.scrollTop < 260 && side && !t?.closest?.('.aisle,.case,.boards')) { e.preventDefault(); return void ring.step(way); } if (ui.v === 'settings' || ui.draft) return;
      const n = near(d); if (n) { e.preventDefault(); n.focus({ preventScroll: true }); n.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: calm() ? 'instant' : 'smooth' }); heminiSound.play('move', .5); }
    }, mute = e => { if (!gone) e.stopImmediatePropagation(); }, HOOKS = [['keydown', keys], ['keyup', mute], ['keypress', mute]], unhook = () => { for (const [k, f] of HOOKS) W.removeEventListener(k, f, true); }; for (const [k, f] of HOOKS) W.addEventListener(k, f, true);
    dlg.addEventListener('cancel', e => e.preventDefault()); ask.addEventListener('cancel', e => { e.preventDefault(); dismiss(); });
    // 指着哪只盒子，哪只就朝你转过来一点
    if (hover) dlg.addEventListener('pointermove', e => { street.point(e.clientX / W.innerWidth * 2 - 1, e.clientY / W.innerHeight * 2 - 1); const b = e.target.closest?.('.good,.pod,.hold[data-on]')?.querySelector('.box'); if (!b) return; const r = b.getBoundingClientRect(); b.style.setProperty('--ry', ((e.clientX - r.left) / r.width * 2 - 1).toFixed(2)); b.style.setProperty('--rx', ((e.clientY - r.top) / r.height * 2 - 1).toFixed(2)); }, { passive: true });
    const size = new W.ResizeObserver(() => { if (gone) return; street.size(); ring?.place(); turn?.place(); measure(); reel(); gaze(); }); size.observe(dlg);

    // 开着的时候每几秒看一眼本机的清单：命令行放了新作品，货架上自己就多出一件
    let watching = 0, first = true, moved0 = false; const tell = l => { ui.came = new Set(l.map(x => x.id)); draw(); ui.came = null; heminiSound.play('drop'); toast(l.length > 1 ? '本机新增 ' + l.length + ' 件作品' : '本机作品已更新：' + l[0].name); };
    async function peek() {
      if (gone) return; try { if (!D.hidden && !ui.draft && !sending) { const was = new Map(stock.map(x => [x.id, x.version])), diff = await alone(pull); if (gone) return; if (!moved0 && old?.own?.length) { moved0 = true; await migrate(); if (gone) return; draw(); } else if (diff) { const came = stock.filter(x => was.get(x.id) !== x.version); if (ui.v === 'work' && !find(ui.id)) goto('own'); else if (first || !came.length) draw(); else tell(came); } first = false; } }
      catch (e) { if (first) console.warn('[Hemini 工坊] 无法读取本机作品：' + (e.message || e)); first = false; } finally { if (!gone) watching = setTimeout(peek, 4000); }
    }

    // 窗口和同色底层一起淡入淡出。只给独立光圈做缩放，避免整窗逐帧裁切时闪回聊天页。
    const tap = tapNow(), from = tap ? { x: tap.x, y: tap.y } : null;
    function close(e) {
      if (gone) return; keepDraft(); const p = from || { x: W.innerWidth / 2, y: W.innerHeight / 2 }, r = [...body.querySelectorAll('.good .box,.hold .box,.aisle,.board,.sheet,.buy,.spin .box,.pod .box')].map(b => b.getBoundingClientRect()).filter(q => q.width > 20 && q.top < W.innerHeight - 10 && q.bottom > 80 && q.left < W.innerWidth && q.right > 0).slice(0, 26); heminiSound.play('close'); heminiFx.shatter(r, host, e?.clientX || e?.clientY ? { x: e.clientX, y: e.clientY } : p); gone = true; unhook(); if (calm()) return end();
      // 淡入期间立刻关窗，底层也从当前亮度开始退出。
      const opacity = W.getComputedStyle(dlg).opacity;
      dlg.style.setProperty('--ml-floor-start', W.getComputedStyle(dlg, '::backdrop').opacity || opacity);
      releaseFlight(); ui.leaving = true; host.id = 'hemini-shop-host-out'; free(); street.leave(); dlg.style.pointerEvents = 'none'; dlg.setAttribute('data-shut', '');
      const exit = dlg.animate([{ opacity }, { opacity: 0 }], { duration: 220, easing: 'ease-in', fill: 'both' });
      exit.finished.then(end, end);
    }
    let freed = false, ended = false; function free() { if (freed) return; freed = true; lower(); sitBack(back); }
    function end() { if (ended) return; ended = gone = true; releaseFlight(); free(); unhook(); clearTimeout(timer); clearTimeout(at); clearTimeout(watching); size.disconnect(); far.disconnect(); viewer.stop(); coach?.stop(); ring?.stop(); turn?.stop(); street.end(); heminiForm.stop(); try { ask.open && ask.close(); dlg.open && dlg.close(); } catch { } host.remove(); ui = null; }
    ui.end = end; if (!calm()) { dlg.setAttribute('data-open', ''); dlg.setAttribute('data-fade', ''); } if (lite) ease(); draw();
    // 只让进门时就摆好的展台和货架依次亮起。网络清单稍后才到时，作品直接接替加载画面。
    if (ring && dlg.hasAttribute('data-open')) dlg.setAttribute('data-staged', '');
    const lower = heminiForm.raise(dlg); dlg.focus({ preventScroll: true }); street.size(); gaze(true); measure();

    // ── 第一次进入工坊：确认条例、选择内容范围，再提供注册入口。
    const SHOP_SEEN = 'hemini-guide-shop-v1', PUB_SEEN = 'hemini-guide-shop-pub-v1', met = k => { try { return W.localStorage.getItem(k) === '1'; } catch { return true; } }, meet = k => { try { W.localStorage.setItem(k, '1'); } catch { } };
    const join = () => { meet(SHOP_SEEN); if (gone || heminiCloud.me.login || ui.draft) return; const T = COACH_TEXT.shop.join; confirm({ title: T.title, text: esc(T.lead), ok: T.yes, no: T.no, calm: 1, run() { goto('settings'); acct('signup'); } }); };
    ui.lesson = force => { if (coach || gone || !ui.draft || !force && met(PUB_SEEN)) return; meet(PUB_SEEN); const step = (s, side) => ({ at: () => body.querySelector(s), side, enter: () => body.querySelector(s)?.scrollIntoView({ block: 'center' }) }), wide = W.innerWidth > 1160; wait(() => { if (!coach && ui.draft) coach = heminiCoach.run({ root: dlg, words: COACH_TEXT.shop, steps: [step('.stuff', wide ? 'left' : 'bottom'), step('.intro', wide ? 'left' : 'bottom'), step('[data-act="publish"]', 'top')], onEnd() { coach = null; } }); }, 650); };
    const invite = () => { if (!met(SHOP_SEEN) && ui.v === 'home') wait(() => { if (!ask.open && ui.v === 'home') join(); }, 700); };
    function visibilityChoice() {
      if (gone) return;
      if (data.adultAsked) return invite();
      if (ask.open) return wait(visibilityChoice, 300);
      function choose(show) {
        rememberChoice(show);
        ui.spin = 0; draw(); invite();
      }
      confirm({title:'显示成人向作品吗？', text:'仅当你已满 18 岁且所在地允许时，才可选择显示。以后可以在工坊设置中更改。',
        calm:true, focusNo:true, ok:'已满 18 岁，显示', no:'不显示', run:()=>choose(true), decline:()=>choose(false)});
    }
    if (!heminiCloud.agreed) wait(() => terms(() => wait(visibilityChoice, 100)), calm() ? 60 : 900);
    else if (!data.adultAsked) wait(visibilityChoice, calm() ? 50 : 760);
    else invite();
    locateAddon(); stockUp(); peek(); heminiSound.play('open'); if (calm()) return;
    street.enter(); ring?.unfold(); wait(() => pulse(1100), 120); const p = from || { x: W.innerWidth / 2, y: W.innerHeight / 2 }, R = Math.hypot(Math.max(p.x, W.innerWidth - p.x), Math.max(p.y, W.innerHeight - p.y)) + 20, o = { duration: 760, easing: 'cubic-bezier(.45,0,.12,1)' };
    dlg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
    const gate = D.createElement('i'); gate.className = 'gate'; gate.style.cssText = 'left:' + (p.x - 320) + 'px;top:' + (p.y - 320) + 'px'; dlg.append(gate); const shut = () => gate.remove(); const halo = [{ transform: 'scale(0)', opacity: 1 }, { transform: 'scale(' + (R / 320).toFixed(4) + ')', opacity: 0 }];
    gate.animate(halo, { ...o, fill: 'both' }).finished.then(shut, shut); wait(() => { dlg.removeAttribute('data-open'); dlg.removeAttribute('data-staged'); }, 1500);
    // 下面的内容等开门的动画走完、浏览器闲下来再摆；玩家先往下滚了就马上摆
    const more = () => { if (gone || !part) return; part = false; page.removeEventListener('scroll', more); if (ui.v === 'home') draw(); }; page.addEventListener('scroll', more, { passive: true, once: true }); wait(() => { W.requestIdleCallback ? W.requestIdleCallback(more, { timeout: 600 }) : more(); }, 1000);
  }
  cleanupFns.push(() => ui?.end());
  // 先把本机的清单读好，打开工坊时直接就有
  { const t = setTimeout(() => { if (!runtimeDisposed) alone(pull).catch(() => { }); }, 2500); cleanupFns.push(() => clearTimeout(t)); }
  // 装着作品的，开酒馆后悄悄问一次：有没有哪件被撤下。登录过的顺带同步
  { const t = setTimeout(() => { if (runtimeDisposed || net !== 'idle') return; data ||= restore(); if (Object.keys(heminiWorks.items()).length) stockUp().then(() => { net = 'idle'; }); if (heminiCloud.me.login) heminiCloud.sync().catch(() => { }); }, 15000); cleanupFns.push(() => clearTimeout(t)); }
  // 跟着账号走的：预设方案；收藏和装过什么
  heminiCloud.share('kits', { pack: heminiKits.pack, merge: heminiKits.merge });
  heminiCloud.share('shop', {
    pack: () => { const v = restore(); return { v: 1, saved: v.saved, marks: v.marks || {}, items: Object.fromEntries(Object.values(heminiWorks.items()).filter(x => !x.id.startsWith('my-')).map(x => [x.id, { version: x.version, name: x.name, at: x.at }])) }; },
    merge: far => { const v = restore(), t = { ...v.marks }; for (const [id, at] of Object.entries(far?.marks || {})) if (Number.isFinite(at) && Math.abs(at) > Math.abs(t[id] || 0)) t[id] = at; v.marks = Object.fromEntries(Object.entries(t).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 600)); v.saved = [...new Set([...v.saved, ...(Array.isArray(far?.saved) ? far.saved : [])])].filter(id => /^[a-z0-9-]{4,24}$/.test(id) && !(t[id] < 0)); heminiWorks.keep(); }
  }); cleanupFns.push(heminiKits.onChange(remote => { if (!remote) heminiCloud.soon(); }));
  return { show, get open() { return !!ui; }, showAddon };
})();
runtimeHandle.openShop = () => heminiShop.show();

// 专用插件独立安装。上架时只需填入创意工坊分配的正式作品编号。
const heminiAddon = (() => {
  const workId = 'w7di3jm2knzy';
  const entry = () => D.getElementById('tt-repro-open') || D.getElementById('tt-repro-quick');
  function hasScript(list) {
    return Array.isArray(list) && list.some(s => s?.type === 'folder' ? hasScript(s.scripts)
      : s?.id === 'hemini-'+workId+'-0-0' || s?.id === '5a29ecf0-bd74-4181-bda6-2a8f537c11bc' ||
        (typeof s?.content === 'string' && s.content.includes('tt-repro.instance') && s.content.includes('tt-repro-panel')));
  }
  function installed() {
    if (entry() || typeof W[Symbol.for('tt-repro.instance')] === 'function' || (workId && heminiWorks.get(workId))) return true;
    const ctx = adapter.getST(), settings = ctx?.extensionSettings;
    if (hasScript(settings?.tavern_helper?.script?.scripts)) return true;
    return ctx?.getExtensionManifest?.('tt-repro')?.display_name === 'Hemini破限';
  }
  function open() {
    if (runtimeDisposed) return;
    const button = entry();
    if (button) return button.click();
    if (!installed() || heminiWorks.get(workId)?.pulled) return heminiShop.showAddon();
    W.toastr?.info('已安装，请在酒馆助手的全局脚本或扩展管理中启用 Hemini破限。', 'Hemini');
  }
  return { workId, installed, open };
})();
