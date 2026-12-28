// 自测：把样例回复走一遍和酒馆相同的显示流程 / 发给模型的流程，逐条核对结果；再检查成品预设的结构。
// 用法：node build.mjs && node tests/run-tests.mjs
// 这些只证明“规则按预期改写了文字”，不能证明真实酒馆里看起来一样。

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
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

// 第三方线路文本兼容（e004）已撤掉：它在部分词里插不可见字符，会破坏模板代码。预设、面板里都不该再有，发出去的原文一字不改
const compatId = '8c14a9f0-31b2-4e7a-9c11-01a5b7d2e004';
const compatOld = JSON.parse(fs.readFileSync(path.join(ROOT,'base/Hemini.base.json'),'utf8')).extensions.regex_scripts.find(r=>r.id === compatId);
{
  check(!!compatOld && !scripts.some(r=>r.id === compatId) && !preset.extensions.tavern_helper.scripts.some(x=>/rx004|防误拦/.test(x.content)),'文本兼容规则和开关都已撤掉');
  const program = "    const children = [1,2,3];\n    const hasChildren = children.length % 2;\n    print(hasChildren);";
  const ejs = '<%\n'+program+'\n%>';
  const touched = [];
  for (const depth of [0,1,6]) for (const place of [1,2,5]) for (const text of [ejs,'<script>const children=[];</script>','{{getvar::children}}','the children read a book.'])
    if (runPromptRegex(scripts,text,depth,place)!==text) touched.push('深度 '+depth+' 来源 '+place+' '+text.slice(0,20));
  check(!touched.length,'发出去的原文被改动：'+touched.join('；'));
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
  check(h.includes('<summary class="custom-hm-sl-sum"><i class="custom-hm-sl-l"><i></i><i></i></i><span class="custom-hm-sl-name">思维链<i class="custom-hm-sl-mark"></i></span><i class="custom-hm-sl-r"><i></i><i></i></i></summary>'), 'full：思维链标题栏结构不对（应为 两节｜思维链+中间那节｜两节）');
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
  check(t.includes('custom-hm-slate-live') && !/【|】/.test(t) && t.replace(/<style>[\s\S]*?<\/style>/g, '').replace(/<[^>]*>/g, '').replace(/局势|因果|活人|镜头|思维链|\s/g, '') === '', 'stream-think：只该看见节点和栏名，不露半截思考');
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
{
  const plan='<think>格式 `reply_text` 示例 `<think>...</think>`\n`[场外|示例]标记[/场外]`\n`hemini_reply`</think>\n';
  const answer='<think>\n【局势】甲\n【因果】乙</think>\n<game>站台</game>\n[场外|旅客]等车[/场外]\n<UpdateVariable>状态</UpdateVariable>';
  const rx=scripts.find(x=>x.scriptName.endsWith('清理重复格式说明'));
  for (const fn of [runPromptRegex,runDisplayRegex]) {
    check(fn(scripts,plan+answer,0)===fn(scripts,answer,0),'显示和历史清除格式预演，保留完整正文与卡片标记');
  }
  for(const raw of [answer,plan,plan+'正常回复'+answer,'普通开头'+plan+answer,plan.replace('reply_text','例子')+answer,plan.replace('</think>`','</think>')+answer]) {
    check(runDisplayRegex([rx],raw,0)===raw,'格式示例缺少完整证据时保留原文');
  }
  check(runPromptRegex([rx],plan+answer,0,1)===plan+answer,'用户输入原样保留');
}
// 成品预设的结构
{
  const ids = scripts.map((s) => s.id);
  check(new Set(ids).size === ids.length, '预设：正则 id 重复');
  check(scripts.length === 34, `预设：正则应为 34 条，实际 ${scripts.length}`);
  const clockPrompt = preset.prompts.find((x) => x.identifier === 'addon_scene_clock');
  check(!!clockPrompt && clockPrompt.content.includes('<clock>'), '预设：缺时间栏提示词');
  for (const po of preset.prompt_order) {
    const i = po.order.findIndex((x) => x.identifier === 'addon_guided_options');
    check(po.order[i + 1] && po.order[i + 1].identifier === 'addon_scene_clock', `预设：prompt_order(${po.character_id}) 里时间栏位置不对`);
  }
  check(preset.prompts.find((x) => x.identifier === 'main').content.includes('<clock>'), '预设：总纲没提到时间栏');
  // 独立防霸总化开关：默认开启、位于现代白话之后、零防御禁词且已接入面板与前移白名单
  {
    const antiCeo = preset.prompts.find((x) => x.identifier === 'hemini_anti_ceo');
    const dictionIdx = preset.prompts.findIndex((x) => x.identifier === 'hemini_modern_diction');
    const defensiveRe = /严禁|禁止|绝不|不得|铁律|红线|警告|不许|必须|务必|切勿|严防|死则|绝对/;
    check(!!antiCeo && antiCeo.enabled === true && antiCeo.name === '🛡️ 防霸总化' &&
      preset.prompts[dictionIdx + 1]?.identifier === 'hemini_anti_ceo' &&
      !defensiveRe.test(antiCeo.content), '防霸总化：独立默认开启、紧跟现代白话且不含防御禁词');
    for (const po of preset.prompt_order) {
      const i = po.order.findIndex((x) => x.identifier === 'hemini_modern_diction');
      check(po.order[i + 1]?.identifier === 'hemini_anti_ceo' && po.order[i + 1]?.enabled === true,
        `防霸总化：prompt_order(${po.character_id}) 位置与默认开关正确`);
    }
    const checkIds = ['main', 'hemini_slate_cot', 'hemini_agency_full', 'hemini_pace_fast',
      'hemini_pov_dual', 'style_4_ambiguous_tension', 'hemini_mind_inline', 'hemini_mind_veil', 'hemini_anti_ceo'];
    const hits = checkIds.filter(id => defensiveRe.test(preset.prompts.find(x => x.identifier === id)?.content || ''));
    check(!hits.length, '本次修订条目不应含防御禁词：' + hits.join('、'));
  }
  const panelScript = preset.extensions?.tavern_helper?.scripts?.[0];
  check(!!panelScript && panelScript.type === 'script' && panelScript.enabled === true, '设置面板：酒馆助手预设脚本结构缺失');
  check(panelScript?.button?.enabled === false && (panelScript?.button?.buttons || []).length === 0, '设置面板：输入框上方的“Hemini 设置”按钮应已去掉（按钮声明要清空）');
  {
    const pc = panelScript?.content || '';
    check(!pc.includes('appendInexistentScriptButtons') && !pc.includes('function registerScriptButton'), '设置面板：脚本里不应再注册“Hemini 设置”按钮');
    check(!pc.includes('data-qb="hide"') && !pc.includes("toggleSwitch('qbvis'") && !pc.includes('if (!readQuickBarVis()) { unmount(); return; }'), '底栏：应不能再被隐藏（× 按钮、面板开关、可见性判断都要去掉）');
    check(/'<div class="qb-right">' \+ gear \+ '<button type="button" class="qb-act" data-qb="fold"/.test(pc) && pc.includes('QB_ICON_EYE_SHUT + \'</button>'), '底栏：齿轮在左、眼睛在右；收起后显示闭眼');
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
  // 改写时漏掉一个函数，平时看不出来，走到那一步才报错。逐个核对用到的名字都有定义。
  const lost = JSON.parse(execFileSync(process.execPath, ['--expose-internals', path.join(ROOT, 'tests/undefined-names.cjs'), path.join(ROOT, 'dist/设置面板.js')], { encoding: 'utf8' })).filter(x => !['window', 'setTimeoutSafe', 'OffscreenCanvas', 'document', 'createImageBitmap', 'onmessage', 'postMessage'].includes(x.name));     // 后五个是后台线程里才有的名字
  check(!lost.length, '设置面板：用到了没有定义的名字 ' + lost.map(x => x.name + '（第 ' + x.line + ' 行）').join('、'));
  check(preset.function_calling === true, '预设保留酒馆原生函数调用');
  check(!/@hemini-tool-body|HeminiToolBody|HeminiFormHistory|HeminiSession|hemini-route-v1-|routeLayout|lightRoute|toolBody|pinProvider/.test(js),
    '成品不包含正文工具、旧表单和防路由逻辑');
  check(!/planPartial|data-hemini-wait|heminiWire\.ensure|reconnectTauri|wait_timeout|retry_timeout|pinProvider|heminiCalling|missingTool|routeRefresh/.test(js),
    '成品不再暂时遮住流式开头、替换第三方请求入口、控制服务回退或要求补发工具');
  const order = ['retry.bound(current, ctx);', 'stream.bind(current, ctx, data);'];
  check(order.every((s, i) => count(js, s) === 1 && (!i || js.indexOf(order[i - 1]) < js.indexOf(s))),
    '重试和流式恢复各绑定一次，保留原有顺序');
  check(js.includes(`PANEL_VER = '${VER.panelVersion}'`) && js.includes(`PRESET_VER = '${VER.version}'`), `设置面板：版本号应与 version.json 对齐（v${VER.version} / 面板 v${VER.panelVersion}）`);
  // 新手引导：圈住真实界面的十七步。真的走一遍、做到才打勾、暂停后接着来，在 panel-host.mjs 里验；这里核对步骤和文案对得上。
  const words = f => JSON.parse(fs.readFileSync(path.join(ROOT, 'src/' + f + '.json'), 'utf8')), tour = words('tour-copy'), copy = words('guide-copy'), labels = words('interface');
  const steps = js.slice(js.indexOf('const TOUR = ['), js.indexOf('];', js.indexOf('const TOUR = ['))).split('\n').filter(x => x.includes('{ id:')), tourIds = steps.map(x => x.match(/id: '(\w+)'/)[1]);
  check(tourIds.length === 18 && tourIds.includes('pluginEntry') && tourIds.join() === Object.keys(tour).join(), '引导：步骤和文案不一一对应');
  for (const [i, id] of tourIds.entries()) check(tour[id].title && tour[id].text && (!/want:|done:/.test(steps[i]) || (tour[id].task && tour[id].praise)), '引导：「' + id + '」缺标题、正文、任务或完成反馈');
  check(tour.vector.buttons.length === 3 && tour.vector.copied && /agent/.test(tour.vector.text) && js.includes('writeText(GUIDE_TEXT.agentPrompt)'), '引导：接入向量化召回那一步要能一键复制部署提示词');
  check(js.includes("GUIDE_REVISION = 'hemini-guide-seen-v5'") && js.includes("TOUR_KEY = 'hemini-tour-v1'"), '引导：新用户只自动弹一次，进度单独记着');
  for (const s of ['BAAI/bge-m3','BAAI/bge-reranker-v2-m3','127.0.0.1:17331','/v1/embeddings','/v1/rerank',copy.mwWayLocalName,copy.mwTestJoin,labels.semantic[0]])
    check(copy.agentPrompt.includes(s),'部署提示词缺少 '+s);
  // 界面文案按正常软件的写法，聊天口吻的词不许混进来
  const spoken = /啥|咋|老是|顺手|干脆|随便|照样|眼下|折腾|毛病|岔子|搭边|一股脑|一口气|拿主意|塞进|捞|咱|嗨|吧。|呢。|嘛/;
  const slang = [];
  for (const [name, list] of [['引导', Object.values(tour).flatMap(x => [x.title, x.text, x.task, x.praise, x.copied, x.touch?.text, x.touch?.task])], ['窗口', Object.entries(copy).filter(([k]) => k !== 'agentPrompt').map(x => x[1])], ['设置', Object.values(labels).flat()]])
    for (const s of list.filter(Boolean)) if (spoken.test(s)) slang.push(name + '：' + s);
  check(!slang.length, '界面文案有口语：' + slang.join('；'));
  const names = [...js.matchAll(/matchName: '([^']+)'/g)].map((m) => m[1]);
  check(names.length >= 14, `设置面板：正则开关数量不对（${names.length}）`);
  for (const n of names) check(scripts.some((s) => s.scriptName.includes(n)), `设置面板：开关“${n}”找不到对应正则`);
  check(js.includes("toggleRow('addon_scene_clock', 'clock'"), '设置面板：缺时间栏开关');
  // 改名：用户叫它“思维链”
  check(!JSON.stringify(preset).includes('场记单'), '改名：预设里还留着“场记单”');
  check(preset.prompts.find((x) => x.identifier === 'hemini_slate_cot').name === '🧠 思维链', '改名：思维链条目名不对');
  check(scripts.some((s) => s.scriptName === 'Hemini · 思维链折叠查看') && scripts.some((s) => s.scriptName === 'Hemini · 思维链分栏'), '改名：思维链正则名不对');
  // 心声标记与选项一行
  const css = scripts.find((s) => s.scriptName.startsWith('Hemini · 界面样式表')).replaceString;
  check(css.includes(".hm-vo-who::after{content:'心声'"), '心声：人名后缺「心声」标记');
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
  check(js.includes('插件破限') && js.includes('openAddon') && js.includes('w7di3jm2knzy'),'插件入口使用正式工坊编号');
  for (const dead of [ 'QUICKBAR_VIS_KEY', 'readQuickBarVis', 'writeQuickBarVis', "cmd === 'qbvis'", '免插件', '小白X']) {
    check(!js.includes(dead), `设置面板：不应残留“${dead}”`);
  }
  check(/\.hm-val\{[^}]*white-space:pre-line/.test(css), '思维链样式：.hm-val 应保留换行（white-space:pre-line）');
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
    ChatCompletionService: { processRequest: async data => stCtx.generateRaw({
      systemPrompt:data.messages[0].content,prompt:data.messages[1].content,tools:data.tools,tool_choice:data.tool_choice,
    }) },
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

  // 面板的点选、自动保存、撤销、亲密细调和引导要在真浏览器里验，见 tests/panel-host.mjs。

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
  // 预设名跟着版本走：带旧版本号的改成新的，玩家自己起的、已经是新的、别家的都不动；重名时让开
  { const V = VER.version, W = upd.wantedName; for (const [from, to] of [['Hemini-1.1.5', 'Hemini-' + V], ['Hemini-1.0.1', 'Hemini-' + V], ['Hemini 1.1.4', 'Hemini ' + V], ['hemini v1.1.4 自用', 'hemini v' + V + ' 自用'], ['Hemini_1.1.3(夜)', 'Hemini_' + V + '(夜)'], ['Hemini-' + V, ''], ['Hemini-9.0.0', ''], ['Hemini', ''], ['我的 Hemini-1.1.5', ''], ['Hemini-1.1.5.2', ''], ['Gemini-1.1.5', ''], ['', '']]) check(W(from) === to, '预设改名：「' + from + '」应得「' + to + '」，实得「' + W(from) + '」');
    check(W('Hemini-1.1.5', ['Hemini-' + V]) === 'Hemini-' + V + ' (2)' && W('Hemini-1.1.5', ['hemini-' + V, 'Hemini-' + V + ' (2)']) === 'Hemini-' + V + ' (3)', '预设改名：重名时要让开'); }

  const rows = () => { const r = upd.rows(false); return r.updates + r.autoUpdate; };
  check(rows().includes('版本与更新') && rows().includes('data-act="toggleAutoUpdate"') && rows().includes('data-act="checkUpdate"') && upd.brief().version === VER.version,
    '更新界面：系统页应有自动更新开关、检查更新入口和当前版本号');

  // v1.0.2：默认采样上限 65535 / 2000000 + 默认关闭原生思考框 + 思考强度/纯思维链切换 + 亲密竖排卡片 + MVU + 主角名/玩家情节优先
  check(preset.openai_max_tokens === 65535 && preset.openai_max_context === 2000000 && preset.max_context_unlocked === true,
    '默认参数：openai_max_tokens 应为 65535，openai_max_context 应为 2000000');
  check(preset.show_thoughts === false && preset.reasoning_effort === 'auto',
    '默认思考：show_thoughts 应为 false（不请求原生思考），reasoning_effort 应为 auto');

  // 底栏不打开设置也能工作：32 种组合逐一核对它显示几档，混搭不冒充预设。
  const r18Code = panelCode.slice(panelCode.indexOf('function getR18Level('), panelCode.indexOf('function getMindMode('));
  const quickLevel = vm.runInNewContext(r18Code + '\nquickR18Level');
  const fields = ['base', 'gear_1_slow', 'gear_2_conquest', 'gear_3_wild', 'bdsm'].map(k => 'hemini_r18_' + k), known = new Map([[0, 0], [1, 0], [3, 1], [5, 2], [13, 3], [29, 3]]);
  const wrongLevel = [];
  for (let mask = 0; mask < 32; mask++) {
    const flags = Object.fromEntries(fields.map((id, i) => [id, !!(mask & (1 << i))])), before = JSON.stringify(flags);
    if (quickLevel(flags) !== (known.has(mask) ? known.get(mask) : 'custom') || JSON.stringify(flags) !== before) wrongLevel.push(mask);
  }
  check(!wrongLevel.length, '底栏只读映射不对：全关与仅底座均显示 0，其他混搭不冒充预设。出错的组合 ' + wrongLevel.join('、'));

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
    return ci >= 0 && fi === ci + 1 && mi > fi && po.order.slice(fi + 1, mi).every((x) => /^hemini_(pov_director_tail|bilingual_)/.test(x.identifier)) && po.order[fi].enabled === false && po.order[mi].enabled === false;
  });
  const DEFENSIVE_RE = /严禁|禁止|绝不|不得|铁律|红线|警告|不许|必须|务必|切勿|严防|死则|绝对/;
  check(!!cotFullPrompt && cotFullPrompt.enabled === false && cotFullPrompt.content.includes('750 字') && !DEFENSIVE_RE.test(cotFullPrompt.content),
    '纯思维链条目：默认关闭、放宽至 750 字且无防御性措辞');
  check(!!mvuPrompt && mvuPrompt.enabled === false && cotAndMvuPlacedRight && mvuPrompt.content.includes('<UpdateVariable>') && !DEFENSIVE_RE.test(mvuPrompt.content),
    'MVU 强制输出：默认关闭、与纯思维链条目顺次排在思维链后方且正文无防御性措辞');
  check(antiClicheP.content.includes('催答句收尾') && cotP.content.includes('正文末句落在动作、陈述台词或现场变化，不带问号'),
    '结尾去抛问：自然文笔与思维链【镜头】应同步包含结尾去问号与催答收尾规范');
  const wild = preset.prompts.find(p => p.identifier === 'hemini_r18_gear_3_wild');
  for (const phrase of ['嗓音低沉/干脆', '微抬/微沉、一滞', '扬起/勾起/浮起一抹……的笑或弧度', '避开网文呛人模板']) {
    check(count(antiClicheP.content, phrase) === 1, '去八股精修条目缺失或重复：' + phrase);
  }
  check(antiClicheP.content.includes('正文最后一句（含角色对白）') && antiClicheP.content.includes('不以问号（？/?）或催答句收尾') &&
    antiClicheP.content.includes('放对话中段') && cotP.content.includes('不带问号'),
    '正文和镜头都约束末句，保留中段问句');
  check(!!wild && !wild.content.includes('生理性泪水') && antiClicheP.content.includes('生理性泪水'),
    '三档不再要求写出自然文笔明确禁用的词');
  check(mainP.content.includes('卡片末尾结算块') && mainP.content.includes('状态栏、变量更新或插图') && optP.content.includes('<options>'),
    '被动 MVU 兼容：总纲应明确允许角色卡/世界书变量更新、状态栏与选项块按顺序共存');
  check(mainP.content.includes('与客户端用户名区分开') && mainP.content.includes('按配角对待'),
    '主角名兼容：总纲应优先沿用创角/角色卡设定主角名，不与 {{user}} 混用');
  check(paceIds.every((id) => { const c = preset.prompts.find((p) => p.identifier === id)?.content || ''; return c.includes('优先把玩家写出的动作与情节完整落进正文') || c.includes('优先完整落实'); }) && cotP.content.includes('先落实 {{user}} 明确写出的动作与情节'),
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
  check(antiClicheP.content.includes('仅在初见或实际变化时写一笔') && cotP.content.includes('作为后台底账（正文只写新变化）') && cotP.content.includes('直接选 1 个新变量推进局面') && !cotP.content.includes('点名要避开的旧反应模板') && !cotP.content.includes('避坑清单') && stanceP.content.includes('直接短答、抛新条件或用动作推进'),
    '正向防复读与存量去重：思维链后台底账隔离、零粉红大象清单，正文按变化触发存量特征并推进新变量');
  const dictionP = preset.prompts.find((p) => p.identifier === 'hemini_modern_diction');
  const clockP = preset.prompts.find((p) => p.identifier === 'addon_scene_clock');
  const paceNormP = preset.prompts.find((p) => p.identifier === 'hemini_pace_normal');
  const semiP = preset.prompts.find((p) => p.identifier === 'hemini_agency_semi');
  check(stanceP.content.includes('独立议程与真实取舍') && stanceP.content.includes('情绪惯性与底线') && stanceP.content.includes('读透角色卡与已激活世界书') && style1P.content.includes('示好与让步符合角色原设底线与当前筹码') && style1P.enabled === false && cotP.content.includes('反事实校验') && cotP.content.includes('未通姓名') && !!dictionP && dictionP.enabled === true && !clockP.content.includes('申时三刻') && !paceNormP.content.includes('原则上留在同场景') && !semiP.content.includes('润色丰满') && !DEFENSIVE_RE.test(mainP.content + stanceP.content + antiClicheP.content + cotP.content + dictionP.content + clockP.content + paceNormP.content + semiP.content + optP.content),
    'V2 精简去噪重构：全默认条目零防御词、去古文时间栏、防全知双锁含未通姓名、反事实防媚 user、松绑同场景与半抢话、默认关爽文开现代白话');
  check(wordP.content.includes('目标约 2,000 字') && wordP.content.includes('常规范围 1,700～2,400 字') && wordP.content.includes('宁短勿水') && wordP.content.includes('篇幅可自然低于下限') && !wordP.content.includes('1,968') && !DEFENSIVE_RE.test(wordP.content),
    '篇幅控制：保留目标约 2,000 字与区间弹性、去除机械计数器与防御措辞');
  check(mainP.content.includes('状态栏、变量更新或插图') && mainP.content.includes('不照抄上楼旧值') && cotP.content.includes('状态栏/变量/插图') && mvuPrompt.content.includes('数值变动克制有据') && mvuPrompt.content.includes('文本栏位与插图同步'),
    '状态栏与插图刷新：总纲、思维链与状态同步协议应要求如实刷新变动字段、克制数值梯度并同步插图');
  // 通用 Astra 世界书补漏召回：高精准命中、日常闲聊零误召回、跳过动态宏、附防顺杆限知头注
  {
    const ctxStart = panelCode.indexOf('const AstraContext =');
    const ctxSrc = panelCode.slice(ctxStart, panelCode.indexOf('const HeminiMemory =', ctxStart));
    const stampSrc = fs.readFileSync(path.join(ROOT, 'src/stamp.js'), 'utf8');
    const sbA = { clampNum: (n, a, b) => Math.max(a, Math.min(b, Number(n) || 0)), SUMMARY_EXT_KEY: 'hemini_summary' };
    vm.runInNewContext(stampSrc + '\n' + ctxSrc + '\nthis.AstraContext = AstraContext;', sbA);
    const sampleLore = [
      { uid: 1, enabled: true, constant: false, keys: ['妖精种'], comment: '妖精种', content: '第10位妖精种天性好奇，为了好看的发光石头和魔物肉钻进悲鸣洞穴，蜂群式松散编队，炼金术士视其翅粉为催化剂。' },
      { uid: 2, enabled: true, constant: false, keys: ['强化'], comment: '武器强化', content: '城镇装备强化装置需炉岩炭与无色晶体，固定DC50，十级以上失败倒退至十级并需矛盾结晶。' },
      { uid: 3, enabled: true, constant: false, keys: ['动态'], comment: 'EJS条目', content: '<% getvar("x") %> 这是一段带动态模板与好看的发光石头的条目，禁止补漏召回。' },
    ];
    const hit = sbA.AstraContext.fromWorldBook(sampleLore, [], { input: '听说悲鸣洞穴那群追着发光石头和魔物肉跑的自由探索团，翅粉还能当炼金催化剂？', budget: 1024 });
    const miss = sbA.AstraContext.fromWorldBook(sampleLore, [], { input: '我喝了口麦酒，看了眼窗外天色。', budget: 1024 });
    check(hit.stats.recalled.length === 1 && hit.stats.recalled[0].name === '妖精种' && hit.content.includes('不因收到参考资料就强行科普或顺从虚构前情') && !hit.content.includes('EJS条目') && miss.stats.recalled.length === 0,
      '通用 Astra 补漏召回：精准召回未命中绿灯世界书、跳过 EJS、日常零误召回并附防顺杆限知头注');
  }
  check(!!dualPovP && dualPovP.enabled === false && dualPovPlacedRight && !DEFENSIVE_RE.test(dualPovP.content) && dualPovP.content.includes('玩家主视角 + 剧情核心角色主视角') && dualPovP.content.includes('读者可见、角色彼此限知') && dualPovP.content.includes('相互独立'),
    '双视角条目：默认关闭、排在第三人称视角之后、与人称独立且守住双侧物理限知与无防御措辞');

  const previous = VER.previous;
  check(upd.readAutoUpdate() === false && upd.previous === previous.version &&
    upd.rows(false).rollback.includes('data-act="rollbackUpdate"') && upd.rows(false).rollback.includes(previous.version),
    '全新配置关闭自动更新，系统页能看到具体回退版本');
  {
    const save = mockFetchImpl;
    let requests = 0;
    mockFetchImpl = async () => { requests++; throw Error('unexpected background request'); };
    const quiet = await upd.checkSilent();
    check(quiet.skipped && !requests, '关闭自动更新后后台不查清单也不下载');
    mockFetchImpl = save;
  }
  // 关闭自动更新开关 -> localStorage 写 0
  upd.setAutoUpdate(false);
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
  check(upToDateRes.ok && !upToDateRes.hasUpdate && rows().includes('已是最新'),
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
  check(foundRes.ok && foundRes.hasUpdate && rows().includes(`新版本 v${nextVer}`) && upd.brief().next === nextVer && upd.brief().logs.includes('测试新版改动 A') && rows().includes('data-act="applyUpdate"') && upd.hasUpdate(),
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
  savedPreset.function_calling = stCtx.chatCompletionSettings.function_calling = false;
  savedPreset.extensions.regex_scripts.find(r => r.id === '8c14a9f0-31b2-4e7a-9c11-01a5b7d2e014').disabled = true; // 玩家关掉了正文排版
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
  savedPreset.extensions.regex_scripts.push({...compatOld,disabled:false,placement:[1,2,5],findRegex:'/legacy/gi'});
  savedPreset.extensions.tavern_helper.scripts.push({ type: 'script', id: 'user-custom-script', name: '自建脚本', enabled: true, content: '// keep' });

  // 面板开着时后台更新要延后，在 panel-host.mjs 里验。
  upd.setAutoUpdate(true);
  mockFetchImpl = async (url) => {
    if (url.includes('manifest.json')) return { ok: true, status: 200, text: async () => JSON.stringify(v2Manifest) };
    if (url.includes(nextFile)) return { ok: true, status: 200, text: async () => remoteV2Json };
    return { ok: false, status: 404, text: async () => '' };
  };
  storage.set('hemini-update-meta-v1', JSON.stringify({ lastCheckAt: 0 }));

  // 关闭面板后触发后台静默自动更新 -> 应完整写入、保留所有用户配置、不调用 replaceTavernRegexes（不刷楼）、并调用 replaceScriptTrees
  rt.close();
  {
    const fetch = mockFetchImpl, initial = savedPresetCalls.length;
    storage.set('hemini-update-meta-v1', JSON.stringify({lastCheckAt:0}));
    mockFetchImpl = async url => {
      const response = await fetch(url);
      if (url.includes(nextFile)) upd.setAutoUpdate(false);
      return response;
    };
    const stopped = await upd.checkSilent();
    check(stopped.skipped && savedPresetCalls.length === initial && !replacedScriptTreeCalls.length,
      '自动下载期间关闭开关应停止写入，已完成的正常聊天不受影响');
    mockFetchImpl = fetch;
    upd.setAutoUpdate(true);
  }
  {
    const source = path.join(process.env.HEMINI_RELEASE_REPO || path.join(ROOT, '..'), previous.file);
    const originalFetch = mockFetchImpl, getManager = stCtx.getPresetManager;
    const before = JSON.stringify(savedPreset), base = 'Hemini-' + previous.version;
    let text = 'bad rollback', fail = false, copy, active;
    mockFetchImpl = async url => ({ok:url.endsWith(previous.file), text:async()=>text});
    stCtx.getPresetManager = () => ({
      ...getManager(), getPresetList:()=>({preset_names:{[base]:1}}),
      savePreset:async (name,preset,opts) => {
        if (fail) throw Error('disk full');
        copy = {name, preset, opts};
      },
      updateList:(name,preset)=>{ active = {name,preset,auto:storage.get('hemini-auto-update-v1')}; }
    });
    const bad = await upd.rollbackNow();
    check(!bad.ok && bad.error.includes('SHA-256') && !copy && !active && upd.readAutoUpdate(),
      '旧包校验失败不能保存、切换或更改自动更新偏好');
    if (fs.existsSync(source)) {
      text = fs.readFileSync(source, 'utf8');
      fail = true;
      const noSpace = await upd.rollbackNow();
      check(!noSpace.ok && noSpace.error.includes('disk full') && !active && upd.readAutoUpdate(),
        '旧包保存失败不切走，不改变原开关');
      fail = false;
      const ok = await upd.rollbackNow();
      check(ok.ok && copy.name === base + ' (2)' && copy.opts.skipUpdate && active.name === copy.name &&
        active.preset === copy.preset && active.auto === '0' && !upd.readAutoUpdate() && JSON.stringify(savedPreset) === before &&
        copy.preset.extensions.tavern_helper.scripts[0].content === JSON.parse(text).extensions.tavern_helper.scripts[0].content &&
        copy.preset.prompts.some(p => p.identifier === 'user_custom_prompt') &&
        copy.preset.extensions.regex_scripts.some(r => r.id === 'user-custom-rx') && copy.preset.temperature === 0.77,
        '回退保留新预设和已有同名旧版，旧版收到自定义设置且选中前已关闭自动更新');
    }
    stCtx.getPresetManager = getManager; mockFetchImpl = originalFetch;
    upd.setAutoUpdate(true);
  }
  const rxCallsBeforeSilent = replacedRegexCalls.length;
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
  // 旧版遇到不含工具模块的新版时写过这项标记，不能继续挡住正常更新。
  storage.set('hemini-update-meta-v1', JSON.stringify({ lastCheckAt: 0, noToolVersion: nextVer, latestVer: nextVer }));
  const silentRes = await upd.checkSilent();
  check(!silentRes.manualOnly && !rows().includes('移除工具正文并更新') &&
    savedPreset.function_calling === false && stCtx.chatCompletionSettings.function_calling === false &&
    savedPresetCalls.at(-1)?.obj.function_calling === false,
    '静默更新不要求确认移除旧工具，保留玩家关闭的酒馆函数调用和已保存的开关');
  const mergedMain = savedPreset.prompts.find((p) => p.identifier === 'main');
  const mergedWord = savedPreset.prompts.find((p) => p.identifier === 'hemini_word_count_2000');
  const mergedNew = savedPreset.prompts.find((p) => p.identifier === 'hemini_new_v2_feature');
  const mergedCustomP = savedPreset.prompts.find((p) => p.identifier === 'user_custom_prompt');
  const mergedProseRx = savedPreset.extensions.regex_scripts.find((r) => r.id === '8c14a9f0-31b2-4e7a-9c11-01a5b7d2e014');
  const mergedCustomRx = savedPreset.extensions.regex_scripts.find((r) => r.id === 'user-custom-rx');
  check(!savedPreset.extensions.regex_scripts.some(r=>r.id === compatId) && !stCtx.chatCompletionSettings.extensions.regex_scripts.some(r=>r.id === compatId),
    '升级时撤掉的规则不当成玩家自建的留下，开着的也清掉');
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
  check(savedPreset.function_calling === false && stCtx.chatCompletionSettings.function_calling === false &&
    savedPresetCalls.at(-1)?.obj.function_calling === false, '手动更新也不强开酒馆原生函数调用');
  check(manualRes.ok && replacedRegexCalls.length === rxCallsBeforeManual + 1,
    '手动更新：手动触发更新应额外刷新 TavernHelper 预设正则渲染');

  rt.dispose('test');
  (await import('./tidy.mjs')).testTidy(check);
  (await import('./checklist.mjs')).testChecklist(check,preset);
  (await import('./card-pages.mjs')).testCardPages(check);
  await (await import('./archive-relay.mjs')).testArchiveRelayCases(check);
  const { testFormatV2 } = await import('./format-v2-guard.mjs');
  await testFormatV2({ preset, check });
  const { testSemantic } = await import('./semantic.mjs');
  await testSemantic(check);
  const { testProtocol } = await import('./protocol.mjs');
  await testProtocol({ panelCode, win, stCtx, storage, preset, version:VER.version, check, extPrompts });
  const { testEchoRadar } = await import('./echo-radar.mjs');
  await testEchoRadar({ panelCode, check });
}

// 两份独立的小检查：人物头像与角色卡自带美化、双语写作与导演视角
for (const [name, file] of [['人物头像与自带美化', 'faces'], ['双语写作与导演视角', 'writing-modes']]) {
  let out = ''; try { out = execFileSync(process.execPath, [path.join(ROOT, 'tests', file + '.mjs')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); } catch (e) { out = '没过：' + (e.stdout || '') + (e.stderr || '').slice(0, 600); }
  check(/通过 \d+ 项/.test(out) && !out.startsWith('没过'), name + '：' + out.trim());
}

console.log(`通过 ${pass} 项${fails.length ? `，失败 ${fails.length} 项：\n- ${fails.join('\n- ')}` : '，全部通过'}`);
process.exit(fails.length ? 1 : 0);
