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
  // gl 是日月旁边化开的那团天光；白天是实心的日，夜里是一弯月，天气小图也跟着换成月亮
  day: '--gl:#62aede;--sun-bg:var(--k-sun);--sun-sh:var(--k-ray)',
  dawn: '--gl:#e08a78;--sun-bg:var(--k-low);--sun-sh:var(--k-ray)',
  dusk: '--gl:#d9705a;--sun-bg:var(--k-low);--sun-sh:var(--k-ray)',
  night: '--gl:#5a7fb8;--sun-bg:transparent;--sun-sh:inset -4px -1px 0 0 var(--k-moon);--gs:none;--gm:inline',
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
// 默认小人：男、女、说不清的。压成 base64，酒馆不会把它当成外部网址删掉
const FACES = JSON.parse(read('src/faces.json'));
const faceUri = (k) => 'data:image/svg+xml;base64,' + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${FACES[k]}</svg>`).toString('base64');
const withFaces = (css) => css.replace('@@FACE_M@@', faceUri('m')).replace('@@FACE_F@@', faceUri('f')).replace('@@FACE_X@@', faceUri('x'));
const componentsCss = evenStars(withFaces(minifyCss(read('src/components.css').replace('@@HOURS@@', hourRules()))));
const proseCss = minifyCss(read('src/prose.css'));

/* ------------------------------------------------------------------ *
 * 三、各组件的结构（$n 是正则抓到的内容）
 * ------------------------------------------------------------------ */
// 尺寸和“先不显示”直接写在图上：万一样式没跟来，也只是少个小图，不会撑成一大团
const GLYPH = oneLine(`
<svg class="hm-ck-g" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
<circle display="none" class="g-sun" cx="8" cy="8" r="2.9"></circle>
<path display="none" class="g-sun" d="M8 1.6v1.6M8 12.8v1.6M1.6 8h1.6M12.8 8h1.6M3.5 3.5l1.1 1.1M11.4 11.4l1.1 1.1M3.5 12.5l1.1-1.1M11.4 4.6l1.1-1.1"></path>
<path display="none" class="g-moon" d="M12 10.4A5.2 5.2 0 0 1 6.1 3a5.2 5.2 0 1 0 5.9 7.4z"></path>
<path display="none" class="g-cloud" d="M4.7 11.2h6.5a2.5 2.5 0 0 0 .3-5A3.5 3.5 0 0 0 4.8 6.8a2.2 2.2 0 0 0-.1 4.4z"></path>
<path display="none" class="g-rain" d="M5.6 13.1l-.6 1.5M8.4 13.1l-.6 1.5M11.2 13.1l-.6 1.5"></path>
<path display="none" class="g-snow" stroke-width="1.9" d="M5.4 13.6h.01M8 14.7h.01M10.6 13.6h.01"></path>
<path display="none" class="g-bolt" d="M8.7 11.6 7.3 13.6h1.9l-1.3 1.9"></path>
<path display="none" class="g-fog" d="M2.5 5.8h11M1.5 8.6h13M3.5 11.4h9"></path>
<path display="none" class="g-wind" d="M2 6.2h8.2a1.9 1.9 0 1 0-1.9-1.9M2 9.4h10.6a1.9 1.9 0 1 1-1.9 1.9M2 12.6h5.5"></path>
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
<summary class="hm-sl-sum"><i class="hm-sl-l"><i></i><i></i></i><span class="hm-sl-name">思维链<i class="hm-sl-mark"></i></span><i class="hm-sl-r"><i></i><i></i></i></summary>
<div class="hm-sl-body">$1</div>
</details></div>`);

const SLATE_LIVE_HTML = oneLine(`
<div class="hm-slate hm-slate-live" data-n="$1$2$3$4$5">
<div class="hm-sl-sum"><i class="hm-sl-l"><i>局势</i><i>因果</i></i><span class="hm-sl-name">思维链<i class="hm-sl-mark"></i></span><i class="hm-sl-r"><i>活人</i><i>镜头</i></i></div>
</div>`);

const SLATE_ROW_HTML = '<span class="hm-row" data-k="$1"><b class="hm-key">$1</b><span class="hm-val"><span class="hm-txt">$2</span></span></span>';
// 仅给酒馆自动解析后移出正文的五栏使用，模板和字体沿用同一份源文件。
const slateSource = read('src/components.css');
const slateParts = ['.hm-clock {', '\n.hm-slate {', '/* 正在想', '@media (prefers-reduced-motion:', '@@HOURS@@']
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
const LOG_HTML = '<div class="hm-log"><div class="hm-lg-hd">心声</div><div class="hm-lg-body">$1</div></div>';
// 对白：<say 温岚 女>“……” 只标在段首，用来认出是谁在说。没有正则时浏览器会忽略这个标签，读起来就是普通正文
const SAY_HTML = '<span class="hm-face" data-who="$1" data-sex="$2"></span><b class="hm-name">$1</b>';
// 双语写作的外文底稿：收起、展开、还没写完时的一行提示。data-k 是语种，样式表按它写出“英文底稿”之类的名字
const draftHtml = (open) => `<div><details class="hm-draft" data-k="$1"${open ? ' open' : ''}><summary class="hm-draft-sum"></summary><div class="hm-draft-say">$2</div></details></div>`;
const DRAFT_LIVE_HTML = '<div class="hm-draft hm-draft-live" data-k="$1"><span class="hm-draft-sum"></span></div>';
const PAST_HTML = '<details class="hm-past"><summary class="hm-past-sum">当时的选项</summary><div class="hm-past-list">$1$2</div></details>';

// 面板固定模板只编入宿主页脚本，显示正则不再携带网页、样式或脚本。
const LANG = JSON.parse(read('src/language.json'));
const OPTIONS_VIEW = read('src/options.html').trim().replace(/\/\*@LANG (\w+)\*\//g, (_, m) => Object.entries(LANG[m]).filter(([k]) => /^(ink[23]|brass|fill|on-fill|rose|edge2?|slab|slab-side|slab-drop)$/.test(k)).map(([k, v]) => '--' + k + ':' + v + ';').join(''))
  .replace(/<style>([\s\S]*?)<\/style>/, (_, css) => '<style>' + minifyCss(css) + '</style>');
must(!/<script\b|@@RAW@@|\$1/.test(OPTIONS_VIEW), '选项模板只允许静态结构和样式');
const OPTIONS_PAGE = '<div class="hm-options" data-hemini-options="1">$1$2</div>';
// 只把普通文字和无属性的选项标签交给 Markdown。复杂标记不原样插入 HTML。
const OPTIONS_BLOCK = '<options(?=[\\s>])[^<>]*>(?:((?:[^<>{}]|<\\/?option\\s*>|<br\\s*\\/?>|<\\/script\\s*>)*?)|(?:(?!<\\/options\\s*>|<options(?=[\\s>]))[\\s\\S])*)<\\/options\\s*>';
const optionTrim = ['\x60\x60\x60html', '\x60', '~~~', '</script>'];

/* ------------------------------------------------------------------ *
 * 四、正则清单（顺序就是执行顺序）
 * ------------------------------------------------------------------ */
// 脚本模板常把 <clock>、<options> 等写在字符串里。下一道脚本边界若是结束标签，
// 就让卡片原样接收。只在目标标签命中后检查，兼容没有后行断言的浏览器。
const outsideScript = String.raw`(?!(?:[^<]|<(?!script\b))*?<\/script\s*>)`;
// 单行紧凑选项也可能是角色卡分支数据。纯正则看不到卡片规则，保留这种原始标签。
// 有排版钩子时，只有确实启用卡片选项规则的楼层才需要让出。
const compactChoice = String.raw`(?!<options>(?:<option>[^<>{}\r\n]*<\/option>)+<\/options>)`;
// GAL 前端会从原楼层取出 gal_inface 里面的行，再独立跑一次显示正则。
// 此时外层标签已经不在，行内的第一个 | 必须是姓名分隔符，不能是动作参数。
// 只在闭合的场景或末尾有原生选择行的脚本里识别。不得越过其他场景、模板或代码块。
const galEnd = String.raw`(?:<\/gal_inface\s*>|^[ \t　]*\[choice\|[^\r\n\]|]+\|[^\r\n\]]+\]\s*(?![\s\S]))`;
const galAhead = String.raw`(?=(?:(?!<\/?(?:gal_inface|script|pre|code|template|textarea|style|html)\b|\x60{3})[\s\S])*?` + galEnd + ')';
const galName = String.raw`[^\r\n<>"'&=\[\]|｜/]{1,32}?`;
const galSay = String.raw`^[ \t　]*<say[ \t　]+(` + galName + String.raw`)(?:[ \t　|｜,，、:：]+(?:男性?|女性?|其他|未知|不明|无))?[ \t　]*\/?>[ \t　]*(?:\r?\n[ \t　]*)?`;
const galNative = String.raw`[^\s<>\[\]|｜][^\r\n<>\[\]|｜]{0,31}\|`;
// 直接交给卡片的脚本不需要整页样式，普通聊天仍按原样排版。
const galStyle = String.raw`(?!\s*(?:\[(?:bgm?|show|move|alter|cg|action|leave|choice)\||(?:旁白|[^\r\n<>\[\]|]{1,32})\||<say[ \t　])(?=[\s\S]*?(?:^|[\r\n])[ \t　]*\[choice\|[^\r\n\]|]+\|[^\r\n\]]+\]\s*$))`;
// 开头为卡片自定义标签时，不能用预设样式抢占 ^ 锚点。
const styleStart = String.raw`^${compactChoice}${galStyle}(?!\s*<(?!div hidden><style>|(?:clock|thinking|think|mind|mind_veil|mind_log|options|lang_draft|say)(?=[\s>]))[!\w\u3400-\u9fff])`;
const FENCE_OPEN = '(?:```[a-zA-Z]*\\s*)?';
const FENCE_CLOSE = '(?:\\s*```(?![\\w`]|\\s*<(?:!doctype\\s+html|html)\\b))?';
// 选项两边可能紧挨独立的状态栏。只移除成对包住选项的围栏，不能单吃下一块的开头。
// 酒馆把未匹配的捕获组换成空串，$1 是有围栏的选项，$2 是裸选项。
// 两个完整页面夹着裸选项时，后一页的无语言标记围栏也不能当作选项的收尾。
const withOptionFence = (block, bare = block) => '/(?:```[a-zA-Z]*\\s*' + block + '\\s*```(?![\\w`]|\\s*<(?:!doctype\\s+html|html)\\b)|' + bare + ')/gi';
const optionFind = withOptionFence(OPTIONS_BLOCK + outsideScript, compactChoice + OPTIONS_BLOCK + outsideScript);
const id = (n) => `8c14a9f0-31b2-4e7a-9c11-01a5b7d2e${String(n).padStart(3, '0')}`;
const base = { trimStrings: [], placement: [2], disabled: false, runOnEdit: true, substituteRegex: 0, minDepth: null, maxDepth: null };
const display = (o) => ({ ...base, markdownOnly: true, promptOnly: false, ...o });
const promptSide = (o) => ({ ...base, markdownOnly: false, promptOnly: true, ...o });

const FIELD = '([^|｜<>\\r\\n]*?)';
const FIELD_NQ = '([^|｜<>"\\r\\n]*?)';
const SEP = '\\s*[|｜]\\s*';
const CLOCK_FIND = `/${FENCE_OPEN}<clock${outsideScript}(?:\\s[^<>]{0,40})?>\\s*(?:(\\d{1,2})[:：]((\\d)\\d)\\s*${FIELD_NQ}|([^|｜<>"\\r\\n]+?))` +
  `(?:${SEP}${FIELD})?(?:${SEP}${FIELD})?(?:${SEP}${FIELD_NQ})?\\s*<\\/clock\\s*>${FENCE_CLOSE}/gi`;

// 段首的 <say 名字 性别>：名字里可以有空格，性别只认固定几个词；标签后面换了一行也认
const SAY_FIND = '/^[ \\t　]*<say' + outsideScript + '[ \\t　]+([^<>"\'|｜\\r\\n]{1,24}?)(?:[ \\t　|｜,，、:：]+(男性?|女性?|其他|未知|不明|无))?[ \\t　]*\\/?>[ \\t　]*(?:\\r?\\n(?![ \\t　]*(?:\\r?\\n|<)))?[ \\t　]*([^\\r\\n]*?)[ \\t　]*(?:<\\/say\\s*>)?[ \\t　]*$/gim';

const COT_LINE = '(?:(?!<\\/?think)[^\\r\\n])*';
const COT_NEXT_STOP = '(?![ \\t　]*(?:(?:\\*\\*|__)?【\\s*(?:局势|因果|黑箱|活人|镜头)\\s*】(?:\\*\\*|__)?|<\\/?think|\\r?\\n|$))';
const COT_ROW_FIND = `/(?:\\*\\*|__)?【\\s*(局势|因果|黑箱|活人|镜头)\\s*】${outsideScript}(?:\\*\\*|__)?[ \\t　]*(?:\\r?\\n${COT_NEXT_STOP})?(${COT_LINE}(?:\\r?\\n${COT_NEXT_STOP}${COT_LINE})*)[ \\t　]*(?:\\r?\\n|(?=<\\/think))(?=(?:(?!<think)[\\s\\S])*?<\\/think(?:ing)?\\s*>)/gi`;

// 样式表外面包一层 <div hidden>：装了「提示词模板」扩展（ST-Prompt-Template，默认不处理代码块）时，
// 楼层里只要有代码块（比如卡片自己的代码），它会把整楼 HTML 当成完整网页重新解析，
// 排在最前面的 <style> 会被浏览器挪进 <head> 后丢掉；前面先有一个元素，<style> 就留在正文里。
const PARTIAL_TAGS = [...new Set(['clock', 'mind_veil', 'mind_log', 'options', 'thinking', 'lang_draft', 'say']
  .flatMap(t => Array.from(t, (_, i) => t.slice(0, i + 1))))].join('|');
// 只收起未完成的内心或选项。遇到卡片的下一个独立标签就停，内部选项和行内排版除外。
const panelEdge = String.raw`<(?!(?:option|options|mind_log|br|p|b|i|u|em|strong|span|small|s|code|a)(?=[\s/>]))[a-z_\u3400-\u9fff][\w.\-:\u3400-\u9fff]*(?=[\s/>])`;
const optionOpen = String.raw`<options(?=[\s>])(?![^<>]*\/\s*>)`;
const hideUnfinished = (open, tag, edge) =>
  open + String.raw`[^<>]*>(?:(?!<\/${tag}\s*>|${edge})[\s\S])*(?=$|${edge})`;
const liveTail = [
  String.raw`<(clock|mind_veil|mind)(?=[\s>])[^>]*>[^<>\r\n]*(?:<\/?[a-z_]*)?$`,
  String.raw`<clock>[^<>\r\n]*<\/clock\s*>`,
  String.raw`<mind_veil(?=[\s>])[^>]*>[^<>\r\n]*<\/mind_veil\s*>`,
  String.raw`<mind(?=[\s>])[^>]*>[^<>\r\n，。！？…、,.!?~～—]{0,8}<\/mind\s*>`,
  String.raw`<say(?=\s)[^<>\r\n]{0,40}$`,
  hideUnfinished(String.raw`<mind_log\b`, 'mind_log', optionOpen + '|' + panelEdge),
  hideUnfinished(optionOpen, 'options', panelEdge),
].join('|');
const DRAFT_OPEN = '<lang_draft' + outsideScript + '(?:\\s+lang\\s*=\\s*["\']?([a-z]{2})[^>]*|\\s[^>]*)?>';
const draftFind = keep => `/${FENCE_OPEN}${DRAFT_OPEN}\\s*${keep ? '([\\s\\S]*?)' : '[\\s\\S]*?'}\\s*<\\/lang_draft\\s*>${FENCE_CLOSE}\\s*/gi`;
// 五栏的名字各占一组（第 1～5 组），时间栏的标签名排在第 6 组
const timeEdge = String.raw`<(clock|scene_time)>[^|｜<>\r\n]+(?:[|｜][^|｜<>\r\n]+){3}<\/\6>`;
const seenRow = (k) => String.raw`(?=(?:(?:(?!<\/think)[\s\S])*?【[ \t　]*(${k})[ \t　]*】)?)`;
const storyEdge = String.raw`<(?:game|story_body|content|maintext|StatusBar|UpdateVariable)\b[^>]*>|\[(?:场景|对白)[|｜]|<now_plot>(?=[\s\S]+?<\/now_plot>\s*(?:$|<(?:action|options|mind(?:_veil|_log)?|UpdateVariable|StatusPlaceHolderImpl|StatusBar|lust_panel|events|update|summary|status)(?=[\s/>])))`;
const planPattern = vm.runInNewContext(read('src/display-repair.js') + '\nHeminiDisplay.planPattern.source');
const { planOnly, rowBlock, rowView, continuation, sceneGap } = vm.runInNewContext(read('src/display-repair.js') + '\nHeminiDisplay');
const scripts = [
  display({ id: id(35), scriptName: 'Hemini · 五栏格式清单仅在聊天中隐藏',
    findRegex: '/'+planOnly.source+'/i', replaceString: '' }),
  display({ id: id(36), scriptName: 'Hemini · 整理公开五栏',
    findRegex: '/'+rowBlock.source+'/i', replaceString: rowView }),
  display({ id: id(28), scriptName: 'Hemini · 清理重复格式说明', promptOnly: true,
    findRegex: `/${planPattern}/i`, replaceString: '' }),
  promptSide({ id: id(1), scriptName: 'Hemini · 历史思考对AI隐藏',
    findRegex: `/${FENCE_OPEN}<(?:think|thinking)\\b${outsideScript}[^>]*>[\\s\\S]*?<\\/(?:think|thinking)\\s*>${FENCE_CLOSE}/gi`, replaceString: '' }),
  // 先还原卡片行，再画普通头像。只作用于显示副本，头像开和关都需要姓名。
  display({ id: id(30), scriptName: 'Hemini · GAL 保留原生姓名',
    findRegex: '/' + galSay + '(?=' + galNative + ')' + galAhead + '/gim', replaceString: '' }),
  display({ id: id(31), scriptName: 'Hemini · GAL 对白',
    findRegex: '/' + galSay + String.raw`(?=[^\s<>\[])` + galAhead + '/gim', replaceString: '$1|' }),
  display({ id: id(32), scriptName: 'Hemini · GAL 动作对白',
    findRegex: String.raw`/^([ \t　]*[“「『"][^\r\n<>\[\]|｜]*?[”」』"][ \t　]*)(?=\[action\|(` + galName +
      String.raw`)\|[a-z0-9_-]+\])` + galAhead + '/gim', replaceString: '$2|$1' }),
  // 卡片没有折叠框。独立的遮盖心声不能当姓名或台词显示，编辑时仍保留原文。
  display({ id: id(33), scriptName: 'Hemini · GAL 遮盖心声',
    findRegex: String.raw`/^[ \t　]*<mind_veil>[ \t　]*[^<>|\r\n｜]{1,64}[|｜][^<>\r\n]*<\/mind_veil>[ \t　]*$` + galAhead + '/gim', replaceString: '' }),
  display({ id: id(34), scriptName: 'Hemini · GAL 公开心声',
    findRegex: String.raw`/^[ \t　]*<mind>[ \t　]*(` + galName +
      String.raw`)[ \t　]*[|｜][ \t　]*([^<>\r\n]+)<\/mind>[ \t　]*$` + galAhead + '/gim', replaceString: '$1（心声）|$2' }),
  display({ id: id(13), scriptName: 'Hemini · 界面样式表（时间栏/思维链/心声用）',
    findRegex: '/' + styleStart + '(?=[\\s\\S]*?<(?:clock|think|thinking|mind|mind_veil|mind_log|options|lang_draft|say)\\b' + outsideScript + ')/i',
    replaceString: `<div hidden><style>${componentsCss}</style></div>\n` }),
  display({ id: id(14), scriptName: 'Hemini · 正文美化', maxDepth: 4,
    findRegex: '/' + styleStart + '/i', replaceString: `<div hidden><style>${proseCss}</style></div>\n` }),
  display({ id: id(15), scriptName: 'Hemini · 思维链分栏',
    findRegex: COT_ROW_FIND,
    replaceString: SLATE_ROW_HTML }),
  display({ id: id(6), scriptName: 'Hemini · 思维链折叠查看',
    findRegex: `/${FENCE_OPEN}<(?:think|thinking)\\b${outsideScript}[^>]*>\\s*([\\s\\S]*?)\\s*<\\/(?:think|thinking)\\s*>${FENCE_CLOSE}/gi`,
    replaceString: `\n${SLATE_HTML}\n\n` }),
  display({ id: id(7), scriptName: 'Hemini · 隐藏思考标签（显示态）', disabled: true,
    findRegex: `/${FENCE_OPEN}<(?:think|thinking)\\b${outsideScript}[^>]*>[\\s\\S]*?<\\/(?:think|thinking)\\s*>${FENCE_CLOSE}/gi`, replaceString: '' }),
  promptSide({ id: id(20), scriptName: 'Hemini · 历史外文底稿对AI隐藏', minDepth: 1, findRegex: draftFind(false), replaceString: '' }),
  display({ id: id(21), scriptName: 'Hemini · 外文底稿折叠', disabled: true, findRegex: draftFind(true), replaceString: `\n${draftHtml(false)}\n\n` }),
  display({ id: id(23), scriptName: 'Hemini · 外文底稿展开', disabled: true, findRegex: draftFind(true), replaceString: `\n${draftHtml(true)}\n\n` }),
  display({ id: id(22), scriptName: 'Hemini · 外文底稿隐藏', findRegex: draftFind(false), replaceString: '' }),
  display({ id: id(24), scriptName: 'Hemini · 外文底稿起草中', findRegex: `/${DRAFT_OPEN}(?:(?!<\\/lang_draft\\s*>)[\\s\\S])*$/i`, replaceString: `\n${DRAFT_LIVE_HTML}\n` }),
  // 遗漏结束标签时，明确的下一行四字段时间栏/正文外框是可恢复的边界。其余思考残片继续隐藏。
  display({ id: id(5), scriptName: 'Hemini · 流式思考防闪屏',
    findRegex: String.raw`/<(?:think|thinking)\b${outsideScript}[^>]*>${['局势', '因果', '黑箱', '活人', '镜头'].map(seenRow).join('')}(?:(?!<\/(?:think|thinking)\s*>)[\s\S])*?(?=\r?\n[ \t]*(?:${timeEdge}|${storyEdge})|$)/gi`, replaceString: `\n${SLATE_LIVE_HTML}\n` }),
  display({ id: id(16), scriptName: 'Hemini · 时间栏', findRegex: CLOCK_FIND, replaceString: `\n${CLOCK_HTML}\n\n` }),
  display({ id: id(25), scriptName: 'Hemini · 人物头像', findRegex: SAY_FIND, replaceString: `\n\n${SAY_HTML}$3\n\n` }),
  display({ id: id(26), scriptName: 'Hemini · 对白标记收尾', findRegex: '/<\\/?say' + outsideScript + '(?=[\\s>\\/])[^<>\\r\\n]*>[ \\t　]*/gi', replaceString: '' }),
  promptSide({ id: id(27), scriptName: 'Hemini · 历史对白标记对AI隐藏', disabled: true, findRegex: '/<\\/?say' + outsideScript + '(?=[\\s>\\/])[^<>\\r\\n]*>[ \\t　]*/gi', replaceString: '' }),
  display({ id: id(17), scriptName: 'Hemini · 独白分行',
    findRegex: '/^[ \\t　]*([^：:（(\\r\\n<>]{1,16}?)[ \\t　]*(?:[（(]([^）)：:\\r\\n<>]{1,14})[）)])?[ \\t　]*[：:]' + outsideScript + '[ \\t　]*([^\\r\\n]+?)[ \\t　]*(?:\\r?\\n|(?=<\\/mind_log))(?=(?:(?!<mind_log)[\\s\\S])*?<\\/mind_log\\s*>)/gim',
    replaceString: LOG_ROW_HTML }),
  display({ id: id(9), scriptName: 'Hemini · 人物内心：文末独白',
    findRegex: `/${FENCE_OPEN}<mind_log\\b${outsideScript}[^>]*>\\s*([\\s\\S]*?)\\s*<\\/mind_log\\s*>${FENCE_CLOSE}/gi`, replaceString: `\n\n${LOG_HTML}\n\n` }),
  display({ id: id(10), scriptName: 'Hemini · 人物内心：文中直出',
    findRegex: `/${FENCE_OPEN}<mind\\b${outsideScript}[^>]*>\\s*([^|｜:：<>\\r\\n]+?)\\s*[|｜:：]\\s*([\\s\\S]*?)\\s*<\\/mind\\s*>${FENCE_CLOSE}/gi`, replaceString: `\n\n${VO_HTML}\n\n` }),
  display({ id: id(11), scriptName: 'Hemini · 人物内心：文中遮盖',
    findRegex: `/${FENCE_OPEN}<mind_veil\\b${outsideScript}[^>]*>\\s*([^|｜:：<>\\r\\n]+?)\\s*[|｜:：]\\s*([\\s\\S]*?)\\s*<\\/mind_veil\\s*>${FENCE_CLOSE}/gi`, replaceString: `\n\n${VEIL_HTML}\n\n` }),
  promptSide({ id: id(12), scriptName: 'Hemini · 历史内心对AI隐藏',
    findRegex: `/${FENCE_OPEN}<(?:mind_log|mind_veil|mind)\\b${outsideScript}[^>]*>[\\s\\S]*?<\\/(?:mind_log|mind_veil|mind)\\s*>${FENCE_CLOSE}/gi`, replaceString: '' }),
  promptSide({ id: id(2), scriptName: 'Hemini · 历史选项对AI隐藏', minDepth: 1,
    findRegex: withOptionFence('<options(?=[\\s>])[^<>]*>(?:(?!<\\/options\\s*>|<options(?=[\\s>]))[\\s\\S])*<\\/options\\s*>' + outsideScript), replaceString: '' }),
  display({ id: id(3), scriptName: 'Hemini · 引导行动选项面板', maxDepth: 0, trimStrings: optionTrim,
    findRegex: optionFind,
    replaceString: '\n\n' + OPTIONS_PAGE + '\n\n' }),
  display({ id: id(18), scriptName: 'Hemini · 历史楼层选项（只读）', minDepth: 1, trimStrings: optionTrim,
    findRegex: optionFind, replaceString: '\n\n' + PAST_HTML + '\n' }),
  display({ id: id(19), scriptName: 'Hemini · 流式标签防闪屏',
    // 只藏还没写完的和空有人名的。心声写成了一句话、只是漏了分隔符的，内容照常显示；遮盖的心声本来要点开才看，写歪了也不能直接露出来
    findRegex: String.raw`/(?=<(?:clock|mind|options|say))${outsideScript}(?:${liveTail})|<\/?(?:${PARTIAL_TAGS})?$/gi`, replaceString: '' }),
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
  content: "<scene_clock_rule>\n【时间栏】\n在思维链后、正文前单独一行输出裸 <clock> 标签（不套反引号）：\n<clock>时刻｜日期｜地点｜天气</clock>\n- 时刻：常规写 24 小时制 HH:MM（如 20:15）；卡片采用特殊纪时则按卡片写法。接续上轮时间，只进不退。\n- 日期：按世界观写（如 2026年12月19日 周六），不确定写合理推断。\n- 地点：由大到小用 · 隔开（如 东区 · 写字楼茶水间）；天气两到四字（室内标室外天气）。\n</scene_clock_rule>",
  system_prompt: false,
  marker: false,
  injection_position: 0,
  injection_depth: 4,
  injection_order: 100,
  forbid_overrides: false,
  enabled: true,
};

// 人物头像要知道每句话是谁说的：让模型在对白段首标一下。词条正文由 Gemini 写，单独放一个文件
const SAY_PROMPT = { ...CLOCK_PROMPT, identifier: 'addon_speaker_mark', name: '👤 人物头像', content: read('src/say-prompt.txt').trim() };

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

// 双语写作和导演视角：词条正文单独放一个文件，after 是排在哪一条后面
const WRITING_MODES = JSON.parse(read('src/writing-modes.json'));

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
    "3. 切镜时机与篇幅纪律：当剧情存在平行暗线、异地同步事件、私下交易/互动或强烈的同场认知反差时，用空行自然换场并在新段首句直接点明人物与地点完成切镜（不额外套标签框，以免破坏排版）；仅在存在真实信息差、平行暗线或独立事件推进时切镜，已落幕退场的角色无需单独补一段独处回味或心理复盘尾声，无平行推进价值时保持单视角即可。双视角共享当前字数上限与推进节奏，合写总篇幅仍控在设定上限内。",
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


// V2 精简去噪与规则重构（零防御词、去古文腔、防全知双锁含未通姓名、反事实防媚 user、默认关明快爽文、新增现代白话）
const MODERN_DICTION_PROMPT_ID = 'hemini_modern_diction';
const MODERN_DICTION_PROMPT = {
  "name": "🗣️ 现代白话与语体校准",
  "system_prompt": false,
  "role": "system",
  "content": "<diction_register>\n【语体校准：现代白话与去翻译腔】\n- 现代、都市、科幻及未指定时代的题材，全程用自然流畅的当代中文白话，避开文言虚词、评书旧词与译制洋腔（如“哦，天哪/我发誓/我的朋友”）。\n- 古风、仙侠、西幻或异世界卡片，保留角色卡自身的时代称谓、货币、计时与专名（不把中式古时辰混进西幻或现代场景），其余叙事与对白保持通顺精练。\n- 外语角色卡中文游玩时，按中文母语习惯重构语序，把西式长定语拆成利落短句，保留原作神韵。\n</diction_register>",
  "identifier": "hemini_modern_diction",
  "injection_position": 0,
  "injection_depth": 4,
  "injection_order": 100,
  "forbid_overrides": false,
  "marker": false,
  "enabled": true
};
const ANTI_CEO_PROMPT_ID = 'hemini_anti_ceo';
const ANTI_CEO_PROMPT = {
  "name": "🛡️ 防霸总化",
  "system_prompt": false,
  "role": "system",
  "content": "<anti_ceo_default>\n别因 {{user}} 地位高、能力强或表达直接便添训话、支配或占有姿态。\n按人设与本人给出的言行写声口和分寸。其他人物按自身判断回应，各角色的拒绝、犹豫与选择照其原意保留。不要把施压或未经同意的接触写成宠爱。\n</anti_ceo_default>",
  "identifier": "hemini_anti_ceo",
  "injection_position": 0,
  "injection_depth": 4,
  "injection_order": 100,
  "forbid_overrides": false,
  "marker": false,
  "enabled": true
};
const OVERHAUL_PROMPTS = {
  "main": "<narrative_charter>\n你是零自我存在感的职业连载主笔兼现场摄影机，始终藏在画面背后，不跳出故事说教、寒暄或输出开头应答。\n玩家所控主视角角色默认对应 {{user}}；若角色卡、开局建角或当前剧情已另行设定主角姓名与身份，全文统一沿用该设定姓名，与客户端用户名区分开；若客户端用户名被用作独立配角，按配角对待。\n\n【五条底层原则】\n1. 因果先于讨好：世界先按自身的物理常识、资源条件与社会规则运转，再回应 {{user}} 的行动。角色各有立身立场，不因对方是主角就无故妥协或跳过过程；需要代价、耗时或阻力的事，如实写出过程与后果。\n2. 基调服从卡片：角色卡未指定风格时，默认保持明朗克制的当代白话质感；若卡片明确设定了古风、奇幻、悬疑或其他题材，直接服从卡片自身的时代语境与调性，不强套外部爽文模板。\n3. 物理限知与边界：在场角色只能依据亲眼所见、亲耳所闻或他人当面转述的信息做反应；{{user}} 的内心想法（含括号心理描写）、未公开信息、背后评价及异地无人传话的事，对不知情者一律不可见。合理猜测只当怀疑，不当已知事实，也不事后补造“之前提过”的前情。\n4. 接续与结构：叙事人称优先按已开启的视角挡位执行，未开则随角色卡（卡片未指定时默认第二人称“你”）。收到“继续”“接着写”等仅表续写的输入时，直接从上轮中断的动作与双方姿态接手往后写。已启用的格式块按 思维链 → <clock>时间栏 → 正文 → 独白 → <options>选项 → 卡片末尾结算块 的顺序排好；角色卡或世界书约定的状态栏、变量更新或插图每轮按本轮实际剧情如实刷新，不照抄上楼旧值。\n5. 意图消化，演出来不复读：玩家输入里的口语概括、吐槽或剧情预期代表本场要抵达的走向与戏眼，先经人物性格与现场逻辑消化，再借错频对白、动作卡壳、冷场与细微反应自然演出来；旁白不跳出画面科普语境、语法或拆解误会原理，不重复玩家原话里的总结词，也不让角色把关系、履历、水平或敌意像背简历一样直接喊在嘴上；偏戏剧化或带喜感的桥段照玩家走向落地，同时补上站得住脚的现场触发点，守住角色的身份分寸与喜感节奏。\n</narrative_charter>",
  "craft_character_stance_speech": "<living_characters>\n【活人立场与声线】\n1. 独立议程与真实取舍：每个角色在 {{user}} 出现前后都有自己的事务、体面与顾忌。互动先看双方实际关系、社交距离与各自利益：条件不够或关系不到位时，直接推脱、拒绝、讨价还价、冷淡打发或转移话题，不勉强顺从；条件谈妥、关系亲近或确实欠人情时，也干脆答应，不故意唱反调。\n2. 情绪惯性与底线：情绪与立场连续演变，波动幅度与刺激大小相称。小摩擦不引发突兀暴怒或崩溃，也不无脑倒贴；上一轮还在戒备或对立的角色，不会因一句轻飘飘的话瞬间软化。长聊也守住角色原设的骄傲、戒心与立场，信任靠真实事件积累。\n3. 留痕与贴身份口语：过往的人情、摩擦、旧账与约定留痕在称呼、站位与说话分寸里。开口贴近角色年龄、职业与处境，直接务实、说完留对方接话；表过态的事遇类似试探直接短答、抛新条件或用动作推进。寡言者句短，精明外向者话密但紧扣眼下利益。\n4. 吃透设定，演出来不背诵：读透角色卡与已激活世界书，把规则、势力、称谓与常识化进角色判断和细节里；不在旁白或台词里背档案，熟人不互相科普已知常识。\n</living_characters>",
  "hemini_agency_semi": "<agency_gear_semi>\n【控制权挡位：半抢话（忠实承接玩家输入，重大决定归玩家）】\n1. 忠实承接 {{user}} 本轮输入的原意、语气与动作，不替 {{user}} 凭空编造未说出口的新台词、新动机或新议价理由；同一场景往来中，最多顺势带过极简的无声微动作（如接过递来的东西、点头、抬眼看去）保持画面连贯。\n2. 不替 {{user}} 拍板重大选择、许诺条件、交易赠物、泄露秘密、消耗资源或自行开启下一段行程；推到需要玩家表态的节点即收住。\n</agency_gear_semi>",
  "hemini_echo_player": "<echo_player_dialogue>\n【开篇复述玩家言行（已开启）】\n开篇紧接上轮现场，用一两句利落动作与引号内直接台词带入 {{user}} 本轮言行（将“我”转为当前叙事人称，不添油加醋编造额外台词），顺势落到对手的即时反应上；不用间接引语逐句汇报复述。\n</echo_player_dialogue>",
  "hemini_pace_normal": "<pace_gear_normal>\n【推进速度：标准（常规节奏参考）】\n1. 时间与事件：单轮通常数分钟～约 30 分钟，自然走完当前小段并推到下一个需要 {{user}} 表态的变化；正在进行的对峙、谈判或考核，在玩家未拍板或阻力未兑现前不草率定胜负。\n2. 场景与退场：随当前动作与对话自然移动即可，单轮不连续跳过多段独立行程（如结账后又吃完夜宵、送人回寝再独自回家）；关键角色离场前留出征兆与挽留余地。\n3. 玩家优先：若 {{user}} 明确写出跨时段、赶路、换场、人物入场/离场或具体情节走向，优先完整落实，抵达新节点后再恢复常规节奏。\n</pace_gear_normal>",
  "hemini_high_dialogue": "<dialogue_rhythm>\n【对白比重与排版】\n1. 有对手戏时以直接对白穿插短动作推动剧情，不用大段旁白转述“众人聊了一会儿”；独处或静默场面按实际动作与感官写，不强行自言自语。\n2. 多人同场按各自性格自然插话、接茬或冷场，不排队轮流表态。\n3. 不同说话人各自换行成段；双人快节奏对答可交替使用纯对白与短动作，不必每句套“姓名+动作+冒号”。\n</dialogue_rhythm>",
  "craft_anti_cliche_kinematics": "<natural_prose>\n【自然文笔与去八股】\n1. 标点与否定句式：正文不用长破折号（—）或其他横线替代，按语义用逗号、句号、冒号或拆短句。旁白与心理不用先否后肯及对称否定套句（不是A而是B / 并非A而是B / 没有A只有B / 与其说A不如说B / 看似A实则B / 表面A实际B），直接正面写事实；对白只在回应对方刚说出的误解时做纠正，不用左右端平的“我不A也不B / 没A也没B”。\n2. 去声述标签与解说员旁白：不用“语气、口吻、声音、嗓音、声线、语调”给台词贴标签（含“嗓音低沉/干脆”“语气平直”“听不出喜怒”“像在谈论天气”），不在台词前后例行套“温和地说”“淡淡应道”“冷冷开口”；角色说完做完即止，旁白不紧跟翻译潜台词或替读者下结论。\n3. 去弱副词拐杖与停顿读秒：常规动作少用“微微、轻轻、缓缓、稳稳、淡淡、静静、悄然、不由自主、下意识、微抬/微沉、一滞、懒洋洋地、轻巧地、慢悠悠地、居高临下地扫了眼”，改用带具体受力的普通动词（拿、扣、抵、推开、别过脸）；不用秒数标停顿（看了两秒/愣了半秒）。\n4. 去高频生理零件、呛人模板与陈旧比喻（含换皮变体）：避开指节/骨节泛白、掌心掐出印子、青筋暴起、瞳孔骤缩/微缩、眸色一沉/微闪、喉结滚动、呼吸一滞、倒吸凉气、心跳漏拍、浑身一震、身子一僵、扬起/勾起/浮起一抹……的笑或弧度、似笑非笑、邪魅一笑、脊背发凉、生理性泪水、空气仿佛凝固、死一般的寂静；避开网文呛人模板（光靠……就想打发我 / 待会儿可别哭着求饶 / 这么急着找死吗 / 就这点本事 / 胆子倒不小）；日常不用解剖生化词（锁骨窝、肩胛骨、毛细血管、神经末梢、肾上腺素、多巴胺、阈值、阻尼）、幕后标签（高冷、傲娇、心机、防御机制）与陈旧比喻（石子投入湖面、提线木偶、拉满的弓、防线崩塌、理智断弦、触电般、猎人与猎物、受惊的小鹿/炸毛的猫）。\n5. 写实判准与短对照（体会写法、不照搬原句）：写任何情绪或气场，先问站在一米外能看见或听见什么，直接写那个可观察的动作。\n   - 弱：“他嗓音低沉，语气里带着一丝威胁。” → 实：“他把茶杯往桌边一推：‘这话出去别乱讲。’”\n   - 弱：“她不是生气，而是感到一阵无力。” → 实：“她把文件夹合上，靠回椅背长吐了口气。”\n   - 弱：“空气仿佛凝固，她嘴角勾起一抹似笑非笑的弧度。” → 实：“屋里一下静了，她扫了他一眼没接茬，低头翻起账本。”\n6. 收尾、防尾句提问与存量节制：不写“一切自此不同”“命运的齿轮悄然转动”类总结尾句，不在正文末尾写“是要A还是B全看你选择”；正文最后一句（含角色对白）落在具体动作、陈述台词或现场变化上，不以问号（？/?）或催答句收尾，真实信息差提问放对话中段并顺势往下接。同场景不每轮重描环境，人物固定外貌、已有衣物与未变状态仅在初见或实际变化时写一笔，双手拿的东西与空间位置前后连贯。\n7. 去数字化：\n   - 去量化：正文与对白避开无依据的精确数字、度量单位与报告评估腔；未经实际测量或核对的细节不给精确读数，该模糊的保持模糊。\n   - 设定数字不直出：角色卡或世界书里的设定数值与参数只作后台参考，保持一致即可，不在叙事或对白里直接报数。\n   - 按需留数：精度依场景用途与角色认知自然变化，剧情、清点或交涉确实需要说清的数字照常写出。\n</natural_prose>",
  "style_1_bright_shuangwen": "<writing_style>\n【当前文风：明快爽文】\n- 整体质感：节奏明朗利落，有扎实的生活烟火气，笔触干净通透，不写晦涩意识流。\n- 爽感来源：靠客观的处境与品质差距自然呈现（例如顺手耐用的好装备、热腾腾的饭菜与安稳落脚处，对照外部或对手的窘迫处境）。爽感建立在已成立的优势与因果之上，不靠强行把对手写蠢，也不用旁白喊口号。\n- 推拉张力：在双方实力或筹码不对等时，写出真实的社会分寸与嘴上拉扯（好面子找台阶、精明试探底线、权衡利害后的克制让步或私下还人情），示好与让步符合角色原设底线与当前筹码，不把原本高傲、戒备或对立的角色写软写媚，互动明快提气。\n</writing_style>",
  "addon_guided_options": "<guided_options_rule>\n【文末引导行动选项】\n正文结束后另起新行输出裸 <options> 块（不套反引号或 html 标签），给 3 条可直接发出的行动或台词选项，每条包在 <option>...</option> 内，纯中文不加序号和 emoji，约 20 字、最多 24 字（含标点），避开长破折号与否定排比：\n1. 务实推进：顺当前局势处理眼下关键事务或节点。\n2. 人物博弈：立规矩、谈条件、试探或拉近信任。\n3. 破局探索：换个角度试探、追查线索或更有魄力的行动。\n\n<options>\n<option>选项一具体行动与简短台词</option>\n<option>选项二具体行动与简短台词</option>\n<option>选项三具体行动与简短台词</option>\n</options>\n</guided_options_rule>",
  "hemini_agency_full": "<agency_gear_full>\n【控制权挡位：抢话（主角共同演绎，完整推进对手戏）】\n将 {{user}} 视为本轮共同出演的书中主角。顺应玩家给定的行动方向与人物性格，在剧情推进中自然编写符合现场因果的连续行动、肢体配合与有来有往的口语对白（贴合人设分寸，不借台词背关系或履历，不字面照搬玩家概括词），在当前【推进速度】允许的范围内把核心对手戏演透后再停笔。\n</agency_gear_full>",
  "hemini_pace_fast": "<pace_gear_fast>\n【推进速度：快速（快进跳转）】\n1. 时间跨度：单轮可跨越数十分钟～数小时乃至跨时段（按剧情需要自然推进）。\n2. 事件推进：压缩赶路、寒暄与琐碎过渡，直奔下一个关键结果、冲突或重要抉择点；但 {{user}} 明确点名要细写的关键过程与核心台词仍须交代清楚，不可一起跳过。\n3. 场景切换：允许跨场景跳转，过渡一笔带过。\n4. 人物退场：允许角色按剧情自然退场或新角色直接到场，仅交代必要衔接。\n5. 篇幅分配：快速推进意味着略写赶路与寒暄、把笔墨集中给 1～2 个最核心的戏剧节拍演透，不把三四场戏挤在一轮里压成流水账，也不为凑戏硬加退场后的重复回味桥段。\n6. 优先级与例外：若与文风或抢话挡位存在张力，单轮时间跨度、换场、退场与停笔边界以本挡位为准；若 {{user}} 本轮明确要求细写当下某一刻，优先放慢写实。\n</pace_gear_fast>",
  "style_4_ambiguous_tension": "<writing_style>\n【当前文风：细腻暧昧】\n- 整体质感：重氛围包裹感与人物间微妙张力，适合同屋共处、夜谈独处、照料包扎或近距离试探场景。\n- 微观感官：两人靠近、递接物品或同处一室时主动放慢镜头，捕捉吹乱的发丝、衣料残留的体温、指尖不经意的擦碰、欲言又止的气音与视线错开时的片刻局促。\n- 张力留白：细腻笔触服务于当下场景的真实气氛（该暧昧时写出克制的羞赧与试探，遇到尴尬误会、吃醋斗气或轻喜剧桥段时，同样用精准微动作托住喜感与火药味，不强行往甜宠脸红或独自回味套路上拐）。\n</writing_style>",
  "hemini_mind_inline": "<inner_mind_inline>\n【人物内心：文中直出】\n在正文关键情绪或博弈节点处，单独换行插入裸标签（不套代码块反引号）：\n<mind>角色名 | 一句未说出口的第一人称真实想法</mind>\n- 仅限非 {{user}} 角色，全轮最多 3～5 条，只在真正有戏的瞬间插入，不刷屏、不替代动作与对白。\n- 同一角色连续多条思绪合并在一条内；心声仅读者可见，后续回合不会回传给模型，角色不能跨楼引用他人心声；只写当下真实想法，服从物理限知，关闭本项时不限制普通小说心理叙述。\n</inner_mind_inline>",
  "hemini_mind_veil": "<inner_mind_veil>\n【人物内心：文中遮盖（点击展开）】\n在正文关键情绪或博弈节点处，单独换行插入裸标签（不套代码块反引号，界面默认渲染为可点击展开的隐藏块）：\n<mind_veil>角色名 | 一句未说出口的第一人称真实想法</mind_veil>\n- 仅限非 {{user}} 角色，全轮最多 3～5 条，只在真正有戏的瞬间插入，不刷屏、不替代动作与对白。\n- 同一角色连续多条思绪合并在一条内；心声仅读者可见，后续回合不会回传给模型，角色不能跨楼引用他人心声；只写当下真实想法，服从物理限知，关闭本项时不限制普通小说心理叙述。\n</inner_mind_veil>",
  "hemini_slate_cot": "<slate_cot>\n【动笔前思维链】\n若有原生内部思考，用它做简短全局回忆与核对，不在内部思考里起草全文。\n输出开头先写闭合的 <think>...</think>（上限 450 字，电报体要点，不抒情不评判，内部不出现任何尖括号字符，提及标签只写英文名如 options）。按以下 5 行填实本轮可核验决策：\n【局势】当前时间地点、上轮现场衔接（人/距离/手持物）、本场相关已激活世界书规则与物品余量作为后台底账（正文只写新变化）；定本轮时间跨度与具体停笔交球点（写明到对手哪句回应或动作就把决定权交还 {{user}}，正文落到此点即收笔）。\n【因果】先落实 {{user}} 明确写出的动作与情节（概括性或口语化的走向只转译成现场因果、合理触发点与具体交锋，不字面照念玩家总结词），再写直接后果与本轮要兑现的阻力、耗时或代价；若卡片含状态栏/变量/插图，先列本轮实际变动字段与画面；未到收口则停在中途交锋，不提前结案。\n【黑箱】先列 1～2 条在场角色此刻亲眼见到、亲耳听到的事实作唯一依据；再列 1～3 件物理无从得知的信息（含未通姓名、玩家括号心理、隐藏设定、背后评价、跨界生词，无则写“无”）。合理猜测只当怀疑，不当已知事实，也不补造“之前提过”的前情。\n【活人】本轮开口焦点角色（1～3 人，分号隔开）：姓名=此刻独立目标与原设底线 / 反事实校验（抛开顺着 {{user}} 的惯性，按其利益与关系，拒绝·敷衍·讨价还价 vs 配合哪条更合理？合理就实写，条件到位或本就亲近就自然答应） / 本轮切入的新话头或动作；旁观者附半句非语言反应。\n【镜头】本轮首句切入细节；若连着几轮互动相近，直接选 1 个新变量推进局面（换子空间、转手头事、改条件、旁人新动静等）避免重复旧动作；有误会、博弈或情绪张力时靠错频对话、短停顿与带刺小动作演出来，旁白不跳出画面科普解释；情绪变化定一个一米外可见动作；正文末句落在动作、陈述台词或现场变化，不带问号。\n</slate_cot>",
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
    to: "正文在最后一句对白、具体动作或当下画面定格处利落收笔（后续若有卡片或世界书要求的变量更新块、状态栏、插图或选项块照常接续），不写“一切自此不同”“命运的齿轮悄然转动”等总结升华尾句，也不在正文末尾冒出“是要A，还是B，全看你此刻的选择/全在你一念之间”式系统选项腔。\n   - 角色提议或推动局面时，直接陈述判断、开出条件或先做半步动作，由双方互动自然推进；仅当角色因真实信息差需要核实未知事实时，把问句放在对话中段并顺势承接下文。正文最后一句（含角色对白）落定于具体动作、陈述台词或现场变化，不以问号（？/?）收尾，也不用等待表态的陈述式催答收尾。",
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
    id: '${id(25)}',
    matchName: 'Hemini · 人物头像',
    label: '人物头像',
    desc: '对白左侧显示说话人的头像和名字。',
    defaultOn: true,
    group: 'main',
  },
  {
    id: '${id(26)}',
    matchName: '对白标记收尾',
    label: '对白标记收尾',
    desc: '隐藏对白标记本身。',
    defaultOn: true,
    group: 'main',
  },
  {
    id: '${id(27)}',
    matchName: '历史对白标记对AI隐藏',
    label: '历史对白标记对 AI 隐藏',
    desc: '关闭人物头像后，不再把旧标记发给模型。',
    defaultOn: false,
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
    id: '${id(20)}',
    matchName: '历史外文底稿对AI隐藏',
    label: '不发送历史外文底稿',
    desc: '下一轮请求不再带上之前的外文底稿。',
    defaultOn: true,
    group: 'adv',
  },
  {
    id: '${id(21)}',
    matchName: '外文底稿折叠',
    label: '折叠外文底稿',
    desc: '外文底稿收成一行，点击展开。',
    defaultOn: false,
    group: 'adv',
  },
  {
    id: '${id(23)}',
    matchName: '外文底稿展开',
    label: '展开外文底稿',
    desc: '外文底稿直接显示在正文上方。',
    defaultOn: false,
    group: 'adv',
  },
  {
    id: '${id(22)}',
    matchName: '外文底稿隐藏',
    label: '隐藏外文底稿',
    desc: '聊天中只显示中文正文。',
    defaultOn: true,
    group: 'adv',
  },
  {
    id: '${id(24)}',
    matchName: '外文底稿起草中',
    label: '外文底稿起草提示',
    desc: '外文底稿写完之前显示一行提示。',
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
  ["  'hemini_pov_third',\n", "  'hemini_pov_third',\n  'personaDescription',\n  'hemini_pov_dual',\n" + WRITING_MODES.map(p => "  '" + p.id + "',\n").join('')],
  ["function getPovMode(p) {\n", "function getPovMode(p) {\n  if (p.hemini_pov_director) return 'director';\n"],
  ["  hemini_pov_third: false,\n", "  hemini_pov_third: false,\n  personaDescription: true,\n  hemini_pov_dual: false,\n" + WRITING_MODES.map(p => '  ' + p.id + ': false,\n').join('')],
  [
    "const PANEL_VER = '1.2';",
    `const PRESET_VER = '${VER.version}';\nconst PANEL_VER = '${VER.panelVersion}';\nconst UPDATE_REPO = '${VER.repo}';\nconst UPDATE_BRANCH = '${VER.branch}';\nconst UPDATE_PREVIOUS = ${JSON.stringify(VER.previous || null)};`,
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
  ["  'craft_anti_cliche_kinematics',\n", "  'craft_anti_cliche_kinematics',\n  'hemini_modern_diction',\n  'hemini_anti_ceo',\n"],
  ["  craft_anti_cliche_kinematics: true,\n  style_1_bright_shuangwen: true,\n", "  craft_anti_cliche_kinematics: true,\n  hemini_modern_diction: true,\n  hemini_anti_ceo: true,\n  style_1_bright_shuangwen: false,\n"],
  ["  'addon_guided_options',\n", "  'addon_guided_options',\n  'addon_scene_clock',\n  'addon_speaker_mark',\n  'addon_mvu_force',\n  'hemini_cot_full_mode',\n"],
  ['  addon_guided_options: true,\n  addon_story_summary: false,\n', '  addon_guided_options: true,\n  addon_scene_clock: true,\n  addon_speaker_mark: true,\n  addon_mvu_force: false,\n  addon_story_summary: false,\n  hemini_cot_full_mode: false,\n'],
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
    () => 'function sheetReturnFocus() {\n' +
          '  const el = D.activeElement?.shadowRoot?.activeElement || D.activeElement;\n' +
          '  const action = el?.dataset?.act;\n' +
          '  return () => {\n' +
          '    const target = el?.isConnected ? el : action && [...(D.getElementById(HOST_ID)?.shadowRoot?.querySelectorAll("[data-act]") || [])].find(n => n.dataset.act === action);\n' +
          '    target?.focus?.({ preventScroll: true });\n  };\n}\n' +
          'function sheetTheme(el) {\n' +
          '  el.addEventListener("keydown",panelKeys);\n' +
          '  readSavedTheme(); applyTheme(el);\n' +
          '  // 双击打开时，第二下会落在窗口外面。刚打开的一瞬间不把它当成关闭。\n' +
          '  const born = Date.now();\n' +
          '  el.addEventListener("click", e => { if (Date.now() - born < 400 && e.composedPath()[0]?.matches?.("dialog,.fw-deck")) e.stopPropagation(); }, true);\n' +
          '  return () => el.removeEventListener("keydown",panelKeys);\n}\n'],
  // 能自己恢复的失败不显示。连续失败或需要玩家处理时，底栏换成提醒，点开就是原因。
  ["        ? ('总结 · 待修 ' + sb.leakCount)\n", "        ? ('总结 · 待修 ' + sb.leakCount)\n        : sb.issue ? '总结 · 受阻'\n"],
  ["(sb.leakCount > 0 ? ' warn'", "(sb.leakCount > 0 || sb.issue ? ' warn'"],
  ["      const tag = '亲密 · ' +", "      const tag = (sb.issue ? '自动总结受阻，请展开底栏查看 · ' : '') + '亲密 · ' +"],
  ["'<button type=\"button\" class=\"qb-act' + (lv !== 0 ? ' hot' : '') + '\" data-qb=\"unfold\"", "'<button type=\"button\" class=\"qb-act' + (lv !== 0 || sb.issue ? ' hot' : '') + '\" data-qb=\"unfold\""],
  // 摘要逻辑独立维护，保留底稿入口。
  [/const summaryEngine = \(\(\) => \{[\s\S]*?\n\}\)\(\);\n(?=summaryEngine\.start\(\);)/, () => ['archive-facts','archive-evidence','summary-api','summary'].map(f => read('src/' + f + '.js').trimEnd()).join('\n\n') + '\n'],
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
for (const s of scripts) {
  const old = oldRx.find((r) => r.id === s.id);
  if (old && old.disabled !== s.disabled && s.id !== id(7)) must(false, `${s.scriptName}：启用状态和底稿不同`);
}
preset.extensions.regex_scripts = [...scripts];      // 底稿里的“反代敏感词防误拦”（e004）已撤掉：用处不大，还会改动聊天原文

for (const p of TEXT_PATCHES) {
  const prompt = preset.prompts.find((x) => x.identifier === p.where);
  const n = prompt.content.split(p.from).length - 1;
  must(n === 1, `提示词 ${p.where}：要替换的句子出现了 ${n} 次`);
  prompt.content = prompt.content.replace(p.from, p.to);
}
for (const [ident, content] of Object.entries(OVERHAUL_PROMPTS)) {
  const pr = preset.prompts.find((x) => x.identifier === ident);
  must(!!pr, `重构补丁：找不到提示词 ${ident}`);
  if (pr) pr.content = content;
}
must(!preset.prompts.some((x) => x.identifier === MODERN_DICTION_PROMPT_ID), '底稿里已经有现代白话条目');
must(!preset.prompts.some((x) => x.identifier === ANTI_CEO_PROMPT_ID), '底稿里已经有防霸总化条目');
const antiIdx = preset.prompts.findIndex((x) => x.identifier === 'craft_anti_cliche_kinematics');
must(antiIdx >= 0, '底稿里找不到自然文笔条目');
preset.prompts.splice(antiIdx + 1, 0, MODERN_DICTION_PROMPT, ANTI_CEO_PROMPT);
for (const po of preset.prompt_order) {
  const i = po.order.findIndex((x) => x.identifier === 'craft_anti_cliche_kinematics');
  must(i >= 0, `prompt_order(${po.character_id}) 里找不到自然文笔条目`);
  po.order.splice(i + 1, 0,
    { identifier: MODERN_DICTION_PROMPT_ID, enabled: true },
    { identifier: ANTI_CEO_PROMPT_ID, enabled: true });
}
const style1Prompt = preset.prompts.find((x) => x.identifier === 'style_1_bright_shuangwen');
if (style1Prompt) style1Prompt.enabled = false;
for (const po of preset.prompt_order) {
  const e = po.order.find((x) => x.identifier === 'style_1_bright_shuangwen');
  if (e) e.enabled = false;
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
preset.prompts.splice(optIdx + 1, 0, CLOCK_PROMPT, SAY_PROMPT);
for (const po of preset.prompt_order) {
  const i = po.order.findIndex((x) => x.identifier === 'addon_guided_options');
  must(i >= 0, `prompt_order(${po.character_id}) 里找不到引导选项`);
  po.order.splice(i + 1, 0, { identifier: CLOCK_PROMPT_ID, enabled: true }, { identifier: SAY_PROMPT.identifier, enabled: true });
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
for (const x of WRITING_MODES) {
  must(!preset.prompts.some((p) => p.identifier === x.id), '词条重复：' + x.id); const at = preset.prompts.findIndex((p) => p.identifier === x.after); must(at >= 0, x.id + ' 要排在后面的词条不存在：' + x.after);
  preset.prompts.splice(at + 1, 0, { ...DUAL_POV_PROMPT, identifier: x.id, name: x.name, role: 'system', content: x.content });
  for (const po of preset.prompt_order) { const i = po.order.findIndex((p) => p.identifier === x.after); must(i >= 0, `prompt_order(${po.character_id}) 里找不到 ${x.after}`); po.order.splice(i + 1, 0, { identifier: x.id, enabled: false }); }
}
// 篇幅放在写作规则之后，正文起始标记仍然收尾。保持其他条目的相对顺序。
for (const { order } of preset.prompt_order) {
  const index = order.findIndex(p => p.identifier === 'hemini_word_count_2000');
  must(index >= 0, '缺少篇幅规则');
  const [lengthRule] = order.splice(index, 1);
  const guard = order.findIndex(p => p.identifier === 'hemini_dynamic_guard');
  must(guard >= 0, '缺少正文起始标记');
  order.splice(guard, 0, lengthRule);
}
// 默认最大回复长度、上下文上限与思考默认值对齐配置。原生思考框另由面板控制。
preset.openai_max_tokens = 65535;
preset.openai_max_context = 2000000;
preset.max_context_unlocked = true;
preset.show_thoughts = false;
preset.reasoning_effort = 'auto';
// 酒馆原生函数调用仍供角色卡及扩展使用。
preset.function_calling = true;
const panelScript = preset.extensions?.tavern_helper?.scripts?.[0];
must(!!panelScript && typeof panelScript.content === 'string', '底稿里找不到酒馆助手设置面板脚本（extensions.tavern_helper.scripts[0]）');
// 样稿里的时间栏、思维链和心声：拿真正的显示正则跑一遍得到结构，聊天里长什么样，样稿里就长什么样。
const shown = (raw, ...tails) => tails.reduce((out, n) => { const r = scripts.find((x) => x.id === id(n)); return out.replace(regexFromString(r.findRegex), r.replaceString); }, raw).trim();
const sampleRaw = JSON.parse(read('src/sample-text.json'));
const slateRaw = '<think>\n' + Object.keys(sampleRaw.slate).map((k, i) => `【${k}】@@${i + 1}@@`).join('\n') + '\n</think>';
const samplePart = {
  clock: shown(`<clock>${sampleRaw.clock}</clock>`, 16),
  slate: shown(slateRaw, 15, 6),
  slateFlat: shown(slateRaw, 6),
  inline: shown('<mind>@@1@@ | @@2@@</mind>', 10),
  veil: shown('<mind_veil>@@1@@ | @@2@@</mind_veil>', 11),
  draft: shown('<lang_draft lang="en">@@1@@</lang_draft>', 21),
  end: shown('<mind_log>\n@@1@@：@@2@@\n@@3@@：@@4@@\n</mind_log>', 17, 9),
};
for (const [k, html] of Object.entries(samplePart)) must(/class="hm-/.test(html) && !/<\/?(?:clock|think|mind)/.test(html), `样稿：${k} 没有经过显示正则`);
must([5, 5].every((n) => (samplePart.slate.match(/@@\d@@/g) || []).length === n), '样稿：思维链五行不全');
panelScript.content = applyLayout(patchPanel(panelScript.content), { parts: samplePart, css: componentsCss + '\n' + proseCss });
panelScript.button = { enabled: false, buttons: [] };
panelScript.info = `Hemini ${VER.version} 设置面板（魔法棒 / 底栏 / 悬浮按钮 / 输入框上方横条 / /hemini）`;

// 用户把它叫“思维链”，不叫“场记单”：所有看得到的地方统一改名（内部 id 如 hemini_slate_cot 不动，免得已有开关失效）
const rename = (t) => String(t).replace(/场记单 CoT/g, '思维链').replace(/场记单/g, '思维链');
for (const pr of preset.prompts) {
  if (pr.name) pr.name = rename(pr.name);
  if (typeof pr.content === 'string') pr.content = rename(pr.content);
}
panelScript.content = rename(panelScript.content);
// 仅携带本版官方条目，不读取玩家的连接、聊天或扩展配置。
const workBase={name:VER.name+' '+VER.version,prompts:preset.prompts,prompt_order:preset.prompt_order};
panelScript.content=panelScript.content.replace('/* @workshop-base */{}',()=>JSON.stringify(workBase));

const sceneDisplay = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/scene-notes.regex.json'), 'utf8'));
// 新手引导 + 自动更新模块：拼进设置面板脚本的尾部（同一个闭包里，跟着面板一起装卸）
{
  const tail = '})();';
  const pc = panelScript.content.trimEnd();
  must(pc.endsWith(tail), '设置面板：脚本结尾不是 })();，没法接入扩展模块');
  must(!pc.includes('GUIDE_HOST_ID'), '设置面板：底稿里已经有一份新手引导了');
  must(!pc.includes('UPDATE_AUTO_KEY'), '设置面板：底稿里已经有一份自动更新模块了');
  const modules = ['scroll', 'options', 'reasoning-view', 'body-type', 'chat-css', 'cast', 'display-repair', 'guide-start', 'updater', 'stamp', 'reply-guard', 'error-log', 'word-range', 'context', 'memory', 'scenes', 'semantic', 'archive-ui', 'models-ui', 'response', 'stream', 'retry-stream', 'retry-view', 'retry', 'advanced', 'layers', 'turn-state', 'diagnostics', 'history', 'echo-radar', 'protocol-ui', 'news', 'compat', 'note', 'vector-offer', 'care', 'inherit', 'plugs', 'lines', 'fitting'];
  const wordRule = preset.prompts.find(p => p.identifier === 'hemini_word_count_2000')?.content || '';
  must(wordRule === '<length_target>\n' + vm.runInNewContext(read('src/word-range.js') + '\nHeminiWords.render()') + '\n</length_target>', '默认篇幅模板与实际条目不符');
  const stamp = vm.runInNewContext(read('src/stamp.js') + '\nheminiStamp');
  const signatures = Object.fromEntries(preset.prompts.filter(p => p.content).map(p => [p.identifier, stamp(p.content)]));
  const historyRules = Object.fromEntries(scripts.filter(r => r.promptOnly && !r.disabled).map(r =>
    [r.id, stamp(JSON.stringify([r.findRegex, r.replaceString, r.placement, r.minDepth, r.maxDepth, r.trimStrings]))]));
  // 出厂的样子：面板拿它判断一份预设有没有被人动过
  // 场记显示规则在下方完成边界拼接后才放进成品，出厂表也要计入它。
  const factory = { texts: Object.fromEntries(preset.prompts.map(p => [p.identifier, stamp(p.content)])), order: Object.fromEntries(preset.prompt_order.find(x => String(x.character_id) === '100001').order.map(x => [x.identifier, !!x.enabled])), regex: Object.fromEntries([sceneDisplay, ...preset.extensions.regex_scripts].map(r => [r.id, !r.disabled])),
    params: Object.fromEntries(['temperature', 'top_p', 'openai_max_tokens', 'openai_max_context', 'reasoning_effort'].map(k => [k, preset[k]])) };
  const source = name => read('src/' + name + '.js').trimEnd()
    .replace('/* @options-view */""', () => JSON.stringify(OPTIONS_VIEW))
    .replace('/* @parsed-slate */""', () => JSON.stringify(parsedSlate))
    .replace('/* @own-text */{}', () => JSON.stringify(signatures))
    .replace('/* @compact-choice */""', () => JSON.stringify(compactChoice))
    .replace('/* @history-rules */{}', () => JSON.stringify(historyRules))
    .replace('/* @news-text */{}', () => JSON.stringify(JSON.parse(read('src/news-text.json'))))
    .replace('/* @news-css */""', () => JSON.stringify(read('src/news.css')))
    .replace('/* @compat-text */{}', () => JSON.stringify(JSON.parse(read('src/compat-text.json'))))
    .replace('/* @compat-css */""', () => JSON.stringify(read('src/compat.css')))
    .replace('/* @cast-text */{}', () => JSON.stringify(JSON.parse(read('src/cast-text.json'))))
    .replace('/* @cast-css */""', () => JSON.stringify(withFaces(read('src/cast.css'))))
    .replace('/* @arc-css */""', () => JSON.stringify(read('src/archive.css')))
    .replace('/* @care-text */{}', () => JSON.stringify(JSON.parse(read('src/care-text.json'))))
    .replace('/* @note-css */""', () => JSON.stringify(read('src/note.css').replace(/\/\*@LANG (\w+)\*\//g, (_, m) => Object.entries(LANG[m]).map(([k, v]) => '--' + k + ':' + v + ';').join(''))))
    .replace('/* @factory */{}', () => JSON.stringify(factory));
  must(!pc.includes('const protocolEngine ='), '设置面板：协议层重复接入');
  panelScript.content = [pc.slice(0, -tail.length), ...modules.map(source), source('protocol'), tail].join('\n\n') + '\n';
  try { new vm.Script(panelScript.content, { filename: '设置面板.js' }); }
  catch (err) { must(false, '设置面板（含引导、更新与协议模块）语法错误：' + err.message); }
}
for (const r of preset.extensions.regex_scripts) r.scriptName = rename(r.scriptName);

if (problems.length) {
  console.error('构建中止，发现问题：\n- ' + problems.join('\n- '));
  process.exit(1);
}

// 只供酒馆渲染，先于面板脚本加载，也不进入历史整理或角色卡请求。
// 冷启动时沿用消息渲染钩子的续写边界，只允许在已识别的完整点评之后匹配。
// $4 保留场记和点评之间的内容，$5 保留点评后到续写五栏之前的内容。
if (!sceneDisplay.findRegex.includes(sceneGap)) throw new Error('场记间隔规则不一致');
sceneDisplay.replaceString += '$5';
const noteEnd = String.raw`<\/comment\s*>`;
if (!sceneDisplay.findRegex.includes(noteEnd)) throw new Error('场记边界丢失');
sceneDisplay.findRegex = sceneDisplay.findRegex.replace(noteEnd, () => noteEnd + '(?:' + continuation.source.slice(1) + ')?');
preset.extensions.regex_scripts.unshift(sceneDisplay);
scripts.unshift(sceneDisplay);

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
// 本机验收包禁用跨版本热更新，正式构建仍可跑完整的升级回归。
{
  const demo=structuredClone(preset), code=demo.extensions.tavern_helper.scripts[0];
  must(code.content.includes('const WORKSHOP_TRIAL = false;'),'工坊体验版开关缺失');
  code.content=code.content.replace('const WORKSHOP_TRIAL = false;', 'const WORKSHOP_TRIAL = true;');
  write('dist/Hemini-工坊体验版.json',JSON.stringify(demo,null,2)+'\n');
}
// 创意工坊的命令行：分类和类型从工坊清单里取，和界面永远是同一套
{
  const { cats, kinds } = JSON.parse(read('src/workshop-rules.json')); let cli = read('src/workshop-cli.mjs');
  for (const [a, b] of [['/* @shop-rules */{ cats: [], kinds: {} }', JSON.stringify({ cats, kinds })], ["/* @shop-version */'0'", JSON.stringify(VER.version)]]) { if (!cli.includes(a)) throw new Error('命令行脚本里找不到 ' + a); cli = cli.replace(a, () => b); }
  const util = ['work-assets','work-images','work-charx','work-entries','work-input','works-split'].map(n=>read('src/'+n+'.js').replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n');
  cli=cli.replace('/* @workshop-util */',()=>util+'\nconst WORK_BASE='+JSON.stringify(workBase)+';');
  write('dist/hemini-workshop.mjs', cli);
}
write('preview/scripts.json', JSON.stringify(preset.extensions.regex_scripts, null, 2));
if (WRITE_BACK) {
  fs.writeFileSync(TARGET, json);
}

const kb = (s) => (Buffer.byteLength(s) / 1024).toFixed(1) + ' KB';
console.log('构建完成');
console.log(`  版本 ${VER.name} v${VER.version}（面板 v${VER.panelVersion}）· SHA-256 ${sha256.slice(0, 12)}…`);
console.log(`  界面样式表 ${kb(componentsCss)} · 正文美化 ${kb(proseCss)} · 选项替换文本 ${kb(OPTIONS_PAGE)}`);
console.log(`  正则 ${preset.extensions.regex_scripts.length} 条 · 预设 ${kb(json)}${WRITE_BACK ? ' · 已写回 ' + TARGET : '（未写回，加 --write 写回）'}`);
