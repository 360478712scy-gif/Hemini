// 掉格式修补（显示部分）的定向测试，离线
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { render, runDisplayRegex, runPromptRegex } from './pipeline.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function testFormatV2({ preset, check }) {
  const scripts = preset.extensions.regex_scripts;
  const rxId = (n) => `8c14a9f0-31b2-4e7a-9c11-01a5b7d2e${String(n).padStart(3, '0')}`;

  // 显示与再次发送分开核对。真实场景中卡片的变量栏会夹在场记和点评之间。
  {
    const summary = '<summary>\n' + ['时空与在场','本轮事件链','当前状态快照','定格与伏笔']
      .map((name, i) => '- 【' + name + '】：SCENE_' + i).join('\n') + '\n</summary>';
    const update = '<UpdateVariable>\n<Analysis>STATION</Analysis>\n<JSONPatch>[{"value":"$1"}]</JSONPatch>\n</UpdateVariable>';
    const comment = '<comment>ADVICE_TEXT\nEND_MARK</comment>';
    const story = '站牌亮了。', suffix = '<StatusPlaceHolderImpl/>';
    const note = scripts.find(s => s.id === rxId(29));
    const plan = scripts.find(s => s.id === rxId(35));
    check([note, plan].every(x => x.markdownOnly && !x.promptOnly && x.placement.join() === '2'), '场记、清单过滤只在助手消息的显示副本运行');
    for (const [i,gap] of ['',update,update+'\r\n'+update].entries()) {
      const prefix = story+'\n'+summary, raw = prefix+gap+comment+suffix;
      const display = runDisplayRegex([note],raw);
      check(display === story+'\n'+gap+suffix,'隐藏点评，全量保留中间变量块 '+i);
      check(runDisplayRegex([note],display) === display,'多次渲染不改变量和正文 '+i);
      check(runPromptRegex(scripts,raw).includes('SCENE_0') && runPromptRegex(scripts,raw).includes('ADVICE_TEXT'),'下一轮保留场记和点评 '+i);
    }
    for (const [i,raw] of [comment,update+comment,'<details>'+summary+comment+'</details>',
      '<pre>'+summary+update+comment+'</pre>', '<summary>角色卡面板</summary>'+update+comment,
      '<script>'+summary+comment+'</script>', '~~~\n'+summary+update+comment+'\n~~~'].entries()) {
      check(runDisplayRegex([note],raw) === raw, '保留卡片、页面和示例 '+i);
    }
    check(runDisplayRegex([note],summary+story+comment) === story+comment, '不跨正文删除卡片评论');
    const broken = '<UpdateVariable>未结束\n'+comment;
    check(runDisplayRegex([note],summary+broken) === broken, '变量没闭合时不改动其中内容');
    const labels = ['局势','因果','黑箱','活人','镜头'].map(k=>'【'+k+'】');
    const sample = '<think>格式说明\n1. 参考 '+labels.join('')+'\n</think>';
    const actual = '<think>\n'+labels.map((k,i)=>k+'内容'+i).join('\n')+'\n</think>';
    const body = '<game>'+story+'</game>'+update;
    const quoted = '<comment>\n建议使用 §<game>§、§<comment>§ 和 §<options>§。\n</comment>'.replaceAll('§',String.fromCharCode(96));
    check(runDisplayRegex([note],story+summary+update+quoted+suffix)===story+update+suffix,
      '点评引用标签示例时不漏出后文，保留变量和卡片状态');
    const rowRule=scripts.find(s=>s.id===rxId(36));
    const list='<think>本轮清单\n'+labels.map((k,i)=>'   - '+k+'内容'+i).join('\n')+'\n要保留选项。\n</think>';
    const expected=actual+body;
    const choices='<options>\n<option>等车</option>\n<option>换乘 $1</option>\n</options>';
    for (const between of [choices,choices+update,update+'\n'+choices,choices+update+update]) {
      const source=actual+story+summary+between+comment;
      check(runDisplayRegex([note],source)===actual+story+between,'选项和变量原样保留，点评不外露');
      check(runDisplayRegex([note],source+choices+actual+body)===actual+story+between+choices+body,
        '续写前有选项也只显示一组五栏，选项和变量保留');
      const prompt=runPromptRegex(scripts,source);
      check(prompt.includes('ADVICE_TEXT') && prompt.includes('SCENE_1'),'隐藏只作用于显示层');
    }
    for (const foreign of ['<options><option>选择</option>', '<options><div>卡片</div></options>',
      choices+story, choices+'<game>故事</game>', '<options>不属于选项组</options>']) {
      check(runDisplayRegex([note],summary+foreign+comment)===foreign+comment,'不跨越角色卡或普通正文');
    }
    const preface='准备开始\n1. 检查格式\n - \x60<game>\x60\n - \x60<UpdateVariable>\x60\n - \x60<comment>\x60\n2. 场景\n';
    check(runDisplayRegex([plan,rowRule],preface+expected)===expected,'无标签格式检查后只显示真实五栏和正文');
    for (const keep of [preface+body,preface+body+expected,preface+update+expected,preface+comment+expected]) {
      check(runDisplayRegex([plan,rowRule],keep)===keep,'清单不跨角色卡正文、变量或点评');
    }
    check(runDisplayRegex([plan,rowRule],'<think>提到 \x60<think>\x60 标签。</think>'+expected)===expected,'行内代码引用不阻断真实五栏');
    for (const again of [actual, '<think>续写清单</think>'+actual]) {
      check(runDisplayRegex([note],actual+story+summary+update+comment+again+body)===actual+story+update+body,
        '同楼续写保留全部正文和两份变量，只展示一次五栏');
      check(runDisplayRegex([note],story+comment+again+body)===story+comment+again+body,'无四项场记时保留卡片自身内容');
    }
    check(runDisplayRegex([plan,rowRule],list+body)===expected,'清单内的五条项目还原为五栏');
    check(runDisplayRegex([plan,rowRule],list+'\n'+expected)===expected,'模型前言与正文工具同时发来五栏时只显示工具给的五栏');
    const fencedPlan='<think>\n'+String.fromCharCode(96).repeat(3)+'\n格式示例\n'+String.fromCharCode(96).repeat(3)+'\n</think>';
    check(runDisplayRegex([plan,rowRule],fencedPlan+'\n'+expected)===expected,'前置清单带代码围栏，仍只展示完整五栏');
    check(runDisplayRegex([plan,rowRule],fencedPlan+body)===fencedPlan+body,'没有独立五栏时保留不明代码块');
    check(runDisplayRegex([plan,rowRule],list+story+expected)===list+story+expected,'不跨正文合并两段思考');
    check(runDisplayRegex([plan,rowRule],actual+body)===expected,'规范五栏不变');
    check(runDisplayRegex([plan],sample+body) === body,'无有效五栏时不把格式示例显示为五栏');
    for (const [i,raw] of [actual+body,sample,sample+story,'<think>卡片思考</think>'+body,
      '<code>'+sample+body+'</code>',sample.replace('</think>','')+body].entries()) {
      check(runDisplayRegex([plan],raw)===raw,'保留五栏、卡片与边界不明的内容 '+i);
    }
  }

  // 1 & 2. 013/014 在普通正文开头加样式，给角色卡的开头留位，不破坏结尾 $ 卡片正则与 1.19 chat-css cook()
  {
    const rx14 = scripts.find(s => s.id === rxId(14));
    const rx13 = scripts.find(s => s.id === rxId(13));
    const sample = '<clock>10:20｜明天｜小站｜晴</clock>';
    check(scripts.indexOf(rx13) < scripts.indexOf(rx14) &&
      runDisplayRegex(scripts, sample, 0).startsWith(rx14.replaceString + rx13.replaceString),
      '意见#1/#2：普通时间栏的两份样式仍排在正文前');
    const probe = '<div hidden><style>.hemini-cook{top:0}</style></div>\n';
    check(runDisplayRegex(scripts, probe, 0) === rx14.replaceString + probe, '酒馆 1.19 样式探针保持原位');
    const anchored = '<visual>PLATFORM</visual>';
    check(runDisplayRegex(scripts, anchored, 0) === anchored, '角色卡开头和结尾的锚点均可用');
    const tailCard = '正文结束。\n[好感:80]';
    const afterPreset = runDisplayRegex(scripts, tailCard, 0);
    check(/\[好感:(\d+)\]\s*$/.test(afterPreset), '意见#2：结尾锚定正则 /[好感:(\\d+)]\\s*$/ 在预设正则后依然匹配');
  }

  // 模拟酒馆依次运行预设、角色卡规则。直接使用构建产物里的钩子，不读取真实卡片。
  {
    const box = '<options><option>LEFT</option><option>RIGHT</option></options>';
    const native = { findRegex: '/<options><option>(LEFT)<\\/option><option>(RIGHT)<\\/option><\\/options>/',
      replaceString: '<details><summary>$1</summary>$2</details>', markdownOnly: true, placement: [2] };
    const hasChoices = text => text.includes('<details><summary>LEFT</summary>RIGHT</details>');
    const text = '列车到站。\n' + box;
    for (const depth of [0, 1, 6]) {
      check(hasChoices(runDisplayRegex([...scripts, native], text, depth)), '纯正则保留紧凑分支 ' + depth);
      const script = '<script>const a="<clock>10:00</clock><think>模板</think><say 人>发言</say>";' +
        'const b="<options>模板</options><mind>人|模板</mind>"; const c="<options>";</script>';
      const page = '<html><body>' + script + '</body></html>', block = '<options>\n<option>下车</option>\n</options>';
      const display = runDisplayRegex(scripts, page + block, depth);
      check(display.includes(page) && display.includes('下车') && display.includes(depth ? 'hm-past' : 'data-hemini-options'),
        '卡片脚本保留，旁边的普通选项正常处理 ' + depth);
      check(runPromptRegex(scripts, page + block, depth) === page + (depth ? '' : block),
        '只清理卡片脚本之外的历史选项 ' + depth);
    }
    const list = structuredClone(scripts), saved = JSON.stringify(list), card = { avatar: 'fixture', data: { extensions: {} } };
    const hooks = {}, ctx = {
      chat: [{}, { is_system: true }, {}], characterId: 0, characters: [card],
      extensionSettings: { character_allowed_regex: ['fixture'] },
      chatCompletionSettings: { extensions: { regex_scripts: list },
        prompt_order: [{ order: [{ identifier: 'addon_guided_options', enabled: true }] }] },
      messageFormatter: { format: s => s, addHook: (fn, options) => { hooks[options.stage] = fn; } }
    };
    const built = preset.extensions.tavern_helper.scripts[0].content;
    const fragment = built.slice(built.indexOf('const heminiChatCss ='), built.indexOf('heminiChatCss.start();'));
    vm.runInNewContext(fragment + '\nheminiChatCss.start();', { W: { Function, queueMicrotask }, D: { createElement: () => ({ remove() {} }) },
      rxOf: rxId, adapter: { getST: () => ctx }, cleanupFns: [], runtimeDisposed: false });
    for (const [depth, change, expected] of [
      [0, {}, true], [1, {}, true], [1, { maxDepth: 0 }, false], [0, { minDepth: 1 }, false],
      [1, { maxDepth: 1, promptOnly: true }, true], [0, { disabled: true }, false], [0, { markdownOnly: false }, false],
      [0, { placement: [1] }, false], [0, { findRegex: '/<options-menu>/' }, false],
    ]) {
      const r = { ...native, ...change };
      card.data.extensions.regex_scripts = [r];
      const stage = hooks.beforeRegex(text, { messageId: depth ? 0 : 2 });
      const out = hooks.afterRegex(runDisplayRegex([...list, r], stage, depth));
      check(expected ? hasChoices(out) : out.includes(depth ? 'hm-past' : 'data-hemini-options'),
        '按当前楼层启用的卡片规则决定选项归属 ' + depth + JSON.stringify(change));
      check(JSON.stringify(list) === saved, '渲染后预设规则全部恢复');
    }
    ctx.mainApi = 'openai';
    ctx.extensionSettings.preset_allowed_regex = {openai:['test']};
    ctx.chatCompletionSettings.preset_settings_openai = 'test';
    const avatar = list.find(r => r.id === rxId(25)), cleanup = list.find(r => r.id === rxId(26));
    const speak = '<say 王芳 女/>「到站了。」', tagged = '她回头看了一眼。\n\n' + speak;
    const rule = {...native, findRegex:'/^<say ([^ ]+) 女\\/>/gm', replaceString:'<b data-card="$1">$1：</b>'};
    const paint = (raw, cardRules = [], id = 2) => {
      card.data.extensions.regex_scripts = cardRules;
      const state = JSON.stringify(list);
      const stage = hooks.beforeRegex(raw,{messageId:id});
      const text = hooks.afterRegex(runDisplayRegex([...list, ...cardRules], stage, id ? 0 : 1));
      check(JSON.stringify(list) === state, '渲染结束不改动头像或清理开关');
      return text;
    };
    // MVU 的补标记发生在收件之后。只合并同一显示规则会画两次的相邻标记。
    {
      const a='<StatusPlaceHolderImpl />', b='<StatusPlaceHolderImpl/>', pair=a+'\n\n'+b;
      const draw={...native,findRegex:String.raw`/<StatusPlaceHolderImpl\s*\/>/g`,replaceString:'<div data-card-panel></div>'};
      const body='站台还亮着灯。\n<UpdateVariable>\n<JSONPatch>[{"value":"$1"}]</JSONPatch>\n</UpdateVariable>\n';
      const before=(raw,rules=[draw],meta={})=>{
        card.data.extensions.regex_scripts=rules;
        const shown=hooks.beforeRegex(raw,{messageId:2,...meta});
        hooks.afterRegex(shown);
        return shown;
      };
      for (const [raw,expected] of [[a,a],[b,b],[pair,b],[b+'\r\n '+a,b],[a+a,a],[b+'\n'+b,b],[pair+'\t'+a,b]]) {
        const tail='\n<options>下车</options>\n下一段';
        check(before(body+raw+tail)===body+expected+tail,'状态栏只合并相邻标记，保留变量和后文 '+raw.length);
        check((paint(body+raw,[draw]).match(/data-card-panel/g)||[]).length===1,'状态栏只画一次 '+raw.length);
      }
      for (const gap of ['\n正文\n','<clock>12:00</clock>','<StatusBar>3</StatusBar>','<options>等车</options>','<UpdateVariable>变更</UpdateVariable>']) {
        check(before(a+gap+b)===a+gap+b,'有其他内容隔开的标记保留 '+gap);
      }
      for (const raw of ['~~~html\n'+pair+'\n~~~','<!--'+pair+'-->','<SCRIPT>'+pair+'</SCRIPT>','\x60'+a+b+'\x60','\x60\x60\x60html\n'+pair+'\n\x60\x60\x60','<script>'+pair+'</script>','<template>'+pair+'</template>','<UpdateVariable>'+pair+'</UpdateVariable>','<code>'+pair+'</code>']) {
        check(before(raw+'\n'+pair)===raw+'\n'+b,'保留组件和变量内部的样例 '+raw.slice(0,6));
      }
      for (const rules of [[],[{...draw,disabled:true}],[{...draw,placement:[1]}],[{...draw,markdownOnly:false,promptOnly:true}],
          [{...draw,findRegex:a}],[{...draw,findRegex:b}],[{...draw,findRegex:'/[invalid/g'}]]) {
        check(before(pair,rules)===pair,'不改写未匹配两次的卡片 '+(rules[0]?.findRegex||'空'));
      }
      for(const meta of [{isUser:true},{isSystem:true},{isReasoning:true}]) check(before(pair,[draw],meta)===pair,'保留非助手正文 '+Object.keys(meta)[0]);
      check(before(pair,[{...draw,maxDepth:0}],{messageId:0})===pair && before(pair,[draw],{messageId:0})===b,'旧楼层遵循角色正则的深度');
      check(before(before(pair))===b,'重复渲染不丢状态栏');
    }
    // 卡片重排整楼时会把 summary 误认成正文结尾。验证它完整拿到正文，且只对有效楼层让出排版。
    {
      const slot={...native,findRegex:'/<content>([\\s\\S]*?)(?=<summary|<\\/content>)/gi',replaceString:'<div data-cs-content="1"></div>'};
      const msg='<content>前段\n<mind_veil>站员｜今天是周五。</mind_veil>\n后段</content>';
      const x=paint(msg,[slot]);
      check(x.includes('data-cs-content') && !x.includes('后段') && !x.includes('今天是周五'), '卡片接管整段，正文不会在心声后重复');
      const mixed=paint(msg+'\n<mind_veil>路人｜站外心声</mind_veil>',[slot]);
      check(mixed.includes('站外心声') && mixed.includes('<summary class="hm-vo-sum">') && !mixed.includes('hm-vo-pending'), '保留卡片正文区域以外的心声');
      for(const rules of [[],[{...slot,disabled:true}],[{...slot,minDepth:1}]]){
        const v=paint(msg,rules);
        check(v.includes('今天是周五') && v.includes('后段') && v.includes('hm-vo-veil'), '普通楼层和不生效规则仍保留原心声');
      }
    }
    ctx.chatCompletionSettings.prompt_order[0].order.push({identifier:'addon_speaker_mark',enabled:true});
    for (const disabled of [false,true]) {
      avatar.disabled=disabled;
      const shown=paint(speak,[rule]);
      check(shown==='<b data-card="王芳">王芳：</b>「到站了。」','对白标记先交给卡片，预设头像关闭 '+disabled);
    }
    const marked=paint(tagged);
    check(marked.includes('<span hidden data-hm-speaker="王芳" data-sex="女"></span>「到站了。」') &&
      !marked.includes('<b class="hm-name">'), '关掉预设头像保留明确的说话人，不重复显示姓名');
    check(paint('她说：「到站了。」').indexOf('data-hm-speaker')<0, '不猜代词对应谁');
    check(paint(speak,[{...rule,maxDepth:0}],0).includes('data-hm-speaker="王芳"'), '超过卡片规则深度仍保留说话人信息');
    const tpl='<script>const label="<say 王芳 女/>";</script>';
    check(paint(tpl+'\n'+speak).includes(tpl), '不要把脚本模板变成对白');
    const untouched='<say role="student"/>「看站牌。」';
    check(paint(untouched).includes(untouched),'卡片自定义属性原样交给卡片');
    for (const disabled of [false,true]) {
      avatar.disabled=disabled;
      for (const custom of ['<button title="<say 王芳 女/>">播放</button>', '<say voice="a" emotion="b">台词</say>', '<say role="npc">台词</say>', '<say data-id=88>台词</say>', '<template>'+speak+'</template>', '<pre><code>'+speak+'</code></pre>', '\x60\x60\x60html\n'+speak+'\n\x60\x60\x60'])
        check(paint(custom).includes(custom),'头像开关不改写卡片属性、模板和代码 '+disabled);
    }
    check(paint(tpl+'\n'+speak).includes('data-hm-speaker="王芳"'), '脚本之外的对白仍保留姓名');
    cleanup.disabled=true;
    check(paint(speak).includes(speak),'手动关闭收尾后不再改写');
    cleanup.disabled=false;
    avatar.disabled=false;
    check(paint(speak,[{...rule,disabled:true}]).includes('class="hm-face"'),'未启用卡片规则时头像仍可用');
    check(paint(speak,[{...rule,findRegex:'/<say-other>/' }]).includes('class="hm-face"'),'相似标签不接管头像');
    for(const [tag,content,id] of [['clock','10:20｜明天｜小站｜晴','addon_scene_clock'],['think','测试数据','hemini_slate_cot'],['mind','阿岚｜等','hemini_mind_inline']]){
      ctx.chatCompletionSettings.prompt_order[0].order.push({identifier:id,enabled:true});
      const item={...native,findRegex:'/^<'+tag+'>(.*?)<\\/'+tag+'>$/',replaceString:'<div data-card="1">$1</div>'};
      check(paint('<'+tag+'>'+content+'</'+tag+'>',[item]).includes('<div data-card="1">'+content+'</div>'),'同名的卡片模块优先 '+tag);
    }
  }

  // 让位给卡片自己的标签时，要从 019 里原样抽掉几段；两边写法对不上，卡片的时间栏和心声就会被吃掉
  {
    const line = /const LOOSE = (\{.*\});/.exec(fs.readFileSync(path.join(ROOT, 'src/chat-css.js'), 'utf8'));
    const loose = line && vm.runInNewContext('(' + line[1] + ')'), find = scripts.find(s => s.id === rxId(19)).findRegex;
    check(!!loose && Object.values(loose).flat().length >= 3 && Object.values(loose).flat().every(x => find.includes(x)), '019 与 chat-css.js 里让位用的写法要一致');
  }

  // 12. 显示层 4 处细节（019 保留带属性 mind_veil 隐藏、tidy 开头网页后继续整理、repair 中间小界面不提前闭合 now_plot）
  {
    const badMind = '<mind_veil name="林知夏">秘密内容不应露出</mind_veil>\n正常正文。';
    const outMind = runDisplayRegex(scripts, badMind, 0);
    check(outMind.includes('正常正文。') && !outMind.includes('秘密内容不应露出'),
      '意见#12a：019 只对 clock 放宽，写歪的带属性 <mind_veil> 仍被隐藏不泄密');

    const attrClock = '<clock mode="24h">20:15｜2026年12月25日｜城南茶室｜细雨</clock>\n正文。';
    const rClock = await render(scripts, attrClock, { depth: 0 });
    check(rClock.html.includes('custom-hm-clock') && rClock.html.includes('城南茶室'),
      '意见#12b：016 仍正常渲染带属性 <clock mode="24h">');

    const dispSrc = fs.readFileSync(path.join(ROOT, 'src/display-repair.js'), 'utf8');
    const disp = vm.runInNewContext(dispSrc + '\nHeminiDisplay', { WeakSet, runtimeDisposed: false, W: {}, D: {}, adapter: { getST: () => null }, cleanupFns: [], CORE_SIGNATURE_IDS: [], console });

    const htmlAtHead = '<!DOCTYPE html><html><body>顶部卡片</body></html>\n\n<say name="温岚" gender="女"/>“你好。”';
    const tidiedHead = disp.tidy(htmlAtHead);
    for(const html of ['<say voice="abc" emotion="calm">台词</say>', '<say name="测试" voice="1">台词</say>', '<button title="<say 王芳 女/>">播放</button>', '<pre><code><say 王芳 女/>示例</code></pre>', '<template><say 王芳 女/>示例</template>', '<say data-card="v1" role="npc">示例</say>', '<say class="voice">台词</say>'])
      check(disp.tidy(html)===html,'整理显示时保持卡片自有对白组件不变');
    const customPanel='<think class="gal"><button>选择</button></think>';
    check(disp.tidy(customPanel, key=>key==='think')===customPanel,'卡片的同名组件保留嵌套按钮');
    check(tidiedHead.startsWith('<!DOCTYPE html><html><body>顶部卡片</body></html>') && tidiedHead.includes('<say 温岚 女/>“你好。”'),
      '意见#12c：tidy() 遇到开头裸网页时不放弃整理后面的 <say> 标签');

    const fencedHtml = '```html\n<!DOCTYPE html><html><body>示例</body></html>\n```\n<clock mode="24h">20:15｜周五｜港口｜晴</clock>';
    const tidiedFenced = disp.tidy(fencedHtml);
    check(tidiedFenced.includes('<clock>20:15｜周五｜港口｜晴</clock>') && tidiedFenced.includes('```html'),
      '意见#12d：tidy() 先避开代码围栏再处理裸网页');

    const midWidget = '<now_plot>\n前半段正文。\n<StatusBar>状态小卡片</StatusBar>\n后半段正文仍然在剧情里。';
    const repairedMid = disp.repair(midWidget, true);
    check(repairedMid.endsWith('</now_plot>') && !repairedMid.includes('</now_plot>\n<StatusBar>'),
      '意见#12e：repair() 正文中间夹 <StatusBar> 且后方仍有正文时，绝不提前闭合 </now_plot>');

    const cut = disp.repair('<now_plot>\n正文。\n<UpdateVariable>_.set(\'a\',1);', true);
    check(cut === '<now_plot>\n正文。\n</now_plot>\n<UpdateVariable>_.set(\'a\',1);', '回复被截断时，没写完的变量块留在正文框外面，收尾前的换行不丢');
    const bar = disp.repair('<now_plot>\n正文。\n<StatusBar>体力 80</StatusBar>', true);
    check(bar === '<now_plot>\n正文。\n</now_plot>\n<StatusBar>体力 80</StatusBar>', '末尾的状态栏放在正文框外面');
    const many = '<now_plot>\n' + '<status>体力 80</status>\n'.repeat(300) + '她转过身。', t0 = performance.now();
    disp.repair(many, true);
    check(performance.now() - t0 < 200, '很多小块后面接正文时不能卡住页面');
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ver = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));
  const preset = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', `${ver.name}-${ver.version}.json`), 'utf8'));
  let pass = 0;
  const fails = [];
  await testFormatV2({ preset, check: (ok, msg) => { if (ok) pass++; else fails.push(msg); } });
  console.log(`V2 十二条意见回归测试：通过 ${pass} 项${fails.length ? '，失败：\n- ' + fails.join('\n- ') : '，全部通过'}`);
  process.exit(fails.length ? 1 : 0);
}
