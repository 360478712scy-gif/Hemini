// Hemini 美化 · 构建脚本
// 用法：node build.mjs            → 只构建并自检，写 dist/ 与预览页
//       node build.mjs --write    → 另外把结果写回 ../Hemini-<version>.json（以 base/ 里的原版为底，可重复运行）
//
// 做的事：
// 1. 读 src/ 里可读的样式与选项页，生成钟点/时辰规则，压缩；
// 2. 拼出全部显示正则（保留原有正则的 id，设置面板靠 id 找它们）；
// 3. 逐条检查“酒馆显示流程会破坏什么”（规则见下方 must()）；
// 4. 给预设加「时间栏」提示词条目，给设置面板加对应开关、更新过时的说明；
// 5. 写出 dist/（单独导入用的正则 JSON）和 preview/（离线预览数据）。

import fs from 'node:fs';
import { applyLayout } from './panel-layout.mjs';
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
// 仅给酒馆自动解析后移出正文的五栏使用，模板和字体沿用同一份源文件。
const slateSource = read('src/components.css');
const slateParts = ['.hm-clock {', '\n.hm-slate {', '.hm-slate-live .hm-sl-sum {', '@media (prefers-reduced-motion:', '@@HOURS@@']
  .map(mark => slateSource.indexOf(mark));
must(slateParts.every((pos, i) => pos > (slateParts[i - 1] ?? 0)), '缺少思维链样式边界');
const slateCss = minifyCss(slateSource.slice(0, slateParts[0]) + slateSource.slice(slateParts[1], slateParts[2]) +
  slateSource.slice(slateParts[3], slateParts[4]));
const slateRows = ['局势', '因果', '黑箱', '活人', '镜头'].map(k => SLATE_ROW_HTML.replaceAll('$1', k).replace('$2', '')).join('');
const parsedSlate = '<style>' + slateCss + '</style>' + SLATE_HTML.replace('$1', slateRows);
const VO_HTML = '<div class="hm-vo"><span class="hm-vo-who">$1</span><span class="hm-vo-say">$2</span></div>';
// 遮盖的心声：收成一行「人名 · 心声 ···」的折叠块（三颗小点轮流呼吸），点开才看内容；「· 心声」由样式表补在人名后面
const VEIL_HTML = '<details class="hm-vo hm-vo-veil"><summary class="hm-vo-sum"><span class="hm-vo-who">$1</span><span class="hm-vo-dots" aria-hidden="true"><i></i><i></i><i></i></span></summary><span class="hm-vo-say">$2</span></details>';
const LOG_ROW_HTML = '<span class="hm-lg-row"><b class="hm-lg-who">$1<small class="hm-lg-note">$2</small></b><span class="hm-lg-say">$3</span></span>';
const LOG_HTML = '<div class="hm-log"><div class="hm-lg-hd">独白</div><div class="hm-lg-body">$1</div></div>';
const PAST_HTML = '<details class="hm-past"><summary class="hm-past-sum">当时的选项</summary><div class="hm-past-list">$1$2</div></details>';

// 面板固定模板只编入宿主页脚本，显示正则不再携带网页、样式或脚本。
const OPTIONS_VIEW = read('src/options.html').trim()
  .replace(/<style>([\s\S]*?)<\/style>/, (_, css) => '<style>' + minifyCss(css) + '</style>');
must(!/<script\b|@@RAW@@|\$1/.test(OPTIONS_VIEW), '选项模板只允许静态结构和样式');
const OPTIONS_PAGE = '<div class="hm-options" data-hemini-options="1">$1$2</div>';
// 只把普通文字和无属性的选项标签交给 Markdown。复杂标记不原样插入 HTML。
const OPTIONS_BLOCK = '<options(?=[\\s>])[^<>]*>(?:((?:[^<>{}]|<\\/?option\\s*>|<br\\s*\\/?>|<\\/script\\s*>)*?)|(?:(?!<\\/options\\s*>)[\\s\\S])*)<\\/options\\s*>';
const optionTrim = ['\x60\x60\x60html', '\x60', '~~~', '</script>'];

/* ------------------------------------------------------------------ *
 * 四、正则清单（顺序就是执行顺序）
 * ------------------------------------------------------------------ */
const FENCE_OPEN = '(?:```[a-zA-Z]*\\s*)?';
const FENCE_CLOSE = '(?:\\s*```)?';
// 选项两边可能紧挨独立的状态栏。只移除成对包住选项的围栏，不能单吃下一块的开头。
// 酒馆把未匹配的捕获组换成空串，$1 是有围栏的选项，$2 是裸选项。
// 两个完整页面夹着裸选项时，后一页的无语言标记围栏也不能当作选项的收尾。
const withOptionFence = block => '/(?:```[a-zA-Z]*\\s*' + block + '\\s*```(?![\\w`]|\\s*<(?:!doctype\\s+html|html)\\b)|' + block + ')/gi';
const optionFind = withOptionFence(OPTIONS_BLOCK);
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
// 楼层里只要有代码块（比如卡片自己的代码），它会把整楼 HTML 当成完整网页重新解析，
// 排在最前面的 <style> 会被浏览器挪进 <head> 后丢掉；前面先有一个元素，<style> 就留在正文里。
const PARTIAL_TAGS = [...new Set(['clock', 'mind_veil', 'mind_log', 'options', 'thinking']
  .flatMap(t => Array.from(t, (_, i) => t.slice(0, i + 1))))].join('|');
// 只收起未完成的内心或选项。遇到卡片的下一个独立标签就停，内部选项和行内排版除外。
const panelEdge = String.raw`<(?!(?:option|options|mind_log|br|p|b|i|u|em|strong|span|small|s|code|a)(?=[\s/>]))[a-z_\u3400-\u9fff][\w.\-:\u3400-\u9fff]*(?=[\s/>])`;
const optionOpen = String.raw`<options(?=[\s>])(?![^<>]*\/\s*>)`;
const hideUnfinished = (open, tag, edge) =>
  open + String.raw`[^<>]*>(?:(?!<\/${tag}\s*>|${edge})[\s\S])*(?=$|${edge})`;
const liveTail = [
  String.raw`<(clock|mind_veil|mind)(?=[\s>])[^>]*>[^<>\r\n]*(?:<\/\1\s*>|$)`,
  hideUnfinished(String.raw`<mind_log\b`, 'mind_log', optionOpen + '|' + panelEdge),
  hideUnfinished(optionOpen, 'options', panelEdge),
  String.raw`<\/?(?:${PARTIAL_TAGS})$`,
].join('|');
const timeEdge = String.raw`<(clock|scene_time)>[^|｜<>\r\n]+(?:[|｜][^|｜<>\r\n]+){3}<\/\1>`;
const storyEdge = String.raw`<(?:game|story_body)>|<now_plot>(?=[\s\S]+?<\/now_plot>\s*(?:$|<(?:action|options|mind(?:_veil|_log)?|UpdateVariable|StatusPlaceHolderImpl|events|update|summary|status)(?=[\s/>])))`;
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
  // 遗漏结束标签时，明确的下一行四字段时间栏/正文外框是可恢复的边界。其余思考残片继续隐藏。
  display({ id: id(5), scriptName: 'Hemini · 流式思考防闪屏',
    findRegex: String.raw`/<(?:think|thinking)\b[^>]*>(?:(?!<\/(?:think|thinking)\s*>)[\s\S])*?(?=\r?\n[ \t]*(?:${timeEdge}|${storyEdge})|$)/gi`, replaceString: `\n${SLATE_LIVE_HTML}\n` }),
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
    findRegex: withOptionFence('<options(?=[\\s>])[^<>]*>(?:(?!<\\/options\\s*>)[\\s\\S])*<\\/options\\s*>'), replaceString: '' }),
  display({ id: id(3), scriptName: 'Hemini · 引导行动选项面板', maxDepth: 0, trimStrings: optionTrim,
    findRegex: optionFind,
    replaceString: '\n\n' + OPTIONS_PAGE + '\n\n' }),
  display({ id: id(18), scriptName: 'Hemini · 历史楼层选项（只读）', minDepth: 1, trimStrings: optionTrim,
    findRegex: optionFind, replaceString: '\n\n' + PAST_HTML + '\n' }),
  display({ id: id(19), scriptName: 'Hemini · 流式标签防闪屏',
    // 严格模板未识别的已闭合标签只隐藏标签本身及其内容，不能吞掉后文。
    findRegex: '/' + liveTail + '/gi', replaceString: '' }),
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

const COT_FULL_PROMPT_ID = 'hemini_cot_full_mode';
const COT_FULL_PROMPT = {
  identifier: COT_FULL_PROMPT_ID,
  name: '🧠 纯思维链全权思考（关闭原生思考时启用）',
  role: 'system',
  content: [
    '<cot_full_mode>',
    '【全权思维链模式（已关闭模型原生思考）】',
    '当前关闭了模型内部原生思考，由 <think>...</think> 思维链全权承担回忆、核对与导演规划：',
    '1. 在写 5 栏前可先用 2～4 句简短自检回顾长历史关键事实、人物当前状态、位置关系与世界书/角色卡核心规则，再逐栏填实【局势】【因果】【黑箱】【活人】【镜头】。',
    '2. 篇幅上限放宽至 750 字（按本轮复杂度伸缩，简单单人局 200～350 字写清即止，复杂多角色或变量局写透），保持电报体要点；闭合 </think> 后顺次接时间栏（若开启）与正文。',
    '</cot_full_mode>',
  ].join('\n'),
  system_prompt: false,
  marker: false,
  injection_position: 0,
  injection_depth: 4,
  injection_order: 100,
  forbid_overrides: false,
  enabled: false,
};

const MVU_PROMPT_ID = 'addon_mvu_force';
const MVU_PROMPT = {
  identifier: MVU_PROMPT_ID,
  name: '🧩 MVU / 状态栏强制输出',
  role: 'system',
  content: [
    "<mvu_force_output>",
    "【角色卡与世界书 MVU / 状态栏 / 插图同步协议】",
    "当前对局启用角色卡自带变量系统、轻前端状态栏或插图规则：",
    "1. 逐项对账变化：生成前通读角色卡与世界书中的当前变量、更新公式、字段路径与插图触发条件，将本轮实际发生的时间推移、地点切换、物品得失、状态增减、关系推进与事件标记如实入账；确有变动的字段随本轮剧情更新，避免整块照抄上一楼旧数据，未发生变动的字段保持原值。",
    "2. 数值变动克制有据：好感、信任、体力、金钱、进度等数值优先遵循原卡设定的增减公式与阈值；未写明幅度时按事件分量做小步梯度变化，日常互动轻幅波动，重大转折再给对应跨度，避免无铺垫的单轮暴涨或跳档。",
    "3. 文本栏位与插图同步：衣着、伤势、心情、当前动作等文本状态栏及卡片约定的插图/立绘/场景图片标签，统一对齐本轮收笔时的最新画面与角色状态，长对话中同样每轮按规完整输出，避免中途遗漏。",
    "4. 完整闭合与顺次共存：照原卡与世界书约定的标签名、语法格式与摆放位置，完整输出对应的变量更新块（如 <UpdateVariable>、<Analysis>、<JSONPatch>、_.set(...) 等）、状态栏占位（如 <StatusPlaceHolderImpl/>、<status> 等）及插图代码，起止标签与括号全部闭合；与本预设的 <think>、<clock>、<options> 顺次共存，正文与 <options> 结束后继续补齐卡片要求的末尾结构。",
    "</mvu_force_output>",
  ].join('\n'),
  system_prompt: false,
  marker: false,
  injection_position: 0,
  injection_depth: 4,
  injection_order: 100,
  forbid_overrides: false,
  enabled: false,
};

const DUAL_POV_PROMPT_ID = "hemini_pov_dual";
const DUAL_POV_PROMPT = {
  identifier: DUAL_POV_PROMPT_ID,
  name: "👁️ 双视角（主角与重要角色）",
  role: 'system',
  content: [
    "<pov_dual>",
    "【双视角叙事：玩家主视角 + 剧情核心角色主视角】",
    "本条目与叙事人称（第一/第二/第三人称或随卡）相互独立，开启后覆盖“仅跟拍玩家单侧镜头”的限制，允许单轮在两条独立主视角间切换，同时严格维持双方各自的物理限知边界：",
    "1. 双视角主体与人称分工：",
    "   - 玩家主视角：以 {{user}} 为镜头中心，沿用当前开启的人称挡位（未开则随角色卡默认人称），紧贴主角所见所闻与当下行动展开。",
    "   - 另一重要角色主视角：自动锚定当前角色卡或本段剧情中与主角形成核心戏眼、秘密牵扯、对手博弈或暗线推进的另一位重要角色（例如核心同伴、关键对手、关系另一方或正在暗中推动局势的人物）；切入该视角时统一以该角色姓名或“他/她”近距离跟拍其所处现场、五感细节与当下盘算，避免与玩家人称混用。",
    "2. 读者可见、角色彼此限知：双视角的核心张力来自信息不对称。镜头可以切往玩家不在场的异地场景、私下会面或背着对方展开的平行行动，让读者同时看到两边实情；但故事内的两位视角角色仍只掌握各自亲眼所见、亲耳所闻或确有传话渠道得来的信息——玩家角色不会凭空知晓另一侧暗中发生的事，另一视角角色也不会窥探到主角未说出口的心理与隐藏底牌，思维链【黑箱】分别为两侧把关。",
    "3. 切镜时机与篇幅纪律：当剧情存在平行暗线、异地同步事件、私下交易/互动或强烈的同场认知反差时，用空行自然换场并在新段首句直接点明人物与地点完成切镜（不额外套标签框，以免破坏排版）；若本轮事件完全聚焦单侧且无平行推进价值，保持单视角即可，不必为拆而拆。双视角共享当前字数上限与推进节奏，合写总篇幅仍控在设定上限内。",
    "</pov_dual>",
  ].join('\n'),
  system_prompt: false,
  marker: false,
  injection_position: 0,
  injection_depth: 4,
  injection_order: 100,
  forbid_overrides: false,
  enabled: false,
};

const TEXT_PATCHES = [
  {
    where: 'main',
    from: '“{{user}}”为玩家所控主视角角色。',
    to: '玩家所控主视角角色默认对应 {{user}}；若角色卡、开局建角或当前剧情已为玩家角色另行设定姓名与身份（如创角档案中的主角名），全文统一沿用该设定姓名，与客户端用户名区分开；若客户端用户名被用作独立配角，则按配角对待。',
  },
  {
    where: "main",
    from: "不输出开头应答，不给正文套 <game>、<content>、<now_plot> 等多余外框（角色卡强制要求除外）。若开启场记单则先输出 <think>...</think>；随后直接输出正文；若开启文末独白则置于正文之后；若开启引导选项，须在末尾另起新行输出裸 <options>...</options> 标签块（严禁套代码块反引号），未开启则不输出 <options>；若角色卡要求附带 <events> 等末尾结算标签，一律置于整条回复最末尾。",
    to: "不输出开头应答；若当前角色卡或世界书规定了变量更新块、状态栏、插图/媒体标签或专用格式（如 <UpdateVariable>、<StatusPlaceHolderImpl/>、<status>、<events> 或卡片约定的图片代码等），照卡片与世界书约定的格式和位置每轮完整输出，并按本轮实际剧情如实刷新变动字段与对应画面（不照抄上楼旧值，不因长聊漏写），与本预设标签顺次共存；未规定外框时直接输出干净正文。若开启思维链则先输出 <think>...</think>；若开启时间栏则随后单独一行输出 <clock>...</clock>；随后直接输出正文（若卡片规定了前置状态块或插图则顺次放好）；若开启文末独白则置于正文之后；若开启引导选项，另起新行输出裸 <options>...</options> 标签块（不套代码块反引号），未开启则不输出 <options>；若角色卡或世界书要求附带变量更新、状态栏、插图或 <events> 等末尾结算块，置于整条回复最末尾。",
  },
  {
    where: 'hemini_pace_very_slow',
    from: '若 {{user}} 本轮明确要求跨时段、赶路、换场或让某人离开，优先落实玩家明确指令，抵达新节点后再恢复本挡位节奏。',
    to: '若 {{user}} 本轮明确写出跨时段、赶路、换场、人物入场/离场或具体动作与情节走向，优先把玩家写出的动作与情节完整落进正文，抵达新节点后再恢复本挡位节奏。',
  },
  {
    where: 'hemini_pace_slow',
    from: '若 {{user}} 本轮明确要求跨时段、赶路、换场或让某人离开，优先落实玩家明确指令，抵达新节点后再恢复本挡位节奏。',
    to: '若 {{user}} 本轮明确写出跨时段、赶路、换场、人物入场/离场或具体动作与情节走向，优先把玩家写出的动作与情节完整落进正文，抵达新节点后再恢复本挡位节奏。',
  },
  {
    where: 'hemini_pace_normal',
    from: '若 {{user}} 本轮明确要求跨时段、赶路、换场或让某人离开，优先落实玩家明确指令，抵达新节点后再恢复本挡位节奏。',
    to: '若 {{user}} 本轮明确写出跨时段、赶路、换场、人物入场/离场或具体动作与情节走向，优先把玩家写出的动作与情节完整落进正文，抵达新节点后再恢复本挡位节奏。',
  },
  {
    where: "craft_anti_cliche_kinematics",
    from: "禁止用“语气、口吻、声音、声线、语调”给台词贴标签（如“声音带着一丝不容置疑”“听不出喜怒”“语气平静却藏着冷意”），禁止类比声述（如“像在谈论天气”“仿佛只是在陈述事实”），禁止在台词前后例行套用“温和地说”“淡淡应道”“冷冷开口”等定性副词；语气完全交给台词措辞与具体动作。",
    to: "禁止用“语气、口吻、声音、嗓音、声线、语调”给台词贴标签（含短尾变体如“嗓音低沉/干脆”“语气平直/放平”“语调利索”“声音带着一丝不容置疑”“听不出喜怒”），禁止类比声述（如“像在谈论天气”“仿佛只是在陈述事实”），禁止在台词前后例行套用“温和地说”“淡淡应道”“冷冷开口”等定性副词；语气完全交给台词措辞与具体动作。",
  },
  {
    where: "craft_anti_cliche_kinematics",
    from: "常规动作与神态描写禁止依赖“微微、轻轻、缓缓、稳稳、淡淡、静静、悄然、不由自主、下意识”这类惯性弱修饰词凑节奏；直接用准确动词与具体受力落笔（如捞、扣、抵、推开、别过脸），只在动作轻重确实改变对方反应或局面时才交代方式。",
    to: "常规动作与神态描写禁止依赖“微微、轻轻、缓缓、稳稳、淡淡、静静、悄然、不由自主、下意识”及“微抬/微沉、一滞、懒洋洋地、轻巧地、慢悠悠地、居高临下地扫了眼”这类惯性修饰词凑节奏；直接用准确动词与具体受力落笔（如捞、扣、抵、推开、别过脸），只在动作轻重确实改变对方反应或局面时才交代方式。",
  },
  {
    where: "craft_anti_cliche_kinematics",
    from: "禁止“指节泛白/发白、骨节泛白、掌心掐出印子、青筋暴起、瞳孔骤缩/微缩、眸色一沉/微闪、喉结滚动、呼吸一滞、倒吸凉气、心跳漏拍、浑身一震、身子一僵、嘴角勾起弧度、似笑非笑、邪魅一笑、脊背发凉、生理性泪水、空气仿佛凝固、死一般的寂静”。攥紧、转身、闭嘴等可见动作本身可写，但止于动作本身，不追加皮肤、骨骼或内脏观感。",
    to: "禁止“指节泛白/发白、骨节泛白、掌心掐出印子、青筋暴起、瞳孔骤缩/微缩、眸色一沉/微闪、喉结滚动、呼吸一滞、倒吸凉气、心跳漏拍、浑身一震、身子一僵、扬起/勾起/浮起一抹……的笑或弧度、似笑非笑、邪魅一笑、脊背发凉、生理性泪水、空气仿佛凝固、死一般的寂静”。攥紧、转身、闭嘴等可见动作本身可写，但止于动作本身，不追加皮肤、骨骼或内脏观感。\n   - 不用通用网文挑衅与嘴硬套话（如“怎么，光靠……就想打发我？”“待会儿可别哭着求饶”“这么急着找死吗”“就这点本事”“胆子倒不小”）；角色放狠话、嘲讽或调情时，扣住各自身份、眼下筹码与具体场景开口，不套现成呛人模板。",
  },
  {
    where: "craft_anti_cliche_kinematics",
    from: "在最后一句对白、具体动作或当下画面定格处直接停笔，严禁写“夜晚才刚刚开始”“风暴正在酝酿”等总结升华尾句，亦严禁在正文末尾冒出“是要A，还是B，全看你此刻的选择/全在你一念之间”式系统选项腔。",
    to: "正文在最后一句对白、具体动作或当下画面定格处利落收笔（后续若有卡片或世界书要求的变量更新块、状态栏、插图或选项块照常接续），不写“夜晚才刚刚开始”“风暴正在酝酿”等总结升华尾句，也不在正文末尾冒出“是要A，还是B，全看你此刻的选择/全在你一念之间”式系统选项腔。\n   - 角色提议或推动局面时，直接陈述判断、开出条件或先做半步动作，由双方互动自然推进；仅当角色因真实信息差需要核实未知事实时，把问句放在对话中段并顺势承接下文。正文最后一句（含角色对白）落定于具体动作、陈述台词或现场变化，不以问号（？/?）收尾，也不用等待表态的陈述式催答收尾。",
  },
  {
    where: "craft_anti_cliche_kinematics",
    from: "严禁换词重演上一楼结尾已经落定的旧画面或旧台词；未开启【复述玩家对话】时，开篇直接从下一拍新变化起笔。",
    to: "增量叙事与跨轮推进：每段只写尚未表达的新信息、新动作或新局面，同一层意思写透一次即向下推进；开篇直接承接下一拍新变化（开启【复述玩家对话】时用一两句利落带入）。连续几轮互动相近或动作变化不大时，直接推进局面变化——旧反应一笔带过，改用简短回应、转手推进手头事务、让态度或条件实质进退一格，或引入现场与旁人的新动静破局，本拍写清即收笔。",
  },
  {
    where: "craft_anti_cliche_kinematics",
    from: "   - 固定外貌只在初见或与动作相关时点出一两处，不每轮重复刷，不写身高三围数字。\n   - 全程锁定人物朝向、距离与双手占用状态，腾手做事须有放下或换手过渡，器物与衣料不凭空闪现。",
    to: "   - 存量特征按变化触发：人物固定外貌、已穿衣物配饰、持续中的身体状态及个人固定小动作，仅在初见、换装、脱穿、弄脏受损、直接受力或状态实质改变时写一笔（不写身高三围数字）；状态未变时（即使状态栏或设定每轮列出）直接跳过存量描写，把篇幅留给当前交互与新变化。\n   - 空间与动作连续：保持人物朝向、距离与双手占用状态前后一致，腾手做事带出放下或换手过渡，手中器物按实际归属流转。",
  },
  {
    where: 'hemini_slate_cot',
    from: '闭合 </think> 后立刻紧接正文第一句。',
    to: '闭合 </think> 后紧接时间栏（若开启）、角色卡前置状态块（若有）与正文第一句。',
  },
  {
    where: "hemini_slate_cot",
    from: "【局势】当前时间/地点与上拍衔接（谁在哪、手里拿着什么、距离）；先核对前文已公开事实、关键器物名称/余量与技能/资源消耗账本（避免称谓、器物或余额前后穿帮）；核对抢话挡位（防抢话/半抢话/抢话）、复述开关与推进速度挡位（极慢/慢速/标准/快速），先写死本轮时间跨度上限、是否允许换场或角色离场，以及精确的停笔节点。",
    to: "【局势】核对当前时间地点、上拍衔接（谁在哪、距离、手持物）、前文公开事实、本场涉及的已激活世界书核心规则/专名、器物余量与状态栏/插图约定，作为后台连续性底账（正文只呈现本轮新变化）；定好本轮节拍数、时间跨度、是否换场与不超字数的精确停笔节点。",
  },
  {
    where: "hemini_slate_cot",
    from: "{{user}} 本轮言行触发的直接后果；本轮必须兑现的阻力、耗时、代价或规则条件（不可无故跳过过程）；若当前冲突或交锋尚未到自然收口，须停笔于中途接招节点，严禁在场记单里提前定胜负或跨场结案。",
    to: "先落实 {{user}} 本轮明确写出的动作、入场人物与情节推进，再写出由此触发的直接后果；本轮必须兑现的阻力、耗时、代价或规则条件（不可无故跳过过程）；若卡片含状态栏、变量或插图，先列本轮实际变动的字段数值（幅度和事件匹配，不照抄上楼旧值）与对应画面；若当前冲突尚未到自然收口，停笔于中途接招节点，严禁在思维链里提前定胜负或跨场结案。",
  },
  {
    where: "hemini_slate_cot",
    from: "【活人】本轮开口的焦点角色（1～3 人，分号隔开）：姓名=此刻独立私心或目标 / 上轮残留情绪惯性 / 本轮句长与说话习惯；若同场有重要但暂未开口的旁观者，附半句其此刻的非语言反应或盘算。",
    to: "【活人】本轮开口的焦点角色（1～3 人，分号隔开）：姓名=原设底线与眼下独立事务或私心（不围着 {{user}} 转） / 情绪惯性与匹配本轮刺激的克制幅度（不凹标签） / 本轮直接切入的新话头或具体行动；同场暂未开口的重要旁观者附半句非语言反应或盘算。",
  },
  {
    where: "hemini_slate_cot",
    from: "【镜头】本轮第一句的具体切入方式（若开复述则自然融进玩家本轮言行，若关复述则直接写下一拍反馈且与上楼开头不同）；避坑清单：点出本轮场景最易滑出的 1～2 个套词、叠词副词或对称否定句，以及近两楼高频旧动作，写明改用哪个具体动词或直陈述替代；若本轮有情绪变化，写明用哪个外在动作代替声述与旁白解释。",
    to: "【镜头】定本轮首句的新切入动作或现场细节（开复述则利落带入玩家言行，关复述则直入下一拍）；若连续几轮互动相近，直接选定 1 个推进局面的新变量（转手头事、换话头、态度松紧一格、外物或旁人新动静，或直奔结果短收笔）；有情绪变化时直接定一个具体外在动作；收尾落定于具体动作、陈述台词或现场变化（正文末句不带问号，无催答收尾）；正文后按需接齐 <options> 与角色卡/世界书要求的变量更新、状态栏或插图。",
  },
  {
    where: 'addon_guided_options',
    from: '简练具体、避免否定排比与长破折号）',
    to: '简练具体，每条 20 字左右、最多 24 字（含标点），保证选项面板里一行显示完；避免否定排比与长破折号）',
  },
  {
    where: 'addon_guided_options',
    from: '</options>\n</guided_options_rule>',
    to: '</options>\n若角色卡或世界书另外要求在回复末尾输出变量更新块（如 <UpdateVariable>）、状态栏或结算标签，在 </options> 之后（或按卡片指定位置）照常完整输出，两套块各自独立闭合。\n</guided_options_rule>',
  },
  {
    where: "hemini_r18_gear_3_wild",
    from: "龟头顶开喉口引发干呕反胃、生理性泪水糊满脸颊、浓稠津液拉丝滴落胸前",
    to: "龟头顶开喉口引发干呕反胃、眼眶泛红泪水顺着眼角糊满脸颊、浓稠津液拉丝滴落胸前",
  },
  {
    where: "craft_character_stance_speech",
    from: "1. 独立议程与真实私心：每个角色在 {{user}} 出现之前与离开之后，都有自己的处境、体面、顾忌与眼前想解决的事。互动时先问“该角色此刻自己想要什么”，再决定对方怎么回应，绝不为迎合主角或制造戏剧冲突强行降智。",
    to: "1. 独立议程与生活底色：每个角色在 {{user}} 出现之前与离开之后，都有自己的日常事务、体面、顾忌与眼前想解决的事，不会停在原地干等主角发号施令；互动时先看双方实际关系与社交距离，再问“该角色此刻自己想要什么”，该忙手头事、推脱、拒绝或先做半步决定就自然行动（仍服从当前推进节奏）。日常言行以身份处境与当下琐碎反应为主，性格标签只作底色并在不同场景换方式流露，不在每场戏里机械凹人设、反复盘弄同一道具或刷同一句口头禅。",
  },
  {
    where: "craft_character_stance_speech",
    from: "2. 情绪惯性与有限耐心：情绪和立场是连续演变的。上一轮还在戒备、生闷气或利益对立的角色，不会因为一句轻飘飘的话瞬间眉开眼笑或倒戈；信任与亲近需要真实事件慢慢垫高。允许角色拒绝、敷衍、转移话题、记仇，或做出对 {{user}} 不利但符合其自身利益的选择。",
    to: "2. 情绪稳定、惯性与原设底线：情绪与立场连续演变且波动幅度与刺激大小成比例——日常小摩擦、一句玩笑或寻常试探不引发突兀暴怒、破防或崩溃，也不走向无脑神化倒贴或无端极端排斥的二极管态度；上一轮还在戒备、生闷气或利益对立的角色，不会因为一句轻飘飘的话瞬间软化或倒戈。聊得再久也守住角色卡原有的性格底色、骄傲、戒心与立场，允许角色拒绝、敷衍、转移话题、记仇，或做出对 {{user}} 不利但符合其自身利益的选择，信任与亲近靠真实事件逐步积累。",
  },
  {
    where: "craft_character_stance_speech",
    from: "4. 千人千面与克制发言：日常开口大多是一两句实在话，说完留给对方接招，不发表演讲。寡言、清冷或怯场的角色句子短促，被戳中痛处时可只答半句、抿唇沉默或靠动作糊弄过去；精明、嘴硬或外向的角色才话密、善反问或兜圈子。",
    to: "4. 千人千面与务实口述感：真人开口直接、务实、带当下生活气，说完留给对方接招，不发表演讲，也不写油滑说书腔或绕圈子套话；已经亮明过的态度、拒绝或提醒，下一轮遇类似试探时直接短答、抛出新条件或以手头动作接招，往前推进一步。寡言、清冷或怯场的角色句子短促，被戳中痛处时可只答半句、沉默或拿手头动作岔开；精明、嘴硬或外向的角色才话密、善试探，但也扣住眼下利益与处境开口。",
  },
  {
    where: "craft_character_stance_speech",
    from: "5. 资料是演出来的，不是念出来的：严禁旁白或台词背诵人设档案（禁写“作为……的人向来……”）；熟人之间不互相科普已知常识；单轮只取当前场面真正用得上的一两点设定化进言行。",
    to: "5. 吃透设定，演出来不念出来：生成前读透当前角色卡与已触发的世界书条目，把与本场相关的规则机制、势力关系、专有称谓、禁忌常识与人物背景自然落进角色判断、对话细节与场景因果里，不因聊久了把世界书读成浮皮潦草的通用模板；同时不在旁白或台词里背诵设定档案（不写“作为……的人向来……”），熟人之间不互相科普已知常识。",
  },
  {
    where: "hemini_word_count_2000",
    from: "【单轮正文字数：2000字左右弹性区间】\n- 每次输出的正式小说正文目标在 **2,000 字左右自然浮动（常规保持在 1,700～2,400 字之间即可，无需死卡字数机器计数）**。\n- 篇幅用在刀刃上：把字数给足**当轮动作落地的真实感官过程（器物操作手感、能力施展变化、饮食环境质感与肢体细节）**以及**在场角色之间有来有往的多轮对话交锋**；不靠空洞景物铺陈注水，也不在关键互动处匆匆几百字收场。\n- 上限收笔刹车：本条目是弹性目标而非硬指标；写到约 2,400 字且到达自然交互节点时立即利落停笔，严禁为了拉长篇幅继续硬开新场景、擅自替未完事件结案，或将单轮拖成三四千字长文。\n- 与推进速度的优先级：若当前开启【极慢】或【慢速】推进挡位（尤其搭配【防抢话】时），以守住时间跨度与停笔边界为先；当前一拍写透后宁可自然少写几百字利落收笔，严禁靠注水复读或偷跑推进来凑满字数。",
    to: vm.runInNewContext(read('src/word-range.js') + '\nHeminiWords.render()'),
  },
  {
    where: "style_1_bright_shuangwen",
    from: "- 推拉张力：在双方实力或筹码不对等时，写出真实的人情世故与嘴上拉扯（好面子找台阶、精明试探底线、识时务示好、知恩默默做事），互动明快提气。",
    to: "- 推拉张力：在双方实力或筹码不对等时，写出真实的人情世故与嘴上拉扯（好面子找台阶、精明试探底线、权衡利害后的克制让步或私下还人情），示好与服软须符合角色原设底线与当前筹码，不把原本高傲、戒备或对立的角色写软写媚，互动明快提气。",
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
  ["  'hemini_pov_third',\n", "  'hemini_pov_third',\n  'hemini_pov_dual',\n"],
  ["  hemini_pov_third: false,\n", "  hemini_pov_third: false,\n  hemini_pov_dual: false,\n"],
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
  ["  'addon_guided_options',\n", "  'addon_guided_options',\n  'addon_scene_clock',\n  'addon_mvu_force',\n  'hemini_cot_full_mode',\n"],
  ['  addon_guided_options: true,\n  addon_story_summary: false,\n', '  addon_guided_options: true,\n  addon_scene_clock: true,\n  addon_mvu_force: false,\n  addon_story_summary: false,\n  hemini_cot_full_mode: false,\n'],
  ["TAB_OF_PROMPT.addon_story_summary = 'tools';", "TAB_OF_PROMPT.addon_story_summary = 'tools';\nTAB_OF_PROMPT.addon_mvu_force = 'tools';\nTAB_OF_PROMPT.addon_scene_clock = 'narrative';\nTAB_OF_PROMPT.hemini_cot_full_mode = 'engine';"],
  // 默认最大回复长度对齐 65535。show_thoughts 是请求参数，原生思考框的本地显示由 reasoning-view 独立控制。
  [
    "  openai_max_tokens: 16384,\n};",
    "  openai_max_tokens: 65535,\n  reasoning_effort: 'auto',\n  show_thoughts: false,\n};\nconst EFFORT_KEYS = ['auto', 'min', 'low', 'medium', 'high', 'max'];\nconst normEffort = v => (EFFORT_KEYS.includes(String(v || '')) ? String(v) : DEFAULT_PARAMS.reasoning_effort);",
  ],
  [
    "      params = {\n        temperature: clampNum(lp.temperature ?? DEFAULT_PARAMS.temperature, 0, 2, 0.01, 2),\n        top_p: clampNum(lp.top_p ?? DEFAULT_PARAMS.top_p, 0, 1, 0.01, 2),\n        openai_max_tokens: clampNum(lp.max_tokens ?? lp.openai_max_tokens ?? DEFAULT_PARAMS.openai_max_tokens, 256, 65536, 1, 0),\n      };",
    "      params = {\n        temperature: clampNum(lp.temperature ?? DEFAULT_PARAMS.temperature, 0, 2, 0.01, 2),\n        top_p: clampNum(lp.top_p ?? DEFAULT_PARAMS.top_p, 0, 1, 0.01, 2),\n        openai_max_tokens: clampNum(lp.max_tokens ?? lp.openai_max_tokens ?? DEFAULT_PARAMS.openai_max_tokens, 256, 65536, 1, 0),\n        reasoning_effort: normEffort(lp.reasoning_effort),\n        show_thoughts: typeof lp.show_thoughts === 'boolean' ? lp.show_thoughts : DEFAULT_PARAMS.show_thoughts,\n      };",
  ],
  [
    "    const rawMaxT = oai.openai_max_tokens ?? (rawSaved && rawSaved.openai_max_tokens) ?? DEFAULT_PARAMS.openai_max_tokens;\n    params = {\n      temperature: clampNum(rawTemp, 0, 2, 0.01, 2),\n      top_p: clampNum(rawTopP, 0, 1, 0.01, 2),\n      openai_max_tokens: clampNum(rawMaxT, 256, 65536, 1, 0),\n    };",
    "    const rawMaxT = oai.openai_max_tokens ?? (rawSaved && rawSaved.openai_max_tokens) ?? DEFAULT_PARAMS.openai_max_tokens;\n    const rawEffort = oai.reasoning_effort ?? (rawSaved && rawSaved.reasoning_effort) ?? DEFAULT_PARAMS.reasoning_effort;\n    const rawShowTh = typeof oai.show_thoughts === 'boolean'\n      ? oai.show_thoughts\n      : (rawSaved && typeof rawSaved.show_thoughts === 'boolean' ? rawSaved.show_thoughts : DEFAULT_PARAMS.show_thoughts);\n    params = {\n      temperature: clampNum(rawTemp, 0, 2, 0.01, 2),\n      top_p: clampNum(rawTopP, 0, 1, 0.01, 2),\n      openai_max_tokens: clampNum(rawMaxT, 256, 65536, 1, 0),\n      reasoning_effort: normEffort(rawEffort),\n      show_thoughts: !!rawShowTh,\n    };",
  ],
  [
    "  function setInputVal(sel, val) {\n    try {\n      const el = D.querySelector(sel);\n      if (!el) return;\n      el.value = String(val);\n    } catch { }\n  }",
    "  function setInputVal(sel, val) {\n    try {\n      const el = D.querySelector(sel);\n      if (!el) return;\n      el.value = String(val);\n    } catch { }\n  }\n  function setCheckVal(sel, val) {\n    try {\n      const el = D.querySelector(sel);\n      if (!el) return;\n      el.checked = !!val;\n    } catch { }\n  }",
  ],
  [
    "    if (Object.prototype.hasOwnProperty.call(paramDiff, 'openai_max_tokens')) {\n      oai.openai_max_tokens = paramDiff.openai_max_tokens;\n      setInputVal('#openai_max_tokens', paramDiff.openai_max_tokens);\n    }",
    "    if (Object.prototype.hasOwnProperty.call(paramDiff, 'openai_max_tokens')) {\n      oai.openai_max_tokens = paramDiff.openai_max_tokens;\n      setInputVal('#openai_max_tokens', paramDiff.openai_max_tokens);\n    }\n    if (Object.prototype.hasOwnProperty.call(paramDiff, 'reasoning_effort')) {\n      oai.reasoning_effort = paramDiff.reasoning_effort;\n      setInputVal('#openai_reasoning_effort', paramDiff.reasoning_effort);\n    }\n    if (Object.prototype.hasOwnProperty.call(paramDiff, 'show_thoughts')) {\n      oai.show_thoughts = !!paramDiff.show_thoughts;\n      setCheckVal('#openai_show_thoughts', !!paramDiff.show_thoughts);\n    }",
  ],
  [
    "      if (Object.prototype.hasOwnProperty.call(paramDiff, 'openai_max_tokens')) savedPreset.openai_max_tokens = paramDiff.openai_max_tokens;",
    "      if (Object.prototype.hasOwnProperty.call(paramDiff, 'openai_max_tokens')) savedPreset.openai_max_tokens = paramDiff.openai_max_tokens;\n      if (Object.prototype.hasOwnProperty.call(paramDiff, 'reasoning_effort')) savedPreset.reasoning_effort = paramDiff.reasoning_effort;\n      if (Object.prototype.hasOwnProperty.call(paramDiff, 'show_thoughts')) savedPreset.show_thoughts = !!paramDiff.show_thoughts;",
  ],
  [
    "    if (Number(draft.params.openai_max_tokens) !== Number(saved.params.openai_max_tokens)) {\n      params.openai_max_tokens = Number(draft.params.openai_max_tokens);\n      dirtyTabs.add('engine');\n    }",
    "    if (Number(draft.params.openai_max_tokens) !== Number(saved.params.openai_max_tokens)) {\n      params.openai_max_tokens = Number(draft.params.openai_max_tokens);\n      dirtyTabs.add('engine');\n    }\n    if (normEffort(draft.params.reasoning_effort) !== normEffort(saved.params.reasoning_effort)) {\n      params.reasoning_effort = normEffort(draft.params.reasoning_effort);\n      dirtyTabs.add('engine');\n    }\n    if (Boolean(draft.params.show_thoughts) !== Boolean(saved.params.show_thoughts)) {\n      params.show_thoughts = Boolean(draft.params.show_thoughts);\n      dirtyTabs.add('engine');\n    }",
  ],
  [
    "const ui = { tab: 'narrative', saving: false, foldRx: false };",
    "const ui = { tab: 'narrative', saving: false, foldRx: false, lastEffort: 'auto' };",
  ],
  [
    "  const cmTxt = p.hemini_slate_cot ? '场记单开' : '场记单关';",
    "  const cmTxt = p.hemini_cot_full_mode ? '纯思维链' : (p.hemini_slate_cot ? '场记单开' : '场记单关');",
  ],
  [
    "  const mPct = (Math.max(0, prm.openai_max_tokens - 1024) / (65536 - 1024) * 100).toFixed(1) + '%';",
    "  const mPct = (Math.max(0, prm.openai_max_tokens - 1024) / (65535 - 1024) * 100).toFixed(1) + '%';",
  ],
  ["<span>最大回复长度<span class=\"tag\">推荐 16384</span></span>", "<span>最大回复长度<span class=\"tag\">推荐 65535</span></span>"],
  [
    "'<input type=\"range\" min=\"1024\" max=\"65536\" step=\"512\" value=\"' + clampNum(prm.openai_max_tokens, 1024, 65536, 512, 0) + '\" data-param=\"openai_max_tokens\"",
    "'<input type=\"range\" min=\"1024\" max=\"65535\" step=\"1\" value=\"' + clampNum(prm.openai_max_tokens, 1024, 65535, 1, 0) + '\" data-param=\"openai_max_tokens\"",
  ],
  [
    "    else if (arg === 'openai_max_tokens') draft.params.openai_max_tokens = clampNum(draft.params.openai_max_tokens + delta, 1024, 65536, 512, 0);",
    "    else if (arg === 'openai_max_tokens') draft.params.openai_max_tokens = Math.min(65535, Math.max(1024, Math.round(draft.params.openai_max_tokens + delta)));",
  ],
  [
    "  } else if (key === 'openai_max_tokens') {\n    val = clampNum(val, 1024, 65536, 512, 0);\n    pct = ((val - 1024) / (65536 - 1024) * 100).toFixed(1) + '%';",
    "  } else if (key === 'openai_max_tokens') {\n    val = Number(val) >= 65280 ? 65535 : clampNum(val, 1024, 65535, 512, 0);\n    pct = ((val - 1024) / (65535 - 1024) * 100).toFixed(1) + '%';",
  ],
  // 思考页：增加模型原生思考强度调节与「关闭模型思考 · 全换思维链」独立选项（默认关闭）
  [
    "      cotDispRow +\n      '<div class=\"set-row\">' +\n        '<div class=\"set-copy\">' +\n          '<span class=\"set-title\"><b>动态防标记</b><span class=\"tag brass\">默认</span></span>' +\n          '<small>在请求尾部保留简短正文边界标记，减少误判截断，建议保持开启。</small>' +\n        '</div>' +\n        toggleSwitch('prompt|hemini_dynamic_guard', !!p.hemini_dynamic_guard, '动态防标记', locked) +\n      '</div>' +",
    "      cotDispRow +\n" +
    "      (() => {\n" +
    "        const cotOnly = !!p.hemini_cot_full_mode || (env.canWriteParams && prm.reasoning_effort === 'min');\n" +
    "        const curEff = normEffort(prm.reasoning_effort);\n" +
    "        const effChips = [['auto', '自动'], ['low', '低'], ['medium', '中'], ['high', '高'], ['max', '最大']].map(([k, l]) =>\n" +
    "          '<button type=\"button\" class=\"seg-chip\" data-act=\"re|' + k + '\" aria-pressed=\"' + (!cotOnly && curEff === k ? 'true' : 'false') + '\"' + (paramLocked ? ' disabled' : '') + '>' + esc(l) + '</button>'\n" +
    "        ).join('');\n" +
    "        return '<div class=\"set-row\">' +\n" +
    "          '<div class=\"set-copy\">' +\n" +
    "            '<span class=\"set-title\"><b>关闭模型思考 · 全换思维链</b><span class=\"tag' + (cotOnly ? ' brass' : '') + '\">' + (cotOnly ? '纯思维链已开' : '默认关') + '</span></span>' +\n" +
    "            '<small>将模型原生思考调到最低，改由思维链负责回忆、核对与五栏规划（上限 750 字）。关闭后恢复双层分工。</small>' +\n" +
    "          '</div>' +\n" +
    "          toggleSwitch('cotonly', cotOnly, '关闭模型思考 · 全换思维链', locked) +\n" +
    "        '</div>' +\n" +
    "        '<div class=\"set-row stack-sm\">' +\n" +
    "          '<div class=\"set-copy\">' +\n" +
    "            '<span class=\"set-title\"><b>模型原生思考强度</b>' + (cotOnly ? '<span class=\"tag\">已由纯思维链接管</span>' : '') + (!env.canWriteParams ? '<span class=\"tag\">只读</span>' : '') + '</span>' +\n" +
    "            '<small>调整模型后台的推理深度。点选任一挡位会自动退出纯思维链模式。</small>' +\n" +
    "          '</div>' +\n" +
    "          '<div class=\"seg-switch\" role=\"group\" aria-label=\"模型原生思考强度\">' + effChips + '</div>' +\n" +
    "        '</div>';\n" +
    "      })() +\n" +
    "      '<div class=\"set-row\">' +\n" +
    "        '<div class=\"set-copy\">' +\n" +
    "          '<span class=\"set-title\"><b>动态防标记</b><span class=\"tag brass\">默认</span></span>' +\n" +
    "          '<small>在请求尾部保留简短正文边界标记，减少误判截断，建议保持开启。</small>' +\n" +
    "        '</div>' +\n" +
    "        toggleSwitch('prompt|hemini_dynamic_guard', !!p.hemini_dynamic_guard, '动态防标记', locked) +\n" +
    "      '</div>' +",
  ],
  [
    "  if (cmd === 'prompt' && Object.prototype.hasOwnProperty.call(DEFAULT_PROMPTS, arg)) {\n    p[arg] = !p[arg];\n    keep();\n    return;\n  }",
    "  if (cmd === 'prompt' && Object.prototype.hasOwnProperty.call(DEFAULT_PROMPTS, arg)) {\n    p[arg] = !p[arg];\n    if (arg === 'hemini_slate_cot' && !p[arg]) p.hemini_cot_full_mode = false;\n    keep();\n    return;\n  }\n" +
    "  if (cmd === 're' && env.canWriteParams && ['auto', 'low', 'medium', 'high', 'max'].includes(arg)) {\n" +
    "    draft.params.reasoning_effort = arg;\n" +
    "    draft.params.show_thoughts = false;\n" +
    "    ui.lastEffort = arg;\n" +
    "    if (p.hemini_cot_full_mode) p.hemini_cot_full_mode = false;\n" +
    "    keep();\n" +
    "    return;\n" +
    "  }\n" +
    "  if (cmd === 'cotonly') {\n" +
    "    const isOn = !!p.hemini_cot_full_mode || (env.canWriteParams && draft.params.reasoning_effort === 'min');\n" +
    "    if (!isOn) {\n" +
    "      if (env.canWriteParams && draft.params.reasoning_effort && draft.params.reasoning_effort !== 'min') {\n" +
    "        ui.lastEffort = draft.params.reasoning_effort;\n" +
    "      }\n" +
    "      p.hemini_slate_cot = true;\n" +
    "      p.hemini_cot_full_mode = true;\n" +
    "      if (env.canWriteParams) {\n" +
    "        draft.params.reasoning_effort = 'min';\n" +
    "        draft.params.show_thoughts = false;\n" +
    "      }\n" +
    "    } else {\n" +
    "      p.hemini_cot_full_mode = false;\n" +
    "      if (env.canWriteParams && draft.params.reasoning_effort === 'min') {\n" +
    "        draft.params.reasoning_effort = ui.lastEffort || 'auto';\n" +
    "        draft.params.show_thoughts = false;\n" +
    "      }\n" +
    "    }\n" +
    "    keep();\n" +
    "    return;\n" +
    "  }",
  ],
  // 在「辅助 → 对话辅助」加入 MVU / 状态栏强制输出开关（默认关闭，按需开启）
  [
    "      '<div class=\"set-row\">' +\n        '<div class=\"set-copy\"><span class=\"set-title\"><b>剧情摘要总结</b><span class=\"tag teal\">临时工具</span></span><small>让下一轮回复生成阶段性剧情摘要；收到后记得关闭，以免后续每轮重复总结。</small></div>' +\n        toggleSwitch('prompt|addon_story_summary', !!p.addon_story_summary, '剧情摘要总结', locked) +\n      '</div>' +\n",
    "      '<div class=\"set-row\">' +\n        '<div class=\"set-copy\"><span class=\"set-title\"><b>MVU / 状态栏强制输出</b><span class=\"tag\">按需开</span></span><small>游玩轻前端 MVU 变量卡或使用 Flash 模型漏出状态栏时开启；在提示词最末尾强提醒核对世界书并完整输出变量更新块与状态栏（默认关，纯文字卡零消耗）。</small></div>' +\n        toggleSwitch('prompt|addon_mvu_force', !!p.addon_mvu_force, 'MVU / 状态栏强制输出', locked) +\n      '</div>' +\n" +
    "      '<div class=\"set-row\">' +\n        '<div class=\"set-copy\"><span class=\"set-title\"><b>剧情摘要总结</b><span class=\"tag teal\">临时工具</span></span><small>让下一轮回复生成阶段性剧情摘要；收到后记得关闭，以免后续每轮重复总结。</small></div>' +\n        toggleSwitch('prompt|addon_story_summary', !!p.addon_story_summary, '剧情摘要总结', locked) +\n      '</div>' +\n",
  ],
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
    '// 正文底栏、输入框横条和悬浮按钮统一跟随面板入口设置。\n\n',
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
    "          QB_GEAR_BTN +\n          '<button type=\"button\" class=\"qb-act' + (lv !== 0 ? ' hot' : '') + '\" data-qb=\"unfold\" title=\"展开底栏（' + esc(tag) + '）\" aria-label=\"展开底栏，' + esc(tag) + '\">' + QB_ICON_EYE_SHUT + '</button>' +\n",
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
    "  const extraBdsm = bdsmPrefChanged ? 1 : 0;\n" +
    "  const count = Object.keys(prompts).length + Object.keys(params).length + Object.keys(regexes).length + extraBdsm;\n" +
    "  return { prompts, params, regexes, bdsmPrefChanged, count, dirtyTabs };",
  ],
  // 亲密细调。底栏保留旧版四套快捷组合，设置只修改用户点到的条目。
  [/const R18_LEVELS = \[[\s\S]*?\n\];\n\n(?=const SCHEMES = )/, ''],
  // 档位判断必须处于底栏、面板共用的外层作用域，草稿由面板显式传入。
  [/function getR18Level\(p\) \{[\s\S]*?\n\}(?=\n\nfunction applyR18Level)/, () => read('src/intimate.js').trimEnd()],
  [/function renderIntimate\(locked\) \{[\s\S]*?\n\}\n\n(?=function renderTools)/, ''],
  ['bodyHtml += renderIntimate(locked);', 'bodyHtml += renderIntimate(locked, draft);'],
  [
    "  if (r18Lv > 0) parts.push('亲密 ' + r18Lv + ' 档' + (r18Lv === 3 && p.hemini_r18_bdsm ? '+BDSM' : ''));",
    "  if (r18Lv !== 0) parts.push('亲密 ' + r18Label(r18Lv) + (p.hemini_r18_bdsm ? '+BDSM' : ''));",
  ],
  [
    "      const tag = (lv === 0 ? '亲密 · 0 档' : ('亲密 · ' + lv + ' 档' + (lv === 3 ? (bdsm ? ' · BDSM' : ' · 无 BDSM') : ''))) +",
    "      const tag = '亲密 · ' + r18Label(lv) + (lv === 3 ? (bdsm ? ' · BDSM' : ' · 无 BDSM') : '') +",
  ],
  [
    "      const lv = getR18Level(liveEnv.prompts);",
    "      const lv = quickR18Level(liveEnv.prompts);",
  ],
  ["(lv < 3 ? ' standby' : '')", "(lv !== 3 ? ' standby' : '')"],
  [
    /    const bdsmTitle = bdsm\n[\s\S]*?;\n(?=\n    const sb = summaryEngine\.getBadge)/,
    "    const bdsmTitle = (lv === 3 ? '当前 3 档的 BDSM' : '快捷 3 档默认包含 BDSM') + (bdsm ? '，点击关闭' : '，点击开启');\n",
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
    "    if (diff.bdsmPrefChanged) {\n" +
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
    "    draft.bdsmPref = !draft.bdsmPref;\n" +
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
    "        draft.bdsmPref = false;\n" +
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
    "  const initBdsm = readBdsmPref();\n" +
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
  // 档案与协议共用潮痕面板外壳。只追加本地布局，不再保留旧的独立色板。
  [/const SUMMARY_CSS = [\s\S]*?(?=const summaryEngine = \(\(\) => \{)/,
    () => 'const WINDOW_CSS = CSS + ' + JSON.stringify(read('src/windows.css')) + ';\n' +
          'function sheetReturnFocus() {\n' +
          '  const el = D.activeElement?.shadowRoot?.activeElement || D.activeElement;\n' +
          '  const action = el?.dataset?.act;\n' +
          '  return () => {\n' +
          '    const target = el?.isConnected ? el : action && [...(D.getElementById(HOST_ID)?.shadowRoot?.querySelectorAll("[data-act]") || [])].find(n => n.dataset.act === action);\n' +
          '    target?.focus?.({ preventScroll: true });\n  };\n}\n' +
          'function sheetTheme(el) {\n' +
          '  el.addEventListener("keydown",panelKeys);\n' +
          '  readSavedTheme(); applyTheme(el);\n  const grain = makeGrain();\n' +
          '  if (grain.url) el.style.setProperty("--grain", "url(" + grain.url + ")");\n' +
          '  return () => { el.removeEventListener("keydown",panelKeys); if (grain.isBlob) try { (W.URL || URL).revokeObjectURL(grain.url); } catch {} };\n}\n'],
  // 能自己恢复的失败不显示。连续失败或需要玩家处理时，底栏换成提醒，点开就是原因。
  ["        ? ('总结 · 待修 ' + sb.leakCount)\n", "        ? ('总结 · 待修 ' + sb.leakCount)\n        : sb.issue ? '总结 · 受阻'\n"],
  ["(sb.leakCount > 0 ? ' warn'", "(sb.leakCount > 0 || sb.issue ? ' warn'"],
  ["      const tag = '亲密 · ' +", "      const tag = (sb.issue ? '自动总结受阻，请展开底栏查看 · ' : '') + '亲密 · ' +"],
  ["'<button type=\"button\" class=\"qb-act' + (lv !== 0 ? ' hot' : '') + '\" data-qb=\"unfold\"", "'<button type=\"button\" class=\"qb-act' + (lv !== 0 || sb.issue ? ' hot' : '') + '\" data-qb=\"unfold\""],
  // 摘要逻辑独立维护，保留底稿入口。
  [/const summaryEngine = \(\(\) => \{[\s\S]*?\n\}\)\(\);\n(?=summaryEngine\.start\(\);)/, () => read('src/summary.js').trimEnd() + '\n'],
  ['  return { load, save, refreshPromptManager };', '  return { load, save, refreshPromptManager, getST, loadStOpenAi, readPromptMapFromOai };'],
  ["let externalUpdater = null;", "let externalUpdater = null;\nlet externalProtocol = null;"],
  ["  getUpdater: () => externalUpdater,", "  getUpdater: () => externalUpdater,\n  registerProtocol: p => { externalProtocol = p || null; },\n  getProtocol: () => externalProtocol,"],
  ["    '<div class=\"sec-lbl\">场记单思考</div>' +", "    '<div class=\"sec-lbl\">思考设置<span class=\"tag\">保存后生效</span></div>' +"],
  ["bodyHtml += renderEngine(locked);", "bodyHtml += renderEngine(locked) +\n" +
    "    '<div class=\"sec-lbl\">协议与上下文<span class=\"tag\">本机 · 立即生效</span></div>' +\n" +
    "    nativeReasoningView.row(!env.isHemini || ui.saving) + (externalProtocol ? externalProtocol.renderSection(locked) : '');"],
  ['readBoolPref(BDSM_PREF_KEY, true)', 'readBoolPref(BDSM_PREF_KEY, false)'],
  ['styleEl.textContent = CSS;', 'styleEl.textContent = WINDOW_CSS;'],
  ['dlg.showModal();\nstateGuard.open = true;', 'dlg.showModal();\nwatchHeminiScroll(dlg);\nstateGuard.open = true;'],
  ["  if (cmd === 'openSummary') {", "  if (cmd === 'hideNativeReasoning') {\n    if (env.isHemini && !ui.saving) { nativeReasoningView.toggle(); keep(); }\n    return;\n  }\n  if (cmd === 'protocol' && externalProtocol) {\n    if (env.isHemini && !ui.saving) externalProtocol.action(arg, arg2);\n    return;\n  }\n  if (cmd === 'openSummary') {"],
  ["    if (diff.bdsmPrefChanged) {", "    if (Object.keys(diff.regexes).length) nativeReasoningView.sync();\n    if (diff.bdsmPrefChanged) {"],
  ['若酒馆已开启自带的「自动解析推理」，思考块会由酒馆原生折叠框接管。', '若酒馆已自动解析推理，隐藏酒馆原生思考时仅补回能识别的完整五栏。'],
  ['在请求尾部保留简短正文边界标记，减少误判截断，建议保持开启。', '在请求尾部保留简短的正文起始提示。异常原因可在下方的「本轮诊断」查看。'],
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
const compatSource = oldRx.find((r) => r.id === id(4));
must(!!compatSource, '底稿里找不到“反代敏感词防误拦”正则');
// 酒馆对世界书的正则处理早于 EJS 编译。只处理聊天，不碰世界书的程序、变量和宏。
// 开场白与历史也可能含 EJS，保留到最后一个结束标记为止的全部原文（包括多行、嵌套模板）。
const keepSensitive = { ...compatSource, placement: [1, 2],
  findRegex: compatSource.findRegex.replace(/\/gi$/, () => '(?![\\s\\S]*?%>)/gi') };
must(keepSensitive.findRegex !== compatSource.findRegex && keepSensitive.promptOnly &&
  keepSensitive.placement.every(n => compatSource.placement.includes(n)), '聊天兼容规则变更，需要重新核对模板保护');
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
must(!preset.prompts.some((x) => x.identifier === COT_FULL_PROMPT_ID), '底稿里已经有纯思维链条目');
must(!preset.prompts.some((x) => x.identifier === MVU_PROMPT_ID), '底稿里已经有 MVU 强制输出条目');
const cotIdx = preset.prompts.findIndex((x) => x.identifier === 'hemini_slate_cot');
must(cotIdx >= 0, '底稿里找不到思维链条目');
preset.prompts.splice(cotIdx + 1, 0, COT_FULL_PROMPT, MVU_PROMPT);
for (const po of preset.prompt_order) {
  const i = po.order.findIndex((x) => x.identifier === 'hemini_slate_cot');
  must(i >= 0, `prompt_order(${po.character_id}) 里找不到思维链`);
  po.order.splice(i + 1, 0,
    { identifier: COT_FULL_PROMPT_ID, enabled: false },
    { identifier: MVU_PROMPT_ID, enabled: false });
}
must(!preset.prompts.some((x) => x.identifier === DUAL_POV_PROMPT_ID), '底稿里已经有双视角条目');
const pov3Idx = preset.prompts.findIndex((x) => x.identifier === 'hemini_pov_third');
must(pov3Idx >= 0, '底稿里找不到第三人称视角条目');
preset.prompts.splice(pov3Idx + 1, 0, DUAL_POV_PROMPT);
for (const po of preset.prompt_order) {
  const i = po.order.findIndex((x) => x.identifier === 'hemini_pov_third');
  must(i >= 0, `prompt_order(${po.character_id}) 里找不到第三人称视角条目`);
  po.order.splice(i + 1, 0, { identifier: DUAL_POV_PROMPT_ID, enabled: false });
}
// 默认最大回复长度、上下文上限与思考默认值对齐配置。原生思考框另由面板控制。
preset.openai_max_tokens = 65535;
preset.openai_max_context = 2000000;
preset.max_context_unlocked = true;
preset.show_thoughts = false;
preset.reasoning_effort = 'auto';
// 工具正文由协议按实际连接和当前任务选择。普通聊天、已有工具等仍可走原生路径。
preset.function_calling = true;
const panelScript = preset.extensions?.tavern_helper?.scripts?.[0];
must(!!panelScript && typeof panelScript.content === 'string', '底稿里找不到酒馆助手设置面板脚本（extensions.tavern_helper.scripts[0]）');
panelScript.content = applyLayout(patchPanel(panelScript.content));
panelScript.button = { enabled: false, buttons: [] };
panelScript.info = `Hemini ${VER.version} 潮痕设置面板（魔法棒 / 底栏 / 悬浮按钮 / 输入框上方横条 / /hemini）`;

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
  const modules = ['scroll', 'options', 'reasoning-view', 'display-repair', 'guide', 'function-calling', 'updater', 'stamp', 'reply-guard', 'error-log', 'word-range', 'context', 'memory', 'scenes', 'semantic', 'archive-ui', 'models-ui', 'response', 'stream', 'retry-stream', 'retry-view', 'retry', 'advanced', 'layers', 'turn-state', 'diagnostics', 'history', 'protocol-ui'];
  const wordRule = preset.prompts.find(p => p.identifier === 'hemini_word_count_2000')?.content || '';
  must(wordRule === '<length_target>\n' + vm.runInNewContext(read('src/word-range.js') + '\nHeminiWords.render()') + '\n</length_target>', '默认篇幅模板与实际条目不符');
  const stamp = vm.runInNewContext(read('src/stamp.js') + '\nheminiStamp');
  const signatures = Object.fromEntries(preset.prompts.filter(p => p.content).map(p => [p.identifier, stamp(p.content)]));
  const historyRules = Object.fromEntries(scripts.filter(r => r.promptOnly && !r.disabled).map(r =>
    [r.id, stamp(JSON.stringify([r.findRegex, r.replaceString, r.placement, r.minDepth, r.maxDepth, r.trimStrings]))]));
  const source = name => read('src/' + name + '.js').trimEnd()
    .replace('/* @guide-css */""', () => JSON.stringify(read('src/guide.css')))
    .replace('/* @guide-figures */', () => read('src/guide-figures.js'))
    .replace('/* @guide-route */', () => read('src/guide-route.js'))
    .replace('/* @guide-setup */', () => read('src/guide-setup.js'))
    .replace('/* @options-view */""', () => JSON.stringify(OPTIONS_VIEW))
    .replace('/* @parsed-slate */""', () => JSON.stringify(parsedSlate))
    .replace('/* @own-text */{}', () => JSON.stringify(signatures))
    .replace('/* @history-rules */{}', () => JSON.stringify(historyRules));
  must(!pc.includes('const protocolEngine ='), '设置面板：协议层重复接入');
  // 工具模块和表单适配必须先于协议初始化。自动更新器用模块标记识别缺失该能力的更新。
  const tools = ['channel.js', 'turn-history.js', 'form-history.js', 'session.js'].map(name => read('工具通道修复/' + name).trimEnd());
  must(/^\/\/ @hemini-tool-body \d+\s*\n/.test(tools[0]), '工具模块缺少更新识别标记');
  panelScript.content = [pc.slice(0, -tail.length), ...modules.map(source), ...tools, source('protocol'), tail].join('\n\n') + '\n';
  try { new vm.Script(panelScript.content, { filename: '设置面板.js' }); }
  catch (err) { must(false, '设置面板（含引导、更新与协议模块）语法错误：' + err.message); }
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
console.log(`  界面样式表 ${kb(componentsCss)} · 正文美化 ${kb(proseCss)} · 选项替换文本 ${kb(OPTIONS_PAGE)}`);
console.log(`  正则 ${preset.extensions.regex_scripts.length} 条 · 预设 ${kb(json)}${WRITE_BACK ? ' · 已写回 ' + TARGET : '（未写回，加 --write 写回）'}`);
