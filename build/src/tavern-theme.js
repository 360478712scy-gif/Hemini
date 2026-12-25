// 预设只挂自己的样式节点。原生主题、背景、自定义 CSS 和主面板草稿都不参与写入。
const tavernLook = (() => {
  const key = 'hemini-tavern-appearance-v1';
  const css = /* @tide-css */{};
  /* @tide-tips */
  const options = [
    {id:'off', label:GUIDE_TEXT.hostOff, desc:GUIDE_TEXT.offHelp},
    {id:'colors', label:GUIDE_TEXT.hostColors, desc:GUIDE_TEXT.colorsHelp},
    {id:'tide', label:GUIDE_TEXT.hostTide, desc:GUIDE_TEXT.tideHelp},
  ];
  // 浮城是单独的扩展，装没装、开没开都问 heminiTheme。面板自带的潮痕样式只留给原来就选着它的人
  const fort = {id:'fort', label:GUIDE_TEXT.hostFort, desc:GUIDE_TEXT.fortHelp};
  const shown = () => [...options.filter(x => x.id !== 'tide' || kept), ...(heminiTheme.status() === 'na' ? [] : [fort])];
  const read = () => heminiTheme.status() === 'on' ? 'fort' : saved;
  let saved = 'off', preview, style, last = '', frame = 0, stopTips;
  try {
    const mode = W.localStorage.getItem(key);
    if (options.some(x => x.id === mode)) saved = mode;
  } catch {}
  const kept = saved === 'tide';
  const active = () => {
    const ctx = adapter.getST();
    if (ctx?.mainApi && ctx.mainApi !== 'openai') return false;
    const list = ctx?.chatCompletionSettings?.prompts;
    return Array.isArray(list) && CORE_SIGNATURE_IDS.every(id => list.some(x=>x?.identifier===id));
  };
  function remove() {
    stopTips?.();
    stopTips = null;
    style?.remove();
    style = null;
    last = '';
  }
  function nativeTone() {
    // 判断酒馆原配色时临时略过自己的覆盖层，避免“跟随酒馆”读到上一次预览。
    const sheet = style?.sheet;
    if (sheet) sheet.disabled = true;
    try { return detectHostLight() ? 'light' : 'dark'; }
    finally { if (sheet) sheet.disabled = false; }
  }
  function mountedTide() {
    const variant = D.documentElement.dataset?.tideTheme;
    const custom = D.getElementById('custom-style')?.textContent || '';
    return variant === 'paper' || variant === 'night' || /--tide-ink\s*:/.test(custom);
  }
  function draw() {
    const mode = preview?.mode || saved;
    const tone = preview?.tone || themeMode;
    if (mode === 'off' || !D.head || !active() || runtimeDisposed || heminiTheme.active) return remove();
    const color = tone === 'auto' ? nativeTone() : tone;
    const reuse = mountedTide();
    const full = mode === 'tide' && !reuse;
    const signature = [color,full,reuse].join('/');
    if (last === signature && style?.isConnected) return;
    if (!style) {
      style = D.createElement('style');
      style.id = 'hemini-tavern-appearance';
    }
    style.dataset.tone = color;
    style.dataset.look = full ? 'tide' : 'colors';
    style.textContent = css[color] + '\n' + (full ? css.common : '') + '\n' + css.palette +
      (full || reuse ? '' : '\n'+css.native);
    if (!style.isConnected) D.head.appendChild(style);
    last = signature;
  }
  function repaint() {
    draw();
    const wantsTips = () => !runtimeDisposed && !preview && style?.dataset.look === 'tide' &&
      !D.getElementById('tide-tip-style') && !D.getElementById('tide-tip');
    if (stopTips && !wantsTips()) { stopTips(); stopTips = null; }
    if (!stopTips && wantsTips() && W.matchMedia?.('(hover: hover) and (pointer: fine)').matches)
      stopTips = tideTooltips(W,wantsTips);
    const p = D.getElementById(HOST_ID);
    const g = p?.shadowRoot?.getElementById('hemini-guide-host') || D.getElementById('hemini-guide-host');
    const tone = preview?.tone || themeMode;
    const hostLight = style ? style.dataset.tone === 'light' : detectHostLight();
    const light = tone === 'light' || (tone === 'auto' && hostLight);
    for (const el of [p,g,D.getElementById('hemini-entry-float'),D.getElementById('hemini-entry-top')])
      el?.classList.toggle('light-ink',light);
    D.getElementById(QUICKBAR_HOST_ID)?.classList.toggle('light-ink',hostLight);
    if (!preview) heminiEntrances.mount();
  }
  function commit(tone,mode) {
    if (!['auto','dark','light'].includes(tone) || !(mode === 'fort' || options.some(x=>x.id===mode))) return;
    preview = null;
    if (mode === 'fort') { if (heminiTheme.status() !== 'on') heminiTheme.use(); mode = saved; }
    else if (heminiTheme.status() === 'on') heminiTheme.off();
    if (themeMode !== tone) {
      themeMode = tone;
      try { W.localStorage.setItem(THEME_KEY,tone); } catch {}
    }
    if (mode !== saved) {
      saved = mode;
      try { W.localStorage.setItem(key,saved); } catch {}
    }
    repaint();
  }
  function stage(tone,mode) {
    if (!['auto','dark','light'].includes(tone) || !options.some(x=>x.id===mode)) return;
    preview = {tone,mode};
    repaint();
  }
  function cancel() {
    if (!preview) return;
    preview = null;
    if (!runtimeDisposed) repaint();
  }
  function start() {
    const ctx = adapter.getST(), events = ctx?.eventSource;
    const update = () => {
      if (runtimeDisposed || frame || (!preview && saved === 'off' && !style)) return;
      frame = W.requestAnimationFrame(() => {
        frame = 0;
        if (!runtimeDisposed) repaint();
      });
    };
    const hooks = ['APP_READY','OAI_PRESET_CHANGED_AFTER','MAIN_API_CHANGED']
      .map(n=>ctx?.eventTypes?.[n]).filter(Boolean);
    const themes = D.getElementById('themes');
    const observer = W.MutationObserver && D.documentElement && new W.MutationObserver(update);
    cleanupFns.push(() => {
      if (frame) W.cancelAnimationFrame(frame);
      observer?.disconnect();
      themes?.removeEventListener('change',update);
      remove();
      for (const ev of hooks) events?.removeListener?.(ev,update);
    });
    for (const ev of hooks) events?.on?.(ev,update);
    themes?.addEventListener('change',update);
    observer?.observe(D.documentElement,{attributes:true,attributeFilter:['data-tide-theme']});
    const custom = D.getElementById('custom-style');
    if (custom) observer?.observe(custom,{childList:true,subtree:true,characterData:true});
    if (saved !== 'off') repaint();
  }
  return {start,get options() { return shown(); },read,nativeTone,stage,cancel,commit,repaint};
})();
