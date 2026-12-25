// 把新画面对到旧画面上：只动变了的地方。过渡动画、键盘焦点、滚动位置和正在输入的字都留得住。
const heminiMorph = (() => {
  const keyOf = n => n.nodeType !== 1 ? '' :
    n.getAttribute('data-key') || n.getAttribute('data-setting') || n.getAttribute('data-act') || '';
  const kind = n => n.nodeType === 1 ? n.nodeName + '.' + (n.classList[0] || '') : String(n.nodeType);
  function update(a, b) {
    if (a.nodeType !== 1) {
      if (a.data !== b.data) a.data = b.data;
      return;
    }
    for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
    for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
    // 样稿里的选项和底栏自带一层独立的结构，内容由它们自己更新。
    if (a.hasAttribute('data-island')) return;
    walk(a, b);
    if (a.nodeName === 'INPUT') {
      const typing = a.getRootNode().activeElement === a && a.type !== 'range';
      const value = b.getAttribute('value') ?? '';
      if (!typing && a.value !== value) a.value = value;
    } else if (a.nodeName === 'SELECT') {
      const chosen = [...a.options].find(o => o.hasAttribute('selected'));
      if (chosen && a.value !== chosen.value) a.value = chosen.value;
    }
  }
  function walk(live, next) {
    const keyed = new Map();
    for (const n of live.childNodes) {
      const k = keyOf(n);
      if (k && !keyed.has(k)) keyed.set(k, n);
    }
    let at = live.firstChild;
    for (const n of [...next.childNodes]) {
      const k = keyOf(n);
      let hit = null;
      if (k) {
        const old = keyed.get(k);
        if (old && kind(old) === kind(n)) { hit = old; keyed.delete(k); }
      } else if (at && !keyOf(at) && kind(at) === kind(n)) hit = at;
      if (!hit) { live.insertBefore(n, at); continue; }
      if (hit === at) at = at.nextSibling;
      else live.insertBefore(hit, at);
      update(hit, n);
    }
    while (at) { const gone = at; at = at.nextSibling; gone.remove(); }
  }
  return (live, html) => {
    const t = D.createElement('template');
    t.innerHTML = html;
    walk(live, t.content);
  };
})();
