// ── 少走几步 ── 聊天里常见的几件麻烦事，就地给出办法。都只用酒馆自己的入口，不碰提示词，不替玩家重发
const heminiCare = (() => {
  const st = () => adapter.getST?.(), T = CARE_TEXT, el = id => D.getElementById(id), pause = ms => new Promise(r => setTimeout(r, ms));
  // 记在酒馆设置里，换设备、换预设都在
  const box = () => { const e = st()?.extensionSettings; return e ? e.heminiCare ||= {} : {}; }, keep = () => { try { st().saveSettingsDebounced(); } catch { } };
  const writing = () => D.body?.dataset.generating === 'true', editing = () => !!D.querySelector('#chat .edit_textarea, #chat .reasoning_edit_textarea'), text = (s, o) => String(s).replace(/\{(\w+)\}/g, (_, k) => o[k] ?? '');
  const until = async (ok, ms, step = 120) => { for (const end = Date.now() + ms; Date.now() < end && !runtimeDisposed;) { if (ok()) return true; await pause(step); } return !!ok(); };
  const listen = (name, fn) => { const c = st(), e = c?.eventTypes?.[name], es = c?.eventSource; if (!e || !es?.on) return; const safe = (...a) => { try { fn(...a); } catch (err) { console.warn('Hemini', err); } }; es.on(e, safe); cleanupFns.push(() => { try { (es.removeListener || es.off).call(es, e, safe); } catch { } }); };
  const say = (msg, kind = 'info') => { try { W.toastr?.[kind](msg, 'Hemini'); } catch { } };
  // 打开酒馆的「API 连接」页。已经开着就不再点，再点会关上
  function linkPage() { const b = el('sys-settings-button'), drawer = b?.querySelector('.drawer-content'); if (b && !drawer?.classList.contains('openDrawer')) b.querySelector('.drawer-toggle')?.click(); }

  // ── 重写最后一条 ── 新的一条放在最后，旧的都还在。能不能这样写先问清楚，不能就用酒馆原来的“重新生成”
  // able：这条回复支不支持多个候选；canAdd：眼下就能写；busy：上一下还没落定。busy 时一律拦下，放给酒馆的话，它会把整条连同旧候选一起删掉再写
  function able() {
    const c = st(), m = c?.chat?.at(-1); if (!m || m.is_user || m.is_system || c.groupId || c.chat.length < 2 || typeof c.swipe?.to !== 'function' || typeof c.swipe.state !== 'function') return false;
    if (!c.chat.some(x => x.is_user && !x.is_system)) return false; if (c.powerUserSettings?.swipes === false || el('swipes-checkbox')?.checked === false) return false; return !(m.extra?.swipeable === false || m.extra?.isSmallSys || m.extra?.overswipe_behavior != null);
  }
  const busy = () => adding || writing() || st()?.swipe?.state?.() === 'swiping'; let adding = false;
  const canAdd = () => able() && !busy() && !editing() && st().swipe.isAllowed?.() !== false && st().swipe.state() === 'none';
  async function add() {
    if (adding) return; adding = true; const c = st(), m = c.chat.at(-1), n = Math.max(1, m.swipes?.length || 1), from = m.swipe_id ?? 0;
    try {
      await c.swipe.to(null, 'right', { message: m, forceSwipeId: n });
      // 没写成的话，酒馆会停在最后一条旧候选上；玩家原来看的是哪条，就回到哪条
      const now = st(); if (now.chat.at(-1) === m && (m.swipes?.length || 1) === n && (m.swipe_id ?? 0) !== from && !writing() && now.swipe.state() === 'none') await now.swipe.to(null, 'left', { message: m, forceSwipeId: from, forceDuration: 0 });
    } catch (err) { console.warn('Hemini', err); } finally { adding = false; }
  }
  let passing = false; const plain = id => { passing = true; try { el(id)?.click(); } finally { passing = false; } };
  const again = () => busy() ? say(T.rewrite.wait) : editing() ? say(T.leave.editing) : canAdd() ? void add() : plain('option_regenerate');
  // 玩家点的“重新生成”（≡ 菜单、右键菜单、信息栏）都落在这一颗上；Ctrl+Enter 是酒馆直接触发的，另外接
  const stop = e => { e.preventDefault(); e.stopImmediatePropagation(); };
  function onClick(e) { if (passing || !e.target?.closest?.('#option_regenerate')) return; if (busy()) return stop(e); if (!canAdd()) return; stop(e); const o = el('options'); if (o && W.getComputedStyle(o).display !== 'none') el('options_button')?.click(); void add(); }
  // 酒馆默认会先问一句，还能勾“不再询问”。问法、那个勾都照旧，只是答应以后旧回复留着
  async function onKey(e) {
    if (e.key !== 'Enter' || !e.ctrlKey || e.shiftKey || e.altKey || e.metaKey || e.isComposing || e.defaultPrevented) return; const a = D.activeElement; if (a?.id === 'send_textarea' ? a.value : a && a !== D.body) return; if (el('send_textarea')?.value || D.querySelector('dialog[open]')) return;
    if (adding || st()?.swipe?.state?.() === 'swiping') return stop(e); if (!canAdd()) return; const box = st().accountStorage, key = 'RegenerateWithCtrlEnter', skip = box?.getItem?.(key) === 'true', ask = st().Popup?.show?.confirm; if (!skip && !ask) return; stop(e);
    if (!skip) { let never = false; const yes = await st().Popup.show.confirm(T.redo.title, T.redo.lead, { okButton: T.redo.yes, cancelButton: T.redo.no, customInputs: [{ id: 'hemini-redo-never', label: T.redo.never }], onClose: p => { never = !!p.inputResults?.get('hemini-redo-never'); } }); if (!yes) return; box?.setItem?.(key, String(never)); }
    again();
  }

  // 等酒馆实际结束编辑或打开聊天。页面被卸载、玩家取消或切走时，放下原来的动作。
  const pendingActions = new Set();
  cleanupFns.push(() => { for (const cancel of pendingActions) cancel(); });
  function whenChatChanges(done, valid, editor) {
    if (done() || !valid()) return Promise.resolve(valid());
    return new Promise(resolve => {
      const c = st(), source = c.eventSource, event = (c.eventTypes || c.event_types)?.CHAT_CHANGED;
      const finish = ok => {
        observer?.disconnect(); pendingActions.delete(cancel);
        editor?.removeEventListener('click', cancelled, true);
        if (event) (source?.removeListener || source?.off)?.call(source, event, check);
        resolve(ok);
      };
      const cancel = () => finish(false), cancelled = e => { if (e.target?.closest?.('.mes_edit_cancel')) cancel(); };
      const check = () => { if (runtimeDisposed || !valid()) cancel(); else if (done()) finish(true); };
      const observer = W.MutationObserver && new W.MutationObserver(check);
      pendingActions.add(cancel);
      editor?.addEventListener('click', cancelled, true);
      observer?.observe(el('chat') || D.body, { subtree: true, childList: true });
      if (event) source?.on?.(event, check);
    });
  }

  // ── 改完自己的话，顺手重写 ── 只在自己最后一句、后面最多一条回复时出现；和原来的对勾分开，各做各的
  function offerRewrite(mes) {
    const c = st(), id = +mes.getAttribute('mesid'), n = c?.chat?.length; if (!(id >= n - 2) || !c.chat[id]?.is_user || c.groupId || id === n - 2 && (c.chat[n - 1].is_user || c.chat[n - 1].is_system)) return; const area = mes.querySelector('.edit_textarea'); if (!area || mes.querySelector('.hemini-rewrite')) return;
    const h = D.createElement('div'); h.className = 'hemini-rewrite edit'; const root = h.attachShadow({ mode: 'open' }); h.classList.toggle('light-ink', detectHostLight()); root.innerHTML = '<style>' + NOTE_CSS + '</style><div class="rw"><button type="button" title="' + esc(T.cost) + '">' + esc(T.rewrite.do) + '</button>' + (id === n - 2 ? '<span>' + esc(able() ? T.rewrite.note : T.rewrite.gone) + '</span>' : '') + '</div>'; area.after(h);
    root.querySelector('button').addEventListener('click', async e => {
      e.stopPropagation();
      if (writing()) return say(T.rewrite.wait);
      const button = e.currentTarget, done = mes.querySelector('.mes_edit_done');
      if (!done) return;
      const key = c.chatId, message = c.chat[id], last = c.chat.at(-1);
      const same = () => {
        const now = st();
        return !runtimeDisposed && now?.chatId === key && now.chat?.length === n && now.chat[id] === message && now.chat.at(-1) === last && !writing();
      };
      button.disabled = true;
      try {
        done.click();
        if (!await whenChatChanges(() => !area.isConnected || !editing(), same, mes) || !same() || editing()) return;
        try { await st().saveChat?.(); } catch { }
        if (same() && !editing()) again();
      } finally { button.disabled = false; }
    });
  }
  const onEdit = e => { const m = e.target?.closest?.('#chat .mes[is_user=true]'); if (m) for (const t of [30, 260]) setTimeout(() => { if (!runtimeDisposed && m.isConnected) offerRewrite(m); }, t); };

  // ── 没写成 ── 日志那边认出了原因，这里换成一句话，再给能直接点的办法
  const RULES = [
    ['limit', /max_(?:completion_|output_)?tokens|maximum allowed number of output tokens|max(?:imum)? output tokens/i],
    ['context', /context.{0,24}(?:length|window|limit)|maximum.{0,40}token|token.{0,30}(?:exceed|limit)|(?:prompt|input|request).{0,20}too (?:long|large)|exceed.{0,40}(?:token|context)|上下文.{0,12}(?:超|过长)|输入.{0,8}过长/i],
    ['key', /(?:invalid|incorrect|wrong|expired|missing|no).{0,24}(?:api[ _-]?key|\btoken\b|credential)|api[ _-]?key.{0,24}(?:invalid|incorrect|not valid|expired|missing|required)|unauthori[sz]ed|authentication|no auth|无效的?(?:令牌|密钥)|(?:令牌|密钥).{0,10}(?:无效|错误|过期|失效|不存在|禁用)/i],
    ['quota', /insufficient|quota|billing|payment|credit|余额|额度|欠费|配额/i], ['region', /location is not supported|unsupported.{0,20}(?:country|region|territory)|not available in your (?:country|region)|地区/i],
    ['model', /model.{0,60}(?:not[ _]found|not exist|does not exist|not supported|unavailable|不存在)|no such model|unknown model|模型.{0,20}(?:不存在|不可用|未找到)|无可用渠道|no available channel/i], ['rate', /rate.?limit|too many requests|resource.?exhausted|频繁|限流|并发/i], ['busy', /overload|unavailable|high demand|capacity|timed? ?out|负载|繁忙|维护/i],
  ], CODE = { 401: 'key', 402: 'quota', 403: 'denied', 404: 'address', 408: 'busy', 413: 'context', 429: 'rate', 500: 'busy', 502: 'busy', 503: 'busy', 504: 'busy', 520: 'busy', 522: 'busy', 524: 'busy', 529: 'busy' };
  // 服务商自己写的话最准，状态码其次。429 可能是额度用完，也可能只是太快，没写明就按太快说
  // 429 只会是额度或太快：那里面常带着 token 数，按长度去猜会猜错
  function reason(kind, status, words = '') { if (!['http', 'service'].includes(kind)) return kind; const w = String(words); if (+status === 429) return /insufficient|billing|payment|credit|exceeded your current quota|余额|额度|欠费/i.test(w) ? 'quota' : 'rate'; for (const [k, r] of RULES) if (r.test(w)) return k; return CODE[status] || (kind === 'http' ? 'param' : 'service'); }
  const OWN = new Set(['limit', 'param', 'service', 'denied', 'address', 'model', 'busy', 'unsent']), tidy = s => { const v = String(s || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(); return v.length > 160 ? v.slice(0, 160) + '…' : v; };
  function fail({ kind, status, words, type }) {
    const why = reason(kind, status, words), [title, tip] = T.fail[why] || []; if (!title) return; const c = st(), m = c?.chat?.at(-1), acts = [], log = { t: T.act.log, run: () => openPanel({ tab: 'engine', at: 'errorLog' }) };
    const mine = !!m?.is_user && !m.is_system, theirs = !!m && !m.is_user && !m.is_system, redo = c && !c.groupId && !['continue', 'impersonate'].includes(type) && (mine ? { t: T.act.resend, tip: T.cost, run: () => { const l = st().chat?.at(-1); if (l?.is_user && !busy()) plain('option_regenerate'); } } : theirs && able() ? { t: T.act.again, tip: T.cost, run: again } : null);
    const fix = { key: 'link', model: 'link', address: 'link', denied: 'link', region: 'link', quota: 'link', context: 'memory' }[why], page = { link: { t: T.act.link, run: linkPage }, memory: { t: T.act.memory, run: () => openPanel({ tab: 'memory' }) } };
    if (fix) acts.push(page[fix]); if ((why === 'length' || why === 'cut') && type !== 'impersonate' && theirs && String(m.mes || '').trim() && !c.groupId) acts.push({ t: T.act.more, tip: T.cost, run: () => plain('option_continue') }); else if (redo && why !== 'context') acts.push(redo);
    if (why === 'length' || why === 'limit') acts.unshift(...(why === 'limit' ? [{ t: T.act.limit, run: () => openPanel({ tab: 'engine', at: 'limit' }) }] : [])); if (why === 'length') acts.push({ t: T.act.limit, run: () => openPanel({ tab: 'engine', at: 'limit' }) }); if (acts.length < 2) acts.push(log);
    const said = OWN.has(why) && tidy(words); heminiNote.show('fail', { tone: 'bad', text: title, sub: [tip, said && text(T.quote, { text: said })].filter(Boolean).join(' '), acts: acts.slice(0, 2) });
  }

  // ── 没连上 ── 自动连接沿用酒馆当前勾选；未开启时只提供手动连接入口。
  const off = () => { const c = st(); return c?.mainApi === 'openai' && c.onlineStatus === 'no_connection'; }, page = () => !!D.querySelector('#rm_api_block.openDrawer, #sys-settings-button .openDrawer'), typed = () => [...D.querySelectorAll('#rm_api_block input[id^="api_key_"], #rm_api_block input[type=password]')].some(i => i.value.trim()); let tries = 0, linking = false, muted = false;
  // 填齐了才试：半截的密钥、没确认过的反向代理都不碰
  async function filled() {
    const s = st()?.chatCompletionSettings, src = s?.chat_completion_source; if (!src || page() || typed()) return false; if (src === 'custom') return /^https?:\/\//i.test(s.custom_url || ''); if (s.reverse_proxy) return false;
    try { const m = await W.eval('import("/scripts/secrets.js")'), v = m.secret_state?.[m.SECRET_KEYS?.[src.toUpperCase()] || 'api_key_' + src]; return Array.isArray(v) ? v.length > 0 : !!v; } catch { return false; }
  }
  async function link() { if (linking) return !off(); linking = true; try { el('api_button_openai')?.click(); await until(() => !off(), 9000, 200); } finally { linking = false; } if (off()) nag(); else heminiNote.hide('link'); return !off(); }
  function nag() { if (muted || !off() || !st()?.chatId || linking) return; heminiNote.show('link', { tone: 'bad', text: T.link.title, sub: T.link.sub, shut: () => { muted = true; }, acts: [{ t: T.link.again, stay: true, run: b => { b.disabled = true; b.textContent = T.link.busy; void link(); } }, { t: T.link.set, run: linkPage }] }); }
  async function wake() {
    await pause(3200);
    const auto = () => !runtimeDisposed && off() && el('auto-connect-checkbox')?.checked && !page() && !typed();
    while (tries < 3 && auto()) {
      // 检查连接配置或等待上一轮结果期间，玩家可能已经取消勾选。
      if (!await filled() || !auto()) break;
      tries++;
      if (await link()) return;
      if (tries < 3 && auto()) await pause(4000 * tries);
    }
    if (!runtimeDisposed) nag();
  }

  // ── 刷新，然后回到原来的聊天 ── 只用在我们自己发起的刷新上。记一张字条，用一次就撕；装了拓展包就由它来看这张字条
  const SLIP = 'hemini-return-v1';
  const held = () => writing() ? T.leave.generating : editing() ? T.leave.editing : '';
  function mark() { const c = st(); try { if (c?.chatId) W.sessionStorage.setItem(SLIP, JSON.stringify({ at: Date.now(), group: c.groupId || '', avatar: c.groupId ? '' : c.characters[c.characterId]?.avatar || '', chat: c.chatId })); } catch { } }
  function reload() { mark(); W.location.reload(); }
  async function back() {
    let s = null; const read = () => { try { return JSON.parse(W.sessionStorage.getItem(SLIP) || 'null'); } catch { return null; } }; if (!read()) return; await pause(3000); s = read(); try { W.sessionStorage.removeItem(SLIP); } catch { } const c = st(); if (!s?.chat || Date.now() - s.at > 300000 || c.chatId || runtimeDisposed) return;
    try {
      if (s.group) { const m = await W.eval('import("/scripts/group-chats.js")'), g = c.groups?.find(x => x.id === s.group); if (!g?.chats?.includes(s.chat)) return; await m.openGroupById(s.group); if (st().chatId !== s.chat) await c.openGroupChat(s.group, s.chat); return; }
      const i = c.characters.findIndex(x => x.avatar === s.avatar); if (i < 0) return;
      await c.selectCharacterById(i);
      const same = () => { const now = st(); return !runtimeDisposed && !now?.groupId && now?.characters?.[now.characterId]?.avatar === s.avatar; };
      if (!await whenChatChanges(() => !!st().chatId, same)) return;
      const opened = st().chatId; if (!same() || opened === s.chat) return;
      const r = await W.fetch('/api/characters/chats', { method: 'POST', headers: c.getRequestHeaders(), body: JSON.stringify({ avatar_url: s.avatar, simple: true }) }), list = r.ok ? Object.values(await r.json()) : [];
      if (same() && st().chatId === opened && list.some(x => String(x?.file_name || '').replace(/\.jsonl$/, '') === s.chat)) await c.openCharacterChat(s.chat);
    } catch (err) { console.warn('Hemini 返回原聊天', err); }
  }
  // 存好、并且确认酒馆那边真的写进去了，才敢刷新
  async function saved(ok) { try { const m = await W.eval('import("/script.js")'); await m.saveSettings(); const r = await W.fetch('/api/settings/get', { method: 'POST', headers: st().getRequestHeaders(), body: '{}' }); return r.ok && !!ok(JSON.parse((await r.json()).settings).extension_settings || {}); } catch (err) { console.warn('Hemini', err); return false; } }

  // 只在本版本起的新生成中计数，不查旧楼，不参与发包。酒馆按账号保存，101 即已提示。
  function countReplies() {
    const key = 'hemini-replies-since-1.2.16';
    const types = new Set(['normal','regenerate','swipe','continue']);
    let pending = null;
    const reset = () => { pending = null; };
    listen('CHAT_CHANGED', reset);
    listen('OAI_PRESET_CHANGED_AFTER', reset);
    listen('GENERATION_STOPPED', id => { if (id == null) reset(); });
    listen('GENERATION_STARTED', (type, options, dry) => {
      if (dry || !types.has(type || 'normal')) return;
      reset();
      const ctx = st(), store = ctx?.accountStorage || W.localStorage;
      if (Number(store?.getItem(key)) >= 101) return;
      const prompts = ctx?.chatCompletionSettings?.prompts;
      if (!Array.isArray(prompts) || !CORE_SIGNATURE_IDS.every(id=>prompts.some(p=>p?.identifier===id))) return;
      pending = {chat:ctx.chat, store, signal:options?.signal, prior:type==='continue' ? ctx.chat.at(-1)?.mes : null};
    });
    listen('MESSAGE_RECEIVED', (id,type) => {
      if (!pending || (!types.has(type || 'normal') && type !== 'append' && type !== 'appendFinal')) return;
      const ctx = st(), m = ctx?.chat?.[id], job = pending;
      if (!m || job.chat !== ctx.chat || m.is_user || m.is_system || m.extra?.tool_invocations?.length) return;
      reset();
      if (job.signal?.aborted || ctx.streamingProcessor?.abortController?.signal?.aborted || !m.mes || m.mes === job.prior ||
          !HeminiResponse.inspect(m.mes).bodyPresent) return;
      const n = Number(job.store.getItem(key)) || 0;
      if (n >= 101) return;
      job.store.setItem(key, String(n + 1));
      if (n !== 100) return;
      heminiNote.show('like', {
        text:'你已经用Hemini生成超过100次了！不考虑点个赞吗！',
        acts:[{t:'点赞！', tip:'打开 Discord 帖子', run:()=>W.open('https://discord.com/channels/1134557553011998840/1583875287165177856','_blank','noopener,noreferrer')}]
      });
    });
  }

  function start() {
    if (!D.addEventListener || !W.addEventListener) return;
    countReplies();
    D.addEventListener('click', onClick, true); W.addEventListener('keydown', onKey, true); D.addEventListener('click', onEdit); D.addEventListener('dblclick', onEdit); cleanupFns.push(() => { D.removeEventListener('click', onClick, true); W.removeEventListener('keydown', onKey, true); D.removeEventListener('click', onEdit); D.removeEventListener('dblclick', onEdit); D.querySelectorAll('.hemini-rewrite').forEach(n => n.remove()); });
    listen('GENERATION_STARTED', (t, o, dry) => { if (!dry) heminiNote.hide('fail'); }); for (const n of ['CHAT_CHANGED', 'MESSAGE_DELETED']) listen(n, () => heminiNote.hide('fail')); listen('ONLINE_STATUS_CHANGED', () => { if (!off()) heminiNote.hide('link'); });
    listen('CHAT_CHANGED', () => { if (st()?.chatId) setTimeout(() => { if (!runtimeDisposed && !linking && tries === 0 && off() && Date.now() - born > 12000) nag(); }, 1500); else heminiNote.hide('link'); }); heminiErrorLog.onFail(fail);
    // 页面还在开机就等它开完
    const go = () => { void wake(); void back(); }; if (el('preloader')) { let once = false; listen('APP_READY', () => { if (!once) { once = true; go(); } }); } else go();
  }
  const born = Date.now();
  return { box, keep, text, until, listen, say, pause, held, reload, mark, saved, start, writing, fail, reason, canAdd, again, linkPage, link, st };
})();
heminiCare.start();
