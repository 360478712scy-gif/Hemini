// 行动选项只在最后一条角色消息上增强。酒馆已经渲染出的只读文字是降级路径。
// 面板模板在构建时固定，绝不把聊天正文拼到 HTML、脚本、属性或选择器里。
const OPTIONS_HTML = /* @options-view */"";
function mountHeminiOptions(source, raw, live) {
  const key = 'hemini-option-mode';
  const stamps = { send: '已发送', fill: '已填入' };
  const kinds = ['稳妥', '博弈', '大胆'];
  const clean = value => value.replace(/\x60{3}(?:html)?|~{3}/gi, '')
    .replace(/<br\s*\/?>/gi, ' ').replace(/<[^<>]*>/g, '').replace(/\s+/g, ' ').trim();
  const block = [...raw.matchAll(/<options(?=[\s>])[^<>]*>([\s\S]*?)<\/options\s*>/gi)].at(-1)?.[1];
  if (!block || block.length > 16384 || /<(?:script|style|iframe|object|embed|svg|img|audio|video)(?=[\s/>])/i.test(block)) return;
  let items = [...block.matchAll(/<option(?=[\s>])[^<>]*>([\s\S]*?)<\/option\s*>/gi)].map(m => clean(m[1])).filter(Boolean);
  if (!items.length) items = block.split(/\r?\n/).map(s => clean(s).replace(/^(?:[-•·]|\d+[.)、．])\s*/, '')).filter(Boolean);
  if (!items.length || items.length > 24 || items.some(s => s.length > 1024)) return;

  const host = D.createElement('div'), root = host.attachShadow({ mode: 'open' });
  host.setAttribute('data-hemini-deck', ''); host.classList.toggle('light-ink', heminiTone.light);
  const untone = heminiTone.watch(light => host.classList.toggle('light-ink', light));
  const template = D.createElement('template');
  template.innerHTML = OPTIONS_HTML;
  root.appendChild(template.content.cloneNode(true));
  const deck = root.querySelector('.deck'), list = root.querySelector('.list'), note = root.querySelector('.note');
  const modes = [...root.querySelectorAll('.mode')];
  let mode = 'send', sent = false, resize, frame;
  try {
    const stored = W.localStorage.getItem(key);
    if (/^(fill|replace|append)$/.test(stored)) mode = 'fill';      // 以前分“填入”和“追加”，现在合成一种
  } catch { }
  function sync() {
    for (const button of modes) {
      const checked = button.dataset.mode === mode;
      button.setAttribute('aria-checked', String(checked));
      button.tabIndex = checked ? 0 : -1;
    }
  }
  function say(text, err = false) {
    note.hidden = !text;
    note.textContent = text;
    note.classList.toggle('err', err);
  }
  function fitText() {
    const labels = [...list.querySelectorAll('.text')];
    for (const el of labels) { el.style.fontSize = ''; el.classList.remove('wrap'); }
    const ratios = labels.map(el => el.clientWidth / Math.max(1, el.scrollWidth));
    labels.forEach((el,i) => {
      if (ratios[i] >= 1) return;
      if (ratios[i] < .8) el.classList.add('wrap');
      else el.style.fontSize = Math.floor(ratios[i] * 100) / 100 + 'em';
    });
  }
  function choose(button) {
    if (sent || !live() || !host.isConnected) return;
    const text = items[Number(button.dataset.index)];
    const ta = D.getElementById('send_textarea'), send = D.getElementById('send_but');
    if (!ta || ta.disabled || ta.readOnly) return say('输入框暂不可用，可以手动复制这条选项。', true);
    const cur = ta.value;
    if (mode === 'send') {
      if (cur.trim()) return say('输入框中有未发送的内容。可选择「填入」，插入到光标处。');
      if (!send || send.disabled || D.getElementById('mes_stop')?.offsetParent) return say('请等本轮结束后再发送。');
      if (/^\s*\/|[{]{2}|<%/.test(text)) return say('选项里有命令或模板，请先填入并检查。', true);
    }
    // 填入：插在光标那里，选中了一段就换掉那一段
    const from = mode === 'send' ? 0 : ta.selectionStart ?? cur.length, to = mode === 'send' ? cur.length : ta.selectionEnd ?? from, next = cur.slice(0, from) + text + cur.slice(to);
    ta.value = next;
    for (const name of ['input', 'change']) ta.dispatchEvent(new W.Event(name, { bubbles: true }));
    if (ta.value !== next || !live()) return;
    for (const b of list.querySelectorAll('.opt')) {
      b.classList.toggle('picked', b === button);
      b.querySelector('.stamp').textContent = b === button ? stamps[mode] : '';
    }
    fitText();
    if (mode !== 'send') {
      ta.focus(); ta.setSelectionRange(from + text.length, from + text.length);
      say('已填入，可以修改后再发送。');
      return;
    }
    sent = true;
    deck.classList.add('locked');
    say('');
    send.click();
  }
  function setMode(b) {
    mode = b.dataset.mode;
    sync(); say('');
    try { W.localStorage.setItem(key, mode); } catch { }
  }
  for (const [i,text] of items.entries()) {
    const li = D.createElement('li'), btn = D.createElement('button');
    btn.type = 'button'; btn.className = 'opt'; btn.dataset.index = String(i);
    btn.innerHTML = '<span class="no"></span><span class="body"><span class="kind"></span><span class="text"></span></span><span class="go" aria-hidden="true"></span><span class="stamp" aria-hidden="true"></span>';
    btn.querySelector('.no').textContent = String(i + 1);
    btn.querySelector('.text').textContent = text;
    if (items.length === 3) {
      const kind = btn.querySelector('.kind');
      kind.textContent = kinds[i]; kind.dataset.lv = String(i + 1);
    }
    li.appendChild(btn); list.appendChild(li);
  }
  sync();
  deck.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!e.isTrusted || !b) return;
    if (b.classList.contains('mode')) setMode(b);
    else if (b.classList.contains('opt')) choose(b);
  });
  // 只在选项内部有焦点时响应数字，不占用酒馆快捷键或输入框。
  deck.addEventListener('keydown', e => {
    if (!e.isTrusted || e.repeat || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
    const i = modes.indexOf(e.target);
    if (i !== -1 && /^Arrow(Left|Right|Up|Down)$/.test(e.key)) {
      e.preventDefault(); e.stopPropagation();
      const next = modes[(i + (/Left|Up/.test(e.key) ? -1 : 1) + modes.length) % modes.length];
      setMode(next); next.focus();
    } else if (/^[1-9]$/.test(e.key) && Number(e.key) <= items.length) {
      e.preventDefault(); e.stopPropagation();
      choose(list.querySelectorAll('.opt')[Number(e.key) - 1]);
    }
  });
  source.after(host);
  const restore = () => {
    untone(); resize?.disconnect();
    if (frame) W.cancelAnimationFrame(frame);
    host.remove();
    source.hidden = false;
  };
  try {
    source.hidden = true;
    fitText();
    if (W.ResizeObserver) {
      let width = list.clientWidth;
      resize = new W.ResizeObserver(() => {
        if (width === list.clientWidth || frame) return;
        width = list.clientWidth;
        frame = W.requestAnimationFrame(() => { frame = null; fitText(); });
      });
      resize.observe(deck);
    }
    return { host, restore, items };
  } catch { restore(); }
}

// ── 关掉选项以后 ── 以前写的那些跟着收起来，再打开就回来；只管显示，聊天记录不动。
// 关掉之后才写出来的、开场白里带的、角色卡自己要求写的，都不是预设的选项，照常显示
const heminiOptionVeil = (() => {
  const KEY = 'hemini_options_off', MARK = 'data-hm-no-options'; let sheet = null;
  const clear = () => { for (const m of D.querySelectorAll('#chat .mes[' + MARK + ']')) m.removeAttribute(MARK); };
  // 记下是什么时候关的，跟着酒馆设置走，换一台设备也认得
  function since(ctx) {
    const ext = ctx.extensionSettings, on = adapter.readPromptMapFromOai(ctx.chatCompletionSettings, ctx.characterId).addon_guided_options === true, was = ext[KEY] || 0;
    if (on === !was) return was;
    ext[KEY] = on ? 0 : Date.now(); ctx.saveSettingsDebounced?.(); return ext[KEY];
  }
  function sync(ctx, ours) {
    const at = ours ? since(ctx) : 0; if (!at || heminiCompat.state().hits?.includes('options')) return clear();
    if (!sheet?.isConnected) { sheet = D.createElement('style'); sheet.id = 'hemini-options-off-css'; sheet.textContent = '#chat .mes[' + MARK + '] :is(.custom-hm-options,.custom-hm-past,[data-hemini-deck]){display:none!important}'; D.head.append(sheet); }
    for (const el of D.querySelectorAll('#chat .mes[mesid]')) {
      const id = Number(el.getAttribute('mesid')), m = ctx.chat?.[id];
      el.toggleAttribute(MARK, id > 0 && !!m && !m.is_user && /<options?[\s>]/i.test(m.mes || '') && !(new Date(m.gen_started || m.send_date).getTime() >= at));
    }
  }
  return { sync, drop() { clear(); sheet?.remove(); sheet = null; } };
})();

(() => {
  let mounted, pending, observer;
  // 发出下一条以后，这一层就成了旧楼层。酒馆不会重画它，这里照旧楼层的样子把选项收成一行；删掉后面的消息、又回到最后时再展开
  function foldPast({ source, items }) {
    const chat = adapter.getST()?.chat, id = Number(source.closest('.mes')?.getAttribute('mesid')); if (!source.isConnected || !(id < chat?.length - 1) || source.nextElementSibling?.hasAttribute('data-hm-fold')) return;
    const box = D.createElement('details'), sum = D.createElement('summary'), list = D.createElement('div'); box.className = 'custom-hm-past'; box.setAttribute('data-hm-fold', ''); sum.className = 'custom-hm-past-sum'; sum.textContent = '当时的选项'; list.className = 'custom-hm-past-list';
    for (const t of items) { const o = D.createElement('option'); o.textContent = t; list.append(o); } box.append(sum, list); source.hidden = true; source.after(box);
  }
  const release = () => { const old = mounted; mounted = null; if (!old) return; old.restore(); try { foldPast(old); } catch { } };
  const available = ctx => !runtimeDisposed && ctx?.mainApi === 'openai' &&
    CORE_SIGNATURE_IDS.every(id => ctx.chatCompletionSettings?.prompts?.some(p => p?.identifier === id));
  const optionSelector = '.custom-hm-options[data-hemini-options="1"]';
  const displayCopy = body => body?.classList.contains('hidden!') &&
    body.parentElement?.querySelector(':scope > .TH-streaming:not([hidden])');
  // 切预设后 ST 可能只更新规则，屏幕上仍是上一版已经渲染的整页代码。
  // 只接替能和本楼原文、旧版完整静态模板同时对上的独立块，不重绘整楼或执行旧代码。
  function recoverLegacy(body, raw, ctx, floor) {
    const codes = body?.querySelectorAll(':scope > pre > code');
    if (!codes?.length || raw.includes('hemini-option-mode')) return;
    const s = ctx.chatCompletionSettings, ext = ctx.extensionSettings;
    const id = REGEX_DEFS.find(d => d.matchName === '引导行动选项面板')?.id;
    if (!id || !ext?.preset_allowed_regex?.openai?.includes(s.preset_settings_openai) ||
        ext.disabledExtensions?.includes('regex') || !s.extensions?.regex_scripts?.some(r =>
          r?.id === id && !r.disabled && r.enabled !== false && r.replaceString?.includes('data-hemini-options'))) return;
    const blocks = raw.replace(/\r\n?/g, '\n').match(/<options(?=[\s>])[^<>]*>[\s\S]*?<\/options\s*>/gi);
    if (blocks?.length !== 1 || blocks[0].length > 16384) return;
    for (const code of codes) {
      const html = code.textContent.trim();
      if (html.length !== 12978 - 2 + blocks[0].length || !html.startsWith('<!DOCTYPE html>')) continue;
      const at = html.indexOf(blocks[0]);
      if (at < 0 || heminiStamp(html.slice(0, at) + '$1' + html.slice(at + blocks[0].length)) !== '12978.801677927.411329311') continue;
      const source = D.createElement('div');
      source.className = 'custom-hm-options';
      source.setAttribute('data-hemini-options', '1');
      source.textContent = blocks[0].replace(/<[^<>]*>/g, ' ').trim();
      code.parentElement.replaceWith(source);
      // 酒馆助手可能还在显示旧 iframe。仅在这一楼只有旧选项 iframe 时请求助手收回它。
      // 不触发收件、编辑或变量结算事件，也不重新装载同楼的其他前端。
      const mirror = displayCopy(body);
      if (mirror && mirror.querySelectorAll('iframe').length === 1 &&
          mirror.querySelector('iframe[srcdoc*="hemini-option-mode"]') && !body.querySelector('iframe,.TH-render')) {
        Promise.resolve(ctx.eventSource.emit('TH_REQUEST_RENDER_MESSAGE', floor)).then(schedule, schedule);
      }
      return source;
    }
  }
  // updateMessageBlock 可能只替换 .mes_text，助手的整楼观察器收不到通知。
  // 用刚移除的助手面板作凭据，支持不同卡的标签。每楼独立等待，先让原生事件处理。
  const repairs = new Map(), restoring = new WeakSet(), inspected = new WeakSet();
  function cancelRepairs() {
    for (const cancel of repairs.values()) cancel();
    repairs.clear();
  }
  function inRenderRange(chat, id, render) {
    const depth = Number(render.depth || 0);
    if (!depth || chat.length - id <= depth) return true;
    if (!render.depth_ignore_hidden) return false;
    let count = 0;
    for (let i = chat.length - 1; i >= id; --i) {
      if (!chat[i]?.is_system && ++count > depth) return false;
    }
    return true;
  }
  function cardCode(pre) {
    // 助手拼接一个 pre 里的所有 code。存在别的片段时不能只比较第一个。
    const parts = pre?.querySelectorAll('code');
    return parts?.length === 1 && parts[0].parentNode === pre ? parts[0].textContent : null;
  }
  function reservePanel(block, frame) {
    // 仅在原页面逐字相同的等待期沿用旧面板高度，防止几千行样式把聊天顶走。
    // 不改行内样式，不依赖 JS 归还可见性。即便助手未接手也会自行结束。
    const height = frame?.style.height || '150px';
    const box = { visibility:'hidden', height, maxHeight:height, minHeight:'0px', margin:'0px',
      overflow:'hidden', boxSizing:'border-box' };
    try { return block.animate?.([box, box], 320); } catch { /* 不支持时仍可重画。 */ }
  }
  // 整楼第一次插入时也可能没有渲染通知。只接受已授权卡片的静态页面模板，
  // 用这一楼实际的状态值还原模板，核对完整代码。绝不从聊天内容编译正则或脚本。
  function matchesStatusPage(ctx, raw, code) {
    if (!code || !/<StatusBar>[\s\S]*?<\/StatusBar>/i.test(raw) || /<\/?(?:iframe|script|style)\b/i.test(raw)) return false;
    const rules = ctx.characters?.[ctx.characterId]?.data?.extensions?.regex_scripts;
    if (!Array.isArray(rules)) return false;
    const captures = [...raw.matchAll(/<StatusBar>([\s\S]*?)<\/StatusBar>/gi)];
    if (captures.length !== 1) return false;
    // 酒馆 Markdown 渲染会清掉空白行的缩进。
    const clean = text => text.replace(/\r\n?/g,'\n').replace(/^[ \t]+$/gm,'').trim();
    return rules.some(r => {
      if (!r || r.disabled || r.enabled === false || !r.markdownOnly || r.promptOnly ||
          !r.placement?.includes(2) || r.minDepth > 0 || typeof r.replaceString !== 'string') return false;
      const pattern = String(r.findRegex || '').replace(/^\/(.+)\/[gi]*$/,'$1').replaceAll('\\/', '/');
      // 标签可忽略大小写，字符组中的 \s 与 \S 不能互换。
      if (pattern.replace(/StatusBar/gi,'StatusBar') !== '<StatusBar>([\\s\\S]*?)</StatusBar>') return false;
      const html = /^\x60{3}(?:html)?[ \t]*\r?\n(<!DOCTYPE html>[\s\S]*<\/html>)\s*\x60{3}$/i.exec(r.replaceString.trim())?.[1];
      return html?.split('$1').length === 2 && clean(html.replace('$1', () => captures[0][1])) === clean(code);
    });
  }
  function recoverCard(body, old = []) {
    if (!body?.isConnected || restoring.has(body) || old.length > 8 || !body.querySelector(':scope > pre')) return;
    const fresh = !old.length;
    const original = body.querySelector(':scope > pre');
    if (fresh && (inspected.has(original) || repairs.has(body))) return;
    if (!fresh) inspected.add(original);
    const row = body.closest('.mes'), key = row.getAttribute('mesid');
    if (!/^\d+$/.test(key)) return;
    const frames = old.map(n => n.querySelector(':scope > iframe[id^="TH-message--' + key + '--"]'));
    if (frames.some(n => !n)) return;
    const ctx = adapter.getST(), chat = ctx?.chat, id = Number(key), m = chat?.[id], raw = m?.mes;
    const avatar = ctx?.characters?.[ctx.characterId]?.avatar, choice = m?.swipe_id;
    if (!available(ctx) || !avatar || !m || m.is_user || m.is_system || typeof raw !== 'string' ||
        /\x60{3}|~~~|<!doctype|<(?:html|head|body)\b/i.test(raw)) return;
    const prior = fresh ? [cardCode(original)] : old.map(n => cardCode(n.querySelector(':scope > pre')));
    if (prior.some(code => !code || !/<(?:html|head|body)\b|<!doctype\s+html/i.test(code))) return;
    function unchanged(live) {
      const ext = live?.extensionSettings, render = ext?.tavern_helper?.render;
      if (!body.isConnected || body.closest('.mes') !== row || row.getAttribute('mesid') !== key ||
          !available(live) || live.chat !== chat || chat[id] !== m || raw !== m.mes || choice !== m.swipe_id ||
          m.is_user || m.is_system || live.characters?.[live.characterId]?.avatar !== avatar ||
          !externalProtocol?.getConfig?.().formatRepair || !render?.enabled || render.allow_streaming !== false ||
          !inRenderRange(chat, id, render) || !ext.character_allowed_regex?.includes(avatar) ||
          ext.disabledExtensions?.includes('regex') || row.querySelector('iframe,.TH-render,.TH-streaming,.edit_textarea') ||
          (live.streamingProcessor && !live.streamingProcessor.isFinished)) return;
      const blocks = [...row.querySelectorAll('pre')];
      if (fresh && (chat.length !== id + 1 || blocks[0] !== original || !matchesStatusPage(live,raw,prior[0]))) return;
      if (blocks.length === prior.length && blocks.every((n,i) => n.parentNode === body && cardCode(n) === prior[i])) return blocks;
    }
    const blocks = unchanged(ctx);
    if (!blocks) return;
    inspected.add(original);
    repairs.get(body)?.();
    const holds = blocks.map((n,i) => reservePanel(n, frames[i]));
    const restore = () => holds.forEach(a => a?.cancel());
    const timer = setTimeout(() => {
      repairs.delete(body);
      try {
        const live = adapter.getST();
        if (!unchanged(live)) return restore();
        // 只发助手的绘制请求，绝不重放收件、编辑、变量或生成事件。
        restoring.add(body);
        const done = () => { restore(); restoring.delete(body); schedule(); };
        Promise.resolve().then(() => live.eventSource.emit('TH_REQUEST_RENDER_MESSAGE', id)).then(done, done);
      } catch { restore(); }
    }, 220);
    repairs.set(body, () => { clearTimeout(timer); restore(); });
  }
  function update() {
    pending = null;
    try { const c = adapter.getST(); if (c) heminiOptionVeil.sync(c, available(c)); } catch { }
    try {
      const ctx = adapter.getST(), chat = ctx?.chat, id = chat?.length - 1, m = chat?.[id];
      if (available(ctx) && m && !m.is_user && !m.is_system && typeof m.mes === 'string' &&
          /<StatusBar>/i.test(m.mes)) {
        recoverCard(D.querySelector('#chat > .mes[mesid="' + id + '"] > .mes_block > .mes_text'));
      }
      if (!available(ctx) || !m || m.is_user || m.is_system || typeof m.mes !== 'string' || m.mes.length > 256000) return release();
      const mend = !!externalProtocol?.getConfig?.().formatRepair, neat = mend ? HeminiDisplay.view(m.mes) : m.mes; if (!/<options(?=[\s>])/i.test(neat)) return release();
      const raw = m.mes, choice = m.swipe_id;
      const body = D.querySelector('#chat .mes[mesid="' + id + '"] > .mes_block > .mes_text');
      const sources = body?.querySelectorAll(optionSelector);
      const original = sources?.length === 1 ? sources[0] : !sources?.length ? recoverLegacy(body, raw, ctx, id) : null;
      if (!original) return release();
      // 卡片另有前端时，助手可能以可见副本代替整条原文。只增强其中与本楼选项一致的节点。
      const mirror = displayCopy(body);
      const copies = mirror && mirror.querySelectorAll(optionSelector);
      const source = !mirror ? original : copies.length === 1 && copies[0].textContent === original.textContent ? copies[0] : null;
      if (!source || source.closest('pre,code,details,[data-hemini-deck]')) return release();
      if (mounted?.source === source && mounted.host.isConnected && mounted.live()) return;
      release(); source.parentElement?.querySelector(':scope > [data-hm-fold]')?.remove();
      const live = () => {
        const current = adapter.getST();
        return available(current) && current.chat === chat && chat.length === id + 1 && chat[id] === m &&
          raw === m.mes && choice === m.swipe_id && original.isConnected && source.isConnected &&
          source.closest('.mes')?.getAttribute('mesid') === String(id);
      };
      const parsed = mend ? HeminiDisplay.boundaries(neat) : raw;
      const view = mountHeminiOptions(source, parsed, live);
      if (view) mounted = { ...view, source, live };
    } catch { release(); }
  }
  function schedule() {
    if (!pending && !runtimeDisposed) pending = setTimeout(update, 0);
  }
  const ctx = adapter.getST(), es = ctx?.eventSource;
  if (es?.on && (es.removeListener || es.off)) {
    for (const name of ['APP_READY','CHAT_CHANGED','MORE_MESSAGES_LOADED','CHAT_LOADED','MAIN_API_CHANGED',
      'OAI_PRESET_CHANGED_AFTER','CHARACTER_MESSAGE_RENDERED','USER_MESSAGE_RENDERED','MESSAGE_UPDATED',
      'MESSAGE_SWIPED','MESSAGE_EDITED','MESSAGE_DELETED','GENERATION_STOPPED','GENERATION_ENDED','SETTINGS_UPDATED']) {
      const event = ctx.eventTypes?.[name];
      if (!event) continue;
      const handler = name === 'CHAT_CHANGED' ? () => { cancelRepairs(); schedule(); } : schedule;
      es.on(event, handler);
      cleanupFns.push(() => (es.removeListener || es.off).call(es, event, handler));
    }
  }
  // 只复查被移除的面板或最后一楼助手显示副本的增减。普通逐字输出不用重复扫描选项。
  const chat = D.getElementById('chat');
  if (W.MutationObserver && chat) {
    observer = new W.MutationObserver(changes => {
      for (const change of changes) {
        if (change.target === chat) {
          if ([...change.addedNodes].some(n => n.matches?.('.mes'))) schedule();
        } else if (change.removedNodes.length && change.target.matches?.('#chat > .mes > .mes_block > .mes_text')) {
          const old = [...change.removedNodes].filter(n => n.matches?.('.TH-render'));
          if (old.length) recoverCard(change.target, old);
        }
      }
      if (mounted && (!mounted.host.isConnected || !mounted.source.isConnected)) return schedule();
      for (const change of changes) {
        if (!change.target.matches?.('.mes.last_mes > .mes_block,.mes.last_mes .TH-streaming')) continue;
        for (const node of [...change.addedNodes, ...change.removedNodes]) {
          if (node.matches?.('.TH-streaming') || node.querySelector?.(optionSelector)) return schedule();
        }
      }
    });
    observer.observe(chat, { childList: true, subtree: true });
  }
  cleanupFns.push(() => { clearTimeout(pending); cancelRepairs(); observer?.disconnect(); release(); heminiOptionVeil.drop(); });
  // 认出“这张卡自己要写选项”比进聊天晚一点，认出来以后再看一遍
  setTimeout(() => { if (!runtimeDisposed) cleanupFns.push(heminiCompat.onChange(schedule)); }, 0);
  schedule();
})();
