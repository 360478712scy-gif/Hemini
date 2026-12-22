  // 预览、应用分开。回退、跳过都不会把临时外观存下来。
  let choice, peek = false;
  function appearance() {
    const toneTile = (id,label) => '<button type="button" class="g-tone ' + id +
      '" data-g="tone|' + id + '" aria-pressed="' + (choice.tone === id) + '">' +
      '<span class="g-sample" aria-hidden="true"><span>' + svgIcon('emblem') +
      '<i></i><i></i><i></i></span><span><u></u><i></i><i></i><i></i></span></span>' +
      '<b>' + esc(label) + svgIcon('check') + '</b></button>';
    const looks = tavernLook.options.map(({id,label,desc}) =>
      '<button type="button" class="g-look" data-g="look|' + id + '" aria-pressed="' +
        (choice.mode === id) + '"><i aria-hidden="true"></i><span><b>' + esc(label) +
        '</b><small>' + esc(desc) + '</small></span></button>').join('');
    return '<div class="g-tones" role="group" aria-label="'+esc(tourCopy.appearanceTitle)+'">' +
        toneTile('light',tourCopy.themeWhite) + toneTile('dark',tourCopy.themeBlack) + '</div>' +
      '<div class="g-look-head"><h3 id="look-title">' + esc(tourCopy.hostTitle) + '</h3>' +
        action('preview',tourCopy.themeView,'g-preview') + '</div>' +
      '<div class="g-looks" role="group" aria-labelledby="look-title">' + looks + '</div>';
  }
  function changeLook(cmd,value) {
    if (current().id !== 'appearance' || !choice) return;
    if (cmd === 'tone') {
      if (value === 'auto' && choice.tone === 'auto') value = tavernLook.nativeTone();
      choice.tone = value;
    } else choice.mode = value;
    tavernLook.stage(choice.tone,choice.mode);
    for (const button of cardEl.querySelectorAll('[data-g^="tone|"],[data-g^="look|"]')) {
      const [part,id] = button.dataset.g.split('|');
      button.setAttribute('aria-pressed', String(id === (part === 'tone' ? choice.tone : choice.mode)));
    }
  }
  // 四个定位图共用一幅简化的聊天窗口，强调每个入口在实际界面的位置。
  function doorDrawing(id) {
    const glyphs={
      wand:'<path d="M9 43l7-7m-6 0v-4m-2 2h4m4 6v4m-2-2h4"/><path d="M8 28h34v-9H8z" fill="var(--paper)"/><path d="M13 23.5h21"/>',
      bar:'<circle cx="21" cy="24" r="3"/><path d="M21 19v2m0 6v2m-5-5h2m6 0h2m-8.5-3.5 1.4 1.4m4.2 4.2 1.4 1.4m0-7-1.4 1.4m-4.2 4.2-1.4 1.4M31 24h16"/>',
      float:'<circle cx="66" cy="22" r="7.5" fill="var(--paper)"/><path d="m66 17 4 5-4 5-4-5z"/>',
      top:'<path d="M5 24H75V31H5Z" fill="var(--brass-wash)"/><path d="M31 27.5h18"/>'
    };
    return '<svg class="g-doormap" aria-hidden="true" viewBox="0 0 80 50" fill="none">' +
      '<g stroke="currentColor" opacity=".6"><rect x="1" y="1" width="78" height="48" rx="3"/>' +
      '<path d="M1 33h78M16 8h37M16 13h25M16 18h31M24 41h28M65 38l7 3-7 3Z"/>' +
      '<circle cx="8" cy="10" r="3"/></g><g stroke="var(--brass)" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">' + glyphs[id] + '</g></svg>';
  }
  function chooseDoors() {
    return '<p class="g-lead">'+esc(tourCopy.doorsText)+'</p><div class="g-doors">'+heminiEntrances.ids.map(id=>
      '<button type="button" class="g-door" role="switch" data-g="door|'+id+'" aria-checked="'+heminiEntrances.has(id)+'"'+
      (heminiEntrances.isLocked(id)?' disabled':'')+'>'+doorDrawing(id)+'<span><b>'+esc(titleOf(id))+'</b><small>'+
      esc(hintOf(id))+'</small></span><i class="sw-knob" aria-hidden="true"></i></button>'
    ).join('')+'</div><p class="g-limit g-alternate">'+esc(heminiEntrances.help())+'</p>';
  }
  function chooseDoor(id) {
    if (current().id!=='doors' || !heminiEntrances.ids.includes(id) || heminiEntrances.isLocked(id)) return;
    heminiEntrances.toggle(id);
    preferredDoor=heminiEntrances.has(id) ? id : preferredDoor===id ? '' : preferredDoor;
    if (panel()) notifyPanelRefresh();
    for (const button of cardEl.querySelectorAll('.g-door')) {
      const k=button.dataset.g.split('|')[1];
      button.setAttribute('aria-checked',String(heminiEntrances.has(k)));
      button.disabled=heminiEntrances.isLocked(k);
    }
    const next=cardEl.querySelector('[data-g="next"]');
    next.textContent=panel() || !heminiEntrances.ids.some(heminiEntrances.has) ? tourCopy.forward : tourCopy.tryDoor;
  }

  // 引导专用的跨分区设置。所有操作都由原面板接收，读取的始终是当前实际状态。
  function quickOptions(p) {
    const ui = panelForGuide.get(p);
    const c = externalProtocol?.getConfig();
    const options = [];
    const add = (key,page,desc,cmd,checked,disabled=false) => options.push({
      key,page,desc,cmd,checked:!!checked,disabled:disabled || !ui || ui.locked,
    });
    if (nativeReasoningView.available())
      add('native','reader',tourCopy.quickNative,'hideNativeReasoning',nativeReasoningView.isHidden());
    add('auto','memory',tourCopy.quickAuto,'archive|auto',summaryEngine.readCfg().autoEnabled,summaryEngine.isBusy());
    if (c) {
      for (const [key,page,desc,flag] of [
        ['retry','engine',tourCopy.quickRetry,'apologyRetry'],
        ['deepWorld','tools',tourCopy.quickDeep,'deepWorld'],
        ['keepState','tools',tourCopy.quickState,'keepState'],
      ]) if (typeof c[flag] === 'boolean')
        add(key,page,desc,'protocol|flag|'+flag,c.mode === 'full' && c[flag],c.mode !== 'full');
    }
    return options;
  }
  function quickSetup(p) {
    const rows = quickOptions(p).map(({key,page,desc,checked,disabled}) =>
      '<div class="g-option"><div><b>' + esc(titleOf(key)) + '</b>' +
      '<small id="g-help-' + key + '">' + esc(desc) + '</small></div>' +
      toggleSwitch('pref|'+key,checked,titleOf(key),disabled).replace('data-act=', 'aria-describedby="g-help-'+key+'" data-g=') + '</div>'
    ).join('');
    const mode = externalProtocol?.getConfig()?.mode;
    return '<p class="g-lead">' + esc(tourCopy.quickIntro) + '</p>' +
      '<div class="g-options">' + rows + '</div>' +
      '<p class="g-vector">' + svgIcon('memory') + '<span>' + esc(tourCopy.vectorHint) + '</span></p>' +
      (mode && mode !== 'full' ? '<p class="g-limit">' + esc(tourCopy.quickLimited) + '</p>' : '');
  }
  function adjust(key) {
    if (current().id !== 'quick') return;
    const p = panel(), item = quickOptions(p).find(o=>o.key===key);
    if (!item || item.disabled) return;
    panelForGuide.get(p).act(item.cmd);
    if (!dlg || p !== panel()) return;
    refreshOptions(p);
    cardEl.querySelector('[data-g="pref|'+key+'"]')?.focus({preventScroll:true});
  }
  function refreshOptions(p) {
    // 切换时保留正在按的按钮和滚动位置，也能反映后台归档结束后的状态。
    for (const {key,checked,disabled} of quickOptions(p)) {
      const button = cardEl.querySelector('[data-g="pref|'+key+'"]');
      if (!button) continue;
      button.setAttribute('aria-checked',String(checked));
      button.classList.toggle('active',checked);
      button.disabled = disabled;
    }
  }
