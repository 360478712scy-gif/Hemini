// 面板入口只保存这台设备的选择。底栏折叠、亲密档、消息和预设都由原来的模块拥有。
const heminiEntrances = (() => {
  const key = 'hemini-panel-entries-v1';
  const ids = ['wand', 'bar', 'float', 'top'];
  const initial = { wand:true, bar:true, float:false, top:false, side:'right', y:.62 };
  const state = { ...initial };
  const clamp = n => Math.min(1, Math.max(0, n));
  let floatHost, topHost, drag, frame, watch, disposed = false, slash = false;
  let ignoreClick = 0;
  try {
    const saved = JSON.parse(W.localStorage.getItem(key) || 'null');
    for (const id of ids) if (typeof saved?.[id] === 'boolean') state[id] = saved[id];
    if (saved?.side === 'left') state.side = 'left';
    if (Number.isFinite(saved?.y)) state.y = clamp(saved.y);
  } catch {}
  const save = () => {
    try { W.localStorage.setItem(key, JSON.stringify(state)); }
    catch { notifyPanelToast(GUIDE_TEXT.localChange, true); }
  };
  const css = /* @entry-css */"";
  function make(kind) {
    const node = D.createElement('div');
    node.id = 'hemini-entry-' + kind;
    const root = node.attachShadow({mode:'open'}), style = D.createElement('style');
    style.textContent = css;
    root.appendChild(style);
    const btn = D.createElement('button');
    btn.type = 'button';
    btn.className = kind;
    btn.setAttribute('aria-label', kind === 'float' ? GUIDE_TEXT.badge : 'Hemini · ' + GUIDE_TEXT.openPanel);
    btn.title = kind === 'float' ? GUIDE_TEXT.floatText : GUIDE_TEXT.openPanel;
    btn.innerHTML = '<span>' + svgIcon('emblem') + (kind === 'top' ? '<b>Hemini</b>' : '') + '</span>';
    btn.addEventListener('click', e => {
      if (kind === 'float' && e.detail && W.performance.now() < ignoreClick) return;
      if (!runtimeDisposed && !activeTeardown) openPanel();
    });
    if (kind === 'float') {
      btn.addEventListener('pointerdown', e => {
        if (e.button !== 0 || e.isPrimary === false || drag) return;
        ignoreClick = 0;
        drag = { id:e.pointerId, x:e.clientX, y:e.clientY, oldY:state.y, oldSide:state.side,
          offset:e.clientY - node.getBoundingClientRect().top, moved:false };
        try { btn.setPointerCapture(e.pointerId); } catch {}
      });
      btn.addEventListener('pointermove', e => {
        if (!drag || drag.id !== e.pointerId) return;
        if (!drag.moved && Math.hypot(e.clientX-drag.x,e.clientY-drag.y) < 7) return;
        drag.moved = true;
        const { min, span, mid } = bounds();
        state.y = clamp((e.clientY - drag.offset - min) / span);
        state.side = e.clientX < mid ? 'left' : 'right';
        place();
      });
      const end = e => {
        if (!drag || drag.id !== e.pointerId) return;
        if (drag.moved) {
          ignoreClick = W.performance.now() + 550;
          if (e.type !== 'pointerup') { state.y = drag.oldY; state.side = drag.oldSide; }
          else save();
        }
        drag = null;
        place();
      };
      for (const name of ['pointercancel','pointerup','lostpointercapture']) btn.addEventListener(name,end);
      btn.addEventListener('keydown',e => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') state.side = e.key === 'ArrowLeft' ? 'left' : 'right';
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') state.y = clamp(state.y + (e.key === 'ArrowUp' ? -.06 : .06));
        else return;
        e.preventDefault(); e.stopPropagation(); save(); place();
      });
    }
    root.appendChild(btn);
    return node;
  }
  function bounds() {
    const v = W.visualViewport, offset = v?.offsetTop || 0;
    const min = offset + 64;
    return { min, span:Math.max(1,(v?.height || W.innerHeight) - 64 - 52 - 88),
      mid:(v?.offsetLeft || 0) + (v?.width || W.innerWidth)/2 };
  }
  function place() {
    if (!floatHost?.isConnected) return;
    const {min,span} = bounds();
    floatHost.dataset.side = state.side;
    floatHost.style.setProperty('--hm-top', Math.round(min + span * state.y) + 'px');
  }
  function resize() {
    if (!frame && floatHost) frame = W.requestAnimationFrame(() => { frame = 0; place(); });
  }
  function applyWand(node) {
    if (!node) return;
    node.hidden = !state.wand;
    if (!state.wand) node.style.setProperty('display','none','important');
    else node.style.removeProperty('display');
  }
  function mount() {
    if (disposed || !D.body) return;
    applyWand(D.getElementById(MENU_ITEM_ID));
    if (state.float) {
      floatHost ||= make('float');
      if (!floatHost.isConnected) D.body.appendChild(floatHost);
      applyTheme(floatHost); place();
    } else if (floatHost) {
      drag = null;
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
      observer.observe(target, { childList:true, subtree:!form });
      if (target.parentNode && target !== D.body) observer.observe(target.parentNode,{childList:true});
      watch = {target,observer};
    } else if (!state.top) { watch?.observer.disconnect(); watch = null; }
  }
  function toggle(id) {
    if (!ids.includes(id) || disposed) return;
    if (!slash && state[id] && !ids.some(k => k !== id && state[k])) return;
    state[id] = !state[id];
    save(); mount();
    if (id === 'bar') quickBar.renderOnly();
  }
  function target(id) {
    if (!state[id]) return null;
    if (id === 'wand') return D.getElementById('extensionsMenuButton');
    if (id === 'bar') return D.getElementById(QUICKBAR_HOST_ID)?.shadowRoot?.querySelector('[data-qb="panel"]');
    return (id === 'float' ? floatHost : topHost)?.shadowRoot?.querySelector('button');
  }
  const isLocked = id => !slash && state[id] && !ids.some(k => k !== id && state[k]);
  function start() {
    if (!slash && !ids.some(id => state[id])) state.wand = true;
    readSavedTheme();
    const windows = [W,W.visualViewport].filter(Boolean);
    for (const view of windows) view.addEventListener('resize',resize);
    cleanupFns.push(() => {
      disposed = true;
      for (const view of windows) view.removeEventListener('resize',resize);
      if (frame) W.cancelAnimationFrame(frame);
      watch?.observer.disconnect();
      topHost?.remove(); floatHost?.remove();
    });
    mount();
  }
  return { ids, has:id => state[id], toggle, target, start, mount, applyWand, isLocked,
    help:() => slash ? GUIDE_TEXT.entryHelp : GUIDE_TEXT.keepOne, registerSlash:() => { slash = true; } };
})();
