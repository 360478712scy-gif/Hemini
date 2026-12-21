// 行动选项只在最后一条角色消息上增强。酒馆已经渲染出的只读文字是降级路径。
// 面板模板在构建时固定，绝不把聊天正文拼到 HTML、脚本、属性或选择器里。
function mountHeminiOptions(source, raw, live) {
  const key = 'hemini-option-mode';
  const stamps = { send: '已发送', replace: '已填入', append: '已追加' };
  const kinds = ['稳妥', '博弈', '大胆'];
  const clean = value => value.replace(/\x60{3}(?:html)?|~{3}/gi, '')
    .replace(/<br\s*\/?>/gi, ' ').replace(/<[^<>]*>/g, '').replace(/\s+/g, ' ').trim();
  const block = [...raw.matchAll(/<options(?=[\s>])[^<>]*>([\s\S]*?)<\/options\s*>/gi)].at(-1)?.[1];
  if (!block || block.length > 16384 || /<(?:script|style|iframe|object|embed|svg|img|audio|video)(?=[\s/>])/i.test(block)) return;
  let items = [...block.matchAll(/<option(?=[\s>])[^<>]*>([\s\S]*?)<\/option\s*>/gi)].map(m => clean(m[1])).filter(Boolean);
  if (!items.length) items = block.split(/\r?\n/).map(s => clean(s).replace(/^(?:[-•·]|\d+[.)、．])\s*/, '')).filter(Boolean);
  if (!items.length || items.length > 24 || items.some(s => s.length > 1024)) return;

  const host = D.createElement('div'), root = host.attachShadow({ mode: 'open' });
  host.setAttribute('data-hemini-deck', '');
  const template = D.createElement('template');
  template.innerHTML = /* @options-view */"";
  root.appendChild(template.content.cloneNode(true));
  const deck = root.querySelector('.deck'), list = root.querySelector('.list'), note = root.querySelector('.note');
  const modes = [...root.querySelectorAll('.mode')];
  let mode = 'send', sent = false, resize, frame;
  try {
    const stored = W.localStorage.getItem(key);
    if (Object.hasOwn(stamps, stored)) mode = stored;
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
      if (cur.trim()) return say('已保留输入框里的草稿。可以选择「追加」或「填入」。');
      if (!send || send.disabled || D.getElementById('mes_stop')?.offsetParent) return say('请等本轮结束后再发送。');
      if (/^\s*\/|[{]{2}|<%/.test(text)) return say('选项里有命令或模板，请先填入并检查。', true);
    }
    const next = mode === 'append' ? cur + (cur && !cur.endsWith('\n') ? '\n' : '') + text : text;
    ta.value = next;
    for (const name of ['input', 'change']) ta.dispatchEvent(new W.Event(name, { bubbles: true }));
    if (ta.value !== next || !live()) return;
    for (const b of list.querySelectorAll('.opt')) {
      b.classList.toggle('picked', b === button);
      b.querySelector('.stamp').textContent = b === button ? stamps[mode] : '';
    }
    fitText();
    if (mode !== 'send') {
      ta.focus();
      say(mode === 'append' ? '已接在输入框末尾。' : '已填入，可以改完再发。');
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
    resize?.disconnect();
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
    return { host, restore };
  } catch { restore(); }
}

(() => {
  let mounted, pending, observer;
  const release = () => { mounted?.restore(); mounted = null; };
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
  // 其他插件可能只替换 .mes_text，酒馆助手只观察整楼替换。仅在同一楼的
  // 已渲染卡片变回完全相同的代码块时，请助手重新绘制一次。新代码不处理。
  let repairTimer;
  function recoverCard(change) {
    const body=change.target;
    if (!body.matches?.('.mes.last_mes > .mes_block > .mes_text') || !change.removedNodes.length) return;
    const old=[...change.removedNodes].filter(n=>n.matches?.('.TH-render') && n.querySelector('iframe'));
    if (!old.length || old.length>8 || !body.querySelector(':scope > pre')) return;
    const ctx=adapter.getST(), chat=ctx?.chat, id=chat?.length-1, m=chat?.[id], raw=m?.mes;
    if (!m || id<1 || m.is_user || m.is_system || typeof raw!=='string' || !/<StatusPlaceHolderImpl\s*\/>/i.test(raw) ||
        /\x60{3}|~~~|<!doctype|<html\b/i.test(raw)) return;
    const prior=old.map(n=>n.querySelector('pre code')?.textContent);
    clearTimeout(repairTimer);
    repairTimer=setTimeout(()=>{
      try {
        const live=adapter.getST(), ext=live?.extensionSettings, render=ext?.tavern_helper?.render;
        const row=body.closest('.mes.last_mes');
        if (!body.isConnected || row?.getAttribute('mesid')!==String(id) || !available(live) ||
            live.chat!==chat || chat.length!==id+1 || chat[id]!==m || raw!==m.mes ||
            !externalProtocol?.getConfig?.().formatRepair || !render?.enabled || render.allow_streaming!==false ||
            !ext.character_allowed_regex?.includes(live.characters?.[live.characterId]?.avatar) ||
            ext.disabledExtensions?.includes('regex') || row.querySelector('iframe,.TH-render,.TH-streaming,.edit_textarea') ||
            (live.streamingProcessor && !live.streamingProcessor.isFinished)) return;
        const blocks=[...row.querySelectorAll('pre')];
        if (blocks.length!==prior.length || blocks.some((n,i)=>n.parentNode!==body || !prior[i] ||
            n.querySelector('code')?.textContent!==prior[i])) return;
        Promise.resolve(live.eventSource.emit('TH_REQUEST_RENDER_MESSAGE',id)).then(schedule,schedule);
      } catch { /* 助手未加载时保留原样。 */ }
    },220);
  }
  function update() {
    pending = null;
    try {
      const ctx = adapter.getST(), chat = ctx?.chat, id = chat?.length - 1, m = chat?.[id];
      if (!available(ctx) || !m || m.is_user || m.is_system || typeof m.mes !== 'string' || m.mes.length > 256000 ||
          !/<options(?=[\s>])/i.test(m.mes)) return release();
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
      release();
      const live = () => {
        const current = adapter.getST();
        return available(current) && current.chat === chat && chat.length === id + 1 && chat[id] === m &&
          raw === m.mes && choice === m.swipe_id && original.isConnected && source.isConnected &&
          source.closest('.mes')?.getAttribute('mesid') === String(id);
      };
      const parsed = externalProtocol?.getConfig?.().formatRepair ? HeminiDisplay.boundaries(raw) : raw;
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
      'MESSAGE_SWIPED','MESSAGE_EDITED','MESSAGE_DELETED','GENERATION_STOPPED','GENERATION_ENDED']) {
      const event = ctx.eventTypes?.[name];
      if (!event) continue;
      es.on(event, schedule);
      cleanupFns.push(() => (es.removeListener || es.off).call(es, event, schedule));
    }
  }
  // 只复查被移除的面板或最后一楼助手显示副本的增减。普通逐字输出不用重复扫描选项。
  const chat = D.getElementById('chat');
  if (W.MutationObserver && chat) {
    observer = new W.MutationObserver(changes => {
      for (const change of changes) recoverCard(change);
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
  cleanupFns.push(() => { clearTimeout(pending); clearTimeout(repairTimer); observer?.disconnect(); release(); });
  schedule();
})();
