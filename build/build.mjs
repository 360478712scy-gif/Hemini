// Hemini 美化 · 构建脚本
// 用法：node build.mjs            → 只构建并自检，写 dist/ 与预览页
//       node build.mjs --write    → 另外把结果写回 ../Hemini-1.0.0.json（以 base/ 里的原版为底，可重复运行）
//
// 做的事：
// 1. 读 src/ 里可读的样式与选项页，生成钟点/时辰规则，压缩；
// 2. 拼出全部显示正则（保留原有正则的 id，设置面板靠 id 找它们）；
// 3. 逐条检查“酒馆显示流程会破坏什么”（规则见下方 must()）；
// 4. 给预设加「时间栏」提示词条目，给设置面板加对应开关、更新过时的说明；
// 5. 写出 dist/（单独导入用的正则 JSON）和 preview/（离线预览数据）。

import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const write = (p, s) => { fs.mkdirSync(path.dirname(path.join(ROOT, p)), { recursive: true }); fs.writeFileSync(path.join(ROOT, p), s); };
const VER = JSON.parse(read('version.json'));
const PRESET_FILENAME = `${VER.name}-${VER.version}.json`;
const WRITE_BACK = process.argv.includes('--write');
const TARGET = path.join(ROOT, '..', PRESET_FILENAME);

const problems = [];
const must = (ok, msg) => { if (!ok) problems.push(msg); };

/* ------------------------------------------------------------------ *
 * 一、钟点与时辰：位置、天色、日月样子、时段词
 * ------------------------------------------------------------------ */
const KIT = {
  // 日月样子：白天实心小日、清晨淡粉日、黄昏暖橙实心落日、夜里月牙
  day: '--sun-bg:var(--kdb);--sun-sh:var(--kds);--glow:rgba(240,186,92,.34)',
  dawn: '--sun-bg:var(--kab);--sun-sh:var(--kas);--glow:rgba(239,165,133,.32)',
  dusk: '--sun-bg:var(--kub);--sun-sh:var(--kus);--glow:rgba(223,130,90,.3)',
  night: '--sun-bg:var(--knb);--sun-sh:var(--kns);--glow:rgba(170,190,230,.2);--gs:none;--gm:inline',
};
const kitOfHour = (h) => (h >= 19 || h <= 4 ? 'night' : h <= 6 ? 'dawn' : h <= 16 ? 'day' : 'dusk');
const phaseOfHour = (h) => (
  h <= 2 ? '夜半' : h <= 4 ? '凌晨' : h === 5 ? '拂晓' : h <= 7 ? '清晨' : h <= 10 ? '上午'
    : h <= 12 ? '正午' : h <= 16 ? '午后' : h <= 18 ? '黄昏' : h <= 21 ? '入夜' : '深夜');

// 自由写法的时刻（申时三刻、黄昏、第三更……）按关键词定位；单字在前，词组在后（后写的覆盖先写的）
const KEYWORDS = [
  ['子', 0], ['丑', 2], ['寅', 4], ['卯', 6], ['辰', 8], ['巳', 10], ['午', 12], ['未', 14], ['申', 16], ['酉', 18], ['戌', 20], ['亥', 22],
  ['晨', 7], ['朝', 7], ['昼', 12], ['暮', 18], ['夜', 21],
  ['凌晨', 3], ['黎明', 5], ['拂晓', 5], ['破晓', 5], ['日出', 6], ['清晨', 6.5], ['早晨', 7], ['早上', 7.5], ['上午', 9.5],
  ['中午', 12], ['正午', 12], ['午后', 14], ['下午', 15], ['傍晚', 17.5], ['黄昏', 18], ['日落', 18], ['入夜', 19.5],
  ['晚上', 20], ['夜晚', 21], ['深夜', 23], ['半夜', 1], ['夜半', 1], ['午夜', 0], ['子夜', 0],
  ['一更', 20], ['二更', 22], ['三更', 0], ['四更', 2], ['五更', 4],
];

function hourRules() {
  const out = [];
  out.push('.hm-clock{--kdb:#e8b04e;--kds:0 0 0 3px rgba(232,176,78,.24);--kab:#efa585;--kas:0 0 0 3px rgba(239,165,133,.22);' +
    '--kub:#e59364;--kus:0 0 0 3px rgba(229,147,100,.24);' +
    '--moon:color-mix(in oklab,#b9c8e4 72%,var(--hm-ink));--knb:transparent;--kns:inset -3.6px -1px 0 0 var(--moon)}');
  const hourSel = (h) => (h < 10 ? [`.h${h}`, `.h0${h}`] : [`.h${h}`]);
  const pct = (h) => `${+(h / 24 * 100).toFixed(3)}%`;
  for (let h = 0; h <= 24; h++) out.push(`${hourSel(h).join(',')}{--hp:${pct(h)};--on:1}`);
  // 钟点：每个钟点只会出现一个，日月样子按组写；时段词同理
  const groups = { day: [], dawn: [], dusk: [], night: [] };
  const phases = {};
  for (let h = 0; h <= 24; h++) {
    const hh = h === 24 ? 0 : h;
    for (const s of hourSel(h)) {
      groups[kitOfHour(hh)].push(s);
      (phases[phaseOfHour(hh)] ??= []).push(s);
    }
  }
  for (let t = 1; t <= 5; t++) out.push(`.m${t}{--mp:${pct(t / 6)}}`);
  for (const [ph, sels] of Object.entries(phases)) out.push(`${sels.join(',')}{--ph:'${ph}'}`);
  // 关键词：位置各写一条；日月样子并进同一组，组的先后是 白天→清晨→黄昏→夜里，
  // 一个词同时命中两组时（“午夜”含“午”、“凌晨”含“晨”）排在后面的组说了算
  for (const [kw, h] of KEYWORDS) {
    out.push(`.hm-clock[class*=${kw}]{--hp:${pct(h)};--on:1}`);
    groups[kitOfHour(Math.floor(h) % 24)].push(`.hm-clock[class*=${kw}]`);
  }
  for (const k of ['day', 'dawn', 'dusk', 'night']) out.push(`${groups[k].join(',')}{${KIT[k]}}`);
  // 天气小图：先决定显示哪些笔画，再按“有云就藏太阳”“雾单独画”收口
  const wx = (kw) => `.hm-ck-wx[class*=${kw}]`;
  const ALL = ['晴', '云', '阴', '雨', '雪', '霜', '冰', '雹', '雷', '雾', '霾', '烟', '沙', '尘', '风'];
  out.push(`${ALL.map((k) => `${wx(k)} .hm-ck-g`).join(',')}{display:block}`);
  const show = (kws, parts) => out.push(`${kws.flatMap((k) => parts.map((p) => `${wx(k)} .g-${p}`)).join(',')}{display:inline}`);
  show(['云', '阴', '雨', '雪', '霜', '冰', '雹', '雷'], ['cloud']);
  show(['雨'], ['rain']);
  show(['雪', '霜', '冰', '雹'], ['snow']);
  show(['雷'], ['bolt']);
  show(['雾', '霾', '烟', '沙', '尘'], ['fog']);
  show(['风'], ['wind']);
  out.push(`${wx('晴')} .g-sun{display:var(--gs,inline)}`);
  out.push(`${wx('晴')} .g-moon{display:var(--gm,none)}`);
  out.push(`${['云', '阴', '雨', '雪', '雷', '雾'].flatMap((k) => [`${wx(k)} .g-sun`, `${wx(k)} .g-moon`]).join(',')}{display:none}`);
  out.push(`${['雾', '霾'].map((k) => `${wx(k)} .g-cloud`).join(',')}{display:none}`);
  out.push(`${['云', '阴', '雨', '雪', '雷', '雾', '霾'].map((k) => `${wx(k)} .g-wind`).join(',')}{display:none}`);
  return out.join('\n');
}

/* ------------------------------------------------------------------ *
 * 二、压缩
 * ------------------------------------------------------------------ */
function minifyCss(src) {
  let s = src.replace(/\/\*[\s\S]*?\*\//g, '');
  s = s.replace(/\s+/g, ' ');
  s = s.replace(/\s*([{};])\s*/g, '$1');
  s = s.replace(/;}/g, '}');
  s = s.replace(/,\s+/g, ',');
  s = s.replace(/:\s+/g, ':');
  s = s.replace(/\s+!important/g, '!important');
  s = s.replace(/}(?=})/g, '} ');
  return s.trim();
}
const oneLine = (html) => html.replace(/<!--[\s\S]*?-->/g, '').split('\n').map((l) => l.trim()).filter(Boolean).join('');

// 星号个数补成双数：酒馆会给“星号落单的行”在行尾补一个星号，样式表压成一行后整行只有它
const evenStars = (css) => ((css.split('*').length - 1) % 2 ? css + '.hm-clock[class*=hm-]{--hm-pad:0}' : css);
const componentsCss = evenStars(minifyCss(read('src/components.css').replace('@@HOURS@@', hourRules())));
const proseCss = minifyCss(read('src/prose.css'));

/* ------------------------------------------------------------------ *
 * 三、各组件的结构（$n 是正则抓到的内容）
 * ------------------------------------------------------------------ */
const GLYPH = oneLine(`
<svg class="hm-ck-g" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
<circle class="g-sun" cx="8" cy="8" r="2.9"></circle>
<path class="g-sun" d="M8 1.6v1.6M8 12.8v1.6M1.6 8h1.6M12.8 8h1.6M3.5 3.5l1.1 1.1M11.4 11.4l1.1 1.1M3.5 12.5l1.1-1.1M11.4 4.6l1.1-1.1"></path>
<path class="g-moon" d="M12 10.4A5.2 5.2 0 0 1 6.1 3a5.2 5.2 0 1 0 5.9 7.4z"></path>
<path class="g-cloud" d="M4.7 11.2h6.5a2.5 2.5 0 0 0 .3-5A3.5 3.5 0 0 0 4.8 6.8a2.2 2.2 0 0 0-.1 4.4z"></path>
<path class="g-rain" d="M5.6 13.1l-.6 1.5M8.4 13.1l-.6 1.5M11.2 13.1l-.6 1.5"></path>
<path class="g-snow" stroke-width="1.9" d="M5.4 13.6h.01M8 14.7h.01M10.6 13.6h.01"></path>
<path class="g-bolt" d="M8.7 11.6 7.3 13.6h1.9l-1.3 1.9"></path>
<path class="g-fog" d="M2.5 5.8h11M1.5 8.6h13M3.5 11.4h9"></path>
<path class="g-wind" d="M2 6.2h8.2a1.9 1.9 0 1 0-1.9-1.9M2 9.4h10.6a1.9 1.9 0 1 1-1.9 1.9M2 12.6h5.5"></path>
</svg>`);

const CLOCK_HTML = oneLine(`
<div class="hm-clock h$1 m$3 k-$5">
<div class="hm-ck-top">
<b class="hm-ck-time"><span class="hm-ck-hh">$1</span><span class="hm-ck-mm">$2</span><span class="hm-ck-tx">$5</span></b>
<span class="hm-ck-tail">$4</span><span class="hm-ck-phase"></span>
<span class="hm-ck-place">$7</span>
</div>
<div class="hm-ck-track w-$8" aria-hidden="true"><i class="hm-ck-band"></i><i class="hm-ck-ticks"></i><i class="hm-ck-sun"></i></div>
<div class="hm-ck-foot"><span class="hm-ck-date">$6</span><span class="hm-ck-wx w-$8">${GLYPH}<span class="hm-ck-wt">$8</span></span></div>
</div>`);

const SLATE_HTML = oneLine(`
<div><details class="hm-slate">
<summary class="hm-sl-sum"><i class="hm-sl-l"></i><span class="hm-sl-name">思维链<i class="hm-sl-mark"></i></span><i class="hm-sl-r"></i></summary>
<div class="hm-sl-body">$1</div>
</details></div>`);

const SLATE_LIVE_HTML = oneLine(`
<div class="hm-slate hm-slate-live">
<div class="hm-sl-sum" title="思考中"><i class="hm-sl-l"></i><span class="hm-sl-name">思维链<i class="hm-sl-mark"></i></span><i class="hm-sl-r"></i></div>
</div>`);

const SLATE_ROW_HTML = '<span class="hm-row" data-k="$1"><b class="hm-key">$1</b><span class="hm-val"><span class="hm-txt">$2</span></span></span>';
const VO_HTML = '<div class="hm-vo"><span class="hm-vo-who">$1</span><span class="hm-vo-say">$2</span></div>';
// 遮盖的心声：收成一行「人名 · 心声 ···」的折叠块（三颗小点轮流呼吸），点开才看内容；「· 心声」由样式表补在人名后面
const VEIL_HTML = '<details class="hm-vo hm-vo-veil"><summary class="hm-vo-sum"><span class="hm-vo-who">$1</span><span class="hm-vo-dots" aria-hidden="true"><i></i><i></i><i></i></span></summary><span class="hm-vo-say">$2</span></details>';
const LOG_ROW_HTML = '<span class="hm-lg-row"><b class="hm-lg-who">$1<small class="hm-lg-note">$2</small></b><span class="hm-lg-say">$3</span></span>';
const LOG_HTML = '<div class="hm-log"><div class="hm-lg-hd">独白</div><div class="hm-lg-body">$1</div></div>';
const PAST_HTML = '<details class="hm-past"><summary class="hm-past-sum">当时的选项</summary><div class="hm-past-list">$1</div></details>';

function compileOptionsPage() {
  let s = read('src/options.html');
  s = s.replace(/<style>([\s\S]*?)<\/style>/, (_, css) => `<style>${minifyCss(css)}</style>`);
  s = s.split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim()).join('\n');
  return s.replace('@@RAW@@', '$1');
}
const OPTIONS_PAGE = compileOptionsPage();

/* ------------------------------------------------------------------ *
 * 四、正则清单（顺序就是执行顺序）
 * ------------------------------------------------------------------ */
const FENCE_OPEN = '(?:```[a-zA-Z]*\\s*)?';
const FENCE_CLOSE = '(?:\\s*```)?';
const id = (n) => `8c14a9f0-31b2-4e7a-9c11-01a5b7d2e${String(n).padStart(3, '0')}`;
const base = { trimStrings: [], placement: [2], disabled: false, runOnEdit: true, substituteRegex: 0, minDepth: null, maxDepth: null };
const display = (o) => ({ ...base, markdownOnly: true, promptOnly: false, ...o });
const promptSide = (o) => ({ ...base, markdownOnly: false, promptOnly: true, ...o });

const FIELD = '([^|｜<>\\r\\n]*?)';
const FIELD_NQ = '([^|｜<>"\\r\\n]*?)';
const SEP = '\\s*[|｜]\\s*';
const CLOCK_FIND = `/${FENCE_OPEN}<clock>\\s*(?:(\\d{1,2})[:：]((\\d)\\d)\\s*${FIELD_NQ}|([^|｜<>"\\r\\n]+?))` +
  `(?:${SEP}${FIELD})?(?:${SEP}${FIELD})?(?:${SEP}${FIELD_NQ})?\\s*<\\/clock>${FENCE_CLOSE}/gi`;

const COT_LINE = '(?:(?!<\\/?think)[^\\r\\n])*';
const COT_NEXT_STOP = '(?![ \\t　]*(?:【\\s*(?:局势|因果|黑箱|活人|镜头)\\s*】|<\\/?think|\\r?\\n|$))';
const COT_ROW_FIND = `/【\\s*(局势|因果|黑箱|活人|镜头)\\s*】[ \\t　]*(?:\\r?\\n${COT_NEXT_STOP})?(${COT_LINE}(?:\\r?\\n${COT_NEXT_STOP}${COT_LINE})*)[ \\t　]*(?:\\r?\\n|(?=<\\/think))(?=(?:(?!<think)[\\s\\S])*?<\\/think(?:ing)?\\s*>)/gi`;

// 样式表外面包一层 <div hidden>：装了「提示词模板」扩展（ST-Prompt-Template，默认不处理代码块）时，
// 楼层里只要有代码块（比如选项面板），它会把整楼 HTML 当成完整网页重新解析，
// 排在最前面的 <style> 会被浏览器挪进 <head> 后丢掉；前面先有一个元素，<style> 就留在正文里。
const scripts = [
  promptSide({ id: id(1), scriptName: 'Hemini · 历史思考对AI隐藏',
    findRegex: `/${FENCE_OPEN}<(?:think|thinking)\\b[^>]*>[\\s\\S]*?<\\/(?:think|thinking)\\s*>${FENCE_CLOSE}/gi`, replaceString: '' }),
  display({ id: id(13), scriptName: 'Hemini · 界面样式表（时间栏/思维链/心声用）',
    findRegex: '/^(?=[\\s\\S]*?<(?:clock|think|thinking|mind|mind_veil|mind_log|options)\\b)/i',
    replaceString: `<div hidden><style>${componentsCss}</style></div>\n` }),
  display({ id: id(14), scriptName: 'Hemini · 正文美化', maxDepth: 4,
    findRegex: '/^/', replaceString: `<div hidden><style>${proseCss}</style></div>\n` }),
  display({ id: id(15), scriptName: 'Hemini · 思维链分栏',
    findRegex: COT_ROW_FIND,
    replaceString: SLATE_ROW_HTML }),
  display({ id: id(6), scriptName: 'Hemini · 思维链折叠查看',
    findRegex: `/${FENCE_OPEN}<(?:think|thinking)\\b[^>]*>\\s*([\\s\\S]*?)\\s*<\\/(?:think|thinking)\\s*>${FENCE_CLOSE}/gi`,
    replaceString: `\n${SLATE_HTML}\n\n` }),
  display({ id: id(7), scriptName: 'Hemini · 隐藏思考标签（显示态）', disabled: true,
    findRegex: `/${FENCE_OPEN}<(?:think|thinking)\\b[^>]*>[\\s\\S]*?<\\/(?:think|thinking)\\s*>${FENCE_CLOSE}/gi`, replaceString: '' }),
  display({ id: id(5), scriptName: 'Hemini · 流式思考防闪屏',
    findRegex: '/<(?:think|thinking)\\b[^>]*>[\\s\\S]*$/gi', replaceString: `\n${SLATE_LIVE_HTML}\n` }),
  display({ id: id(16), scriptName: 'Hemini · 时间栏', findRegex: CLOCK_FIND, replaceString: `\n${CLOCK_HTML}\n\n` }),
  display({ id: id(17), scriptName: 'Hemini · 独白分行',
    findRegex: '/^[ \\t　]*([^：:（(\\r\\n<>]{1,16}?)[ \\t　]*(?:[（(]([^）)：:\\r\\n<>]{1,14})[）)])?[ \\t　]*[：:][ \\t　]*([^\\r\\n]+?)[ \\t　]*(?:\\r?\\n|(?=<\\/mind_log))(?=(?:(?!<mind_log)[\\s\\S])*?<\\/mind_log\\s*>)/gim',
    replaceString: LOG_ROW_HTML }),
  display({ id: id(9), scriptName: 'Hemini · 人物内心：文末独白',
    findRegex: `/${FENCE_OPEN}<mind_log\\b[^>]*>\\s*([\\s\\S]*?)\\s*<\\/mind_log\\s*>${FENCE_CLOSE}/gi`, replaceString: `\n\n${LOG_HTML}\n\n` }),
  display({ id: id(10), scriptName: 'Hemini · 人物内心：文中直出',
    findRegex: `/${FENCE_OPEN}<mind\\b[^>]*>\\s*([^|｜:：<>\\r\\n]+?)\\s*[|｜:：]\\s*([\\s\\S]*?)\\s*<\\/mind\\s*>${FENCE_CLOSE}/gi`, replaceString: `\n\n${VO_HTML}\n\n` }),
  display({ id: id(11), scriptName: 'Hemini · 人物内心：文中遮盖',
    findRegex: `/${FENCE_OPEN}<mind_veil\\b[^>]*>\\s*([^|｜:：<>\\r\\n]+?)\\s*[|｜:：]\\s*([\\s\\S]*?)\\s*<\\/mind_veil\\s*>${FENCE_CLOSE}/gi`, replaceString: `\n\n${VEIL_HTML}\n\n` }),
  promptSide({ id: id(12), scriptName: 'Hemini · 历史内心对AI隐藏',
    findRegex: `/${FENCE_OPEN}<(?:mind_log|mind_veil|mind)\\b[^>]*>[\\s\\S]*?<\\/(?:mind_log|mind_veil|mind)\\s*>${FENCE_CLOSE}/gi`, replaceString: '' }),
  promptSide({ id: id(2), scriptName: 'Hemini · 历史选项对AI隐藏', minDepth: 1,
    findRegex: `/${FENCE_OPEN}<options\\b[^>]*>[\\s\\S]*?<\\/options>${FENCE_CLOSE}/gi`, replaceString: '' }),
  display({ id: id(3), scriptName: 'Hemini · 引导行动选项面板', maxDepth: 0,
    findRegex: `/${FENCE_OPEN}(<options\\b[^>]*>[\\s\\S]*?<\\/options>)${FENCE_CLOSE}/gi`,
    replaceString: `\n\n\`\`\`html\n${OPTIONS_PAGE}\n\`\`\`\n` }),
  display({ id: id(18), scriptName: 'Hemini · 历史楼层选项（只读）', minDepth: 1,
    findRegex: `/${FENCE_OPEN}<options\\b[^>]*>([\\s\\S]*?)<\\/options>${FENCE_CLOSE}/gi`, replaceString: `\n\n${PAST_HTML}\n` }),
  display({ id: id(19), scriptName: 'Hemini · 流式标签防闪屏',
    findRegex: '/<clock>[^\\r\\n]*$|<(?:mind_veil|mind)\\b[^>]*>[^\\r\\n]*$|<mind_log\\b[^>]*>(?:(?!<\\/mind_log\\s*>|<options)[\\s\\S])*$|<options\\b[^>]*>(?:(?!<\\/options\\s*>)[\\s\\S])*$|<\\/?[a-z_]{0,9}$/gi',
    replaceString: '' }),
];

/* ------------------------------------------------------------------ *
 * 五、出厂检查
 * ------------------------------------------------------------------ */
function regexFromString(input) {
  const m = input.match(/(\/?)(.+)\1([a-z]*)/i);
  return new RegExp(m[2], m[3]);
}

function checkCss(css, label) {
  must(!css.includes('"'), `${label}：样式里出现了双引号`);
  must(!css.includes('://'), `${label}：样式里出现了 ://（酒馆会删掉）`);
  must(!/[`$<>]/.test(css.replace(/ > /g, ' ')), `${label}：样式里出现了反引号/美元符号/尖括号`);
  must(!/[“”「」『』«»＂]/.test(css), `${label}：样式里直接写了中文引号`);
  must(!css.includes('{{') && !css.includes('}}'), `${label}：样式里出现了连续花括号`);
  must(!/[\r\n]/.test(css), `${label}：样式必须压成一行`);
  // 星号只允许出现在 [class*=…] 里；星号、下划线两边都不能贴着空白，且各自成对（不然酒馆的 Markdown 修补会动它）
  must(!/\*(?!=)/.test(css), `${label}：星号只能出现在 [class*=…] 里`);
  must(!/\s[*_]|[*_]\s/.test(css), `${label}：星号或下划线贴着空白`);
  must((css.split('*').length - 1) % 2 === 0, `${label}：星号个数是单数（${css.split('*').length - 1}）`);
  must((css.split('_').length - 1) % 2 === 0, `${label}：下划线个数是单数（${css.split('_').length - 1}）`);
  for (const sel of css.match(/[^{}]+(?={)/g) ?? []) {
    const s = sel.trim();
    if (s.startsWith('@') || /^[\d.%,\s]+$|^(from|to)$/.test(s)) continue;
    // 括号里的内容（:is/:has/:not）不许有类名：酒馆改写括号里的类名时遇到嵌套括号会算错
    const inner = s.match(/\([^()]*\)/g) ?? [];
    for (const p of inner) must(!/\.[a-zA-Z]/.test(p.replace(/\d\.\d/g, '')), `${label}：括号里写了类名：${s}`);
    const flat = s.replace(/\([^()]*\)/g, '()').replace(/\([^()]*\)/g, '()');
    for (const part of flat.split(',')) {
      for (const tok of part.trim().split(/\s+/)) {
        if (tok === '>' || tok === '+' || tok === '~') continue;
        const dots = (tok.replace(/\[[^\]]*\]/g, '').match(/\.[a-zA-Z][\w-]*/g) ?? []).length;
        must(dots <= 1, `${label}：类名连写了：${tok}`);
        must(dots === 0 || tok.startsWith('.'), `${label}：类名挂在标签后面：${tok}`);
      }
    }
  }
}
checkCss(componentsCss, '界面样式表');
checkCss(proseCss, '正文美化');

function checkHtml(html, label, { codeBlock = false } = {}) {
  const outside = html.replace(/<style>[\s\S]*?<\/style>/g, '');
  must(!/[*`]/.test(outside.replace(/^```html\n|\n```$/g, '').replace(/```/g, '')), `${label}：结构里出现了星号或反引号`);
  if (!codeBlock) must(!outside.includes('_'), `${label}：结构里出现了下划线（酒馆会当成斜体）`);
  else must(!outside.includes('_'), `${label}：选项页里出现了下划线`);
  must(!html.includes('{{') && !html.includes('}}'), `${label}：出现了连续花括号`);
  must(html.replace(/\$\d/g, '').indexOf('$') === -1, `${label}：有多余的美元符号`);
  for (const [i, line] of html.split('\n').entries()) {
    must((line.split('"').length - 1) % 2 === 0, `${label}：第 ${i + 1} 行的双引号不成对`);
    if (codeBlock) must((line.split('*').length - 1) % 2 === 0, `${label}：第 ${i + 1} 行星号不成对`);
  }
}

for (const s of scripts) {
  let re;
  try { re = regexFromString(s.findRegex); } catch (e) { must(false, `${s.scriptName}：查找正则无法编译：${e.message}`); continue; }
  must(re instanceof RegExp, `${s.scriptName}：查找正则无法编译`);
  must(!/\(\?<[=!]/.test(s.findRegex), `${s.scriptName}：用了“向后看”，旧版 iOS Safari 不支持`);
  must(!/[\r\n]/.test(s.findRegex), `${s.scriptName}：查找正则里有换行`);
  const groups = new RegExp(`${re.source}|`).exec('').length - 1;
  for (const m of s.replaceString.matchAll(/\$(\d+)/g)) must(Number(m[1]) <= groups, `${s.scriptName}：替换里用了不存在的 $${m[1]}`);
  if (s.replaceString) checkHtml(s.replaceString, s.scriptName, { codeBlock: s.id === id(3) });
}

if (problems.length) {
  console.error('构建中止，发现问题：\n- ' + problems.join('\n- '));
  process.exit(1);
}

/* ------------------------------------------------------------------ *
 * 六、提示词：新增「时间栏」，并让总纲与思维链知道它的位置；选项限长，保证一行显示完
 * ------------------------------------------------------------------ */
const CLOCK_PROMPT_ID = 'addon_scene_clock';
const CLOCK_PROMPT = {
  identifier: CLOCK_PROMPT_ID,
  name: '🕰️ 时间栏',
  role: 'system',
  content: [
    '<scene_clock_rule>',
    '【时间栏】',
    '每轮在思维链（若开启）之后、正文第一句之前，单独一行输出一个裸 <clock> 标签（不套代码块反引号），标出本轮正文开始时的时间与地点：',
    '<clock>时刻｜日期｜地点｜天气</clock>',
    '- 时刻：现代或日常世界写 24 小时制 HH:MM（如 20:15）；古代或异世界可写当地说法（如 申时三刻、三更）。',
    '- 日期：按世界观写，可含星期、节气或纪年（如 2026年12月19日 周六、景和七年 白露）；不确定时写最合理的推断，不写“未知”。',
    '- 地点：由大到小两三级，用 · 隔开（如 城南 · 街角茶室）。',
    '- 天气：两到四个字（如 细雨、晴、多云转阴）；在室内也写室外天气。',
    '- 时刻必须接续上一轮的时间栏，并符合本轮推进速度；只前进不倒退（回忆与梦境照常写当下的现实时间）。',
    '</scene_clock_rule>',
  ].join('\n'),
  system_prompt: false,
  marker: false,
  injection_position: 0,
  injection_depth: 4,
  injection_order: 100,
  forbid_overrides: false,
  enabled: true,
};

const TEXT_PATCHES = [
  {
    where: 'main',
    from: '若开启场记单则先输出 <think>...</think>；随后直接输出正文；',
    to: '若开启场记单则先输出 <think>...</think>；若开启时间栏则随后单独一行输出 <clock>...</clock>；随后直接输出正文；',
  },
  {
    where: 'hemini_slate_cot',
    from: '闭合 </think> 后立刻紧接正文第一句。',
    to: '闭合 </think> 后立刻紧接正文第一句（若开启时间栏，先输出那一行 <clock>）。',
  },
  {
    where: 'addon_guided_options',
    from: '简练具体、避免否定排比与长破折号）',
    to: '简练具体，每条 20 字左右、最多 24 字（含标点），保证选项面板里一行显示完；避免否定排比与长破折号）',
  },
];

/* ------------------------------------------------------------------ *
 * 七、设置面板（小白X 定时任务里的脚本）
 * ------------------------------------------------------------------ */
const RX_DEFS_JS = `const REGEX_DEFS = [
  {
    id: '${id(14)}',
    matchName: '正文美化',
    label: '正文美化',
    desc: '让 AI 楼层更好读：叙述退半步、对白回到满墨并带一点暖意，星号动作改成正体，场景分隔线换成小点细线。只改正文的顶层段落，不碰角色卡自带的面板。',
    defaultOn: true,
    group: 'main',
  },
  {
    id: '${id(16)}',
    matchName: '时间栏',
    label: '时间栏（日光表）',
    desc: '把正文开头的时间标签画成一条日光表：大号时刻、地点、日期天气，和一条标出此刻位置的二十四小时天色带。需同时开启上方的「时间栏」。',
    defaultOn: true,
    group: 'main',
  },
  {
    id: '${id(3)}',
    matchName: '引导行动选项面板',
    label: '引导行动选项面板',
    desc: '最新一楼的三条选项排成一行一条：序号、选项、右侧标出稳妥／博弈／大胆。点一下发送、填入或追加（面板右上角切换），也能按数字键 1～3。旧楼层只留一份收起的只读列表。',
    defaultOn: true,
    group: 'main',
  },
  {
    id: '${id(5)}',
    matchName: '流式思考防闪屏',
    label: '流式思考防闪屏',
    desc: '生成过程中，思维链还没写完时先显示标题栏，字下面一盏小灯闪着表示正在思考，不让半截思考闪出来。',
    defaultOn: true,
    group: 'main',
  },
  {
    id: '${id(4)}',
    matchName: '反代敏感词防误拦',
    label: '反代敏感词防误拦',
    desc: '仅在使用严苛第三方反代时按需开启，直连无需启用。',
    defaultOn: false,
    group: 'main',
  },
  {
    id: RX_COT_FOLD,
    matchName: '思维链折叠查看',
    label: '思维链折叠查看',
    desc: '正文顶部收成一行居中的「思维链」，点一下展开五栏记录；「黑箱」一栏默认涂黑，悬停或轻点才显示。',
    defaultOn: true,
    group: 'cot',
  },
  {
    id: RX_COT_HIDE,
    matchName: '隐藏思考标签（显示态）',
    label: '隐藏思考标签（显示态）',
    desc: '在正文显示时完全隐藏已闭合的思维链。',
    defaultOn: false,
    group: 'cot',
  },
  {
    id: '${id(13)}',
    matchName: '界面样式表',
    label: '界面样式表',
    desc: '时间栏、思维链、心声、独白和旧楼层选项共用的样式。关掉后这些组件会失去排版，一般保持开启。',
    defaultOn: true,
    group: 'adv',
  },
  {
    id: '${id(15)}',
    matchName: '思维链分栏',
    label: '思维链分栏',
    desc: '把思维链的【局势】【因果】【黑箱】【活人】【镜头】排成左右两栏。',
    defaultOn: true,
    group: 'adv',
  },
  {
    id: '${id(17)}',
    matchName: '独白分行',
    label: '独白分行',
    desc: '把文末独白里的「角色名：想法」排成人名一栏、心声一栏。',
    defaultOn: true,
    group: 'adv',
  },
  {
    id: '${id(9)}',
    matchName: '人物内心：文末独白',
    label: '人物内心 · 文末独白',
    desc: '正文结束后的 <mind_log> 显示成一段「独白」：人名在左，心声用楷体。',
    defaultOn: true,
    group: 'adv',
  },
  {
    id: '${id(10)}',
    matchName: '人物内心：文中直出',
    label: '人物内心 · 文中直出',
    desc: '正文里的 <mind> 显示成一条旁注：一道细竖线、「人名 · 心声」、楷体内容。',
    defaultOn: true,
    group: 'adv',
  },
  {
    id: '${id(11)}',
    matchName: '人物内心：文中遮盖',
    label: '人物内心 · 文中遮盖',
    desc: '正文里的 <mind_veil> 收成一行「人名 · 心声」，后面三颗小点轮流闪，点一下展开看内容。',
    defaultOn: true,
    group: 'adv',
  },
  {
    id: '${id(18)}',
    matchName: '历史楼层选项',
    label: '历史楼层选项（只读）',
    desc: '旧楼层的选项收成一行「当时的选项」，点开可看，不再每层都放一个可点的面板。',
    defaultOn: true,
    group: 'adv',
  },
  {
    id: '${id(19)}',
    matchName: '流式标签防闪屏',
    label: '流式标签防闪屏',
    desc: '生成过程中，时间栏、心声、选项的标签还没写完时先藏起来，写完再一次显示。',
    defaultOn: true,
    group: 'adv',
  },
  {
    id: '${id(1)}',
    matchName: '历史思考对AI隐藏',
    label: '历史思考对 AI 隐藏',
    desc: '过往楼层的思维链不再回传给模型，节省上下文。',
    defaultOn: true,
    group: 'adv',
  },
  {
    id: '${id(12)}',
    matchName: '历史内心对AI隐藏',
    label: '历史内心对 AI 隐藏',
    desc: '过往楼层未出口的心声不回传给模型，避免角色跨轮串知。',
    defaultOn: true,
    group: 'adv',
  },
  {
    id: '${id(2)}',
    matchName: '历史选项对AI隐藏',
    label: '历史选项对 AI 隐藏',
    desc: '旧楼层已生成的选项块不再回传给模型，节省上下文。',
    defaultOn: true,
    group: 'adv',
  },
];

const MIND_MODES`;

const PANEL_PATCHES = [
  [
    "const PANEL_VER = '1.2';",
    `const PRESET_VER = '${VER.version}';\nconst PANEL_VER = '${VER.panelVersion}';\nconst UPDATE_REPO = '${VER.repo}';\nconst UPDATE_BRANCH = '${VER.branch}';`,
  ],
  [
    "let externalGuideLauncher = null;",
    "let externalGuideLauncher = null;\nlet externalUpdater = null;\nlet activePanelRefresh = null;\nlet activePanelToast = null;\nfunction notifyPanelRefresh() { try { typeof activePanelRefresh === 'function' && activePanelRefresh(); } catch { } }\nfunction notifyPanelToast(msg, isErr) {\n  if (typeof activePanelToast === 'function') { try { activePanelToast(msg, !!isErr); return; } catch { } }\n  try { W.toastr && (isErr ? W.toastr.error(msg, 'Hemini') : W.toastr.info(msg, 'Hemini')); } catch { }\n}",
  ],
  [
    "  return { load, save };",
    "  async function refreshPromptManager() {\n    try {\n      const mod = await loadStOpenAi();\n      mod && mod.promptManager && typeof mod.promptManager.render === 'function' && mod.promptManager.render(false);\n    } catch { }\n  }\n\n  return { load, save, refreshPromptManager };",
  ],
  [
    ".staff-dot.rose { background: var(--rose); }",
    ".staff-dot.rose { background: var(--rose); }\n.staff-dot.teal { background: var(--teal); }\n.upd-acts { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }\n.upd-log { margin: 5px 0 0; padding-left: 16px; font-size: var(--fs-1); line-height: 1.55; color: var(--ink2); }\n.upd-log li { margin: 2px 0; }",
  ],
  [
    "const closeSelf = byCleanup => teardown(byCleanup);\nactiveTeardown = closeSelf;",
    "const closeSelf = byCleanup => teardown(byCleanup);\nactiveTeardown = closeSelf;\nactivePanelRefresh = () => { if (!disposed && env && saved && draft) renderAll({ keepScroll: true }); };\nactivePanelToast = (msg, isErr) => { if (!disposed) showToast(msg, !!isErr); };",
  ],
  [
    "  if (activeTeardown === closeSelf) activeTeardown = null;",
    "  if (activeTeardown === closeSelf) {\n    activeTeardown = null;\n    activePanelRefresh = null;\n    activePanelToast = null;\n  }",
  ],
  [
    "      const showDirty = !showRose && diff.dirtyTabs.has(t.key);\n      return '<button type=\"button\" class=\"staff-tab' + (isCur ? ' active' : '') + '\" data-act=\"tab|' + t.key + '\" aria-current=\"' + (isCur ? 'page' : 'false') + '\">' +\n        svgIcon(t.icon) +\n        '<span>' + esc(t.label) + '</span>' +\n        (showRose ? '<i class=\"staff-dot rose\" aria-hidden=\"true\"></i>' : (showDirty ? '<i class=\"staff-dot\" aria-hidden=\"true\"></i>' : '')) +",
    "      const showDirty = !showRose && diff.dirtyTabs.has(t.key);\n      const showUpd = !showRose && !showDirty && t.key === 'tools' && externalUpdater && typeof externalUpdater.hasUpdate === 'function' && externalUpdater.hasUpdate();\n      return '<button type=\"button\" class=\"staff-tab' + (isCur ? ' active' : '') + '\" data-act=\"tab|' + t.key + '\" aria-current=\"' + (isCur ? 'page' : 'false') + '\">' +\n        svgIcon(t.icon) +\n        '<span>' + esc(t.label) + '</span>' +\n        (showRose ? '<i class=\"staff-dot rose\" aria-hidden=\"true\"></i>' : (showDirty ? '<i class=\"staff-dot\" aria-hidden=\"true\"></i>' : (showUpd ? '<i class=\"staff-dot teal\" aria-hidden=\"true\"></i>' : ''))) +",
  ],
  [
    "    '<p class=\"foot-note\">运行环境：' + esc(env.hostLabel) + '（' + esc(env.scopeLabel) + '） · 当前预设：' + esc(env.presetName) + ' · 面板 v' + PANEL_VER + '</p>';",
    "    (externalUpdater && typeof externalUpdater.renderSection === 'function' ? externalUpdater.renderSection(locked) : '') +\n" +
    "    '<p class=\"foot-note\">运行环境：' + esc(env.hostLabel) + '（' + esc(env.scopeLabel) + '） · 当前预设：' + esc(env.presetName) + ' · 预设 v' + PRESET_VER + ' · 面板 v' + PANEL_VER + '</p>';",
  ],
  [
    "  if (cmd === 'openGuide') {\n    if (activeTeardown) {\n      try { activeTeardown(false); } catch { }\n    }\n    try { typeof externalGuideLauncher === 'function' && externalGuideLauncher(); } catch { }\n    return;\n  }",
    "  if (cmd === 'openGuide') {\n    if (activeTeardown) {\n      try { activeTeardown(false); } catch { }\n    }\n    try { typeof externalGuideLauncher === 'function' && externalGuideLauncher(); } catch { }\n    return;\n  }\n  if (cmd === 'toggleAutoUpdate' && externalUpdater && typeof externalUpdater.setAutoUpdate === 'function') {\n    const next = externalUpdater.setAutoUpdate(!externalUpdater.readAutoUpdate());\n    showToast(next ? '已开启后台自动静默更新' : '已关闭自动更新，可随时手动检查', false);\n    return;\n  }\n  if (cmd === 'checkUpdate' && externalUpdater && typeof externalUpdater.checkNow === 'function') {\n    externalUpdater.checkNow();\n    return;\n  }\n  if (cmd === 'applyUpdate' && externalUpdater && typeof externalUpdater.applyNow === 'function') {\n    if (!env.isHemini || !env.canWritePrompts || ui.saving) return;\n    externalUpdater.applyNow();\n    return;\n  }",
  ],
  [
    "  getSummaryEngine: () => summaryEngine,",
    "  registerUpdater: u => { externalUpdater = u || null; },\n  getUpdater: () => externalUpdater,\n  getSummaryEngine: () => summaryEngine,",
  ],
  ["  'addon_guided_options',\n", "  'addon_guided_options',\n  'addon_scene_clock',\n"],
  ['  addon_guided_options: true,\n  addon_story_summary: false,\n', '  addon_guided_options: true,\n  addon_scene_clock: true,\n  addon_story_summary: false,\n'],
  ["TAB_OF_PROMPT.addon_story_summary = 'tools';", "TAB_OF_PROMPT.addon_story_summary = 'tools';\nTAB_OF_PROMPT.addon_scene_clock = 'narrative';"],
  [/const REGEX_DEFS = \[[\s\S]*?\];\n\nconst MIND_MODES/, RX_DEFS_JS],
  ["desc: '正文结束后输出 1～3 名焦点角色未出口的真实念头（当前为原生无样式接口）。'", "desc: '正文结束后输出 1～3 名焦点角色未出口的真实念头，显示成一段楷体「独白」。'"],
  ["desc: '在关键节点单独换行输出角色心声（当前为原生括号斜体接口，便于后续替换样式）。'", "desc: '在关键节点单独换行输出角色心声，显示成正文旁的一条楷体旁注。'"],
  ["desc: '以原生折叠块默认收起心声，点开可看（无自定义卡片样式，便于后续精修）。'", "desc: '心声先收成一行「人名 · 心声」，点一下才展开，适合留悬念。'"],
  ['正文顶部以浏览器原生折叠块默认收起本轮场记单，不附带自定义卡片样式（后续可直接替换该正则精修）；', '正文顶部收成一行居中的「场记单」，点一下展开五栏记录，「黑箱」一栏默认涂黑、悬停或轻点才显示；'],
  [
    "        toggleSwitch('prompt|addon_guided_options', !!p.addon_guided_options, '引导行动选项', locked) +\n      '</div>' +\n",
    "        toggleSwitch('prompt|addon_guided_options', !!p.addon_guided_options, '引导行动选项', locked) +\n      '</div>' +\n" +
    "      '<div class=\"set-row\">' +\n" +
    "        '<div class=\"set-copy\"><span class=\"set-title\"><b>时间栏</b><span class=\"tag brass\">默认</span></span><small>每轮正文开头标出时刻、日期、地点和天气（约 +30 tok），配合正则画成日光表；时间只前进不倒退，长线剧情更不容易乱。</small></div>' +\n" +
    "        toggleSwitch('prompt|addon_scene_clock', !!p.addon_scene_clock, '时间栏', locked) +\n" +
    "      '</div>' +\n",
  ],
  // 去掉输入框上方的“Hemini 设置”按钮：底栏右侧的齿轮就是入口（魔法棒菜单和 /hemini 照旧）
  [
    /\/\/ 入口 1：酒馆助手快捷脚本按钮栏（Hemini 设置）\n\(function registerScriptButton\(\) \{[\s\S]*?\n\}\)\(\);\n\n(?=\/\/ 入口 2)/,
    '// 入口 1：正文底栏右侧的齿轮（原先输入框上方的“Hemini 设置”按钮已去掉）\n\n',
  ],
  ['预设脚本入口挂载：快捷按钮栏 + 魔法棒扩展菜单 + /hemini', '预设脚本入口挂载：正文底栏齿轮 + 魔法棒扩展菜单 + /hemini'],
  // 底栏：设置、收起改成图标（齿轮 + 眼睛），去掉 ×，底栏不能再被隐藏
  [
    ".qb-act {\n  height: 24px;\n  padding: 0 6px;\n  font-size: 12px;\n  color: var(--ink3);\n  transition: color .16s;\n}\n.qb-act:hover:enabled { color: var(--ink); }\n.qb-fold-row {\n  display: flex;\n  justify-content: flex-end;\n  padding: 2px 0;\n}\n",
    ".qb-act {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 26px;\n  height: 24px;\n  padding: 0;\n  color: var(--ink3);\n  transition: color .16s;\n}\n.qb-act:hover:enabled { color: var(--ink); }\n.qb-act:focus-visible { outline: 1px solid var(--brass); outline-offset: 1px; }\n.qb-act.hot { color: var(--rose); }\n.qb-act svg {\n  width: 15px;\n  height: 15px;\n  fill: none;\n  stroke: currentColor;\n  stroke-width: 1.25;\n  stroke-linecap: round;\n  stroke-linejoin: round;\n}\n.qb-right { gap: 2px; }\n/* 收起后只留齿轮和闭上的眼睛；上边距与展开时一致，眼睛原地闭上不跳位 */\n.qb-fold-row {\n  display: flex;\n  justify-content: flex-end;\n  align-items: center;\n  gap: 2px;\n  padding: 6px 2px 2px;\n  border-top: 1px solid transparent;\n}\n",
  ],
  [
    "\nconst quickBar = (() => {",
    "\n// 底栏与新手引导共用的线描小图标（描边跟随文字颜色）\n" +
    "const QB_ICON_GEAR = '<svg viewBox=\"0 0 16 16\" aria-hidden=\"true\"><circle cx=\"8\" cy=\"8\" r=\"5.5\" stroke-width=\"2.1\" stroke-dasharray=\"2.16 2.16\" stroke-linecap=\"butt\"/><circle cx=\"8\" cy=\"8\" r=\"4.15\"/><circle cx=\"8\" cy=\"8\" r=\"1.55\"/></svg>';\n" +
    "const QB_ICON_EYE = '<svg viewBox=\"0 0 16 16\" aria-hidden=\"true\"><path d=\"M1.6 8C3.5 4.9 5.7 3.5 8 3.5S12.5 4.9 14.4 8C12.5 11.1 10.3 12.5 8 12.5S3.5 11.1 1.6 8Z\"/><circle cx=\"8\" cy=\"8\" r=\"1.9\"/></svg>';\n" +
    "const QB_ICON_EYE_SHUT = '<svg viewBox=\"0 0 16 16\" aria-hidden=\"true\"><path d=\"M1.6 7.2C3.5 9.9 5.7 11 8 11S12.5 9.9 14.4 7.2\"/><path d=\"M3.7 9.4 2.7 10.9M6 10.7l-.5 1.7M10 10.7l.5 1.7M12.3 9.4l1 1.5\"/></svg>';\n" +
    "const QB_GEAR_BTN = '<button type=\"button\" class=\"qb-act\" data-qb=\"panel\" title=\"打开 Hemini 设置\" aria-label=\"打开 Hemini 设置\">' + QB_ICON_GEAR + '</button>';\n\n" +
    "const quickBar = (() => {",
  ],
  [
    "          '<button type=\"button\" class=\"qb-pill' + (lv > 0 ? ' hot' : '') + '\" data-qb=\"unfold\" title=\"展开亲密挡位与剧情总结快捷条\">' + esc(tag) + ' ▸</button>' +\n",
    "          QB_GEAR_BTN +\n          '<button type=\"button\" class=\"qb-act' + (lv > 0 ? ' hot' : '') + '\" data-qb=\"unfold\" title=\"展开底栏（' + esc(tag) + '）\" aria-label=\"展开底栏，' + esc(tag) + '\">' + QB_ICON_EYE_SHUT + '</button>' +\n",
  ],
  [
    "          '<button type=\"button\" class=\"qb-act\" data-qb=\"fold\" title=\"收起为小胶囊\">收起</button>' +\n          '<button type=\"button\" class=\"qb-act\" data-qb=\"panel\" title=\"打开 Hemini 完整设置面板\">设置</button>' +\n          '<button type=\"button\" class=\"qb-act\" data-qb=\"hide\" title=\"彻底隐藏快捷条（可在 Hemini 设置 → 辅助中重新开启）\" aria-label=\"隐藏底栏\">×</button>' +\n",
    "          QB_GEAR_BTN +\n          '<button type=\"button\" class=\"qb-act\" data-qb=\"fold\" title=\"收起底栏\" aria-label=\"收起底栏\">' + QB_ICON_EYE + '</button>' +\n",
  ],
  [
    "        if (act === 'hide') {\n          writeQuickBarVis(false);\n          unmount();\n          try { W.toastr && W.toastr.info('已隐藏正文底栏，可在「Hemini 设置 → 辅助」重新开启', 'Hemini'); } catch { }\n          return;\n        }\n",
    "",
  ],
  ["    if (!readQuickBarVis()) { unmount(); return; }\n", ""],
  // 设置面板“辅助”页里那个隐藏底栏的开关一并去掉
  ["  const qbVis = readQuickBarVis();\n", ""],
  [
    "      '<div class=\"set-row\">' +\n        '<div class=\"set-copy\"><span class=\"set-title\"><b>正文底栏快捷条</b><span class=\"tag brass\">默认</span></span><small>在最新一条回复底部附一条可收起的细线栏，免开面板直接切换 0·1·2·3 档、BDSM 开关与剧情总结；关闭可一键彻底隐藏。</small></div>' +\n        toggleSwitch('qbvis', qbVis, '正文底栏快捷条', false) +\n      '</div>' +\n",
    "",
  ],
  // 清理已废弃的底栏可见性残余代码与陈旧注释
  ["const QUICKBAR_VIS_KEY = 'hemini-quickbar-vis-v1';\n", ""],
  ["const readQuickBarVis = () => readBoolPref(QUICKBAR_VIS_KEY, true);\nconst writeQuickBarVis = v => writeBoolPref(QUICKBAR_VIS_KEY, !!v);\n", ""],
  [
    "  if (cmd === 'qbvis') {\n    const next = !readQuickBarVis();\n    writeQuickBarVis(next);\n    try { quickBar && quickBar.sync(); } catch { }\n    keep();\n    showToast(next ? '已开启正文底栏快捷条' : '已隐藏正文底栏快捷条', false);\n    return;\n  }\n",
    "",
  ],
  ["/* ── 分段切换条（破限 / 主题） ── */", "/* ── 分段切换条（通用 / 主题） ── */"],
  // 同步 TavernHelper 实时预设正则：存在 oai.extensions.regex_scripts 时也同步刷新，空列表不覆盖
  [
    "    // 3. 若正则仅通过 TavernHelper 暴露，也同步刷新\n" +
    "    const th = getTH();\n" +
    "    if (regexKeys.length && !(oai.extensions && Array.isArray(oai.extensions.regex_scripts)) && th && typeof th.replaceTavernRegexes === 'function' && typeof th.getTavernRegexes === 'function') {\n" +
    "      const cur = th.getTavernRegexes({ type: 'preset' }) || [];\n" +
    "      const next = cur.map(r => {\n" +
    "        const def = REGEX_DEFS.find(x => String(r.id || '') === x.id || String(r.script_name || '').includes(x.matchName));\n" +
    "        if (def && Object.prototype.hasOwnProperty.call(regexDiff, def.id)) return { ...r, enabled: !!regexDiff[def.id] };\n" +
    "        return r;\n" +
    "      });\n" +
    "      await th.replaceTavernRegexes(next, { type: 'preset' });\n" +
    "    }",
    "    // 3. 同步刷新 TavernHelper 实时预设正则\n" +
    "    const th = getTH();\n" +
    "    if (regexKeys.length && th && typeof th.replaceTavernRegexes === 'function' && typeof th.getTavernRegexes === 'function') {\n" +
    "      try {\n" +
    "        const cur = th.getTavernRegexes({ type: 'preset' }) || [];\n" +
    "        if (cur.length) {\n" +
    "          const next = cur.map(r => {\n" +
    "            const def = REGEX_DEFS.find(x => String(r.id || '') === x.id || String(r.script_name || '').includes(x.matchName));\n" +
    "            if (def && Object.prototype.hasOwnProperty.call(regexDiff, def.id)) return { ...r, enabled: !!regexDiff[def.id] };\n" +
    "            return r;\n" +
    "          });\n" +
    "          await th.replaceTavernRegexes(next, { type: 'preset' });\n" +
    "        }\n" +
    "      } catch { }\n" +
    "    }",
  ],
  // BDSM 偏好纳入 saved/draft 事务：点击“保存并应用”才落盘，“放弃”或关闭可完整撤销
  [
    "  const count = Object.keys(prompts).length + Object.keys(params).length + Object.keys(regexes).length;\n" +
    "  return { prompts, params, regexes, count, dirtyTabs };",
    "  const bdsmPrefChanged = typeof draft.bdsmPref === 'boolean' && typeof saved.bdsmPref === 'boolean' && draft.bdsmPref !== saved.bdsmPref;\n" +
    "  if (bdsmPrefChanged) dirtyTabs.add('intimate');\n" +
    "  const extraBdsm = bdsmPrefChanged && !Object.prototype.hasOwnProperty.call(prompts, 'hemini_r18_bdsm') ? 1 : 0;\n" +
    "  const count = Object.keys(prompts).length + Object.keys(params).length + Object.keys(regexes).length + extraBdsm;\n" +
    "  return { prompts, params, regexes, bdsmPrefChanged, count, dirtyTabs };",
  ],
  [
    "  const bdsmOn = lv === 3 ? !!p.hemini_r18_bdsm : readBdsmPref();",
    "  const bdsmOn = lv === 3 ? !!p.hemini_r18_bdsm : !!draft.bdsmPref;",
  ],
  [
    "  try {\n" +
    "    const res = await adapter.save(env, diff.prompts, diff.params, diff.regexes);\n" +
    "    saved = {\n" +
    "      prompts: { ...draft.prompts },\n" +
    "      params: { ...draft.params },\n" +
    "      regexes: { ...draft.regexes },\n" +
    "    };",
    "  try {\n" +
    "    const hasPresetDiff = Object.keys(diff.prompts).length || Object.keys(diff.params).length || Object.keys(diff.regexes).length;\n" +
    "    const res = hasPresetDiff ? await adapter.save(env, diff.prompts, diff.params, diff.regexes) : { note: '已保存偏好设置' };\n" +
    "    if (diff.bdsmPrefChanged || Object.prototype.hasOwnProperty.call(diff.prompts, 'hemini_r18_bdsm')) {\n" +
    "      writeBdsmPref(draft.bdsmPref);\n" +
    "    }\n" +
    "    saved = {\n" +
    "      prompts: { ...draft.prompts },\n" +
    "      params: { ...draft.params },\n" +
    "      regexes: { ...draft.regexes },\n" +
    "      bdsmPref: draft.bdsmPref,\n" +
    "    };",
  ],
  [
    "  if (cmd === 'r18lv') {\n" +
    "    const lv = Number(arg);\n" +
    "    applyR18Level(p, lv, readBdsmPref());\n" +
    "    keep();\n" +
    "    return;\n" +
    "  }\n" +
    "  if (cmd === 'r18bdsm') {\n" +
    "    const lv = getR18Level(p);\n" +
    "    const cur = lv === 3 ? !!p.hemini_r18_bdsm : readBdsmPref();\n" +
    "    const next = !cur;\n" +
    "    writeBdsmPref(next);\n" +
    "    if (lv === 3) p.hemini_r18_bdsm = next;\n" +
    "    keep();\n" +
    "    showToast(next ? '已开启 BDSM（3 档生效）' : '已关闭 BDSM（3 档将自动剔除）', false);\n" +
    "    return;\n" +
    "  }",
    "  if (cmd === 'r18lv') {\n" +
    "    const lv = Number(arg);\n" +
    "    applyR18Level(p, lv, !!draft.bdsmPref);\n" +
    "    keep();\n" +
    "    return;\n" +
    "  }\n" +
    "  if (cmd === 'r18bdsm') {\n" +
    "    const lv = getR18Level(p);\n" +
    "    const cur = lv === 3 ? !!p.hemini_r18_bdsm : !!draft.bdsmPref;\n" +
    "    const next = !cur;\n" +
    "    draft.bdsmPref = next;\n" +
    "    if (lv === 3) p.hemini_r18_bdsm = next;\n" +
    "    keep();\n" +
    "    return;\n" +
    "  }",
  ],
  [
    "  if (cmd === 'discard') {\n" +
    "    draft = {\n" +
    "      prompts: { ...saved.prompts },\n" +
    "      params: { ...saved.params },\n" +
    "      regexes: { ...saved.regexes },\n" +
    "    };",
    "  if (cmd === 'discard') {\n" +
    "    draft = {\n" +
    "      prompts: { ...saved.prompts },\n" +
    "      params: { ...saved.params },\n" +
    "      regexes: { ...saved.regexes },\n" +
    "      bdsmPref: saved.bdsmPref,\n" +
    "    };",
  ],
  [
    "        draft.prompts = { ...DEFAULT_PROMPTS };\n" +
    "        if (env.canWriteParams) draft.params = { ...DEFAULT_PARAMS };",
    "        draft.prompts = { ...DEFAULT_PROMPTS };\n" +
    "        draft.bdsmPref = true;\n" +
    "        if (env.canWriteParams) draft.params = { ...DEFAULT_PARAMS };",
  ],
  [
    "  saved = {\n" +
    "    prompts: { ...env.prompts },\n" +
    "    params: { ...env.params },\n" +
    "    regexes: { ...env.regexes },\n" +
    "  };\n" +
    "  draft = {\n" +
    "    prompts: { ...env.prompts },\n" +
    "    params: { ...env.params },\n" +
    "    regexes: { ...env.regexes },\n" +
    "  };",
    "  const initBdsm = getR18Level(env.prompts) === 3 ? !!env.prompts.hemini_r18_bdsm : readBdsmPref();\n" +
    "  saved = {\n" +
    "    prompts: { ...env.prompts },\n" +
    "    params: { ...env.params },\n" +
    "    regexes: { ...env.regexes },\n" +
    "    bdsmPref: initBdsm,\n" +
    "  };\n" +
    "  draft = {\n" +
    "    prompts: { ...env.prompts },\n" +
    "    params: { ...env.params },\n" +
    "    regexes: { ...env.regexes },\n" +
    "    bdsmPref: initBdsm,\n" +
    "  };",
  ],
  // 剧情总结引擎：删楼回溯时同步回退账本快照，撤销/清理/新总结/手动编辑统一按有效卷处理
  [
    "  function getStaleFutureVolumes(store, chatLen) {\n" +
    "    if (!store || !Array.isArray(store.volumes)) return [];\n" +
    "    return store.volumes.filter(v => v && typeof v.to === 'number' && v.to >= chatLen);\n" +
    "  }",
    "  function getStaleFutureVolumes(store, chatLen) {\n" +
    "    if (!store || !Array.isArray(store.volumes)) return [];\n" +
    "    return store.volumes.filter(v => v && typeof v.to === 'number' && v.to >= chatLen);\n" +
    "  }\n\n" +
    "  function effectiveLedger(store, chatLen) {\n" +
    "    if (!store) return emptyLedger();\n" +
    "    const stale = getStaleFutureVolumes(store, chatLen);\n" +
    "    if (stale.length) {\n" +
    "      const firstStale = stale.reduce((a, b) => (a.from <= b.from ? a : b));\n" +
    "      if (firstStale.prevLedger && typeof firstStale.prevLedger === 'object') {\n" +
    "        return { ...emptyLedger(), ...firstStale.prevLedger };\n" +
    "      }\n" +
    "      if (!getActiveVolumes(store, chatLen).length) return emptyLedger();\n" +
    "    }\n" +
    "    return { ...emptyLedger(), ...(store.ledger || {}) };\n" +
    "  }",
  ],
  [
    "  function buildArchiveText(store, chatLen) {\n" +
    "    if (!store) return '';\n" +
    "    const vols = getActiveVolumes(store, chatLen);\n" +
    "    const l = store.ledger || emptyLedger();",
    "  function buildArchiveText(store, chatLen) {\n" +
    "    if (!store) return '';\n" +
    "    const vols = getActiveVolumes(store, chatLen);\n" +
    "    const l = effectiveLedger(store, chatLen);",
  ],
  [
    "      const store = getStore(true);\n" +
    "      const prevLedger = { ...emptyLedger(), ...(store.ledger || {}) };",
    "      const store = getStore(true);\n" +
    "      const prevLedger = effectiveLedger(store, chat.length);",
  ],
  [
    "      store.ledger = mergedLedger;\n" +
    "      store.volumes.push({",
    "      store.volumes = getActiveVolumes(store, chat.length);\n" +
    "      store.ledger = mergedLedger;\n" +
    "      store.volumes.push({",
  ],
  [
    "  async function undoLastVolume() {\n" +
    "    if (busy) return;\n" +
    "    const ctx = getCtx();\n" +
    "    const chat = ctx && Array.isArray(ctx.chat) ? ctx.chat : [];\n" +
    "    const store = getStore(false);\n" +
    "    if (!ctx || !store || !store.volumes.length) return;\n" +
    "    const vol = store.volumes.pop();",
    "  async function undoLastVolume() {\n" +
    "    if (busy) return;\n" +
    "    const ctx = getCtx();\n" +
    "    const chat = ctx && Array.isArray(ctx.chat) ? ctx.chat : [];\n" +
    "    const store = getStore(false);\n" +
    "    if (!ctx || !store || !store.volumes.length) return;\n" +
    "    const stale = getStaleFutureVolumes(store, chat.length);\n" +
    "    if (stale.length) {\n" +
    "      store.ledger = effectiveLedger(store, chat.length);\n" +
    "      store.volumes = getActiveVolumes(store, chat.length);\n" +
    "    }\n" +
    "    if (!store.volumes.length) {\n" +
    "      await persistChatAndMeta(ctx);\n" +
    "      syncInjection();\n" +
    "      setModalStatus('已清理失效未来卷并回退账本状态', false);\n" +
    "      try { quickBar.renderOnly(); } catch { }\n" +
    "      renderModal();\n" +
    "      return;\n" +
    "    }\n" +
    "    const vol = store.volumes.pop();",
  ],
  [
    "  async function pruneFutureVolumes() {\n" +
    "    const ctx = getCtx();\n" +
    "    const chat = ctx && Array.isArray(ctx.chat) ? ctx.chat : [];\n" +
    "    const store = getStore(false);\n" +
    "    if (!ctx || !store) return;\n" +
    "    const before = store.volumes.length;\n" +
    "    store.volumes = getActiveVolumes(store, chat.length);\n" +
    "    await persistChatAndMeta(ctx);\n" +
    "    syncInjection();\n" +
    "    setModalStatus('已清理 ' + (before - store.volumes.length) + ' 条失效未来卷', false);",
    "  async function pruneFutureVolumes() {\n" +
    "    const ctx = getCtx();\n" +
    "    const chat = ctx && Array.isArray(ctx.chat) ? ctx.chat : [];\n" +
    "    const store = getStore(false);\n" +
    "    if (!ctx || !store) return;\n" +
    "    const rolledLedger = effectiveLedger(store, chat.length);\n" +
    "    const before = store.volumes.length;\n" +
    "    store.volumes = getActiveVolumes(store, chat.length);\n" +
    "    if (store.volumes.length !== before) store.ledger = rolledLedger;\n" +
    "    await persistChatAndMeta(ctx);\n" +
    "    syncInjection();\n" +
    "    setModalStatus('已清理 ' + (before - store.volumes.length) + ' 条失效未来卷并回退账本', false);",
  ],
  [
    "    store.ledger = nextLedger;\n" +
    "    for (const v of store.volumes) {\n" +
    "      const ta = modalRoot.querySelector('textarea[data-vol=\"' + v.id + '\"]');\n" +
    "      if (ta) v.summary = ta.value.trim();\n" +
    "    }\n" +
    "    await persistChatAndMeta(ctx);\n" +
    "    syncInjection();\n" +
    "    setModalStatus('手动修改已保存到当前聊天档案并同步注入', false);\n" +
    "    try { quickBar.renderOnly(); } catch { }",
    "    const chat = Array.isArray(ctx.chat) ? ctx.chat : [];\n" +
    "    if (getStaleFutureVolumes(store, chat.length).length) {\n" +
    "      store.volumes = getActiveVolumes(store, chat.length);\n" +
    "    }\n" +
    "    store.ledger = nextLedger;\n" +
    "    for (const v of store.volumes) {\n" +
    "      const ta = modalRoot.querySelector('textarea[data-vol=\"' + v.id + '\"]');\n" +
    "      if (ta) v.summary = ta.value.trim();\n" +
    "    }\n" +
    "    await persistChatAndMeta(ctx);\n" +
    "    syncInjection();\n" +
    "    setModalStatus('手动修改已保存到当前聊天档案并同步注入', false);\n" +
    "    try { quickBar.renderOnly(); } catch { }\n" +
    "    renderModal();",
  ],
  [
    "    const vols = getActiveVolumes(store, chat.length);\n" +
    "    const profiles = listConnectionProfiles();",
    "    const vols = getActiveVolumes(store, chat.length);\n" +
    "    const effLedger = effectiveLedger(store, chat.length);\n" +
    "    const profiles = listConnectionProfiles();",
  ],
  [
    "        '<textarea data-ledger=\"' + k + '\" placeholder=\"' + esc(ph) + '\">' + esc((store.ledger && store.ledger[k]) || '') + '</textarea>' +",
    "        '<textarea data-ledger=\"' + k + '\" placeholder=\"' + esc(ph) + '\">' + esc(effLedger[k] || '') + '</textarea>' +",
  ],
  [
    "  return { start, syncInjection, getBadge, openModal, closeModal, summarizeNow, undoLastVolume, repairHiddenFloors, readCfg, writeCfg, updateCfg, listProfiles: listConnectionProfiles };",
    "  return { start, syncInjection, getBadge, openModal, closeModal, summarizeNow, undoLastVolume, pruneFutureVolumes, repairHiddenFloors, buildArchiveText, readCfg, writeCfg, updateCfg, listProfiles: listConnectionProfiles };",
  ],
];

function patchPanel(js) {
  let out = js;
  for (const [from, to] of PANEL_PATCHES) {
    if (from instanceof RegExp) {
      must(from.test(out), `设置面板：找不到 ${from}`);
      out = out.replace(from, to);
      continue;
    }
    const n = out.split(from).length - 1;
    must(n === 1, `设置面板：“${from.slice(0, 40)}…”出现了 ${n} 次（应为 1 次）`);
    out = out.replace(from, to);
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 八、组装预设
 * ------------------------------------------------------------------ */
const preset = JSON.parse(read('base/Hemini.base.json'));
const oldRx = preset.extensions.regex_scripts;
const keepSensitive = oldRx.find((r) => r.id === id(4));
must(!!keepSensitive, '底稿里找不到“反代敏感词防误拦”正则');
for (const s of scripts) {
  const old = oldRx.find((r) => r.id === s.id);
  if (old && old.disabled !== s.disabled && s.id !== id(7)) must(false, `${s.scriptName}：启用状态和底稿不同`);
}
preset.extensions.regex_scripts = [...scripts, keepSensitive];

for (const p of TEXT_PATCHES) {
  const prompt = preset.prompts.find((x) => x.identifier === p.where);
  const n = prompt.content.split(p.from).length - 1;
  must(n === 1, `提示词 ${p.where}：要替换的句子出现了 ${n} 次`);
  prompt.content = prompt.content.replace(p.from, p.to);
}
// 3 档与 BDSM 与 R18 底座/1/2 档统一按深度 2 顺序注入（900..904）
for (const [ident, order] of [['hemini_r18_gear_3_wild', 903], ['hemini_r18_bdsm', 904]]) {
  const pr = preset.prompts.find((x) => x.identifier === ident);
  must(!!pr, `提示词：找不到 ${ident}`);
  if (pr) {
    pr.injection_position = 1;
    pr.injection_depth = 2;
    pr.injection_order = order;
  }
}
must(!preset.prompts.some((x) => x.identifier === CLOCK_PROMPT_ID), '底稿里已经有时间栏条目');
const optIdx = preset.prompts.findIndex((x) => x.identifier === 'addon_guided_options');
preset.prompts.splice(optIdx + 1, 0, CLOCK_PROMPT);
for (const po of preset.prompt_order) {
  const i = po.order.findIndex((x) => x.identifier === 'addon_guided_options');
  must(i >= 0, `prompt_order(${po.character_id}) 里找不到引导选项`);
  po.order.splice(i + 1, 0, { identifier: CLOCK_PROMPT_ID, enabled: true });
}
const panelScript = preset.extensions?.tavern_helper?.scripts?.[0];
must(!!panelScript && typeof panelScript.content === 'string', '底稿里找不到酒馆助手设置面板脚本（extensions.tavern_helper.scripts[0]）');
panelScript.content = patchPanel(panelScript.content);
panelScript.button = { enabled: false, buttons: [] };
panelScript.info = `Hemini ${VER.version} 潮痕设置面板（正文底栏齿轮 / 魔法棒扩展菜单 / /hemini）`;

// 用户把它叫“思维链”，不叫“场记单”：所有看得到的地方统一改名（内部 id 如 hemini_slate_cot 不动，免得已有开关失效）
const rename = (t) => String(t).replace(/场记单 CoT/g, '思维链').replace(/场记单/g, '思维链');
for (const pr of preset.prompts) {
  if (pr.name) pr.name = rename(pr.name);
  if (typeof pr.content === 'string') pr.content = rename(pr.content);
}
panelScript.content = rename(panelScript.content);

// 新手引导 + 自动更新模块：拼进设置面板脚本的尾部（同一个闭包里，跟着面板一起装卸）
{
  const tail = '})();';
  const pc = panelScript.content.trimEnd();
  must(pc.endsWith(tail), '设置面板：脚本结尾不是 })();，没法接入扩展模块');
  must(!pc.includes('GUIDE_HOST_ID'), '设置面板：底稿里已经有一份新手引导了');
  must(!pc.includes('UPDATE_AUTO_KEY'), '设置面板：底稿里已经有一份自动更新模块了');
  panelScript.content = pc.slice(0, -tail.length)
    + '\n' + read('src/guide.js').trimEnd()
    + '\n\n' + read('src/updater.js').trimEnd()
    + '\n' + tail + '\n';
  try { new vm.Script(panelScript.content, { filename: '设置面板.js' }); }
  catch (err) { must(false, '设置面板（含新手引导与更新模块）语法错误：' + err.message); }
}
for (const r of preset.extensions.regex_scripts) r.scriptName = rename(r.scriptName);

if (problems.length) {
  console.error('构建中止，发现问题：\n- ' + problems.join('\n- '));
  process.exit(1);
}

const json = JSON.stringify(preset, null, 4);
JSON.parse(json);
if (json.includes('场记单')) { console.error('构建中止：预设里还有“场记单”字样'); process.exit(1); }
const jsonBuf = Buffer.from(json, 'utf8');
const sha256 = crypto.createHash('sha256').update(jsonBuf).digest('hex');
const manifest = {
  schema: 1,
  name: VER.name,
  version: VER.version,
  panelVersion: VER.panelVersion,
  releasedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
  file: PRESET_FILENAME,
  sha256,
  size: jsonBuf.length,
  changelog: VER.changelog,
  releaseUrl: `https://github.com/${VER.repo}/releases`,
};

write(`dist/${PRESET_FILENAME}`, json);
write('dist/manifest.json', JSON.stringify(manifest, null, 2) + '\n');
write('dist/Hemini美化.regex.json', JSON.stringify(scripts, null, 2) + '\n');
write('dist/设置面板.js', panelScript.content);
write('preview/scripts.json', JSON.stringify(preset.extensions.regex_scripts, null, 2));
if (WRITE_BACK) {
  fs.writeFileSync(TARGET, json);
}

const kb = (s) => (Buffer.byteLength(s) / 1024).toFixed(1) + ' KB';
console.log('构建完成');
console.log(`  版本 ${VER.name} v${VER.version}（面板 v${VER.panelVersion}）· SHA-256 ${sha256.slice(0, 12)}…`);
console.log(`  界面样式表 ${kb(componentsCss)} · 正文美化 ${kb(proseCss)} · 选项页 ${kb(OPTIONS_PAGE)}`);
console.log(`  正则 ${preset.extensions.regex_scripts.length} 条 · 预设 ${kb(json)}${WRITE_BACK ? ' · 已写回 ' + TARGET : '（未写回，加 --write 写回）'}`);
