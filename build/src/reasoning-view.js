// 酒馆原生思考是 .mes_text 的同级节点。全页只挂一条样式，切预设时撤下。
// 不改聊天。酒馆把五栏从正文移到「已解析」区时，只补一份显示，不复用模型原生记录。
const nativeReasoningView = (() => {
  const key = 'hemini-hide-native-reasoning-v1';
  const title = '隐藏酒馆原生思考';
  const ready = 'details.mes_reasoning_details[data-type="parsed"][data-state="done"][data-has-content="true"]';
  const marker = '[data-hemini-parsed-slate]';
  const owned = new WeakSet();
  let hidden = true, style, template;
  try { hidden = W.localStorage.getItem(key) !== '0'; } catch { }

  function available() {
    const ctx = adapter.getST(), prompts = ctx?.chatCompletionSettings?.prompts;
    return !runtimeDisposed && ctx?.mainApi === 'openai' && Array.isArray(prompts) &&
      CORE_SIGNATURE_IDS.every(id => prompts.some(p => p?.identifier === id));
  }
  function canFold(ctx) {
    const s = ctx.chatCompletionSettings, ext = ctx.extensionSettings, rx = s.extensions?.regex_scripts;
    if (ext?.disabledExtensions?.includes('regex') || !ext?.preset_allowed_regex?.openai?.includes(s.preset_settings_openai) ||
        !Array.isArray(rx)) return false;
    const enabled = id => rx.some(r => r?.id === id && !r.disabled && r.enabled !== false);
    return enabled(RX_COT_FOLD) && !enabled(RX_COT_HIDE) &&
      ['界面样式表', '思维链分栏'].every(name => enabled(REGEX_DEFS.find(d => d.matchName === name)?.id));
  }
  function fields(box, ctx) {
    const block = box.closest('.mes_block'), id = Number(block?.parentElement?.getAttribute('mesid'));
    const msg = ctx.chat?.[id];
    if (!msg || msg.is_user || msg.is_system || msg.extra?.reasoning_type !== 'parsed' ||
        !box.matches(ready) || block.querySelector('.mes_text .custom-hm-slate') || !canFold(ctx)) return;
    const content = box.querySelector('.mes_reasoning');
    if (!content || content.querySelector('style,script,[hidden],[style],iframe,pre,code,details')) return;
    const text = content.textContent.trim();
    if (!text || text.length > 8192 || !text.startsWith('【')) return;
    const parts = text.split(/^[ \t　]*【\s*([^【】\r\n]{1,10}?)\s*】/gm);
    if (parts.length !== 11 || parts[0] || parts.filter((_, i) => i % 2).join() !== '局势,因果,黑箱,活人,镜头') return;
    const values = [2, 4, 6, 8, 10].map(i => parts[i].trim());
    if (values.every(Boolean)) return values;
  }
  function remove(node) {
    if (owned.has(node)) node.remove();
  }
  function restore(block) {
    const prev = block.querySelector(':scope > ' + marker);
    const box = block.querySelector(':scope > ' + ready);
    const values = box && fields(box, adapter.getST());
    if (!values) { remove(prev); return; }
    if (prev && owned.has(prev) && prev.previousElementSibling === box &&
        [...prev.shadowRoot.querySelectorAll('.hm-txt')].every((el, i) => el.textContent === values[i])) return;
    remove(prev);
    if (!template) {
      template = D.createElement('template');
      // HTML 只有构建时生成的固定空模板，消息里的文字只能写入 textContent。
      template.innerHTML = /* @parsed-slate */"";
    }
    const host = D.createElement('div');
    owned.add(host);
    host.setAttribute('data-hemini-parsed-slate', '');
    const root = host.attachShadow({ mode: 'open' });
    root.appendChild(template.content.cloneNode(true));
    root.querySelectorAll('.hm-txt').forEach((el, i) => { el.textContent = values[i]; });
    box.after(host);
  }
  function clear() {
    style?.remove();
    D.querySelectorAll('#chat .mes > .mes_block > ' + marker).forEach(remove);
  }
  function sync() {
    try {
      if (!hidden || !available()) { clear(); return; }
      if (!style) {
        style = D.createElement('style');
        style.id = 'hemini-native-view';
        const scope = '#chat .mes > .mes_block > ';
        style.textContent = scope + 'details.mes_reasoning_details:not(:has(.reasoning_edit_textarea)),' +
          scope + marker + '{display:none}' + scope + ready + ':not(:has(.reasoning_edit_textarea)) + ' + marker + '{display:block}';
      }
      if (!style.parentNode) D.head?.appendChild(style);
      const nodes = D.querySelectorAll('#chat .mes > .mes_block > :is(' + ready + ',' + marker + ')');
      for (const block of new Set([...nodes].map(el => el.parentElement))) restore(block);
    } catch { clear(); }
  }
  function updateMessage(id) {
    if (!hidden || !style?.parentNode || !Number.isInteger(id)) return;
    try {
      const block = D.querySelector('#chat .mes[mesid="' + id + '"] > .mes_block');
      if (block) restore(block);
    } catch { /* 无法确认来源时保留宿主原样。 */ }
  }
  function toggle() {
    if (!available()) return;
    hidden = !hidden;
    sync();
    try { W.localStorage.setItem(key, hidden ? '1' : '0'); }
    catch { notifyPanelToast('浏览器限制存储，本次选择只在当前页面生效。', true); }
  }
  function row(locked) {
    if (!available()) return '';
    const desc = hidden
      ? '隐藏「思考中……」和酒馆原生记录，保留 Hemini 思维链。仅在本浏览器生效。'
      : '沿用酒馆的显示设置。能看到哪些记录取决于模型返回的内容。';
    return '<div class="set-row" data-setting="native"><div class="set-copy"><span class="set-title"><b>' + title +
      '</b><span class="tag">立即生效</span></span><small>' + desc + '</small></div>' +
      toggleSwitch('hideNativeReasoning', hidden, title, locked) + '</div>';
  }
  cleanupFns.push(clear);
  const ctx = adapter.getST(), es = ctx?.eventSource;
  if (es?.on && (es.removeListener || es.off)) {
    const on = (name, fn) => {
      const ev = ctx.eventTypes?.[name];
      if (!ev) return;
      es.on(ev, fn);
      cleanupFns.push(() => (es.removeListener || es.off).call(es, ev, fn));
    };
    for (const name of ['APP_READY', 'MAIN_API_CHANGED', 'OAI_PRESET_CHANGED_AFTER', 'CHAT_CHANGED', 'MORE_MESSAGES_LOADED']) on(name, sync);
    for (const name of ['CHARACTER_MESSAGE_RENDERED', 'MESSAGE_SWIPED', 'MESSAGE_UPDATED', 'MESSAGE_EDITED',
      'MESSAGE_REASONING_EDITED', 'MESSAGE_REASONING_DELETED']) on(name, updateMessage);
  }
  sync();
  return { row, toggle, sync, available, isHidden: () => hidden };
})();
