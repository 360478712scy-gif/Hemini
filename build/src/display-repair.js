// 只处理排版、历史与归档副本。逐行核对 Hemini 写作条目，绝不按“从检查到正文”跨段截取。
function heminiChecklistCopy(raw, settings) {
  if (typeof raw !== 'string' || !raw.includes('弱副词拐杖') || !raw.includes('高频生理零件')) return raw;
  const id = 'craft_anti_cliche_kinematics', orders = settings?.prompt_order;
  const active = Array.isArray(orders) && (orders.find(o => String(o?.character_id)==='100001') || orders[0])?.order;
  if (!Array.isArray(active) || !active.some(p => p?.identifier===id && p.enabled)) return raw;
  const rule = settings.prompts?.find?.(p => p?.identifier===id)?.content;
  if (typeof rule !== 'string') return raw;

  // 标点与加粗可以不同。例词允许节选、换序，但每一项都得能在对应的原规则中找到。
  const lines = raw.split(/(?<=\n)/), rules = rule.split('\n');
  const norm = s => s.replace(/[\s*]/g,'').replace(/（/g,'(').replace(/）/g,')').replace(/[。.!！]+$/,'');
  const bullet = s => /^[ \t　]*(?:[-+*•○◦]|\d{1,2}[.、)）])[ \t　]+(\S.*)(?:\r?\n)?$/.exec(s)?.[1];
  const start = lines.findIndex(l => l.includes('长破折号') && l.includes('绝对禁止') && bullet(l));
  if (start<0) return raw;
  const before = lines.slice(0,start).join('');
  const header = before.trimEnd().split('\n').at(-1);
  // 独立代码缩进、HTML、引文或其他卡片结构内部的列表不属于这段前言。
  if (/^(?: {4}| {0,3}\t)/.test(lines[start]) && !/^4[.、)）]/.test(norm(header))) return raw;
  if (/[<>{}\[\]\x60~|「」“”]/.test(before)) return raw;
  let at = start;
  function take(test, ban=true) {
    let i=at;
    while (i < lines.length && !lines[i].trim()) i++;
    const line=norm(bullet(lines[i] || '') || '');
    if (ban && !/^绝对禁止[:：]/.test(line)) return false;
    if (!test(ban ? line.slice(5) : line)) return false;
    at=i+1;
    return true;
  }
  function examples(label, n, min) {
    const source = rules.find(l => l.startsWith(n+'. '));
    return line => {
      const match = label.exec(line);
      if (!source || !match) return false;
      const words = match[1].replace('勾起弧度','勾起/弧度').split(/[、，,\/]/);
      return new Set(words).size>=min && words.every(w => w.length>=2 && source.includes(w));
    };
  }
  if (!take(s => /^长破折号(?:\([—-]+\))?[、，,或及]?其他横线替代$/.test(s)) ||
      !take(examples(/^对称否定(?:套)?句\(([^()]+)\)$/,1,4)) ||
      !take(s => /^(?:声音、嗓音、语气、口吻|语气、口吻、声音、嗓音)、声线、语调(?:\(不能出现这[六6]个词[!！]?\))?$/.test(s)) ||
      !take(examples(/^弱副词拐杖\(([^()]+)\)$/,3,6)) ||
      !take(examples(/^高频生理零件(?:和|与)?比喻\(([^()]+)\)$/,4,8))) return raw;
  take(s => /^结尾句禁止问号(?:\([?？/]+\))?或催答句$/.test(s),false);
  take(s => /^严禁替User编造未输入的台词或额外动作(?:[!！][\u3400-\u9fffA-Za-z]{1,12}的台词只严格限于输入里的两段话)?$/i.test(s),false);

  // 仅限独立开头，或编号自检的第四节。正文、引文、代码与卡片标签中的同名列表保留。
  const title = /^(?:#{1,6})?(?:\d{1,2}[.、)）])?(?:(?:检查|核对|自检)?(?:写作|文风|文笔|去八股|自然文笔与去八股)(?:检查|自检|清单|要求|规则|禁令|红线){1,2}|检查去八股|自然文笔与去八股)[：:]?$/;
  const nextTitle = /^5[.、)）]检查文末附加块[:：]?$/;
  const rest=lines.slice(at).join('');
  if (!rest.trim() || nextTitle.test(norm(rest))) return raw;
  let keep = before;
  if (before.trim() && before.trim()!=='【reply】') {
    const known=title.test(norm(header));
    const above=before.slice(0,before.lastIndexOf(header));
    if (above.trim() || !known) {
      if (!/^\s*1[.、)）]/.test(before) || !/^4[.、)）]/.test(norm(header)) ||
          !nextTitle.test(norm(rest.trimStart().split('\n',1)[0]))) return raw;
    }
    if (known) keep=above;
  }
  // 没有独立正文时保留原回包，避免用一条空楼替换仅有的内容。
  return HeminiResponse.inspect(rest).bodyPresent ? keep+rest : raw;
}

// 显示使用完整修复，其他模块只复用确定的缺尾边界。没有写入、生成或网络接口，原消息和候选均不动。
const HeminiDisplay = (() => {
  // 有的工具回复会在正式五栏前复述一遍格式。示例里的结束标签不能先触发折叠和卡片替换。
  // 仅清理带工具字段、引号内示例和下一段五栏的独立前缀。保留原消息及正式五栏之后的全部内容。
  const planEnd = String.raw`<\/think(?:ing)?\s*>`;
  const planText = String.raw`(?:(?!${planEnd})[\s\S])`;
  const planSample = String.raw`^\s*<think(?:ing)?>${planText}{0,8192}?\x60(?:reply_text|hemini_reply)\x60${planText}{0,1536}?\x60<think(?:ing)?>[^<>\x60\r\n]{0,96}${planEnd}\x60`;
  const planPattern = new RegExp(String.raw`${planSample}${planText}{0,8192}?${planEnd}\s*(?=<think(?:ing)?>\s*【局势】)`, 'i');
  // 流式还没写到第二段时，仅暂缓显示已确认的引号示例。首个真实闭合之后的正文照常显示。
  const planPartial = new RegExp(String.raw`${planSample}${planText}{0,8192}?(?:${planEnd}\s*(?:<t?h?i?n?k?>?\s*【?局?势?)?)?$`, 'i');
  const owned = new WeakSet();
  const clock = /^<clock>[ \t]*[^|｜<>\n]{1,128}(?:[|｜][^|｜<>\n]{1,128}){3}[ \t]*$/i;
  const head = /^(\s*(?:【reply】\s*)?)<(think|thinking)>/i;
  const marker = /<\/?(?:now_plot|story_body|game|content|maintext|clock|scene_time|options|mind_log|action|think|thinking)>|<\/?lang_draft\b/i;
  const unsafe = /<%|%>|{{|<\s*(?:!doctype|html|script|iframe|svg|style|pre|code|object|embed|textarea|details)\b|<!--|\x60{3}|~{3}/i;
  const FOREIGN_BLOCK = /(?:<!doctype\b[^>]*>\s*)?<html\b[\s\S]*?<\/html\s*>|<(script|iframe|textarea)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
  // 楼层末尾的卡片结算块：成对或自闭合的标签、包着网页的代码块、多余的同名收尾标签；回复被截断时，没写完的变量和摘要也算
  const TAIL_NAMES = 'UpdateVariable|StatusPlaceHolderImpl|StatusBar|lust_panel|events|update|summary|status';
  const TAIL_PAGE = '\\x60{3}(?:html)?[ \\t]*\\r?\\n[ \\t]*<(?:!doctype|html|div|style)\\b';
  const TAIL_START = new RegExp('<(?:' + TAIL_NAMES + ')(?=[\\s/>])|(^|\\n)[ \\t]*' + TAIL_PAGE, 'gi');
  const TAIL_BLOCK = new RegExp('\\s*(?:<(' + TAIL_NAMES + ')(?=[\\s/>])(?:[^<>]*\\/\\s*>|[^>]*>[\\s\\S]*?<\\/\\1\\s*>)|<\\/(?:' + TAIL_NAMES + ')\\s*>|' + TAIL_PAGE + '[\\s\\S]*?\\x60{3}|<(?:UpdateVariable|events|update|summary|status)(?=[\\s/>])[\\s\\S]*$)\\s*', 'iy');

  // 只有后面不再出现正文的结算块才算尾巴；夹在正文中间的小界面不算。
  // 一块一块往后认，走不通就从走到的地方接着找，不回头重试：小块再多也不会卡住页面
  function splitTrueTail(text) {
    TAIL_START.lastIndex = 0;
    for (let m; (m = TAIL_START.exec(text));) {
      const from = m.index + (m[1] ? m[1].length : 0); let at = from;
      for (TAIL_BLOCK.lastIndex = at; at < text.length && TAIL_BLOCK.exec(text); TAIL_BLOCK.lastIndex = at) at = TAIL_BLOCK.lastIndex;
      if (at >= text.length && from > 0) {
        const tail = text.slice(from);
        if (!/<\/(?:options|action|now_plot|story_body|game|think|thinking)>/i.test(tail)) return { head: text.slice(0, from), tail };
      } else if (at > TAIL_START.lastIndex) TAIL_START.lastIndex = at;
    }
    return { head: text, tail: '' };
  }

  // ── 把写歪的标记掰正 ── 不同模型写同一个标记，总有几样写法：全角尖括号、带属性、写在段落中间、忘了外框……
  // 显示规则只认标准写法，差一点就整块丢样式。显示之前先换成标准写法；只影响画出来的样子，存着的原文、发给模型的内容都不动。
  // skip 里的标签是角色卡或全局正则自己在用的，一概不碰
  const LOOSE = /(?:[<＜〈]|&lt;)\s*[\/／]?\s*(?:say|speak|clock|think|option|mind)/i, FOREIGN = /<%|<\s*(?:!doctype|html|head|body|script|iframe|textarea)\b/i;
  const TAG = /(?:<|＜|〈|&lt;)[ \t]*([\/／]?)[ \t]*(mind_log|mind_veil|mind|thinking|turn_note|think|options|option|clock|speaker|speak|say)(?![\w-])((?:(?!&gt;)[^<>＜＞〈〉\r\n]){0,120}?)(?:>|＞|〉|&gt;)/gi;
  const SEX = { 男: '男', 男性: '男', 男生: '男', male: '男', man: '男', boy: '男', m: '男', '♂': '男', 女: '女', 女性: '女', 女生: '女', female: '女', woman: '女', girl: '女', f: '女', '♀': '女', 其他: '其他', 其它: '其他', 未知: '其他', 不明: '其他', 无: '其他', other: '其他', others: '其他', unknown: '其他', none: '其他', neutral: '其他' };
  function sayTag(attr) {
    let name = '', sex = '';
    const rest = attr.replace(/([A-Za-z]+|名字|姓名|角色|性别)\s*[=＝：:]\s*(?:"([^"]*)"|'([^']*)'|[“‘]([^”’]*)[”’]|([^\s"'“”‘’/／,，]+))/g, (_, k, a, b, c, d) => {
      const v = (a ?? b ?? c ?? d ?? '').trim();
      if (/^(?:sex|gender|性别)$/i.test(k)) sex ||= SEX[v.toLowerCase()] || ''; else if (/^(?:name|who|speaker|char|character|role|名字|姓名|角色)$/i.test(k)) name ||= v;
      return ' ';
    }).replace(/["'“”‘’「」『』*`]/g, ' ').replace(/[=＝]/g, ' ');
    const words = rest.split(/[\s,，、|｜/／:：]+/).filter(Boolean);
    if (words.length > (name ? 0 : 1) && SEX[words.at(-1).toLowerCase()]) sex ||= SEX[words.pop().toLowerCase()];
    name = (name || words.join(' ')).replace(/["'“”‘’<>|｜]/g, '').trim(); name = (name.replace(/\s*[（(［[][^）)］\]]*[）)］\]]\s*$/, '') || name).slice(0, 24).trim();
    return name ? '<say ' + name + (sex ? ' ' + sex : '') + '/>' : '';
  }
  // 对白标记要在段首：写在句子中间、引号里、加粗或引用里的，挪到这一段最前面；一段里换了人，就从换人的地方另起一段
  function sayLine(line) {
    const at = line.search(/<say /); if (at < 0) return line;
    if (line.indexOf('<say ', at + 5) > 0) { const l = line.split(/(?=<say )/); if (!l[0].startsWith('<say ')) l.splice(0, 2, l[0] + l[1]); return l.length > 24 ? line : l.map(x => sayLine(x.trimEnd())).join('\n\n'); }
    let before = line.slice(0, at), tag = /^<say [^<>]*>/.exec(line.slice(at))?.[0], after = line.slice(at + (tag?.length || 0)); if (!tag) return line;
    if (!before.trim()) return line;
    const wrap = /(\*\*|__|`)\s*$/.exec(before); if (wrap && after.startsWith(wrap[1])) { before = before.slice(0, wrap.index); after = after.slice(wrap[1].length); }
    before = before.replace(/^\s*(?:>\s*)+/, '');
    if (/[“「『"][^”」』"]+[”」』"]/.test(before)) return before.trimEnd() + '\n\n' + tag + after;
    return tag + before.replace(/^\s+/, '') + after;
  }
  function clockText(inner) {
    const s = inner.replace(/<br\s*\/?>/gi, '\n').trim(); let f = s.split(/[|｜\n]+/);
    if (f.length < 3) { const by = s.split(/\s*[，,；;]\s*/); if (by.length >= 3) f = by; }
    f = f.map(x => x.trim().replace(/["“”]/g, '').replace(/^(?:时刻|时间|日期|地点|位置|天气)\s*[：:]\s*/, '')).filter(Boolean); if (f.length < 2) return inner;
    f[0] = f[0].replace(/^(\d{1,2}[:：]\d{2})[:：]\d{2}(?!\d)/, '$1');
    return [...f.slice(0, 3), f.slice(3).join(' ')].filter(Boolean).join('｜');
  }
  const CANON_CLOCK = /^[^|｜<>"\r\n]+(?:[|｜][^|｜<>"\r\n]*){3}$/, LIST = /^(?:[-•·*]|\d{1,2}\s*[.、)）:：]|[A-Da-d]\s*[.、)）:：]|[一二三四五六]\s*[.、)）:：]|选项[一二三四五六\d]\s*[.、)）:：]?)\s*/;
  function optionsBlock(inner) {
    if (/^\s*(?:<option>[^<>{}]+<\/option>\s*)+$/.test(inner)) return null;
    let items = /<option>/.test(inner) ? inner.split(/<option>/).slice(1).map(x => x.split('</option>')[0]) : inner.split(/\n+/);
    items = items.map(x => x.replace(/<br\s*\/?>/gi, ' ').replace(/<(\/?[^<>\n]*)>/g, (m, t) => /^\/?[a-z]/i.test(t) ? '' : t).replace(/[{}]/g, '').replace(/\s+/g, ' ').trim().replace(LIST, '')).filter(Boolean);
    return items.length >= 2 && items.length <= 12 && items.every(x => x.length <= 200) ? '\n' + items.map(x => '<option>' + x + '</option>').join('\n') + '\n' : null;
  }
  const ROWS = ['局势', '因果', '黑箱', '活人', '镜头'], BARE = /^\s*(?:【reply】\s*)?(?:\*\*)?【\s*局势\s*】/;
  // 五栏的名字没写方头括号（局势：、## 局势、1. 局势、[局势]）：五个都在、先后也对，才换成标准写法
  function rowNames(s) {
    if (/【\s*局势\s*】/.test(s)) return s;
    const re = /^[ \t　]*(?:[-*>#]+[ \t]*|\d[.、)）][ \t]*)*(?:\*\*)?[\[［(（「〔]?(局势|因果|黑箱|活人|镜头)[\]］)）」〕]?(?:\*\*)?[ \t]*(?:[:：][ \t]*(?:\*\*)?|$|(?<=[\]］)）」〕*]))/gm;
    return [...s.matchAll(re)].map(m => m[1]).join() === ROWS.join() ? s.replace(re, '【$1】') : s;
  }
  // 五栏写了，外面的标签却漏了：从开头包到最后一栏那一段为止
  function wrapBare(text) {
    if (!BARE.test(text) || /<\/?think(?:ing)?>/i.test(text)) return text;
    const rows = [...text.matchAll(/^[ \t　]*(?:\*\*)?【\s*(局势|因果|黑箱|活人|镜头)\s*】/gm)]; if (rows.map(m => m[1]).join() !== ROWS.join()) return text;
    const from = rows[4].index + rows[4][0].length, stop = /\n[ \t　]*(?:\n|(?=<[a-z_\u4e00-\u9fff]|\[[^[\]\n|｜]{1,12}[|｜]))/i.exec(text.slice(from)); if (!stop || !text.slice(from, from + stop.index).trim()) return text;
    return '<think>\n' + text.slice(0, from + stop.index).replace(/^\s*(?:【reply】\s*)?/, '') + '\n</think>\n\n' + text.slice(from + stop.index).trimStart();
  }
  function tidy(raw, skip = () => false) {
    if (typeof raw !== 'string' || !raw || raw.length > 96000 || !LOOSE.test(raw)) return raw;
    // 卡片自定义的成段标签可能嵌套按钮或模板。只操作排版副本中可识别的正文。
    if (skip('think') && /<\/?think(?:ing)?\b/i.test(raw)) return raw;
    if (/<\/?say\b/i.test(raw)) {
      if (skip('say') || /<[a-z][^<>]*["'][^<>]*<\/?say\b/i.test(raw)) return raw;
      for (const [block] of raw.matchAll(/<(pre|code|template|style|textarea|script)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi))
        if (/<\/?say\b/i.test(block)) return raw;
      // 只认能还原为姓名和性别的属性；其他属性可能是卡片的音色、动作、事件等。
      for (const [, attrs] of raw.matchAll(/<say\s+([^<>\r\n]*)>/gi)) {
        const rest = attrs.replace(/(?:^|[\s,，])(?:name|who|speaker|char|character|名字|姓名|角色|sex|gender|性别)\s*[=＝：:]\s*(?:"[^"]*"|'[^']*'|[“‘][^”’]*[”’]|[^\s"'“”‘’/／,，]+)/gi, ' ');
        if (/[=＝]/.test(rest)) return raw;
      }
    }
    raw = raw.replace(planPattern, '');
    // 代码块里的不动；写在代码块外的整页网页先换成占位，只整理其余段落，最后原样放回；认不全的整层不碰
    const norm = raw.replace(/\r\n?/g, '\n'), savedHtml = [], FENCED = /(\x60{3}[\s\S]*?(?:\x60{3}|$))/;
    const masked = norm.split(FENCED).map((s, i) => i % 2 ? s : s.replace(FOREIGN_BLOCK, (blk) => '\uE000HMHTML' + (savedHtml.push(blk) - 1) + '\uE001')).join('');
    const parts = masked.split(FENCED); if (parts.some((s, i) => !(i % 2) && FOREIGN.test(s))) return raw;
    if (savedHtml.length && !LOOSE.test(masked)) return raw;
    const restore = (str) => savedHtml.length ? str.replace(/\uE000HMHTML(\d+)\uE001/g, (_, k) => savedHtml[Number(k)]) : str;
    const no = { say: skip('say'), clock: skip('clock'), option: skip('option') || /<(?:select|datalist|optgroup)\b/i.test(masked) };
    let text = parts.map((s, i) => i % 2 ? s : s.replace(TAG, (m, end, name, attr) => {
      name = name.toLowerCase(); if (name === 'turn_note') name = 'think'; if (name.startsWith('speak')) { if (!end && !SEX[attr.replace(/[\/／]\s*$/, '').trim().split(/[\s,，"'=]+/).filter(Boolean).at(-1)?.toLowerCase()]) return m; name = 'say'; }
      if (no.say && name === 'say' || no.clock && name === 'clock' || no.option && name.startsWith('option')) return m;
      if (end) return '</' + name + '>'; if (name === 'say') { if (!/^[\s:：=＝]/.test(attr)) return m; const open = !/[\/／]\s*$/.test(attr), t = sayTag(attr.replace(/[\/／]\s*$/, '').replace(/^[\s:：=＝]+/, '')); return open ? t.replace(/\/>$/, '>') : t; }
      return name.startsWith('mind') ? m : '<' + name + '>';
    })).join('');

    // 思维链：只剩结尾的补上开头；里面提到的标签去掉尖括号，不然后面的时间栏、对白、选项会跟着一起乱掉
    let head = '', body = text; const shut = /<\/think(?:ing)?>/.exec(text), start = /<think(?:ing)?>/.exec(text);
    if (shut && (!start || start.index > shut.index)) {
      const was = text.slice(0, shut.index), rest = text.slice(shut.index + shut[0].length);
      if (!was.trim()) text = rest; else if (was.length < 24000 && (/【(?:局势|因果|黑箱|活人|镜头)】/.test(was) || rest.trim().length > 120 && !/<(?:clock|say|options)\b/.test(was))) text = '<think>\n' + text;
    }
    const o = /<think(?:ing)?>/.exec(text), z = o && /<\/think(?:ing)?>/.exec(text.slice(o.index + o[0].length));
    if (z) {
      const from = o.index + o[0].length, to = from + z.index; let inner = text.slice(from, to), out = text.slice(to + z[0].length), took = '';
      if (!no.clock && !/<clock>/.test(out)) inner = inner.replace(/<clock>([^<>]{3,300})<\/clock>/, (m, t) => { if (t.split(/[|｜\n]/).length < 3) return m; took = '\n' + m; return ''; });
      inner = rowNames(inner).replace(/<\/?([a-z_\u4e00-\u9fff][\w\u4e00-\u9fff-]*)[^<>\n]{0,120}>/gi, '$1').replace(/\*\*(【[^】\n]{1,6}】)\*\*/g, '$1');
      head = text.slice(0, from) + inner + '</think' + (o[0].length > 7 ? 'ing' : '') + '>' + took; body = out;
    } else body = text;

    const seg = body.split(/(\x60{3}[\s\S]*?(?:\x60{3}|$))/); body = seg.map((s, i) => {
      if (i % 2) return s;
      if (!no.clock) { if (!/<\/clock>/.test(s)) s = s.replace(/^([ \t]*<clock>[^<>\n]*(?:[|｜][^<>\n|｜]+){2,4})[ \t]*$/m, '$1</clock>'); s = s.replace(/(\*\*|__)?<clock>([^<>]{1,400}(?:<br\s*\/?>[^<>]{1,200}){0,4})<\/clock>(\*\*|__)?/g, (m, a, t) => CANON_CLOCK.test(t.trim()) && !/^\d{1,2}[:：]\d{2}[:：]\d/.test(t.trim()) ? '<clock>' + t.trim() + '</clock>' : '<clock>' + clockText(t) + '</clock>'); }
      if (!no.say && s.includes('<say ')) s = s.split('\n').map(sayLine).join('\n');
      if (!no.option && /<option/.test(s)) {
        s = s.replace(/<option>\s*((?:<option>[^<>]*<\/option>\s*){2,})<\/option>/, '<options>\n$1</options>');
        if (!/<\/?options>/.test(s)) s = s.replace(/(?:^|\n)[ \t]*((?:<option>[^<>\n]+<\/option>\s*){2,12})/, (m, t) => '\n<options>\n' + t.trimEnd() + '\n</options>\n');
        s = s.replace(/<options>([\s\S]*?)<\/options>/g, (m, t) => { const n = optionsBlock(t); return n ? '<options>' + n + '</options>' : m; });
        const last = s.lastIndexOf('<options>'); if (last >= 0 && !s.slice(last).includes('</options>') && i === seg.length - 1) { const t = s.slice(last + 9), n = /<(?!\/?option>)/.test(t) ? null : /^\s*(?:<option>[^<>]+(?:<\/option>)?\s*){2,12}$/.test(t) ? optionsBlock(t) ?? t.trimEnd() + '\n' : null; if (n) s = s.slice(0, last) + '<options>' + n + '</options>'; }
      }
      return s;
    }).join('');
    return restore(head + body);
  }
  // 哪些标签是角色卡、全局正则自己在用的
  function ownTags(live) {
    const ext = live?.extensionSettings, card = live?.characters?.[live.characterId], list = [...(Array.isArray(ext?.regex) ? ext.regex : []), ...(ext?.character_allowed_regex?.includes(card?.avatar) && card?.data?.extensions?.regex_scripts || [])].filter(r => r && !r.disabled && r.enabled !== false && !r.promptOnly).map(r => String(r.findRegex || ''));
    return tag => list.some(s => new RegExp('<[^>]{0,12}' + tag, 'i').test(s));
  }

  // 双语写作：外文底稿忘了收尾，后面整段中文会跟着一起被收起来。找到第一段中文正文，在它前面补上。
  // 一段中文都没有的，把开头的标签去掉，让人看得到写了什么
  function closeDraft(text) {
    const open = /<lang_draft(?:\s[^<>]*)?>/i.exec(text);
    if (!open || /<\/lang_draft\s*>/i.test(text)) return text;
    const from = open.index + open[0].length, rest = text.slice(from);
    let at = -1, pos = 0;
    for (const line of rest.split('\n')) {
      const s = line.trim(), han = (s.match(/[\u4e00-\u9fff]/g) || []).length, other = (s.match(/[\u3040-\u30ff\uac00-\ud7afA-Za-z\u00c0-\u017f]/g) || []).length;
      if (s && (/^<(?:clock|options|mind_log|mind|mind_veil|UpdateVariable|StatusPlaceHolderImpl|now_plot|story_body|game)\b/i.test(s) || han >= 6 && other < han * .12)) { at = pos; break; }
      pos += line.length + 1;
    }
    if (at < 0) return text.slice(0, open.index) + rest.trimStart();
    return rest.slice(0, at).trim() ? text.slice(0, from + at) + '</lang_draft>\n' + text.slice(from + at) : text.slice(0, open.index) + rest.slice(at);
  }

  // 只解开整个结构块外的一对纯文本围栏。真实代码、示例和卡片自己的 HTML 不动。
  function unwrap(s) {
    const match = /^\s*\x60{3}(?:txt|text|plain(?:text)?|md|markdown)?[ \t]*\r?\n([\s\S]+)\r?\n\x60{3}\s*$/i.exec(s);
    if (!match) return s;
    const inner = match[1].trim(), tag = /^<(now_plot|story_body|game|clock|options|action)>/i.exec(inner)?.[1];
    if (!tag || !inner.toLowerCase().endsWith('</'+tag.toLowerCase()+'>') ||
        unsafe.test(inner) || /<(?!\/?(?:now_plot|story_body|game|clock|options|option|action)>)/i.test(inner)) return s;
    return inner;
  }

  // 流结束后才处理没有收尾的选项/独白。只解开独立成段的普通文字，
  // 不把半截选项做成可发送的操作。其他块、代码和思考内容不参与推断。
  function tailProse(story) {
    const tags = [...story.matchAll(/<(\/?)(options|mind_log)>/gi)];
    const open = tags.at(-1);
    if (!open || open[1]) return story;
    const pos = open.index + open[0].length;
    const text = story.slice(pos);
    if (!text.includes('\n')) return story;
    const options = open[2].toLowerCase() === 'options';
    let previous = '', gap = false;
    for (const match of text.matchAll(/[^\n]*\n|[^\n]+$/g)) {
      const line = match[0].trim();
      if (!line) { if (previous) gap = true; continue; }
      if (previous && !/[<>{}]/.test(line) && !/^(?:[-*•·]|[\dA-F一二三四五六七八九十]+[.、)）:：]|[^\n:：]{1,16}[：:])/.test(line) &&
          (/[。！？!?…][」』”’"]?$/.test(line) || gap && line.length >= 16)) {
        const block = text.slice(0,match.index).trimEnd();
        const rest = text.slice(match.index);
        if (/[<>]/.test(rest)) return story;
        if (options && /^(?:\s*<option>[^<>]{1,1024}<\/option>){1,12}$/i.test(block))
          return story.slice(0,pos) + block + '</options>\n' + rest;
        if (/[<>]/.test(block)) return story;
        // 整段已看起来像一组选项或独白时，保留在原文查看入口。
        if (!gap && options && /^(?:[-*•·]|[\dA-F一二三四五六七八九十]+[.、)）:：])/.test(previous)) return story;
        return story.slice(0,open.index) + '\n' + rest;
      }
      if (/<(?!\/?option>)/i.test(line)) return story;
      previous = line;
      gap = false;
    }
    return story;
  }

  function repair(raw, wrap = false) {
    if (typeof raw !== 'string' || !raw || raw.length > 96000 || !marker.test(raw)) return raw;
    let text = closeDraft(unwrap(raw));
    const split = splitTrueTail(text);
    const cardTail = split.tail;
    text = split.head;
    if (unsafe.test(text)) return raw;
    let prefix = '';
    const start = head.exec(text);
    if (start) {
      const rest = text.slice(start[0].length);
      const close = /<\/(?:think|thinking)>/i.exec(rest);
      if (close) {
        if (close[0].toLowerCase() !== '</'+start[2].toLowerCase()+'>') return raw;
        const end = start[0].length + close.index + close[0].length;
        prefix = text.slice(0,end); text = text.slice(end);
      } else {
        // 仅以独立行、成对的正文标记或四字段时间为界。无可靠锚点时留给原文查看。
        const m = /^[ \t]*(?:<(now_plot|story_body|game|content|maintext)>|<(clock|scene_time)>[^<>\r\n|｜]+(?:[|｜][^<>\r\n|｜]+){3}<\/\2>|<lang_draft(?:\s[^<>]*)?>)/im.exec(rest);
        if (!m?.index || m.index>24000 || /<\/?(?:think|thinking|clock|scene_time|now_plot|story_body|game|content|maintext)>/i.test(rest.slice(0,m.index))) return raw;
        const boundary = m.index, after = rest.slice(boundary+m[0].length);
        if (!after.trim() || !/lang_draft/i.test(m[0]) && /<(?:clock|scene_time)>/i.test(after)) return raw;
        if (m[1]) {
          const end = /<\/(now_plot|story_body|game|content|maintext)>/i.exec(after);
          if (!end || end[1].toLowerCase()!==m[1].toLowerCase() || !after.slice(0,end.index).trim() ||
              /<(now_plot|story_body|game|content|maintext)>/i.test(after) ||
              !/^\s*(?:$|<(?:action|options|mind(?:_veil|_log)?|UpdateVariable|StatusPlaceHolderImpl|StatusBar|lust_panel|events|update|summary|status)(?=[\s/>]))/i.test(after.slice(end.index+end[0].length))) return raw;
        }
        prefix = start[0]+rest.slice(0,boundary)+'</'+start[2]+'>\n';
        text = rest.slice(boundary);
      }
    }
    if (/<\/?think(?:ing)?>/i.test(text)) return raw;
    const draft = /^\s*<lang_draft(?:\s[^<>]*)?>[\s\S]*?<\/lang_draft\s*>\s*/i.exec(text);
    if (draft) { prefix += draft[0]; text = text.slice(draft[0].length); }
    // 尾部资料已在开头经 splitTrueTail 确认无后续正文并整段保留，不进入变量、状态栏和摘要内部做替换。
    const tail = cardTail;
    if (/<\/(?:options|action|now_plot|story_body|game)>/i.test(tail)) return raw;
    let story = tailProse(text);
    const first = /^(\s*)(<clock>[^\r\n<]{1,520})(?=\r?\n)/i.exec(story);
    if (first && clock.test(first[2]) && !/<\/clock>/i.test(story) && story.slice(first[0].length).trim())
      story = first[0]+'</clock>'+story.slice(first[0].length);

    const frames = [...story.matchAll(/<(\/?)(now_plot|game|story_body)>/gi)];
    const actions = [...story.matchAll(/<(\/?)(options|action)>/gi)];
    const lead = /^(\s*(?:<(clock|scene_time)>[^<>\r\n]{1,520}<\/\2>\s*)?)/i.exec(story)[0];
    const opt = actions[0];
    if (opt && !opt[1] && opt.index > 0 && actions.length === 1 && opt[2].toLowerCase()==='options') {
      const rest = story.slice(opt.index+opt[0].length);
      if (/^(?:\s*<option>[^<>]{1,1024}<\/option>){1,12}\s*$/i.test(rest))
        story = story.trimEnd()+'\n</options>'+story.slice(story.trimEnd().length);
    }
    // 如果卡片声明了 now_plot，时间栏和行动块同时给出边界时也能恢复整对缺失的外框。
    if (!frames.length && wrap && /<scene_time>/i.test(lead) && actions.length===2 &&
        !opt[1] && actions[1][1] && opt[2].toLowerCase()==='action' && actions[1][2].toLowerCase()==='action' &&
        !story.slice(actions[1].index+actions[1][0].length).trim()) {
      const body = story.slice(lead.length,opt.index);
      if (body.trim() && !/[<>]/.test(body))
        story = lead+'<now_plot>\n'+body.trim()+'\n</now_plot>\n'+story.slice(opt.index);
    } else if (frames.length && frames.length<=2) {
      const [open,close] = frames;
      const tag = open[2];
      const end = opt && !opt[1] ? opt.index : story.length;
      if (!open[1] && open.index===lead.length && open.index+open[0].length < end &&
          (!close || (close[1] && close[2].toLowerCase()===tag.toLowerCase() &&
            (opt?.[2].toLowerCase()==='options' || (wrap && tag.toLowerCase()==='now_plot')) &&
            close.index > end && !story.slice(close.index+close[0].length).trim() &&
            actions.length===2 && actions[1][1] && actions[1][2].toLowerCase()===opt[2].toLowerCase() &&
            !story.slice(actions[1].index+actions[1][0].length,close.index).trim()))) {
        const suffix = close ? story.slice(end,close.index)+story.slice(close.index+close[0].length) : story.slice(end);
        if (story.slice(open.index+open[0].length,end).trim())
          story = story.slice(0,end)+'</'+tag+'>'+(suffix || tail ? '\n':'')+suffix;
      } else if (frames.length===1 && open[1] && open.index>lead.length &&
          (wrap && tag.toLowerCase()==='now_plot' || lead.trim()) && !/[<>]/.test(story.slice(lead.length,open.index)))
        story = lead+'<'+tag+'>\n'+story.slice(lead.length);
    }
    return prefix+story+tail;
  }

  // 没有明确分隔时不推测哪一段是正文。只有原本整段被折叠时才给出手动查看入口。
  function offerOriginal(id, msg, text, enabled, tail) {
    queueMicrotask(()=>{
      const same = () => !runtimeDisposed && enabled() && adapter.getST()?.chat?.[id]===msg && msg.mes===text;
      if (!same()) return;
      const root = D.querySelector('#chat .mes[mesid="'+id+'"] .mes_text');
      const box = tail ? root : root?.querySelector('.custom-hm-slate-live');
      if (!box || root.querySelector('[data-hm-original]') || root.querySelector('.edit_textarea')) return;
      const fold = D.createElement('details'), label = D.createElement('summary'), body = D.createElement('div');
      owned.add(fold);
      fold.dataset.hmOriginal='1';
      label.textContent=tail ? '末尾标签未闭合 · 查看原文' : '正文边界不明 · 展开核对原文';
      body.style.whiteSpace='pre-wrap';
      fold.append(label,body);
      fold.addEventListener('toggle',()=>{ body.textContent=fold.open && same() ? tail || text : ''; });
      if (tail) root.appendChild(fold);
      else box.after(fold);
    });
  }

  // 思维链忘了收尾：五栏写到最后一栏之后，遇到卡片自己的成对标签、[对白|…] 这样的行，或者空一行又起的正文，就在那里收住。
  // 只在写完以后、画出来时补这一下。认不准的不补，仍旧留给「展开核对原文」
  function closeThink(text) {
    const open = head.exec(text); if (!open || /<\/think(?:ing)?>/i.test(text)) return text;
    const rest = text.slice(open[0].length), rows = [...rest.matchAll(/【\s*(局势|因果|黑箱|活人|镜头)\s*】/g)]; if (new Set(rows.map(m => m[1])).size < 3) return text;
    const last = rows.at(-1), from = last.index + last[0].length, tail = rest.slice(from), full = last[1] === '镜头'; if (rest.slice(0, from).includes('\x60\x60\x60')) return text;
    for (const m of tail.matchAll(/\n([ \t]*\n\s*)?(?=[ \t]*(\S[^\n]*))/g)) {
      const line = m[2].trim(), tag = /^<([a-z_\u4e00-\u9fff][\w\u4e00-\u9fff-]{0,40})(?:\s[^<>]*)?>/i.exec(line)?.[1], at = from + m.index;
      if (!tail.slice(0, m.index).trim()) continue;
      if (tag && tail.slice(m.index).toLowerCase().includes('</' + tag.toLowerCase() + '>') || /^\[[^[\]|｜]{1,12}[|｜]/.test(line) || full && m[1] && tail.slice(m.index).trim().length >= 20) return open[0] + rest.slice(0, at) + '\n</' + open[2] + '>\n' + rest.slice(at).replace(/^\n+/, '');
    }
    return text;
  }

  // 角色卡将标签替换成整页 HTML 时，代码围栏有时紧贴前后的正文。
  // 酒馆会把结束围栏认作新开头，把后续对白全部包成代码。只处理显示副本中的页边界。
  function alignCardPages(text, meta, live) {
    if (meta?.isUser || meta?.isSystem || meta?.isReasoning || typeof text !== 'string' ||
        !/\x60{3}html[ \t]*\r?\n/i.test(text)) return text;
    const card = live?.characters?.[live.characterId];
    const msg = live?.chat?.[Number(meta?.messageId)];
    if (!msg || msg.is_user || msg.is_system || !card ||
        !live.extensionSettings?.character_allowed_regex?.includes(card.avatar)) return text;
    const rules = card.data?.extensions?.regex_scripts;
    const opening = /^\s*\x60{3}html[ \t]*\r?\n\s*(?:<!doctype html>\s*)?<html\b/i;
    const closing = /<\/html>\s*\x60{3}\s*$/i;
    if (!Array.isArray(rules) || !rules.some(r => r && !r.disabled && r.enabled !== false &&
        r.markdownOnly && r.placement?.includes(2) && opening.test(r.replaceString) && closing.test(r.replaceString))) return text;
    // 原文自带的代码示例、已有正确换行的网页、未完成的网页都保持原样。
    if (/\x60{3}html\b/i.test(msg.mes || '')) return text;
    const edge = /\x60{3}html[ \t]*\r?\n\s*(?:<!doctype html>\s*)?<html\b|<\/html>\s*\x60{3}/gi;
    let start = -1, pos = 0, result = '', m;
    while ((m = edge.exec(text))) {
      if (m[0][0] !== '<') { start = m.index; continue; }
      if (start < 0) continue;
      const end = edge.lastIndex;
      if (start > pos && !/[\r\n]/.test(text[start-1])) {
        result += text.slice(pos,start) + '\n\n';
        pos = start;
      }
      if (end < text.length && !/[\r\n]/.test(text[end])) {
        result += text.slice(pos,end) + '\n\n';
        pos = end;
      }
      start = -1;
    }
    return pos ? result + text.slice(pos) : text;
  }

  function install(ctx, enabled) {
    const fmt = ctx?.messageFormatter, stage = fmt?.stage?.BEFORE_REGEX;
    if (!stage || typeof fmt.addHook !== 'function') return false;
    // ST 1.19 只提供 addHook。父页面仅登记一次，卸载时释放当前实例的处理函数。
    const key = Symbol.for('hemini.display.beforeRegex.v1');
    let slot = W[key];
    if (slot?.formatter !== fmt) {
      const bridge = { formatter:fmt, current:null };
      fmt.addHook((text, meta) => bridge.current?.(text,meta) ?? text, {stage});
      W[key] = slot = bridge;
    }
    function display(raw, meta = {}) {
      let text = raw;
      if (!enabled() || runtimeDisposed || meta.isReasoning || meta.isSystem || meta.isUser ||
          typeof text !== 'string' || text.length>96000 ||
          !marker.test(text) && !LOOSE.test(text) && !BARE.test(text) && !text.includes('弱副词拐杖')) return text;
      const live = adapter.getST(), id = Number(meta.messageId), msg = live?.chat?.[id], sp = live?.streamingProcessor;
      if (!Number.isInteger(id) || id<1 || !msg || msg.is_user || msg.is_system || live?.mainApi!=='openai') return text;
      const streaming = sp && (sp.messageId===id || sp.messageId===-1) && !sp.isFinished;
      if (streaming && planPartial.test(text)) return '<think>';
      if (streaming && !text.includes('弱副词拐杖')) return text;
      const prompts = live.chatCompletionSettings?.prompts;
      if (!Array.isArray(prompts) || !CORE_SIGNATURE_IDS.every(k=>prompts.some(p=>p?.identifier===k))) return text;
      const card = live.characters?.[live.characterId], ext = live.extensionSettings;
      if (ext?.disabledExtensions?.includes('regex') ||
          !ext?.preset_allowed_regex?.openai?.includes(live.chatCompletionSettings.preset_settings_openai)) return text;
      if (msg.mes === raw && !msg.extra?.display_text && msg.extra?.type !== 'narrator')
        text = heminiChecklistCopy(text, live.chatCompletionSettings);
      if (streaming) return text;
      try { text = tidy(text, ownTags(live)); } catch (err) { console.warn('Hemini 显示整理', err); text = raw; }
      text = closeThink(wrapBare(text));
      if (msg.mes !== raw || msg.extra?.display_text || msg.extra?.tool_invocations || msg.extra?.media?.length || !marker.test(text)) return text;
      const scripts = ext.character_allowed_regex?.includes(card?.avatar) && card?.data?.extensions?.regex_scripts;
      const wrap = Array.isArray(scripts) && scripts.some(r=>r?.markdownOnly && !r.disabled && r.enabled!==false &&
        Array.isArray(r.placement) && r.placement.includes(2) && typeof r.findRegex==='string' && r.findRegex.includes('<now_plot>'));
      const result = repair(text, wrap);
      if (!unsafe.test(text)) {
        const last = [...text.matchAll(/<(\/?)(options|mind_log|think|thinking)>/gi)].at(-1);
        if (last && !last[1] && /^(options|mind_log)$/i.test(last[2]) &&
            !/<\/(?:options|mind_log)>/i.test(result.slice(last.index))) {
          const suffix = text.slice(last.index + last[0].length).trim();
          if (suffix && !/<(?!\/?option>)/i.test(suffix)) offerOriginal(id,msg,raw,enabled,suffix);
        }
      }
      if (result===text && head.test(text) && !/<\/think(?:ing)?>/i.test(text) && !unsafe.test(text)) {
        // 把首个换行只找一次，避免连续空行时反复扫描剩余全文。
        const line = text.indexOf('\n');
        if (line>=0 && /\S/.test(text.slice(line+1))) offerOriginal(id,msg,raw,enabled);
      }
      return result;
    }
    if (fmt.stage.AFTER_REGEX && !slot.afterInstalled) {
      const bridge = slot;
      fmt.addHook((text, meta) => bridge.after?.(text,meta) ?? text, {stage:fmt.stage.AFTER_REGEX});
      slot.afterInstalled = true;
    }
    function after(text, meta) {
      if (runtimeDisposed || !enabled() || typeof text !== 'string' || !text.includes('\x60\x60\x60')) return text;
      return alignCardPages(text, meta, adapter.getST());
    }
    slot.after = after;
    slot.current = display;
    cleanupFns.push(()=>{
      if (slot.current===display) slot.current=null;
      if (slot.after===after) slot.after=null;
      D.querySelectorAll('#chat [data-hm-original]').forEach(el=>{ if (owned.has(el)) el.remove(); });
    });
    return true;
  }
  // 发包副本仅接受已有边界的缺尾，不解开代码围栏、不调整排版、不凭空补出正文。
  function boundaries(raw) {
    if (typeof raw!=='string' || raw.length>96000) return raw;
    const thought=head.test(raw) && !/<\/think(?:ing)?>/i.test(raw);
    const options=/<\/option>\s*$/i.test(raw) && /<options>/i.test(raw);
    if ((!thought && !options) || unsafe.test(raw)) return raw;
    const fixed=repair(raw);
    if (fixed===raw) return raw;
    let before=fixed;
    if (thought) before=before.replace(/<\/think(?:ing)?>\n/i,'');
    if (options) before=before.replace(/<\/options>(?=\s*$)/i,'').trimEnd();
    return before===raw.trimEnd() || before===raw ? fixed : raw;
  }
  // 选项面板读的是原文，也要照同样的写法认
  const view = raw => { try { return tidy(raw, ownTags(adapter.getST())); } catch { return raw; } };
  return { repair, boundaries, install, tidy, view, planPattern };
})();
