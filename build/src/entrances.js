// ── 入口 ── 从哪儿都能把系统菜单叫出来：顶栏两端、最新回复下面的底栏、魔法棒菜单、能随手拖的悬浮钮、输入框上面那条线，还有 /hemini。
// 这里只管这几个入口开没开、摆在哪儿，存在这台设备上。底栏折叠、亲密挡位、消息和预设都归原来的模块。
const heminiEntrances = (() => {
  const key = 'hemini-panel-entries-v1';
  const ids = ['nav', 'bar', 'wand', 'float', 'top'];
  // 悬浮钮和输入框上面那条，从有这份设置的第一版（1.1.4）起就是默认关，所以存着“开”的一定是玩家自己开的，照旧留着
  const initial = { nav: true, wand: true, bar: true, float: false, top: false, x: 1, y: .62 };
  const state = { ...initial };
  const clamp = n => Math.min(1, Math.max(0, n));
  let floatHost, topHost, drag, letGo, frame, watch, disposed = false, slash = false, ignoreClick = 0;
  try {
    const saved = JSON.parse(W.localStorage.getItem(key) || 'null');
    for (const id of ids) if (typeof saved?.[id] === 'boolean') state[id] = saved[id];
    // 魔法棒菜单是保底的入口，不能关；以前关掉过的也放回来
    state.wand = true;
    if (Number.isFinite(saved?.y)) state.y = clamp(saved.y);
    if (Number.isFinite(saved?.x)) state.x = clamp(saved.x);
    else if (saved) {
      // 旧版只能贴着左右两边，上下的比例按去掉顶栏和输入框的那一段算；换算过来，钮还在原来的地方
      state.x = saved.side === 'left' ? 0 : 1;
      state.y = clamp((64 + (W.innerHeight - 204) * state.y) / (W.innerHeight - 52));
    }
  } catch { }
  const save = () => {
    try { W.localStorage.setItem(key, JSON.stringify(state)); }
    catch { notifyPanelToast(GUIDE_TEXT.localChange, true); }
  };
  const css = /* @entry-css */"", navCss = /* @nav-css */"";
  // 每个入口后面都是这三扇门
  const free = () => !runtimeDisposed && !activeTeardown && !heminiShop.open;
  const GO = {
    panel: { icon: 'emblem', name: 'Hemini 设置', run: () => { if (free()) openPanel(); } },
    shop: { icon: 'shop', name: '创意工坊', run: () => { if (free()) heminiShop.show(); } },
    files: { icon: 'memory', name: '剧情档案', run: () => { if (free()) summaryEngine.openModal(); } },
  };
  const press = (btn, fn) => {
    btn.addEventListener('click', fn);
    btn.addEventListener('keydown', e => { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); e.stopPropagation(); fn(e); });
  };

  // ── 顶栏两端 ── 左边 Hemini，右边创意工坊，中间还是酒馆自己的图标。
  // 节点放在酒馆的顶栏里，这样换什么主题都跟着走；浮城主题另外给它们画样子。
  const navs = {};
  function navNode(kind) {
    const go = GO[kind === 'shop' ? 'shop' : 'panel'], n = D.createElement('div');
    n.id = 'hemini-nav-' + kind; n.className = 'hemini-nav'; n.tabIndex = 0;
    n.setAttribute('role', 'button'); n.setAttribute('aria-label', go.name); n.title = go.name;
    n.innerHTML = '<i>' + svgIcon(go.icon) + '</i><span>' + (kind === 'shop' ? '创意工坊' : 'Hemini') + '</span>';
    press(n, e => { e.stopPropagation(); go.run(); });
    return n;
  }
  let navWatch = null, navMoves = 0;
  function mountNav() {
    const bar = D.getElementById('top-settings-holder');
    if (!state.nav || !bar) { for (const k of Object.keys(navs)) { navs[k].remove(); delete navs[k]; } navWatch?.disconnect(); navWatch = null; return; }
    if (!D.getElementById('hemini-nav-css')) { const s = D.createElement('style'); s.id = 'hemini-nav-css'; s.textContent = navCss; D.head.append(s); }
    navs.panel ||= navNode('panel'); navs.shop ||= navNode('shop');
    if (bar.firstElementChild !== navs.panel) bar.prepend(navs.panel);
    if (bar.lastElementChild !== navs.shop) bar.append(navs.shop);
    // 别的扩展后来也往顶栏加图标时，两端还是这两颗。最多让几次，免得和别人抢来抢去
    if (!navWatch && W.MutationObserver) { navWatch = new W.MutationObserver(() => { if (navMoves < 8 && state.nav && (bar.firstElementChild !== navs.panel || bar.lastElementChild !== navs.shop)) { navMoves++; mountNav(); } }); navWatch.observe(bar, { childList: true }); }
  }

  // ── 悬浮钮和横条 ──
  function make(kind) {
    const node = D.createElement('div');
    node.id = 'hemini-entry-' + kind;
    const root = node.attachShadow({ mode: 'open' }), style = D.createElement('style');
    style.textContent = css;
    root.append(style);
    if (kind === 'top') {
      const row = D.createElement('div'); row.className = 'top';
      row.innerHTML = '<button type="button" data-go="panel" aria-label="Hemini 设置"><span>' + svgIcon('emblem') + '<b>Hemini</b></span></button><button type="button" data-go="shop" aria-label="创意工坊"><span>' + svgIcon('shop') + '<b>创意工坊</b></span></button>';
      for (const b of row.children) press(b, () => GO[b.dataset.go].run());
      root.append(row);
      return node;
    }
    const btn = D.createElement('button');
    btn.type = 'button'; btn.className = 'float';
    btn.setAttribute('aria-label', GUIDE_TEXT.badge); btn.title = '';
    btn.innerHTML = '<span>' + svgIcon('emblem') + '</span><b>' + GO.panel.name + '</b>';
    // 停在上面一会儿，边上垂下来一串：工坊、剧情档案。直接点还是打开面板
    const chain = D.createElement('div'); chain.className = 'chain';
    chain.innerHTML = '<i></i>' + ['shop', 'files'].map((k, i) => '<button type="button" data-go="' + k + '" style="--n:' + i + '"><span>' + svgIcon(GO[k].icon) + '</span><b>' + GO[k].name + '</b></button>').join('');
    for (const b of chain.querySelectorAll('button')) press(b, () => { node.removeAttribute('data-open'); GO[b.dataset.go].run(); });
    let soon = 0; const hover = on => { W.clearTimeout(soon); soon = W.setTimeout(() => { if (drag || disposed) return; node.toggleAttribute('data-open', on); }, on ? 130 : 280); };
    node.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') hover(true); });
    node.addEventListener('pointerleave', () => hover(false));
    node.addEventListener('focusin', () => { if (btn.matches(':focus-visible')) hover(true); });
    node.addEventListener('focusout', () => hover(false));
    btn.addEventListener('click', e => { if (e.detail && W.performance.now() < ignoreClick) return; node.removeAttribute('data-open'); GO.panel.run(); });
    // 拖的时候在整个窗口上跟着，不靠钮自己抓住指针：别的扩展截走一次信号，就会松手、丢掉位置。怎么结束都停在当前的地方，不退回去
    btn.addEventListener('dragstart', e => e.preventDefault());
    btn.addEventListener('pointerdown', e => {
      if (e.button !== 0 || e.isPrimary === false) return;
      if (drag) finish();
      ignoreClick = 0;
      const r = node.getBoundingClientRect();
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: e.clientX - r.left, dy: e.clientY - r.top, room: bounds(), moved: false };
      try { btn.setPointerCapture(e.pointerId); } catch { }
      W.addEventListener('pointermove', follow, true); for (const n of ENDS) W.addEventListener(n, end, true);
    });
    const ENDS = ['pointerup', 'pointercancel'];
    const follow = e => {
      if (!drag || drag.id !== e.pointerId) return;
      if (e.pointerType === 'mouse' && !(e.buttons & 1)) return finish();      // 松手那一下没收到，下一次移动就知道了
      if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 7) return;
      drag.moved = true; node.removeAttribute('data-open');
      const { left, top, w, h } = drag.room;
      state.x = clamp((e.clientX - drag.dx - left) / w);
      state.y = clamp((e.clientY - drag.dy - top) / h);
      place(drag.room);
    };
    const finish = () => {
      W.removeEventListener('pointermove', follow, true); for (const n of ENDS) W.removeEventListener(n, end, true);
      const was = drag; drag = null; if (!was) return;
      if (was.moved) { ignoreClick = W.performance.now() + 550; save(); }
      place();
    };
    // 鼠标还按着就收到“取消”，多半是别的扩展或系统插了一手：先不松，接着跟；真松开了，下一次移动会发现
    const end = e => { if (drag && drag.id === e.pointerId && !(e.type === 'pointercancel' && e.pointerType === 'mouse')) finish(); };
    letGo = finish;
    btn.addEventListener('keydown', e => {
      const go = { ArrowLeft: [-.06, 0], ArrowRight: [.06, 0], ArrowUp: [0, -.06], ArrowDown: [0, .06] }[e.key];
      if (!go) return;
      state.x = clamp(state.x + go[0]); state.y = clamp(state.y + go[1]);
      e.preventDefault(); e.stopPropagation(); save(); place();
    });
    root.append(chain, btn);
    return node;
  }
  // 能停的范围是整个看得见的窗口，减去钮自己的大小。位置记的是这个范围里的比例，窗口怎么变都不会跑出去
  function bounds() {
    const v = W.visualViewport;
    return { left: v?.offsetLeft || 0, top: v?.offsetTop || 0, w: Math.max(1, (v?.width || W.innerWidth) - floatHost.offsetWidth), h: Math.max(1, (v?.height || W.innerHeight) - floatHost.offsetHeight) };
  }
  function place(room) {
    if (!floatHost?.isConnected) return;
    const { left, top, w, h } = room || bounds();
    // 在哪半边，名字和垂下来的那串就往另外半边长
    floatHost.dataset.side = state.x < .5 ? 'left' : 'right';
    floatHost.toggleAttribute('data-low', state.y > .5);
    floatHost.style.setProperty('--hm-left', Math.round(left + w * state.x) + 'px');
    floatHost.style.setProperty('--hm-top', Math.round(top + h * state.y) + 'px');
  }
  // 酒馆或浮城换了昼夜，浮着的这两样跟着换
  function retone() { for (const n of [floatHost, topHost]) if (n) applyTheme(n); }
  function resize() {
    if (!frame && floatHost) frame = W.requestAnimationFrame(() => { frame = 0; place(); });
  }

  // ── 魔法棒菜单 ── Hemini 那一项由面板脚本自己挂，这里给它换上标志，并在它下面接一项创意工坊
  const SHOP_ITEM = 'hemini_ext_menu_shop';
  function applyWand(node) {
    if (!node) return;
    for (const n of [node, D.getElementById(SHOP_ITEM)]) if (n) { n.hidden = !state.wand; if (!state.wand) n.style.setProperty('display', 'none', 'important'); else n.style.removeProperty('display'); }
  }
  function dressWand() {
    const item = D.getElementById(MENU_ITEM_ID); if (!item?.isConnected) return;
    const mark = (n, k) => { const i = n.querySelector('i'); if (i && !i.querySelector('svg')) { i.className = 'hemini-menu-ico'; i.innerHTML = svgIcon(GO[k].icon); i.querySelector('svg').style.cssText = 'display:block;width:1.15em;height:1.15em;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linejoin:round;stroke-linecap:round'; } };
    mark(item, 'panel');
    if (!D.getElementById(SHOP_ITEM)) {
      const n = D.createElement('div'); n.id = SHOP_ITEM; n.className = item.className; n.tabIndex = 0; n.setAttribute('role', 'listitem'); n.title = GO.shop.name;
      n.innerHTML = '<i></i><span>' + GO.shop.name + '</span>'; mark(n, 'shop');
      // 点击要让它冒上去，酒馆才会自己收起菜单、并记得已经收了
      press(n, e => { if (e.type === 'keydown') D.documentElement.click(); GO.shop.run(); });
      item.after(n);
    }
    applyWand(item);
  }

  function mount() {
    if (disposed || !D.body) return;
    mountNav(); dressWand();
    if (state.float) {
      floatHost ||= make('float');
      if (!floatHost.isConnected) D.body.appendChild(floatHost);
      applyTheme(floatHost); place();
    } else if (floatHost) {
      letGo?.();
      floatHost.remove(); floatHost = null;
    }
    const form = D.getElementById('send_form');
    if (state.top && form?.parentNode) {
      topHost ||= make('top');
      if (form.previousElementSibling !== topHost) form.before(topHost);
      applyTheme(topHost);
    } else if (topHost) {
      topHost.remove(); topHost = null;
    }
    // 只观察输入区本身的挂载与替换，流式消息不会触发入口重绘。
    const target = D.getElementById('form_sheld') || D.getElementById('sheld') || D.body;
    if (state.top && W.MutationObserver && watch?.target !== target) {
      watch?.observer.disconnect();
      const observer = new W.MutationObserver(() => {
        const now = D.getElementById('send_form');
        if (now?.previousElementSibling !== topHost || !target.isConnected || !topHost) mount();
      });
      observer.observe(target, { childList: true, subtree: !form });
      if (target.parentNode && target !== D.body) observer.observe(target.parentNode, { childList: true });
      watch = { target, observer };
    } else if (!state.top) { watch?.observer.disconnect(); watch = null; }
  }
  // 魔法棒菜单一直都在：别的全关了，换了主题、换到手机上，也还有一处能打开面板
  const isLocked = id => id === 'wand';
  function toggle(id) {
    if (!ids.includes(id) || disposed || isLocked(id)) return;
    state[id] = !state[id];
    save(); mount();
    if (id === 'bar') quickBar.renderOnly();
  }
  function target(id) {
    if (!state[id]) return null;
    if (id === 'nav') return navs.panel;
    if (id === 'wand') return D.getElementById('extensionsMenuButton');
    if (id === 'bar') return D.getElementById(QUICKBAR_HOST_ID)?.shadowRoot?.querySelector('[data-qb="panel"]');
    return (id === 'float' ? floatHost : topHost)?.shadowRoot?.querySelector(id === 'float' ? '.float' : 'button');
  }
  function start() {
    readSavedTheme();
    const windows = [W, W.visualViewport].filter(Boolean);
    for (const view of windows) view.addEventListener('resize', resize);
    // 魔法棒菜单是酒馆晚一点才造出来的
    cleanupFns.push(heminiTone.watch(retone));
    let tries = 0; const late = W.setInterval(() => { if (disposed || ++tries > 40 || D.getElementById(SHOP_ITEM)) return W.clearInterval(late); dressWand(); }, 500);
    cleanupFns.push(() => {
      disposed = true; letGo?.(); W.clearInterval(late); navWatch?.disconnect();
      for (const view of windows) view.removeEventListener('resize', resize);
      if (frame) W.cancelAnimationFrame(frame);
      watch?.observer.disconnect();
      for (const n of [topHost, floatHost, navs.panel, navs.shop, D.getElementById('hemini-nav-css'), D.getElementById(SHOP_ITEM)]) n?.remove();
    });
    mount();
  }
  return { ids, has: id => state[id], toggle, target, start, mount, applyWand, isLocked,
    help: () => slash ? GUIDE_TEXT.entryHelp : GUIDE_TEXT.keepOne, registerSlash: () => { slash = true; } };
})();
