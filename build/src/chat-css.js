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
  // 同名标签由当前楼层生效的卡片规则先处理。预设的提示开关不代表卡片已经让出界面。
  const compact = /* @compact-choice */"", choices = new Set(['003', '018'].map(rxOf));
  const YIELD = [
    ['options?', ['003', '018']], ['say', ['025', '026']], ['clock', ['016']],
    ['mind(?:_log|_veil)?', ['009', '010', '011', '017']], ['think(?:ing)?', ['005', '006', '015', '035', '036']],
    ['lang_draft', ['021', '022', '023', '024']],
  ].map(([tag, ids]) => ({
    tag: tag.split('(')[0], re: new RegExp('<[^>]{0,12}\\b' + tag + '(?![\\w-])', 'i'), rx: ids.map(rxOf),
  }));
  const face = rxOf('025'), closing = rxOf('026');
  // 没有头像时，先让卡片拿到完整的标记。若仍是普通对白，再把明确的姓名留给读屏前端。
  // 不猜上一段是谁说话，也不把元数据作为正文插入，标签内的脚本和代码示例保持原样。
  let deferVoice = false, veilHeading = false;
  // 带属性的同名组件和代码示例交给原渲染器，成对标签也要保留结束标记。
  function customVoice(mes) {
    if (/<say(?=[\s/>])(?:\s*>|[^<>\r\n]*[="'&])/i.test(mes)) return true;
    const examples = /\x60{3}[\s\S]*?(?:\x60{3}|$)|<(script|style|pre|code|textarea|template|html)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi;
    for (const [block] of mes.matchAll(examples)) if (/<\/?say\b/i.test(block)) return true;
    return false;
  }
  function voiceMetadata(mes) {
    if (!/<\/?say\b/i.test(mes)) return mes;
    const marker = /(?:\x60{3}[\s\S]*?(?:\x60{3}|$)|<(script|style|pre|code|textarea|template|html)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$))|<\/say\s*>|<say[ \t　]+([^\r\n<>"'&=\/|｜]{1,24}?)(?:[ \t　|｜,，、:：]+(男性?|女性?|其他|未知|不明|无))?[ \t　]*\/?>[ \t　]*/gi;
    let open = 0;
    return mes.replace(marker, (raw, protectedTag, who, sex) => {
      if (who?.trim() && !/\/\s*>\s*$/.test(raw)) ++open;
      if (who?.trim()) return '<span hidden data-hm-speaker="' + who.trim() + '" data-sex="' + (sex || '') + '"></span>';
      if (open && /^<\/say/i.test(raw)) { --open; return ''; }
      return raw;
    });
  }
  // 防闪那条里有几段专收写歪的时间栏和心声，让给卡片时只拿掉对应的几段，半截选项照样藏着
  const LOOSE = { clock: ['<clock>[^<>\\r\\n]*<\\/clock\\s*>|'], mind: ['<mind_veil(?=[\\s>])[^>]*>[^<>\\r\\n]*<\\/mind_veil\\s*>|', '<mind(?=[\\s>])[^>]*>[^<>\\r\\n，。！？…、,.!?~～—]{0,8}<\\/mind\\s*>|'] };
  let napping = []; const wake = () => { deferVoice = veilHeading = false; for (const [r, k, v] of napping) r[k] = v; napping = []; };
  // MVU 有时会在带空格的标记后补一个无空格版本。只合并同一条角色显示规则
  // 都能识别的相邻标记。预设拿到的是显示副本，编辑原文和变量不变。
  function singleStatus(mes, rules) {
    if (!rules?.length || !/<StatusPlaceHolderImpl[ \t]*\/>\s*<StatusPlaceHolderImpl[ \t]*\/>/.test(mes)) return mes;
    const panels = [];
    for (const r of rules) {
      if (!r.replaceString || !/StatusPlaceHolderImpl/i.test(r.findRegex)) continue;
      const parts = /^\/(.+)\/([a-z]*)$/i.exec(r.findRegex);
      // 只在单个占位符上试匹配，不对正文额外执行整套卡片规则。
      try { panels.push(parts ? new RegExp(parts[1], parts[2].replace(/[gy]/g,'')) : new RegExp(r.findRegex)); }
      catch { continue; }
    }
    if (!panels.length) return mes;
    const examples = /(\x60{3}|~{3})[\s\S]*?(?:\1|$)|\x60[^\x60\r\n]*\x60|<!--[\s\S]*?(?:-->|$)|<(script|style|pre|code|textarea|template|html|UpdateVariable|JSONPatch)\b[^>]*>[\s\S]*?(?:<\/\2\s*>|$)/;
    const adjacent = /(<StatusPlaceHolderImpl[ \t]*\/>)(?:\s*<StatusPlaceHolderImpl[ \t]*\/>)+/;
    return mes.replace(new RegExp(examples.source+'|'+adjacent.source,'gi'), (raw, fence, block, first) => {
      if (!first) return raw;
      const tags = raw.match(/<StatusPlaceHolderImpl[ \t]*\/>/gi);
      if (!panels.some(re => tags.every(tag => re.exec(tag)?.[0] === tag))) return raw;
      return tags.includes('<StatusPlaceHolderImpl/>') ? '<StatusPlaceHolderImpl/>' : first;
    });
  }
  function cardOwn(c, meta) {
    const card = c.characters?.[c.characterId], list = c.extensionSettings?.character_allowed_regex?.includes(card?.avatar) && card.data?.extensions?.regex_scripts, out = new Set(); if (!Array.isArray(list)) return out;
    const id = Number(meta?.messageId), chat = c.chat;
    let depth;
    if (id >= 0 && chat?.[id] && !chat[id].is_system) {
      depth = 0;
      for (let i = id + 1; i < chat.length; i++) if (!chat[i]?.is_system) depth++;
    }
    // 和酒馆显示阶段一致。只发给模型的规则、已禁用的规则和深度范围外的规则都不接管按钮。
    const active = list.filter(r => r && !r.disabled && r.enabled !== false && r.markdownOnly && r.placement?.includes?.(2) &&
      !(depth < r.minDepth || r.maxDepth != null && r.maxDepth >= 0 && depth > r.maxDepth));
    out.statusRules = active;
    const finds = active.map(r => String(r.findRegex || ''));
    // 这类卡把整段正文换成空挂点，再从原楼层独立排版。它把 summary 当作正文结束。
    out.proseSlot = active.some(r => /\bdata-cs-content(?:\s|=|>)/i.test(r.replaceString) &&
      /<(?:content|story_content|game)\b/i.test(r.findRegex) && /<summary\b/i.test(r.findRegex));
    if (!finds.length) return out;
    for (const y of YIELD) {
      if (!finds.some(f => y.re.test(f))) continue;
      for (const id of y.rx) out.add(id);
      for (const cut of LOOSE[y.tag] || []) (out.cuts ??= []).push(cut);
    }
    return out;
  }
  // 正文由卡片重画后，心声可能是几个带姓名着色的文本节点。沿用现有折叠样式，
  // 只移动这一行的节点，保留姓名着色，既不执行卡片文本，也不改存档或卡片脚本。
  const csLine = ':is([data-cs-content],[data-cs-auto-content]) .cs-floor .cs-para';
  const veilId = rxOf('011'), heading='<summary class="hm-vo-sum">', pendingHeading='<hm-vo-pending class="hm-vo-sum">';
  function foldLine(p) {
    if (!p.isConnected || p.closest('pre,code,template,details') ||
        p.querySelector(':not(span,b,em,strong,i)')) return;
    const m = /^(\s*<mind_veil>\s*)([^<>|｜:：\n]{1,64}?)(\s*[|｜:：]\s*)([^<>\n]+?)(\s*<\/mind_veil>\s*)$/i.exec(p.textContent);
    if (!m || !m[2].trim() || !m[4].trim()) return;
    const el = (name,cls) => { const n=D.createElement(name); if (cls) n.className='custom-hm-'+cls; return n; };
    const fold=el('details','vo'), sum=el('summary','vo-sum'), who=el('span','vo-who'), say=el('span','vo-say'), dots=el('span','vo-dots');
    // 标记可能在不同的文本节点，不能以整段 innerHTML 重新解析。
    const walker=D.createTreeWalker(p,4);
    let off=0;
    const cut=m[1].length+m[2].length, start=cut+m[3].length, end=start+m[4].length;
    for (let node; (node=walker.nextNode());) {
      const to=off+node.length;
      for (const [dst,a,b] of [[who,m[1].length,cut],[say,start,end]]) {
        if (a>=to || b<=off) continue;
        const value=node.data.slice(Math.max(0,a-off),b-off);
        if (node.parentNode===p) dst.append(value);
        else {
          const src=node.parentNode, span=D.createElement(src.localName);
          span.className=src.className; span.style.color=src.style.color;
          span.textContent=value; dst.append(span);
        }
      }
      off=to;
    }
    fold.classList.add('custom-hm-vo-veil'); dots.setAttribute('aria-hidden','true');
    dots.append(el('i'),el('i'),el('i')); sum.append(who,dots); fold.append(sum,say);
    p.replaceChildren(fold);
  }
  // 复用现有楼层观察器，只收集卡片刚插入的正文行，普通消息无需再扫描。
  let slotCard;
  function cardLines(changes) {
    if (!slotCard || runtimeDisposed) return;
    const parts=new Set();
    for (const change of changes) for (const n of change.addedNodes) {
      if (n.nodeType!==1 || !n.isConnected) continue;
      if (n.matches('.cs-para')) parts.add(n);
      else if (n.matches('.mes,.mes_text,.cs-floor,.cs-floor-content,[data-cs-content],[data-cs-auto-content]'))
        for (const p of n.querySelectorAll('.cs-para')) parts.add(p);
    }
    if (!parts.size) return;
    const c=st(), s=c?.chatCompletionSettings;
    if (c?.characters?.[c.characterId]?.avatar!==slotCard) { slotCard=null; return; }
    if (c?.mainApi!=='openai' || c.extensionSettings?.disabledExtensions?.includes('regex') ||
        !c.extensionSettings?.preset_allowed_regex?.openai?.includes(s?.preset_settings_openai) ||
        !s?.extensions?.regex_scripts?.some(r=>r.id===veilId && !r.disabled)) return;
    for (const p of parts) {
      if (!p.matches(csLine) || !/<mind_veil>/i.test(p.textContent)) continue;
      const row=p.closest('.mes[is_user="false"]'), id=Number(row?.getAttribute('mesid'));
      if (!row || !c.chat?.[id]?.mes?.includes?.('<mind_veil>')) continue;
      const own=cardOwn(c,{messageId:id});
      if (own.proseSlot && !own.has(veilId)) foldLine(p);
    }
  }
  function nap(mes, meta) {
    wake(); if (typeof mes !== 'string' || meta?.isReasoning || meta?.isUser || meta?.isSystem || runtimeDisposed) return mes;
    const c = st(), rules = c?.chatCompletionSettings?.extensions?.regex_scripts; if (!Array.isArray(rules)) return mes;
    const mine = kept.size && el.isConnected && core(), own = cardOwn(c, meta);
    if (mes.includes('<StatusPlaceHolderImpl') && c.mainApi === 'openai' && !c.extensionSettings?.disabledExtensions?.includes('regex') &&
        c.extensionSettings?.preset_allowed_regex?.openai?.includes(c.chatCompletionSettings.preset_settings_openai)) {
      mes = singleStatus(mes, own.statusRules);
    }
    if (own.proseSlot) {
      slotCard=c.characters[c.characterId].avatar;
      // 在角色卡划分正文之前，不插入会被当成区块边界的 summary。
      if (/<(?:content|story_content|game)\b/i.test(mes) && /<mind_veil\b/i.test(mes) && !own.has(veilId)) {
        const r=rules.find(x=>x?.id===veilId && !x.disabled);
        // 暂时换掉自己的开标签，卡片截取后恢复留在外面的心声，避免误伤正文区以外的排版。
        if (r?.replaceString?.includes(heading) && !mes.includes(pendingHeading)) {
          napping.push([r,'replaceString',r.replaceString]);
          r.replaceString=r.replaceString.replace(heading,pendingHeading);
          veilHeading=true;
        }
      }
    }
    if (own.size && /^\s*</.test(mes)) for (const id of IDS) own.add(id);
    const voice = !own.has(closing) && /<\/?say\b/i.test(mes), hasFace = voice && rules.find(r => r?.id === face);
    if (voice && (/<[a-z][^<>]*["'][^<>]*<\/?say\b/i.test(mes) || !hasFace?.disabled && customVoice(mes))) {
      own.add(face); own.add(closing);
    } else if (hasFace?.disabled && rules.some(r => r?.id === closing && !r.disabled) &&
        c.mainApi === 'openai' && !c.extensionSettings?.disabledExtensions?.includes('regex') &&
        c.extensionSettings?.preset_allowed_regex?.openai?.includes(c.chatCompletionSettings.preset_settings_openai)) {
      own.add(closing);
      deferVoice = true;
    }
    if (compact && /<options><option>/i.test(mes)) for (const r of rules) {
      if (!choices.has(r?.id) || r.disabled || own.has(r.id) || !r.findRegex?.includes(compact)) continue;
      napping.push([r, 'findRegex', r.findRegex]);
      r.findRegex = r.findRegex.replaceAll(compact, '');
    }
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
    box.first = nap; box.run = mes => {
      const voice=deferVoice, pending=veilHeading; wake();
      if (pending && typeof mes==='string') mes=mes.replaceAll(pendingHeading,heading);
      return strip(voice ? voiceMetadata(mes) : mes);
    }; const c = st(), es = c.eventSource, off = es?.removeListener || es?.off;
    for (const n of ['OAI_PRESET_CHANGED_AFTER', 'CHAT_CHANGED', 'MAIN_API_CHANGED', 'SETTINGS_UPDATED', 'APP_READY']) { const e = c.eventTypes?.[n]; if (e) { es.on(e, soon); cleanupFns.push(() => off?.call(es, e, soon)); } }
    cleanupFns.push(() => { W.clearTimeout(queued); wake(); if (box.first === nap) box.first = box.run = null; kept.clear(); part(); }); sync();
  }
  return { start, sync: soon, cardLines, cardVoice: messageId => cardOwn(st(), {messageId}).has(face), get on() { return kept.size > 0; } };
})();
heminiChatCss.start();
