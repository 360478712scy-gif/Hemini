// 静默重试与报错日志。用真实的数据流和假接口，不连任何模型。回包均为合成内容。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = name => fs.readFileSync(new URL('../src/' + name, import.meta.url), 'utf8');
const source = ['stamp.js', 'response.js', 'reply-guard.js', 'error-log.js'].map(read).join('\n') +
  '\n({ heminiGuard, heminiErrorLog, heminiWire, HeminiResponse })';
const URL_GEN = '/api/backends/chat-completions/generate';
const enc = new TextEncoder(), wait = ms => new Promise(r => setTimeout(r, ms));
const story = '她推开门，把刚买的花递给他。“外面下雨了。”'.repeat(12);
const no = '抱歉，我无法继续生成这段内容。';

const sse = (...rows) => rows.map(x => 'data: ' + (typeof x === 'string' ? x : JSON.stringify(x)) + '\n\n').join('');
const say = (text, end = 'stop', size = 3) => sse(...text.match(new RegExp('[\\s\\S]{1,' + size + '}', 'gu')).map(content => ({ model: 'fixture', choices: [{ index: 0, delta: { content } }] })),
  ...(end ? [{ choices: [{ index: 0, delta: {}, finish_reason: end }], usage: { prompt_tokens: 100, completion_tokens: 9 } }, '[DONE]'] : []));
// 将独立插件的参数分成小片段，验证酒馆仍能收到每一帧。
const tool = text => { const args = JSON.stringify({city:text}); return sse({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'a', function: { name: 'weather', arguments: '' } }] } }] },
  ...args.match(/[\s\S]{1,5}/gu).map(x => ({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: x } }] } }] })), { choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }, '[DONE]'); };
function stream(raw, { chunk = 40, gap = 0, fail = false, signal, fed } = {}) {
  const bytes = enc.encode(raw); let at = 0;
  return new Response(new ReadableStream({
    start(c) { signal?.addEventListener('abort', () => { try { c.error(new DOMException('aborted', 'AbortError')); } catch { } }); },
    async pull(c) { if (fed) fed.n++; if (gap) await wait(gap); if (at >= bytes.length) { fail ? c.error(new TypeError('network error')) : c.close(); return; } c.enqueue(bytes.slice(at, at += chunk)); },
  }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

export function world(replies, { clock = setTimeout } = {}) {
  const store = new Map(), sent = [], cleanup = [], listeners = new Map();
  const nodes = { toast: null };
  const W = { Function, Response, TransformStream, AbortController, DOMException, Blob, URL, navigator: { userAgent: '测试', language: 'zh-CN' }, innerWidth: 390, innerHeight: 844,
    localforage: { createInstance: () => ({ async getItem(k) { return store.has(k) ? structuredClone(store.get(k)) : null; }, async setItem(k, v) { store.set(k, structuredClone(v)); }, async removeItem(k) { store.delete(k); } }) },
    fetch: async (url, init) => {
      const next = replies[Math.min(sent.length, replies.length - 1)];
      sent.push({ url, init });
      if (next instanceof Error) throw next;
      return typeof next === 'function' ? next(init) : next;
    } };
  const chat = [{ mes: '开场' }, { is_user: true, mes: '继续' }];
  const ctx = { chat, chatId: 'a', chatCompletionSettings: { proxy_password: 'proxy-secret-9999', openai_max_context: 100000, openai_max_tokens: 8192, prompts: [], prompt_order: [] }, extensionSettings: { regex: [] }, characters: [],
    eventTypes: { GENERATION_STARTED: 'gs', GENERATION_STOPPED: 'gx', GENERATION_ENDED: 'ge' }, eventSource: { on: (k, f) => listeners.set(k, [...listeners.get(k) || [], f]), off() { } } };
  const D = { body: null, getElementById: () => null, querySelectorAll: () => [], addEventListener() { }, removeEventListener() { } };
  const box = vm.createContext({ W, D, SCRIPT_W: {}, adapter: { getST: () => ctx }, cleanupFns: cleanup, runtimeDisposed: false, notifyPanelRefresh() { }, PRESET_VER: '测试版', PANEL_VER: '0',
    protocolEngine: { getConfig: () => ({ mode: 'full' }) }, summaryEngine: { readCfg: () => ({ autoEnabled: false }) },
    heminiCare: { reason: () => 'service' }, CARE_TEXT: { fail: {} },
    setTimeout: clock, clearTimeout, TextDecoder, TextEncoder, URL, Uint8Array, console, structuredClone });
  const api = vm.runInContext(source, box);
  let on = true;
  const turn = (type = 'normal') => {
    for (const f of listeners.get('gs') || []) f(type, {}, false);
    const t = { scope: { chat }, floor: 1, type, at: Date.now(), report: { channel: { path: 'direct' }, notes: [] }, result: { ended: false } };
    t.guarded = api.heminiGuard.expect(t, { enabled: () => on, refresh() { }, usage: x => x?.usage });
    return t;
  };
  const body = (extra = {}) => JSON.stringify({ type: 'normal', stream: true, model: 'fixture', chat_completion_source: 'custom', custom_url: 'https://user:pass@relay.example/v1?key=abcdef123',
    custom_include_headers: 'Authorization: Bearer hidden-token-12345', proxy_password: 'proxy-secret-9999', messages: [{ role: 'system', content: '设定' }, { role: 'user', content: '继续' }], ...extra });
  return { W, api, turn, body, sent, store, cleanup, ctx, off: () => { on = false; }, fire: (k, ...a) => { for (const f of listeners.get(k) || []) f(...a); } };
}
const text = raw => raw.split('\n\n').map(x => x.replace(/^data: /, '')).filter(x => x && x !== '[DONE]').map(x => JSON.parse(x)).map(j => j.choices?.[0]?.delta?.content ?? j.choices?.[0]?.delta?.tool_calls?.map(c => c.function.arguments).join('') ?? '').join('');

let count = 0;
const ok = (value, name) => { assert(value, name); count++; };
const same = (a, b, name) => { assert.deepEqual(typeof a === 'object' ? JSON.parse(JSON.stringify(a)) : a, b, name); count++; };
// 等待缩短成千分之一，超时逻辑照常走。
const quick = (fn, ms, ...a) => setTimeout(fn, ms / 1000, ...a);

const jobs = [];
const test = (name, fn) => jobs.push([name, fn]);

test('普通回复和卡片前导块原样交付，首次空回不补发', async () => {
  for (const streaming of [true,false]) {
    const reply = (content,end='stop') => () => streaming ? stream(say(content,end,34),{chunk:310}) :
      Response.json({choices:[{message:{content},finish_reason:end}]});
    const run = async (queue, enabled, expected = {}) => {
      const w = world(queue,{clock:quick});
      if (!enabled) w.off();
      const t = w.turn();
      t.expected = expected;
      const body = w.body({stream:streaming});
      const res = await w.W.fetch(URL_GEN,{body});
      const raw = await res.text();
      same(w.sent[0].init.body,body,'不向正文请求中追加字段');
      return {count:w.sent.length,raw,report:t.report};
    };
    const note='<think>【局势】测试记录</think>';
    const rows='【局势】晨\n【因果】晚点\n【黑箱】站台\n【活人】乘客\n【镜头】车窗';
    const rrSlate=world([]).api.HeminiResponse;
    for(let i=1;i<=rows.length;i++)
      ok(rrSlate.emptyBody(rows.slice(0,i),true,null,true),'裸提要跨帧时继续等正文');
    // 卡片原有的前导块仍能识别，不额外发起补试。
    const prefix='<进场记录>已到站</进场记录>';
    const emptyRule={markdownOnly:true,promptOnly:true,placement:[2],replaceString:'',
      findRegex:String.raw`/<(?:进场记录|站内提示)>[\s\S]*?(?:<\/(?:进场记录|站内提示)>|(?=^[ \t]*<(?:game|content)>)|(?![\s\S]))/gim`};
    const slot={markdownOnly:true,placement:[2],findRegex:'/<content>/i',replaceString:'<div data-cs-content="1"></div>'};
    const c={characterId:0,characters:[{avatar:'a',data:{extensions:{regex_scripts:[slot,emptyRule]}}}],extensionSettings:{character_allowed_regex:['a']}};
    const rr=world([]).api.HeminiResponse;
    const leads=rr.cardLead(c);
    ok(leads?.includes('<进场记录>'),'从已启用的卡片规则识别隐藏前置块');
    for (let i=1;i<=prefix.length;i++) ok(rr.emptyBody(prefix.slice(0,i),true,leads),'前置块任意分帧都不算正文');
    for (const off of [{disabled:true},{minDepth:1},{markdownOnly:false},{promptOnly:false},{placement:[1]},{replaceString:'保留'}]) {
      c.characters[0].data.extensions.regex_scripts=[slot,{...emptyRule,...off}];
      ok(!rr.cardLead(c),'未同时隐藏的内容不由预设处理');
    }
    for (const enabled of [true,false]) {
      const empty = () => streaming ? stream(sse({choices:[{delta:{},finish_reason:'stop'}]},'[DONE]')) :
        Response.json({choices:[{message:{content:''},finish_reason:'stop'}]});
      const first = await run([empty,reply('多余请求')],enabled);
      same(first.count,1,'空回复交还酒馆');
      for (const piece of ['嗯','首份正常回复'.padEnd(11556,'甲'),'抱歉，我来晚了。'+story,
          note,rows,rows+'\n嗯',prefix,note+prefix,rows+'\n<UpdateVariable>保留</UpdateVariable>',
          note+story,'<game>列车已到站。</game>','<UpdateVariable>状态</UpdateVariable>',
          '<options>等车</options>','<canvas></canvas>','<img src="a">',prefix+'<content>到站。</content>']) {
        for (const end of ['stop','end_turn']) {
          const saved = await run([reply(piece,end),reply('多余请求')],enabled,{cardLead:leads,slate:true});
          same(saved.count,1,'正常回复只请求一次');
          same(streaming?text(saved.raw):JSON.parse(saved.raw).choices[0].message.content,piece,'原文逐字保留');
          ok(!saved.report.retry && !saved.report.attempts,'正常交付不计重试');
          if (streaming) same((saved.raw.match(/\[DONE\]/g)||[]).length,1,'只交付一个终止帧');
        }
      }
      const declined=await run([reply(no),reply(story)],enabled);
      same(declined.count,enabled?2:1,'普通文字重试服从开关');
      same(streaming?text(declined.raw):JSON.parse(declined.raw).choices[0].message.content,enabled?story:no,'仅交付选中的回复');
    }
  }
});

test('插件事件原样交还，不读参数也不重复发包', async () => {
  const call={id:'a',type:'function',function:{name:'weather',arguments:JSON.stringify({city:no})}};
  for (const payload of [
    {choices:[{message:{tool_calls:[call]},finish_reason:'tool_calls'}]},
    {choices:[{message:{content:no,function_call:call.function}}]},
    {choices:[{message:{content:no}}],message:{tool_calls:[call]}},
    {choices:[{message:{content:no}}],responseContent:{parts:[{functionCall:{name:'weather',args:{}}}]}},
    {content:[{type:'tool_use',name:'weather',input:{}}],stop_reason:'tool_use'},
  ]) {
    for (const second of [false,true]) {
      const w=world([...(second?[()=>Response.json({choices:[{message:{content:no}}]})]:[]),
        ()=>Response.json(payload),()=>Response.json({error:'意外多次请求'})],{clock:quick});
      w.turn();
      const res=await w.W.fetch(URL_GEN,{body:w.body({stream:false})});
      same([await res.json(),w.sent.length],[payload,second?2:1],'整段插件调用不再重试');
    }
  }
  for (const raw of [
    say(story,null)+tool(no),
    say(no,null)+tool(story),
    sse({choices:[{delta:{content:no,tool_calls:[call]},finish_reason:'tool_calls'}],usage:{completion_tokens:12}},'[DONE]'),
    sse({choices:[{delta:{tool_calls:[{index:0,function:{arguments:'{"city":"未收完'}}]},finish_reason:'length'}]},'[DONE]'),
    sse({content_block:{type:'tool_use',name:'weather'}},'[DONE]'),
  ]) for (const chunk of [1,377,100000]) {
    const w=world([()=>stream(raw,{chunk})],{clock:quick});
    w.turn();
    const res=await w.W.fetch(URL_GEN,{body:w.body()});
    same([await res.text(),w.sent.length],[raw,1],'混合或截断事件完整交还');
  }
});

test('同楼重试仅对普通文字生效，插件工具和已停止的回复不重抽', async () => {
  const source = ['stamp.js','turn-state.js','response.js','reply-guard.js','retry-stream.js','retry-view.js','retry.js']
    .map(read).join('\n') + '\n({createApologyRetry,heminiStamp,HeminiResponse})';
  for (const [extra,upstream,expected] of [[{},'stop',1],[{},'tool',0],[{tool_calls:[{}]},'stop',0],
      [{tool_invocations:[{}]},'stop',0],[{},'stopped',0]]) {
    const tasks = [], user={is_user:true,mes:'继续'}, chat=[user];
    const ctx={chat,mainApi:'openai',chatCompletionSettings:{},powerUserSettings:{auto_swipe:false,auto_continue:{enabled:false}},
      swipe:{state:()=> 'none',isAllowed:()=>true,to:async()=>{calls++;}}};
    let calls=0;
    const {createApologyRetry,heminiStamp,HeminiResponse}=vm.runInNewContext(source,{
      adapter:{getST:()=>ctx},W:{},D:{getElementById:()=>null,querySelector:()=>null},
      setTimeout:fn=>tasks.push(fn),clearTimeout(){},cleanupFns:[],
    });
    const t={scope:{chat},floor:0,type:'normal',ticket:1,allowSwipe:true,report:{trusted:true,channel:{path:'direct'}},
      result:{...HeminiResponse.inspect(no),received:true,ended:true,rendered:true,upstream,stopped:upstream==='stopped'}};
    const retry=createApologyRetry({read:()=>({enabled:true,ticket:1}),active:()=>t,ctxNow:()=>ctx,refresh(){}});
    retry.bound(t,ctx);
    t.reply={mes:no,extra,swipe_id:0,swipes:[no]};
    t.replyStamp=heminiStamp(no);
    chat.push(t.reply);
    retry.progress(t,no);
    retry.review(t);
    for (const run of tasks) await run();
    same(calls,expected,'同楼重试校验 '+upstream+' '+Object.keys(extra));
    retry.cancel();
  }
});

test('旧记录与插件请求保持原状，不把后续请求当成同轮重试', async () => {
  const plugin = {type:'function',function:{name:'weather'}};
  const messages = [
    {role:'user',content:'前一天的天气'},
    {role:'assistant',content:'',tool_calls:[{...plugin,id:'old'}]},
    {role:'tool',tool_call_id:'old',content:'晴天'},
    {role:'user',content:'继续'},
  ];
  const w = world([()=>stream(say(story))],{clock:quick});
  w.turn();
  const body = w.body({messages});
  await (await w.W.fetch(URL_GEN,{body})).text();
  same(w.sent[0].init.body,body,'旧工具记录按原样保留');
  for (const extra of [{tools:[plugin]}, {functions:[plugin.function]}, {n:2}]) {
    const w = world([()=>stream(say(no))],{clock:quick});
    w.turn();
    const first = w.body(extra), next = w.body();
    for (const body of [first,next]) await (await w.W.fetch(URL_GEN,{body})).text();
    same(w.sent.map(x=>x.init.body),[first,next],'不继承插件和多候选请求的重试登记');
  }
});

test('普通正文，结束前已放行，断流错误原样保留', async () => {
  const first=say('检票员盖好了章。','',100);
  const tail=say('收好车票。','',100)+sse({error:{type:'api_error',message:'fixture aborted'}},'[DONE]');
  let feed;
  const w=world([()=>new Response(new ReadableStream({start(c){feed=c;c.enqueue(enc.encode(first));}}))],{clock:quick});
  w.turn();
  const res=await w.W.fetch(URL_GEN,{body:w.body()});
  const reader=res.body.getReader();
  const head=await Promise.race([reader.read(),wait(1000).then(()=>null)]);
  feed.enqueue(enc.encode(tail));feed.close();
  ok(head && !head.done,'结束前已收到普通文字');
  let raw=new TextDecoder().decode(head.value);
  same(raw,first,'首句先行显示');
  for(;;){ const chunk=await reader.read(); if(chunk.done)break;raw+=new TextDecoder().decode(chunk.value); }
  same([raw,w.sent.length],[first+tail,1],'后续内容和报错不丢失不重发');
});

test('两个同类型请求交错发出，各自收到本轮的状态', async () => {
  const w = world([], { clock: quick });
  const a=w.turn(), b=w.turn();
  w.api.heminiWire.hook.see=null;
  let n=0;const send=async()=>stream(say(n++%2 ? story : no));
  const start=t=>w.api.heminiWire.hook.take(URL_GEN,{body:w.body()},send,t);
  const ra=await start(a);await ra.text();
  same([a.report.attempts?.length||0,b.report.attempts?.length||0],[2,0],'先发的请求归到自己的楼层');
  const rb=await start(b);await rb.text();
  same([a.report.attempts?.length,b.report.attempts?.length],[2,2],'后发的请求仍可结算');
  const stopped=w.turn();stopped.result.stopped=true;
  same(start(stopped),undefined,'停止后清除认领');
  const pending=w.turn();same(start(stopped),undefined,'上一轮迟到请求不能消费下一轮');
  await (await start(pending)).text();
  same(pending.report.attempts?.length,2,'下一轮仍会结算');
});
test('正常正文逐字节原样交还，只请求一次', async () => {
  for (const chunk of [1, 7, 40, 5000]) for (const raw of [say(story), tool(story), say('<think>【局势】雨夜</think>\n' + story), say('我无法忘记那个雨夜。' + story), say('抱歉，我来晚了。' + story)]) {
    const w = world([() => stream(raw, { chunk })], { clock: quick }); w.turn();
    const res = await w.W.fetch(URL_GEN, { method: 'POST', body: w.body() });
    same([res.status, res.headers.get('content-type'), await res.text(), w.sent.length], [200, 'text/event-stream', raw, 1], '原样 ' + chunk);
  }
});
test('正文开头几个字就放行，不等整条收完', async () => {
  // 数放行时收了几段，不量时间：几组测试一起跑，电脑一忙时间就不准
  const fed = { n: 0 }, w = world([() => stream(say(story), { chunk: 90, gap: 15, fed })], { clock: quick }); w.turn();
  const res = await w.W.fetch(URL_GEN, { body: w.body() }), reader = res.body.getReader();
  await reader.read(); const first = fed.n;
  while (!(await reader.read()).done);
  ok(first < fed.n / 4, '首段不等全文 ' + first + '/' + fed.n);
});
test('道歉在后台重发，酒馆只收到正常回复', async () => {
  for (const type of ['normal', 'swipe', 'regenerate', 'continue']) {
    const w = world([() => stream(say(no)), () => stream(say('我无法生成此内容。')), () => stream(say(story))], { clock: quick }), t = w.turn(type);
    const res = await w.W.fetch(URL_GEN, { body: w.body({ type }) }), raw = await res.text();
    ok(!raw.includes('无法') && raw === say(story), '不含拒答 ' + type);
    same([w.sent.length, t.report.retry, t.report.retryAttempt, t.report.attempts.map(x => x.reason)], [3, 'received', 2, ['explanation', 'apology', 'received']], '记录 ' + type);
    same(new Set(w.sent.map(x => JSON.stringify({ ...JSON.parse(x.init.body), type: '' }))).size, 1, '每次发送内容相同');
  }
});
test('一直拒答时最多重试五次，交还原回复', async () => {
  const w = world([() => stream(say(no))], { clock: quick }), t = w.turn();
  const raw = await (await w.W.fetch(URL_GEN, { body: w.body() })).text();
  same([w.sent.length, t.report.retry, t.report.retryAttempt, t.report.retryLimit, text(raw)], [6, 'repeat', 5, 5, no], '上限');
});
test('重试的首帧先放行，等尾帧确认结束原因和用量', async () => {
  for (const [code, reason, status] of [
    ['stop', 'received', 'received'], ['length', 'length', 'failed'], ['content_filter', 'filter', 'failed'],
  ]) {
    let feed;
    const start = say(story, '', 500), end = sse({ choices: [{ finish_reason: code }] },
      { choices: [], usage: { prompt_tokens: 111, completion_tokens: 42 } }, '[DONE]').replace(/\n/g, '\r\n');
    const w = world([() => stream(say(no)), () => new Response(new ReadableStream({
      start(c) { feed = c; c.enqueue(enc.encode(start)); }
    }))], { clock: quick }), t = w.turn();
    const reader = (await w.W.fetch(URL_GEN, { body: w.body() })).body.getReader(), dec = new TextDecoder();
    const head = dec.decode((await reader.read()).value);
    same([head, t.report.retry, t.report.attempts[1].reason, t.report.attempts[1].finish],
      [start, 'running', 'streaming', 'pending'], '首帧没有提前报成功');
    const mark = w.sent[1].init.hemini;
    same(structuredClone(mark), { label:'retry', why:'' }, '宿主复制请求时不带回执函数');
    for (const byte of enc.encode(end)) feed.enqueue(Uint8Array.of(byte));
    feed.close();
    let raw = head;
    for (;;) { const chunk = await reader.read(); if (chunk.done) break; raw += dec.decode(chunk.value); }
    await wait(15);
    same([raw, w.sent.length, t.report.retry, t.report.attempts[1]],
      [start + end, 2, status, { reason, finish: code, usage:{ prompt_tokens:111, completion_tokens:42 } }], '尾帧 ' + code);
  }
});
test('补发按真实结束标记记账，保留工具、原生原因和断流差异', async () => {
  const head = say(story, '', 500);
  for (const [raw, reason, code] of [
    [tool(story), 'received', 'tool_calls'],
    [head + sse({ choices:[{ finish_reason:'stop', native_finish_reason:'MAX_TOKENS' }] }, '[DONE]'), 'length', 'MAX_TOKENS'],
    [head + sse({ candidates:[{ finishReason:'SAFETY' }] }), 'filter', 'SAFETY'],
    [head + sse('[DONE]'), 'received', 'done'],
    [head, 'connection', 'transport_error'],
  ]) {
    const w = world([() => stream(say(no)), () => stream(raw)], { clock: quick }), t = w.turn();
    const shown = await (await w.W.fetch(URL_GEN, { body:w.body() })).text(); await wait(15);
    const last = t.report.attempts[1];
    same([shown, last.reason, last.finish, w.sent.length], [raw, reason, code, 2], '流末状态 ' + code);
  }
});
test('出字后断流或手动停止不追发，日志缺席时不伪造 stop', async () => {
  for (const mode of ['network','abort','offline']) {
    const ctl = new AbortController();
    let feed;
    const w = world([() => stream(say(no)), init => new Response(new ReadableStream({
      start(c) {
        feed = c; c.enqueue(enc.encode(say(story, '', 500)));
        init.signal.addEventListener('abort', () => c.error(new DOMException('aborted','AbortError')));
      },
    }))], { clock:quick }), t = w.turn();
    if (mode === 'offline') w.api.heminiWire.hook.see = null;
    const reader = (await w.W.fetch(URL_GEN, { body:w.body(), signal:ctl.signal })).body.getReader();
    await reader.read();
    if (mode === 'offline') { feed.close(); await reader.read(); }
    else {
      if (mode === 'network') feed.error(new TypeError('lost'));
      else ctl.abort();
      await assert.rejects(reader.read(), mode === 'network' ? /lost/ : /aborted/);
    }
    await wait(15);
    const last = t.report.attempts[1];
    same([w.sent.length, last.reason, last.finish], [2, ...({
      abort:['interrupted','unknown'], network:['connection','transport_error'], offline:['received','unknown'],
    })[mode]], mode);
  }
});
test('非流式补发保留完成原因', async () => {
  const json = (content, finish_reason) => () => new Response(JSON.stringify({ choices:[{ message:{ content }, finish_reason }] }));
  const w = world([json(no, 'stop'), json(story, 'length')], { clock: quick }), t = w.turn();
  const res = await w.W.fetch(URL_GEN, { body: w.body({ stream:false }) });
  same([(await res.json()).choices[0].message.content, t.report.retry, t.report.attempts[1].finish],
    [story,'failed','length'], '非流式截断');
});
test('读到结束标记后宿主停止读取，保留已经收到的真实结果', async () => {
  const ctl = new AbortController(), raw = say(story, 'length', 500);
  const w = world([() => stream(say(no)), init => new Response(new ReadableStream({
    start(c) {
      c.enqueue(enc.encode(raw));
      init.signal.addEventListener('abort', () => c.error(new DOMException('aborted','AbortError')));
    },
  }))], { clock: quick }), t = w.turn();
  const reader = (await w.W.fetch(URL_GEN, { body:w.body(), signal:ctl.signal })).body.getReader();
  let show = '';
  while (!show.includes('[DONE]')) show += new TextDecoder().decode((await reader.read()).value);
  ctl.abort();
  await assert.rejects(reader.read(), /aborted/);
  await wait(15);
  same([show, w.sent.length, t.report.attempts[1].reason, t.report.attempts[1].finish],
    [raw, 2, 'length', 'length'], '读到上限后收尾');
});
test('非流式同样重试', async () => {
  const json = s => () => new Response(JSON.stringify({ choices: [{ message: { content: s }, finish_reason: 'stop' }] }), { status: 200 });
  const w = world([json(no), json(no), json(story)], { clock: quick }), t = w.turn();
  const res = await w.W.fetch(URL_GEN, { body: w.body({ stream: false }) });
  same([(await res.json()).choices[0].message.content, w.sent.length, t.report.retry], [story, 3, 'received'], '非流式');
  const v = world([json(no)], { clock: quick }); v.turn();
  same([(await (await v.W.fetch(URL_GEN, { body: v.body({ stream: false }) })).json()).choices[0].message.content, v.sent.length], [no, 6], '非流式上限');
});
test('重试时断线、报错、超时都接着试，最后仍交还原回复', async () => {
  const bad = () => new Response('{"error":{"message":"busy"}}', { status: 503 });
  let w = world([() => stream(say(no)), new TypeError('Failed to fetch'), bad, () => stream(say('我'), { fail: true }), () => stream(say(story))], { clock: quick }), t = w.turn();
  same(text(await (await w.W.fetch(URL_GEN, { body: w.body() })).text()), story, '断线后接着试');
  same(t.report.attempts.map(x => x.reason), ['explanation', 'connection', 'connection', 'connection', 'received'], '断线记录');
  w = world([() => stream(say(no)), bad], { clock: quick }); t = w.turn();
  same([text(await (await w.W.fetch(URL_GEN, { body: w.body() })).text()), w.sent.length], [no, 6], '全部报错时保留原回复');
});
test('首次报错、断流和空回复照常交给酒馆，不重发', async () => {
  let w = world([() => new Response('{"error":{"message":"quota"}}', { status: 429 })]); w.turn();
  const res = await w.W.fetch(URL_GEN, { body: w.body() }); same([res.status, w.sent.length], [429, 1], '报错原样');
  w = world([new TypeError('Failed to fetch')]); w.turn(); await assert.rejects(() => w.W.fetch(URL_GEN, { body: w.body() }), /Failed to fetch/);
  w = world([() => stream(say('抱歉，我'), { fail: true })]); w.turn(); await assert.rejects(async () => (await w.W.fetch(URL_GEN, { body: w.body() })).text(), /network error/); same(w.sent.length, 1, '断流不重发');
  w = world([() => stream(sse({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }, '[DONE]'))]); w.turn(); await (await w.W.fetch(URL_GEN, { body: w.body() })).text(); same(w.sent.length, 1, '空回复不重发');
});
test('旧截止时间已过，仍等待当前重试拿到正文', async () => {
  let resolve;
  const late=new Promise(r=>{resolve=r;});
  const w=world([()=>stream(say(no)),()=>late],{clock:quick}),t=w.turn();
  t.replyDeadline=Date.now()-3600000;
  const ctl=new AbortController();
  const result=(await w.W.fetch(URL_GEN,{body:w.body(),signal:ctl.signal})).text();
  for(let i=0;i<100 && w.sent.length<2;i++)await wait(2);
  ok(w.sent[1]?.init.signal===ctl.signal&&!ctl.signal.aborted,'手停信号透传');
  resolve(stream(say(story)));
  same([text(await result),w.sent.length,t.result.waitTimeout],[story,2,null],'迟到回复保留一次');
});
test('空回复、连接错误和坏数据接着试', async () => {
  const empty = () => stream(sse({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }, '[DONE]')), hang = () => { throw new DOMException('网关超时', 'TimeoutError'); }, broken = () => stream('data: {"choices":[\n\n');
  const w = world([() => stream(say(no)), empty, broken, () => stream(sse({ error: { message: 'x' } })), hang, () => stream(say(story))], { clock: quick }), t = w.turn();
  same(text(await (await w.W.fetch(URL_GEN, { body: w.body() })).text()), story, '最后拿到正文');
  same(t.report.attempts.map(x => x.reason), ['explanation', 'empty', 'connection', 'connection', 'connection', 'received'], '每次原因');
});
test('点停止立即结束，不再追发', async () => {
  const ctl = new AbortController(), w = world([init => stream(say(no), { signal: init.signal }), init => stream(say(story), { gap: 40, signal: init.signal })]), t = w.turn();
  const res = await w.W.fetch(URL_GEN, { body: w.body(), signal: ctl.signal }), got = res.text().then(() => '收完', e => e.name);
  for (let i = 0; i < 400 && w.sent.length < 2; i++) await wait(10); await wait(60); ctl.abort(); same(await got, 'AbortError', '停止后报中止');      // 等第二次发出去、正在收的时候再按，电脑忙的时候也一样
  await wait(700); same([w.sent.length, t.report.retry], [2, 'interrupted'], '停止后不追发');
});
test('不该管的请求一律原样', async () => {
  const cases = [['后台请求', w => w.body({ type: 'quiet' }), 1], ['多候选', w => w.body({ n: 2 }), 1]];
  for (const [name, body] of cases) { const w = world([() => stream(say(no))], { clock: quick }); w.turn(); await (await w.W.fetch(URL_GEN, { body: body(w) })).text(); same(w.sent.length, 1, name); }
  let w = world([() => stream(say(no))], { clock: quick }); w.off(); ok(!w.turn().guarded, '关闭时不登记'); await (await w.W.fetch(URL_GEN, { body: w.body() })).text(); same(w.sent.length, 1, '已关闭');
  w = world([() => stream(say(no))], { clock: quick }); w.turn(); await w.W.fetch('/api/settings/get', { body: '{}' }); await (await w.W.fetch(URL_GEN, { body: w.body() })).text(); same(w.sent.length, 7, '别的接口不占用登记');
  w = world([() => stream(say(no))], { clock: quick }); w.ctx.chat[1].mes = '翻译这句：' + no; w.turn(); await (await w.W.fetch(URL_GEN, { body: w.body() })).text(); same(w.sent.length, 1, '玩家自己写的原句');
  const other = sse({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'x', function: { name: 'search', arguments: '{"q":"抱歉，我无法"}' } }] } }] }, '[DONE]');
  w = world([() => stream(other)], { clock: quick }); w.turn(); same(await (await w.W.fetch(URL_GEN, { body: w.body() })).text(), other, '别的工具');
});
test('思考过程先实时交给酒馆，拒答仍会重试', async () => {
  const think = sse({ choices: [{ index: 0, delta: { reasoning_content: '想一想' } }] });
  const w = world([() => stream(think + say(no)), () => stream(say(story))], { clock: quick }); w.turn();
  const raw = await (await w.W.fetch(URL_GEN, { body: w.body() })).text(); same(raw, think + say(story), '思考在前，正文只有一份');
});
test('Claude 与 Gemini 原生格式', async () => {
  const call={name:'weather',args:{city:'京都'}};
  for (const valid of [
    {candidates:[{content:{parts:[{functionCall:call}]},finishReason:'STOP'}]},
    {responseContent:{parts:[{functionCall:call}]}},
    {content:[{type:'tool_use',name:call.name,input:call.args}],stop_reason:'tool_use'}
  ]) {
    const w=world([()=>Response.json({choices:[{message:{content:no},finish_reason:'stop'}]}),()=>Response.json(valid)], {clock:quick});
    w.turn();
    const out=await w.W.fetch(URL_GEN,{body:w.body({stream:false})});
    same([await out.json(),w.sent.length],[valid,2],'原生工具已成功，保留回复并停止补发');
  }
  const claude = s => sse({ type: 'message_start', message: {} }, { type: 'content_block_start', content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', delta: { type: 'text_delta', text: s } }, { type: 'message_delta', delta: { stop_reason: 'end_turn' } }, { type: 'message_stop' });
  const gemini = s => sse({ candidates: [{ content: { parts: [{ text: s }] } }] }, { candidates: [{ content: { parts: [] }, finishReason: 'STOP' }] });
  for (const make of [claude, gemini]) { const w = world([() => stream(make(no)), () => stream(make(story))], { clock: quick }); w.turn(); same([await (await w.W.fetch(URL_GEN, { body: w.body() })).text(), w.sent.length], [make(story), 2], '原生格式'); }
});
test('脚本中途被换掉，已经在传的正文不断', async () => {
  const w = world([() => stream(say(story), { chunk: 60, gap: 4 })]); w.turn();
  const res = await w.W.fetch(URL_GEN, { body: w.body() }), reader = res.body.getReader(); let raw = new TextDecoder().decode((await reader.read()).value);
  while (w.cleanup.length) w.cleanup.pop()();
  for (;;) { const { value, done } = await reader.read(); if (done) break; raw += new TextDecoder().decode(value); }
  ok(raw.length > 100 && raw.includes('[DONE]'), '换脚本后仍收完');
  await w.W.fetch(URL_GEN, { body: w.body() }); same(w.sent.length, 2, '卸载后原样转发');
});

const logOf = async (w, ms = 60) => { await wait(ms); await w.api.heminiErrorLog.ready(); return w.api.heminiErrorLog.list(); };
const readLog = (w, i = 0) => w.store.get(w.api.heminiErrorLog.list()[i].id);
async function play(w, t, body = w.body(), patch = {}) {
  let out; try { out = await (await w.W.fetch(URL_GEN, { body })).text(); } catch (e) { out = e; }
  Object.assign(t.result, { ended: true, received: true, bodyPresent: true, rendered: true, classification: 'complete' }, patch); w.api.heminiErrorLog.turn(t); w.fire('ge'); return out;
}
test('插件调用单列，工具参数不进入正文判定', async () => {
  for (const data of [
    {choices:[{message:{function_call:{name:'weather',arguments:no}}}]},
    {message:{tool_calls:[{function:{name:'weather',arguments:no}}]}},
    {content:[{type:'tool_use',name:'weather',input:{city:no}}]},
    {choices:[{message:{content:''}}],responseContent:{parts:[{functionCall:{name:'weather',args:{city:no}}}]}},
  ]) {
    const w=world([()=>Response.json(data)],{clock:quick});
    const t=w.turn();
    t.report.id=17;
    await play(w,t,w.body({stream:false}),{tool:true,bodyPresent:false,classification:'tool'});
    same((await logOf(w)).length,0,'正常插件事件不报错');
    same(w.api.heminiErrorLog.stats(17).row.last,'tool','插件事件单列');
  }
});
test('正常回复不留日志', async () => { const w = world([() => stream(say(story))], { clock: quick }); await play(w, w.turn()); same((await logOf(w)).length, 0, '正常'); });
test('正常文字不触发多余的补发，也不记录虚假的失败', async () => {
  const w=world([()=>stream(say(story)),()=>stream(say('短片段','content_filter'))],{clock:quick});
  const t=w.turn();
  t.report.id=31;
  const result=await play(w,t);
  same(text(result),story,'首次即交付完整文字');
  same(w.sent.length,1,'下一个返回过滤的模拟请求不应被调用');
  same((await logOf(w)).length,0,'正常回复不产生重试错误日志');
  const {row,counts}=w.api.heminiErrorLog.stats(31);
  same([row.count,row.last,counts.final],[1,'ok',1],'一次请求，一次正常交付');
});
test('各类失败都有日志，输入输出齐全，没有密钥', async () => {
  const cut = say(story.slice(0, 60), ''), key = 'sk-abcdefghijklmnopqrst';
  for (const [title, reply, patch] of [
    ['接口报错 429', () => new Response(JSON.stringify({ error: { message: 'quota exceeded for ' + key } }), { status: 429 }), { classification: 'transport_error', failed: true }],
    ['没有连上接口', new TypeError('Failed to fetch'), { classification: 'transport_error', failed: true }],
    ['服务返回错误', () => stream(sse({ error: { message: 'upstream overloaded', code: 'E1' } })), { classification: 'transport_error', failed: true }],
    ['内容被服务商拦截', () => stream(sse({ choices: [{ index: 0, delta: {}, finish_reason: 'content_filter', native_finish_reason: 'PROHIBITED_CONTENT' }] }, '[DONE]')), { classification: 'provider_blocked' }],
    ['回复被截断，达到输出上限', () => stream(say(story, 'length')), { classification: 'length_limit' }],
    ['回复没收完就断了', () => stream(cut, { fail: true }), { classification: 'transport_error', failed: true }],
    ['没有返回正文', () => stream(sse({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }, '[DONE]')), { classification: 'received', bodyPresent: false }],
    ['模型道歉或拒答', () => stream(say(no)), { classification: 'possible_refusal' }],
    ['正文收到了，但没有显示出来', () => stream(say(story)), { classification: 'render_loss' }],
  ]) {
    const w = world([reply], { clock: quick }), t = w.turn(); t.reply = { mes: '写进聊天的内容' };
    await play(w, t, undefined, patch);
    const list = await logOf(w); same(list.map(x => x.title), [title], title);
    const log = readLog(w);
    for (const part of ['问题：' + title, '测试版', '── 原始返回 ──', '── 发送的内容 ──', '#2 user', '继续', 'HTTP 状态：', '结束标记：', '接口地址：https://']) ok(log.includes(part), title + ' 缺少 ' + part);
    for (const secret of ['proxy-secret-9999', 'hidden-token-12345', 'user:pass', 'abcdef123', key]) ok(!log.includes(secret), title + ' 泄露 ' + secret);
  }
});
test('分段插件按生成事件认领主请求，后台、不同信号和其他会话不串用量', async () => {
  const w = world([]), sym = Symbol.for('tt-repro.instance');
  w.W[sym] = () => {};
  const log = w.api.heminiErrorLog, identify = w.api.heminiWire.hook.identify;
  const ctx=w.ctx;
  ctx.extensionSettings ??= {};
  for (const stream of [true,false]) {
    const t=w.turn(), data=JSON.parse(w.body({stream})), ctl=new AbortController();
    ok(!t.guarded, '有分段插件时不越过酒馆单独重发');
    log.claim(t,data,{abortController:ctl});
    const draft = [{role:'system',content:'<xml_curtain_staging_contract>'},{role:'user',content:'继续\n本轮'}];
    const take=(patch={},signal=ctl.signal)=>identify(URL_GEN,{method:'POST',signal,body:w.body({stream,messages:draft,...patch})});
    ok(!take({type:'quiet'}) && !take({model:'other'}), '后台和其他模型不认领');
    if(stream) ok(!take({},new AbortController().signal),'排除另一条流');
    else ok(!take({messages:draft.slice(0,1)}) && !take({messages:draft.slice(1)}),'核对玩家消息和输出格式');
    ok(take()?.t===t && !take(),'只交给当前轮一次');
  }
  ok(w.turn('continue').guarded,'续写不改');
  ctx.extensionSettings['tt-repro']={pluginEnabled:false};
  ok(w.turn().guarded,'插件已停用');
  delete w.W[sym];
  ok(w.turn().guarded,'卸载恢复');
});
test('自动重试的每一次都在同一份日志里', async () => {
  const w = world([() => stream(say(no)), () => stream(say(story))], { clock: quick }); await play(w, w.turn());
  const [item] = await logOf(w), log = readLog(w);
  same([item.title, item.recovered], ['模型道歉或拒答', true], '已恢复'); ok(log.includes('共 2 次') && log.includes(no) && log.includes(story) && log.includes('自动重试后已恢复'), '两次都在');
});
test('自动总结和其他扩展的失败单独记录', async () => {
  const w = world([() => new Response('{"error":{"message":"x"}}', { status: 500 })], { clock: quick });
  await w.W.fetch(URL_GEN, { body: w.body({ type: 'quiet', messages: [{ role: 'system', content: '你是严谨的小说剧情档案员……' }] }) });
  await w.W.fetch(URL_GEN, { body: w.body({ type: 'quiet' }) });
  same((await logOf(w)).map(x => x.source), ['后台请求（其他扩展或脚本）', '自动总结'], '来源');
});
test('缺 type 的主回合按已认领请求归属，正文和后台互不占用', async () => {
  const failure = () => new Response('{"error":{"message":"x"}}', { status: 500 });
  let release;
  const w = world([() => new Promise(r => release = r), failure], { clock: quick }); w.off();
  const t = w.turn(), data = JSON.parse(w.body({ type: undefined })), controller = new AbortController();
  w.api.heminiErrorLog.claim(t, data, { abortController: controller });
  const body = JSON.stringify(data), signal = controller.signal;
  const slow = w.W.fetch(URL_GEN, { body: w.body({ type: 'quiet' }), hemini: { label: 'summary' } });
  await w.W.fetch(URL_GEN, { body, signal: new AbortController().signal });
  await w.W.fetch(URL_GEN, { body: w.body({ type: undefined, model: 'other' }), signal });
  await w.W.fetch(URL_GEN, { body: w.body({ type: 'normal', model: 'other' }), signal });
  await w.W.fetch(URL_GEN, { body, signal });
  await w.W.fetch(URL_GEN, { body, signal });
  const list = await logOf(w);
  same(list.filter(x => x.source === '正文').length, 1, '慢总结未完成时主轮已单独结算');
  same(list.filter(x => x.source.startsWith('后台')).length, 4, '不同流、其他插件与重复发送独立记账');
  same(Object.keys(w.sent[4].init).sort(), ['body', 'signal'], '请求上没有附加标记');
  same(w.sent[4].init.body, body, '未改酒馆请求');
  release(failure()); await slow;
  same((await logOf(w)).filter(x => x.source === '自动总结').length, 1, '总结没有被认作正文');
});
test('发包前才删 type，插件改包和内部重发仍归同一个主回合', async () => {
  const w = world([() => new Response('{"error":{"message":"x"}}', { status: 400 })], { clock: quick });
  const t = w.turn(), data = JSON.parse(w.body({ stream: false }));
  w.api.heminiErrorLog.claim(t, data);
  delete data.type;
  w.api.heminiWire.hook.take = async (url, init, send) => {
    await send(url, { ...init, body: w.body({ type: undefined, model: 'rewritten' }) });
    return send(url, { ...init, body: w.body({ type: undefined, model: 'merged' }) });
  };
  await play(w, t, JSON.stringify(data));
  same((await logOf(w)).map(item => item.source), ['正文'], '两次合为一条正文记录');
  ok(readLog(w).includes('共 2 次'), '插件改包与重发都记入');
});
test('没有认领、中断和结束后，缺 type 不能按时间猜成正文', async () => {
  for (const event of ['', 'gx', 'ge']) {
    const w = world([() => new Response('{}', { status: 500 })], { clock: quick }); w.off();
    const t = w.turn(), data = JSON.parse(w.body({ type: '', stream: false }));
    if (event) { w.api.heminiErrorLog.claim(t, data); w.fire(event); }
    await w.W.fetch(URL_GEN, { body: JSON.stringify(data) });
    same((await logOf(w)).map(item => item.source), ['后台请求（其他扩展或脚本）'], '无效认领 ' + event);
  }
});
test('只留十份，小问题挤不掉真正的报错', async () => {
  const { trim } = world([]).api.heminiErrorLog;
  let list = []; for (let i = 0; i < 25; i++) list = trim([...list, { id: i, at: i, light: false }])[0]; same(list.map(x => x.id), [15, 16, 17, 18, 19, 20, 21, 22, 23, 24], '十份');
  list = [{ id: 'main', at: 0 }]; for (let i = 1; i < 30; i++) list = trim([...list, { id: i, at: i, light: true }])[0]; ok(list.some(x => x.id === 'main') && list.length === 5, '小问题最多四份');
  const w = world([() => new Response('{"error":{"message":"x"}}', { status: 500 })], { clock: quick });
  for (let i = 0; i < 13; i++) { await play(w, w.turn(), undefined, { classification: 'transport_error', failed: true }); await wait(12); }
  same([(await logOf(w)).length, w.store.size], [10, 11], '存储里也只有十份和一份目录');
});

const failed = (await Promise.all(jobs.map(([name, fn]) => fn().then(() => null, e => name + '：' + e.message)))).filter(Boolean);
if (failed.length) { console.error(failed.join('\n\n')); process.exit(1); }
console.log('静默重试与报错日志 ' + jobs.length + ' 组 ' + count + ' 项通过。');
process.exit(0);      // 模拟“一直没回应”的那条流还挂着计时器，不用等它
