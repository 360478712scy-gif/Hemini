// 双语写作与导演视角：词条、正则、忘了收尾的底稿、回复检查、面板里的互斥与还原。不联网，不调用模型。
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const ver = JSON.parse(read('version.json')).version, preset = JSON.parse(read(`dist/Hemini-${ver}.json`)), js = preset.extensions.tavern_helper.scripts[0].content, src = JSON.parse(read('src/writing-modes.json'));
let n = 0; const ok = (v, say) => { assert(v, say); n++; };

// ── 词条 ── 都在、都默认关、两组编排里位置一致
for (const x of src) {
  const p = preset.prompts.find(p => p.identifier === x.id); ok(p && p.enabled === false && p.content === x.content && p.role === 'system', x.id + ' 不在预设里，或默认开着');
  for (const po of preset.prompt_order) { const i = po.order.findIndex(p => p.identifier === x.id); ok(i > 0 && po.order[i].enabled === false && po.order[i - 1].identifier === x.after, x.id + ' 的位置不对'); }
  ok(!/严禁|禁止|绝不|不得|铁律|红线|警告|不许|必须|务必|切勿|严防|绝对/.test(x.content), x.id + ' 里有防御性措辞');
}
ok(src.length === 7 && ['en', 'ja', 'fr', 'ko'].every(k => src.some(x => x.id === 'hemini_bilingual_' + k && x.content.includes(`<lang_draft lang="${k}">`))), '四种语言各要写明自己的标签');

// ── 正则 ── 和酒馆一样的执行方式：按顺序替换，按深度挑
const all = preset.extensions.regex_scripts, rx = t => all.find(r => r.id.endsWith(t)), reg = s => { const m = /^\/([\s\S]+)\/([a-z]*)$/i.exec(s); return new RegExp(m[1], m[2]); };
const show = (text, on) => ['021', '023', '022', '024'].filter(k => on.includes(k)).reduce((t, k) => t.replace(reg(rx(k).findRegex), (m, ...g) => rx(k).replaceString.replace(/\$(\d)/g, (_, i) => g[i - 1] ?? '')), text);
const whole = '<think>\n【局势】雨夜\n</think>\n<lang_draft lang="ja">\n夜の雨。\n「まだ起きてる？」\n</lang_draft>\n<clock>23:10｜周五｜便利店｜雨</clock>\n雨下得很大。“还没睡？”';
ok(['020', '021', '022', '023', '024'].every(rx), '五条规则都在'); ok(!rx('022').disabled && !rx('024').disabled && rx('021').disabled && rx('023').disabled && !rx('020').disabled, '默认隐藏底稿，并且不发给模型');
ok(rx('020').promptOnly && rx('020').minDepth === 1 && !whole.replace(reg(rx('020').findRegex), '').includes('lang_draft'), '历史里剥掉底稿，当前这一层不动');
{ const t = show(whole, ['022', '024']); ok(!/夜の雨|lang_draft/.test(t) && t.includes('雨下得很大') && t.includes('<clock>') && t.includes('【局势】'), '隐藏：只拿走底稿'); }
{ const t = show(whole, ['021', '024']); ok(/<details class="hm-draft" data-k="ja">/.test(t) && t.includes('夜の雨。') && !/ open>/.test(t) && t.includes('雨下得很大'), '折叠：收成一行'); }
{ const t = show(whole, ['023']); ok(/<details class="hm-draft" data-k="ja" open>/.test(t), '展开'); }
{ const half = whole.slice(0, whole.indexOf('「まだ')); const t = show(half, ['022', '024']); ok(/hm-draft-live/.test(t) && !/夜の雨/.test(t), '还没写完时只给一行提示'); ok(show(half, ['023']).includes('夜の雨'), '选了展开的，边写边看'); }
{ const t = show('```xml\n<lang_draft lang="en">\nRain.\n</lang_draft>\n```\n正文。', ['022', '024']); ok(t.trim() === '正文。', '多包了一层代码框也认得'); }
ok(show('没有开双语的普通回复。<b>粗体</b>', ['022', '024']) === '没有开双语的普通回复。<b>粗体</b>', '没有底稿时一个字都不动');

// ── 忘了收尾的底稿 ── 从成品脚本里取出显示修复模块来跑
const cut = (a, b) => { const i = js.indexOf(a); assert(i >= 0, '找不到 ' + a); const j = js.indexOf(b, i); return js.slice(i, j + b.length); };
const box = { WeakSet, runtimeDisposed: false, W: {}, D: {}, adapter: { getST: () => null }, cleanupFns: [], CORE_SIGNATURE_IDS: [] }; vm.createContext(box); vm.runInContext(cut('const HeminiDisplay = (() => {', '\n})();').replace('const HeminiDisplay', 'var HeminiDisplay'), box); const fix = t => box.HeminiDisplay.repair(t);
{ const t = fix('<lang_draft lang="en">\nRain hammered the awning. "You still up?"\nShe set the bottle down.\n\n雨砸在遮阳棚上。她把瓶子放下：“还没睡？”\n第二段也是正文。'); ok(/She set the bottle down\.\n\n?<\/lang_draft>\n雨砸在/.test(t.replace(/\n+<\/lang/, '\n</lang')), '补在第一段中文前面'); ok(show(t, ['022', '024']).trim().startsWith('雨砸在') && t.includes('第二段也是正文'), '补好以后正文全露出来'); }
{ const t = fix('<lang_draft lang="ja">\n霧の夜、七番埠頭の街灯は半分消えていた。\n<clock>23:48｜周五｜雾港｜浓雾</clock>\n七号码头半排灯都灭了。'); ok(/いた。\n<\/lang_draft>\n<clock>/.test(t), '日文里夹着汉字也不会认错；停在时间栏前面'); }
{ const t = fix('<lang_draft lang="ko">\n안개가 짙다.\n아직 십이 분 남았다.'); ok(!/lang_draft/.test(t) && t.includes('안개가'), '一段中文都没有时，把写出来的内容露出来'); }
ok(fix(whole) === whole, '写得完整的不动');
{ const t = fix('<think>\n【局势】雨夜\n<lang_draft lang="en">\nRain.\n</lang_draft>\n<clock>23:10｜周五｜便利店｜雨</clock>\n雨下得很大。'); ok(/【局势】雨夜\n<\/think>\n<lang_draft/.test(t), '思维链漏了收尾、紧接着底稿的，也补得上'); }

// ── 面板 ── 互斥、导演视角来回切换
const model = cut('const LANGS = [', "p.hemini_pov_director = p.hemini_pov_director_tail = on;\n}"), store = new Map(); const mbox = { W: { localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } }, option: (id, copy) => ({ id, copy }), REGEX_DEFS: ['020', '021', '022', '023', '024'].map(x => ({ id: 'r-' + x })), AGENCY_ITEMS: ['strict', 'semi', 'full'].map(k => ({ id: 'hemini_agency_' + k })) }; vm.createContext(mbox); vm.runInContext(model.replace(/^const /gm, 'var '), mbox); const M = mbox;
{ const p = {}; M.setLang(p, 'ja'); ok(M.getLang(p) === 'ja' && p.hemini_bilingual_base && !p.hemini_bilingual_en, '选一种语言，底座一起开'); M.setLang(p, 'fr'); ok(M.getLang(p) === 'fr' && !p.hemini_bilingual_ja, '换语言时原来的那种关掉'); M.setLang(p, 'off'); ok(M.getLang(p) === 'off' && !p.hemini_bilingual_base, '关闭时底座一起关'); }
{ const r = {}; for (const [v, want] of [['fold', '1..1'], ['open', '.1..'], ['hide', '..11']]) { M.setDraftShow(r, v); ok(['021', '023', '022', '024'].map(k => r['r-' + k] ? '1' : '.').join('') === want && M.getDraftShow(r) === v, '显示方式 ' + v); } }
{ const p = { hemini_agency_full: true, hemini_echo_player: false, hemini_pov_dual: true, personaDescription: true }; M.setDirector(p, true); ok(M.isDirector(p) && p.hemini_pov_director_tail && !p.hemini_agency_full && !p.hemini_pov_dual && !p.personaDescription, '进导演视角：和主角有关的都停，玩家人设不发送'); M.setDirector(p, false); ok(!M.isDirector(p) && p.hemini_agency_full && !p.hemini_echo_player && p.hemini_pov_dual && p.personaDescription, '换回来：恢复成原来的样子'); }
{ store.clear(); const p = { hemini_pov_director: true, hemini_pov_director_tail: true }; M.setDirector(p, false); ok(p.personaDescription && p.hemini_agency_semi && p.hemini_echo_player, '换了设备、没有记录时，恢复成默认'); }
ok(js.includes("if (p.hemini_pov_director) return 'director';") && /'personaDescription',\n/.test(js) && js.includes('personaDescription: true'), '玩家人设平时照常发送');

// ── 文案 ── 每种语言都写了优点、缺点、适合
{ const l = vm.runInContext('LANG_MODES', mbox).filter(x => x.id !== 'off'); ok(l.length === 4 && l.every(x => x.pros?.length > 8 && x.cons?.length > 8 && x.fit?.length > 4), '优缺点齐全'); const t = JSON.parse(read('src/interface.json')); ok(['bilingual', 'langOff', 'langEn', 'langJa', 'langFr', 'langKo', 'draftShow', 'draftHide', 'draftFold', 'draftOpen', 'director', 'rx020', 'rx021', 'rx022', 'rx023', 'rx024'].every(k => t[k]?.[0] && t[k][1]), '界面文字齐全'); const s = JSON.parse(read('src/sample-text.json')); ok(['en', 'ja', 'fr', 'ko'].every(k => s.lang[k].open && s.lang[k].draft) && s.director, '样稿文字齐全'); }
console.log(`双语写作与导演视角：通过 ${n} 项`);
