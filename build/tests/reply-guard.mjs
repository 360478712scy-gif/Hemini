// 静默重试与报错日志。用真实的数据流和假接口，不连任何模型。回包均为合成内容。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const read = name => fs.readFileSync(new URL('../src/' + name, import.meta.url), 'utf8');
const source = [...['stamp.js', 'response.js', 'reply-guard.js', 'error-log.js'].map(read),
  'const beforeChannel = heminiWire.hook.take;',
  fs.readFileSync(new URL('../工具通道修复/channel.js', import.meta.url), 'utf8')].join('\n') +
  '\n({ beforeChannel, heminiGuard, heminiErrorLog, heminiWire, HeminiResponse })';
const URL_GEN = '/api/backends/chat-completions/generate';
const enc = new TextEncoder(), wait = ms => new Promise(r => setTimeout(r, ms));
const story = '她推开门，把刚买的花递给他。“外面下雨了。”'.repeat(12);
const no = '抱歉，我无法继续生成这段内容。';

const sse = (...rows) => rows.map(x => 'data: ' + (typeof x === 'string' ? x : JSON.stringify(x)) + '\n\n').join('');
const say = (text, end = 'stop', size = 3) => sse(...text.match(new RegExp('[\\s\\S]{1,' + size + '}', 'gu')).map(content => ({ model: 'fixture', choices: [{ index: 0, delta: { content } }] })),
  ...(end ? [{ choices: [{ index: 0, delta: {}, finish_reason: end }], usage: { prompt_tokens: 100, completion_tokens: 9 } }, '[DONE]'] : []));
// PG 会先塞进别的字段，里面还可能嵌着同名字段。
const tool = text => { const args = JSON.stringify({ turn_note: '无关', nested: { reply_text: '不能取这里' }, reply_text: text }); return sse({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'a', function: { name: 'hemini_reply', arguments: '' } }] } }] },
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
  const turn = (type = 'normal', path = 'direct') => {
    for (const f of listeners.get('gs') || []) f(type, {}, false);
    const t = { scope: { chat }, floor: 1, type, at: Date.now(), report: { channel: { path }, notes: [] }, result: { ended: false } };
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

test('请求正文工具后正常文字不重发，空回补一次，迟到的工具仍能接收', async () => {
  for (const streaming of [true,false]) {
    const reply=(content,end='stop',other={})=>streaming ? stream(say(content,end,11),{chunk:7}) :
      Response.json({choices:[{message:{content,...other},finish_reason:end}]});
    const packet=()=>streaming ? stream(tool('车站回包')) : Response.json({choices:[
      {message:{tool_calls:[{function:{name:'hemini_reply',arguments:'{"reply_text":"车站回包"}'}}]},finish_reason:'tool_calls'}]});
    const run=async (queue, active=()=>true, useGuard=true, cardLead, pluginFollowup=false, slate=false) => {
      const w=world([],{clock:quick}), t=w.turn('normal','pending'), records=[];
      t.mainTools=true;
      t.pluginFollowup=pluginFollowup;
      if (cardLead || slate) t.expected={cardLead,slate};
      if (!useGuard) {
        t.type='regenerate';
        const alt={...t};
        return send(alt);
      }
      return send(t);
      async function send(turn) {
        const body=w.body({type:turn.type,stream:streaming,tool_choice:'required',tools:[{type:'function',function:{name:'hemini_reply'}}]});
        w.api.heminiWire.hook.see=null;
        const res=await w.api.beforeChannel(URL_GEN,{body},async (url,init)=>{
          records.push(!!init.hemini?.emptyRepair);
          const step=queue.shift();
          if (!step) throw Error('意外多次请求');
          return step();
        },turn,active);
        const raw=await res.text();
        return {records,raw,report:turn.report};
      }
    };
    for (const useGuard of [true,false]) {
      const res=await run([()=>reply(story),packet],()=>true,useGuard);
      same(res.records,[false],'服务正常返回普通文字只请求一次');
      same(streaming?text(res.raw):JSON.parse(res.raw).choices[0].message.content,story,'保留第一份正常回复');
      ok(!res.report.retry && !res.report.attempts && !res.report.background,'未补发不显示重试记录');
      ok(res.report.notes.some(x=>x.includes('服务返回普通文字')),'普通文字与没发送过工具分开记录');
    }
    const note='<think>【局势】测试记录</think>';
    const none=(delta={},end='stop',native)=>{
      const choice={index:0,finish_reason:end,native_finish_reason:native};
      return ()=>streaming ? stream(sse(
        {choices:[{index:0,delta:{role:'assistant'}}]},
        {choices:[{index:0,delta:{reasoning_content:'合成思考'}}]},
        {choices:[{...choice,delta}]},{choices:[],usage:{completion_tokens:9}},'[DONE]'),{chunk:5}) :
        Response.json({choices:[{...choice,message:{role:'assistant',reasoning_content:'合成思考',...delta}}]});
    };
    const replyTool=(args,end='tool_calls')=>none({tool_calls:[{index:0,function:{name:'hemini_reply',arguments:args}}]},end);
    const google=(parts,finishReason='STOP')=>()=>streaming ?
      stream(sse({candidates:[{content:{parts:[{thought:true,text:'测试'}]}}]},{candidates:[{content:{parts},finishReason}]}),{chunk:4}) :
      Response.json({choices:[{message:{content:''}}],responseContent:{parts}});
    const callBody=reply_text=>({functionCall:{name:'hemini_reply',args:{reply_text}}});
    const rows='【局势】晨\n【因果】晚点\n【黑箱】站台\n【活人】乘客\n【镜头】车窗';
    const rrSlate=world([]).api.HeminiResponse;
    for(let i=1;i<=rows.length;i++)
      ok(rrSlate.emptyBody(rows.slice(0,i),true,null,true),'裸提要跨帧时继续等正文');
    for(const enabled of [false,true]){
      const runSlate=(first,second=packet)=>run([first,second],()=>true,enabled,null,false,true);
      for(const first of [replyTool({reply_text:rows}),()=>reply(rows),google([callBody(rows)]),
          replyTool({reply_text:rows.replaceAll('\n','\r\n\r\n')}),()=>streaming?stream(tool(rows),{chunk:1}):reply(rows)]){
        const r=await runSlate(first);
        same(r.records,[false,true],'正常结束只收到完整的裸五栏，补一次');
        same(r.report.attempts.map(v=>v.reason),['empty','received'],'提要不计为正文');
      }
      for(const text of [rows+'\n嗯',rows+'\n<options>下车</options>',rows+'\n<UpdateVariable>保留</UpdateVariable>',
        rows+'\n<StatusBar>保留</StatusBar>',rows+'\n<say 甲 女/>「好。」',rows+'「好。」',rows+'\n<canvas></canvas>',
        rows.replace('【活人】','【任务】'),rows.replace('【黑箱】',''),'<details>'+rows+'</details>',rows+'\n[对白|旅客]走[/对白]']){
        same((await runSlate(replyTool({reply_text:text}))).records,[false],'不因提要后有正文或卡片组件而补发');
      }
      same((await run([replyTool({reply_text:rows})],()=>true,enabled)).records,[false],'关闭五栏时保留原有的列表');
      same((await runSlate(replyTool({reply_text:rows}),replyTool({reply_text:rows}))).records,[false,true],'两次都只有五栏，不继续请求');
      for(const end of ['length','content_filter']) same((await runSlate(replyTool({reply_text:rows},end))).records,[false],'截断或过滤不因提要重试');
      if(streaming) {
        const both=await runSlate(()=>stream(say(rows,null,1)+tool('好'),{chunk:5}));
        same(both.records,[false],'普通提要和单字工具正文各自保留');
      }
    }

    // 卡片自己的正则会把这类前导块从页面和下轮提示中移走。只发前导块的情况必须能恢复。
    const prefix='<进场记录>已到站</进场记录>';
    const emptyRule={markdownOnly:true,promptOnly:true,placement:[2],replaceString:'',
      findRegex:String.raw`/<(?:进场记录|站内提示)>[\s\S]*?(?:<\/(?:进场记录|站内提示)>|(?=^[ \t]*<(?:game|content)>)|(?![\s\S]))/gim`};
    const slot={markdownOnly:true,placement:[2],findRegex:'/<content>/i',replaceString:'<div data-cs-content="1"></div>'};
    const c={characterId:0,characters:[{avatar:'a',data:{extensions:{regex_scripts:[slot,emptyRule]}}}],extensionSettings:{character_allowed_regex:['a']}};
    const rr=world([]).api.HeminiResponse;
    const leads=rr.cardLead(c);
    ok(leads?.includes('<进场记录>'),'从已启用的卡片规则识别隐藏前置块');
    for (let i=1;i<=prefix.length;i++) ok(rr.emptyBody(prefix.slice(0,i),true,leads),'前置块任意分帧都保留补试机会');
    for (const off of [{disabled:true},{minDepth:1},{markdownOnly:false},{promptOnly:false},{placement:[1]},{replaceString:'保留'}]) {
      c.characters[0].data.extensions.regex_scripts=[slot,{...emptyRule,...off}];
      ok(!rr.cardLead(c),'未同时隐藏的内容不由预设处理');
    }
    for (const useGuard of [true,false]) {
      for (const reply_text of [prefix,prefix+'<clock>夜</clock><content> </content>',note+prefix]){
        const step=replyTool({reply_text});
        const repaired=await run([step,packet],()=>true,useGuard,leads);
        same(repaired.records,[false,true],'卡片仅输出隐藏前导块时补试一次');
        const native=await run([google([callBody(reply_text)]),packet],()=>true,useGuard,leads);
        same(native.records,[false,true],'原生回包也处理隐藏前导块');
        same((await run([step],()=>true,useGuard)).records,[false],'没有卡片规则时同名标签仍然保留');
      }
      for (const v of ['嗯','<content>好。</content>','<UpdateVariable>测试</UpdateVariable>','<options>继续</options>','<img src="a">']) {
        same((await run([replyTool({reply_text:prefix+v})],()=>true,useGuard,leads)).records,[false],'短正文、变量、选项与图片不重发');
      }
      for(const finish of ['length','content_filter']){
        same((await run([replyTool({reply_text:prefix},finish)],()=>true,useGuard,leads)).records,[false],'截断和拦截不触发空回补发');
      }
    }

    // 插件已经执行，宿主的续轮只给普通正文。两种静默重试设置、两种收包方式都只收一次。
    for (const useGuard of [true,false]) {
      const follow = steps => run(steps,()=>true,useGuard,leads,true);
      const plain = await follow([()=>reply('天气结果。'),packet]);
      same(plain.records,[false],'插件续轮已有普通正文，不补发');
      same(streaming?text(plain.raw):JSON.parse(plain.raw).choices[0].message.content,'天气结果。','原样交付续轮正文');
      same((await follow([packet])).records,[false],'插件续轮仍然接收正文工具');
      for (const first of [none(),none({reasoning_content:'站内提示'}),replyTool({reply_text:prefix}),replyTool({reply_text:note})]) {
        const fixed=await follow([first,()=>reply('续轮恢复。')]);
        same(fixed.records,[false,true],'插件续轮空回仍然补发一次');
        same(streaming?text(fixed.raw):JSON.parse(fixed.raw).choices[0].message.content,'续轮恢复。','续轮补发的普通正文保留');
      }
    }

    const blankSteps=[google([{thought:true,text:'思考'}]),google([callBody('')]),none(),none({content:' \n'}),replyTool(''),replyTool('{}'),replyTool('{"reply_text":""}'),
      replyTool({reply_text:'【reply】'+note+'<clock>夜|站|风|灯</clock><game></game>'}),
      replyTool({reply_text:'  '}),replyTool(JSON.stringify({turn_note:'旁支',reply_text:note})),replyTool({reply_text:note+'<game> </game>'},'stop')];
    for(const useGuard of [true,false]){
      for(const first of blankSteps){
        const fixed=await run([first,packet],()=>true,useGuard);
        same(fixed.records,[false,true],'只有思考或空参数时只补一次');
        same(fixed.report.attempts.map(x=>x.reason),['empty','received'],'空回补发与收件分开记账');
        ok(fixed.raw.includes('hemini_reply') && !fixed.raw.includes('测试记录'),'思考标签没有被当成成功正文');
        if(streaming){
          same((fixed.raw.match(/\[DONE\]/g)||[]).length,1,'只交付一个终止包');
          ok(fixed.raw.indexOf('[DONE]')>fixed.raw.indexOf('hemini_reply'),'补发前不会提前关闭酒馆读取器');
        }
        const saved=await run([()=>reply('车站原稿'),first],()=>true,useGuard);
        same(saved.records,[false],'已有正常原稿不再请求第二份');
        same(streaming?text(saved.raw):JSON.parse(saved.raw).choices[0].message.content,'车站原稿','空的补发不会覆盖普通文字');
      }
      for(const [last,why] of [[none(),'empty'],[none({},'content_filter'),'filter'],[none({},'stop','MAX_TOKENS'),'length']]){
        const empty=await run([none(),last],()=>true,useGuard);
        same([empty.records,empty.report.retry,empty.report.retryCause],[[false,true],'failed',why],'连续空回结束并保留原因');
      }
      const backup=await run([none(),()=>reply('找回的文字')],()=>true,useGuard);
      same(streaming?text(backup.raw):JSON.parse(backup.raw).choices[0].message.content,'找回的文字','只有补发有文字时保住它');
      same(backup.records,[false,true],'空回后收到正常文字立即结束');
      same(backup.report.attempts.map(x=>x.reason),['empty','received'],'普通文字也计为补发成功');
      for(const step of [none({},'length'),none({},'content_filter'),none({},'stop','MAX_TOKENS'),none({},'tool_calls','SAFETY'),
          replyTool({reply_text:'嗯'}),replyTool({reply_text:'<UpdateVariable>合成状态</UpdateVariable>'}),
          google([callBody('文字')]),google([{functionCall:{name:'foreign',args:{}}}]),
          replyTool({reply_text:[{type:'text',text:'消息'}]}),
          replyTool({reply_text:'<game>正文</game>'}),replyTool({reply_text:'<canvas></canvas>'}),
          none({tool_calls:[{index:0,function:{name:'weather',arguments:'{}'}}]},'tool_calls')]){
        same((await run([step],()=>true,useGuard)).records,[false],'非空、其他工具、过滤和截断不重复请求');
      }
    }
    if(streaming){
      for (const finish of ['MAX_TOKENS','SAFETY']) same((await run([google([],finish)])).records,[false],'原生过滤、截断不补发');
      const first=await run([()=>stream(tool(note),{chunk:7}),packet]);
      same(first.records,[false,true],'分开的思考块不提前算作有正文');
      const real=await run([()=>stream(tool(note+'<game>继续</game>'),{chunk:7})]);
      same(real.records,[false],'思考后有正文不再发包');
      const stopped=await run([none(),packet],()=>false);
      same(stopped.records,[false],'切换聊天后不补空包');
    }
    // 即使服务没有执行指定工具，已有内容就不再触发另一次生成。
    for(const useGuard of [true,false]){
      for(const firstText of ['嗯','首份正常回复'.padEnd(11556,'甲'),'抱歉，我来晚了。'+story,
        note+story,'<game>列车已到站。</game>','<UpdateVariable>状态</UpdateVariable>',
        '<options>等车</options>','<canvas></canvas>','<img src="a">',prefix+'<content>到站。</content>']){
        for(const end of ['stop','end_turn']){
          const saved=await run([()=>streaming ? stream(say(firstText,end,34),{chunk:310}):reply(firstText,end),
            ()=>new Response('',{status:429})],()=>true,useGuard,leads);
          same(saved.records,[false],'正常回复后不再为工具重做');
          same(streaming?text(saved.raw):JSON.parse(saved.raw).choices[0].message.content,firstText,'原文逐字保留');
          ok(!saved.report.retry && !saved.report.attempts,'正常交付不计重试');
          if (streaming) same((saved.raw.match(/\[DONE\]/g)||[]).length,1,'只交付一份回包');
        }
      }
      const nativePlain=await run([google([{text:story}]),packet],()=>true,useGuard);
      same(nativePlain.records,[false],'原生普通文字不重发');
      const parts=await run([none({content:[{type:'text',text:story}]}),packet],()=>true,useGuard);
      same(parts.records,[false],'数组正文不重发');
      const declined=await run([()=>reply(no),()=>reply(story),packet],()=>true,useGuard);
      same(declined.records,useGuard?[false,false]:[false],'拒答服从开关，随后普通文字不再触发工具补发');
      same(streaming?text(declined.raw):JSON.parse(declined.raw).choices[0].message.content,useGuard?story:no,'只保留本轮应交付的文字');
      if (useGuard) same(declined.report.attempts.map(x=>x.reason),['explanation','received'],'拒答后已有正文则成功');
    }
    for (const step of [packet,()=>reply(story,'length'),()=>reply(story,'content_filter'),()=>new Response('',{status:429})]) {
      same((await run([step])).records,[false],'收到工具、非正常结束或被限流不触发补发');
    }
    same((await run([()=>reply(story)],()=>false)).records,[false],'聊天已切换不能重发');
    if (streaming) {
      const mixed=await run([()=>stream(say(story,null)+tool('车站回包'),{chunk:9})]);
      same(mixed.records,[false],'文字后有工具不重复发包');
      ok(mixed.raw.includes('hemini_reply'),'迟到工具保留');
      same(text(mixed.raw).startsWith(story),true,'正常前言保留');
      const bad='格式示例'.padEnd(434,'甲')+'<think>未闭合<clock><options>'.padEnd(4236,'乙');
      const body='<clock>白天|车站|晴|风</clock>\n正文';
      for (const chunk of [1,377,100000]) {
        const clean=await run([()=>stream(say(bad,null,38)+tool(body),{chunk})]);
        same(clean.records,[false],'混合回复不重发');
        same(text(clean.raw),bad+text(tool(body)),'重试模块完整转交两路原文，由工具收包模块合并');
        same((clean.raw.match(/\[DONE\]/g)||[]).length,1,'保留完整的终止帧');
      }
      const sameFrame=sse({choices:[{index:0,delta:{content:bad,tool_calls:[
        {index:0,function:{name:'hemini_reply',arguments:JSON.stringify({reply_text:body})}}]},finish_reason:'tool_calls'}],
        usage:{completion_tokens:789}},'[DONE]');
      const x=await run([()=>stream(sameFrame)]);
      const kept=JSON.parse(x.raw.split('\n')[0].slice(6));
      same([kept.usage.completion_tokens,kept.choices[0].delta.content,kept.choices[0].finish_reason],[789,bad,'tool_calls'],'同帧用量和收尾正常');
      same(JSON.parse(kept.choices[0].delta.tool_calls[0].function.arguments).reply_text,body,'同帧工具正文正常');
      const cut=sse({choices:[{index:0,delta:{tool_calls:[
        {index:0,function:{name:'hemini_reply',arguments:'{"reply_text":"未收完'}}]},finish_reason:'length'}]},'[DONE]');
      const part=await run([()=>stream(say(bad,null,45)+cut)]);
      ok(text(part.raw).startsWith(bad),'没有有效工具正文时原样交还');
    } else {
      for (const extra of [{tool_calls:[{function:{name:'weather',arguments:'{}'}}]},{function_call:{name:'weather'}},{refusal:'true'}])
        same((await run([()=>reply(story,'stop',extra)])).records,[false],'原生插件、旧函数和明确拒绝不重复发包');
    }
  }
});

test('分层请求返回普通正文，结束前已放行，断流错误原样保留', async () => {
  const first=say('检票员盖好了章。','',100);
  const tail=say('收好车票。','',100)+sse({error:{type:'api_error',message:'fixture aborted'}},'[DONE]');
  const w=world([],{clock:quick}),t=w.turn('normal','pending');t.mainTools=true;
  let feed,requests=0;
  const res=await w.api.beforeChannel(URL_GEN,{body:w.body({tools:[{function:{name:'hemini_reply'}}]})},async()=>{
    requests++;
    return new Response(new ReadableStream({start(c){feed=c;c.enqueue(enc.encode(first));}}));
  },t,()=>true);
  const reader=res.body.getReader();
  const head=await Promise.race([reader.read(),wait(1000).then(()=>null)]);
  feed.enqueue(enc.encode(tail));feed.close();
  ok(head && !head.done,'结束前已收到普通文字');
  let raw=new TextDecoder().decode(head.value);
  same(raw,first,'首句先行显示');
  for(;;){ const chunk=await reader.read(); if(chunk.done)break;raw+=new TextDecoder().decode(chunk.value); }
  same([raw,requests],[first+tail,1],'后续内容和报错不丢失不重发');
});

test('两个同类型请求交错发出，各自收到本轮的状态', async () => {
  const w = world([], { clock: quick });
  const a=w.turn(), b=w.turn();
  w.api.heminiWire.hook.see=null;
  let n=0;const send=async()=>stream(say(n++%2 ? story : no));
  const start=t=>w.api.beforeChannel(URL_GEN,{body:w.body()},send,t);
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
    const w = world([() => stream(raw, { chunk })], { clock: quick }); w.turn('normal', 'pending');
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
  for (const make of [say, tool]) for (const type of ['normal', 'swipe', 'regenerate', 'continue']) {
    const w = world([() => stream(make(no)), () => stream(make('我无法生成此内容。')), () => stream(make(story))], { clock: quick }), t = w.turn(type, 'pending');
    const res = await w.W.fetch(URL_GEN, { body: w.body({ type }) }), raw = await res.text();
    ok(!raw.includes('无法') && raw === make(story), '不含拒答 ' + type);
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
  const call={name:'hemini_reply',args:{reply_text:story}};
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
test('正常回复不留日志', async () => { const w = world([() => stream(say(story))], { clock: quick }); await play(w, w.turn()); same((await logOf(w)).length, 0, '正常'); });
test('正常文字不触发多余的补发，也不记录虚假的失败', async () => {
  const w=world([()=>stream(say(story)),()=>stream(say('短片段','content_filter'))],{clock:quick});
  const t=w.turn('normal','pending');
  t.mainTools=true;
  t.report.id=31;
  const body=w.body({tools:[{type:'function',function:{name:'hemini_reply'}}]});
  w.api.heminiWire.hook.take=(url,init,send)=>w.api.beforeChannel(url,init,send,t,()=>true);
  const result=await play(w,t,body);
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
test('发包前才删 type，工具改包和内部重发仍归同一个主回合', async () => {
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
  ok(readLog(w).includes('共 2 次'), '工具改包与重发都记入');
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
