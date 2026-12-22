// ── 新手引导 · 并肩标注 · 在酒馆和当前设置面板内跟随真实控件。
// 旧版仅作迁移依据，首次配置和各页帮助分别运行，普通补丁不再重复提醒。
const GUIDE_HOST_ID = 'hemini-guide-host';
const GUIDE_SEEN_KEY = 'hemini-guide-seen-v1';
const PREVIOUS_GUIDE = 'hemini-guide-seen-v2';
const GUIDE_REVISION = 'hemini-guide-seen-v4';
const GUIDE_CSS = /* @guide-css */"";
const guide = (() => {
  const tourCopy = GUIDE_TEXT;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const vw = () => W.innerWidth || D.documentElement.clientWidth || 1024;
  const vh = () => W.innerHeight || D.documentElement.clientHeight || 768;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const reduced = () => W.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let host,root,dlg,layer,release,restore,cardEl,shadeEl,inkEl,inkKey;
  let shadeRaf = 0,shadeT0,shadeDur,shadeFrom,shadeCur,shadeTo;
  let autoId,raf,poll,observer,lastFrame,watch,waiting,returning;
  let step,activeTab,spot,origin,align,sequence = 0;
  const off = [];
  function box(el) {
    try {
      if (!el || !el.isConnected) return null;
      const r = el.getBoundingClientRect();
      if (!r || r.width < 2 || r.height < 2) return null;
      const cs = W.getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) return null;
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    } catch { return null; }
  }
  function union(list) {
    const rs = list.filter(Boolean);
    if (!rs.length) return null;
    const left = Math.min(...rs.map(r => r.left));
    const top = Math.min(...rs.map(r => r.top));
    const right = Math.max(...rs.map(r => r.right));
    const bottom = Math.max(...rs.map(r => r.bottom));
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  }
  const grow = (r, p) => ({ left: r.left - p, top: r.top - p, right: r.right + p, bottom: r.bottom + p, width: r.width + p * 2, height: r.height + p * 2 });
  const seen = key => {
    try { return W.localStorage.getItem(key) === '1'; } catch { return true; }
  };
  function markSeen() {
    try { W.localStorage.setItem(GUIDE_REVISION,'1'); W.localStorage.setItem(PREVIOUS_GUIDE,'1'); W.localStorage.setItem(GUIDE_SEEN_KEY,'1'); } catch {}
  }
  function stopAuto() { if (autoId) W.clearInterval(autoId); autoId = 0; }
  function pageBusy() {
    if (D.readyState !== 'complete' || D.hidden || !D.body || !D.getElementById('send_form') || !D.getElementById('chat')) return true;
    if (box(D.getElementById('preloader')) || box(D.getElementById('mes_stop')) ||
      D.querySelector('dialog[open],#' + HOST_ID + ',#' + SUMMARY_HOST_ID + ',#hemini-models-host,#hemini-protocol-host')) return true;
    if (D.activeElement?.matches?.('input:not([type=button]),textarea,[contenteditable=true]') &&
      (D.activeElement.id !== 'send_textarea' || D.activeElement.value)) return true;
    return [...D.querySelectorAll('.TH-popup,.vfm__content,[aria-modal=true]')].some(box);
  }
  function scheduleAuto() {
    if (seen(GUIDE_REVISION) || autoId) return;
    let calm = 0, tries = 0;
    autoId = W.setInterval(() => {
      if (runtimeDisposed || dlg || seen(GUIDE_REVISION) || ++tries > 600) return stopAuto();
      if (pageBusy()) { calm = 0; return; }
      if (++calm >= 3) { stopAuto(); open(true); }
    },800);
  }
  /* @guide-figures */
  /* @guide-route */
  /* @guide-setup */
  const visibleDoor = () => {
    for (const id of new Set(['wandItem',preferredDoor,'bar','float','top','wand'].filter(Boolean))) {
      const el = door(id), r = box(el);
      if (!r || r.top < 0 || r.left < 0 || r.right > vw()+1 || r.bottom > vh()+1) continue;
      if (id === 'wandItem') return id;
      // 底栏可能在聊天区外，或被固定的输入栏遮住。
      const hit = D.elementsFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2).find(n=>n !== host);
      if (hit && (hit === el || el.contains(hit) || hit === el.getRootNode().host)) return id;
    }
    return '';
  };
  const selector = (p,key) => key.startsWith('.') ? p?.querySelector(key) : part(p,key);
  const belongs = (p,s) => s.keys?.map(key=>selector(p,key)).filter(Boolean) || [];
  function describe(p) {
    const s = current(), {id,page,title,text} = s;
    if (id === 'intro') return [title,helpFor[spot] || tourCopy.fallbackDoor];
    if (id === 'finish' && dirty(p)) return [tourCopy.finishTitle,tourCopy.finishText];
    if (id === 'finish' && !box(p?.querySelector('[data-act="pageHelp"] span'))) return [title,tourCopy.finishPhone];
    if (id === 'writing' && p?.hasAttribute('data-guide-scroll-list')) return [title,tourCopy.styleScroll];
    if (s.keys && !belongs(p,s).length)
      return [title,page === 'tools' && part(p,'protocol') ? tourCopy.fullFirst : tourCopy.noTarget];
    if (id === 'words') {
      if (p?.querySelector('#word-hint.word-error')) return [title,tourCopy.wordCorrection];
      if (!p?.querySelector('.word-fields')) {
        const row=part(p,id);
        return [title, row?.querySelector('[aria-checked="false"]') ? tourCopy.wordsOff :
          row?.querySelector('small')?.textContent || tourCopy.lost];
      }
      if (p.querySelector('.word-link[aria-pressed="true"]')) return [title,tourCopy.wordsLinked];
    }
    if (id === 'search') {
      const button = p?.querySelector('[data-act="protocol|models"]');
      return [title,button ? text.replace('{button}',button.textContent.trim()) : tourCopy.lost];
    }
    if (id === 'size' && vh() < 610) return [title,tourCopy.sizeTight];
    if (id === 'entry' && vh() < 610) return [title,tourCopy.entryTight];
    return [title,text];
  }
  function dismiss() {
    return '<button type="button" class="g-dismiss" data-g="skip" aria-label="' + esc(tourCopy.exit) +
      '" title="' + esc(tourCopy.exit) + '"><svg viewBox="0 0 20 20" aria-hidden="true">' +
      '<path d="M4 4l12 12M16 4 4 16" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></button>';
  }
  // 介绍分区时只突出一个真实入口。再进分区时读取最新选项，不保存任何预览值。
  let markedTab, tabView;
  function tabHint(s) {
    tabView = null;
    return '<div class="g-sheet"><div class="g-heading"><h2 class="g-title" id="guide-title">' +
      svgIcon(s.icon) + esc(s.title) + '</h2>' + progressFor(s) +
      dismiss() + '</div><div class="g-body"><p>' + esc(s.text).replace(/。(.+)$/, '。<span>$1</span>') + '</p>' +
      '<div class="g-selection" hidden></div>' +
      '<button type="button" class="g-return" data-g="locate" hidden>' + esc(tourCopy.follow) +
      '</button></div></div>';
  }
  function trackTab(p,s) {
    const target = p && s?.gate ? tab(p,s.page) : null;
    if (markedTab !== target) {
      if (markedTab) {
        markedTab.removeAttribute('data-guide-target');
        markedTab.removeAttribute('aria-description');
      }
      markedTab = target;
      if (target) {
        p.setAttribute('data-guide-section',s.page);
        target.setAttribute('data-guide-target','');
        target.setAttribute('aria-description',s.text);
      } else {
        // 切页会重建导航按钮，此时旧按钮已经不在面板里。
        p?.removeAttribute('data-guide-section');
        tabView = null;
      }
    }
    if (!target) return;
    const view = panelForGuide.get(p);
    if (!view || tabView === view) return;
    tabView = view;
    const row = cardEl.querySelector('.g-selection');
    // 每次面板重绘最多读一次。旧宿主缺少对应数据时仍可点分区。
    let values;
    try { values = view.selection(s.page).filter(Boolean); }
    catch { values = []; }
    row.hidden = !values.length;
    if (!values.length) return;
    const prefix = view.dirty(s.page) ? tourCopy.draftLead : tourCopy.stateLead;
    row.innerHTML = '<b>'+esc(prefix)+'</b><span>'+values.map(value=>'<span>'+esc(value)+'</span>').join('')+'</span>';
    target.setAttribute('aria-description',s.text+' '+prefix+' '+values.join('，'));
  }
  function progressFor(s) {
    if (returning) return '';
    const index=section ? step+1 : s.phase, count=section ? steps.length : 6;
    return '<span class="g-no"><b>'+two(index)+'</b> / '+two(count)+'</span>';
  }
  function render(focus = true) {
    const p = panel(), s = current(), id = s.id;
    dlg.dataset.step = id;
    const tip = !standalone(id) && !s.gate;
    finishedWithChanges = id==='finish' && dirty(p);
    for (const [key,enabled] of Object.entries({chat:!p,'is-gate':!!s.gate,'is-tip':tip,
        'is-appearance':id==='appearance','is-doors':id==='doors','is-quick':id==='quick',
        'is-invite':returning,'is-section':!!section,peek})) dlg.classList.toggle(key,enabled);
    if (s.gate) cardEl.innerHTML = tabHint(s);
    else renderSheet(s,tip,...describe(p));
    if (focus && !s.gate) cardEl.querySelector('.g-title').focus({preventScroll:true});
    lastFrame = '';
    align = true;
    schedule();
  }
  function hasDoor() { return heminiEntrances.ids.some(heminiEntrances.has); }
  function renderSheet(s,tip,title,text) {
    const id = s.id, theme = id==='appearance';
    const progress = progressFor(s);
    const back = returning ? action('skip',tourCopy.decline) : step ? action('prev',tourCopy.back) : '';
    const next = returning ? action('accept',tourCopy.inviteGo,'primary') :
      theme ? action('apply',tourCopy.applyNext,'primary') :
      id==='doors' && !panel() && hasDoor() ? action('next',tourCopy.tryDoor,'primary') :
      id==='intro' && spot ? '' :
      finishedWithChanges ? action('next',tourCopy.laterSave) :
      action('next',id==='intro' ? tourCopy.openSetup : lastStep() ? tourCopy.done : tourCopy.forward,'primary');
    const body = theme ? appearance() : id==='doors' ? chooseDoors() : id==='quick' ? quickSetup(panel()) :
      '<p aria-live="polite">' + esc(text) + '</p>';
    const follow = theme ? '<button type="button" class="g-follow" data-g="tone|auto" aria-pressed="' +
      (choice.tone==='auto')+'">'+svgIcon('check')+esc(tourCopy.followTheme)+'</button>' : '';
    const top = tip ? '' : '<div class="g-hd"><span class="g-brand">'+svgIcon('emblem')+'Hemini</span>' +
      progress + (returning ? '' : action('skip',tourCopy.exit,'g-skip')) + '</div>';
    cardEl.innerHTML = '<div class="g-sheet">' + top +
      '<div class="g-heading"><h2 class="g-title" id="guide-title" tabindex="-1">' +
      (tip && s.page ? svgIcon(s.page) : '') + '<span>' + esc(title) + '</span></h2>' + follow + (tip ? dismiss() : '') + '</div>' +
      '<div class="g-body">' + body + '</div>' +
      '<div class="g-ft">' + (tip ? progress : '') +
      '<button type="button" class="g-return" data-g="locate" hidden>' + esc(tourCopy.follow) +
      '</button><button type="button" class="g-more" data-g="scroll" hidden>' + esc(tourCopy.moreScroll) +
      '</button><div class="g-acts">' + back + next + '</div></div></div>' +
      (theme ? action('unpreview',tourCopy.backToTheme,'g-unpreview') : '');
  }
  // 主面板是原生模态窗口。把标注挂到同一个窗口中，保留真实按钮的点击、输入、滚动和焦点。
  function mount(p) {
    const parent = p || D.body;
    if (host.parentNode === parent) return;
    if (host.parentNode && layer.hidePopover) try { layer.hidePopover(); } catch {}
    parent.appendChild(host);
    if (typeof layer.showPopover === 'function') {
      layer.setAttribute('popover','manual');
      try { layer.showPopover(); } catch { layer.removeAttribute('popover'); }
    }
    dlg.classList.add('instant');
    if (p) {
      const details = p.querySelector('#hm-detail');
      watch?.observe(p);
      on(details,'scroll', schedule, {passive:true});
      on(p,'cancel',cancel,true);
      on(p,'close',()=>close('panel'));
      on(p.querySelector('.staff'),'scroll',schedule,{passive:true});
      on(p,'click',e=>{
        if (waiting || !dlg || e.composedPath().includes(host)) return;
        const a = e.target.closest?.('[data-act]')?.dataset.act;
        if (a === 'find') return close('browse');
        if (a?.startsWith('tab|') && !current().gate) {
          const dest = a.slice(4);
          if (dest !== p.dataset.page && !nextTab(dest)) return close('browse');
        }
        if (a === 'openGuide' || a === 'pageHelp') return close('browse');
        schedule();
      },true);
      observer?.observe(p, {subtree:true,childList:true});
    }
  }
  // 分区提示只在真实切页动作完成后放行，当前页再次点选也算。滚动和重绘都不算。
  function nextTab(page) {
    return !section && steps[step+1]?.gate && steps[step+1].page===page && steps[step+2]?.page===page;
  }
  function onTab(p,page) {
    if (!dlg || waiting || layer.hidden || p !== panel() || host.parentNode !== p) return;
    const s = current();
    if (s.gate && page === s.page && p.dataset.page === s.page) go(step+1);
    else if (nextTab(page) && p.dataset.page===page) go(step+2);
    else if (s.gate || page===p.dataset.page) resize();
  }
  async function go(i) {
    if (!dlg || waiting || i < 0) return;
    if (i >= steps.length) return close('done');
    const epoch = ++sequence;
    if (peek) setPreview(false);
    step = i;
    if (steps[step].id==='intro' && (panel() || !hasDoor())) step = indexOfStep('preference');
    const s = current();
    const needsPanel = !['invitation','appearance','doors','intro'].includes(s.id);
    waiting = true;
    try {
      if (s.id==='appearance') choice = {tone:themeMode,mode:tavernLook.read()};
      else {
        choice = null;
        tavernLook.cancel();
      }
      if (needsPanel && !panel() && !activeTeardown) await openPanel();
      if (!dlg || epoch !== sequence || runtimeDisposed) return;
      const p = panel();
      if (needsPanel && !p) return close('panel');
      mount(p);
      if (s.gate) dlg.classList.add('instant');
      else if (p && s.page) {
        // 进入首项和返回上一步可能要切页。正常前进由玩家点亮文风页。
        if (s.page !== p.dataset.page) panelForGuide.get(p)?.act('tab|'+s.page);
        for (const node of belongs(p,s)) {
          const fold = node.closest('details');
          if (fold) fold.open = true;
        }
      }
      activeTab = p?.dataset.page;
      if (s.id==='intro') spot = visibleDoor();
      render();
    } catch (err) {
      console.warn('Hemini 引导', err?.name);
      if (sequence === epoch) close('error');
    } finally {
      if (sequence === epoch) {
        waiting = false;
        if (raf) W.cancelAnimationFrame(raf);
        layout();
        if (s.gate && dlg) {
          tab(panel(),s.page)?.focus({preventScroll:true});
          schedule();
        }
      }
    }
  }
  function back() {
    if (!section) {
      if (current().id==='preference') return go(indexOfStep('doors'));
      if (current().id==='words') return go(indexOfStep('preference'));
    }
    if (step > 0) go(step-1);
  }
  function setPreview(on) {
    if (!dlg || current().id!=='appearance') return;
    peek = on;
    panel()?.toggleAttribute('data-guide-peek',peek);
    dlg.classList.toggle('peek',peek);
    cardEl.querySelector('[data-g="'+(peek?'unpreview':'preview')+'"]')?.focus({preventScroll:true});
    resize();
  }

  function clip(r,b) {
    if (!r || !b) return null;
    const left = Math.max(r.left,b.left), right = Math.min(r.right,b.right);
    const top = Math.max(r.top,b.top), bottom = Math.min(r.bottom,b.bottom);
    return right-left > 3 && bottom-top > 3 ? {left,top,right,bottom,width:right-left,height:bottom-top} : null;
  }
  function viewport() {
    const v = W.visualViewport;
    const left = v?.offsetLeft || 0, top = v?.offsetTop || 0;
    const width = Math.min(vw(),v?.width || vw()), height = Math.min(vh(),v?.height || vh());
    return {left,top,width,height,right:left+width,bottom:top+height};
  }
  function frame(p,v,aside) {
    const s = current(), {id,page} = s;
    if (standalone(id)) return null;
    if (id === 'intro') return clip(box(door(spot)),v);
    if (id === 'finish') return clip(box(p.querySelector(dirty(p) ? '[data-act="save"]' : '[data-act="pageHelp"]')),v);
    const nav = p.querySelector('.staff'), button = tab(p,page);
    if (s.gate) {
      const bounds = clip(box(nav),v), r = box(button);
      if (!bounds || !r) return null;
      // 只卷动面板自己的导航栏。小屏把下一分区移入视野，不触发面板切页。
      if (align || r.left < bounds.left-1 || r.right > bounds.right+1 ||
          r.top < bounds.top-1 || r.bottom > bounds.bottom+1) {
        if (nav.scrollWidth > nav.clientWidth) nav.scrollLeft += (r.left+r.right-bounds.left-bounds.right)/2;
        if (nav.scrollHeight > nav.clientHeight) nav.scrollTop += (r.top+r.bottom-bounds.top-bounds.bottom)/2;
        align = false;
      }
      return clip(box(button),bounds);
    }
    const detail = p.querySelector('#hm-detail'), bounds = clip(box(detail),v);
    if (!bounds) return null;
    let nodes = belongs(p,s);
    if (!nodes.length && page==='tools' && part(p,'protocol')) nodes = [part(p,'protocol')];
    // 五个单选项在同一个滚动列表内。给说明留出实际高度，高亮随列表滚动，
    // 不能按固定屏高截掉末项。入口打开时尽量将当前选中的一项也带进视野。
    if (id==='writing' && nodes.length) {
      const list=nodes[0].closest('.style-list');
      const rect=box(list);
      if (rect) {
        const safe=v.height<610 ? 8 : 12;
        const reserved=Math.max(130,Math.min(182,cardEl.offsetHeight || 171)) + safe + 42;
        const bottom=aside ? bounds.bottom : Math.min(bounds.bottom,Math.max(bounds.top+56,v.bottom-reserved));
        const height=bottom-bounds.top;
        const fits=rect.height<=height-8;
        p.toggleAttribute('data-guide-scroll-list',!fits);
        if (align) {
          const chosen=box(list.querySelector('[aria-checked="true"]'));
          const aim=!fits && chosen ? clamp(chosen.bottom-height+4,rect.top-4,rect.bottom-height+4) : rect.top - Math.min(14,(height-rect.height)/2);
          detail.scrollTop += aim-bounds.top;
          align=false;
        }
        return clip(box(list),{...bounds,bottom});
      }
    }
    // 大字号、键盘或横屏时先保证能看清操作控件，再扩展到同组设置。
    const cap = Math.min(bounds.height-12,aside ? bounds.height : Math.max(60, v.height*.51));
    const first = nodes[0];
    const small = first && (v.height < 480 || first.offsetHeight > cap);
    if (small && id==='people') {
      nodes = [first.querySelector('[data-ledger="relations"]') || first];
    } else if (small && id==='schemes') {
      nodes = [first.querySelector('[data-act="scheme|hardcore"]') || first];
    } else if (first && v.height < 480) {
      if (id === 'entry') nodes = nodes.map(n=>n.querySelector('.sw-btn') || n);
      else if (id === 'words' && nodes[1]) nodes = [nodes[1]];
      else if (id === 'size') nodes = nodes.map(n=>n.querySelector('.sum-model-col,.sum-step') || n);
      else nodes = [first.querySelector('.sw-btn,.seg-switch,.quiet,.ruler-grid,.ratio-top,.chart-note,summary') || first];
    } else if (small) {
      nodes = [first.querySelector('summary,.set-row,.chart-note,.scheme-card,.ruler-grid') || first.firstElementChild || first];
    }
    let group = [], r;
    for (const node of nodes) {
      const rect = box(node);
      if (!rect) continue;
      const next = union([r,rect]);
      if (group.length && next.height > cap) break;
      r = next;
      group.push(node);
    }
    if (!r) return clip(box(button),clip(box(nav),v));
    if (align) {
      const pad = Math.min(22,Math.max(0,(bounds.height-r.height)/2));
      if (r.top < bounds.top || r.top > bounds.top+pad+8) {
        detail.scrollTop += r.top - bounds.top - pad;
        r = union(group.map(box));
      }
      align = false;
    }
    const shown = clip(r,bounds);
    if (!shown || shown.height < Math.min(17,r.height*.5)) return null;
    return shown;
  }
  // 桌面给操作提示单独留一列。按面板实际宽度计算，缩放或分屏时恢复原布局。
  function asideFor(p,v) {
    if (!p) return null;
    const wide = !!(current().page || current().id === 'finish') && v.height >= 520 &&
      v.width >= 1140 && Math.abs(v.width-vw()) < 1 && layer.hasAttribute('popover');
    p.toggleAttribute('data-guide-wide',wide);
    // 与 lab.css 的 min(920px,100vw - 360px) 同步，一次写完宽度和偏移后再量实际位置。
    const available = Math.max(328, Math.floor(v.width - 920 - 32));
    const gap = clamp(available-344,24,46);
    const width = Math.min(390,available-gap);
    const reserve = wide ? width+gap+'px' : '';
    if (p.style.getPropertyValue('--hm-guide-space') !== reserve)
      p.style.setProperty('--hm-guide-space',reserve);
    if (!wide) return null;
    const sheet = p.getBoundingClientRect();
    return {x:Math.round(sheet.right+gap), w:width, base:Math.round(sheet.top+sheet.height/2+112)};
  }
  function position(v,r,aside) {
    const safe = v.height < 610 ? 8 : 12;
    const note = dlg.classList.contains('is-gate');
    const space = note ? 28 : 38;
    let w = Math.min(v.width-safe*2,note ? 364 : peek ? 160 :
      dlg.classList.contains('is-appearance') ? 488 : dlg.classList.contains('is-doors') ? 470 :
      dlg.classList.contains('is-quick') ? 420 : 366);
    let maxH = v.height-2*safe, side = '', gap = space;
    dlg.classList.toggle('beside',!!aside);
    if (aside) {
      w = aside.w;
    } else if (r) {
      const left = r.left-v.left-safe-space, right = v.right-r.right-safe-space;
      const up = r.top-v.top-safe, down = v.bottom-r.bottom-safe;
      // 底栏提示始终放在按钮上方，不盖住相邻分区。侧栏则水平对齐按钮中心。
      const staff = note && panel()?.querySelector('.staff');
      const horizontal = staff && staff.clientWidth > staff.clientHeight;
      if (!horizontal && (Math.max(left,right) >= w || (Math.max(up,down) < 236 && Math.max(left,right) >= 270))) {
        side = left >= right ? 'left' : 'right';
        w = Math.min(w,Math.max(left,right));
      } else {
        side = up > down ? 'above' : 'below';
        const available = Math.max(up,down);
        const minHeight = note ? 164 : available < 192 ? 130 :
          v.width > 720 && dlg.dataset.step === 'entry' ? 152 : 208;
        gap = Math.max(5,Math.min(space,available-minHeight));
        maxH = Math.max(104,available-gap);
      }
    }
    const tight = !note && (maxH < 205 || v.height < 480);
    dlg.classList.toggle('compact',tight);
    dlg.classList.toggle('slim',!note && maxH < 162);
    cardEl.style.width = Math.floor(w) + 'px';
    cardEl.style.maxHeight = Math.floor(maxH) + 'px';
    const h = cardEl.offsetHeight;
    let x = v.left + (v.width-w)/2, y = v.top + (v.height-h)/2;
    if (aside) {
      x = aside.x;
      y = aside.base-h;
    } else if (r) {
      x = (r.left + r.right - w)/2;
      y = (r.top + r.bottom - h)/2;
      if (side === 'left') x = r.left - w - gap;
      if (side === 'right') x = r.right + gap;
      if (side === 'above') y = r.top - gap - h;
      if (side === 'below') y = r.bottom + gap;
    } else if (peek) {
      y = v.bottom-h- Math.min(125,v.height*.23);
    }
    x = Math.round(clamp(x,v.left+safe,v.right-w-safe));
    y = Math.round(clamp(y,v.top+safe,v.bottom-h-safe));
    cardEl.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
    return {x,y,w,h,beside:!!aside,edge:note ? side : ''};
  }
  function scrollCue() {
    if (!dlg || !cardEl || dlg.classList.contains('is-gate')) return;
    const body = cardEl.querySelector('.g-body');
    if (!body) return;
    const more = cardEl.querySelector('.g-more');
    const lost = !cardEl.querySelector('.g-return').hidden;
    const show = !lost && standalone(current().id) &&
      body.scrollHeight - body.clientHeight - body.scrollTop > 2;
    if (!show && root.activeElement === more) cardEl.querySelector('.g-acts .primary')?.focus({preventScroll:true});
    more.hidden = !show;
    const page = cardEl.querySelector('.g-ft .g-no');
    if (page) page.hidden = lost;
  }
  function layout() {
    raf = 0;
    if (!dlg || waiting) return;
    const p = panel(), s = current();
    if (host.parentNode !== D.body && (!p || !host.isConnected)) return close('panel');
    if (p && host.parentNode !== p) {
      if (p.dataset.page) go(s.id==='intro' ? indexOfStep('preference') : step);
      return;
    }
    const covered = !!foregroundWindow();
    if (covered !== layer.hidden) {
      layer.hidden = covered;
      if (!covered) { align = true; lastFrame = ''; }
    }
    if (covered || D.hidden) return;
    if (p && !s.gate && activeTab && p.dataset.page !== activeTab) return close('browse');
    if (!p && s.id==='intro') {
      const door = visibleDoor();
      if (door !== spot) { spot = door; render(false); }
    }
    const independent = standalone(s.id);
    p?.toggleAttribute('data-guide-writing',s.id==='writing');
    if (s.id!=='writing') p?.removeAttribute('data-guide-scroll-list');
    if (s.id==='finish' && finishedWithChanges!==dirty(p)) render(false);
    trackTab(p,s);
    if (p && !independent && !s.gate) {
      const [title,text] = describe(p);
      const heading = cardEl.querySelector('h2 span'), prose = cardEl.querySelector('p');
      if (heading.textContent !== title) heading.textContent = title;
      if (prose.textContent !== text) prose.textContent = text;
    }
    const v = viewport();
    const column = asideFor(p,v);
    const aside = !independent && !s.gate && column;
    const target = frame(p,v,aside);
    const r = target && clip(grow(target,4),grow(v,-2));
    const sig = [v.left,v.top,v.width,v.height,peek,s.id,cardEl.offsetHeight,aside?.x,aside?.w,r?.left,r?.top,r?.right,r?.bottom].join('|');
    if (sig === lastFrame) return;
    const lost = !r && !!p && !independent;
    cardEl.querySelector('[data-g="locate"]').hidden = !lost;
    dlg.classList.toggle('tracking',!!lastFrame);
    lastFrame = sig;
    const c = position(v,r,aside);
    scrollCue();
    setHole(r);
    drawFocus(s.id,r);
    drawArrow(c,r);
    dlg.classList.remove('instant');
    layer.style.visibility = 'visible';
  }
  function schedule() {
    if (dlg && !raf) raf = W.requestAnimationFrame(layout);
  }
  function resize() {
    if (!dlg) return;
    align = true;
    lastFrame = '';
    dlg.classList.add('instant');
    schedule();
  }
  function on(el,name,fn,options) {
    if (!el) return;
    el.addEventListener(name,fn,options);
    off.push(()=>el.removeEventListener(name,fn,options));
  }
  function cancel(e) {
    if (!dlg || foregroundWindow()) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (peek) setPreview(false);
    else close('skip');
  }
  function keys(e) {
    if (!dlg || foregroundWindow() || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key === 'Escape') return cancel(e);
    if (waiting || returning || peek || !e.composedPath().includes(host)) return;
    if (e.key === 'ArrowLeft' && step) { e.preventDefault(); back(); }
    if (e.key === 'ArrowRight' && !current().gate) {
      e.preventDefault();
      cardEl.querySelector('[data-g="next"]')?.click();
    }
  }
  function click(e) {
    e.stopPropagation();
    const target = e.target.closest('[data-g]');
    if (!target) return;
    const [cmd,a] = target.dataset.g.split('|');
    if (cmd === 'skip') return close('skip');
    if (waiting) return;
    if (cmd === 'accept' && returning) { markSeen(); returning=false; return go(0); }
    if (cmd === 'door') return chooseDoor(a);
    if (cmd === 'tone' || cmd === 'look') return changeLook(cmd,a);
    if (cmd === 'preview' || cmd === 'unpreview') return setPreview(cmd==='preview');
    if (cmd === 'apply' && choice) {
      tavernLook.commit(choice.tone,choice.mode);
      if (panel()) notifyPanelRefresh();
      return go(indexOfStep('doors'));
    }
    if (cmd === 'pref') return adjust(a);
    if (cmd === 'scroll') {
      const body = cardEl.querySelector('.g-body');
      body.scrollBy({top:Math.max(44,body.clientHeight-52),behavior:reduced()?'instant':'smooth'});
      return;
    }
    if (cmd === 'locate') return resize();
    if (cmd === 'next' && !current().gate) {
      if (current().id==='words' && panel()?.querySelector('#word-hint.word-error')) {
        const p=panel(), field=p.querySelector('[data-word][aria-invalid="true"]') || p.querySelector('[data-word]');
        if (field && !field.disabled) {
          cardEl.querySelector('.g-body p').textContent=tourCopy.wordCorrection;
          field.focus({preventScroll:true});
          return resize();
        }
      }
      return go(step+1);
    }
    if (cmd === 'prev') return back();
  }
  function open(auto = false,local = '') {
    if (runtimeDisposed || dlg || !D.body) return;
    if (local && (!Object.hasOwn(sections,local) || panel()?.dataset.page!==local)) return;
    stopAuto();
    section=local;
    steps=section ? detailsFor(section) : tasks;
    preferredDoor='';
    returning = auto && (seen(GUIDE_SEEN_KEY) || seen(PREVIOUS_GUIDE) || seen('hemini-guide-seen-v3'));
    const p = panel();
    origin = p && { page:p.dataset.page, scroll:p.querySelector('#hm-detail')?.scrollTop || 0 };
    waiting = false;
    step = 0;
    try {
      restore = sheetReturnFocus();
      host = D.createElement('div'); host.id = GUIDE_HOST_ID;
      release = sheetTheme(host);
      root = host.attachShadow({mode:'open'});
      const style = D.createElement('style'); style.textContent = GUIDE_CSS;
      layer = D.createElement('div'); layer.className = 'g-layer';
      layer.style.visibility = 'hidden';
      dlg = D.createElement('dialog'); dlg.open = true;
      dlg.className = 'g instant'; dlg.setAttribute('aria-labelledby','guide-title');
      const shade = svgEl('svg', {class:'g-shade','aria-hidden':'true'});
      shadeEl = svgEl('path',{}); shade.appendChild(shadeEl);
      inkEl = svgEl('svg',{class:'g-ink','aria-hidden':'true'});
      cardEl = D.createElement('div'); cardEl.className = 'g-card';
      dlg.append(shade,inkEl,cardEl); layer.appendChild(dlg); root.append(style,layer);
      on(dlg,'click',click);
      on(cardEl,'scroll',scrollCue,{passive:true,capture:true});
      on(cardEl,'toggle',scrollCue,true);
      on(dlg,'pointerdown',e=>e.stopPropagation());
      on(dlg,'keydown',e=>e.stopPropagation());
      on(W,'keydown',keys,true);
      on(W,'resize',resize);
      on(W.visualViewport,'resize',resize);
      on(W.visualViewport,'scroll',schedule);
      on(D,'visibilitychange',schedule);
      on(D.getElementById('chat'),'scroll', schedule,{passive:true});
      if (W.MutationObserver) {
        observer = new W.MutationObserver(()=>{
          if (dlg?.classList.contains('is-quick')) refreshOptions(panel());
          schedule();
        });
        observer.observe(D.body,{childList:true});
      }
      if (W.ResizeObserver) {
        watch = new W.ResizeObserver(()=>{lastFrame = ''; schedule();});
        watch.observe(cardEl);
      }
      poll = W.setInterval(schedule,400);
      go(0);
    } catch (err) { console.warn('Hemini 引导', err?.name); close('error'); }
  }
  function close(reason) {
    if (!host && !dlg) return;
    ++sequence;
    if (!section && reason !== 'dispose' && reason !== 'error') markSeen();
    off.splice(0).forEach(fn=>fn());
    observer?.disconnect(); watch?.disconnect();
    W.clearInterval(poll);
    if (raf) W.cancelAnimationFrame(raf);
    if (shadeRaf) W.cancelAnimationFrame(shadeRaf);
    raf = shadeRaf = 0;
    try { layer?.hidePopover?.(); } catch {}
    host?.remove(); release?.();
    const p = panel();
    trackTab(p,null);
    p?.removeAttribute('data-guide-section');
    p?.style.removeProperty('--hm-guide-space');
    p?.removeAttribute('data-guide-wide');
    p?.removeAttribute('data-guide-writing');
    p?.removeAttribute('data-guide-scroll-list');
    p?.removeAttribute('data-guide-peek');
    tavernLook.cancel();
    choice = null;
    peek = false;
    if (!['dispose','browse','panel'].includes(reason) && !p) restore?.();
    else if (reason === 'done' || reason === 'skip') {
      if (origin && p) {
        if (origin.page !== p.dataset.page) tab(p,origin.page)?.click();
        const detail = p.querySelector('#hm-detail');
        if (detail) detail.scrollTop = origin.scroll;
      }
      (p?.querySelector(section ? '[data-act="pageHelp"]' : '[data-act="openGuide"]') || p?.querySelector('.staff-tab.active'))?.focus({preventScroll:true});
    }
    host = root = dlg = layer = cardEl = observer = watch = release = restore = null;
    shadeFrom = shadeTo = shadeCur = shadeEl = inkEl = null;
    lastFrame = inkKey = spot = '';
  }
  function onSaved(p) {
    if (dlg && !waiting && p===panel() && current().id==='finish' && !dirty(p)) render();
  }
  return {open,close,stopAuto,scheduleAuto,onTab,onSaved,openSection:page=>open(false,page),isOpen:()=>!!dlg};
})();

try { runtimeHandle.registerGuideLauncher(() => guide.open()); } catch {}
runtimeHandle.openGuide = () => guide.open();
cleanupFns.push(() => {
  guide.stopAuto();
  guide.close('dispose');
  try { runtimeHandle.registerGuideLauncher(null); } catch {}
});
guide.scheduleAuto();
