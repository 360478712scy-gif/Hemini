// 自测：把样例回复走一遍和酒馆相同的显示流程 / 发给模型的流程，逐条核对结果；再检查成品预设的结构。
// 用法：node build.mjs && node tests/run-tests.mjs
// 这些只证明“规则按预期改写了文字”，不能证明真实酒馆里看起来一样。

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { render, runDisplayRegex, runPromptRegex } from './pipeline.mjs';
import { fixtures } from './fixtures.mjs';
import { matchesApprovedPrompts } from './prompt-baseline.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VER = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));
const presetFile = `dist/${VER.name}-${VER.version}.json`;
const presetRaw = fs.readFileSync(path.join(ROOT, presetFile), 'utf8');
const preset = JSON.parse(presetRaw);
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist/manifest.json'), 'utf8'));
const scripts = preset.extensions.regex_scripts;
const fx = Object.fromEntries(fixtures.map((f) => [f.id, f]));

let pass = 0;
const fails = [];
const check = (ok, msg) => { if (ok) pass++; else fails.push(msg); };
const count = (s, sub) => s.split(sub).length - 1;
const LEFTOVER = /<\/?(?:think|thinking|clock|mind|mind_veil|mind_log|options)\b/i;

check(matchesApprovedPrompts(preset), '去八股补丁以外不得改动提示词、顺序或开关');

// 酒馆先替换世界书原文，后编译 EJS。不可见分隔符也会破坏 JavaScript 标识符。
const compatId = '8c14a9f0-31b2-4e7a-9c11-01a5b7d2e004';
const compatRule = scripts.find(r=>r.id === compatId);
{
  const old = JSON.parse(fs.readFileSync(path.join(ROOT,'base/Hemini.base.json'),'utf8')).extensions.regex_scripts
    .find(r=>r.id === compatId);
  const program = "    const children = [1,2,3];\n    const hasChildren = children.length % 2;\n    print(hasChildren);";
  const ejs = '<%\n'+program+'\n%>';
  const before = runPromptRegex([{...old,disabled:false}],ejs,0,5);
  let rejected = false;
  try { new vm.Script(before.slice(2,-2)); } catch (err) { rejected = err.name === 'SyntaxError'; }
  check(rejected && before.split('\n')[1].charCodeAt(13)===0x2060,'旧规则复现第 14 列的模板编译错误');
  check(compatRule.disabled && compatRule.placement.join(',')==='1,2','文本兼容仍默认关闭，世界书不经聊天替换');
  const enabled = scripts.map(r=>r===compatRule ? {...r, disabled:false} : r);
  for (const depth of [0,1,6]) {
    for (const text of [ejs,'<script>const children=[];</script>','children','{{getvar::children}}'])
      check(runPromptRegex(enabled,text,depth,5)===text,'世界书原文保留，深度 '+depth);
    for (const place of [1,2]) {
      for (const text of [ejs,'正文\r\n'+ejs+'\r\n<%= children.length %>','<%_ const children = [1] _%>'])
        check(runPromptRegex(enabled,text,depth,place)===text,'聊天中的 EJS 保持原文，来源 '+place);
      const sample = 'the children read a book.';
      const previous = runPromptRegex([{...old,disabled:false}],sample,depth,place);
      check(previous!==sample && runPromptRegex(enabled,sample,depth,place)===previous,'普通聊天沿用原行为，来源 '+place);
    }
  }
}

for (const unclosed of ['<mind_log>未完','<options><option>未完</option>']) {
  for (const tail of ['<lust_panel>结算</lust_panel>','<moon-stage v="a">下一页</moon-stage>',
    '<角色档案>完整</角色档案>', '<StatusPlaceHolderImpl/>','<events>新数据</events>']) {
    const raw='已写正文'+unclosed+'\n'+tail;
    const displayed=runDisplayRegex(scripts,raw,0);
    check(displayed.includes('已写正文') && displayed.includes(tail) && !displayed.includes('未完') &&
      runPromptRegex(scripts,raw,0).includes(tail), '未闭合附加块保留自定义尾块 '+tail);
  }
}
for (const anchor of ['<now_plot>留下正文</now_plot>','<scene_time>一|二|三|四</scene_time>留下正文']) {
  const display=runDisplayRegex(scripts,'<think>残片\n'+anchor,0);
  check(display.includes('留下正文') && !display.includes('残片'),'单独正则可认领 '+anchor);
}
check(!runDisplayRegex(scripts,'<think>残片\n<now_plot>示例</now_plot>继续分析',0).includes('继续分析'),
  '思考内部的示例不能充当正文');

const out = {};
for (const f of fixtures) {
  const r = await render(scripts, f.text, { depth: f.depth ?? 0 });
  out[f.id] = r;
  check(!r.cssErrors.length, `${f.id}：样式解析出错 ${r.cssErrors.join('; ')}`);
  check(!LEFTOVER.test(r.html), `${f.id}：成品里还留着原始标签`);
  check(!r.html.includes('｜'), `${f.id}：成品里还留着时间栏分隔符｜`);
}
const H = (id) => out[id].html;
const body = (id) => H(id).replace(/<style>[\s\S]*?<\/style>/g, '');

// 完整一轮
{
  const h = body('full');
  check(count(h, 'class="custom-hm-slate"') === 1, 'full：思维链应有 1 个');
  check(h.includes('<summary class="custom-hm-sl-sum"><i class="custom-hm-sl-l"></i><span class="custom-hm-sl-name">思维链<i class="custom-hm-sl-mark"></i></span><i class="custom-hm-sl-r"></i></summary>'), 'full：思维链标题栏结构不对（应为 线｜思维链+小标记｜线）');
  check(count(h, 'class="custom-hm-row"') === 5, 'full：思维链应分成 5 栏');
  check(/<details class="custom-hm-vo custom-hm-vo-veil"><summary class="custom-hm-vo-sum"><span class="custom-hm-vo-who">林知夏<\/span><span class="custom-hm-vo-dots" aria-hidden="true"><i><\/i><i><\/i><i><\/i><\/span><\/summary><span class="custom-hm-vo-say">怎么会是他去拿的[^<]*<\/span><\/details>/.test(h), 'full：遮盖心声应是折叠块（标题条里只有人名和小箭头，内容在折叠里）');
  check(h.includes('data-k="黑箱"'), 'full：缺黑箱一栏');
  check(/class="custom-hm-clock custom-h20 custom-m1 custom-k-"/.test(h), 'full：时间栏的钟点类名不对');
  check(h.includes('>城南 · 街角茶室<'), 'full：地点没进时间栏');
  check(h.includes('custom-w-细雨'), 'full：天气没进时间栏');
  check(h.includes('>2026年12月19日 周六<'), 'full：日期没进时间栏');
  check(!/custom-hm-clock[\s\S]{0,4000}?<br/.test(h.slice(h.indexOf('custom-hm-clock'), h.indexOf('custom-hm-clock') + 4000).split('</div></div>')[0]), 'full：时间栏里被插了换行');
  check(count(h, 'class="custom-hm-vo"') === 1 && count(h, 'custom-hm-vo-veil') === 1, 'full：心声（直出 / 遮盖）各应有 1 个');
  check(count(h, 'class="custom-hm-lg-row"') === 2, 'full：独白应分成 2 行');
  check(h.includes('<small class="custom-hm-lg-note">柜台后</small>'), 'full：独白括号补充没拆出来');
  check(h.includes('<b class="custom-hm-lg-who">林知夏<small class="custom-hm-lg-note"></small></b>'), 'full：独白人名不对');
  check(!/<pre|<script|iframe|<style/i.test(h) && h.includes('custom-hm-options') && count(h, '<option>') === 3, 'full：最新楼只含轻量选项，不附带网页代码块');
  check(h.includes('推过牛皮纸袋，顺口问她刚才点的是什么茶'), 'full：选项原文没带进面板');
  check(count(h, '<q>') >= 4, 'full：对白没有被包成 <q>');
  check(!h.includes('custom-hm-past'), 'full：最新楼层不应出现历史选项');
}
// 旧楼层：选项只读，不出 iframe
{
  const h = body('past');
  check(!h.includes('<pre><code'), 'past：旧楼层不该再生成选项网页');
  check(h.includes('class="custom-hm-past"') && count(h, '<option>') === 3, 'past：旧楼层应有 3 条只读选项');
  check(H('past').includes('<style>'), 'past：深度 2 仍应带样式表');
}
// 各种时间写法
{
  const a = body('ancient');
  check(a.includes('custom-k-申时三刻') && a.includes('<span class="custom-hm-ck-hh"></span>'), 'ancient：时辰写法应走自由时刻');
  check(a.includes('>景和七年 白露<') && a.includes('custom-w-晴'), 'ancient：日期 / 天气不对');
  const n = body('night-rain');
  check(n.includes('custom-hm-clock custom-h23 custom-m4') && n.includes('>周四<') && n.includes('custom-w-雷阵雨'), 'night-rain：字段不对');
  const m = body('morning');
  check(m.includes('custom-hm-clock custom-h07 custom-m0') && m.includes('北广场东侧的早餐摊'), 'morning：字段不对');
  const d = body('dusk-snow');
  check(d.includes('custom-hm-clock custom-h17 custom-m4') && d.includes('custom-w-小雪'), 'dusk-snow：字段不对');
}
// 代码块里的选项、没按格式的思维链
{
  const h = body('fenced');
  const ticks = '\x60'.repeat(3), block = '<options><option>拿起杯子</option></options>';
  for (const lang of ['html', '']) {
    const remote = ticks + lang + '\n<!DOCTYPE html><html><body>独立状态</body></html>\n' + ticks;
    for (const opening of ['<!DOCTYPE html><html>', '<html lang="zh-CN">']) {
      const next = ticks + '\r\n' + opening + '<body>独立页面</body></html>\r\n' + ticks;
      for (const middle of [block, ticks+'\n'+block+'\n'+ticks]) {
        const input = remote+'\n\n'+middle+'\r\n'+next;
        const rows = [runDisplayRegex(scripts,input,0),runDisplayRegex(scripts,input,1),runPromptRegex(scripts,input,1)];
        check(rows.every(r=>r.includes(remote) && r.includes(next) && !r.replace(remote,'').replace(next,'').includes(ticks)) &&
          rows.slice(0,2).every(r=>r.includes('拿起杯子')) && !rows[2].includes('拿起杯子'),
          '两个完整前端之间的选项只应消耗自己的围栏 ' + lang + opening + middle.length);
      }
    }
    for (const input of [block+'\n\n'+remote,remote+'\n\n'+block,ticks+'html\n'+block+'\n'+ticks+'\n'+remote]) {
      const rows = [runDisplayRegex(scripts,input,0),runDisplayRegex(scripts,input,1),runPromptRegex(scripts,input,1)];
      check(rows.every(r=>r.includes(remote) && !r.replace(remote,'').includes(ticks)) &&
        rows.slice(0,2).every(r=>r.includes('拿起杯子')) && !rows[2].includes('拿起杯子'),
        '相邻选项不能拆掉独立前端的围栏 ' + lang + ' ' + input.indexOf(block));
    }
  }
  check(!h.includes('<pre><code') && h.includes('custom-hm-options') && h.includes('接过伞，和她并肩走'), 'fenced：包在代码块里的选项应正常成面板');
  for (const noise of ['\x60\x60\x60html\n</script>\n\x60\x60\x60', '<img src="x" onerror="执行()">', '<script>执行()</script>', '{{执行()}}']) {
    const input = '之前的文字<options>\n<option>第一条' + noise + '</option>\n<option>第二条</option>\n</options>之后的文字';
    const html = (await render(scripts,input,{depth:0})).html.replace(/<style>[\s\S]*?<\/style>/g,'');
    check(html.includes('custom-hm-options') && !/<pre|<script|<\/script|onerror|执行|\.mode:hover/.test(html) &&
      html.includes('之前的文字') && html.includes('之后的文字'), '异常选项保留两侧正文且没有网页或代码围栏 ' + noise.slice(0,6));
  }
  check(!/```/.test(h), 'fenced：成品里残留了 ```');
  const l = body('loose-cot');
  check(h.length && l.includes('class="custom-hm-slate"') && !l.includes('custom-hm-row'), 'loose-cot：应退回成不分栏的思维链');
  check(l.includes('本轮简单'), 'loose-cot：思维链原文丢了');
}
// 流式半截
{
  const t = body('stream-think');
  check(t.includes('custom-hm-slate-live') && !t.includes('因果'), 'stream-think：应显示“记录中”，不露半截思考');
  const c = body('stream-clock');
  check(!c.includes('2026年12月') && c.includes('custom-hm-slate'), 'stream-clock：半截时间栏应先藏起来');
  const o = body('stream-options');
  check(!o.includes('问她') && !o.includes('接过伞') && o.includes('custom-hm-clock'), 'stream-options：半截选项应先藏起来');
}
// 只有正文
{
  check(!H('plain').includes('hm-clock{') && !H('plain').includes('custom-hm-clock'), 'plain：没有附加标签时不该塞界面样式表');
  check(H('plain').includes('.mes_text p:is('), 'plain：正文美化样式应在');
}
// 发给模型的那份
{
  const p0 = runPromptRegex(scripts, fx.full.text, 0);
  const p1 = runPromptRegex(scripts, fx.full.text, 1);
  check(!/<think|<mind/.test(p0), '发给模型：思考和内心应去掉');
  check(p0.includes('<options>'), '发给模型：深度 0 的选项应保留');
  check(!p1.includes('<options>') && !p1.includes('推过牛皮纸袋'), '发给模型：历史楼层的选项应去掉');
  check(p1.includes('<clock>20:15｜'), '发给模型：时间栏应保留（帮模型记住时间）');
  check(p1.includes('你推开木门时'), '发给模型：正文不能被误删');
}
// 成品预设的结构
{
  const ids = scripts.map((s) => s.id);
  check(new Set(ids).size === ids.length, '预设：正则 id 重复');
  check(scripts.length === 18, `预设：正则应为 18 条，实际 ${scripts.length}`);
  const clockPrompt = preset.prompts.find((x) => x.identifier === 'addon_scene_clock');
  check(!!clockPrompt && clockPrompt.content.includes('<clock>'), '预设：缺时间栏提示词');
  for (const po of preset.prompt_order) {
    const i = po.order.findIndex((x) => x.identifier === 'addon_guided_options');
    check(po.order[i + 1] && po.order[i + 1].identifier === 'addon_scene_clock', `预设：prompt_order(${po.character_id}) 里时间栏位置不对`);
  }
  check(preset.prompts.find((x) => x.identifier === 'main').content.includes('<clock>'), '预设：总纲没提到时间栏');
  const panelScript = preset.extensions?.tavern_helper?.scripts?.[0];
  check(!!panelScript && panelScript.type === 'script' && panelScript.enabled === true, '设置面板：酒馆助手预设脚本结构缺失');
  check(panelScript?.button?.enabled === false && (panelScript?.button?.buttons || []).length === 0, '设置面板：输入框上方的“Hemini 设置”按钮应已去掉（按钮声明要清空）');
  {
    const pc = panelScript?.content || '';
    check(!pc.includes('appendInexistentScriptButtons') && !pc.includes('function registerScriptButton'), '设置面板：脚本里不应再注册“Hemini 设置”按钮');
    check(!pc.includes('data-qb="hide"') && !pc.includes("toggleSwitch('qbvis'") && !pc.includes('if (!readQuickBarVis()) { unmount(); return; }'), '底栏：应不能再被隐藏（× 按钮、面板开关、可见性判断都要去掉）');
    check(pc.includes('(heminiEntrances.has(\'bar\') ? QB_GEAR_BTN : \'\') +\n          \'<button type="button" class="qb-act" data-qb="fold"') && pc.includes('QB_ICON_EYE_SHUT + \'</button>'), '底栏：齿轮在左、眼睛在右；收起后显示闭眼');
    check(!/data-qb="(fold|panel)"[^>]*>(收起|设置)</.test(pc), '底栏：设置和收起应是图标，不再是文字');
    check(pc.includes("['wand', 'bar', 'float', 'top']") && pc.includes("shadowRoot?.querySelector('[data-qb=\"panel\"]')") &&
      pc.includes("form.before(topHost)") && !pc.replace(/^  const css = \{"dark":.+$/m,'').includes('qr--button'), '引导：四个独立入口和底栏齿轮应绑定真实目标');
  }
  check(!preset.prompt_order[0].xiaobai_ext, '设置面板：不应再残留 xiaobai_ext');
  const js = String(panelScript?.content || '');
  const signatures = JSON.parse(js.match(/const originals = (\{[^\n]+\});/)?.[1] || '{}');
  const stampSource = js.match(/function heminiStamp\(value\) \{[\s\S]*?\n\}/)?.[0];
  const stamp = stampSource && vm.runInNewContext('(' + stampSource + ')');
  check(!!stamp && preset.prompts.filter(p => p.content).every(p => signatures[p.identifier] === stamp(p.content)),
    '面板识别的出厂原文签名必须与成品内每条提示词同步');
  let syntaxOk = true;
  try { new Function(js); } catch (e) { syntaxOk = false; fails.push('设置面板脚本语法错误：' + e.message); }
  check(syntaxOk, '设置面板脚本能解析');
  check(preset.function_calling === true && count(js, '// @hemini-tool-body ') === 1 &&
    count(js, 'const HeminiFormHistory =') === 1 && count(js, 'const HeminiSession =') === 1 && !js.includes('const HeminiToolBody = null;'),
    '正式构建必须包含工具正文与开场表单，且只装载一次');
  const order = ['HeminiToolBody.configure(ctx, data, current', 'retry.bound(current, ctx);', 'stream.bind(current, ctx, data);'];
  check(order.every((s, i) => count(js, s) === 1 && (!i || js.indexOf(order[i - 1]) < js.indexOf(s))),
    '先确定工具通道，再绑定重试和流式恢复');
  check(js.includes(`PANEL_VER = '${VER.panelVersion}'`) && js.includes(`PRESET_VER = '${VER.version}'`), `设置面板：版本号应与 version.json 对齐（v${VER.version} / 面板 v${VER.panelVersion}）`);
  // 新旧引导用单独的完成标记。交互、实际入口位置、草稿和邀请拒绝在宿主里验。
  const gi = js.indexOf('// ── 新手引导 · 并肩标注');
  check(gi > 0 && js.trimEnd().endsWith('})();') && gi < js.lastIndexOf('})();'), '引导：脚本的闭包');
  const gjs = js.slice(gi,js.indexOf('guide.scheduleAuto();',gi)+21);
  check(gjs.includes("GUIDE_SEEN_KEY = 'hemini-guide-seen-v1'") && gjs.includes("PREVIOUS_GUIDE = 'hemini-guide-seen-v2'") && gjs.includes("GUIDE_REVISION = 'hemini-guide-seen-v4'") &&
    gjs.includes('runtimeHandle.registerGuideLauncher(() => guide.open())'), '引导：有一次邀请、新用户和重看入口');
  const copy = JSON.parse(js.match(/const GUIDE_TEXT = (.*?);\n/)[1]);
  for (const key of ['appearance','doors','intro','quick','finish'])
    check(gjs.includes("id:'" + key + "',phase:"), '引导：缺少独立步骤 '+key);
  for (const key of ['entry','preference','words','size','book','search','generate','schemes','person','writing','intimateChoice','readTheme','archiveAuto','people','rule','retryHelp','world','card','updates'])
    check(gjs.includes("['" + key + "',"), '引导：缺少分区定位 '+key);
  check(/onTab\(dlg,arg\)/.test(js) && gjs.includes("s.gate && page === s.page") && gjs.includes('!current().gate') &&
    !gjs.includes('tab(p,page)?.click()'), '引导：分区只等实际点击，不能自动代按');
  check(gjs.includes('tavernLook.cancel()') && gjs.includes('tavernLook.commit(choice.tone,choice.mode)') &&
    js.includes('hemini-tavern-appearance-v1') && js.includes('--tide-ink'), '主题预览能取消，应用后存储个人选择');
  for (const page of ['Narrative','Style','Intimate','Reader','Memory','Album','Engine','Wake','Tools'])
    check(copy['map'+page]?.endsWith('。') && gjs.includes('tourCopy.map'+page), '引导：缺少分区用途 '+page);
  check(!copy.gateLabel && !copy.currentTab && !copy.allTopics && !/点「\{tab\}」进入|面板介绍/.test(JSON.stringify(copy)),
    '引导：不重复点击指令和导航标题');
  check(gjs.includes('tabHint(s)') && !gjs.includes('data-g="topics"') && !gjs.includes('function directory(') &&
    !/跳到指定功能|目录|页码跳转|返回引导/.test(JSON.stringify(copy)) && js.includes('data-act="pageHelp"') && gjs.includes('class="g-dismiss"'),
    '引导：没有隐藏目录，分区帮助在面板内启动');
  check(gjs.includes('svgIcon(s.icon) + esc(s.title)') && gjs.includes('view.selection(s.page)') &&
    js.includes('selection:guideSelection') && !copy.mapStyle.includes('对白比例'),'引导：真实分区名、图标和当前选择');
  check(gjs.includes('panelForGuide.get(p).act(item.cmd)') && gjs.includes('openSection:page=>open(false,page)') && gjs.includes('onSaved(p)'), '引导：常用设置由面板实际执行，真实保存有回调');
  check(!/渡口|靠岸|启程|小故事|故事卷|换个说法/.test(JSON.stringify(copy)), '引导：移除虚构故事和无关的演示');
  for (const s of ['BAAI/bge-m3','BAAI/bge-reranker-v2-m3','127.0.0.1:17331','/v1/embeddings','/v1/rerank'])
    check(copy.agentPrompt.includes(s),'配置提示词缺少 '+s);
  check(gjs.includes("panelForGuide.get(p)?.act('tab|'+s.page)") && gjs.includes("setHole(r)") && !gjs.includes('activeTeardown(false)') && !gjs.includes('summaryEngine.updateCfg('),
    '引导：复用真实设置，不覆写整份配置、关闭父窗');
  check(!/color-scheme:\s*light dark/.test(gjs) && gjs.includes('guide.stopAuto();') && gjs.includes("guide.close('dispose')"), '引导：样式与卸载');
  check(gjs.includes('.g-shade path { fill: var(--shade); fill-rule: evenodd; }') && !/backdrop-filter:\s*blur|200vmax/.test(gjs), '引导：轻遮罩取景框');
  check(gjs.includes('dialog.g[open] { display: block; animation: g-show') && !gjs.includes("classList.add('shown')"), '引导：CSS 动画');
  const names = [...js.matchAll(/matchName: '([^']+)'/g)].map((m) => m[1]);
  check(names.length >= 14, `设置面板：正则开关数量不对（${names.length}）`);
  for (const n of names) check(scripts.some((s) => s.scriptName.includes(n)), `设置面板：开关“${n}”找不到对应正则`);
  check(js.includes("'prompt|addon_scene_clock'"), '设置面板：缺时间栏开关');
  // 改名：用户叫它“思维链”
  check(!JSON.stringify(preset).includes('场记单'), '改名：预设里还留着“场记单”');
  check(preset.prompts.find((x) => x.identifier === 'hemini_slate_cot').name === '🧠 思维链', '改名：思维链条目名不对');
  check(scripts.some((s) => s.scriptName === 'Hemini · 思维链折叠查看') && scripts.some((s) => s.scriptName === 'Hemini · 思维链分栏'), '改名：思维链正则名不对');
  // 心声标记与选项一行
  const css = scripts.find((s) => s.scriptName.startsWith('Hemini · 界面样式表')).replaceString;
  check(css.includes(".hm-vo-who::after{content:'· 心声'"), '心声：人名后缺「· 心声」标记');
  check(!/\.hm-vo-veil\{[^}]*background/.test(css), '心声：折叠块不该再有底色框');
  check(!css.includes('轻点'), '心声：不该再有“轻点…”提示字');
  check(!/hm-vo-say[^{]*\{[^}]*(?:filter:blur|text-shadow:0)/.test(css), '心声：折叠版不该再模糊文字');
  const page = scripts.find((s) => s.scriptName === 'Hemini · 引导行动选项面板').replaceString;
  check(js.includes('<span class="kind"></span><span class="text"></span>') && js.includes('function fitText()') &&
    page.length < 160 && !/script|style|\x60|iframe/.test(page), '选项保留排法和缩字号，显示正则无脚本与样式');
  check(!/color-scheme:\s*light dark/.test(page), '选项：不能声明 light dark（酒馆是 only light，会垫出黑底）');
  check(preset.prompts.find((x) => x.identifier === 'addon_guided_options').content.includes('最多 24 字'), '选项：提示词里缺字数上限');
  // Bug 1：R18 五条目统一按深度 2 顺序注入（900..904）
  const r18Expected = [
    ['hemini_r18_base', 900],
    ['hemini_r18_gear_1_slow', 901],
    ['hemini_r18_gear_2_conquest', 902],
    ['hemini_r18_gear_3_wild', 903],
    ['hemini_r18_bdsm', 904],
  ];
  for (const [ident, order] of r18Expected) {
    const pr = preset.prompts.find((x) => x.identifier === ident);
    check(!!pr && pr.injection_position === 1 && pr.injection_depth === 2 && pr.injection_order === order,
      `R18 注入位置：${ident} 应为 pos=1, depth=2, order=${order}`);
  }
  // Bug 4：界面样式表不设 maxDepth 上限，深楼层仍带样式，纯正文仍不注入
  const compRx = scripts.find((s) => s.id === '8c14a9f0-31b2-4e7a-9c11-01a5b7d2e013');
  check(compRx && compRx.maxDepth === null, '界面样式表：maxDepth 应为 null，旧楼层不丢样式');
  // M4：清理废弃代码、陈旧注释与引导页冗余表述
  for (const dead of ['破限', 'QUICKBAR_VIS_KEY', 'readQuickBarVis', 'writeQuickBarVis', "cmd === 'qbvis'", '免插件', '小白X']) {
    check(!js.includes(dead), `设置面板：不应残留“${dead}”`);
  }
  check(css.includes('.hm-val{min-width:0;line-height:1.75;white-space:pre-line}'), '思维链样式：.hm-val 应保留换行（white-space:pre-line）');
}

// 回归：深楼层样式、多行思维链（含黑箱续行/列表/性能）
{
  const deepFull = await render(scripts, fx.full.text, { depth: 10 });
  check(!deepFull.cssErrors.length && deepFull.html.includes('<style>') && deepFull.html.includes('.custom-hm-clock'), '深楼层：深度 10 有组件标签时应保留界面样式表');
  const deepPlain = await render(scripts, fx.plain.text, { depth: 10 });
  check(!deepPlain.html.includes('<style>') && !deepPlain.html.includes('.custom-hm-clock'), '深楼层：深度 10 纯正文不应塞入界面样式表');

  const multiText = `<think>
【局势】第一行说明
第二行补充说明
【黑箱】林知夏不知道你去了维修店
- 秘密A：老板娘其实看见了
- 秘密B：相机里有旧照片
【镜头】从桌面起笔
</think>
正文内容。`;
  const multi = await render(scripts, multiText, { depth: 0 });
  const multiBody = multi.html.replace(/<style>[\s\S]*?<\/style>/g, '');
  check(!multi.cssErrors.length && !LEFTOVER.test(multi.html), '多行思维链：样式与标签解析应无报错');
  check(count(multiBody, 'class="custom-hm-row"') === 3, '多行思维链：应分出 3 栏');
  check(!multiBody.includes('<ul>') && !multiBody.includes('<li>'), '多行思维链：续行列表不应冲出思维链结构');
  check(/data-k="黑箱"[\s\S]*?<span class="custom-hm-txt">[\s\S]*?秘密A[\s\S]*?秘密B[\s\S]*?<\/span><\/span><\/span>/.test(multiBody),
    '多行思维链：黑箱续行与列表应全部留在遮盖容器内');

  const inlineClose = await render(scripts, '<think>【局势】A\n【黑箱】B1\nB2</think>\n正文。', { depth: 0 });
  check(/data-k="黑箱"[\s\S]*?<span class="custom-hm-txt">B1\r?\nB2<\/span>/.test(inlineClose.html), '多行思维链：同行闭合 </think> 应保留全部续行');

  const blankBetween = await render(scripts, '<think>\n【局势】第一行\n\n【黑箱】第二行\n</think>\n正文。', { depth: 0 });
  check(/data-k="局势"[\s\S]*?<span class="custom-hm-txt">第一行<\/span>/.test(blankBetween.html), '多行思维链：栏目间空行不应拖进上一栏尾部');

  const bigClosed = '<think>\n【局势】' + '长文本'.repeat(4000) + '\n【黑箱】' + '续行内容\n'.repeat(400) + '</think>\n正文。';
  const bigOpen = '<think>\n【局势】' + '未闭合长文本'.repeat(3000);
  const t0 = performance.now();
  await render(scripts, bigClosed, { depth: 0 });
  await render(scripts, bigOpen, { depth: 0 });
  check(performance.now() - t0 < 300, '多行思维链：大文本与未闭合流式文本不应卡顿');
}

// 回归：面板脚本运行态行为（Bug 2 删楼回溯与撤销、M2 正则同步、M3 BDSM 草稿事务）
{
  const panelCode = String(preset.extensions?.tavern_helper?.scripts?.[0]?.content || '');
  const storage = new Map();
  const extPrompts = {};
  const replacedRegexCalls = [];
  const savedPresetCalls = [];
  const chat = Array.from({ length: 26 }, (_, i) => ({
    is_user: i % 2 === 1,
    is_system: i >= 1 && i <= 20,
    name: i % 2 === 1 ? '玩家' : '角色',
    mes: '第' + i + '楼正文',
  }));
  const vol1Ledger = { timePlace: '第1天·茶室', relations: '初识', inventory: '旧相机', promises: '明天见面', blindspots: '秘密1' };
  const vol2Ledger = { timePlace: '第2天·码头', relations: '决裂', inventory: '银钥匙', promises: '已取消', blindspots: '未来剧透秘密2' };
  const chatMetadata = {
    hemini_summary: {
      version: 1,
      ledger: { ...vol2Ledger },
      volumes: [
        { id: 'vol_1', from: 1, to: 10, hiddenIds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], summary: '第一卷纪要', prevLedger: { timePlace: '', relations: '', inventory: '', promises: '', blindspots: '' }, createdAt: 1 },
        { id: 'vol_2', from: 11, to: 20, hiddenIds: [11, 12, 13, 14, 15, 16, 17, 18, 19, 20], summary: '第二卷未来纪要', prevLedger: { ...vol1Ledger }, createdAt: 2 },
      ],
    },
  };
  const oai = structuredClone(preset);
  const savedPreset = structuredClone(preset);
  function makeEl(tag = 'div') {
    const listeners = new Map();
    const attrs = new Map();
    const children = [];
    let _innerHTML = '';
    const el = {
      tagName: tag.toUpperCase(),
      id: '', className: '', hidden: false, open: false, textContent: '', value: '',
      style: { setProperty() {} },
      classList: {
        _s: new Set(),
        add(...a) { a.forEach((x) => this._s.add(x)); },
        remove(...a) { a.forEach((x) => this._s.delete(x)); },
        toggle(k, v) { if (v === undefined) v = !this._s.has(k); v ? this._s.add(k) : this._s.delete(k); },
        contains(k) { return this._s.has(k); },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); if (k === 'id') this.id = String(v); },
      getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute(k) { attrs.delete(k); },
      append(...nodes) { nodes.forEach((n) => { if (n) { n.parentNode = el; children.push(n); } }); },
      appendChild(n) { if (n) { n.parentNode = el; children.push(n); } return n; },
      remove() { this.parentNode = null; },
      addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      removeEventListener(t, fn) { const a = listeners.get(t); if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
      dispatch(t, evt = {}) { for (const fn of (listeners.get(t) || [])) fn(evt); },
      get innerHTML() { return _innerHTML; },
      set innerHTML(v) { _innerHTML = String(v); },
      querySelector(sel) {
        if (sel === '.staff') return el._staff || (el._staff = makeEl('nav'));
        for (const c of children) {
          if (sel === 'dialog' && c.tagName === 'DIALOG') return c;
          if (c.querySelector) { const r = c.querySelector(sel); if (r) return r; }
        }
        return null;
      },
      querySelectorAll: () => [],
      getElementById(id) {
        if (this.id === id) return this;
        if (id.startsWith('hm-') || id.startsWith('sum-')) {
          this._ids = this._ids || new Map();
          if (!this._ids.has(id)) { const x = makeEl('div'); x.id = id; this._ids.set(id, x); }
          return this._ids.get(id);
        }
        for (const c of children) { const r = c.getElementById && c.getElementById(id); if (r) return r; }
        return null;
      },
      attachShadow() { el.shadowRoot = makeEl('shadow'); return el.shadowRoot; },
      showModal() { el.open = true; },
      close() { el.open = false; },
      focus() {},
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }),
      isConnected: true,
      scrollTop: 0,
    };
    return el;
  }
  const stCtx = {
    mainApi: 'openai',
    chat,
    chatMetadata,
    chatCompletionSettings: oai,
    eventSource: { on() {}, removeListener() {} },
    eventTypes: { CHAT_CHANGED: 'chat_changed', MESSAGE_DELETED: 'msg_del', MESSAGE_SWIPED: 'msg_sw', CHARACTER_MESSAGE_RENDERED: 'ai_ren' },
    setExtensionPrompt: (k, v) => { extPrompts[k] = v; },
    saveMetadata: async () => {},
    saveChat: async () => {},
    saveSettings: async () => {},
    getPresetManager: () => ({
      getSelectedPresetName: () => 'Hemini-1.0.0',
      getCompletionPresetByName: () => savedPreset,
      savePreset: async (name, obj) => { savedPresetCalls.push({ name, obj: structuredClone(obj) }); },
    }),
    generateRaw: async () => '',
  };
  const replacedScriptTreeCalls = [];
  const toastrCalls = [];
  let mockFetchImpl = async () => ({ ok: false, status: 404, text: async () => '' });
  const thMock = {
    getTavernRegexes: () => preset.extensions.regex_scripts.map((r) => ({ id: r.id, script_name: r.scriptName, enabled: !r.disabled })),
    replaceTavernRegexes: async (next, opts) => { replacedRegexCalls.push({ next, opts }); },
    replaceScriptTrees: (next, opts) => { replacedScriptTreeCalls.push({ next, opts }); },
  };
  let panelDlg = null;
  const win = {
    SillyTavern: { getContext: () => stCtx },
    TavernHelper: thMock,
    toastr: {
      success: (m, t) => toastrCalls.push({ level: 'success', m, t }),
      info: (m, t) => toastrCalls.push({ level: 'info', m, t }),
      error: (m, t) => toastrCalls.push({ level: 'error', m, t }),
    },
    fetch: (url, opts) => mockFetchImpl(url, opts),
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => { storage.set(k, String(v)); },
      removeItem: (k) => { storage.delete(k); },
    },
    document: {
      readyState: 'complete',
      hidden: false,
      head: makeEl('head'),
      body: makeEl('body'),
      documentElement: { clientWidth: 1280, clientHeight: 800 },
      getElementById: () => null,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: (t) => {
        const e = makeEl(t);
        if (t === 'dialog' && !panelDlg) panelDlg = e;
        return e;
      },
      createElementNS: (_, t) => makeEl(t),
      addEventListener() {}, removeEventListener() {},
    },
    innerWidth: 1280, innerHeight: 800,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1', backgroundColor: 'rgb(20,27,29)' }),
    setTimeout: () => 0, clearTimeout() {},
    setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    MutationObserver: class { observe() {} disconnect() {} },
  };
  win.window = win; win.parent = win; win.top = win; win.globalThis = win;
  vm.runInNewContext(panelCode, { ...win, console, URL, TextEncoder, Uint8Array, Uint32Array, DataView, performance, Promise, Set, Map, JSON, Math, Number, String, Boolean, Array, Object, Date, RegExp, Error });

  const rt = win.__heminiPanelRuntime;
  const se = rt.getSummaryEngine();

  // Bug 2：删楼回溯后，账本注入回退、清理失效卷回退账本、撤销弹出有效卷、新总结沿用有效账本
  chat.length = 17;
  for (let i = 11; i < chat.length; i++) chat[i].is_system = false;
  se.syncInjection();
  check(!extPrompts.hemini_memory_summary.includes('未来剧透秘密2') && extPrompts.hemini_memory_summary.includes('第1天·茶室'),
    '总结回溯：删楼后注入账本应回退到第一卷状态，无未来剧透');

  const savedChat17 = chat.slice();
  chat.length = 5;
  se.syncInjection();
  check(extPrompts.hemini_memory_summary === '', '总结回溯：删到全部卷失效时应输出空档案');

  chat.length = 0;
  chat.push(...savedChat17);
  const snapStale = structuredClone(chatMetadata.hemini_summary);
  await se.pruneFutureVolumes();
  check(chatMetadata.hemini_summary.volumes.length === 1 && chatMetadata.hemini_summary.ledger.blindspots === '秘密1',
    '总结回溯：清理失效卷应同步回退 store.ledger');

  chatMetadata.hemini_summary = structuredClone(snapStale);
  await se.undoLastVolume();
  check(chatMetadata.hemini_summary.volumes.length === 0 && chatMetadata.hemini_summary.ledger.timePlace === '' && !chat[1].is_system && !chat[10].is_system,
    '总结回溯：存在失效未来卷时撤销应弹出可见的上一卷并还原楼层');

  chatMetadata.hemini_summary = structuredClone(snapStale);
  for (let i = 1; i <= 10; i++) chat[i].is_system = true;
  for (let i = 11; i < chat.length; i++) chat[i].is_system = false;
  se.updateCfg({ keepRecent: 4 });
  let seenPrompt = '';
  stCtx.generateRaw = async ({ prompt }) => {
    seenPrompt = prompt;
    return JSON.stringify({
      volume_summary: '新分支二卷纪要',
      ledger: { timePlace: '第2天·书店', relations: '和好', inventory: '旧相机', promises: '一起吃饭', blindspots: '新秘密' },
    });
  };
  const sumRes = await se.summarizeNow(false);
  check(sumRes.ok && !seenPrompt.includes('未来剧透秘密2') && seenPrompt.includes('第1天·茶室') && chatMetadata.hemini_summary.volumes.length === 2 && chatMetadata.hemini_summary.volumes[1].summary === '新分支二卷纪要',
    '总结回溯：删楼后新总结应基于有效账本并丢弃失效未来卷');

  // M3 & M2：BDSM 偏好走草稿/放弃/保存事务 + TavernHelper 实时预设正则同步
  await rt.open();
  await new Promise((r) => setTimeout(r, 15));
  const clickAct = (act) => panelDlg.dispatch('click', {
    target: { closest: (sel) => (sel === '[data-act]' ? { getAttribute: () => act, disabled: false } : null) },
  });
  const foot = panelDlg.parentNode.getElementById('hm-foot');
  const detailDraft = panelDlg.parentNode.getElementById('hm-detail');
  clickAct('tab|intimate');
  clickAct('r18lv|3');
  check(/data-act="r18bdsm"[^>]*aria-checked="false"|aria-checked="false"[^>]*data-act="r18bdsm"/.test(detailDraft.innerHTML) &&
    detailDraft.innerHTML.match(/<button\b[^>]+>/g).find(b=>b.includes('prompt|hemini_r18_bdsm'))?.includes('aria-checked="false"'),
    '新用户底栏 3 档默认不带 BDSM');
  clickAct('discard');
  clickAct('r18bdsm');
  check(foot.innerHTML.includes('1 项待保存') && storage.get('hemini-bdsm-pref-v1') === undefined,
    'BDSM 事务：0 档切换 BDSM 应进入待保存草稿，不立即写 localStorage');
  clickAct('discard');
  check(foot.innerHTML.includes('已同步') && storage.get('hemini-bdsm-pref-v1') === undefined,
    'BDSM 事务：点击放弃应撤销 BDSM 改动');
  clickAct('r18bdsm');
  clickAct('r18lv|3');
  clickAct('save');
  await new Promise((r) => setTimeout(r, 15));
  const savedP = savedPresetCalls[0]?.obj?.prompts || [];
  check(storage.get('hemini-bdsm-pref-v1') === '1' && savedP.find((x) => x.identifier === 'hemini_r18_bdsm')?.enabled === true,
    'BDSM 事务：保存后落盘 localStorage 且 3 档按草稿偏好生效');
  clickAct('r18bdsm');
  check(foot.innerHTML.includes('1 项待保存'), 'BDSM 事务：3 档点一次 BDSM 应记为 1 项待保存');
  clickAct('r18lv|3'); clickAct('save');
  await new Promise(r=>setTimeout(r,15));
  check(storage.get('hemini-bdsm-pref-v1') === '0' && savedPresetCalls.at(-1)?.obj.prompts.find(p=>p.identifier==='hemini_r18_bdsm')?.enabled === false,
    '关闭已保存的快捷偏好后，3 档恢复不含 BDSM');
  clickAct('regex|8c14a9f0-31b2-4e7a-9c11-01a5b7d2e014');
  clickAct('save');
  await new Promise((r) => setTimeout(r, 15));
  const proseAfter = replacedRegexCalls[0]?.next?.find((r) => r.id === '8c14a9f0-31b2-4e7a-9c11-01a5b7d2e014');
  check(replacedRegexCalls.length === 1 && replacedRegexCalls[0].opts?.type === 'preset' && proseAfter?.enabled === false,
    '正则同步：存在 oai.extensions.regex_scripts 时保存仍应同步 TavernHelper 预设正则');

  // 自动更新与设置面板「检查更新」测试
  const actualManifestSha = crypto.createHash('sha256').update(Buffer.from(presetRaw, 'utf8')).digest('hex');
  check(manifest.version === VER.version && manifest.file === `${VER.name}-${VER.version}.json` && manifest.sha256 === actualManifestSha && manifest.size === Buffer.byteLength(presetRaw, 'utf8'),
    'manifest.json：版本号、文件名、体积与 SHA-256 应与成品预设完全一致');

  const upd = rt.getUpdater();
  check(!!upd && typeof upd.checkNow === 'function' && typeof upd.applyNow === 'function', '更新模块：runtimeHandle 应正确注册 updaterEngine');

  // 纯 JS SHA-256（VM 中未提供 crypto.subtle，走纯 JS 路径）与 Node crypto 对拍
  const sampleText = 'Hemini 自动更新校验 · 中文 UTF-8 & ASCII 1234567890!'.repeat(30);
  const pureSha = await upd.sha256Hex(sampleText);
  const nodeSha = crypto.createHash('sha256').update(Buffer.from(sampleText, 'utf8')).digest('hex');
  check(pureSha === nodeSha, '更新模块：纯 JS SHA-256 兜底实现应与标准 SHA-256 逐位一致');
  check(upd.compareSemver('1.0.2', '1.0.1') === 1 && upd.compareSemver('1.10.0', '1.2.9') === 1 && upd.compareSemver('1.0.1', '1.0.1') === 0 && upd.compareSemver('1.0.0', '1.0.1') === -1,
    '更新模块：语义版本号比较逻辑应正确');

  // 切到「辅助」页：应渲染 MVU 强制输出开关与「版本与更新」区块
  clickAct('tab|tools');
  const detail = panelDlg.parentNode.getElementById('hm-detail');
  const staff = panelDlg.parentNode.querySelector('.staff');
  check(detail.innerHTML.includes('状态栏、插图与 MVU 同步') && detail.innerHTML.includes('data-act="prompt|addon_mvu_force"'),
    'MVU 开关：设置面板「辅助」页应渲染「状态栏、插图与 MVU 同步」开关');
  check(detail.innerHTML.includes('版本与更新') && detail.innerHTML.includes('data-act="toggleAutoUpdate"') && detail.innerHTML.includes('data-act="checkUpdate"') && detail.innerHTML.includes(`v${VER.version}`),
    '更新界面：设置面板「辅助」页底部应渲染自动更新开关与检查更新入口');

  // v1.0.2：默认采样上限 65535 / 2000000 + 默认关闭原生思考框 + 思考强度/纯思维链切换 + 亲密竖排卡片 + MVU + 主角名/玩家情节优先
  check(preset.openai_max_tokens === 65535 && preset.openai_max_context === 2000000 && preset.max_context_unlocked === true,
    '默认参数：openai_max_tokens 应为 65535，openai_max_context 应为 2000000');
  check(preset.show_thoughts === false && preset.reasoning_effort === 'auto',
    '默认思考：show_thoughts 应为 false（不请求原生思考），reasoning_effort 应为 auto');

  // 亲密页逐项编辑，底栏才切整套。检查最终打包的面板，而非复刻判断函数。
  clickAct('r18lv|0');
  clickAct('save');
  await new Promise((r) => setTimeout(r, 15));
  clickAct('tab|intimate');
  const fields = ['base', 'gear_1_slow', 'gear_2_conquest', 'gear_3_wild', 'bdsm'].map(k => 'prompt|hemini_r18_' + k);
  // 底栏不打开设置也能工作。在设置函数之外提取成品的共享判断和快捷组合。
  const r18Code = panelCode.slice(panelCode.indexOf('function getR18Level('), panelCode.indexOf('function getMindMode('));
  const quickLevel = vm.runInNewContext(r18Code + '\nquickR18Level');
  const toggleField = i => clickAct(fields[i]);
  const readFields = () => {
    const buttons = detail.innerHTML.match(/<button\b[^>]+>/g) || [];
    return fields.map(act => buttons.find(b => b.includes('data-act="' + act + '"'))?.includes('aria-checked="true"'));
  };
  const getLabel = () => /aria-live="polite">([^<]+)<\/span>/.exec(detail.innerHTML)?.[1];
  check(!detail.innerHTML.includes('ruler-grid cols-4') && !detail.innerHTML.includes('role="radio"') &&
    count(detail.innerHTML, 'class="mode-card rose" role="checkbox"') === 3 &&
    readFields().every(b => b === false) && detail.innerHTML.includes('data-act="r18bdsm"'),
    '亲密页保留三张竖排卡片，五个实际条目都能单独调整，快捷 3 档偏好独立保存');
  // 依次为底座、慢火、强势、狂野、BDSM。3 档允许两种 BDSM 取值。
  const known = new Map([[0, '0 档'], [1, '仅底座'], [3, '1 档'], [5, '2 档'], [13, '3 档'], [29, '3 档']]);
  for (let mask = 0; mask < 32; mask++) {
    clickAct('r18lv|0');
    const expected = fields.map((_, i) => !!(mask & (1 << i)));
    expected.forEach((on, i) => { if (on) toggleField(i); });
    const label = known.get(mask) || '自定义';
    const flags = Object.fromEntries(fields.map((act, i) => [act.slice(7), expected[i]]));
    const before = JSON.stringify(flags);
    const digit = mask === 1 ? 0 : label === '自定义' ? 'custom' : Number(label[0]);
    check(quickLevel(flags) === digit && JSON.stringify(flags) === before,
      '底栏只读映射 ' + mask + '，全关与仅底座均显示 0，其他混搭不冒充预设');
    check(readFields().every((v, i) => v === expected[i]) && getLabel() === label &&
      (mask === 0 ? foot.innerHTML.includes('已同步') : foot.innerHTML.includes('亲密 ' + label)) &&
      detail.innerHTML.includes('data-act="r18lv|0"') === !!mask,
      '亲密细调 ' + expected.map(Number).join('') + ' 应逐项保留并显示「' + label + '」');
  }
  clickAct('discard');
  toggleField(0); toggleField(1); toggleField(1);
  check(getLabel() === '仅底座' && foot.innerHTML.includes('1 项待保存') && !foot.innerHTML.includes('亲密 1 档'),
    '撤销慢火后保留独立底座，不折算为 1 档');
  toggleField(2); toggleField(3); toggleField(4);
  check(getLabel() === '3 档' && readFields().join() === 'true,false,true,true,true', '手动凑齐快捷 3 档也应正确识别');
  clickAct('r18bdsm');
  check(getLabel() === '3 档' && readFields()[4] && storage.get('hemini-bdsm-pref-v1') === '0' && foot.innerHTML.includes('5 项待保存'),
    '切换下次快捷偏好不修改当前条目，两个开关分别计数，保存前不落盘');
  clickAct('discard');
  clickAct('r18lv|3');
  check(getLabel() === '3 档' && readFields().join() === 'true,false,true,true,false', '放弃草稿后快捷 3 档仍遵循已保存的偏好');
  clickAct('r18lv|0');
  check(!detail.innerHTML.includes('data-act="r18lv|0"') && foot.innerHTML.includes('已同步'), '全部关闭只清空当前五项');

  // 阅读页的原生思考显示与生成页的模型参数分别生效。
  clickAct('tab|reader');
  const nativeView = win.document.head.getElementById('hemini-native-view');
  const nativeHidden = () => nativeView?.parentNode === win.document.head;
  const switchHidden = () => /aria-checked="true" aria-label="隐藏酒馆原生思考" data-act="hideNativeReasoning"/.test(detail.innerHTML);
  const paramsBeforeView = JSON.stringify(oai);
  check(switchHidden() && nativeHidden() && nativeView.textContent.includes('.mes_reasoning_details') &&
    !nativeView.textContent.includes('.mes_text') && !detail.innerHTML.includes('隐藏原生框'), '原生框默认隐藏，选择器和说明不会误伤预设思维链');
  clickAct('hideNativeReasoning');
  check(!switchHidden() && !nativeHidden() && storage.get('hemini-hide-native-reasoning-v1') === '0' && foot.innerHTML.includes('已同步'),
    '显示原生思考立即生效，无需保存预设');
  clickAct('hideNativeReasoning');
  check(switchHidden() && nativeHidden() && storage.get('hemini-hide-native-reasoning-v1') === '1' &&
    paramsBeforeView === JSON.stringify(oai), '原生框开关不动模型请求、提示词和其他显示选项');
  clickAct('tab|engine');
  check(detail.innerHTML.includes('推荐 65535') && detail.innerHTML.includes('max="65535"') && foot.innerHTML.includes('已同步'),
    '默认参数：思考页应显示「推荐 65535」且滑块在 65535 时无多余待保存差值');
  check(detail.innerHTML.includes('关闭模型思考 · 全换思维链') && detail.innerHTML.includes('data-act="cotonly"') && detail.innerHTML.includes('模型原生思考强度') && detail.innerHTML.includes('data-act="re|high"'),
    '思考页：应渲染纯思维链切换开关与模型原生思考强度分段条');
  clickAct('cotonly');
  check(detail.innerHTML.includes('纯思维链已开') && foot.innerHTML.includes('纯思维链') && foot.innerHTML.includes('2 项待保存'),
    '思考页：开启纯思维链应进入待保存状态（reasoning_effort=min + hemini_cot_full_mode=true）');
  const saveCountBeforeCot = savedPresetCalls.length;
  clickAct('save');
  await new Promise((r) => setTimeout(r, 15));
  const savedAfterCot = savedPresetCalls[saveCountBeforeCot]?.obj;
  check(savedAfterCot && savedAfterCot.reasoning_effort === 'min' && savedAfterCot.show_thoughts === false && savedAfterCot.prompts.find((x) => x.identifier === 'hemini_cot_full_mode')?.enabled === true && savedAfterCot.prompts.find((x) => x.identifier === 'hemini_slate_cot')?.enabled === true,
    '思考页：保存纯思维链后应持久化 reasoning_effort=min、show_thoughts=false 并启用全权思维链条目');
  clickAct('re|high');
  check(!detail.innerHTML.includes('纯思维链已开') && foot.innerHTML.includes('2 项待保存'),
    '思考页：点选原生思考强度「高」应自动退出纯思维链模式');
  clickAct('save');
  await new Promise((r) => setTimeout(r, 15));
  const savedAfterHigh = savedPresetCalls[saveCountBeforeCot + 1]?.obj;
  check(savedAfterHigh && savedAfterHigh.reasoning_effort === 'high' && savedAfterHigh.show_thoughts === false && savedAfterHigh.prompts.find((x) => x.identifier === 'hemini_cot_full_mode')?.enabled === false,
    '思考页：保存原生思考强度「高」应写入 reasoning_effort=high 并关闭全权思维链条目');
  clickAct('re|auto');
  clickAct('save');
  await new Promise((r) => setTimeout(r, 15));

  clickAct('tab|tools');
  clickAct('prompt|addon_mvu_force');
  check(foot.innerHTML.includes('1 项待保存'), 'MVU 开关：点击切换应记入待保存草稿');
  clickAct('discard');

  const cotFullPrompt = preset.prompts.find((p) => p.identifier === 'hemini_cot_full_mode');
  const mvuPrompt = preset.prompts.find((p) => p.identifier === 'addon_mvu_force');
  const mainP = preset.prompts.find((p) => p.identifier === 'main');
  const antiClicheP = preset.prompts.find((p) => p.identifier === 'craft_anti_cliche_kinematics');
  const cotP = preset.prompts.find((p) => p.identifier === 'hemini_slate_cot');
  const optP = preset.prompts.find((p) => p.identifier === 'addon_guided_options');
  const paceIds = ['hemini_pace_very_slow', 'hemini_pace_slow', 'hemini_pace_normal'];
  const cotAndMvuPlacedRight = preset.prompt_order.every((po) => {
    const ci = po.order.findIndex((x) => x.identifier === 'hemini_slate_cot');
    const fi = po.order.findIndex((x) => x.identifier === 'hemini_cot_full_mode');
    const mi = po.order.findIndex((x) => x.identifier === 'addon_mvu_force');
    return ci >= 0 && fi === ci + 1 && mi === ci + 2 && po.order[fi].enabled === false && po.order[mi].enabled === false;
  });
  const DEFENSIVE_RE = /严禁|禁止|绝不|不得|铁律|红线|警告|不许|必须|务必|切勿|严防|死则|绝对/;
  check(!!cotFullPrompt && cotFullPrompt.enabled === false && cotFullPrompt.content.includes('750 字') && !DEFENSIVE_RE.test(cotFullPrompt.content),
    '纯思维链条目：默认关闭、放宽至 750 字且无防御性措辞');
  check(!!mvuPrompt && mvuPrompt.enabled === false && cotAndMvuPlacedRight && mvuPrompt.content.includes('<UpdateVariable>') && !DEFENSIVE_RE.test(mvuPrompt.content),
    'MVU 强制输出：默认关闭、与纯思维链条目顺次排在思维链后方且正文无防御性措辞');
  check(antiClicheP.content.includes('陈述式催答收尾') && cotP.content.includes('正文末句不带问号，无催答收尾'),
    '结尾去抛问：自然文笔第 5 条与思维链【镜头】应同步包含结尾去抛问与催答收尾规范');
  const wild = preset.prompts.find(p => p.identifier === 'hemini_r18_gear_3_wild');
  for (const phrase of ['嗓音低沉/干脆', '微抬/微沉、一滞', '扬起/勾起/浮起一抹……的笑或弧度', '不用通用网文挑衅与嘴硬套话']) {
    check(count(antiClicheP.content, phrase) === 1, '去八股精修条目缺失或重复：' + phrase);
  }
  check(antiClicheP.content.includes('正文最后一句（含角色对白）') && antiClicheP.content.includes('不以问号（？/?）收尾') &&
    antiClicheP.content.includes('把问句放在对话中段') && cotP.content.includes('正文末句不带问号'),
    '正文和镜头都约束末句，保留中段问句');
  check(!!wild && !wild.content.includes('生理性泪水') && antiClicheP.content.includes('生理性泪水'),
    '三档不再要求写出自然文笔明确禁用的词');
  check(mainP.content.includes('<UpdateVariable>') && optP.content.includes('在 </options> 之后'),
    '被动 MVU 兼容：总纲与引导选项应明确允许角色卡/世界书变量更新与状态栏共存');
  check(mainP.content.includes('与客户端用户名区分开') && mainP.content.includes('按配角对待'),
    '主角名兼容：总纲应优先沿用创角/角色卡设定主角名，不与 {{user}} 混用');
  check(paceIds.every((id) => preset.prompts.find((p) => p.identifier === id)?.content.includes('优先把玩家写出的动作与情节完整落进正文')) && cotP.content.includes('先落实 {{user}} 本轮明确写出的动作、入场人物与情节推进'),
    '玩家情节优先：极慢/慢速/标准推进与思维链【因果】应优先完整落实玩家明确写出的入场与情节走向');
  const stanceP = preset.prompts.find((p) => p.identifier === 'craft_character_stance_speech');
  const wordP = preset.prompts.find((p) => p.identifier === 'hemini_word_count_2000');
  const style1P = preset.prompts.find((p) => p.identifier === 'style_1_bright_shuangwen');
  const dualPovP = preset.prompts.find((p) => p.identifier === 'hemini_pov_dual');
  const dualPovPlacedRight = preset.prompt_order.every((po) => {
    const p3 = po.order.findIndex((x) => x.identifier === 'hemini_pov_third');
    const pd = po.order.findIndex((x) => x.identifier === 'hemini_pov_dual');
    return p3 >= 0 && pd === p3 + 1 && po.order[pd].enabled === false;
  });
  check(antiClicheP.content.includes('增量叙事与跨轮推进') && antiClicheP.content.includes('存量特征按变化触发') && antiClicheP.content.includes('直接跳过存量描写') && cotP.content.includes('作为后台连续性底账（正文只呈现本轮新变化）') && cotP.content.includes('直接选定 1 个推进局面的新变量') && !cotP.content.includes('点名要避开的旧反应模板') && !cotP.content.includes('避坑清单') && stanceP.content.includes('直接短答、抛出新条件或以手头动作接招，往前推进一步'),
    '正向防复读与存量去重：思维链后台底账隔离、零粉红大象清单，正文按变化触发存量特征并推进新变量');
  check(stanceP.content.includes('独立议程与生活底色') && stanceP.content.includes('不在每场戏里机械凹人设') && stanceP.content.includes('情绪稳定、惯性与原设底线') && stanceP.content.includes('千人千面与务实口述感') && stanceP.content.includes('读透当前角色卡与已触发的世界书条目') && !stanceP.content.includes('单轮只取当前场面真正用得上的一两点设定') && style1P.content.includes('示好与服软须符合角色原设底线与当前筹码') && !style1P.content.includes('识时务示好') && cotP.content.includes('已激活世界书核心规则/专名') && cotP.content.includes('原设底线与眼下独立事务或私心') && cotP.content.includes('不凹标签'),
    '活人感、人设情绪稳定与世界书深度：人物立场、明快爽文与思维链应同步稳住原设底线、生活底色、去油对白与情绪幅度并读透世界书');
  check(wordP.content.includes('区间与收笔规则') && wordP.content.includes('上限封顶于 2,400 字') && wordP.content.includes('宁短勿超、宁短勿水') && wordP.content.includes('篇幅可自然低于下限') && !DEFENSIVE_RE.test(wordP.content) && !wordP.content.includes('无需死卡字数机器计数') && !wordP.content.includes('弹性目标而非硬指标') && cotP.content.includes('不超字数的精确停笔节点'),
    '字数封顶、提前刹车与宁短勿水：篇幅条目无防御性措辞，守住上限且允许低推进回合自然短收笔');
  check(mainP.content.includes('插图/媒体标签') && mainP.content.includes('不照抄上楼旧值') && cotP.content.includes('不照抄上楼旧值') && mvuPrompt.content.includes('数值变动克制有据') && mvuPrompt.content.includes('文本栏位与插图同步'),
    '状态栏与插图刷新：总纲、思维链与状态同步协议应要求如实刷新变动字段、克制数值梯度并同步插图');
  check(!!dualPovP && dualPovP.enabled === false && dualPovPlacedRight && !DEFENSIVE_RE.test(dualPovP.content) && dualPovP.content.includes('玩家主视角 + 剧情核心角色主视角') && dualPovP.content.includes('读者可见、角色彼此限知') && dualPovP.content.includes('相互独立'),
    '双视角条目：默认关闭、排在第三人称视角之后、与人称独立且守住双侧物理限知与无防御措辞');

  // 关闭自动更新开关 -> localStorage 写 0
  clickAct('toggleAutoUpdate');
  check(storage.get('hemini-auto-update-v1') === '0' && upd.readAutoUpdate() === false,
    '更新界面：点击自动更新开关应立即持久化到 localStorage');

  // 构造模拟新版（当前补丁号 +1）预设 + 校验清单（含自定义条目保留测试）
  const [maj, min, pat] = VER.version.split('.').map(Number);
  const nextVer = `${maj}.${min}.${pat + 1}`;
  const nextFile = `Hemini-${nextVer}.json`;
  const remoteV2 = structuredClone(preset);
  const mainPrompt = remoteV2.prompts.find((p) => p.identifier === 'main');
  mainPrompt.content += `\n[v${nextVer}-updated]`;
  remoteV2.prompts.push({ identifier: 'hemini_new_v2_feature', name: '新特性', role: 'system', content: 'v2', enabled: true, injection_position: 0, injection_depth: 4, injection_order: 100 });
  remoteV2.prompt_order.forEach((po) => po.order.push({ identifier: 'hemini_new_v2_feature', enabled: true }));
  remoteV2.extensions.tavern_helper.scripts[0].content = remoteV2.extensions.tavern_helper.scripts[0].content.replace(`const PRESET_VER = '${VER.version}';`, `const PRESET_VER = '${nextVer}';`);
  const remoteV2Json = JSON.stringify(remoteV2, null, 4);
  const remoteV2Sha = crypto.createHash('sha256').update(Buffer.from(remoteV2Json, 'utf8')).digest('hex');
  const v2Manifest = {
    schema: 1,
    name: 'Hemini',
    version: nextVer,
    panelVersion: '1.9',
    releasedAt: '2026-12-20T00:00:00Z',
    file: nextFile,
    sha256: remoteV2Sha,
    size: Buffer.byteLength(remoteV2Json, 'utf8'),
    changelog: ['测试新版改动 A', '测试新版改动 B'],
  };

  // 主源失败时自动回退 jsDelivr 镜像
  mockFetchImpl = async (url) => {
    if (url.includes('raw.githubusercontent.com')) return { ok: false, status: 503, text: async () => '' };
    if (url.includes('manifest.json')) return { ok: true, status: 200, text: async () => JSON.stringify({ ...v2Manifest, version: VER.version, file: `${VER.name}-${VER.version}.json`, sha256: actualManifestSha }) };
    return { ok: false, status: 404, text: async () => '' };
  };
  const upToDateRes = await upd.checkNow();
  check(upToDateRes.ok && !upToDateRes.hasUpdate && detail.innerHTML.includes('已是最新'),
    '更新检查：主源异常时应自动回退镜像，同版本显示「已是最新」');

  // 非法文件名（路径穿越）应被拦截
  mockFetchImpl = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ ...v2Manifest, file: '../evil.json' }) });
  const badPathRes = await upd.checkNow();
  check(!badPathRes.ok && badPathRes.error.includes('文件名'), '更新安全：非规范预设文件名应被拒绝');

  // 手动检查发现新版 -> 展示新版标签、更新日志、立即更新按钮、侧栏绿点
  mockFetchImpl = async (url) => {
    if (url.includes('manifest.json')) return { ok: true, status: 200, text: async () => JSON.stringify(v2Manifest) };
    if (url.includes(nextFile)) return { ok: true, status: 200, text: async () => remoteV2Json };
    return { ok: false, status: 404, text: async () => '' };
  };
  const foundRes = await upd.checkNow();
  check(foundRes.ok && foundRes.hasUpdate && detail.innerHTML.includes(`新版 v${nextVer}`) && detail.innerHTML.includes('测试新版改动 A') && detail.innerHTML.includes('data-act="applyUpdate"') && staff.innerHTML.includes('staff-dot teal'),
    '更新界面：发现新版后应展示版本号、更新日志、「立即更新」按钮与侧栏提醒点');

  // SHA-256 不匹配时必须中止写入
  mockFetchImpl = async (url) => {
    if (url.includes('manifest.json')) return { ok: true, status: 200, text: async () => JSON.stringify(v2Manifest) };
    if (url.includes(nextFile)) return { ok: true, status: 200, text: async () => remoteV2Json + ' ' };
    return { ok: false, status: 404, text: async () => '' };
  };
  const saveCallsBeforeBadSha = savedPresetCalls.length;
  const badShaRes = await upd.applyNow();
  check(!badShaRes.ok && badShaRes.error.includes('SHA-256') && savedPresetCalls.length === saveCallsBeforeBadSha && replacedScriptTreeCalls.length === 0,
    '更新安全：SHA-256 校验不通过时应中止写入与脚本重载');

  // 模拟用户自定义配置：关掉字数条目、改采样温度、加自定义条目/正则/脚本
  savedPreset.temperature = 0.77;
  savedPreset.prompts.find(p=>p.identifier==='hemini_word_count_2000').content='保留我的自定义篇幅';
  for (const local of [savedPreset,stCtx.chatCompletionSettings]) {
    local.prompts=local.prompts.filter(p=>p.identifier!=='hemini_pov_dual');
    for(const po of local.prompt_order) po.order=po.order.filter(p=>p.identifier!=='hemini_pov_dual');
  }
  savedPreset.prompts.find((p) => p.identifier === 'hemini_word_count_2000').enabled = false;
  savedPreset.prompt_order.forEach((po) => {
    const it = po.order.find((x) => x.identifier === 'hemini_word_count_2000');
    if (it) it.enabled = false;
  });
  stCtx.chatCompletionSettings.prompts.find((p) => p.identifier === 'hemini_word_count_2000').enabled = false;
  stCtx.chatCompletionSettings.prompt_order.forEach((po) => {
    const it = po.order.find((x) => x.identifier === 'hemini_word_count_2000');
    if (it) it.enabled = false;
  });
  savedPreset.prompts.push({ identifier: 'user_custom_prompt', name: '我的自建条目', role: 'system', content: 'keep me', enabled: true });
  savedPreset.prompt_order.forEach((po) => po.order.push({ identifier: 'user_custom_prompt', enabled: true }));
  savedPreset.extensions.regex_scripts.push({ id: 'user-custom-rx', scriptName: '自建正则', disabled: false, findRegex: '/abc/', replaceString: 'def', placement: [2], markdownOnly: true, promptOnly: false });
  Object.assign(savedPreset.extensions.regex_scripts.find(r => r.id === compatId),
    {disabled:false,placement:[1,2,5],findRegex:'/legacy/gi'});
  savedPreset.extensions.tavern_helper.scripts.push({ type: 'script', id: 'user-custom-script', name: '自建脚本', enabled: true, content: '// keep' });

  // 面板打开期间触发后台静默检查（开启自动更新）应延后而不打断编辑
  clickAct('toggleAutoUpdate');
  mockFetchImpl = async (url) => {
    if (url.includes('manifest.json')) return { ok: true, status: 200, text: async () => JSON.stringify(v2Manifest) };
    if (url.includes(nextFile)) return { ok: true, status: 200, text: async () => remoteV2Json };
    return { ok: false, status: 404, text: async () => '' };
  };
  storage.set('hemini-update-meta-v1', JSON.stringify({ lastCheckAt: 0 }));
  const deferredRes = await upd.checkSilent();
  check(deferredRes.ok && deferredRes.deferred === true && replacedScriptTreeCalls.length === 0,
    '静默更新：设置面板打开期间应延后静默写入，不打断用户编辑');

  // 关闭面板后触发后台静默自动更新 -> 应完整写入、保留所有用户配置、不调用 replaceTavernRegexes（不刷楼）、并调用 replaceScriptTrees
  rt.close();
  const rxCallsBeforeSilent = replacedRegexCalls.length;
  if (preset.function_calling) {
    const plain = structuredClone(remoteV2);
    const sc = plain.extensions.tavern_helper.scripts[0];
    sc.content = sc.content.replace(/\/\/ @hemini-tool-body \d+[\s\S]*?(?=const protocolEngine =)/,'const HeminiToolBody = null;\n');
    plain.function_calling = false;
    const json = JSON.stringify(plain);
    const plainManifest = { ...v2Manifest, sha256: crypto.createHash('sha256').update(json).digest('hex'), size: Buffer.byteLength(json) };
    const okFetch = mockFetchImpl, savesBefore = savedPresetCalls.length, beforeUpdate = JSON.stringify(savedPreset);
    mockFetchImpl = async url => ({ok:true,status:200,text:async()=>url.includes('manifest.json') ? JSON.stringify(plainManifest) : json});
    storage.set('hemini-update-meta-v1', JSON.stringify({lastCheckAt:0}));
    const protectedUpdate = await upd.checkSilent();
    check(protectedUpdate.manualOnly && !/^\/\/ @hemini-tool-body \d+\s*$/m.test(sc.content) && !sc.content.includes('HeminiFormHistory') && upd.renderSection(false).includes('移除工具正文并更新') &&
      savedPresetCalls.length === savesBefore && !replacedScriptTreeCalls.length && beforeUpdate === JSON.stringify(savedPreset),
      '更新缺少工具实现时保留当前版本，避免静默移除通道');
    mockFetchImpl = okFetch;
  }
  {
    const okFetch = mockFetchImpl, oldPM = stCtx.getPresetManager, pm = oldPM('openai'), snapshot = JSON.stringify(savedPreset);
    let switched = false;
    stCtx.getPresetManager = ()=>({...pm,getSelectedPresetName:()=>switched?'另一份预设':pm.getSelectedPresetName()});
    mockFetchImpl = async url => {
      if (url.includes(nextFile)) switched = true;
      return okFetch(url);
    };
    storage.set('hemini-update-meta-v1', JSON.stringify({lastCheckAt:0}));
    const obsolete = await upd.checkSilent();
    check(obsolete.reason === 'preset_changed' && JSON.stringify(savedPreset) === snapshot && !replacedScriptTreeCalls.length,
      '下载期间切换预设不能把原更新写进另一份预设');
    stCtx.getPresetManager = oldPM; mockFetchImpl = okFetch;
  }
  storage.set('hemini-update-meta-v1', JSON.stringify({ lastCheckAt: 0 }));
  const silentRes = await upd.checkSilent();
  const mergedMain = savedPreset.prompts.find((p) => p.identifier === 'main');
  const mergedWord = savedPreset.prompts.find((p) => p.identifier === 'hemini_word_count_2000');
  const mergedNew = savedPreset.prompts.find((p) => p.identifier === 'hemini_new_v2_feature');
  const mergedCustomP = savedPreset.prompts.find((p) => p.identifier === 'user_custom_prompt');
  const mergedProseRx = savedPreset.extensions.regex_scripts.find((r) => r.id === '8c14a9f0-31b2-4e7a-9c11-01a5b7d2e014');
  const mergedCustomRx = savedPreset.extensions.regex_scripts.find((r) => r.id === 'user-custom-rx');
  const updatedCompat = savedPreset.extensions.regex_scripts.find(r=>r.id === compatId);
  check(updatedCompat.disabled===false && !updatedCompat.placement.includes(5) && updatedCompat.findRegex===compatRule.findRegex,
    '升级应保留旧用户打开的开关，使用修复后的匹配范围和模板保护');
  const pushedScripts = replacedScriptTreeCalls[0]?.next || [];
  check(silentRes.ok && silentRes.version === nextVer && silentRes.hotReloaded === true,
    '静默更新：空闲时应自动完成下载、校验、保存并触发预设脚本热重载');
  check(mergedMain?.content.includes(`[v${nextVer}-updated]`) && !!mergedNew && mergedNew.enabled === true,
    '静默更新：应更新 Hemini 提示词正文并带入新版新增条目');
  check(mergedWord.content==='保留我的自定义篇幅','升级保留玩家改过原文的同名篇幅条目');
  check(savedPreset.prompts.find(p=>p.identifier==='hemini_pov_dual')?.enabled===false &&
    savedPreset.prompt_order.every(po=>po.order.find(i=>i.identifier==='hemini_pov_dual')?.enabled===false),
    '旧版无双视角的提示词和所有开关组均以关闭状态加入');
  check(savedPreset.temperature === 0.77 && mergedWord?.enabled === false && !!mergedCustomP && mergedProseRx?.disabled === true && !!mergedCustomRx,
    '静默更新：应完整保留用户采样参数、已关闭开关、自定义提示词与自定义正则');
  check(replacedRegexCalls.length === rxCallsBeforeSilent,
    '静默更新：后台自动更新不调用 replaceTavernRegexes，避免打断当前对话阅读');
  check(pushedScripts.length === 2 && pushedScripts[0].content.includes(`PRESET_VER = '${nextVer}'`) && pushedScripts[1].id === 'user-custom-script',
    '静默更新：应调用 replaceScriptTrees 同步新版脚本并保留用户其他预设脚本');
  check(JSON.parse(storage.get('hemini-just-updated-v1') || '{}').to === nextVer,
    '静默更新：应写入更新完成交接标记以便热重载后弹出成功提示');

  // 验证手动点击「立即更新」会同步调用 replaceTavernRegexes
  const rxCallsBeforeManual = replacedRegexCalls.length;
  const manualRes = await upd.applyNow();
  check(manualRes.ok && replacedRegexCalls.length === rxCallsBeforeManual + 1,
    '手动更新：手动触发更新应额外刷新 TavernHelper 预设正则渲染');

  rt.dispose('test');
  const { testSemantic } = await import('./semantic.mjs');
  await testSemantic(check);
  const { testProtocol } = await import('./protocol.mjs');
  await testProtocol({ panelCode, win, stCtx, storage, preset, check, extPrompts });
}

console.log(`通过 ${pass} 项${fails.length ? `，失败 ${fails.length} 项：\n- ${fails.join('\n- ')}` : '，全部通过'}`);
process.exit(fails.length ? 1 : 0);
