// ── 人物头像 ── 正文里谁在说话，左边就挂谁的小头像。
// 是谁在说，看段首的 <say 名字 性别>：显示正则已经把它换成头像和名字。没有标记的楼层（开场白、旧聊天）只认有把握的，拿不准就不挂。
// 头像按角色卡存：同一个名字在不同的卡里是不同的人。没设过的用默认小人，男蓝女粉。
// 这里不逐楼改结构：每个名字生成一条样式，流式输出时整楼重画也不用再动手。
// 纯函数，方便单独测。rows：一段一行，每行是 [{ t: 叙述 } 或 { q: 引号里的话 }]；回来的是每一段该挂谁，拿不准就是空的，宁可不挂也不挂错。
// 认两种写法：名字在话前面当主语（温岚推过杯子：“……”），名字紧跟在话后面（“……”温岚说）。名字前面是“朝、对、问、看着”这类字，那是听话的人，不是说话的人
function heminiSpeakers(rows, { names, me = '', main = '', sexOf = () => '' }) {
  const VERB = /[说道问答喊叫笑骂嚷吼念劝催接应]|开口|嘀咕|嘟囔|插嘴|补充|出声|低声|小声|轻声/, TO = /(?:[朝对向冲问跟给替管喊把被让和与同、]|[着了过住向][^，,]{0,2})$/, OWN = /^的(?!声音|嗓音|话音|语气|声)/, ENDS = /[。！？!?…—～~][”」"』]?$/;
  const all = [...names].filter(Boolean).sort((a, b) => b.length - a.length), re = all.length ? new RegExp(all.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g') : null, near = { 男: '', 女: '' }; if (!re) return rows.map(() => '');
  const spots = s => [...s.matchAll(re)].map(m => ({ n: m[0], pre: s.slice(0, m.index), post: s.slice(m.index + m[0].length) })), subject = x => !TO.test(x.pre) && !OWN.test(x.post);
  if (main && near[sexOf(main)] != null) near[sexOf(main)] = main;
  // 句子开头写到谁，后面的“她、他”就先当是那一位
  const meet = s => { for (const x of s.split(/(?<=[。！？…])/)) { const m = spots(x)[0], sex = m && m.pre.replace(/^[\s，,]+/, '').length < 6 && subject(m) && sexOf(m.n); if (sex && near[sex] != null) near[sex] = m.n; } };
  return rows.map(row => {
    const k = row.findIndex(x => x.q != null), flat = row.map(x => x.t || '').join(''); if (k < 0) { meet(flat); return ''; }
    const clause = row.slice(0, k).map(x => x.t).join('').split(/[。！？…\n]/).at(-1), after = row[k + 1]?.t || '', whole = ENDS.test(row[k].q.trim()), led = /[：:，,]\s*$/.test(clause); let who = '';
    // 话在后面：离话最近的那个主语
    if (clause.trim() && (whole || /[：:]\s*$/.test(clause))) {
      const l = spots(clause), i = l.findLastIndex(subject), x = l[i]; if (x && (led || VERB.test(x.post)) && !(l.length > i + 1 && !VERB.test(x.post) && !led)) who = x.n;
      if (!who && /^[\s，,]*[你我](?![们的])/.test(clause) && (/[：:]\s*$/.test(clause) || VERB.test(clause))) who = me; else if (who && /^[\s，,]*[你我他她](?![们的])/.test(clause) && l.length === 1 && TO.test(x.pre)) who = '';
      if (!who && !l.length) { const s = /^[\s，,]*([他她])(?![们的])/.exec(clause)?.[1]; if (s && /[：:]\s*$/.test(clause)) who = near[s === '她' ? '女' : '男']; }
    }
    // 话在前面：紧跟着的就是说话的人
    if (!who && !clause.trim()) {
      const tail = after.replace(/^[\s，,。]+/, ''), m = spots(tail)[0], ok = whole || VERB.test(tail.slice(0, 12)); if (ok && m && !m.pre && !OWN.test(m.post) && !/^[和与跟、]/.test(m.post)) who = m.n;
      else if (ok && !m?.pre.match(/^$/)) { const s = /^([他她])(?![们的])/.exec(tail)?.[1]; if (s) who = near[s === '她' ? '女' : '男']; else if (/^[你我](?![们的])/.test(tail) && VERB.test(tail.slice(0, 14))) who = me; }
    }
    meet(flat); return who;
  });
}

// 只在显示端归组。保留原名和旧头像，拆开时还能找回；称呼相近、同姓或同一条世界书的触发词不代表是同一个人。
function heminiCastKey(name) {
  return name.normalize('NFKC').trim().replace(/[\u200b\u2060\ufeff]/g,'').replace(/\s+/g,' ')
    .replace(/\s*([·•・])\s*/g,'·').replace(/([\p{Script=Han}]) (?=\p{Script=Han})/gu,'$1')
    .replace(/\s*\((?:男|女|男性|女性|未知|其他)\)$/,'').toLowerCase() || name;
}
function heminiCastGroups(names, links, manual = [], primary = []) {
  const user = new Map(manual), main = new Map(), declared = new Map(), groups = new Map(), roots = new Map();
  const remember = n => { const key = heminiCastKey(n); if (!main.has(key)) main.set(key,n); };
  for (const n of primary) if (n) remember(n);
  for (const [alias, name] of links) {
    remember(name);
    const k=heminiCastKey(alias), target=heminiCastKey(name);
    if (!declared.has(k)) declared.set(k,target);
    else if (declared.get(k)!==target) declared.set(k,null);
  }
  const explicit = new Set(main.keys());
  for (const [alias,target] of manual) { remember(target); remember(alias); }
  for (const n of names) remember(n);
  const root = n => {
    const key = heminiCastKey(n);
    const owner = explicit.has(key) ? key : declared.get(key) || key;
    let target = user.has(n) ? n : main.get(owner);
    // 手动合并只记一条关系，拆开时原先的别名会跟着原人回来。
    const visited = new Set();
    while (user.has(target) && !visited.has(target)) {
      visited.add(target);
      target=user.get(target);
    }
    return target;
  };
  for (const n of names) {
    const to = root(n);
    if (!groups.has(to)) groups.set(to,new Set([to]));
    groups.get(to).add(n); roots.set(n,to);
  }
  return { groups, roots };
}

// 只使用明确标出的人物名和别名。不同人物共用的称呼由玩家决定归属。
function heminiCastProfile(head, keys, label = '') {
  const fields = [...head.matchAll(/(?:^|[\n,，;；{【\s])["']?(?:姓名|名字|角色名|name)["']?\s*[:=：]\s*["“']?([^"”'\n，,；;。()（）【】|<>]{1,24})/gi)];
  const match=fields[0];
  const name = match?.[1].trim().replace(/\s+(?:性别|年龄|身份).*$/,'') ||
    (keys.includes(label) ? label : '') || keys.find(k=>head.trimStart().startsWith(k) && /^[，,（(：:\s、]/.test(head.trimStart().slice(k.length))) || '';
  const aliases = [];
  if (!name || fields.length>1) return {name,aliases};
  for (const m of head.matchAll(/(?:^|[\n,，;；{\s（(])["']?(?:别名|别称|又名|昵称|绰号|小名|化名|alias(?:es)?)["']?[ \t]*[:=：][ \t]*([^。\n；;()（）}]+)/gi)) {
    for (const part of m[1].replace(/\s+(?:性别|年龄|身份|身高|性格|外貌)[:：].*$/,'').split(/[，,、|｜/]/)) {
      const s=part.replace(/[[\]"“”']/g,'').trim();
      if (/[:：=]/.test(s)) break;
      if (s && s !== name && !/^(?:无|未知|没有|暂无|null)$/i.test(s)) aliases.push(s);
    }
  }
  // 只从这条人物资料自己的关键词补常见简称。共用简称、另有同名人物交给上面的分组消歧。
  if (/^[\u3400-\u9fff]{2,4}$/.test(name)) {
    const last=name.slice(-1);
    for (const k of keys) if (k===name.slice(1) || k===last+last || k==='小'+last || k==='阿'+last) aliases.push(k);
  }
  return { name, aliases:[...new Set(aliases)] };
}

const heminiCast = (() => {
  const SPOT = 'hemini_faces', FACE = rxOf('025'), css = D.createElement('style'), known = new Map(), seen = new Set(), ears = new Set();
  css.id = 'hemini-cast-css';
  let roster, scanning = false, on = false, card = null, watch = null, queued = 0, wrote = '', loose = null;
  const st = () => adapter.getST(), tell = () => { for (const f of [...ears]) try { f(); } catch (err) { console.warn('Hemini 头像', err); } };
  const attr = s => '"' + String(s).replace(/["\\\n\r\f]/g, c => '\\' + c.codePointAt(0).toString(16) + ' ') + '"';
  const sexOf = s => /女/.test(s || '') ? '女' : /男/.test(s || '') ? '男' : s ? '其他' : '';

  // ── 存取 ── 存在酒馆自己的设置里，图片存在酒馆的用户文件夹，换个浏览器也在
  const box = () => { const s = st()?.extensionSettings; if (!s) return loose ??= { v: 1, cards: {} }; const b = s[SPOT]; if (!b || typeof b !== 'object' || !b.cards) s[SPOT] = { v: 1, cards: {} }; return s[SPOT]; };
  const cardKey = () => { const c = st(); return c?.groupId ? 'group:' + c.groupId : c?.characters?.[c.characterId]?.avatar || ''; };
  const mineOf = name => { const all = box().cards[cardKey()]; return all && Object.hasOwn(all, name) ? all[name] : null; };
  function put(name, patch) {
    const key = cardKey(); if (!key || !name) return; const all = box().cards[key] ||= {}, next = { ...(Object.hasOwn(all, name) ? all[name] : {}), ...patch, at: Date.now() };
    if (!next.img && !next.sex) Reflect.deleteProperty(all, name); else Object.defineProperty(all,name,{value:next,configurable:true,enumerable:true,writable:true}); if (!Object.keys(all).length) Reflect.deleteProperty(box().cards, key);
    try { st()?.saveSettingsDebounced?.(); } catch { } lay(true); tell();
  }

  // ── 这张卡里有谁 ── 名字从长到短排，先认全名
  const person = /^(?:[\u3400-\u9fff·]{2,6}|[\u30a0-\u30ff\u3040-\u309f·]{2,10}|[A-Z][A-Za-z.'’-]{1,14}(?: [A-Z][A-Za-z.'’-]{1,14})?)$/;
  function readCard() {
    const c = st(), key = cardKey(), list = c?.groupId ? (c.groups?.find(g => g.id === c.groupId)?.members || []).map(a => c.characters.find(x => x.avatar === a)) : [c?.characters?.[c.characterId]], out = new Map(), pics = new Map(), links = [], primary = new Set(), keywords = new Set();
    const add = (n, sex) => { n = String(n || '').trim(); if (person.test(n) && (!out.get(n) || sex)) out.set(n, sex || out.get(n) || ''); };
    for (const x of list) {
      if (!x) continue; const d = x.data || x, text = [d.description, d.personality, d.scenario].join('\n').slice(0, 40000), her = (text.match(/她/g) || []).length, him = (text.match(/他(?!们)/g) || []).length;
      add(x.name, her > him * 2 ? '女' : him > her * 2 ? '男' : ''); if (x.avatar && x.avatar !== 'none') pics.set(x.name, c.getThumbnailUrl?.('avatar', x.avatar) || '');
      for (const m of text.matchAll(/([\u3400-\u9fff·]{2,6})[ 　]*[，,、：:（(]{1,2}[ 　]*(?:性别[：: ]*)?(男|女)(?=[性，,。、）) 　\n]|$)/g)) add(m[1], m[2]);
      for (const m of text.matchAll(/(?:姓名|名字|Name)[ 　]*[：:=][ 　]*["“]?([^\s"”，,。；;（(<]{2,12})/gi)) add(m[1], '');
      // 触发词还可用于辨认旧对白，只有人名或真实说过话的称呼才进名单。
      if (x.name) primary.add(x.name.trim());
      const profile = heminiCastProfile(text.slice(0,500), []);
      if (profile.name && profile.name === x.name) for (const n of profile.aliases) {
        if (person.test(n) || /^[\u3400-\u9fff]$/.test(n)) { links.push([n,x.name]); add(n,out.get(x.name)); keywords.add(n); }
      }
      for (const e of d.character_book?.entries?.slice(0, 400) || []) {
        const head = String(e?.content || '').slice(0, 350), keys = (Array.isArray(e?.keys) ? e.keys : []).filter(k => typeof k==='string' && person.test(k)).slice(0,6);
        const sex = head.match(/性别[：:\s"']*(男|女)/)?.[1] || (/女性?|她/.test(head) ? '女' : /男性?|他/.test(head) ? '男' : '');
        const profileLabel = sex && /年龄|岁|性格|外貌|身份|性别/.test(head) ? String(e?.comment || '').trim() : '';
        const {name,aliases} = heminiCastProfile(head, keys, profileLabel);
        if (person.test(name)) {
          add(name, sex); primary.add(name);
          for (const n of aliases) if (person.test(n) || /^[\u3400-\u9fff]$/.test(n)) { links.push([n,name]); add(n,sex); keywords.add(n); }
        }
        if (sex && /年龄|岁|性格|外貌|身份|性别|男|女/.test(head)) for (const k of keys) {
          if (!out.has(k)) { add(k,sex); keywords.add(k); }
        }
      }
    }
    const me=String(c?.name1 || '').trim(); if(me) primary.add(me);
    return { key, names: out, pics, me, main: list.length === 1 && list[0] && person.test(list[0].name) ? list[0].name : '', links, primary, keywords };
  }
  const linksFor = () => box().aliases?.[cardKey()] || [];
  function groupNames() {
    const c = card || readCard(), names = new Set([...seen, ...known.keys(), ...Object.keys(box().cards[cardKey()] || {})]);
    for (const n of [c.me, ...c.names.keys()]) if (n && (!c.keywords.has(n) || c.primary.has(n)) && (n !== c.main || seen.has(n) || c.names.get(n))) names.add(n);
    for (const [n,to] of linksFor()) { names.add(n); names.add(to); }
    return heminiCastGroups(names,c.links,linksFor(),c.primary);
  }
  const canonical = n => roster?.roots.get(n) || n;
  const members = n => [...(roster?.groups.get(canonical(n)) || [n])];
  function linkName(name, to) {
    const key = cardKey(); if (!key) return;
    const links = new Map(linksFor());
    links.set(name, to);
    (box().aliases ||= {})[key] = [...links];
    st()?.saveSettingsDebounced?.(); now=to; lay(true); tell(); draw();
  }
  function learn(name, sex) { sex = sexOf(sex); if (!name || known.get(name) && !sex) return; if (!known.has(name) || sex && known.get(name) !== sex) known.set(name, sex || known.get(name) || ''); }

  // ── 头像用哪张 ── 玩家给的 > 主角自己的 > 和卡同名的人用封面 > 默认小人
  function myPic() {
    const c = st(), el = D.querySelector('#user_avatar_block .avatar-container.selected'), file = el?.getAttribute('data-avatar-id') || el?.getAttribute('imgfile') || '';
    if (file) return /^user-default/i.test(file) ? '' : c.getThumbnailUrl?.('persona', file) || '';
    const img = [...D.querySelectorAll('#chat .mes[is_user="true"] .avatar img')].at(-1)?.getAttribute('src') || ''; return /user-default|\/ai4\.png/i.test(img) ? '' : img;
  }
  const ownerOf = (n, field) => members(n).find(x => mineOf(x)?.[field]) || canonical(n);
  function picture(n) {
    const name = canonical(n);
    return mineOf(ownerOf(name,'img'))?.img || (name === card?.me ? myPic() : '') || card?.pics.get(name) || '';
  }
  const sexNow = n => mineOf(ownerOf(n,'sex'))?.sex || known.get(canonical(n)) || card?.names.get(canonical(n)) || known.get(n) || '';
  const frame = () => ({ size: Math.max(70,Math.min(160,Number(box().frame?.size) || 100)), square: !!box().frame?.square });
  function frameCss() {
    const {size, square}=frame(), q=size/100, mobile=(1.7*q).toFixed(3)+'em', desk=(2.3*q).toFixed(3)+'em';
    const f='#chat .mes_text>p>span.custom-hm-face';
    return f+'{width:'+mobile+';height:'+mobile+';vertical-align:'+(.35-.85*q)+'em;border-radius:'+(square?'0':'50%')+'}'+f+'::before{border-radius:inherit}' +
      '@media (min-width:641px){@supports selector(:has(a)){'+f+'{width:'+desk+';height:'+desk+';left:calc(-'+desk+' - .85em)}'+
      '#chat .mes[is_user=false] .mes_text:has(>p>.custom-hm-face)>:is(p,.custom-hm-vo){margin-left:calc('+desk+' + .85em)}'+
      '#chat .mes_text>p:has(>.custom-hm-face){min-height:calc('+desk+' + .22em)}'+
      COL+' .mes_text>p>.custom-hm-face{left:calc(-'+desk+' / 2 - var(--gutter,20px) - var(--av,48px)/2)!important}'+
      COL+' .mes_text>:is(p,.custom-hm-vo){margin-left:max(0px, calc('+desk+' - var(--av,48px)))!important}}}';
  }

  function lay(force) {
    if (!on) { if (wrote) { css.textContent = wrote = ''; } return; }
    roster = groupNames();
    const out = [FIX,frameCss()];
    for (const [name,group] of roster.groups) {
      if (![...group].some(n => seen.has(n) || mineOf(n) || n===card?.me)) continue;
      const match = ':is(' + [...group].map(n => '[data-who=' + attr(n) + ']').join(',') + ')';
      const at = '#chat .mes_text .custom-hm-face' + match, pic = picture(name), k = { 男: 'm', 女: 'f', 其他: 'x' }[sexNow(name)], twin = 'p:has(>.custom-hm-face' + match + ')';
      if (pic) out.push(at + '{background-image:url(' + attr(pic) + ')}' + at + '::before{display:none}'); else if (k) out.push(at + '{--g:var(--g-' + k + ');--c:var(--c-' + k + ')}');
      const again = '#chat .mes_text>' + twin + '+' + twin; out.push(again + '{min-height:0}'+again+'>:is(.custom-hm-face,.custom-hm-name){display:none}'); if (name === card?.me) out.push(at + '+.custom-hm-name{color:var(--fort-brass,#e0a040)}');
    }
    const text = out.join('\n'); if (text === wrote && !force) return; css.textContent = wrote = text; if (!css.isConnected) D.head.append(css);
  }
  // 装着浮城主题时，小头像落进左边角色卡头像那一列，正文不用缩进；那一列原来会跟着停住的头像也改成不停，免得叠在一起
  const COL = 'html[data-fort-theme] #chat .mes[data-hm-hang]';
  const FIX = '#chat .custom-hm-face{cursor:pointer}@media (hover:hover){#chat .custom-hm-face:hover{box-shadow:0 0 0 2px var(--fort-fill,#f0b053)}}' +
    '@media (min-width:641px){' + COL + '>.mesAvatarWrapper>:is(.avatar,.mes_timer,.tokenCounterDisplay){position:relative!important;top:auto!important}' + COL + '[data-hm-lead] .mes_text>p:first-of-type{margin-top:1.9em!important}}';

  // ── 没有标记的楼层 ── 规矩见文件开头的 heminiSpeakers
  function guess(ps) {
    const names = new Map([...(card?.names || []), ...known]); if (card?.me) names.set(card.me, names.get(card.me) || ''); if (!names.size) return [];
    const rows = ps.map(p => [...p.childNodes].flatMap(n => n.nodeName === 'Q' ? [{ q: n.textContent || '' }] : (n.textContent || '').split(/(“[^”]*”|「[^」]*」)/).filter(Boolean).map(x => /^[“「]/.test(x) ? { q: x } : { t: x })));
    return heminiSpeakers(rows, { names: [...names.keys()], me: card?.me || '', main: card?.main || '', sexOf: n => sexNow(n) }).map((who, k) => who && [ps[k], who]).filter(Boolean);
  }
  // 带自己样式的段落、整页前端的楼层都不碰
  const plainOnes = text => text.querySelector(':scope>.TH-render,iframe') ? [] : [...text.children].filter(p => p.nodeName === 'P' && !p.className && !p.hasAttribute('style'));
  function dress(mes, live) {
    const text = mes.querySelector(':scope>.mes_block>.mes_text'); if (!text || mes.getAttribute('is_user') === 'true' || mes.getAttribute('is_system') === 'true') return;
    let faces = text.getElementsByClassName('custom-hm-face'), fresh = false;
    if (on && !faces.length && !live && !text.querySelector('.edit_textarea') && !heminiChatCss.cardVoice(mes.getAttribute('mesid'))) for (const [p, who] of guess(plainOnes(text))) {
      const i = D.createElement('span'), b = D.createElement('b'); i.className = 'custom-hm-face'; i.dataset.who = who; i.dataset.sex = sexNow(who); i.dataset.hmGuess = ''; b.className = 'custom-hm-name'; b.dataset.hmGuess = ''; b.textContent = who; p.prepend(i, b);
    }
    for (const f of faces) { const n = f.dataset.who; if (!n) continue; if (!f.hasAttribute('data-hm-guess')) learn(n, f.dataset.sex); if (!seen.has(n)) { seen.add(n); fresh = true; } } if (fresh && !scanning) { lay(); tell(); }
    // 小头像能不能落进左边那一列：那一列得看得见；没有时间栏垫着时，还得没有计时和字数占着
    const clock = !!text.querySelector('.custom-hm-clock'), hang = faces.length > 0 && !!D.documentElement.dataset.fortTheme && !D.body.matches('.documentstyle,.hideChatAvatars') && (clock || !mes.querySelector(':scope>.mesAvatarWrapper>:is(.mes_timer,.tokenCounterDisplay):not(:empty)'));
    if (mes.hasAttribute('data-hm-hang') !== hang) mes.toggleAttribute('data-hm-hang', hang); const first = hang && !clock && !!plainOnes(text)[0]?.querySelector(':scope>.custom-hm-face'); if (mes.hasAttribute('data-hm-lead') !== first) mes.toggleAttribute('data-hm-lead', first);
    // 单独成行的【……】是游戏里的系统提示，左边加一道线
    for (const p of text.children) if (p.nodeName === 'P' && p.firstChild?.nodeType === 3 && p.firstChild.data[0] === '【' && !p.dataset.hm && !p.className && /^【[^【】]{2,80}】$/.test(p.textContent.trim())) p.dataset.hm = 'sys';
  }
  const writing = () => D.body?.dataset.generating === 'true' || !!st()?.streamingProcessor && !st().streamingProcessor.isFinished;
  const all = () => { const last = writing() ? D.querySelector('#chat>.mes.last_mes') : null; for (const m of D.querySelectorAll('#chat>.mes[is_user="false"]')) dress(m, m === last); };
  const strip = () => { for (const e of D.querySelectorAll('#chat [data-hm-guess]')) e.remove(); for (const m of D.querySelectorAll('#chat>.mes:is([data-hm-hang],[data-hm-lead])')) { m.removeAttribute('data-hm-hang'); m.removeAttribute('data-hm-lead'); } };

  // 预设、正则、角色卡换了，重新来一遍
  function able() {
    const c = st(), s = c?.chatCompletionSettings, rx = s?.extensions?.regex_scripts; return !runtimeDisposed && c?.mainApi === 'openai' && Array.isArray(rx) && !c.extensionSettings?.disabledExtensions?.includes('regex') &&
      c.extensionSettings?.preset_allowed_regex?.openai?.includes(s.preset_settings_openai) && rx.some(r => r?.id === FACE && !r.disabled);
  }
  function sync() {
    queued = 0; if (runtimeDisposed) return; const was = on; on = able(); if (!on) { if (was) strip(); lay(); return; }
    const next = readCard(); if (next.key !== card?.key) { strip(); if (dlg) shut(); now=''; }
    known.clear(); seen.clear(); roster=null;
    card = next; for (const m of st().chat || []) if (!m.is_user && !m.is_system && typeof m.mes === 'string' && m.mes.includes('<say')) for (const x of m.mes.matchAll(/<say[ \t　]+([^<>"'|｜\r\n]{1,24}?)[ \t　|｜,，、:：]+(男|女|其他|未知|不明|无)性?[ \t　]*\/?>/g)) learn(x[1], x[2]);
    scanning=true; try { all(); } finally { scanning=false; } lay(); tell();
  }
  const soon = (ms = 0) => { if (!queued && !runtimeDisposed) queued = W.setTimeout(() => { try { sync(); } catch (err) { console.warn('Hemini 头像', err); } }, ms); };
  function start() {
    const c = st(), es = c?.eventSource, chat = D.getElementById('chat'); if (!es?.on || !chat || typeof W.MutationObserver !== 'function') return;
    const off = es.removeListener || es.off, hear = (names, fn) => { for (const n of names) { const e = c.eventTypes?.[n]; if (!e) continue; es.on(e, fn); cleanupFns.push(() => off?.call(es, e, fn)); } };
    hear(['APP_READY', 'CHAT_CHANGED', 'OAI_PRESET_CHANGED_AFTER', 'MAIN_API_CHANGED', 'PERSONA_CHANGED', 'GENERATION_ENDED', 'GENERATION_STOPPED'], () => soon()); hear(['SETTINGS_UPDATED'], () => soon(400));
    hear(['CHARACTER_RENAMED'], (from, to) => {
      for (const b of [box().cards, box().aliases]) if (b?.[from] && to && !b[to]) {
        b[to] = b[from]; Reflect.deleteProperty(b, from); st().saveSettingsDebounced?.();
      }
      soon();
    });
    // 楼层一画出来就跟上，赶在屏幕刷新之前，看不到先没有头像再冒出来
    watch = new W.MutationObserver(list => {
      if (!on) return; const todo = new Set();
      for (const r of list) { if (r.target === chat) { for (const n of r.addedNodes) if (n.classList?.contains('mes')) todo.add(n); } else if (r.target.classList?.contains('mes_text') && [...r.addedNodes].some(n => !n.dataset || !('hmGuess' in n.dataset))) todo.add(r.target.closest('.mes')); }
      if (!todo.size) return; const busy = writing(); for (const m of todo) if (m?.parentNode === chat) dress(m, busy && m.classList.contains('last_mes')); watch.takeRecords();
    });
    watch.observe(chat, { childList: true, subtree: true });
    const tap = e => { const f = e.target.closest?.('.custom-hm-face'); if (!f || !on || e.defaultPrevented) return; e.preventDefault(); e.stopPropagation(); open(f.dataset.who); };
    chat.addEventListener('click', tap); cleanupFns.push(() => { watch?.disconnect(); W.clearTimeout(queued); chat.removeEventListener('click', tap); on = false; strip(); css.remove(); shut(); }); soon();
  }

  // ── 头像窗 ── 左边是这张卡里的人，右边是选中的那位；换图时拖动、缩放取景，点“使用”才生效
  const T = /* @cast-text */{}; let host = null, dlg = null, now = '', shot = null, back = null;
  const folk = () => [...(roster || groupNames()).groups.keys()];
  function look(name) { const pic = picture(name), k = { 男: 'm', 女: 'f' }[sexNow(name)] || 'x'; return '<i class="ct-f" data-k="' + k + '"' + (pic ? ' data-pic style="background-image:url(&quot;' + esc(pic).replace(/&quot;|"/g, '%22') + '&quot;)"' : '') + '></i>'; }
  const RING = '<svg class="ct-ring" viewBox="0 0 236 44" aria-hidden="true"><ellipse class="a" cx="118" cy="22" rx="116" ry="20"/><ellipse class="b" cx="118" cy="22" rx="107" ry="18" pathLength="72"/><ellipse class="c" cx="118" cy="22" rx="90" ry="15" pathLength="100"/><ellipse class="d" cx="118" cy="22" rx="75" ry="12.4"/></svg>';
  function frameControls() {
    return '<div class="ct-frame"><div class="ct-line"><label for="ct-scale">'+esc(T.size)+'</label><output for="ct-scale"></output><small>'+esc(T.all)+'</small><button type="button" data-c="reset">'+esc(T.reset)+'</button></div>'+
      '<div class="ct-zoom"><input id="ct-scale" type="range" min="70" max="160" step="5"></div>'+
      '<div class="ct-line"><span>'+esc(T.shape)+'</span><div class="ct-s" role="group" aria-label="'+esc(T.shape)+'">'+
      ['round','square'].map(k=>'<button type="button" data-frame="'+k+'"><i></i>'+esc(T[k])+'</button>').join('')+'</div></div></div>';
  }
  function paintFrame() {
    const {size,square}=frame();
    dlg.dataset.frame = square?'square':'round';
    dlg.style.setProperty('--ct-size',size/100);
    const slider = dlg.querySelector('#ct-scale'); if (!slider) return;
    slider.value = size; dlg.querySelector('.ct-frame output').textContent = size+'%';
    for (const button of dlg.querySelectorAll('[data-frame]')) button.setAttribute('aria-pressed',String(button.dataset.frame===dlg.dataset.frame));
  }
  function changeFrame(change) {
    box().frame={...frame(), ...change}; paintFrame(); lay(); st()?.saveSettingsDebounced?.();
  }
  function nameControls(list) {
    const others=members(now).filter(n=>n!==now);
    const chips=others.map(n=>'<button type="button" data-split="'+esc(n)+'" aria-label="'+esc(T.split+' '+n)+'">'+esc(n)+' <span aria-hidden="true">×</span></button>').join('');
    return '<div class="ct-link" title="'+esc(T.hint)+'">'+(chips?'<div class="ct-links"><span>'+esc(T.aliases)+'</span>'+chips+'</div>':'')+
      (list.length>1?'<div class="ct-merge"><label for="ct-target">'+esc(T.merge)+'</label><select id="ct-target"><option value="">'+esc(T.choose)+'</option>'+
        list.filter(n=>n!==now).map(n=>'<option value="'+esc(n)+'">'+esc(n)+'</option>').join('')+'</select><button type="button" data-c="merge">'+esc(T.join)+'</button></div>':'')+'</div>';
  }

  // 名单只在人变了时重画；换人时右窗的头像从光盘上重新升起来
  function draw() {
    if (!dlg) return; const list = folk(); if (!list.includes(now)) now = list[0] || ''; const mine = mineOf(ownerOf(now,'img')), pic = picture(now), sex = sexNow(now) || '其他', from = mine?.img ? T.fromOwn : now === card?.me && pic ? T.fromMe : pic ? T.fromCard : T.fromNone;
    dlg.querySelector('.fw-hd small').textContent = list.length || ''; dlg.querySelector('.ct-in').innerHTML = (list.length ? '<i class="ct-cur" style="--at:' + list.indexOf(now) + '"></i>' : '') + list.map(n => '<button type="button" class="ct-n" role="option" data-n="' + esc(n) + '" aria-selected="' + (n === now) + '">' + look(n) + '<b>' + esc(n) + '</b>' + (mineOf(ownerOf(n,'img'))?.img ? '<em></em>' : '') + '</button>').join('');
    const key = (c, t, go) => '<button type="button" data-c="' + c + '"' + (go ? ' class="go"' : '') + '>' + esc(t) + '</button>';
    dlg.querySelector('.ct-r').innerHTML = !now ? '<div class="ct-i ct-empty"><p class="ct-none">' + esc(T.empty) + '</p>' + frameControls() + '</div>' : '<div class="ct-holo"><u></u><u></u><u></u><u></u>' + (shot ? '<div class="ct-cut"><canvas width="336" height="336"></canvas><i></i></div>' : '<i class="ct-beam"></i>' + RING + '<div class="ct-big">' + look(now) + '</div>') + '</div><div class="ct-i"><h3>' + esc(now) + '</h3>' +
      (shot ? '<p class="ct-t">' + esc(W.matchMedia?.('(pointer: coarse)').matches ? T.dragTouch : T.drag) + '</p><label class="ct-zoom"><span>' + esc(T.zoom) + '</span><input type="range" min="1" max="4" step="0.01" value="' + shot.z + '"></label><div class="ct-a">' + key('use', T.use, 1) + key('undo', T.cancel) + '</div>'
        : '<p class="ct-t">' + esc(from) + '</p><div class="ct-s" role="radiogroup" aria-label="' + esc(T.sex) + '">' + ['男', '女', '其他'].map(s => '<button type="button" role="radio" data-s="' + s + '" aria-checked="' + (s === sex) + '">' + esc(T['sex' + s]) + '</button>').join('') + '</div><div class="ct-a">' + key('pick', pic ? T.change : T.add, 1) + (mine?.img ? key('drop', T.drop) : '') + '</div>' + nameControls(list) + frameControls()) + '<p class="ct-m" role="status" hidden></p></div>';
    paintFrame(); if (shot) cut();
  }
  // 取景：图按短边铺满方框，再乘放大倍数；x、y 是图中心离框中心多远
  function cut() {
    const c = dlg.querySelector('canvas'), g = c.getContext('2d'), n = c.width, k = n / Math.min(shot.w, shot.h) * shot.z, w = shot.w * k, h = shot.h * k, mx = (w - n) / 2, my = (h - n) / 2; shot.x = Math.max(-mx, Math.min(mx, shot.x)); shot.y = Math.max(-my, Math.min(my, shot.y));
    g.imageSmoothingQuality = 'high'; g.clearRect(0, 0, n, n); g.drawImage(shot.pic, (n - w) / 2 + shot.x, (n - h) / 2 + shot.y, w, h);
  }
  async function load(file) {
    if (!file || !/^image\//.test(file.type)) return say(T.notImage); if (file.size > 40e6) return say(T.tooBig);
    try { const pic = await W.createImageBitmap(file); shot?.pic.close?.(); const tall = pic.height > pic.width; shot = { pic, w: pic.width, h: pic.height, z: 1, x: 0, y: tall ? 1e6 : 0 }; say(''); draw(); } catch { say(T.notImage); }      // 竖图的脸多半在上面，先从顶上取
  }
  const say = t => { const e = dlg?.querySelector('.ct-m'); if (e) { e.textContent = t; e.hidden = !t; } };
  async function use(btn) {
    btn.disabled = true; const c = D.createElement('canvas'), n = c.width = c.height = 224, from = dlg.querySelector('canvas'), name = now, old = mineOf(name)?.img; c.getContext('2d').imageSmoothingQuality = 'high'; c.getContext('2d').drawImage(from, 0, 0, n, n);
    try {
      const url = c.toDataURL('image/webp', .9), kind = /^data:image\/(\w+)/.exec(url)[1], file = 'hemini-face-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + '.' + (kind === 'jpeg' ? 'jpg' : kind);
      const r = await W.fetch('/api/files/upload', { method: 'POST', headers: st().getRequestHeaders(), body: JSON.stringify({ name: file, data: url.split(',')[1] }) }); if (!r.ok) throw Error('酒馆返回 ' + r.status);
      const path = (await r.json()).path; shot.pic.close?.(); shot = null; put(name, { img: path[0] === '/' ? path : '/' + path }); drop(old); heminiSound.play('pick'); draw(); dlg.querySelector('[data-c=pick]')?.focus({ preventScroll: true });
    } catch (err) { console.warn('Hemini 头像', err); btn.disabled = false; say(T.failed); }
  }
  const drop = path => { if (path && /\/user\/files\/hemini-face-/.test(path)) W.fetch('/api/files/delete', { method: 'POST', headers: st().getRequestHeaders(), body: JSON.stringify({ path: path.replace(/^\//, '') }) }).catch(() => { }); };
  function open(name = '') {
    if (runtimeDisposed || host) return false; if (!card) card = readCard(); now = canonical(name || now); back = sheetReturnFocus(); host = D.createElement('div'); host.id = 'hemini-cast-host'; const release = sheetTheme(host), root = host.attachShadow({ mode: 'open' }), style = D.createElement('style'), file = D.createElement('input'); host.release = release;
    style.textContent = WINDOW_CSS + '\n' + /* @cast-css */""; file.type = 'file'; file.accept = 'image/*'; file.hidden = true; dlg = D.createElement('dialog'); dlg.className = 'fw cast'; dlg.setAttribute('aria-labelledby', 'hm-cast');
    dlg.innerHTML = '<div class="fw-deck"><section class="fw-win ct-l" data-side="l"><header class="fw-hd"><h2 id="hm-cast" tabindex="-1">' + esc(T.title) + '</h2><small></small></header><div class="ct-in" role="listbox" aria-label="' + esc(T.title) + '"></div></section><section class="fw-win" data-side="r"><div class="ct-r"></div><button type="button" class="fw-x" data-c="close" aria-label="' + esc(T.close) + '"></button></section></div>'; root.append(style, dlg, file); heminiLayer().append(host); draw();
    dlg.addEventListener('cancel', e => { e.preventDefault(); if (shot) { shot = null; draw(); } else shut(); }); file.addEventListener('change', () => { void load(file.files[0]); file.value = ''; });
    let out = false; dlg.addEventListener('pointerdown', e => { out = !e.target.closest('.fw-win'); }, true);
    dlg.addEventListener('click', e => {
      if (!e.target.closest('.fw-win')) return out ? shut() : undefined; const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.n) { shot = null; now = b.dataset.n; say(''); draw(); dlg.querySelector('[aria-selected=true]')?.focus({ preventScroll: true }); return; } if (b.dataset.s) { put(now, { sex: b.dataset.s }); draw(); dlg.querySelector('[aria-checked=true]')?.focus({ preventScroll: true }); return; }
      if (b.dataset.frame) return changeFrame({square:b.dataset.frame==='square'});
      if (b.dataset.c==='reset') return changeFrame({size:100,square:false});
      if (b.dataset.split) return linkName(b.dataset.split,b.dataset.split);
      if (b.dataset.c==='merge') {
        const menu=dlg.querySelector('#ct-target');
        if (!menu.value) { menu.focus(); return say(T.choose); }
        linkName(now,menu.value); return;
      }
      const c = b.dataset.c; if (c === 'close') shut(); else if (c === 'pick') file.click(); else if (c === 'undo') { shot = null; draw(); } else if (c === 'use') void use(b); else if (c === 'drop') { const owner=ownerOf(now,'img'), old = mineOf(owner)?.img; put(owner, { img: '' }); drop(old); draw(); }
    });
    dlg.addEventListener('keydown', e => { const l = e.target.closest?.('.ct-n'); if (!l || !/^Arrow(Up|Down)$/.test(e.key)) return; e.preventDefault(); (e.key === 'ArrowUp' ? l.previousElementSibling : l.nextElementSibling)?.click(); });
    dlg.addEventListener('input', e => { if (e.target.id === 'ct-scale') changeFrame({ size: +e.target.value }); else if (e.target.type === 'range' && shot) { shot.z = +e.target.value; cut(); } }); dlg.addEventListener('wheel', e => { if (!shot || !e.target.closest('.ct-cut')) return; e.preventDefault(); shot.z = Math.max(1, Math.min(4, shot.z * (e.deltaY < 0 ? 1.06 : 1 / 1.06))); dlg.querySelector('input[type=range]').value = shot.z; cut(); }, { passive: false });
    dlg.addEventListener('pointerdown', e => { const a = e.target.closest('.ct-cut'); if (!a || !shot) return; e.preventDefault(); a.setPointerCapture(e.pointerId); let px = e.clientX, py = e.clientY; const k = 336 / a.clientWidth, move = m => { if (!shot) return; shot.x += (m.clientX - px) * k; shot.y += (m.clientY - py) * k; px = m.clientX; py = m.clientY; cut(); }, up = () => { a.removeEventListener('pointermove', move); a.removeEventListener('pointerup', up); a.removeEventListener('pointercancel', up); }; a.addEventListener('pointermove', move); a.addEventListener('pointerup', up); a.addEventListener('pointercancel', up); });
    dlg.addEventListener('dragover', e => { e.preventDefault(); e.stopPropagation(); }); dlg.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation();      /* 不拦住的话，酒馆会把这张图也当角色卡导入 */ void load(e.dataTransfer?.files?.[0]); }); dlg.addEventListener('paste', e => { const f = [...(e.clipboardData?.files || [])][0]; if (f) { e.preventDefault(); void load(f); } });
    heminiSound.play('window'); heminiForm.sheet(dlg); watchHeminiScroll(dlg); dlg.querySelector('h2').focus({ preventScroll: true }); return true;
  }
  function shut() { if (!host) return; const h = host, d = dlg, r = back; host = dlg = back = null; shot?.pic.close?.(); shot = null; if (d.open) { heminiForm.unsheet(d); d.close(); } h.release?.(); h.remove(); r?.(); }

  return { start, sync: soon, open, close: shut, folk, picture, put, get on() { return on; }, get live() { return !!host; }, onChange(f) { ears.add(f); return () => ears.delete(f); }, guess, readCard };
})();
heminiCast.start();
runtimeHandle.cast = { open: heminiCast.open, list: heminiCast.folk, get on() { return heminiCast.on; } };
