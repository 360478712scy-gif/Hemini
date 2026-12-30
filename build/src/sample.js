// 样稿：一条跟着设置当场变化的示范回复。面板右页和新手引导共用。
// 时间栏、思维链、心声的结构由构建时用真正的显示正则跑出来，样式也是聊天里那一份，所以看到的就是聊天里的样子。
const SAMPLE_TEXT = /* @sample-text */{};
const SAMPLE_PARTS = /* @sample-parts */{};
const SAMPLE_CSS = /* @sample-css */"";
// 每个设置管样稿里的哪一处。悬停设置时那一处亮起来，点样稿时反过来找到设置。
const SAMPLE_LINKS = {
  schemes: '', agency: 'agency', pace: 'tail', pov: 'you', dual: 'dual', echo: 'echo user',
  style: 'prose', words: '', dialogue: 'talk', bilingual: 'draft open', draftShow: 'draft', natural: 'natural', persona: 'persona', rx014: 'prose', faces: 'persona talk', faceList: 'persona talk', bodyFont: 'prose', bodyLine: 'prose',
  clock: 'clock', rx016: 'clock', slate: 'slate', slateShow: 'slate', rx005: 'slate', rx015: 'slate', rx013: 'clock slate mind',
  mind: 'mind', rx017: 'mind', rx009: 'mind', rx010: 'mind', rx011: 'mind', options: 'options', rx003: 'options',
  intimate: 'bar', intBdsm: 'bar', intPref: 'bar', bar: 'bar', manual: 'bar',
};
const SAMPLE_HOME = {
  user: ['write', 'echo'], echo: ['write', 'echo'], agency: ['write', 'agency'], tail: ['write', 'pace'], 
  dual: ['write', 'dual'], draft: ['write', 'bilingual'], open: ['write', 'style'], talk: ['write', 'dialogue'], natural: ['write', 'natural'], persona: ['write', 'persona'],
  clock: ['reader', 'clock'], slate: ['reader', 'slate'], mind: ['reader', 'mind'], options: ['reader', 'options'], bar: ['write', 'intimate'],
};

function createSample(mount, port) {
  const T = SAMPLE_TEXT;
  const PACE = { hemini_pace_very_slow: 'very_slow', hemini_pace_slow: 'slow', hemini_pace_normal: 'normal', hemini_pace_fast: 'fast' };
  const before = new Map();
  let last = null, lit = '', timer = 0, unfolded = null;
  mount.classList.add('sample');
  // 样稿里的思维链可以点开看，换设置时不会自己合上。
  mount.addEventListener('click', e => { if (e.target.closest?.('.hm-sl-sum')) unfolded = !e.target.closest('details').open; });

  function you(s) {
    if (s.pov === 'first') return '我';
    if (s.pov !== 'third' && s.pov !== 'director') return '你';
    return s.name;
  }
  function say(text, s) {
    const me = '<span class="you">' + esc(you(s)) + '</span>';
    // 段首的 <say 名字 性别> 换成头像和名字，和聊天里一样；关掉「人物头像」就只剩正文
    const mark = /^<say (\S+) (\S+)>/.exec(text), who = mark && (mark[1] === '@' ? s.name : mark[1]), face = mark && s.rx.faces ? '<span class="hm-face custom-hm-face" data-who="' + esc(who) + '" data-sex="' + mark[2] + '"></span><b class="hm-name"' + (mark[1] === '@' ? ' data-me' : '') + '>' + esc(who) + '</b>' : '';
    return face + esc(mark ? text.slice(mark[0].length) : text).replace(/“[^”]*”/g, q => '<q>' + q + '</q>').replaceAll('@', me);
  }
  const lines = (part, text, s, note = '') => text.split('\n').map((line, i) =>
    '<p data-key="' + part + i + '" data-part="' + part + '"' + (note && !i ? ' data-note="' + esc(note) + '"' : '') + '>' + say(line, s) + '</p>').join('');
  const wrap = (part, html, on = true) => '<div class="s-part" data-key="' + part + '" data-part="' + part + '"' + (on ? '' : ' data-ghost') + '>' + html + '</div>';
  const plain = (part, text, on) => wrap(part, '<p class="s-raw">' + esc(text) + '</p>', on);
  const fill = (html, ...values) => values.reduce((out, value, i) => out.replaceAll('@@' + (i + 1) + '@@', esc(value)), html);

  function body(s) {
    const t = T.styles[s.style] || T.styles.style_1_bright_shuangwen;
    const tail = PACE[s.pace] || PACE.hemini_pace_normal;
    const out = [];
    if ((s.slate && s.slateShow !== 'hide') || s.all) {
      const gear = [s.agencyName, s.paceName].filter(Boolean).join(' / ');
      const rows = Object.values(T.slate);
      rows[0] += gear ? '按「' + gear + '」写。' : '';
      const html = fill(s.rx.columns ? SAMPLE_PARTS.slate : SAMPLE_PARTS.slateFlat, ...rows);
      out.push(s.rx.slate ? wrap('slate', unfolded ?? s.all ? html.replace('<details class', '<details open class') : html, s.slate)
        : plain('slate', Object.keys(T.slate).map((k, i) => '【' + k + '】' + rows[i]).join(' '), s.slate));
    }
    // 双语写作：先是外文底稿（折叠或展开时才看得见），正文开头换成从它改写来的那一段
    if (s.clock || s.all) out.push(s.rx.clock ? wrap('clock', SAMPLE_PARTS.clock, s.clock) : plain('clock', T.clock, s.clock));
    const other = T.lang?.[s.lang];
    if (other && s.draftShow !== 'hide') { const html = fill(SAMPLE_PARTS.draft, other.draft).replace('data-k="en"', 'data-k="' + s.lang + '"'); out.push(wrap('draft', s.draftShow === 'open' ? html.replace('<details class', '<details open class') : html)); }
    if (s.echo) out.push(lines('echo', t.echo, s));
    out.push(lines('open', other ? other.open : t.open, s, other ? '由底稿改写' : ''));
    out.push(lines('persona', t.persona[s.persona ? 0 : 1], s));
    const beside = s.mind === 'inline' || s.mind === 'veil', ghost = s.all && s.mind === 'off';
    if (beside || ghost) out.push(wrap('mind', fill(SAMPLE_PARTS[ghost ? 'inline' : s.mind], T.who, t.mind), !ghost));
    out.push(lines('talk', t.talk[s.dialogue ? 0 : 1], s));
    if (s.pov !== 'director' && s.agency !== 'hemini_agency_strict')
      out.push(lines('agency', s.agency === 'hemini_agency_full' ? t.full : t.semi, s, '模型代写内容'));
    out.push(lines('natural', t.natural[s.natural ? 0 : 1], s));
    if (s.dual) out.push(lines('dual', t.dual, s, '双视角内容'));
    out.push(lines('tail', t.tail[tail], s));
    if (s.mind === 'end') out.push(wrap('mind', fill(SAMPLE_PARTS.end, T.who, t.mind, T.aside, t.aside)));
    out.push('<div class="s-state" data-key="state" data-part="state"><small>角色卡状态栏</small>' + T.status.map(x => '<span>' + esc(x) + '</span>').join('') + '</div>');
    if (s.options || s.all) out.push(wrap('options', s.rx.options ? '<div class="s-options" data-island="options"></div>' :
      '<p class="s-raw">' + T.options.map(esc).join('<br>') + '</p>', s.options));
    return out.join('');
  }

  function islands(s) {
    const deck = mount.querySelector('[data-island=options]');
    deck?.classList.toggle('light-ink', !!mount.getRootNode().host?.classList.contains('light-ink'));
    if (deck && !deck.shadowRoot) {
      const root = deck.attachShadow({ mode: 'open' });
      root.innerHTML = OPTIONS_HTML;
      root.querySelector('.list').innerHTML = T.options.map((text, i) =>
        '<li><button type="button" class="opt" tabindex="-1"><span class="no">' + (i + 1) + '</span><span class="body"><span class="kind" data-lv="' + (i + 1) + '">' +
        ['稳妥', '博弈', '大胆'][i] + '</span><span class="text wrap">' + esc(text) + '</span></span><span class="go"></span></button></li>').join('');
      for (const b of root.querySelectorAll('button')) b.tabIndex = -1;
      root.querySelector('.mode')?.setAttribute('aria-checked', 'true');
    }
    const bar = mount.querySelector('[data-island=bar]');
    if (!bar) return;
    if (!bar.shadowRoot) bar.attachShadow({ mode: 'open' }).innerHTML = '<style>' + QUICKBAR_CSS + '</style><div id="qb-wrap"></div>';
    bar.classList.toggle('light-ink', !!mount.getRootNode().host?.classList.contains('light-ink'));
    const html = quickBarMarkup({ level: s.level, bdsm: s.bdsm, canWrite: true }, { ...port.badge(), issue: '', leakCount: 0, busy: false }, true);
    const box = bar.shadowRoot.getElementById('qb-wrap');
    if (box.innerHTML !== html) box.innerHTML = html;
    for (const b of box.querySelectorAll('button')) b.tabIndex = -1;
  }

  const pieces = () => [...mount.querySelectorAll('[data-key]')];
  const place = () => new Map(pieces().map(el => [el.dataset.key, el.getBoundingClientRect().top]));

  function draw(s, { quiet = false } = {}) {
    last = s;
    if (s.customStyle) {
      heminiMorph(mount, '<p data-key="style-source" class="style-source">'+esc(s.customStyle.text)+'</p>');
      return;
    }
    const html = body(s);
    const first = quiet ? null : place();
    const scroller = port.scroller?.();
    const top = scroller?.scrollTop || 0;
    heminiMorph(mount,
      '<div class="s-user" data-key="user" data-part="user"><b>' + esc(s.pov === 'director' ? '导演指示' : s.name) + '</b><p>' + say(s.pov === 'director' && T.director || T.user, { ...s, pov: 'first' }) + '</p></div>' +
      '<div class="s-msg" data-key="msg"><div class="s-who"><i aria-hidden="true">' + esc(T.card.slice(0, 1)) + '</i><b>' + esc(T.card) + '</b><small>示例</small></div>' +
      '<div class="s-text" is_user="false" is_system="false"><div class="mes_text' + (s.rx.prose ? '' : ' as-is') + '" data-key="text">' + html + '</div></div>' +
      '<div class="s-part" data-key="bar" data-part="bar"><div class="s-bar" data-island="bar"></div></div></div>');
    if (!s.rx.styles) mount.dataset.bare = ''; else delete mount.dataset.bare;
    islands(s);
    paint();
    const fresh = [];
    for (const el of pieces()) {
      const k = el.dataset.key;
      if (k === 'msg' || k === 'text') continue;
      const now = k === 'bar' ? s.level + '/' + s.bdsm : el.innerHTML;
      if (before.size && before.get(k) !== now) fresh.push(el);
      before.set(k, now);
    }
    for (const k of [...before.keys()]) if (!mount.querySelector('[data-key="' + k + '"]')) before.delete(k);
    if (quiet || !fresh.length) return;
    if (scroller) scroller.scrollTop = top;
    const calm = W.matchMedia?.('(prefers-reduced-motion: reduce)').matches || D.body?.classList.contains('reduced-motion');
    const moved = place();
    if (!calm) for (const el of pieces()) {
      const was = first.get(el.dataset.key), is = moved.get(el.dataset.key), dy = was - is;
      if (el.dataset.key === 'msg' || el.dataset.key === 'text') continue;
      if (was != null && Math.abs(dy) > 1) el.animate([{ transform: 'translateY(' + dy + 'px)' }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.22,1,.36,1)' });
    }
    for (const el of fresh) {
      el.removeAttribute('data-fresh');
      void el.offsetWidth;
      el.setAttribute('data-fresh', '');
    }
    W.clearTimeout(timer);
    timer = W.setTimeout(() => { for (const el of mount.querySelectorAll('[data-fresh]')) el.removeAttribute('data-fresh'); }, 1700);
    // 有些改动的地方这一页根本不显示（比如思维链），带过去就会滚回开头；优先带到正被点亮的那一处
    const seen = fresh.filter(x => x.offsetHeight), on = seen.filter(x => x.hasAttribute('data-lit'));
    reveal(on.length ? on : seen, calm);
  }
  // 变了的地方不在眼前，就把它带到眼前。
  function reveal(list, calm = false) {
    const scroller = port.scroller?.();
    if (!scroller || !list.length) return;
    const view = scroller.getBoundingClientRect(), a = list[0].getBoundingClientRect(), z = list.at(-1).getBoundingClientRect();
    if (a.top >= view.top + 6 && Math.min(z.bottom, a.top + view.height - 60) <= view.bottom - 60) return;
    const room = Math.max(24, (view.height - Math.min(view.height, z.bottom - a.top)) / 2.4);
    scroller.scrollTo({ top: scroller.scrollTop + a.top - view.top - room, behavior: calm ? 'instant' : 'smooth' });
  }
  function paint() {
    const names = lit ? lit.split(' ') : [];
    mount.toggleAttribute('data-dim', names.some(n => n === 'you' || n === 'prose' || mount.querySelector('[data-part="' + n + '"]')));
    for (const el of mount.querySelectorAll('[data-part]'))
      el.toggleAttribute('data-lit', names.includes(el.dataset.part) || (names.includes('prose') && el.nodeName === 'P') || (names.includes('you') && !!el.querySelector('.you')));
    mount.toggleAttribute('data-you', names.includes('you'));
  }
  // 设置那边指着谁，样稿这边就亮谁。
  function light(parts = '', scroll = false) {
    if (lit === parts) return;
    lit = parts;
    paint();
    if (scroll && lit) reveal([...mount.querySelectorAll('[data-lit]')].filter(x => x.offsetHeight).slice(0, 3));
  }
  // 引导第一站：给每样东西编上号，和左边一一对上。
  function number(on) {
    mount.toggleAttribute('data-count', !!on);
  }
  return { el: mount, draw, light, reveal, number, get state() { return last; }, stop: () => W.clearTimeout(timer) };
}
