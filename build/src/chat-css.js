// ── 聊天样式只留一份 ── 时间栏、思维链、正文排版的样式由正则塞进每一楼，这样没有脚本也能看。
// 代价是每一楼各带一份两万多字的样式，边生成边刷新时还要一次次拆了重装。酒馆 1.19 起可以在排版途中插一手：
// 样式先请酒馆照它的规矩改写好，挂到页面上只留一份；楼层里的那份就不放了。老版本酒馆没有这个口子，照旧。
const heminiChatCss = (() => {
  const BLOCK = /<div hidden><style>([\s\S]*?)<\/style><\/div>\n?/g, OPEN = '<div hidden><style>', IDS = ['013', '014'].map(rxOf), kept = new Map(), el = D.createElement('style'); el.id = 'hemini-chat-css'; let queued = 0;
  const st = () => adapter.getST(), rawOf = r => BLOCK.exec(((BLOCK.lastIndex = 0), String(r?.replaceString || '')))?.[1] || '';
  // 只有酒馆自己往聊天里画楼层时才抽走。插件和卡片会要一份正文放进自己的窗口，那里看不到页面上这份，样式得跟着走；认不出是谁要的也不动
  const core = () => { const l = String(new Error().stack || '').split('\n'), i = l.findIndex(x => /\bmessageFormatting\b/.test(x)), who = i < 0 ? '' : l[i + 1] || ''; return /\/script\.js(?:\?[^:)]*)?:\d/.test(who) && !who.includes('/extensions/'); };
  const strip = mes => mes.includes(OPEN) && el.isConnected && core() ? mes.replace(BLOCK, (all, raw) => { for (const k of kept.values()) if (k.raw === raw) return ''; return all; }) : mes;
  // 请酒馆把样式走一遍它自己的改写（加前缀、改类名），结果和放在楼层里的一字不差。排版时正则会在前面再添一段，别人的正则也可能在后面接上他们的样式，所以带个记号去认，认完再摘掉
  function cook(raw) { try { const c = st(), out = c.messageFormatter.format(OPEN + raw + '.hemini-cook{top:0}</style></div>\n', c.name2 || '', false, false, -1), css = [...out.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m => m[1]).find(x => /hemini-cook\s*\{/.test(x)) || ''; return css.replace(/\s*[^{}]*hemini-cook\s*\{[^{}]*\}\s*$/, ''); } catch { return ''; } }
  // 酒馆先跑预设的正则，再跑角色卡的。我们会在开头插一段样式，卡片从开头认起的正则就认不出自己的格式，整块界面跟着没了。
  // 页面上已经有一份样式时，这一次排版先让那两条歇着，排完马上恢复；开关本身没变，也不会被存下来。
  // 某一项已经关掉、卡片又有自己的正则认同一个标签时，也让我们这边对应的几条歇着，把标签原样留给卡片
  const YIELD = [['options?', ['addon_guided_options'], ['003', '018']], ['clock', ['addon_scene_clock'], ['016']], ['mind', ['hemini_mind_end', 'hemini_mind_inline', 'hemini_mind_veil'], ['009', '010', '011', '017']], ['think', ['hemini_slate_cot', 'hemini_cot_full_mode'], ['005', '006', '015']]].map(([tag, prompts, rx]) => ({ tag, re: new RegExp('<[^>]{0,12}' + tag, 'i'), prompts, rx: rx.map(rxOf) }));
  // 防闪那条里有几段专收写歪的时间栏和心声，让给卡片时只拿掉对应的几段，半截选项照样藏着
  const LOOSE = { clock: ['<clock>[^<>\\r\\n]*<\\/clock\\s*>|'], mind: ['<mind_veil(?=[\\s>])[^>]*>[^<>\\r\\n]*<\\/mind_veil\\s*>|', '<mind(?=[\\s>])[^>]*>[^<>\\r\\n，。！？…、,.!?~～—]{0,8}<\\/mind\\s*>|'] };
  let napping = []; const wake = () => { for (const [r, k, v] of napping) r[k] = v; napping = []; };
  function cardOwn(c) {
    const card = c.characters?.[c.characterId], list = c.extensionSettings?.character_allowed_regex?.includes(card?.avatar) && card.data?.extensions?.regex_scripts, out = new Set(); if (!Array.isArray(list)) return out;
    const finds = list.filter(r => r && !r.disabled && !r.promptOnly && r.placement?.includes?.(2)).map(r => String(r.findRegex || '')); if (!finds.length) return out;
    const s = c.chatCompletionSettings, order = (s.prompt_order?.find?.(x => String(x?.character_id) === '100001') || s.prompt_order?.[0])?.order || [];
    for (const y of YIELD) if (finds.some(f => y.re.test(f)) && !order.some(x => x?.enabled && y.prompts.includes(x.identifier))) { for (const id of y.rx) out.add(id); for (const cut of LOOSE[y.tag] || []) (out.cuts ??= []).push(cut); }
    return out;
  }
  function nap(mes, meta) {
    wake(); if (typeof mes !== 'string' || meta?.isReasoning || meta?.isUser || meta?.isSystem || runtimeDisposed) return mes;
    const c = st(), rules = c?.chatCompletionSettings?.extensions?.regex_scripts; if (!Array.isArray(rules)) return mes;
    const mine = kept.size && el.isConnected && core(), own = cardOwn(c);
    for (const r of rules) if (r && !r.disabled && (own.has(r.id) || mine && kept.has(r.id) && kept.get(r.id).raw === rawOf(r))) { napping.push([r, 'disabled', false]); r.disabled = true; }
    if (own.cuts) { const r = rules.find(x => x?.id === rxOf('019') && !x.disabled); if (r) { napping.push([r, 'findRegex', r.findRegex]); for (const cut of own.cuts) r.findRegex = r.findRegex.replace(cut, () => ''); } }
    if (napping.length) W.queueMicrotask(wake); return mes;
  }
  function sync() {
    queued = 0; const c = st(), s = c?.chatCompletionSettings, box = W.__heminiMesHook; if (runtimeDisposed || !box) return;
    const live = c.mainApi === 'openai' && !c.extensionSettings?.disabledExtensions?.includes('regex') && c.extensionSettings?.preset_allowed_regex?.openai?.includes(s?.preset_settings_openai), had = kept.size > 0, rules = live && Array.isArray(s.extensions?.regex_scripts) ? s.extensions.regex_scripts : []; let moved = false;
    for (const id of IDS) { const r = rules.find(x => x?.id === id && !x.disabled), raw = rawOf(r); if ((kept.get(id)?.raw || '') === raw) continue; kept.delete(id); moved = true; if (raw) { const css = cook(raw); if (css) kept.set(id, { raw, css }); } }
    // 换到别的预设或接口：新的楼层不再归我们管，可屏幕上这些还是我们的结构。样式先挪进聊天里，陪着它们到这个聊天关掉或重画
    if (!live && had && el.isConnected) return part(); 
    if (moved || !el.isConnected) { el.textContent = [...kept.values()].map(k => k.css).join('\n'); if (kept.size) D.body.append(el); else el.remove(); } if (kept.size) for (const x of D.querySelectorAll('#chat>style[data-hemini-left]')) x.remove();      // 放在正文后面，和楼层里的样式一样排在主题样式之后
    if (moved) for (const x of D.querySelectorAll('#chat .mes_text>div[hidden]>style')) if ([...kept.values()].some(k => k.css === x.textContent)) x.parentElement.remove();
  }
  function part() { const chat = D.getElementById('chat'); if (el.textContent && chat?.querySelector('[class*="custom-hm-"]') && !chat.querySelector(':scope>style[data-hemini-left]')) { const s = D.createElement('style'); s.setAttribute('data-hemini-left', ''); s.textContent = el.textContent; chat.prepend(s); } el.remove(); el.textContent = ''; }
  const soon = () => { if (!queued && !runtimeDisposed) queued = W.setTimeout(sync, 0); };
  function start() {
    const f = st()?.messageFormatter; if (typeof f?.addHook !== 'function' || typeof f.format !== 'function') return;
    // 钩子只能挂不能摘，所以整页只挂一次，里面做什么由当前这份脚本说了算；函数用酒馆页面自己的，脚本重载后也不会失效
    if (!W.__heminiMesHook) { W.__heminiMesHook = { run: null }; f.addHook(W.Function('box', 'return mes => box.run ? box.run(mes) : mes')(W.__heminiMesHook), { stage: f.stage?.AFTER_REGEX || 'afterRegex', order: f.order?.LATEST ?? 100 }); }
    const box = W.__heminiMesHook; if (!('first' in box)) { box.first = null; f.addHook(W.Function('box', 'return (mes, meta) => box.first ? box.first(mes, meta) : mes')(box), { stage: f.stage?.BEFORE_REGEX || 'beforeRegex', order: f.order?.LATEST ?? 100 }); }
    box.first = nap; box.run = mes => { wake(); return strip(mes); }; const c = st(), es = c.eventSource, off = es?.removeListener || es?.off;
    for (const n of ['OAI_PRESET_CHANGED_AFTER', 'CHAT_CHANGED', 'MAIN_API_CHANGED', 'SETTINGS_UPDATED', 'APP_READY']) { const e = c.eventTypes?.[n]; if (e) { es.on(e, soon); cleanupFns.push(() => off?.call(es, e, soon)); } }
    cleanupFns.push(() => { W.clearTimeout(queued); wake(); if (box.first === nap) box.first = box.run = null; kept.clear(); part(); }); sync();
  }
  return { start, sync: soon, get on() { return kept.size > 0; } };
})();
heminiChatCss.start();
