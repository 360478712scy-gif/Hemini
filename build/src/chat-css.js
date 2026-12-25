// ── 聊天样式只留一份 ── 时间栏、思维链、正文排版的样式由正则塞进每一楼，这样没有脚本也能看。
// 代价是每一楼各带一份两万多字的样式，边生成边刷新时还要一次次拆了重装。酒馆 1.19 起可以在排版途中插一手：
// 样式先请酒馆照它的规矩改写好，挂到页面上只留一份；楼层里的那份就不放了。老版本酒馆没有这个口子，照旧。
const heminiChatCss = (() => {
  const BLOCK = /<div hidden><style>([\s\S]*?)<\/style><\/div>\n?/g, OPEN = '<div hidden><style>', IDS = ['013', '014'].map(rxOf), kept = new Map(), el = D.createElement('style'); el.id = 'hemini-chat-css'; let queued = 0;
  const st = () => adapter.getST(), rawOf = r => BLOCK.exec(((BLOCK.lastIndex = 0), String(r?.replaceString || '')))?.[1] || '';
  const strip = mes => mes.includes(OPEN) ? mes.replace(BLOCK, (all, raw) => { for (const k of kept.values()) if (k.raw === raw) return ''; return all; }) : mes;
  // 请酒馆把样式走一遍它自己的改写（加前缀、改类名），结果和放在楼层里的一字不差。排版时正则会在前面再添一段，自己这段总在最后
  function cook(raw) { try { const c = st(), out = c.messageFormatter.format(OPEN + raw + '</style></div>\n', c.name2 || '', false, false, -1); return [...out.matchAll(/<style>([\s\S]*?)<\/style>/g)].at(-1)?.[1] || ''; } catch { return ''; } }
  function sync() {
    queued = 0; const c = st(), s = c?.chatCompletionSettings, box = W.__heminiMesHook; if (runtimeDisposed || !box) return;
    const live = c.mainApi === 'openai' && !c.extensionSettings?.disabledExtensions?.includes('regex') && c.extensionSettings?.preset_allowed_regex?.openai?.includes(s?.preset_settings_openai), had = kept.size > 0, rules = live && Array.isArray(s.extensions?.regex_scripts) ? s.extensions.regex_scripts : []; let moved = false;
    for (const id of IDS) { const r = rules.find(x => x?.id === id && !x.disabled), raw = rawOf(r); if ((kept.get(id)?.raw || '') === raw) continue; kept.delete(id); moved = true; if (raw) { const css = cook(raw); if (css) kept.set(id, { raw, css }); } }
    // 换到别的预设或接口：新的楼层不再归我们管，可屏幕上这些还是我们的结构。样式先挪进聊天里，陪着它们到这个聊天关掉或重画
    if (!live && had && el.isConnected) return part(); if (live) for (const x of D.querySelectorAll('#chat>style[data-hemini-left]')) x.remove();
    if (moved || !el.isConnected) { el.textContent = [...kept.values()].map(k => k.css).join('\n'); if (kept.size) D.body.append(el); else el.remove(); }      // 放在正文后面，和楼层里的样式一样排在主题样式之后
    if (moved) for (const x of D.querySelectorAll('#chat .mes_text>div[hidden]>style')) if ([...kept.values()].some(k => k.css === x.textContent)) x.parentElement.remove();
  }
  function part() { const chat = D.getElementById('chat'); if (el.textContent && chat?.querySelector('[class*="custom-hm-"]') && !chat.querySelector(':scope>style[data-hemini-left]')) { const s = D.createElement('style'); s.setAttribute('data-hemini-left', ''); s.textContent = el.textContent; chat.prepend(s); } el.remove(); el.textContent = ''; }
  const soon = () => { if (!queued && !runtimeDisposed) queued = W.setTimeout(sync, 0); };
  function start() {
    const f = st()?.messageFormatter; if (typeof f?.addHook !== 'function' || typeof f.format !== 'function') return;
    // 钩子只能挂不能摘，所以整页只挂一次，里面做什么由当前这份脚本说了算；函数用酒馆页面自己的，脚本重载后也不会失效
    if (!W.__heminiMesHook) { W.__heminiMesHook = { run: null }; f.addHook(W.Function('box', 'return mes => box.run ? box.run(mes) : mes')(W.__heminiMesHook), { stage: f.stage?.AFTER_REGEX || 'afterRegex', order: f.order?.LATEST ?? 100 }); }
    const box = W.__heminiMesHook; box.run = strip; const c = st(), es = c.eventSource, off = es?.removeListener || es?.off;
    for (const n of ['OAI_PRESET_CHANGED_AFTER', 'CHAT_CHANGED', 'MAIN_API_CHANGED', 'SETTINGS_UPDATED', 'APP_READY']) { const e = c.eventTypes?.[n]; if (e) { es.on(e, soon); cleanupFns.push(() => off?.call(es, e, soon)); } }
    cleanupFns.push(() => { W.clearTimeout(queued); if (box.run === strip) box.run = null; kept.clear(); part(); }); sync();
  }
  return { start, sync: soon, get on() { return kept.size > 0; } };
})();
heminiChatCss.start();
