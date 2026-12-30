// 人物头像、思维链进度、角色卡自带美化的检查：先 node build.mjs，再 node tests/faces.mjs
import fs from 'node:fs'; import vm from 'node:vm';
import { render, runDisplayRegex, runPromptRegex } from './pipeline.mjs';
const preset = JSON.parse(fs.readFileSync(new URL('../dist/' + JSON.parse(fs.readFileSync(new URL('../dist/manifest.json', import.meta.url), 'utf8')).file, import.meta.url), 'utf8')), rx = preset.extensions.regex_scripts, src = f => fs.readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');
let good = 0; const bad = [], ok = (v, m, more = '') => { if (v) good++; else bad.push(m + (more ? '　' + String(more).slice(0, 160) : '')); };
const show = (t, list = rx) => runDisplayRegex(list, t).replace(/<div hidden><style>[\s\S]*?<\/style><\/div>\n?/g, ''), face = t => [...show(t).matchAll(/<span class="hm-face" data-who="([^"]*)" data-sex="([^"]*)"><\/span><b class="hm-name">([^<]*)<\/b>([^\n]*)/g)].map(m => [m[1], m[2], m[4]]);

// ── 标记 ── 写法有点出入也要认
for (const [t, who, sex, rest] of [
  ['<say 温岚 女/>“喝吧。”她把杯子推过来。', '温岚', '女', '“喝吧。”她把杯子推过来。'], ['<say 温岚 女>“喝吧。”', '温岚', '女', '“喝吧。”'], ['<say 温岚 女 />“喝吧。”', '温岚', '女', '“喝吧。”'], ['<say 温岚|女/>“喝吧。”', '温岚', '女', '“喝吧。”'], ['<say 温岚｜女性/>“喝吧。”', '温岚', '女性', '“喝吧。”'],
  ['<say 温岚/>“喝吧。”', '温岚', '', '“喝吧。”'], ['<say Alice Smith 女/>“Hi.”', 'Alice Smith', '女', '“Hi.”'], ['<say 艾琳·冯 女/>“喝吧。”</say>', '艾琳·冯', '女', '“喝吧。”'], ['  <say 广播 其他/>“报船号。”', '广播', '其他', '“报船号。”'], ['<say 温岚 女/>\n“喝吧。”', '温岚', '女', '“喝吧。”'], ['<say 温岚 女/>她推过杯子：“喝吧。”', '温岚', '女', '她推过杯子：“喝吧。”'],
]) { const f = face(t)[0]; ok(f && f[0] === who && f[1] === sex && f[2] === rest, '标记没认出来：' + t, JSON.stringify(f)); }
{ const f = face('<say 温岚 女/>“一。”\n<say 老秤 男/>“二。”\n\n他走了。\n<say 温岚 女/>“三。”'); ok(f.length === 3 && f[1][0] === '老秤', '挨着的几行要各认各的', JSON.stringify(f)); }
{ const t = show('她笑了笑，<say 温岚 女/>“好。”说完就走。</say>'); ok(!/say/.test(t) && t.includes('她笑了笑，“好。”说完就走。'), '段中间的标记只去掉标记', t); }
for (const t of ['正文写到一半。\n\n<s', '正文写到一半。\n\n<say', '正文写到一半。\n\n<say 温', '正文写到一半。\n\n<say 温岚 女/']) ok(show(t).trim() === '正文写到一半。', '写到一半的标记不能露出来：' + JSON.stringify(t.slice(-8)), show(t));
{ const out = await render(rx, '<say 温岚 女/>“喝吧。”她把杯子推过来，*很轻*。\n\n下一段。'); const html = typeof out === 'string' ? out : out.html ?? JSON.stringify(out); ok(/<p><span class="custom-hm-face" data-who="温岚" data-sex="女"><\/span><b class="custom-hm-name">温岚<\/b><q>“喝吧。”<\/q>她把杯子推过来，<em>很轻<\/em>。<\/p>/.test(html), '头像和正文要在同一段里，引号和动作照常排', html.slice(-400)); }
{ const off = rx.map(r => ({ ...r, disabled: r.id.endsWith('025') ? true : r.id.endsWith('027') ? false : r.disabled })), t = '<say 温岚 女/>“喝吧。”'; ok(show(t, off).trim() === '“喝吧。”', '关掉头像后，旧楼层只剩正文'); ok(runPromptRegex(off, t).trim() === '“喝吧。”', '关掉头像后，旧标记不发给模型'); ok(runPromptRegex(rx, t) === t, '开着头像时，标记照发，模型好接着标'); }

// ── 思维链进度 ──
{ const live = t => /hm-slate-live" data-n="([^"]*)"/.exec(show(t))?.[1]; ok(live('<think>') === '', '刚开始想，一节都不亮'); ok(live('<think>\n【局势】夜里。\n【因果】因为') === '局势因果', '想到第二栏', live('<think>\n【局势】夜里。\n【因果】因为')); ok(live('<think>\n【局势】a\n【因果】b\n【黑箱】c\n【活人】d\n【镜头】e') === '局势因果黑箱活人镜头', '五栏都想到了'); }

// ── 角色卡自带美化 ──
const heminiCardCheck = vm.runInNewContext(src('compat.js').split('const heminiCompat = ')[0] + '\nheminiCardCheck'), R = (findRegex, replaceString, more = {}) => ({ scriptName: '测', findRegex, replaceString, placement: [2], markdownOnly: true, disabled: false, ...more });
const hits = (card, opt) => Object.entries(heminiCardCheck(card, opt)).filter(([, v]) => v.length).map(([k]) => k).join(), byRx = (...r) => hits({ extensions: { regex_scripts: r } });
for (const [want, name, got] of [
  ['body', '给对白上色', byRx(R('/“([^”]+)”/g', '<span style="color:red">“$1”</span>'))], ['body', '直角引号', byRx(R('/「(.*?)」/g', '<span class="d">「$1」</span>'))], ['body', '英文引号', byRx(R('/"([^"]+)"/g', '<font color="red">"$1"</font>'))], ['body', '转义写法', byRx(R('/\\u201c([^\\u201d]*)\\u201d/g', '<b class="x">$&</b>'))],
  ['body', '整段包起来', byRx(R('/<content>([\\s\\S]*?)<\\/content>/g', '<div class="book">$1</div>'))], ['body', '整楼包起来', byRx(R('/^([\\s\\S]*)$/', '<div class="paper">$1</div>'))], ['body', '样式表改正文', byRx(R('/<fx>/', '<style>.mes_text { color: red }</style>'))], ['body', '自带气泡', byRx(R('/\\[(.+?)\\|(.+?)\\]/g', '<div class="bubble"><img src="$1.png">$2</div>'))],
  ['options', '选项按钮', byRx(R('/<choices>([\\s\\S]*?)<\\/choices>/g', '```html\n<body>$1</body>\n```'))], ['options', '中文选项标签', byRx(R('/<选项>([\\s\\S]*?)<\\/选项>/g', '<div>$1</div>'))], ['clock', '自带时间栏', byRx(R('/<time>(.*?)<\\/time>/g', '<div class="t">$1</div>'))], ['clock', '时间地点两样', byRx(R('/时间：(.*)\\n地点：(.*)/g', '<div>$1 $2</div>'))], ['', '思考折叠只影响显示', byRx(R('/<thinking>([\\s\\S]*?)<\\/thinking>/g', '<details><summary>思考</summary>$1</details>'))], ['mind', '自带心声', byRx(R('/<内心>(.*?)<\\/内心>/g', '<div class="m">$1</div>'))],
  // 不该误报的
  ['', '状态栏', byRx(R('/<StatusBlock>([\\s\\S]*?)<\\/StatusBlock>/g', '<div class="status">$1</div>'))], ['', '状态栏里有时间地点', byRx(R('/<status>时间：(.*?)地点：(.*?)<\\/status>/g', '<div>$1$2</div>'))], ['', '变量更新隐藏', byRx(R('/<UpdateVariable>[\\s\\S]*?<\\/UpdateVariable>/g', ''))], ['', '隐藏思考', byRx(R('/<think>[\\s\\S]*?<\\/think>/g', ''))], ['', '立绘插图', byRx(R('/\\[img:(.+?)\\]/g', '<img src="https://x.invalid/$1.png">'))], ['', '停用的', byRx(R('/“([^”]+)”/g', '<i>$1</i>', { disabled: true }))], ['', '只改发给模型的', byRx(R('/“([^”]+)”/g', '<i>$1</i>', { markdownOnly: false, promptOnly: true }))], ['', '只作用在玩家消息', byRx(R('/“([^”]+)”/g', '<i>$1</i>', { placement: [1] }))], ['', '改错别字', byRx(R('/“(的|地)”/g', '“得”'))], ['', '属性里的引号', byRx(R('/<item name="([^"]+)">/g', '<div>$1</div>'))],
  ['', '没获准运行的正则', hits({ extensions: { regex_scripts: [R('/“([^”]+)”/g', '<b>$1</b>')] } }, { regex: false })], ['', '空卡', hits({})], ['', '普通设定', hits({ character_book: { entries: [{ content: '温岚，女，二十八岁。她每天晚上都会在值班日志上写下时间和天气。', enabled: true }] } })],
  ['options', '世界书要求输出选项', hits({ character_book: { entries: [{ comment: '格式', content: '每次回复末尾必须给出 3 个行动选项。', enabled: true }] } })], ['options', '世界书写了选项标签', hits({ character_book: { entries: [{ content: '输出格式：\n<choices>\n1. …\n</choices>', enabled: true }] } })], ['clock', '世界书要求开头写时间地点', hits({ character_book: { entries: [{ content: '每次回复开头输出：【时间】【地点】【天气】', enabled: true }] } })], ['', '状态栏里的时间地点不算', hits({ character_book: { entries: [{ content: '每次回复末尾输出：\n<StatusBlock>时间：…\n地点：…</StatusBlock>', enabled: true }] } })], ['slate', '自带思考格式', hits({ character_book: { entries: [{ content: '回复前必须输出 <thinking>先想清楚</thinking>', enabled: true }] } })], ['body', '对白有固定格式', hits({ character_book: { entries: [{ content: '对话格式：[角色名|表情|台词]', enabled: true }] } })], ['body', '花括号对白格式', hits({ character_book: { entries: [{ content: '每轮输出格式：{角色名}「台词」', enabled: true }] } })], ['', '普通花括号说明不算对白格式', hits({ character_book: { entries: [{ content: '每轮输出格式：{时间}与{地点}', enabled: true }] } })], ['', '停用的条目', hits({ character_book: { entries: [{ content: '每次回复末尾必须给出 3 个行动选项。', enabled: false }] } })],
  ['body', '脚本改正文', hits({ extensions: { tavern_helper: { scripts: [{ type: 'script', enabled: true, name: 's', content: "$('head').append('<style>.mes_text p { color: red; }</style>')" }] } } })], ['', '脚本只读正文', hits({ extensions: { tavern_helper: { scripts: [{ type: 'script', enabled: true, name: 's', content: "const t = $('.mes_text').last().text();" }] } } })],
]) ok(got === want, (want ? '该认出来：' : '误报：') + name, '得到 ' + (got || '无'));

// 旧卡兼容记录：只解除旧版因显示规则暂停的五栏。手选关闭、其他功能、其他预设和缺少证据的卡保持原样。
{
  const script = src('compat.js').split('heminiCompat.start();')[0].replace('return { start, touched,','return { visit, start, touched,') + '\nheminiCompat';
  const create = ({ on=false, held=true, rule=false, chosen=false, book=true, fail=false }={}) => {
    const key='demo.png', id='hemini_slate_cot', mind='hemini_mind_veil';
    const env={isHemini:true,canWritePrompts:true,prompts:{[id]:on,[mind]:false},regexes:{}};
    const rec={off:['slate','mind'],asked:['slate','mind'],slateChosen:chosen};
    const store={cards:{[key]:rec},held:{other:{key,prompts:{[id]:true},rx:{}},a:{key,prompts:{[mind]:true,...(held?{[id]:true}:{})},rx:{}}}};
    const card={avatar:key,data:{extensions:{world:'demo',regex_scripts:[R('/<thinking>(.*)<\\/thinking>/g','<details>$1</details>')]}}};
    const ctx={characters:[card],characterId:0,chatCompletionSettings:{preset_settings_openai:'a'},
      extensionSettings:{hemini_compat:store,character_allowed_regex:[key]},
      loadWorldInfo:async()=>book?{entries:rule?[{content:'每轮输出 <thinking>卡片格式</thinking>'}]:[]}:null};
    const writes=[];
    const adapter={getST:()=>ctx,load:async()=>env,save:async (_,patch)=>{if(fail)throw Error('写入失败');writes.push(patch);Object.assign(env.prompts,patch);}};
    const api=vm.runInNewContext(script,{adapter,runtimeDisposed:false,rxOf:x=>x,W:{clearInterval(){},setInterval(){}}});
    return {api,rec,store,env,id,mind,writes,ctx};
  };
  const a=create(); await a.api.visit(); await a.api.visit();
  ok(a.env.prompts[a.id] && a.writes.length===1 && Object.keys(a.writes[0]).length===1 && !a.rec.off.includes('slate'),'同卡热更新只恢复一次五栏');
  ok(a.rec.off.join()==='mind' && a.store.held.a.prompts[a.mind] && !a.env.prompts[a.mind] && a.store.held.other.prompts[a.id],'不影响其他兼容项和已有预设');
  ok(a.api.mask({prompts:{[a.id]:true},regexes:{}}).prompts[a.id],'套用方案不再误关');
  const off=create({held:false}); await off.api.visit();
  ok(!off.env.prompts[off.id] && !off.writes.length,'玩家原来关闭不强开');
  for(const params of [{rule:true},{chosen:true},{book:false}]){
    const b=create(params);await b.api.visit();
    ok(!b.env.prompts[b.id] && !b.writes.length && b.rec.off.includes('slate'),'真实条目、明确选择、世界书未载入不擅自恢复 '+JSON.stringify(params));
  }
  const failed=create({fail:true}); await failed.api.visit().catch(()=>{});
  ok(failed.store.held.a.prompts[failed.id] && failed.rec.off.includes('slate'),'恢复未保存时保留旧记录');
  const switched=create();switched.ctx.loadWorldInfo=async()=>{switched.ctx.characterId=1;return {entries:[]}};
  await switched.api.visit();ok(!switched.writes.length && switched.rec.off.includes('slate'),'等待世界书时换卡不串写');
  const back=create({on:true,held:false});delete back.store.held.a;await back.api.visit();
  ok(back.env.prompts[back.id] && back.writes.length===0,'再次进卡不会先关再开');
}

// ── 没有标记的旧楼层 ── 宁可不挂，不能挂错。竖线隔开的都算对，空的是不挂
const heminiSpeakers = vm.runInNewContext(src('cast.js').split('const heminiCast = ')[0] + '\nheminiSpeakers'), CAST = { 温岚: '女', 沈冰凝: '女', 阿满: '男', 老秤: '男', 林舟: '男' }, cut = s => s.split(/(“[^”]*”)/).filter(Boolean).map(x => x[0] === '“' ? { q: x } : { t: x });
const speak = (...l) => heminiSpeakers(l.map(cut), { names: Object.keys(CAST), me: '林舟', main: '温岚', sexOf: n => CAST[n] || '' });
for (const [t, want] of [
['“去找老秤，他知道。”温岚说。', '温岚'], ['温岚推过杯子：“喝吧。”', '温岚'], ['温岚听见老秤说：“走。”', '老秤|'], ['你朝温岚喊道：“接着！”', '林舟|'], ['他冲温岚喊：“快走！”', '|'], ['那人对老秤说：“船号报一下。”', '|'], ['温岚身后的老秤说：“别动。”', '老秤|'], ['温岚的手机响了，“喂？”', '|温岚'], ['温岚愣住了。门外有人喊：“开门！”', '|'], ['检查员问温岚：“船号？”', '|'], ['老人看着阿满，说：“你还小。”', '|'], ['“那是温岚的船？”检查员问。', '|'], ['“我来。”阿满没说话，老秤先站了起来。', '|老秤|阿满'], ['收音机里播着“今夜有雾”，温岚关掉了它。', '|'], ['舱壁上写着“禁止吸烟”。', '|'], ['温岚想起那句“潮水不等人”。', '|'], ['告示写着：“温岚，速归。”', '|'], ['“你说呢？”她问阿满。', '|沈冰凝|温岚'], ['阿满和老秤异口同声：“不行！”', '|阿满|老秤'], ['“……”温岚摇头，“不行。”', '温岚'], ['所谓“自己人”，老秤从来不信。', '|'], ['老秤管这叫“拧发条”。', '|'],
  ['温岚的声音从舱口落下来，很轻，“都别嚷。”', '温岚|'], ['老秤看着温岚：“走吧。”', '老秤|'], ['“走。”老秤说。', '老秤'], ['我压低声音说：“别出声。”', '林舟'], ['温岚叫住阿满：“回来！”', '温岚|'], ['“好。”温岚的手停在半空。', '|温岚'],
]) { const got = speak(t)[0]; ok(want.split('|').includes(got), '挂错人：' + t, '得到 ' + (got || '不挂')); }
{ const r = speak('温岚把灯芯拨亮了一些。', '“喝吧。”她把杯子推过来。', '老秤靠着缆桩。', '他说：“走。”'); ok(r[1] === '温岚' && r[3] === '老秤', '“她、他”跟着上一段走', r.join('/')); }

// 名称归组只作用于头像。别名可拆，手动指定优先，不根据相似度合并不同人物。
{
  const {key,group,profile}=vm.runInNewContext(src('cast.js').split('const heminiCast = ')[0] +
    '\n({key:heminiCastKey,group:heminiCastGroups,profile:heminiCastProfile})');
  for (const [a,b] of [['林 晚','林晚'],[' 林　晚（女）','林晚'],['AlicE Smith','Ａｌｉｃｅ  Smith'],['艾琳・冯','艾琳 · 冯'],['大\u200b乔','大乔']]) ok(key(a)===key(b),'同一名字不同写法 '+a);
  for (const [a,b] of [['林晚','苏晚'],['李青','李清'],['王先生','王老师'],['小舟','舟'],['Ann A','Anna']]) ok(key(a)!==key(b),'不同名字分开 '+a);
  const names=['林晚','林 晚','阿晚','苏晚','小满'], links=[['阿晚','林晚']];
  const base=group(names,links);
  ok(base.groups.size===3 && base.groups.get('林晚').size===3,'格式和资料别名共用');
  ok(group(names,[...links,['阿晚','苏晚']]).groups.size===4,'多人共用称呼不误合并');
  ok(group(names,links,[],['阿晚']).groups.size===4,'另一人本名优先于昵称');
  ok(group(names,links,[['阿晚','阿晚']]).groups.size===4,'手动拆开自动别名');
  const merged=group(names,links,[['林晚','小满']]);
  ok(merged.groups.size===2 && merged.groups.get('小满').size===4,'合并带上原有别名');
  ok(group(names,links,[['林晚','小满'],['小满','苏晚']]).groups.size===1,'连续合并');
  ok(group(names,links,[['小满','小满'],['林晚','小满']]).groups.get('小满').has('阿晚'),'拆分后带回从属别名');
  ok(group([...names].reverse(),[],[['林晚','小满']]).roots.get('林 晚')==='小满','换候选后姓名顺序不影响用户选择');
  ok(group(names,links).groups.size===3,'切卡不共用映射');
  const p=profile('姓名：陆知夏\n昵称：阿夏、夏夏\n性别：女',['陆知夏','夏夏','知夏','图书馆','苏晚']);
  ok(p.name==='陆知夏' && p.aliases.join(',')==='阿夏,夏夏,知夏','区分姓名和触发词');
  ok(profile('性别：女，身份：教师',['林晓星','晓星'],'林晓星').aliases.includes('晓星'),'世界书人物标题');
  ok(profile('姓名: 林晚\n姓名: 苏晚\n昵称: 小晚',[]).aliases.length===0,'多人同条目不猜昵称归属');
  ok(profile('{"name":"Lily","aliases":["Lil","Lila"]}',[]).aliases.join(',')==='Lil,Lila','结构化别名');
  ok(profile('这里有她以前的房间。',['公寓','家具']).name==='','普通世界书关键词不进名单');
  ok(group(['__proto__','constructor'],[]).groups.size===2,'特殊字符串也作为普通名字');
}

console.log(bad.length ? '没过 ' + bad.length + ' 项：\n- ' + bad.join('\n- ') : '人物头像、思维链进度、自带美化检查：通过 ' + good + ' 项'); process.exit(bad.length ? 1 : 0);
