// ── 画面 ── 每次都从头算出整页文字，再只把变了的地方对上去。
const isLocked = () => !canEdit();
const sideKind = () => ui.tab==='write' && ui.at.write==='style' && ui.styleEdit ? '' : workDetail.has(ui.at[ui.tab]) || ui.tab.startsWith('wk_') ? 'workshop' : TABS.find(t => t.key === ui.tab).sample ? 'sample' : ui.tab;

function renderState() {
  if (!env) return;
  const busy = !!writing || !!writeTimer;
  stateEl.innerHTML = !env.isHemini ? '<span>未使用 Hemini 预设</span>' : env.kind === 'readonly' ? '<span>仅可查看</span>' :
    trouble ? '<button type="button" class="retry-save" data-act="saveNow">保存失败，点击重试</button>' :
    '<span' + (touched ? ' class="lit"' : '') + '>' + (busy ? '正在保存…' : touched ? '已保存，下条回复生效' : '修改自动保存') + '</span>';
}
function renderTabs() {
  const alert = externalUpdater?.hasUpdate?.(), left = tourLeft();
  tabsEl.classList.toggle('wk-extra',TABS.length>5);
  heminiMorph(tabsEl, TABS.map((t, i) => '<button type="button" class="orb" style="--i:' + i + '" data-act="tab|' + t.key + '" aria-current="' + (t.key === ui.tab && !ui.find ? 'page' : 'false') + '"><span class="orb-i">' + svgIcon(t.icon) + '</span><span class="orb-t">' + esc(t.label) + '</span>' + (t.key === 'wake' && alert ? '<i class="dot" title="有新版本"></i>' : '') + '</button>').join(''));
  heminiMorph(toolsEl, (guiding() ? '' : '<button type="button" class="tool" data-act="openShop" title="打开创意工坊">' + svgIcon('shop') + '<span>创意工坊</span></button>') + (guiding() ? '' : '<button type="button" class="tool" data-act="openGuide" title="新手引导">' + svgIcon('guide') + '<span>' + (left ? '继续引导 ' + left + '/' + (TOUR.length - 2) : '新手引导') + '</span></button>') +
    '<button type="button" class="tool" data-act="find" title="搜索设置（快捷键 /）" aria-pressed="' + ui.find + '">' + svgIcon('find') + '<span>搜索</span></button>' + '<button type="button" class="tool" data-act="undo" title="撤销上一步"' + (past.length ? '' : ' disabled') + '>' + svgIcon('undo') + '<span>撤销</span></button>');
  headingEl.innerHTML = ui.find ? '全部设置' : '<i>' + String(TABS.findIndex(t => t.key === ui.tab) + 1).padStart(2, '0') + '</i>' + esc(TABS.find(t => t.key === ui.tab).label);
}
// 窗边的小尖角指着眼下这颗圆钮；琥珀色的光标停在眼下这一行
const tail = () => listEl.toggleAttribute('data-end', listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 4);
tabsEl.addEventListener('scroll',()=>settle(),{passive:true});
function settle() {
  tail();
  const on = tabsEl.querySelector('[aria-current=page] .orb-i'), win = dlg.querySelector('.win.list');
  if (on && win) { const orb = on.closest('.orb'), y = tabsEl.parentElement.offsetTop + tabsEl.offsetTop + orb.offsetTop - tabsEl.scrollTop + on.offsetTop + on.offsetHeight / 2 - win.offsetTop; win.style.setProperty('--y', Math.round(Math.min(win.offsetHeight - 40, Math.max(40, y))) + 'px'); }
  slideCursor(); drawWire();
}
// 说明窗的标题栏：左边是名字，右边是现在的值；带开关和按钮的，开关和按钮就放在那儿
const withValue = r => !r ? '' : ['pick', 'step', 'open'].includes(r.kind) && r.text ? r.html.replace('</b></span>', '</b><em>' + esc(r.text) + '</em></span>') : r.html;
let groupsNow = [];
function render({ fresh = false, card = false } = {}) {
  if (disposed || !env || !draft) return;
  const lock = isLocked(), page = ui.find ? 'find' : ui.tab, turned = fresh || ui.shown !== page;
  dlg.dataset.page = page; dlg.toggleAttribute('data-side', ui.side); 
  if (turned && ui.shown) ui.scrolls[ui.shown] = listEl.scrollTop; if (turned && ui.shown && !guiding()) heminiSound.play('page');
  try {
    groupsNow = ui.find ? [] : rowsOf(PAGES[ui.tab](lock)); const keys = visibleKeys(groupsNow); if (!ui.find && !keys.includes(ui.at[ui.tab])) ui.at[ui.tab] = keys[ui.tab === 'write' ? 1 : 0] || keys[0];
    const at = ui.at[ui.tab], html = '<i class="cursor" data-key="cursor"></i>' + (ui.find ? finderList() : banner() + listHtml(groupsNow, at));
    renderTabs(); renderState();
    if (turned) { listEl.innerHTML = html; listEl.scrollTop = fresh ? 0 : ui.scrolls[page] || 0; ui.shown = page; listEl.classList.remove('turn'); void listEl.offsetWidth; listEl.classList.add('turn'); } else heminiMorph(listEl, html);
    const was = detailEl.dataset.at, info=workDetail.get(at);
    const item=rowBox.get(at);
    const body=ui.find ? finderCard() : info?.location ? row(at,item.sw+entryOptions(at,info,lock)) : withValue(item);
    detailEl.dataset.at = ui.find ? 'find' : at || '';
    if (was !== detailEl.dataset.at || turned) { detailEl.innerHTML = body; detailEl.scrollTop = 0; { const box = detailEl.closest('.win.card'); if (box) box.scrollTop = 0; } detailEl.classList.remove('turn'); void detailEl.offsetWidth; detailEl.classList.add('turn'); } else heminiMorph(detailEl, body);
  } catch (err) { console.warn('Hemini', page, err); listEl.innerHTML = '<div class="banner warn">当前页面加载失败，其他页面可正常使用。</div>'; }
  if (turned && TABS.length>5) tabsEl.querySelector('[aria-current=page]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  renderSelf(turned); renderSide(ui.find ? '' : sideKind(), lock, turned || card); settle(); tourCheck();
  // 原来有焦点的东西被换掉了，焦点会掉到页面上，键盘就不灵了；接回眼下这一行
  if (dlg.open && (!D.activeElement || D.activeElement === D.body)) (listEl.querySelector('.item[data-at] .item-b') || headingEl).focus({ preventScroll: true });
}
function renderSelf(turned) {
  heminiMorph(selfEl, selfHtml(ui.tab)); const box = selfEl.querySelector('.holo');
  if (box && !holo) { holo = heminiHolo.create(box, { onColor: c => c && dlg.style.setProperty('--aura', c.join()), pale: () => host.classList.contains('light-ink'), keep: 'hub' }); }
  holo?.set(gameNow().src); holo?.spread(ui.tab === 'memory' ? .15 : ui.tab === 'engine' ? .10 : .055); if (turned) holo?.pop(.5); const r = selfEl.querySelector('.radar'); if (r && !r.firstChild) { r.innerHTML = radarHtml(); build = null; } if (r) drawBuild(sampleState());
}
function banner() {
  if (!env.isHemini) return '<div class="banner warn" data-key="ban">当前未使用 Hemini 预设，请先切换预设。</div>';
  if (env.kind === 'readonly') return '<div class="banner info" data-key="ban">当前环境仅支持查看预设，界面设置仍可修改。</div>';
  return ui.tab === 'reader' ? regexNotice() : '';
}
let shownSide = '';
function renderSide(kind, lock, turned) {
  const isSample = kind === 'sample'; sample.el.hidden = !isSample; let other = sideBody.querySelector('.side-other');
  if (!other) { other = D.createElement('div'); other.className = 'side-other'; sideBody.appendChild(other); } other.hidden = !kind || isSample; sideEl.toggleAttribute('data-bare', !kind);
  if (kind && !isSample) { const html = sideHtml(kind, lock); if (shownSide === kind) heminiMorph(other, html); else other.innerHTML = html; }
  if (isSample) sample.draw({ ...sampleState(), all: ui.tab === 'reader' }, { quiet: shownSide !== 'sample' || turned });
  if (shownSide !== kind) { sideBody.scrollTop = 0; sideBody.classList.remove('turn'); void sideBody.offsetWidth; sideBody.classList.add('turn'); } shownSide = kind;
  lightFor(ui.at[ui.tab]); titleSide('');
}
function sideHtml(kind, lock, patch) { try { return SIDES[kind](lock, patch); } catch (err) { console.warn('Hemini', kind, err); return ''; } }
function titleSide(trying, state) {
  const kind = ui.find ? '' : sideKind(), s = kind === 'sample' ? state || sampleState() : null, words = s?.words ? HeminiWords.targetFor(...s.words) : 0;
  heminiMorph(sideTop, !kind ? '' : '<b>' + esc(s?.customStyle?'文风内容':SIDE_TITLES[kind]) + '</b>' + (trying ? '<em>预览：' + esc(trying) + '</em>' : s?.customStyle ? '<span>'+esc(s.customStyle.name)+'</span>' : s ? '<span>示例回复，' + (words ? '目标约 ' + words.toLocaleString('zh-CN') + ' 字' : '长度由模型决定') + '</span>' : '<span>' + esc(!canHover && kind === 'memory' ? '' : SIDE_HINTS[kind] || '') + '</span>'));
  if (s) drawBuild(sampleState(), trying ? s : null);
}
// 从清单上这一行，牵一道细线到它在回复里管的那一处
function drawWire() {
  const row = listEl.querySelector('.item[data-at]'), lit = sideKind() === 'sample' && !ui.find && !narrowNow() && !dlg.hasAttribute('data-opening') ? [...sample.el.querySelectorAll('[data-lit]')].find(x => x.offsetHeight) : null; if (!row || !lit) { wiresEl.removeAttribute('data-on'); return; }
  const o = deckEl.getBoundingClientRect(), a = row.getBoundingClientRect(), v = sideBody.getBoundingClientRect(), b = lit.getBoundingClientRect(), L = listEl.getBoundingClientRect(); if (b.bottom < v.top + 8 || b.top > v.bottom - 8 || a.bottom < L.top || a.top > L.bottom) { wiresEl.removeAttribute('data-on'); return; }
  const x1 = a.right - o.left + 9, y1 = a.top + a.height / 2 - o.top, x2 = v.left - o.left + 2, y2 = Math.max(v.top + 14, Math.min(v.bottom - 14, b.top + Math.min(18, b.height / 2))) - o.top, m = (x1 + x2) / 2;
  wiresEl.children[0].setAttribute('d', 'M' + x1.toFixed(1) + ' ' + y1.toFixed(1) + 'H' + m.toFixed(1) + 'V' + y2.toFixed(1) + 'H' + x2.toFixed(1)); wiresEl.children[1].setAttribute('cx', x2.toFixed(1)); wiresEl.children[1].setAttribute('cy', y2.toFixed(1)); wiresEl.setAttribute('data-on', '');
  // 改完一项，一段亮光沿着线跑到预览里被改的那一处
  if (pulse && !calmNow()) { pulse = false; const run = wiresEl.children[2]; run.setAttribute('d', wiresEl.children[0].getAttribute('d')); run.style.setProperty('--len', Math.ceil(run.getTotalLength())); run.removeAttribute('data-go'); void run.getBoundingClientRect(); run.setAttribute('data-go', ''); }
}

// ── 改设置 ── 预览和真正选用走同一段，预览只是改在一份复印件上。
const DRAFT_ACTS = new Set(['prompt', 're', 'cotonly', 'agency', 'pace', 'pov', 'lang', 'draftdisp', 'style', 'r18lv', 'r18bdsm', 'scheme', 'regex', 'mindmode', 'cotdisp', 'faces', 'step', 'wordSize', 'wordLink']);
function mutate(d, cmd, arg, arg2) {
  const p = d.prompts, only = items => { for (const x of items) p[x.id] = x.id === arg; };
  switch (cmd) {
    case 'prompt':
      if (!Object.hasOwn(DEFAULT_PROMPTS, arg)) return;
      p[arg] = !p[arg];
      if (arg === HeminiWords.id && !p[arg] && wordStatus(d).error) d.words = { ...saved.words };
      if (arg === 'hemini_slate_cot' && !p[arg]) restoreEffort(d);
      return;
    case 're':
      if (!env.canWriteParams || !['auto', 'low', 'medium', 'high', 'max'].includes(arg)) return;
      d.params.reasoning_effort = arg; d.params.show_thoughts = false; p.hemini_cot_full_mode = false;
      return;
    case 'cotonly': {
      const on = !!p.hemini_cot_full_mode || (env.canWriteParams && d.params.reasoning_effort === 'min');
      p.hemini_cot_full_mode = !on;
      if (!on) p.hemini_slate_cot = true;
      if (env.canWriteParams) { d.params.reasoning_effort = on ? ui.lastEffort || 'auto' : 'min'; d.params.show_thoughts = false; }
      return;
    }
    case 'agency': return only(AGENCY_ITEMS);
    case 'pace': return only(PACE_ITEMS);
    case 'style':
      d.style=arg==='snapshot' ? draft.style : styles.copy(styles.get(arg));
      for (const x of STYLE_ITEMS) if (x.id !== 'none') p[x.id] = x.id === arg; return;
    case 'lang': return setLang(p, arg);
    case 'draftdisp': if (env.canWriteRegex) setDraftShow(d.regexes, arg); return;
    case 'pov': setDirector(p, arg === 'director'); for (const k of ['first', 'second', 'third']) p['hemini_pov_' + k] = arg === k; return;
    case 'mindmode': for (const k of ['end', 'inline', 'veil']) p['hemini_mind_' + k] = arg === k; return;
    case 'r18lv': return applyR18Level(p, Number(arg), !!d.bdsmPref);
    case 'r18bdsm': d.bdsmPref = !d.bdsmPref; return;
    case 'scheme': {
      const s = SCHEMES.find(x => x.key === arg);
      if (s) { if (setsStyle(s)) d.style=null; setDirector(p, false); Object.assign(p, s.patch); if (!p.hemini_slate_cot) restoreEffort(d); }
      return;
    }
    case 'regex': if (env.canWriteRegex) d.regexes[arg] = !d.regexes[arg]; return;
    case 'cotdisp': if (env.canWriteRegex) { d.regexes[RX_COT_FOLD] = arg === 'fold'; d.regexes[RX_COT_HIDE] = arg === 'hide'; } return;
    case 'faces': setFaces(p, d.regexes, !(p.addon_speaker_mark && d.regexes[rxOf('025')])); return;
    case 'step': {
      if (!env.canWriteParams) return;
      const v = d.params[arg] + Number(arg2);
      d.params[arg] = arg === 'temperature' ? clampNum(v, 0, 2, .05, 2) : arg === 'top_p' ? clampNum(v, 0, 1, .01, 2) : Math.min(65535, Math.max(1024, Math.round(v)));
      return;
    }
    case 'wordSize': {
      const size = WORD_SIZES.find(x => x[0] === arg);
      if (size) d.words = { min: String(size[2]), max: String(size[3]), gap: null };
      else if (d.own) d.words = HeminiWords.read(d.own.content) || d.words;
      d.own = null;
      return;
    }
    case 'wordLink': {
      const { patch } = wordStatus(d);
      d.words.gap = d.words.gap != null ? null : patch ? patch.wordMax - patch.wordMin : null;
    }
  }
}

function handleAction(act, el) {
  if (!act) return;
  const [cmd, arg, arg2] = act.split('|');
  if (cmd === 'close') return requestClose(tapped);
  if (!draft || !env) return;
  if (cmd === 'tour') return tourAct(arg);
  tourSees('act ' + act);
  if (cmd === 'look' && arg === 'pluginEntry') return handleAction('openAddon', el);
  if (cmd === 'look') { const r = rowBox.get(arg); if (narrowNow() && r?.kind !== 'go') { ui.side = true; return ui.at[ui.tab] === arg ? render({ card: true }) : lookAt(arg); } if (ui.at[ui.tab] === arg && r && r.acts?.[0] && (r.kind === 'switch' || r.kind === 'go')) return handleAction(r.acts[0], el); if (narrowNow()) ui.side = true; return lookAt(arg, { focus: true }); }
  if (cmd === 'nudge') return nudge(arg, Number(arg2));
  if (cmd === 'fold') { ui.folds.has(arg) ? ui.folds.delete(arg) : ui.folds.add(arg); return render(); }
  if (cmd === 'tab') {
    if (!TABS.some(t => t.key === arg)) return;
    if (ui.tab === arg && !ui.find) { ui.side = false; listEl.scrollTo({ top: 0, behavior: 'smooth' }); return render(); }
    ui.find = false; ui.side = false; ui.tab = arg;
    fx?.more(1400, 5);
    return render();
  }
  if (cmd === 'side') { hidePeek(); if (ui.find) ui.find = false; ui.side = !ui.side; return render(); }
  if (cmd === 'find') { ui.find = !ui.find; ui.side = false; ui.query = ''; render(); if (ui.find) listEl.querySelector('[data-find]')?.focus(); return; }
  if (cmd === 'jump') return jump(arg, arg2);
  if (cmd === 'more') { ui.more.has(arg) ? ui.more.delete(arg) : ui.more.add(arg); return render(); }
  if (cmd === 'undo') return undo();
  if (cmd === 'saveNow') { trouble = ''; flush(); return; }
  // 去创意工坊：面板先收走，工坊从同一颗按钮的位置展开
  if (cmd === 'openBarGuide') { requestClose(tapped); setTimeout(() => { if (!runtimeDisposed && !heminiBarGuide.start()) W.toastr?.info('请先进入聊天，并在「打开方式」中开启底栏。', 'Hemini'); }, 700); return; }
  if (cmd === 'openAccount') { requestClose(tapped); setTimeout(() => { if (!runtimeDisposed) heminiShop.show({ v: 'settings', root: 'settings' }); }, 240); return; }
  if (cmd==='workPlaceReset') return moveEntry(arg,'reset');
  if (cmd==='workSwitch'||cmd==='workEntry'||cmd==='workReset') {
    const part=workDetail.get(arg); if (!part||isLocked()) return;
    const done=cmd==='workSwitch'?heminiWorkLayer.change(arg):heminiWorkLayer.switchEntry(part.entry,cmd==='workReset');
    done.then(()=>{if(!disposed){workRows(); workSkin.textContent=heminiWorkLayer.skin; render({card:true});}}).catch(e=>showToast(e.message));
    return;
  }
  if (cmd === 'openAddon') {
    requestClose(tapped);
    setTimeout(() => { if (!runtimeDisposed) heminiAddon.open(); }, 240);
    return;
  }
  if (cmd === 'openShop') { requestClose(tapped); setTimeout(() => { if (!runtimeDisposed) heminiShop.show(); }, 240); return; }
  if (cmd === 'openGuide') { ui.find = false; ui.side = false; return startTour(tourLeft()); }
  if (cmd === 'sound') { remember(); heminiSound.set(!heminiSound.isOn()); return changed(); }
  if (cmd === 'openCast') { heminiCast.open(); return; }
  if (cmd === 'type') { remember(); heminiType.set(arg, arg2); return changed(); }
  if (cmd === 'openSummary') { heminiSound.play('window'); try { summaryEngine.openModal(); } catch { } return; }
  if (cmd === 'skin') return skinAct(arg);
  if (cmd === 'theme' || cmd === 'tavernLook') {
    // 浮城还没装：先看一眼再决定，不在拨选项的时候就开始下载
    if (cmd === 'tavernLook' && arg === 'fort' && !['on', 'off'].includes(heminiTheme.status())) return offerTheme();
    remember();
    tavernLook.commit(cmd === 'theme' ? arg : themeMode, cmd === 'tavernLook' ? arg : tavernLook.read());
    return changed();
  }
  if (cmd === 'entry') { if (heminiEntrances.isLocked(arg)) return; remember(); heminiEntrances.toggle(arg); return changed(); }
  if (cmd === 'toggleAutoUpdate') { remember(); externalUpdater?.setAutoUpdate(!externalUpdater.readAutoUpdate()); return changed(); }
  if (cmd === 'checkUpdate') { externalUpdater?.checkNow(); return; }
  if (cmd === 'plugs') { void heminiPlugs.open(); return; }
  if (cmd === 'plugsBack') { flush().then(() => heminiPlugs.back()); return; }
  if (cmd === 'packUpdate') { heminiTheme.pack.check(); return; }
  if (cmd === 'packReload') { heminiTheme.pack.reload(); return; }
  if (isLocked()) return;
  if (cmd === 'rollbackUpdate' && externalUpdater?.previous) {
    const label = 'v' + externalUpdater.previous;
    openConfirm({ title:'回退到 ' + label + '？', text:'将另存一份旧版并切换，沿用当前开关和参数。当前预设会保留，本浏览器的自动更新将关闭。若酒馆首次询问，请确认启用这份预设的正则和脚本。',
      okText:'回退到 ' + label, onOk:() => {
        closeConfirm();
        flush().then(ok => ok && !disposed && externalUpdater?.rollbackNow());
      } });
    return;
  }
  if (cmd === 'applyUpdate') { flush().then(ok => ok && externalUpdater?.applyNow()); return; }
  // ── 预设方案 ──
  if (cmd === 'kit') { heminiSound.play('on'); heminiKits.use(arg).then(k => { if (k && !disposed) showToast('已切换为「' + k.name + '」'); }).catch(err => showToast(err?.message || '切换失败', true)); return; }
  if (cmd === 'styleForm') {
    if (isLocked()) return;
    const src=arg==='snapshot' ? draft.style : styles.get(arg);
    ui.styleEdit=arg==='cancel'?null:{id:arg==='snapshot'?'new':arg,name:src?.name||'',text:src?.text||''};
    render({card:true});
    if (ui.styleEdit) {
      const field=detailEl.querySelector('[data-ink=name]');
      field?.focus(); field?.select();
    } else detailEl.querySelector('[data-act="styleForm|new"]')?.focus({preventScroll:true});
    return;
  }
  if (cmd === 'styleDrop') {
    const item=styles.get(arg);
    if (!item || isLocked()) return;
    return openConfirm({title:'删除文风',text:'删除「'+item.name+'」？已保存的方案仍保留原来的文风。',okText:'删除',danger:true,onOk:()=>{
      closeConfirm();
      if (styles.same(draft.style,item)) { remember(); mutate(draft,'style','none'); }
      styles.remove(arg); ui.styleQuery=''; changed();
    }});
  }
  if (cmd === 'kitForm') { ui.kit = arg || ''; render({ card: true }); const i = detailEl.querySelector('.kit-form input'); i?.focus(); i?.select(); return; }
  if (cmd === 'kitKeep') { flush().then(() => { const k = heminiKits.update(arg, kitState()); if (k && !disposed) { heminiSound.play('win'); showToast('已更新「' + k.name + '」'); render({ card: true }); } }); return; }
  if (cmd === 'kitDrop') { const k = heminiKits.get(arg); if (k) openConfirm({ title: '删除方案', text: '将删除「' + k.name + '」。当前设置不受影响。', okText: '删除', danger: true, onOk: () => { closeConfirm(); heminiKits.remove(arg); showToast('已删除「' + k.name + '」'); render({ card: true }); } }); return; }
  if (cmd === 'archive') { remember('archive-' + arg); changeArchiveSetting(arg, arg2); return changed(); }
  // 角色卡兼容检查：先把没存完的存好，再动预设，免得两边互相盖
  if (cmd === 'compat') { flush().then(() => arg === 'undo' ? heminiCompat.undo() : heminiCompat.recheck()).then(async () => { if (disposed) return; const e = await adapter.load(); if (disposed || !e) return; env = e; for (const o of [saved, draft]) { o.prompts = { ...e.prompts }; o.regexes = { ...e.regexes }; } render(); showToast(arg === 'undo' ? '已恢复' : heminiCompat.state().hits?.length ? '检查完成' : '未发现冲突'); }).catch(err => showToast(err?.message || '检查失败', true)); return; }
  if (cmd === 'hideNativeReasoning') { remember(); nativeReasoningView.toggle(); return changed(); }
  if (cmd === 'switchLine') {
    flush().then(ok => {
      if (ok && !disposed && el?.isConnected) heminiLines.menu(el, () => { if (!disposed) render({ card: true }); });
    });
    return;
  }
  if (cmd === 'protocol' && externalProtocol) {
    if (['mode', 'memory', 'clean', 'flag', 'defaults'].includes(arg)) remember(); heminiSound.play(['open', 'models'].includes(arg) ? 'window' : 'pick');
    externalProtocol.action(arg, arg2);
    if (!['open', 'models', 'logSave'].includes(arg)) changed();
    return;
  }
  if (cmd === 'askReset') return openConfirm({
    title: titleOf('preferences'), text: hintOf('preferences'), okText: '恢复', danger: true,
    onOk: () => {
      closeConfirm(); remember();
      draft.style = null;
      draft.prompts = { ...DEFAULT_PROMPTS };
      draft.bdsmPref = false;
      draft.words = HeminiWords.fields();
      if (env.canWriteParams) draft.params = { ...DEFAULT_PARAMS };
      if (env.canWriteRegex) for (const def of REGEX_DEFS) draft.regexes[def.id] = def.defaultOn;
      changed();
      showToast('已恢复默认设置，可点击「撤销」还原');
    },
  });
  if (!DRAFT_ACTS.has(cmd)) return;
  if (cmd === 'wordSize' && arg === 'own') { if (draft.own) { remember(); mutate(draft, cmd, arg); changed(); } ui.folds.add('words'); render(); detailEl.querySelector('[data-word=min]')?.focus(); return; }
  if (cmd === 'wordSize') ui.folds.delete('words');
  if (cmd === 'cotonly' && draft.params.reasoning_effort !== 'min') ui.lastEffort = draft.params.reasoning_effort;
  if (cmd === 're') ui.lastEffort = arg;
  remember(cmd === 'step' ? 'step-' + arg : '');
  mutate(draft, cmd, arg, arg2); heminiSound.play(el?.getAttribute?.('role') === 'switch' ? (el.getAttribute('aria-checked') === 'true' ? 'off' : 'on') : 'pick');
  trying = '';
  changed();
  hint(el);
}

// ── 酒馆主题 ──
function skinAct(arg) {
  const st = heminiTheme.status();
  if (arg === 'go') {
    if (st === 'reload') return;   // 装好了，下次打开酒馆时启用；从不替玩家刷新页面
    heminiSound.play(st === 'on' ? 'off' : 'on'); if (['on', 'off'].includes(st)) remember();
    st === 'on' ? heminiTheme.off() : heminiTheme.use(skinTone());
    return themeMoved();
  }
  if (!heminiTheme.names[arg] || arg === skinTone()) return;
  ui.skin = arg; heminiSound.play('pick');
  if (st === 'on') { remember(); heminiTheme.use(arg); }
  themeMoved();
}
// 装到哪一步了、换上还是换下了，面板上所有相关的地方一起跟着变
function themeMoved() {
  if (disposed || !env || !draft) return;
  tavernLook.repaint(); if (confirmAction?.offer && confirmDlg.open) drawOffer(); render(); if (tour.i >= 0) renderTour();
}
// 询问窗（pack-ask.js）没赶上的，第一次打开面板时补问一次；之后在「系统 · 酒馆界面」里随时能装
function drawOffer() {
  const st = heminiTheme.status(), key = (act, label, cls) => '<button type="button" class="verdict ' + cls + '" data-cact="' + act + '" data-key="' + act + '"><i></i>' + esc(label) + '</button>';
  if (st === 'on') { confirmAction.done = true; closeConfirm(); showToast('已启用「' + heminiTheme.names[heminiTheme.active] + '」'); return; }
  const [say, go] = st === 'none' ? [GUIDE_TEXT.offerNote, GUIDE_TEXT.skinInstall] : SKIN_SAY[st] || SKIN_SAY.none;
  heminiMorph(confirmDlg, '<div class="dialogue" data-key="offer" data-state="' + st + '"><header><div class="hd-title"><h2>' + esc(GUIDE_TEXT.offerTitle) + '</h2><em class="rec">' + esc(GUIDE_TEXT.offerTag) + '</em></div></header>' +
    '<div class="detail"><p class="confirm-copy">' + esc(GUIDE_TEXT.offerText) + '</p>' + skinPics() + skinRun() + '<p class="offer-note' + (st === 'failed' ? ' bad' : '') + '" data-key="note" role="status">' + esc(say) + '</p></div>' +
    '<footer class="modal-foot">' + (go ? key('ok', go, 'yes') + key('cancel', st === 'none' ? GUIDE_TEXT.offerNo : GUIDE_TEXT.offerClose, 'no') : key('cancel', GUIDE_TEXT.offerLater, 'yes')) + '</footer></div>');
}
function offerTheme() {
  if (disposed || confirmDlg.open) return;
  confirmAction = { offer: true, onOk: () => skinAct('go'), onClose() {
    if (this.done) return;
    const st = heminiTheme.status(); heminiTheme.answer();
    if (st === 'none') showToast(GUIDE_TEXT.offerSkipped);
  } };
  confirmDlg.classList.add('offer'); confirmDlg.setAttribute('aria-label', GUIDE_TEXT.offerTitle); confirmDlg.innerHTML = ''; drawOffer();
  heminiForm.sheet(confirmDlg); confirmDlg.querySelector('[data-cact=ok]')?.focus();
}

// ── 样稿联动 ──
let trying = '', tryTimer = 0;
const canHover = W.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
const TRY_ACTS = new Set(['agency', 'pace', 'pov', 'lang', 'draftdisp', 'style', 'r18lv', 'scheme', 'mindmode', 'cotdisp', 'wordSize', 'prompt']);
function tryOut(el) {
  const act = actOf(el?.dataset?.act || ''), cmd = act.split('|')[0];
  if (sideKind() === 'memory') return tryTide(el, act);
  const next = el && !el.disabled && TRY_ACTS.has(cmd) && !(cmd !== 'prompt' && (el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-pressed') === 'true')) && act !== 'wordSize|own' && sideKind() === 'sample' && !ui.find ? act : '';
  if (next === trying) return;
  clearTimeout(tryTimer);
  tryTimer = setTimeout(() => {
    if (disposed) return;
    trying = next; if (next) tourSees('try ' + next);
    if (!next) { sample.draw({ ...sampleState(), all: ui.tab === 'reader' }); titleSide(''); drawWire(); return; }
    const copy = copyState(draft), [, arg, arg2] = next.split('|');
    mutate(copy, cmd, arg, arg2);
    const now = sampleState(copy);
    sample.draw({ ...now, all: ui.tab === 'reader' });
    const src = el.dataset.act === act ? el : partsOf(rowBox.get(el.dataset.act.split('|')[1])?.html || '').querySelector('[data-act="' + act + '"]') || el, name = src.dataset.name || src.getAttribute('aria-label') || src.querySelector('b')?.textContent || '';
    titleSide(cmd === 'prompt' ? (src.getAttribute('aria-checked') === 'true' ? '关闭「' : '开启「') + name + '」' : name, now); setTimeout(drawWire, 460);
  }, next ? 110 : 70);
}
// 记忆那张图也能先看后选：指着「自动归档」或某一档，就按那个画。
function tryTide(el, act) {
  const [cmd, name, value] = act.split('|');
  const next = el && !el.disabled && ((cmd === 'archive' && name === 'auto') || (cmd === 'protocol' && (['memory', 'clean'].includes(name) || (name === 'flag' && value === 'scenes')))) ? act : '';
  if (next === trying) return;
  clearTimeout(tryTimer);
  tryTimer = setTimeout(() => {
    if (disposed || sideKind() !== 'memory') return;
    trying = next;
    const patch = !next ? undefined : cmd === 'archive' ? { autoEnabled: !summaryEngine.readCfg().autoEnabled } : name === 'flag' ? { scenes: !externalProtocol.getConfig().scenes } : { [name]: value };
    const other = sideBody.querySelector('.side-other');
    heminiMorph(other, sideHtml('memory', isLocked(), patch));
    titleSide(!next ? '' : cmd === 'archive' ? (patch.autoEnabled ? '开启「自动归档」' : '关闭「自动归档」') : el.dataset.name || el.textContent || (patch.scenes ? '摘录原句' : '不摘录'));
  }, next ? 110 : 70);
}
function lightFor(key = '') {
  if (sideKind() === 'sample') { sample.light(SAMPLE_LINKS[key] || '', true); clearTimeout(wireTimer); drawWire(); wireTimer = setTimeout(drawWire, 480); }
  else for (const x of sideBody.querySelectorAll('.side-other [data-part]')) x.toggleAttribute('data-lit', !!key && x.dataset.part === key);
}
let wireTimer = 0;
// 手机上样稿不在眼前：改完在底下冒出刚才变的那一句，点它就去看整条。
function hint(el) {
  if (!narrowNow() || guiding() || ui.side || sideKind() !== 'sample') return;
  const fresh = [...sample.el.querySelectorAll('[data-fresh]')].find(x => x.textContent.trim());
  if (!fresh) return;
  const text = fresh.dataset.part === 'options' ? '文末已显示行动选项' : fresh.dataset.part === 'bar' ? '底栏档位已更新' : fresh.textContent.replace(/\s+/g, ' ').trim();
  peekEl.innerHTML = '<small>预览已更新</small><span>' + esc(text.slice(0, 60)) + '</span>';
  peekEl.hidden = false;
  clearTimeout(peekTimer);
  peekTimer = setTimeout(hidePeek, 4200);
}
function hidePeek() { clearTimeout(peekTimer); peekEl.hidden = true; }
const narrowNow = () => !!W.matchMedia?.('(max-width: 560px), (max-width: 760px) and (min-height: 481px)').matches;      // 横着的手机一屏放得下说明，不用从底下升

function jump(page, key, keepSide=false) {
  page = roomOf(page); if (!TABS.some(t => t.key === page)) return; ui.find = false; ui.side = keepSide; ui.tab = page;
  if (key === 'receipt') { render(); externalProtocol?.action('open', 'health'); return; }
  const g = rowsOf(PAGES[page](isLocked())).find(x => x.keys.includes(key)); if (g?.fold) ui.folds.add(g.fold); if (g) ui.at[page] = key; render(); if (!g) { showToast('当前环境不支持该设置'); return; }
  const hit = listEl.querySelector('.item[data-setting="' + key + '"]'); hit?.scrollIntoView({ block: 'center' }); if (!keepSide) hit?.querySelector('.item-b').focus({ preventScroll: true }); hit?.setAttribute('data-found', ''); setSafeTimeout(() => hit?.removeAttribute('data-found'), 1400); settle();
}

// ── 事件 ──
root.addEventListener('keydown', panelKeys);
root.addEventListener('keydown', e => {
  // 搜索框里按 Esc 直接退出搜索；浏览器默认只会清空文字
  if (e.key === 'Escape' && e.target.matches?.('[data-find]') && !guiding()) { e.preventDefault(); e.stopPropagation(); handleAction('find'); return; }
  const room = /^[1-5]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey && !guiding() && !e.target.closest?.('input, textarea, select') ? TABS[e.key - 1] : null; if (room) { e.preventDefault(); handleAction('tab|' + room.key); }
  const k = dlg.querySelector('.keys [data-k="' + (room ? 'num' : e.key.length === 1 ? e.key.toLowerCase() : e.key).replace(/["\\]/g, '') + '"]'); if (!k || (!room && e.key.length === 1 && e.key !== '/' && !(e.metaKey || e.ctrlKey))) return; k.removeAttribute('data-hit'); void k.offsetWidth; k.setAttribute('data-hit', ''); }, true);
root.addEventListener('pointerdown', () => host.setAttribute('data-input', 'pointer'), true);
root.addEventListener('keydown', e => { if (e.key === 'Tab' || e.key.startsWith('Arrow') || e.key === 'Enter' || e.key === ' ') host.removeAttribute('data-input'); }, true);

spotEl.addEventListener('pointerdown', () => { if (!calmNow()) footEl.animate([{ translate: '0' }, { translate: '-9px' }, { translate: '7px' }, { translate: '-4px' }, { translate: '0' }], { duration: 340, easing: 'ease-out' }); });
let tapped = null;
dlg.addEventListener('click', e => {
  tapped = e;
  const btn = e.target.closest?.('[data-act]');
  if (btn) { if (!btn.disabled) handleAction(btn.getAttribute('data-act'), btn); return; }
  const piece = e.target.closest?.('.sample [data-part]');
  if (!piece || e.target.closest('summary')) return;
  const home = SAMPLE_HOME[piece.dataset.part];
  if (home) jump(...home);
});
dlg.addEventListener('cancel', e => {
  e.preventDefault();
  if (guiding()) { tourAct('stop'); return; }
  if (ui.find) { handleAction('find'); return; }
  if (ui.side) { handleAction('side'); return; }
  requestClose();
});
dlg.addEventListener('toggle', e => {
  const f = e.target.getAttribute?.('data-fold');
  if (f && e.target.isConnected) e.target.open ? ui.folds.add(f) : ui.folds.delete(f);
}, true);
if (canHover) {
  const near = e => { const b = e.target.closest?.('[data-act]'); tryOut(b); };
  detailEl.addEventListener('pointerover', near); listEl.addEventListener('pointerover', near); for (const el of [detailEl, listEl]) el.addEventListener('pointerleave', () => tryOut(null));
}
// 每帧最多改一次，只写在会动的那几样上；追着鼠标慢慢靠过去，不跟着抖
let leanRaf = 0, leanX = 0, leanY = 0, goX = 0, goY = 0; const leaners = [deckEl, ...dlg.querySelectorAll('.win')];
const leanStep = () => { leanRaf = 0; if (disposed) return; leanX += (goX - leanX) * .16; leanY += (goY - leanY) * .16; const far = Math.abs(goX - leanX) + Math.abs(goY - leanY) > .003; if (!far) { leanX = goX; leanY = goY; } for (const el of leaners) { el.style.setProperty('--mx', leanX.toFixed(4)); el.style.setProperty('--my', leanY.toFixed(4)); } if (far) leanRaf = W.requestAnimationFrame(leanStep); };
dlg.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse' || calmNow()) return; goX = e.clientX / W.innerWidth * 2 - 1; goY = e.clientY / W.innerHeight * 2 - 1; holo?.point(goX, goY); if (!leanRaf) leanRaf = W.requestAnimationFrame(leanStep); }, { passive: true });
// 手机没有鼠标：拿着的角度偏了多少，投影和卡片那扇窗就跟着转多少；拿不到陀螺仪就跟着手指。拿法人人不一样，以最近几秒的平均角度为正
let restA = null, restB = 0, tiltAt = 0; const swing = (x, y) => { if (calmNow() || disposed) return; const c = v => Math.max(-1, Math.min(1, v)); goX = c(x); goY = c(y); holo?.point(goX, goY); if (!leanRaf) leanRaf = W.requestAnimationFrame(leanStep); };
const tilt = e => { if (e.beta == null || D.hidden) return; const side = W.innerWidth > W.innerHeight, u = side ? e.beta : e.gamma, v = side ? -e.gamma : e.beta; tiltAt = Date.now(); if (restA == null || Math.abs(u - restA) > 70 || Math.abs(v - restB) > 70) { restA = u; restB = v; } restA += (u - restA) * .012; restB += (v - restB) * .012; const x = (u - restA) / 16, y = (v - restB) / 16; if (Math.abs(x - goX) + Math.abs(y - goY) > .02) swing(x, y); };
if (W.matchMedia?.('(pointer: coarse)').matches) {
  // 苹果要弹窗问玩家要权限，为这点效果不值得打扰，跟着手指就好。新版 Chrome 也有这个询问函数，但不用问就给，所以认牌子不认函数
  if (W.DeviceOrientationEvent && !/Apple/.test(W.navigator?.vendor || '')) { W.addEventListener('deviceorientation', tilt, { passive: true }); untilt = () => W.removeEventListener('deviceorientation', tilt); }
  let fx0 = 0, fy0 = 0; dlg.addEventListener('touchstart', e => { fx0 = e.touches[0].clientX; fy0 = e.touches[0].clientY; }, { passive: true }); dlg.addEventListener('touchmove', e => { if (Date.now() - tiltAt > 1500) swing((e.touches[0].clientX - fx0) / W.innerWidth * 1.5, (e.touches[0].clientY - fy0) / W.innerHeight * 1.5); }, { passive: true }); dlg.addEventListener('touchend', () => { if (Date.now() - tiltAt > 1500) swing(0, 0); }, { passive: true });
}
for (const el of [sideBody, listEl]) el.addEventListener('scroll', () => drawWire(), { passive: true });
listEl.addEventListener('scroll', () => tail(), { passive: true });

// 编辑状态独立于设置草稿。切换行或重画面板时保留输入，取消不动正在用的文风。
dlg.addEventListener('submit', e => {
  if (!e.target.matches('.ink-edit')) return;
  e.preventDefault(); if (isLocked() || !ui.styleEdit) return;
  const id=ui.styleEdit.id;
  try {
    const value=styles.save(id==='new'?'':id,e.target.querySelector('[data-ink=name]').value,e.target.querySelector('[data-ink=text]').value);
    remember(); ui.styleEdit=null; ui.styleQuery='';
    mutate(draft,'style',value.id); changed(); heminiSound.play('win');
    detailEl.querySelector('[data-act="style|'+value.id+'"]')?.scrollIntoView({block:'nearest'});
    flush();
  } catch (e) { showToast(e.message,true); }
});
dlg.addEventListener('keydown', e=>{
  if (e.isComposing || !e.target.closest?.('.ink-edit')) return;
  if (e.key==='Escape') { e.preventDefault(); e.stopPropagation(); handleAction('styleForm|cancel'); }
  if (e.key==='Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.target.form?.requestSubmit(); }
});

// 给方案起名：回车就存，Esc 作罢
dlg.addEventListener('submit', e => {
  const f = e.target.closest?.('.kit-form'); if (!f) return; e.preventDefault(); if (isLocked()) return; const id = f.dataset.kit, name = f.querySelector('input').value.trim(), twin = name && heminiKits.find(name); if (twin && twin.id !== id) { showToast('已有同名方案「' + twin.name + '」', true); f.querySelector('input').select(); return; }
  ui.kit = ''; if (id !== 'new') { heminiKits.rename(id, name); render({ card: true }); return; }
  flush().then(() => { const k = heminiKits.add(name, kitState()); if (disposed) return; if (!k) { showToast('方案数量已达上限', true); return; } heminiSound.play('win'); showToast('已保存「' + k.name + '」'); render({ card: true }); });
});
dlg.addEventListener('keydown', e => { if (e.key === 'Escape' && e.target.closest?.('.kit-form')) { e.preventDefault(); e.stopPropagation(); ui.kit = ''; render({ card: true }); } });
dlg.addEventListener('input', e => {
  const el = e.target, field = el?.dataset?.word;
  if (el.dataset.ink==='find') { ui.styleQuery=el.value; render(); return; }
  if (ui.styleEdit && ['name','text'].includes(el.dataset.ink)) { ui.styleEdit[el.dataset.ink]=el.value; return; }
  if (field && canEdit()) {
    remember('word');
    HeminiWords.edit(draft.words, field, el.value, wordCap()); draft.own = null;
    trouble = ''; touched = true;
    ui.folds.add('words');
    render();
    if (pending()) queue(); else renderState();
    return;
  }
  if (el?.matches?.('[data-find]')) { ui.query = el.value; render(); tourSees('find ' + el.value.trim()); return; }
  if (!el?.matches?.('input[type=range][data-param]') || !env?.canWriteParams || !canEdit()) return;
  const key = el.dataset.param;
  let val = Number(el.value);
  if (key === 'openai_max_tokens') val = val >= 65280 ? 65535 : clampNum(val, 1024, 65535, 512, 0);
  else val = clampNum(val, 0, key === 'top_p' ? 1 : 2, .01, 2);
  remember('range-' + key);
  draft.params[key] = val;
  el.style.setProperty('--pct', ((val - el.min) / (el.max - el.min) * 100).toFixed(2) + '%');
  const out = detailEl.querySelector('output[data-out="' + key + '"]');
  if (out) out.textContent = key === 'openai_max_tokens' ? val.toLocaleString('zh-CN') : val.toFixed(2);
  trouble = ''; touched = true;
  if (pending()) queue();
  renderState();
});
async function moveEntry(id,field,value) {
  const d=workDetail.get(id);
  if (!d?.location || isLocked()) return;
  try {
    await heminiWorkLayer.place(d.entry,field,value);
    if (disposed) return;
    workRows();
    const next=workDetail.get(id);
    if (d.manager && (!next || next.tab!==d.tab || field==='pos' || field==='reset')) {
      jump(next?.tab || 'wk_entries',next?id:d.manager,ui.side);
      detailEl.querySelector('[data-place="'+(field==='tab' && next?'pos':'tab')+'"]')?.focus({preventScroll:true});
    } else render({card:true});
  } catch (e) { showToast(e.message,true); }
}
dlg.addEventListener('change', e => {
  const el = e.target;
  if (el?.dataset?.place) return moveEntry(el.dataset.work,el.dataset.place,el.value);
  if (el?.matches?.('input[type=range][data-param]')) render();
});
dlg.addEventListener('focusout', e => {
  const key = e.target?.dataset?.word;
  if (!key || !draft || !e.target.isConnected) return;
  const valid = wordStatus().patch;
  if (valid) { draft.words[key] = HeminiWords.fields(valid)[key]; e.target.value = draft.words[key]; }
});

dlg.addEventListener('keydown', e => {
  const typing = e.target.matches?.('input:not([type=range]),textarea,select');
  if ((e.key === '/' && !typing) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) { e.preventDefault(); if (!ui.find) handleAction('find'); return; }
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.stopPropagation(); if (past.length) undo(); return; }
  if (e.key === 'Enter' && e.target.matches?.('[data-find]') && !e.isComposing) { e.preventDefault(); listEl.querySelector('.book-item')?.click(); return; }
  if (!e.key.startsWith('Arrow')) return;
  if (typing) return;
  const group = e.target.closest?.('[role=radio]')?.closest('[data-setting=style]') || e.target.closest?.('[role=radiogroup]');
  // 像游戏里的菜单：上下换行，左右改值
  if (!group) {
    if (typing || e.target.type === 'range' || ui.find || (guiding() && !stepNow()?.keys && !e.target.closest?.('.list-in'))) return; e.preventDefault(); const keys = visibleKeys(groupsNow), i = keys.indexOf(ui.at[ui.tab]);
    if (/Up|Down/.test(e.key)) return lookAt(keys[Math.min(keys.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))], { focus: true });
    nudge(ui.at[ui.tab], e.key === 'ArrowRight' ? 1 : -1); listEl.querySelector('.item[data-at] .item-b')?.focus({ preventScroll: true }); return;
  }
  const items = [...group.querySelectorAll('[role=radio]:not(:disabled)')], at = items.indexOf(e.target);
  if (at < 0 || items.length < 2) return;
  e.preventDefault();
  const next = items[(at + (/Right|Down/.test(e.key) ? 1 : -1) + items.length) % items.length];
  next.focus();
  next.click();
});

confirmDlg.addEventListener('click', e => {
  if (e.target === confirmDlg) { closeConfirm(); return; }
  const pic = e.target.closest?.('[data-act^="skin|"]'); if (pic) { skinAct(pic.dataset.act.slice(5)); return; }
  const b = e.target.closest?.('[data-cact]');
  if (!b || !confirmAction) return;
  if (b.dataset.cact === 'ok') confirmAction.onOk?.(); else closeConfirm();
});
confirmDlg.addEventListener('cancel', e => { e.preventDefault(); closeConfirm(); });
confirmDlg.addEventListener('keydown', e => {
  if (!confirmAction?.offer || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault(); e.stopPropagation(); const on = e.target.closest?.('.skin-b'); skinAct(skinTone() === 'night' ? 'paper' : 'night'); if (on) confirmDlg.querySelector('.skin-b[aria-checked=true]')?.focus();
});
