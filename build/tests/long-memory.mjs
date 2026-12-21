// 完整运行构建产物的事件链。场景由 Gemini Carbon 根据独立的虚构素材编写，不使用玩家聊天。
import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
const cases = JSON.parse(readFileSync(new URL('./retrieval-fixtures.json', import.meta.url), 'utf8'));
export async function testLongMemory(h) {
  const { api, ctx, se, oai, check, reset, src, def, run, prepare, fire, answer, history,
    latest, text, sig, state, user, ai, extPrompts, packet, card } = h;
  const saved = [oai.openai_max_context, oai.openai_max_tokens];
  const configure = (max, output) => { oai.openai_max_context = max; oai.openai_max_tokens = output; };
  const archive = () => extPrompts.hemini_memory_summary;
  const withCore = () => {
    const list = def();
    if (archive()) list.splice(1, 0, src('hemini_memory_summary', archive()));
    return list;
  };
  reset(); configure(32000, 4096);
  const vols = Array.from({ length: 160 }, (_, i) => ({ id: 'v' + i, from: i * 6 + 1, to: i * 6 + 6,
    summary: '第' + (i + 1) + '批货物已由车站签收。' + '伙计送来白糖和溪口的报纸，院内散着一地的干草。'.repeat(5) }));
  for (const [i, c] of cases.entries()) {
    vols[i * 13].summary = c.memory;
    vols[i * 13 + 1].summary = c.decoy;
  }
  vols[3].summary = '红绳上的第三颗珠子裂开了。';
  vols[3].pinned = true;
  const store = { version: 1, volumes: vols, ledger: { promises: '今晚一起去收伞', blindspots: '书童尚不知情' } };
  ctx.chat = [ai('开场'), ...Array.from({ length: 1000 }, (_, i) => ({ ...(i % 2 ? ai() : user()), is_system: i < 960 })), user()];
  ctx.chatMetadata = { hemini_summary: store };
  fire('CHAT_CHANGED');
  const plain = se.buildArchiveText(store, ctx.chat.length), before = sig(store);
  check(archive() !== plain && api.getConfig().memory === 'auto' && !api.getConfig().scenes, '默认均衡，关闭旧楼摘录');
  api.setConfig({ memory: 'all' });
  check(archive() === plain, '完整档保留所有分卷');
  api.action('defaults');
  check(api.getConfig().memory === 'auto', '恢复推荐后使用均衡档');
  const base = archive();
  check(base.includes('书童尚不知情') && base.includes('一起去收伞') && base.includes('第三颗珠子') &&
    base.includes('第160批') && base.length < plain.length / 3, '160 卷时账本、固定卷和近卷常驻，避免全文重发');
  let hits = 0, exact = 0, combined = 0;
  for (const [i, c] of cases.entries()) {
    ctx.chat.at(-1).mes = c.query;
    const response = run(withCore()), report = latest();
    const selected = report.memory?.recalled || [];
    combined += base.length + response.messages.filter(m => m.content.startsWith('<archived_volumes>')).reduce((n, m) => n + m.content.length, 0);
    const count = text(response).split(c.answer).length - 1;
    if (count === 1 && selected.some(r => r.number === i * 13 + 1)) hits++;
    if (count === 1 && !cases.some(other => text(response).includes(other.decoy))) exact++;
    check(count === 1 && selected.some(r => r.number === i * 13 + 1) && !sig(state()).includes(c.answer),
      c.anchor + ' 只召回一次，默认诊断不含原句');
    check(base === archive() && report.memory?.used <= report.memory?.budget, '切换话题不重写常驻档案，召回受预算限制');
  }
  check(exact === cases.length, '6 次独立追问不带回同名人物的无关旧事');
  console.log('500 轮模拟存档，档案字符', plain.length, '→ 常驻', base.length, '含召回平均', Math.round(combined / cases.length),
    '关键细节命中', hits, '/', cases.length, '无同名干扰项', exact);
  ctx.chat.at(-1).mes = cases[0].query + '还有' + cases[1].anchor + '呢？';
  run(withCore());
  check([1,14].every(n => latest().memory?.recalled.some(m => m.number === n)), '长短不一的两个追问可同时召回');
  ctx.chat.at(-1).mes = '第 35 楼';
  run(withCore());
  check(latest().memory?.recalled.length === 1 && latest().memory.recalled[0].number === 6, '楼层号和卷号不牵连同号货物');
  ctx.chat.at(-1).mes = '重新看看第 25 卷，先前第 8 楼提过什么？';
  run(withCore());
  check([25,2].every(n => latest().memory?.recalled.some(m => m.number === n && m.reason === '指定楼卷')),
    '按卷号或楼层直接索引');
  ctx.chat.at(-1).mes = cases[0].query;
  const withCard = run(withCore(), { packet: packet([card('同文', { levels: { brief: cases[0].memory } })]) });
  check(text(withCard).split(cases[0].memory).length === 2, '本轮适配资料已有原文，旧卷不重复');
  const changed = withCore(); changed[1].content += '插件后处理';
  check(!text(run(changed)).includes(cases[0].answer), '其他插件改写档案时不追加来源不一致的资料');
  const tiny = run(withCore(), { params: { max_tokens: 32000 } });
  check(latest().memory?.budget === 0 && !text(tiny).includes(cases[0].answer) && text(tiny).includes(cases[0].query), '低预算保留玩家输入和常驻档案');
  api.action('memory','all');
  check(archive() === plain && !latest().preview, '完整档案立即恢复原有顺序');
  api.action('memory','focus');
  check(archive().length < base.length && sig(store) === before, '精简模式不写入原卷或隐藏标志');
  api.action('memory','auto');
  check(archive() === base, '切回均衡模式恢复相同常驻区');
  vols[0].summary = '旧卷已改，渡口的包裹已被领走。';
  se.syncInjection();
  check(!text(run(withCore())).includes(cases[0].answer), '原地编辑旧卷后不借用旧索引');
  reset();
  check(!archive() && !latest(), '换聊天后撤下常驻与召回');
  configure(2000000, 65535);
  const filler = Array.from({length: 24}, (_, j) => '廊下第' + (j + 1) + '盏灯笼还在雨里轻轻晃动，青砖上留了一圈浅浅的水印。');
  const list = [src('newMainChat', '开场'), history(0, '不压缩开场白')];
  for (let i = 0; i < 500; ++i) {
    const lines = filler.slice();
    if (i === 6) lines[12] = cases[0].memory;
    list.push(history(i * 2 + 1, '第' + i + '次问起城里近况。', 'user'), history(i * 2 + 2, lines.join('') + '末尾' + i + '。'));
  }
  const original = sig(list);
  ctx.chat[1].mes = cases[0].query;
  list.push(history(1001, cases[0].query, 'user'));
  ctx.chat.unshift(ai('开场'));
  api.setConfig({ memory: 'auto' });
  const raw = prepare(list);
  check(raw.send().messages === raw.before && !latest().scenes, '单独开启分层仍原样保留旧楼');
  api.setConfig({ scenes: true });
  const long = prepare(list), t0 = performance.now(), reduced = long.send(), ms = performance.now() - t0;
  const report = latest(), scenes = report.scenes;
  check(scenes?.reduced > 400 && scenes.saved > 100000, '明确开启旧楼摘录时按静态顺序提取原句');
  check(reduced.messages.length === long.before.length && reduced.messages.every((m,i) =>
    (i < 2 || m.role === 'user' || i > list.length - 17) ? m === long.before[i] : true) &&
    sig(list.slice(0,-1)) === original, '用户、开场白和最后 8 轮不改，完整聊天未动');
  console.log('500 轮未归档，抽取原句', scenes?.reduced, '条，估算节省', scenes?.saved, '本地处理', ms.toFixed(2), 'ms');
  const next = prepare(list), t1 = performance.now(), repeated = next.send(), elapsed = performance.now() - t1;
  check(text(repeated) === text(reduced), '重复对话复用分句结果，排序与首次处理一致');
  console.log('重复 500 轮发包，本地处理', elapsed.toFixed(2), 'ms');
  const changedTopic = list.slice(0,-1).concat(history(1001, '我打开旁边的箱子。', 'user'));
  check(sig(run(changedTopic).messages.slice(0,-1)) === sig(reduced.messages.slice(0,-1)), '换话题不改写旧楼前缀');
  const extensions = ctx.extensionSettings;
  ctx.extensionSettings = { ...extensions, disabledExtensions:['regex'] };
  const originalOnly = prepare(list);
  check(originalOnly.send().messages === originalOnly.before && !latest().scenes, '酒馆关闭正则时也关闭长聊旧消息摘录，符合原文保留说明');
  ctx.extensionSettings = extensions;
  api.action('memory', 'all');
  const unfiltered = prepare(list);
  check(unfiltered.send().messages === unfiltered.before, '关闭分层立即原样发送');
  api.action('memory', 'auto');
  for (const [label, opts] of [['助手注入',{entries:[{position:4,role:2}]}],['状态卡',{packet:packet([],{stateful:true})}],['续写',{type:'continue'}]]) {
    const item = prepare(list, opts);
    check(item.send().messages === item.before, label + ' 不生成有歧义的场记');
  }
  reset();
  configure(...saved);
}
