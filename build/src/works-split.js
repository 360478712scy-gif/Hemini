import { heminiAssets } from './work-assets.js';
// 一件作品里到底装了哪几样东西。后台审核（src/judge/split.js）和面板安装（面板 src/works-split.js）用的是同一份文件，一字不差：
// 审核看过的，就是装上去的。规矩只有一条：认不出来的写法一律不收，不猜。test/run.mjs 会核对两边。
export const heminiSplit = (() => {
  const KINDS = ['text', 'css', 'regex', 'world', 'script', 'kit', ...heminiAssets.extra], isMap = v => !!v && typeof v === 'object' && !Array.isArray(v), str = v => typeof v === 'string' ? v : '', num = (v, d) => typeof v === 'number' && Number.isFinite(v) ? v : d, own = (o, k) => isMap(o) && Object.hasOwn(o, k) ? o[k] : undefined;
  // 酒馆助手运行前会剥掉脚本外面的 ```。这里先剥好，看的和跑的才是同一段
  const bare = s => s.match(/^\s*```[^\n]*\n([\s\S]*)\n```\s*$/)?.[1] ?? s;
  const read = s => { try { return JSON.parse(s); } catch { return undefined; } };

  // 组合包拆成一样一样；别的类型就是它自己这一样。拆不出来返回 null
  function pieces(kind, content, name = '') {
    if (typeof content !== 'string' || !content.trim()) return null; if (kind !== 'pack') return KINDS.includes(kind) ? [{ kind, name: str(name), content, i: 0 }] : null;
    const v = read(content), l = own(v, 'items'); if (!Array.isArray(l) || !l.length) return null; const out = [];
    for (const [i, x] of l.entries()) { const k = own(x, 'kind'), c = own(x, 'content'); if (!KINDS.includes(k) || typeof c !== 'string' || !c.trim()) return null; out.push({ kind: k, name: (str(own(x, 'name')) || str(name)).slice(0, 40), content: c, i }); } return out;
  }
  // 脚本：一段代码，或者酒馆助手导出的脚本文件（一个脚本、一个文件夹、几样放在一起）
  function scripts(content) {
    if (typeof content !== 'string' || !content.trim()) return null; const v = /^\s*[[{]/.test(content) ? read(content) : undefined; if (v === undefined) return [{ name: '', content: bare(content), button: { enabled: true, buttons: [] }, data: {} }];
    const out = []; let odd = false; const dig = (a, deep) => {
      if (odd || deep > 8 || out.length > 80) { odd = true; return; } if (Array.isArray(a)) { for (const x of a) dig(x, deep + 1); return; } if (!isMap(a)) { odd = true; return; }
      const c = own(a, 'content'), s = own(a, 'scripts'), w = own(a, 'value');
      if (typeof c === 'string') { const b = own(a, 'button'), l = own(b, 'buttons') ?? own(a, 'buttons'), d = own(a, 'data'); out.push({ name: str(own(a, 'name')).slice(0, 60), content: bare(c), button: { enabled: own(b, 'enabled') !== false, buttons: (Array.isArray(l) ? l : []).filter(isMap).slice(0, 40).map(x => ({ name: str(own(x, 'name')).slice(0, 40), visible: own(x, 'visible') !== false })) }, data: isMap(d) ? d : {} }); }
      else if (Array.isArray(s)) dig(s, deep + 1); else if (w && typeof w === 'object') dig(w, deep + 1); else odd = true;
    }; dig(v, 0); return odd || !out.length ? null : out;
  }
  // 正则：酒馆导出的样子，或者酒馆助手的样子。只抄认得的几格，别的不带
  function regexes(content) {
    const v = read(str(content)); if (!v || typeof v !== 'object') return null; const out = [], depth = x => typeof x === 'number' && Number.isInteger(x) ? x : null;
    for (const r of Array.isArray(v) ? v : [v]) {
      const find = own(r, 'findRegex') ?? own(r, 'find_regex'); if (typeof find !== 'string' || !find.trim()) return null; const from = own(r, 'source'), to = own(r, 'destination'), place = own(r, 'placement');
      const at = Array.isArray(place) ? place.filter(x => Number.isInteger(x) && x >= 0 && x < 10) : isMap(from) ? [['user_input', 1], ['ai_output', 2], ['slash_command', 3], ['world_info', 5], ['reasoning', 6]].filter(([k]) => own(from, k)).map(x => x[1]) : [2];
      out.push({ scriptName: str(own(r, 'scriptName') ?? own(r, 'script_name')).slice(0, 120), findRegex: find, replaceString: str(own(r, 'replaceString') ?? own(r, 'replace_string')), trimStrings: (Array.isArray(own(r, 'trimStrings')) ? r.trimStrings : []).filter(x => typeof x === 'string'), placement: at.length ? at : [2], disabled: own(r, 'disabled') === true || own(r, 'enabled') === false,
        markdownOnly: isMap(to) ? !!own(to, 'display') && !own(to, 'prompt') : !!own(r, 'markdownOnly'), promptOnly: isMap(to) ? !!own(to, 'prompt') && !own(to, 'display') : !!own(r, 'promptOnly'), runOnEdit: (own(r, 'runOnEdit') ?? own(r, 'run_on_edit')) !== false, substituteRegex: num(own(r, 'substituteRegex'), 0), minDepth: depth(own(r, 'minDepth') ?? own(r, 'min_depth')), maxDepth: depth(own(r, 'maxDepth') ?? own(r, 'max_depth')) });
    } return out.length ? out : null;
  }
  // 世界书：条目可以是一组，也可以按编号放着
  function world(content) { const v = read(str(content)), e = own(v, 'entries'), l = Array.isArray(e) ? e : isMap(e) ? Object.values(e) : null; return l && l.length && l.every(isMap) ? v : null; }
  // 预设方案：外面包着名字，里面是一套设置
  function kit(content) { const v = read(str(content)); if (!isMap(v)) return null; const s = isMap(own(v, 'state')) ? v.state : v; return isMap(own(s, 'prompts')) ? { name: str(own(v, 'name')).slice(0, 40), state: s } : null; }
  // 合不合它自称的类型
  const fits = (kind, content) => heminiAssets.extra.includes(kind) ? !!heminiAssets.inspect(kind,read(content)) : kind === 'regex' ? !!regexes(content) : kind === 'world' ? !!world(content) : kind === 'kit' ? !!kit(content) : kind === 'script' ? !!scripts(content) : typeof content === 'string' && !!content.trim();
  return { KINDS, pieces, scripts, regexes, world, kit, fits };
})();
