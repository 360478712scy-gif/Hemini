// 隔离语义服务，模拟返回顺序、超时、停用、过期和损坏的回包。测试绝不发出真实请求。
import fs from 'node:fs';
import vm from 'node:vm';

export async function testSemantic(check) {
  const files = ['stamp','context','memory','semantic'].map(f => fs.readFileSync(new URL('../src/' + f + '.js',import.meta.url), 'utf8'));
  const calls = [], storage = new Map();
  const endpoint = (input, path) => ({ on:true, url:'https://test.invalid' + path, model:input, key:'fixture-secret-' + input });
  const embed = endpoint('vectors',''), rank = endpoint('rank','/v2/');
  const user = '码头得到的旧信物还有印象吗？';
  const createPool = n => Array.from({length:n}, (_, i) => {
    const summary = i ? '书架上存着第' + i + '期旧报纸。' : '乌鹊渡换来半块锡制虎符。';
    return { number:i+1, size:summary.length+10, vol:{ summary, from:i*2+1, to:i*2+2 } };
  });
  const pool = createPool(6);
  const stub = (body) => body.input ? {data:body.input.map((s,index) =>
    ({ index, embedding:/码头|虎符|信物|渡口/.test(s) ? [3,4] : [-4,3] })).reverse()} :
    { results:body.documents.map((s,index) => ({index, relevance_score:/虎符|渡船|信物/.test(s) ? 0.95 : 0.01}))
      .sort((a,b) => b.relevance_score - a.relevance_score).slice(0, body.top_n) };
  let respond = stub;
  // 长等待按四十分之一走，记下程序要求等多久来核对，不用真的干等
  const asked = [], slow = (fn, ms, ...rest) => { asked.push(ms); return setTimeout(fn, ms >= 300 ? ms / 40 : ms, ...rest); };
  const W = { AbortController, localStorage: { getItem:k => storage.get(k), setItem:(k,v) => storage.set(k,v) },
    fetch:async (url, opts) => {
      const body = JSON.parse(opts.body);
      calls.push({url,opts,body});
      const result = await respond(body, opts);
      return {ok:!!result, json:async () => result};
    } };
  const { model, context, memory, create } = vm.runInNewContext([...files,
    '({model:createSemanticSearch(),context:AstraContext,memory:HeminiMemory,create:createSemanticSearch})'].join('\n'),
    { W, URL, setTimeout: slow, clearTimeout, clampNum:(x,low,high) => Math.min(high,Math.max(low,x)) });
  const verify = (v,m) => check(!!v,'模型检索：' + m);
  const invalid = async fn => {try { await fn(); return false; } catch { return true; }};
  const search = (data = {}) => model.search({input:user,pool, ...data});
  const recall = (picked,input = user, available = 1024) => memory.recall({ pool, kept:[], count:pool.length },
    {input, ranked:picked, available, existing:new Set(), cfg:{mode:'full',memory:'auto'}});
  verify(await search() === null && !calls.length && !model.state().embed,'未连接时无请求');
  verify(!recall().content,'无相同词的样例不靠字面命中');
  for (const url of ['http://untrusted.test','javascript:alert(1)','https://x.test?key=dummy',
    'https://username:password@x.test','https://x.test#secret','https://x.test/old?token=x']) {
    verify(await invalid(() => model.configure({ embed:{...embed,url} })), '拒绝不合适的地址 ' + url);
  }
  model.configure({embed:{...embed,url:'http://127.0.0.1:3040/v1'}, rank:{url:'not-a-url',on:false}});
  verify(model.editor().embed.url === 'http://127.0.0.1:3040/v1/embeddings','允许本机免 HTTPS，停用项不阻止保存');
  model.configure({embed});
  const initial = await search();
  verify(calls.length === 1 && calls[0].url.endsWith('/v1/embeddings') && calls[0].body.input.length === 7 &&
    calls[0].opts.headers.Authorization === 'Bearer ' + embed.key && calls[0].opts.credentials === 'omit' &&
    calls[0].opts.redirect === 'error' && calls[0].opts.referrerPolicy === 'no-referrer','向量请求带独立凭据、无页面身份，查询与新卷合批');
  verify(initial.stats.used === 1 && initial.picked.get('v/1')?.reason === '语义相近' &&
    recall(initial.picked).content.includes('锡制虎符'),'根据返回编号还原乱序向量，归一化后按意思找回第一卷');
  const hit = await search();
  verify(hit.stats.reused === 6 && calls.at(-1).body.input.length === 1,'命中已有索引后仅发送查询');
  verify(!JSON.stringify([...storage]).includes('fixture-secret') && !JSON.stringify([...storage]).includes('锡制虎符') &&
    !JSON.stringify(hit.stats).includes(user),'存储与诊断不含检索密钥、查询和原文');
  const cold = create();
  verify(!cold.state().embed && !cold.state().rank && !cold.state().size && !cold.editor().embed.key &&
    cold.editor().embed.model === 'vectors','刷新后只带回地址、模型名');
  model.configure({rank,embed});
  const combined = await search();
  verify(combined.stats.ranked === 6 && combined.stats.reused === 6 && combined.picked.get('v/1')?.reason === '模型重排'
    && calls.at(-1).url.endsWith('/v2/rerank') && calls.at(-1).opts.headers.Authorization === 'Bearer ' + rank.key,
    '已建的向量与独立重排连接配合，不重复建索引');
  verify(recall(combined.picked,'第 4 卷',44).stats.recalled[0]?.number === 4, '预算只够一卷时优先玩家点名的旧卷');
  const old = pool[0].vol.summary;
  pool[0].vol.summary = '现已替换成另一页。';
  verify(!recall(combined.picked).content,'卷号不变而正文已变时不沿用旧结果');
  pool[0].vol.summary = old;
  model.configure({rank});
  const before = calls.length;
  const onlyRank = await search({pool:createPool(40),input:'乌鹊渡换来的信物呢？'});
  verify(calls.length === before + 1 && onlyRank.stats.ranked === 16 && onlyRank.picked.has('v/1') && !model.state().size,
    '可单独重排，最多 16 条，优先本地匹配');
  {
    const local = create();
    const bge = {on:true,url:'http://127.0.0.1:17331/v1/rerank',model:'BAAI/bge-reranker-v2-m3'};
    const mixed = createPool(13);
    mixed[2].vol.summary = '下一站。'.repeat(140);
    const input = '码头的旧信物，想看第 3 卷。';
    local.configure({embed,rank:bge});
    await local.build(mixed);
    const result = await local.search({input,pool:mixed});
    const post = calls.at(-1).body.documents;
    verify(result.stats.indexed===13 && result.stats.ranked===2 && post[0]===mixed[0].vol.summary &&
      post.includes(mixed[2].vol.summary),'本机双模型按长度整卷选入，保留语义首选和点名的长卷');
    local.configure({rank:bge});
    verify((await local.search({input,pool:mixed})).stats.ranked===13,'单独重排不缩小候选范围');
    local.configure({embed,rank:{...bge,url:'https://test.invalid/v1/rerank'}});
    await local.build(mixed);
    verify((await local.search({input,pool:mixed})).stats.ranked===13,'远程服务保持原始候选');
    local.configure({embed,rank:bge});
    local.clear();
    const partial = await local.search({input,pool:mixed});
    verify(partial.stats.indexed<13 && partial.stats.ranked===13,'缺少部分向量时保留未索引的候选');
  }
  const packets = [{ schema:1, source:'demo', entries:[
    {id:'open',visible:true,levels:{brief:'渡口信物', full:'长文只在本地做档位选择。'}},
    {id:'closed',visible:false},{id:'hidden',hidden:true},{id:'locked',locked:true},{id:'needs',requires:['key']},
    {id:'later',when:'mentioned'},{id:'macro',levels:{brief:'{{fixture}}'}},{id:'must',required:true},
  ].map(x => ({visible:true,levels:{brief:'不可提交'},...x})) }];
  const noCards = calls.length;
  verify(!await search({pool:[],packets}) && calls.length === noCards,'卡片资料需要另行打开');
  model.configure({rank,cards:true});
  const card = await search({pool:[],packets});
  const sent = calls.at(-1).body.documents;
  verify(sent.length === 1 && sent[0] === '渡口信物' && card.picked.has('c/demo/open/'),'只送当前可见可选短档，不外送必要项、未解锁项、宏或额外长档');
  const plan = context.plan(packets,{ input:user, ranked:card.picked, budget:100 });
  verify(plan.cards.some(x => x.reasons.includes('模型重排')),'卡内可见资料命中后参与原有排布');
  packets[0].entries[0].locked = true;
  verify(!context.plan(packets,{ input:user,ranked:card.picked }).content.includes('渡口'),'返回前状态已变则重新判断可见性');
  model.configure({embed,rank});
  respond = body => body.input ? {data:body.input.map(() => ({index:0,embedding:[1,2]}))} : stub(body);
  const badVec = await search();
  verify(!model.state().size && badVec.stats.embedFailed && badVec.picked.size === 1,'向量下标重复则丢弃当批，仍可重排');
  respond = body => body.input ? stub(body) : {results:[{index:-1,relevance_score:1}]};
  const badRank = await search();
  verify(badRank.stats.rankFailed && badRank.picked.get('v/1')?.reason === '语义相近','重排回包无效仍保留向量结果');
  for (const flat of [0.03,0.99]) {
    respond = body => body.input ? stub(body) : {results:body.documents.map((_,index)=>({ index, relevance_score:flat }))};
    const noDecision = await search();
    verify(noDecision.stats.promoted === 0 && noDecision.picked.size === 1 &&
      noDecision.picked.get('v/1')?.reason === '语义相近','同分重排不丢弃有效向量 ' + flat);
  }
  respond = body => body.input ? stub(body) : {results:[{index:1,relevance_score:.82}]};
  const disagreement = await search();
  verify(disagreement.picked.size === 2 && disagreement.picked.get('v/1')?.reason === '语义相近' &&
    [...disagreement.picked.values()][0].reason === '模型重排','两个模型各有命中，保留不同候选');
  model.configure({embed}); model.clear();
  respond = body => ({data:body.input.map((_,index)=>({index, embedding:[1,0]}))});
  verify(!(await search()).picked.size,'所有向量得分都相同则不推荐旧卷');
  model.clear(); model.configure({embed,rank});
  respond = body => body.input ? {data:body.input.map((t,index) => ({index,
    embedding:/码头|虎符/.test(t) ? [1,0] : /第1期/.test(t) ? [1,.2] : [0,1]}))} : stub(body);
  const agreed = await search();
  verify(agreed.picked.size === 1 && agreed.picked.get('v/1')?.reason === '模型重排','两路第一相同且重排分差明显时不夹带低分旁枝');
  for (const vector of [[0,0], [1,'2'], [1,NaN], [1], [1,Infinity]]) {
    respond = () => ({data:[{index:0,embedding:vector}]});
    verify(await invalid(() => model.test({embed},'embed')),'零向量、非数字或非有限分量均无效');
  }
  model.configure({embed:{...embed,model:'other'}});
  verify(!model.state().size,'更换模型清空旧向量');
  respond = stub;
  const progress = [];
  await model.build(createPool(50),(n,m) => progress.push(n + '/' + m));
  verify(progress.join() === '24/50,48/50,50/50' && model.state().size === 50,'批量建索引和进度');
  const s = calls.length;
  await model.build(createPool(50));
  verify(calls.length === s,'相同内容再次整理无需请求');
  model.clear();
  await model.build(createPool(800));
  verify(model.state().size === 768,'索引数量封顶');
  const capped = calls.length;
  await model.build(createPool(800));
  verify(calls.length === capped,'索引已满时重复建立不会反复替换同一组旧卷');
  model.clear();
  const large = Array(8192).fill(0); large[0] = 1;
  respond = body => ({data:body.input.map((_,index)=>({index,embedding:large}))});
  await model.build(createPool(500));
  const largeCap = calls.length;
  await model.build(createPool(500));
  verify(model.state().size === 384 && calls.length === largeCap,'高维向量触及 12 MiB 限制后不重复整理');
  respond = stub;
  model.clear();
  await search({pool:createPool(40)});
  verify(calls.at(-1).body.input.length === 24,'短卷每轮最多一批');
  model.clear();
  const longPool = createPool(40);
  for (const {vol} of longPool) vol.summary += '一段较长的回忆。'.repeat(55);
  await search({pool:longPool,input:'x'.repeat(1024)});
  verify(calls.at(-1).body.input.length === 6 && calls.at(-1).body.input[0].length === 512, '查询限长，长卷分批补齐');
  const partialIndex = await search({pool:longPool});
  verify(partialIndex.stats.reused === 5 && partialIndex.stats.indexed === 10, '继续对话沿用已完成的向量');
  model.clear();
  let release;
  respond = body => new Promise(resolve => { release = () => resolve(stub(body)); });
  const pending = search();
  model.clear();
  verify(await pending === null && calls.at(-1).opts.signal.aborted, '切换聊天立即放弃未完成的查询');
  release(); await new Promise(r => setTimeout(r,0));
  verify(!model.state().size,'取消后的迟到结果不污染索引');
  const indexing = model.build(pool);
  model.cancel('build');
  verify(await invalid(() => indexing) && !model.state().manual,'可停止正在建立的索引');
  release();
  asked.length = 0; const timed = await search(), wait = Math.max(0, ...asked);
  verify(timed.stats.timeout && wait >= 2000 && wait < 3000 && !timed.picked.size && calls.at(-1).opts.signal.aborted,
    '无响应时到达总时限即返回本地处理');
  const snapshot = JSON.stringify(timed.stats);
  release(); await new Promise(r => setTimeout(r,0));
  verify(!model.state().size && snapshot === JSON.stringify(timed.stats),'超时后的迟到回包不能覆盖诊断和缓存');
  model.configure({embed:{...embed,url:'http://127.0.0.1:17331'}});
  asked.length = 0; const local = await search(), localMs = Math.max(0, ...asked);
  verify(local.stats.timeout && localMs >= 850 && localMs < 1700, '本机检索只等一秒');
  release();
  model.configure({embed,rank});
  respond = body => body.input ? stub(body) : new Promise(resolve=>{release = ()=>resolve(stub(body));});
  const partial = await search();
  verify(partial.stats.timeout && partial.picked.get('v/1')?.reason === '语义相近','重排超时时保留已完成的向量召回');
  release(); await new Promise(r => setTimeout(r,0));
  verify(partial.picked.get('v/1')?.reason === '语义相近','迟到的重排不能改写本轮发送结果');
  console.log('向量与重排模拟，连接组合、权限、乱序、索引、切换与迟到回包，总时限',wait,'ms');
}
