function handleAction(act) {
  if (!act || !draft || !env) return;
  const parts = act.split('|');
  const cmd = parts[0];
  const arg = parts[1];
  const arg2 = parts[2];
  const p = draft.prompts;
  const keep = () => renderAll({ keepScroll: true, focusAct: act });

  if (cmd === 'close') { requestClose(); return; }
  if (cmd === 'entry') { heminiEntrances.toggle(arg); keep(); return; }
  if (cmd === 'archive') { if (!ui.saving && env.isHemini) { changeArchiveSetting(arg,arg2); keep(); } return; }
  if (cmd === 'albumPage') {
    ui.volumePage = Number(arg) || 0; keep();
    detailEl.querySelector('.album-pages')?.scrollIntoView({block:'start',behavior:'instant'});
    return;
  }
  if (cmd === 'find') {
    if (ui.find) { ui.find = false; renderAll({ focusAct: 'find' }); }
    else showFind();
    return;
  }
  if (cmd === 'jump' && TABS.some(t => t.key === arg)) { jump(arg, arg2); return; }
  if (cmd === 'tab' && TABS.some(t => t.key === arg)) {
    if (ui.tab !== arg || ui.find) {
      ui.find = false;
      ui.tab = arg;
      renderAll({ keepScroll: false });
      headingEl.focus({ preventScroll: true });
    }
    guide.onTab(dlg,arg);
    return;
  }
  if (cmd === 'theme' || cmd === 'tavernLook') {
    tavernLook.commit(cmd === 'theme' ? arg : themeMode,cmd === 'tavernLook' ? arg : tavernLook.read());
    keep();
    return;
  }
  if (cmd === 'hideNativeReasoning') {
    if (env.isHemini && !ui.saving) { nativeReasoningView.toggle(); keep(); }
    return;
  }
  if (cmd === 'protocol' && externalProtocol) {
    if (env.isHemini && !ui.saving) {
      externalProtocol.action(arg, arg2);
      if (arg !== 'open' && arg !== 'models') keep();
    }
    return;
  }
  if (cmd === 'openSummary') {
    try { summaryEngine && summaryEngine.openModal(); } catch { }
    return;
  }
  if (cmd === 'pageHelp') {
    if (ui.find) { ui.find = false; renderAll({focusAct:'pageHelp'}); }
    guide.openSection(ui.tab);
    return;
  }
  if (cmd === 'openGuide') {
    try { typeof externalGuideLauncher === 'function' && externalGuideLauncher(); } catch { }
    return;
  }
  if (cmd === 'toggleAutoUpdate' && externalUpdater && typeof externalUpdater.setAutoUpdate === 'function') {
    const next = externalUpdater.setAutoUpdate(!externalUpdater.readAutoUpdate());
    showToast(next ? '已开启后台自动静默更新' : '已关闭自动更新，可随时手动检查', false);
    return;
  }
  if (cmd === 'checkUpdate' && externalUpdater && typeof externalUpdater.checkNow === 'function') {
    externalUpdater.checkNow();
    return;
  }
  if (cmd === 'applyUpdate' && externalUpdater && typeof externalUpdater.applyNow === 'function') {
    if (!env.isHemini || !env.canWritePrompts || ui.saving) return;
    externalUpdater.applyNow();
    return;
  }
  if (!env.isHemini || !env.canWritePrompts || ui.saving) return;

  if (cmd === 'prompt' && Object.prototype.hasOwnProperty.call(DEFAULT_PROMPTS, arg)) {
    p[arg] = !p[arg];
    if (arg === HeminiWords.id && !p[arg] && wordStatus().error)
      draft.words = { ...saved.words };
    if (arg === 'hemini_slate_cot' && !p[arg]) restoreEffort();
    keep();
    return;
  }
  if (cmd === 're' && env.canWriteParams && ['auto', 'low', 'medium', 'high', 'max'].includes(arg)) {
    draft.params.reasoning_effort = arg;
    draft.params.show_thoughts = false;
    ui.lastEffort = arg;
    if (p.hemini_cot_full_mode) p.hemini_cot_full_mode = false;
    keep();
    return;
  }
  if (cmd === 'cotonly') {
    const isOn = !!p.hemini_cot_full_mode || (env.canWriteParams && draft.params.reasoning_effort === 'min');
    if (!isOn) {
      if (env.canWriteParams && draft.params.reasoning_effort && draft.params.reasoning_effort !== 'min') {
        ui.lastEffort = draft.params.reasoning_effort;
      }
      p.hemini_slate_cot = true;
      p.hemini_cot_full_mode = true;
      if (env.canWriteParams) {
        draft.params.reasoning_effort = 'min';
        draft.params.show_thoughts = false;
      }
    } else {
      p.hemini_cot_full_mode = false;
      if (env.canWriteParams && draft.params.reasoning_effort === 'min') {
        draft.params.reasoning_effort = ui.lastEffort || 'auto';
        draft.params.show_thoughts = false;
      }
    }
    keep();
    return;
  }
  if (cmd === 'agency') {
    for (const item of AGENCY_ITEMS) p[item.id] = (item.id === arg);
    keep();
    return;
  }
  if (cmd === 'pace') {
    for (const item of PACE_ITEMS) p[item.id] = (item.id === arg);
    keep();
    return;
  }
  if (cmd === 'pov') {
    p.hemini_pov_first = (arg === 'first');
    p.hemini_pov_second = (arg === 'second');
    p.hemini_pov_third = (arg === 'third');
    keep();
    return;
  }
  if (cmd === 'style') {
    for (const item of STYLE_ITEMS) p[item.id] = (item.id === arg);
    keep();
    return;
  }
  if (cmd === 'r18lv') {
    const lv = Number(arg);
    applyR18Level(p, lv, !!draft.bdsmPref);
    keep();
    return;
  }
  if (cmd === 'r18bdsm') {
    draft.bdsmPref = !draft.bdsmPref;
    keep();
    return;
  }
  if (cmd === 'scheme') {
    const sc = SCHEMES.find(x => x.key === arg);
    if (sc) {
      Object.assign(p, sc.patch);
      if (!p.hemini_slate_cot) restoreEffort();
      keep();
      showToast('已选「' + sc.label + '」，保存后生效。', false);
    }
    return;
  }
  if (cmd === 'regex' && env.canWriteRegex) {
    draft.regexes[arg] = !draft.regexes[arg];
    keep();
    return;
  }
  if (cmd === 'mindmode') {
    p.hemini_mind_end = (arg === 'end');
    p.hemini_mind_inline = (arg === 'inline');
    p.hemini_mind_veil = (arg === 'veil');
    keep();
    return;
  }
  if (cmd === 'cotdisp' && env.canWriteRegex) {
    draft.regexes[RX_COT_FOLD] = (arg === 'fold');
    draft.regexes[RX_COT_HIDE] = (arg === 'hide');
    keep();
    return;
  }
  if (cmd === 'step' && env.canWriteParams) {
    const delta = Number(arg2);
    if (arg === 'temperature') draft.params.temperature = clampNum(draft.params.temperature + delta, 0, 2, 0.05, 2);
    else if (arg === 'top_p') draft.params.top_p = clampNum(draft.params.top_p + delta, 0, 1, 0.01, 2);
    else if (arg === 'openai_max_tokens') draft.params.openai_max_tokens = Math.min(65535, Math.max(1024, Math.round(draft.params.openai_max_tokens + delta)));
    keep();
    return;
  }
  if (cmd === 'wordLink') {
    const { patch } = wordStatus();
    if (draft.words.gap != null) draft.words.gap = null;
    else if (patch) draft.words.gap = patch.wordMax-patch.wordMin;
    keep();
    return;
  }
  if (cmd === 'wordSuggest' || cmd === 'wordReset') {
    const { suggested } = wordStatus();
    if (cmd === 'wordReset') draft.words = resetWordDraft();
    else if (suggested) draft.words.max = String(suggested);
    keep();
    return;
  }
  if (cmd === 'discard') {
    draft = {
      prompts: { ...saved.prompts },
      params: { ...saved.params },
      regexes: { ...saved.regexes },
      bdsmPref: saved.bdsmPref,
      words: { ...saved.words },
    };
    renderAll({ keepScroll: true });
    showToast('已放弃未保存更改', false);
    return;
  }
  if (cmd === 'save') { commitSave().then(ok=>{ if (ok) guide.onSaved(dlg); }); return; }
  if (cmd === 'askReset') {
    openConfirm({
      title: titleOf('preferences'),
      html: esc(hintOf('preferences')),
      cancelText: '取消',
      okText: '确认恢复',
      danger: true,
      onOk: async () => {
        closeConfirm();
        draft.prompts = { ...DEFAULT_PROMPTS };
        draft.bdsmPref = false;
        draft.words = HeminiWords.fields();
        if (env.canWriteParams) draft.params = { ...DEFAULT_PARAMS };
        if (env.canWriteRegex) {
          for (const def of REGEX_DEFS) draft.regexes[def.id] = def.defaultOn;
        }
        renderAll({ keepScroll: true });
        await commitSave();
      },
    });
  }
}

// ── 事件绑定 ──
root.addEventListener('keydown',panelKeys);
root.addEventListener('pointerdown', () => host.setAttribute('data-input', 'pointer'), true);
root.addEventListener('keydown', e => {
  if (e.key === 'Tab' || e.key.startsWith('Arrow') || e.key === 'Enter' || e.key === ' ') {
    host.removeAttribute('data-input');
  }
}, true);

dlg.addEventListener('click', e => {
  if (e.target === dlg) { requestClose(); return; }
  const btn = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
  if (btn && !btn.disabled) {
    handleAction(btn.getAttribute('data-act'));
    return;
  }
  const tipAnchor = e.target && e.target.closest ? e.target.closest('[data-tip-b]') : null;
  if (tipAnchor) {
    if (!tipEl.hidden) hideTip();
    else showTip(tipAnchor);
    return;
  }
  hideTip();
});

dlg.addEventListener('cancel', e => {
  e.preventDefault();
  if (ui.find) { handleAction('find'); return; }
  requestClose();
});

dlg.addEventListener('toggle', e => {
  const f = e.target && e.target.getAttribute ? e.target.getAttribute('data-fold') : '';
  if (f && e.target.isConnected) {
    if (e.target.open) ui.folds.add(f);
    else ui.folds.delete(f);
  }
}, true);

dlg.addEventListener('input', e => {
  const el = e.target;
  const field = el?.dataset?.word;
  if ((field === 'min' || field === 'max') && draft && env?.isHemini && env.canWritePrompts && !ui.saving) {
    HeminiWords.edit(draft.words, field, el.value, wordCap());
    if (draft.words.gap != null) {
      const key = field === 'min' ? 'max' : 'min';
      detailEl.querySelector('[data-word="' + key + '"]').value = draft.words[key];
    }
    const info = wordStatus();
    const hint = detailEl.querySelector('#word-hint');
    hint.textContent = info.hint;
    hint.classList.toggle('word-error', !!info.error);
    for (const input of detailEl.querySelectorAll('[data-word]'))
      input.setAttribute('aria-invalid', String(!!info.error && input.dataset.word === info.field));
    const suggest = detailEl.querySelector('[data-act="wordSuggest"]');
    if (suggest) suggest.disabled = !info.suggested;
    detailEl.querySelector('[data-act="wordLink"]').disabled = draft.words.gap == null && !!info.error;
    detailEl.querySelector('[data-act="wordReset"]').disabled = !HeminiWords.changed(resetWordDraft(), draft.words);
    const diff = computeDiff(saved,draft,env);
    renderFooter(diff,false);
    const tab = staffEl.querySelector('[data-act="tab|style"]');
    if (tab && diff.dirtyTabs.has('style') !== !!tab.querySelector('.staff-dot')) {
      if (diff.dirtyTabs.has('style')) tab.insertAdjacentHTML('beforeend','<i class="staff-dot" aria-hidden="true"></i>');
      else tab.querySelector('.staff-dot')?.remove();
    }
    return;
  }
  if (el?.matches?.('[data-find]')) {
    detailEl.querySelector('.lab-results').innerHTML = searchResults(el.value);
    return;
  }
  if (!el || !el.matches || !el.matches('input[type=range][data-param]') || !env || !env.canWriteParams) return;
  const key = el.getAttribute('data-param');
  let val = Number(el.value);
  let pct = '0%';
  let text = '';
  if (key === 'temperature') {
    val = clampNum(val, 0, 2, 0.01, 2);
    pct = (val / 2 * 100).toFixed(1) + '%';
    text = val.toFixed(2);
  } else if (key === 'top_p') {
    val = clampNum(val, 0, 1, 0.01, 2);
    pct = (val / 1 * 100).toFixed(1) + '%';
    text = val.toFixed(2);
  } else if (key === 'openai_max_tokens') {
    val = Number(val) >= 65280 ? 65535 : clampNum(val, 1024, 65535, 512, 0);
    pct = ((val - 1024) / (65535 - 1024) * 100).toFixed(1) + '%';
    text = String(val);
  } else return;
  draft.params[key] = val;
  el.style.setProperty('--pct', pct);
  const out = detailEl.querySelector('output[data-out="' + key + '"]');
  if (out) out.textContent = text;
  // 仅更新底栏与左侧未保存标记，避免拖动时重建滑条失焦
  const diff = computeDiff(saved, draft, env);
  const canSave = env.isHemini && env.canWritePrompts && diff.count > 0 && !ui.saving;
  const saveBtn = footEl.querySelector('[data-act=save]');
  if (saveBtn) {
    saveBtn.disabled = !canSave;
    saveBtn.textContent = diff.count > 0 ? '保存并应用' : '无改动';
  }
  const badge = footEl.querySelector('.foot-summary .tag');
  if (badge) {
    badge.className = 'tag' + (diff.count > 0 ? ' brass' : '');
    badge.textContent = diff.count > 0 ? (diff.count + ' 项待保存') : '已同步';
  }
});

dlg.addEventListener('change', e => {
  const el = e.target;
  if (summarySelection(el)) {
    renderAll({keepScroll:true});
    detailEl.querySelector('[data-summary="modelSel"]')?.focus({preventScroll:true});
    return;
  }
  if (el && el.matches && el.matches('input[type=range][data-param]')) {
    renderAll({ keepScroll: true });
  }
});

dlg.addEventListener('pointerover', e => {
  const a = e.target && e.target.closest ? e.target.closest('[data-tip-b]') : null;
  if (a) showTip(a);
});
dlg.addEventListener('pointerout', e => {
  const a = e.target && e.target.closest ? e.target.closest('[data-tip-b]') : null;
  if (a) hideTip();
});
dlg.addEventListener('focusin', e => {
  const a = e.target && e.target.closest ? e.target.closest('[data-tip-b]') : null;
  if (a) showTip(a);
});
dlg.addEventListener('focusout', e => {
  const key = e.target?.dataset?.word;
  if ((key === 'min' || key === 'max') && draft && e.target.isConnected) {
    const valid = wordStatus().patch;
    if (valid) e.target.value = draft.words[key] = HeminiWords.fields(valid)[key];
  }
  const a = e.target && e.target.closest ? e.target.closest('[data-tip-b]') : null;
  if (a) hideTip();
});
detailEl.addEventListener('scroll', hideTip, { passive: true });

dlg.addEventListener('keydown', e => {
  if ((e.key === '/' && !e.target.matches('input,textarea')) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
    e.preventDefault(); if (!ui.find) showFind(); return;
  }
  if (e.key === 'Enter' && e.target.matches('[data-find]') && !e.isComposing) {
    e.preventDefault(); detailEl.querySelector('.lab-result')?.click(); return;
  }
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
  const grp = e.target && e.target.closest ? e.target.closest('[role=radiogroup]') : null;
  if (!grp) return;
  const items = Array.from(grp.querySelectorAll('[role=radio]:not(:disabled)'));
  const idx = items.indexOf(e.target);
  if (idx < 0 || items.length < 2) return;
  e.preventDefault();
  const dir = (e.key === 'ArrowRight' || e.key === 'ArrowDown') ? 1 : -1;
  const next = items[(idx + dir + items.length) % items.length];
  next.focus();
  next.click();
});

confirmDlg.addEventListener('click', e => {
  if (e.target === confirmDlg) { closeConfirm(); return; }
  const btn = e.target && e.target.closest ? e.target.closest('[data-cact]') : null;
  if (!btn || !confirmAction) return;
  const act = btn.getAttribute('data-cact');
  const cur = confirmAction;
  if (act === 'cancel') closeConfirm();
  else if (act === 'mid' && cur.onMid) cur.onMid();
  else if (act === 'ok' && cur.onOk) cur.onOk();
});
confirmDlg.addEventListener('cancel', e => {
  e.preventDefault();
  closeConfirm();
});
