// 仅由 check.mjs 装入临时酒馆。送给 ST 的是 OpenAI 格式增量，由宿主真正解析、渲染和保存。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const tool = 'soliumbra_reply';
export function sendTool(route, d, text, scenario) {
  assert.equal(d.stream,true);
  if (typeof text === 'function') {
    const next=text(d);
    return sendTool(route,d,next.text,next.scenario);
  }
  const frame=(delta,finish_reason=null)=>'data: '+JSON.stringify({choices:[{index:0,delta,finish_reason}]})+'\n\n';
  if (scenario==='no-content'||scenario==='corrupt') return route.fulfill({contentType:'text/event-stream',
    body:(scenario==='corrupt'?'data: {"choices":[\n\n':'')+'data: [DONE]\n\n'});
  if (scenario==='delayed') return new Promise(resolve=>setTimeout(resolve,1250)).then(()=>
    sendTool(route,d,text,'batch').catch(()=>{}));
  if (scenario==='pieces') return route.fulfill({contentType:'text/event-stream',body:
    [...text].map(content=>frame({content})).join('')+frame({},'stop')+'data: [DONE]\n\n'});
  if (scenario==='filtered') return route.fulfill({contentType:'text/event-stream',
    body:frame({role:'assistant',content:text},'content_filter')+'data: [DONE]\n\n'});
  const start = {index:0,id:'fixture-body',type:'function',function:{name:tool,arguments:''}};
  const payload = JSON.stringify({think_nya:'不应注入的测试值',nested:{game_content:'不能显示'},game_content:text});
  const raw = scenario==='broken' ? payload.slice(0,-2)+'\\' : payload;
  if (scenario==='batch') return route.fulfill({contentType:'text/event-stream',body:[
    frame({role:'assistant'}),frame({}),frame({}),frame({tool_calls:[{...start,function:{name:tool,arguments:raw}}]}),
    frame({},'tool_calls'),'data: [DONE]\n\n'].join('')});
  const body = [frame({role:'assistant',tool_calls:[start]}),
    ...raw.match(/[\s\S]{1,4}/g).map(part=>frame({tool_calls:[{index:0,function:{arguments:part}}]})),
    frame({},scenario==='broken'?'length':'tool_calls'),
    ...(scenario==='usage' ? ['data: '+JSON.stringify({choices:[],usage:{
      prompt_tokens:900,completion_tokens:71,prompt_tokens_details:{cached_tokens:540},extra:'不得保留'}})+'\n\n'] : []),
    'data: [DONE]\n\n'].join('');
  return route.fulfill({contentType:'text/event-stream',body});
}
export async function testChannel({page,calls,errors,data,inspect,generate,respond,useHelper}) {
  assert(useHelper, '需在测试酒馆安装酒馆助手');
  const shot = async (name) => {
    if (!process.env.HEMINI_SHOTS) return;
    fs.mkdirSync(process.env.HEMINI_SHOTS,{recursive:true});
    // 诊断弹窗淡入后再截图，等待态的楼层截图不受影响。
    if (/^(?:18|19|20)-/.test(name)) {
      const host = name.startsWith('20-') ? '#hemini-settings-host' : '#hemini-protocol-host';
      await page.locator(host + ' dialog[open]').evaluate(async sheet=>{
        await Promise.allSettled(sheet.getAnimations({subtree:true})
          .filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished));
      });
    }
    await page.screenshot({path:path.join(process.env.HEMINI_SHOTS,name+'.png')});
  };
  const control=await page.evaluate(async()=>{
    const ctx=window.SillyTavern.getContext();
    Object.assign(ctx.chatCompletionSettings,{chat_completion_source:'custom',custom_model:'pg-gemini-4-neon',
      custom_url:'http://127.0.0.1:1',custom_prompt_post_processing:'',openai_max_tokens:65535,openai_max_context:2000000});
    const probe=window.__bodyProbe={tokens:[],received:[],rendered:[],actions:0,early:false,delay:true,parse:ctx.ToolManager.parseToolCalls};
    for (const [key,slot] of [['MESSAGE_RECEIVED','received'],['CHARACTER_MESSAGE_RENDERED','rendered']]) {
      ctx.eventSource.on(ctx.eventTypes[key],(id,type)=>probe[slot].push([id,type,ctx.chat[id]?.mes]));
    }
    ctx.eventSource.on(ctx.eventTypes.STREAM_TOKEN_RECEIVED,async text=>{
      probe.tokens.push(text);
      if (probe.delay && text && text.length < 20) {
        if (document.querySelector('#chat .mes.last_mes .mes_text')?.innerText.includes('雨线')) probe.early=true;
        await new Promise(resolve=>setTimeout(resolve,120));
      }
      if (probe.stop && text.length>5) {
        probe.stop=false; ctx.stopGeneration();
      }
    });
    ctx.eventSource.on(ctx.eventTypes.TOOL_CALLS_PERFORMED,()=>probe.actions++);
    window.__heminiPanelRuntime.getProtocol().setConfig({mode:'full',apologyRetry:true,reconnect:false,toolSession:false});
    const id=String.fromCharCode(36)+'panel-character',e=document.createElement('i');
    e.id=id; let invalid=false;
    try { document.querySelector('#'+id); } catch(err) { invalid=err.name==='SyntaxError'; }
    return [ctx.chatCompletionSettings.function_calling,ctx.ToolManager.tools.length,invalid,e.matches('#'+CSS.escape(id))];
  });
  assert.deepEqual(control,[true,0,true,true]);
  const state=()=>page.evaluate(()=>{
    const c=window.SillyTavern.getContext(),m=c.chat.at(-1),p=window.__bodyProbe;
    return {size:c.chat.length,txt:m.mes,index:m.swipe_id,swipes:m.swipes,info:m.swipe_info?.length,
      reason:m.extra?.reasoning||'',actions:p.actions,early:p.early,tokens:p.tokens,
      received:p.received,rendered:p.rendered,tools:c.ToolManager.tools.map(t=>t.name)};
  });
  const saved=()=>{
    const dir=path.join(data,'chats');
    const f=fs.readdirSync(dir,{recursive:true}).filter(n=>n.endsWith('.jsonl')).map(n=>path.join(dir,n))
      .sort((a,b)=>fs.statSync(b).mtimeMs-fs.statSync(a).mtimeMs)[0];
    return JSON.parse(fs.readFileSync(f,'utf8').trim().split('\n').at(-1));
  };
  const primary='雨线落在窗台上，风把窗帘吹得鼓了起来。\n她举起杯子，轻声说：“趁热喝吧。”🌧️';
  respond(primary,'usage');
  const first=await generate('看一眼窗外。',true);
  const s=await state(), req=calls.at(-1);
  assert.equal(first.channel?.path,'tool');
  assert.equal(first.result.upstream,'tool');
  assert.deepEqual(first.usage,{input:900,output:71,cached:540});
  assert(!JSON.stringify(first).includes('不得保留'));
  console.log('原生流式解析器的独立用量帧已归属当前请求，实报 540/900，输出 71。');
  assert(first.trusted && first.result.received && first.result.rendered && first.result.bodyPresent);
  assert.equal(req.tools?.length,1);
  assert.equal(req.tools[0].function.name,tool);
  assert.equal(req.tool_choice,'required');
  assert.equal(req.max_tokens,65535);
  assert.deepEqual(Object.keys(req.tools[0].function.parameters.properties),['game_content']);
  assert(req.messages.some(m=>m.role==='system'&&m.content.includes('<narrative_charter>')));
  const user=req.messages.findLastIndex(m=>m.role==='user');
  assert(user>0 && req.messages.slice(user+1).some(m=>m.role==='system'));
  assert(req.messages.every(m=>!m.tool_calls && m.role!=='tool'));
  assert(s.tokens.some(t=>t.length>0 && t.length<primary.length));
  assert(s.tokens.every(t=>primary.startsWith(t)));
  assert(s.early,'最后一帧前未见正文');
  assert.deepEqual(s.tools,[]);assert.equal(s.actions,0);
  assert.deepEqual(s.received,[[s.size-1,'normal',primary]]);
  assert.deepEqual(s.rendered,s.received);
  assert.equal(s.txt,primary);assert.equal(s.reason,'');
  assert.deepEqual(s.swipes,[primary]);assert.equal(s.info,1);
  assert.equal(saved().mes,primary);
  assert.equal((await inspect()).ledgerSize,1);
  console.log('工具流提前显示，收件、渲染各一次，候选、账本、原生聊天文件一致。');
  await page.evaluate(()=>{window.__bodyProbe.delay=false;});
  const next='木窗开着，雨丝斜斜地飘了进来。';
  respond(next);
  const second=await generate('把窗户推开。',true);
  assert.equal(second.channel.path,'tool');assert(!second.lcp?.providerChanged);
  assert(calls.at(-1).messages.some(m=>m.role==='assistant'&&m.content.includes('雨线落在窗台上')));
  const more='她伸手关上了窗。';
  respond(more);
  const regenerated=await generate('',true,'regenerate');
  assert.equal(regenerated.channel?.path,'tool');assert.equal((await state()).size,s.size+2);
  assert.equal((await state()).txt,more);
  respond('雨停了，茶还冒着热气。');
  const count=calls.length;
  await page.evaluate(async()=>{
    (await import('/script.js')).setOnlineStatus('fixture');
    await window.SillyTavern.getContext().swipe.right();
  });
  await page.waitForFunction(()=>window.SillyTavern.getContext().swipe.state()==='none' &&
    window.SillyTavern.getContext().chat.at(-1)?.mes?.includes('雨停了'));
  assert.equal(calls.length,count+1);
  assert.equal((await inspect()).records[0].channel?.path,'tool');
  assert.deepEqual((await state()).swipes,[more,'雨停了，茶还冒着热气。']);
  assert.deepEqual(saved().swipes,(await state()).swipes);
  await page.evaluate(()=>window.SillyTavern.getContext().swipe.left());
  assert.equal((await state()).txt,more);
  console.log('下一轮保留普通助手历史，重生成、向右重抽、切回原候选通过。');
  respond('她坐了下来。');
  const regular=await generate('找把椅子。',false);
  assert(regular.channel?.path === 'direct' && regular.channel.reason && !calls.at(-1).tools);
  // 手动切回候选会清空上一轮基线。重新建立非流式基线以后再切换。
  assert(!regular.lcp && regular.streak===0);
  respond('她从桌边取了个杯垫。');
  const changed=await generate('杯垫呢？',true);
  assert(changed.channel?.path==='tool' && changed.lcp?.providerChanged && changed.streak===0);
  respond('她把杯垫推到桌角。');
  const continued=await generate('',true,'continue');
  assert(continued.channel?.path === 'direct' && continued.channel.reason && !calls.at(-1).tools && (await state()).txt.includes('桌角'));
  respond('已完成后台测试。');
  await page.evaluate(()=>window.SillyTavern.getContext().generateQuietPrompt({quietPrompt:'后台试验'}));
  assert.equal(calls.at(-1).type,'quiet');assert(!calls.at(-1).tools);
  await page.evaluate(()=>{
    const c=window.SillyTavern.getContext();
    c.ToolManager.registerFunctionTool({name:'fixture_clock',description:'本机测试时钟',
      parameters:{type:'object',properties:{}},action:()=>'零点',shouldRegister:()=>true});
  });
  respond('墙上的挂钟响了。');
  const other=await generate('几点了？',true);
  assert(other.channel?.path === 'direct' && other.channel.reason);assert.deepEqual(calls.at(-1).tools?.map(t=>t.function.name),['fixture_clock']);
  await page.evaluate(()=>window.SillyTavern.getContext().ToolManager.unregisterFunctionTool('fixture_clock'));
  await page.evaluate(name=>{
    const mgr=window.SillyTavern.getContext().ToolManager;
    mgr.registerFunctionTool({name,description:'已注册但本次停用的同名工具',parameters:{type:'object',properties:{}},
      action:()=>'',shouldRegister:()=>false});
  },tool);
  respond('原来的工具没有被覆盖。');
  const occupied=await generate('看看柜台。',true);
  assert(occupied.channel?.path === 'direct' && occupied.channel.reason && !calls.at(-1).tools && occupied.notes.some(n=>n.includes('同名工具')));
  assert.equal(await page.evaluate(()=>window.SillyTavern.getContext().ToolManager.tools[0]?.toFunctionOpenAI().function.name),tool);
  await page.evaluate(name=>window.SillyTavern.getContext().ToolManager.unregisterFunctionTool(name),tool);
  console.log('非流式、续写、后台和其他工具均留在原生通道，切换通道清零前缀连续计数。');
  respond('普通返回也要保留。','plain');
  const plain=await generate('再说一句。',true);
  assert.equal(plain.channel?.path,'text');assert.equal((await state()).txt,'普通返回也要保留。');
  assert.equal(plain.result.upstream,'stop');
  const beforeBlocked=await inspect(), priorCalls=calls.length;
  for (const notice of ['I’m sorry, but I can’t assist with that request.\n她把纸条递了过去。', '服务端说明。'.repeat(58)+'本轮结束。']) {
    respond(notice,'filtered');
    const blocked=await generate('查看回执。',true);
    await page.waitForTimeout(560);
    assert.equal(blocked.channel.path,'text');
    assert.equal(blocked.result.upstream,'blocked');
    assert.equal(blocked.result.classification,'provider_blocked');
    assert.equal(blocked.channel.filtered,true);
    assert.equal(blocked.retry,undefined);
    assert.equal((await inspect()).ledgerSize,beforeBlocked.ledgerSize);
    assert.equal((await state()).txt,notice);
    assert.equal(saved().mes,notice);
    assert(!JSON.stringify(blocked).includes(notice));
    assert(await page.evaluate(()=>window.__bodyProbe.parse===SillyTavern.getContext().ToolManager.parseToolCalls));
  }
  assert.equal(calls.length,priorCalls+2);
  await page.evaluate(()=>window.__heminiPanelRuntime.getProtocol().open('health'));
  const noticeText=await page.locator('#hemini-protocol-host .detail').innerText();
  assert(noticeText.includes('content_filter') && noticeText.includes('已请求工具') &&
    noticeText.includes('服务端拦截') && noticeText.includes('无法确认只有服务提示') && !noticeText.includes('有正文'));
  await shot('19-服务端结束标记');
  await page.locator('#hemini-protocol-host [data-p="close"]').click();
  console.log('有后文的道歉和非模板过滤说明保留原文，不重试、不记成功楼，解析器已还原。');
  respond('已收到前半句，后面','broken');
  const broken=await generate('接下来呢？',true);
  assert(broken.channel?.incomplete);
  assert.equal(broken.result.classification,'length_limit');
  assert.equal(broken.result.upstream,'length');
  assert.equal((await state()).txt,'已收到前半句，后面');
  assert.equal(saved().mes,'已收到前半句，后面');
  const apology='I’m sorry, but I can’t assist with that request.';
  respond(apology,'normal',more);
  const n=calls.length;
  await generate('把窗户关好。',true);
  await page.waitForFunction(()=>window.SillyTavern.getContext().swipe.state()==='none' &&
    window.__heminiPanelRuntime.getProtocol().snapshot().records[0]?.retry==='received');
  await page.waitForTimeout(550);
  assert.equal(calls.length,n+2);
  assert.deepEqual(calls.slice(n).map(x=>x.type),['normal','swipe']);
  assert(calls.slice(n).every(x=>x.tools?.[0].function.name===tool));
  assert.deepEqual((await state()).swipes,[more]);
  assert.equal((await state()).actions,0);
  await page.evaluate(()=>window.SillyTavern.getContext().reloadCurrentChat());
  assert.deepEqual((await state()).swipes,[more]);
  assert.equal((await state()).txt,more);
  console.log('纯文本、截断保留、原有一次同楼重试、重载存档均通过。');
  await page.evaluate(()=>{window.__bodyProbe.stop=true;});
  respond('雨水顺着斜坡流下去。没有送完的末句不应写回。');
  const before=calls.length;
  const stopped=await generate('走出门。',true);
  assert(stopped.result.stopped);
  await page.waitForTimeout(850);
  assert(!(await state()).txt.includes('没有送完'));
  assert.equal(calls.length,before+1);
  respond('停下以后，新一轮仍然正常。');
  const resumed=await generate('再走一步。',true);
  assert.equal(resumed.channel?.path,'tool');
  assert.equal((await state()).txt,'停下以后，新一轮仍然正常。');
  assert.deepEqual((await state()).tools,[]);
  const checkpoint=calls.length;
  const world=await page.evaluate(async()=>{
    const wi=await import('/scripts/world-info.js');
    const book={entries:{}},label='BodyFixture',content='展柜边放着一只浅色沙漏。';
    const row=wi.createWorldInfoEntry(label,book);
    Object.assign(row,{constant:false,order:101,key:['玻璃展柜'],content,position:0,role:0,probability:100,
      vectorized:false,selective:false,disable:false});
    wi.worldInfoCache.set(label,book);
    wi.selected_world_info.push(label);
    const rt=window.__heminiPanelRuntime,c=window.SillyTavern.getContext();
    rt.getProtocol().setConfig({world:true});
    rt.setSummaryConfig({batchSize:6,keepRecent:4,autoEnabled:true,modelMode:'main'});
    c.chatCompletionSettings.reasoning_effort='low';
    c.eventSource.once(c.eventTypes.MESSAGE_RECEIVED,id=>{
      window.__bodyProbe.readBack=c.chat[id]?.mes?.includes('沙漏');
    });
    return content;
  });
  respond('她拿起沙漏，颠倒过来。');
  const active=await generate('走到玻璃展柜前。',true);
  const wire=calls.at(-1);
  assert.equal(active.channel?.path,'tool');
  assert.equal(wire.custom_include_body,'reasoning_effort: low');
  assert(await page.evaluate(()=>window.__bodyProbe.readBack));
  assert.equal(wire.messages.filter(m=>m.content===world).length,1);
  assert(wire.messages.findIndex(m=>m.content===world&&m.role==='system')>wire.messages.findLastIndex(m=>m.role==='user'));
  respond('{"volume_summary":"茶馆里落过一阵雨。","ledger":{"timePlace":"茶馆"}}','plain');
  await page.waitForFunction(()=>{
    const b=window.__heminiPanelRuntime.getSummaryEngine().getBadge();
    return b.volumeCount===1&&!b.busy;
  });
  assert.equal(calls.length,checkpoint+2);
  assert.equal(calls.at(-1).type,'quiet');
  assert(!calls.at(-1).tools);
  assert.equal(await page.evaluate(()=>window.SillyTavern.getContext().chat.filter(m=>m.extra?.hemini_archive&&m.is_system).length),6);
  await page.evaluate(()=>window.__heminiPanelRuntime.setSummaryConfig({autoEnabled:false}));
  await page.evaluate(()=>window.SillyTavern.getContext().reloadCurrentChat());
  await page.waitForFunction(()=>window.__heminiPanelRuntime.getSummaryEngine().getBadge().volumeCount===1);
  assert(await page.evaluate(()=>window.SillyTavern.getContext().extensionPrompts.hemini_memory_summary?.value?.includes('一阵雨')));
  console.log('工具楼触发自动归档，后台独立总结，重载后六楼归档仍在，世界书仍按规则后置。');

  await page.evaluate(()=>{
    const c=window.SillyTavern.getContext();
    c.ToolManager.registerFunctionTool({name:'mvu_VariableUpdate',description:'变量接入测试',
      parameters:{type:'object',properties:{}},action:()=>'完成',shouldRegister:()=>true});
  });
  respond('桌上的茶已经凉了。');
  const mvu = await generate('打开抽屉。',true);
  assert(mvu.trusted && mvu.channel.reason.includes('其他工具'));
  assert.deepEqual(calls.at(-1).tools.map(t=>t.function.name),['mvu_VariableUpdate']);
  assert(calls.at(-1).messages.some(m=>m.role==='system'&&m.content.includes('<narrative_charter>')));
  const enabled = await page.evaluate(()=>{
    const c=window.SillyTavern.getContext();
    c.ToolManager.unregisterFunctionTool('mvu_VariableUpdate');
    const p=window.__bodyProbe;
    p.wait=[];
    c.eventSource.on(c.eventTypes.STREAM_TOKEN_RECEIVED,async text=>{
      const node = document.querySelector('[data-hemini-wait]');
      if (!text && p.wait && node) {
        p.wait.push(node.textContent);
        if (p.wait.length===2) {
          await new Promise(resolve=>setTimeout(resolve,1250));
          p.wait.push(node.textContent);
        }
      } else if (text && p.wait && !p.firstText) p.firstText=node?'残留':'已移除';
    });
    return c.extensionSettings.tavern_helper?.render?.allow_streaming;
  });
  console.log('工具注册模拟 MVU 时主对话保留总纲。酒馆助手允许流式渲染',enabled);
  assert.equal(enabled,true);
  const txt='茶香淡了下来。\n<options>\n<option>拿起杯子</option>\n<option>叫她进来</option>\n<option>走到窗边</option>\n\x60\x60\x60html\n</script>\n\x60\x60\x60\n</options>';
  respond(txt,'batch');
  const batchJob=generate('再等一会。',true);
  await page.locator('[data-hemini-wait]').waitFor({state:'visible',timeout:4000}).catch(()=>{});
  await shot('16-等待');
  const batch=await batchJob;
  const progress=await page.evaluate(()=>({frames:window.__bodyProbe.wait,first:window.__bodyProbe.firstText}));
  assert.equal(batch.channel.path,'tool');assert.equal(batch.channel.updates,1);
  assert(progress.frames.length>=3 && progress.frames[0]!==progress.frames[1] && progress.frames[1]!==progress.frames[2],
    '应显示真实帧数与秒表 '+JSON.stringify(progress));
  assert.equal(progress.first,'已移除');
  assert.equal(await page.locator('[data-hemini-wait]').count(),0);
  assert(!/正在接收工具正文|次回传|hemini-wait/.test(JSON.stringify(saved())));
  console.log('整包首字前的楼内回传提示',progress);
  const deck=page.locator('#chat .mes.last_mes .mes_text [data-hemini-deck]');
  const opts=deck.locator('.opt'),input=page.locator('#send_textarea');
  await deck.waitFor({state:'visible'});
  assert.equal(await opts.count(),3);
  await page.evaluate(async ()=>{
    const c=window.SillyTavern.getContext(),id=c.chat.length-1;
    c.updateMessageBlock(id,c.chat[id]);
    await c.eventSource.emit(c.eventTypes.MESSAGE_UPDATED,id);
  });
  await deck.waitFor({state:'visible'});
  assert.equal(await deck.count(),1);
  const rawView=await page.locator('#chat .mes.last_mes .mes_text').evaluate(e=>[e.querySelectorAll('iframe,pre,code').length,e.innerText]);
  assert(!rawView[0] && !/\.kind\[|\.mode:hover|\x60{3}|<script|<style/.test(rawView[1]));
  assert.equal(await opts.count(),3);
  await shot('17-重绘选项');
  const n0=calls.length;
  await input.fill('已有草稿');
  await opts.first().click();
  assert.equal(await input.inputValue(),'已有草稿');
  await deck.locator('[data-mode="append"]').click();await opts.first().click();
  assert.equal(await input.inputValue(),'已有草稿\n拿起杯子');
  await deck.locator('[data-mode="replace"]').click();await opts.nth(1).click();
  assert.equal(await input.inputValue(),'叫她进来');
  assert.equal(await deck.locator('.picked .stamp').innerText(),'已填入');
  assert.equal(calls.length,n0);
  await input.fill('');
  await deck.locator('[data-mode="send"]').click();
  respond('窗外的雨停了。');
  await page.evaluate(async()=>{(await import('/script.js')).setOnlineStatus('fixture');});
  await opts.last().click();
  await page.waitForFunction(()=>window.SillyTavern.getContext().chat.at(-1)?.mes?.includes('窗外的雨停了'));
  assert.equal(calls.length,n0+1);
  assert(calls.at(-1).messages.some(m=>m.role==='user'&&m.content.includes('走到窗边')));
  assert.equal(await page.locator('#chat [data-hemini-deck]').count(),0);
  console.log('真实 MESSAGE_UPDATED 重绘后无代码围栏或 iframe，保护草稿、追加、填入、打戳和单次发送通过。');
  await page.waitForFunction(()=>window.__heminiPanelRuntime.getProtocol().snapshot().records[0]?.result?.ended);
  const settingButton = key => page.locator('#hemini-settings-host [data-act="'+key+'"]');
  const tools = async () => {
    await page.evaluate(()=>window.__heminiPanelRuntime.open());
    await settingButton('tab|tools').click();
  };
  const toggle = key => settingButton('protocol|flag|'+key).click();
  const closeTools = () => settingButton('close').click();
  const close = () => page.locator('#hemini-protocol-host [data-p="close"]').click();
  await tools();
  assert.match(await page.locator('#hm-detail [data-setting="toolBody"] small').innerText(), /酒馆函数调用已开启/);
  assert.equal(await page.locator('#hm-detail .sec-lbl').filter({hasText:/Neon/}).count(),0);
  // 生成结束后面板仍会刷新。一次读取当前五个开关，避免下一次取尺寸时复用已移除的按钮。
  const flags={toolBody:true,toolForms:true,toolSession:false,toolContext:false,forwardEffort:true};
  const shown=await page.locator('#hm-detail').evaluate((body,keys)=>{
    body.querySelector('[data-setting="toolSession"]').scrollIntoView({block:'center',behavior:'instant'});
    const box=body.getBoundingClientRect();
    return keys.map(key=>{
      const btn=body.querySelector('[data-act="protocol|flag|'+key+'"]'), rect=btn.getBoundingClientRect();
      return [key,btn.getAttribute('aria-checked'),rect.height>0 && rect.top>=box.top && rect.bottom<=box.bottom];
    });
  },Object.keys(flags));
  assert.deepEqual(shown,Object.entries(flags).map(([key,on])=>[key,String(on),true]));
  await shot('20-工具正文开关');
  await toggle('toolBody');
  assert(await settingButton('protocol|flag|toolForms').isEnabled(),'表单精简独立于工具正文');
  assert(!await settingButton('protocol|flag|toolContext').isEnabled());
  await closeTools();
  assert.equal((await inspect()).config.toolBody,false);
  await page.evaluate(()=>{window.SillyTavern.getContext().chatCompletionSettings.reasoning_effort='max';});
  respond('桌上的时钟又响了一声。');
  const direct=await generate('再看看。',true);
  assert(!calls.at(-1).tools && !calls.at(-1).tool_choice);
  assert.equal(direct.channel.path,'direct');
  assert.equal(calls.at(-1).custom_include_body,'reasoning_effort: high');
  assert.equal(direct.effort,'high');
  assert(direct.lcp?.providerChanged);
  await tools();await toggle('forwardEffort');await toggle('toolBody');await closeTools();
  respond('桌上的时钟停了。','batch');
  const all=await generate('停一下。',true);
  assert.equal(all.channel.path,'tool');
  assert(!calls.at(-1).custom_include_body);
  await page.evaluate(()=>window.__heminiPanelRuntime.getProtocol().open('health'));
  assert((await page.locator('#hemini-protocol-host .detail').innerText()).includes('工具正文 · 整段到达'));
  await page.waitForTimeout(300); await shot('18-工具诊断'); await close();
  console.log('切回直出后 max 按 high 独立传递，关闭强度传递不影响工具正文，诊断识别整段回传。');
  // 由真实 WI 引擎组装紧跟玩家的 user 资料，不在请求拦截器里伪造消息。
  const contextValue=await page.evaluate(async()=>{
    const wi=await import('/scripts/world-info.js');
    const label='ContextFixture', book={entries:{}},row=wi.createWorldInfoEntry(label,book);
    Object.assign(row,{constant:true,order:91,key:[],content:'靠窗的那张桌子没人坐。',position:4,role:1,depth:0,
      selective:false,vectorized:false,disable:false,probability:100});
    wi.worldInfoCache.set(label,book);
    wi.selected_world_info.push(label);
    return row.content;
  });
  const ask='看一眼窗边。',answer='她在桌边放下了一只茶壶。';
  assert.equal((await inspect()).config.toolContext,false);
  await tools();await toggle('toolContext');await closeTools();
  respond(answer);
  const scoped=await generate(ask,true);
  const packed=calls.at(-1),ix=packed.messages.findIndex(m=>m.content===ask&&m.role==='user');
  assert.equal(scoped.channel.path,'tool');
  assert.equal(scoped.channel.sources,1,JSON.stringify([scoped.channel,scoped.layout.map(x=>[x.role,x.source,x.chars])]));
  assert.equal(packed.tools.length,2);assert.equal(packed.tool_choice.function.name,tool);
  assert(ix>0&&packed.messages[ix+1].tool_calls[0].function.name==='context');
  assert.equal(packed.messages[ix+2].role,'tool');
  assert.equal(packed.messages[ix+2].tool_call_id,packed.messages[ix+1].tool_calls[0].id);
  assert.equal(packed.messages[ix+2].content,contextValue);
  assert.equal(packed.messages.filter(m=>m.content===contextValue).length,1);
  assert.equal(packed.messages.filter(m=>m.tool_calls).length,1);
  assert.equal((await state()).txt,answer);
  assert.equal(saved().mes,answer);
  await page.evaluate(()=>window.__heminiPanelRuntime.getProtocol().open('health'));
  assert((await page.locator('#hemini-protocol-host .detail').innerText()).includes('本轮世界书 · 单独传递'));
  await close();await tools();await toggle('toolContext');await closeTools();
  respond('她朝窗外指了指。');
  const ordinary=await generate('再看一眼窗外。',true), rawRequest=calls.at(-1);
  assert.equal(ordinary.channel.path,'tool');
  assert(!ordinary.channel.sources&&ordinary.lcp?.providerChanged&&!ordinary.streak);
  assert.equal(rawRequest.tools.length,1);assert.equal(rawRequest.tool_choice,'required');
  assert.equal(rawRequest.messages.filter(m=>m.content===contextValue&&m.role==='user').length,1);
  assert(!rawRequest.messages.some(m=>m.tool_calls||m.role==='tool'));
  assert(rawRequest.messages.some(m=>m.content===answer&&m.role==='assistant'));
  assert.equal((await inspect()).config.toolContext,false);
  await page.evaluate(async()=>{
    const wi=await import('/scripts/world-info.js'),idx=wi.selected_world_info.indexOf('ContextFixture');
    if (idx>=0) wi.selected_world_info.splice(idx,1);
  });
  console.log('真实深度 0 世界书已与玩家发言分离，开关恢复原格式，原生正文写入和后续历史通过。');
  if (process.env.HEMINI_TEST_TIMEOUT) {
    // 仅在临时测试页将本机合成的工具回包分时交给 ST，真实等待 60 秒，验证 40 秒旧定时器不误杀。
    const start=calls.length, slowText='窗玻璃上的雾散了。';
    respond(apology,'batch',slowText);
    await page.evaluate(()=>{
      const saved=window.fetch;
      window.__bodyProbe.wait=null;
      window.restoreSlowFixture=()=>{window.fetch=saved;delete window.restoreSlowFixture;};
      window.fetch=async function(url,init){
        const res=await saved.call(this,url,init);
        if(!String(url).endsWith('/api/backends/chat-completions/generate') ||
          typeof init?.body!=='string'||JSON.parse(init.body).type!=='swipe')return res;
        const bytes=new Uint8Array(await res.arrayBuffer());
        const empty=new TextEncoder().encode('data: {"choices":[{"index":0,"delta":{}}]}\n\n');
        return new Response(new ReadableStream({
          start(ctrl){
            const timers=[45000].map(ms=>setTimeout(()=>ctrl.enqueue(empty),ms));
            timers.push(setTimeout(()=>{ctrl.enqueue(bytes);ctrl.close();},60000));
            init.signal?.addEventListener('abort',()=>{timers.forEach(clearTimeout);ctrl.error(new DOMException('Stopped','AbortError'));},{once:true});
          }
        }),{headers:{'Content-Type':'text/event-stream'}});
      };
    });
    try {
      await generate('在窗前等雨停。',true);
      await page.waitForFunction(()=> {
        const r=window.__heminiPanelRuntime.getProtocol().snapshot().records[0];
        return r.background && ['received','timeout','failed','interrupted'].includes(r.retry);
      },null,{timeout:75000});
      const result=(await inspect()).records[0];
      assert(result.retry==='received' && result.channel.path==='tool' && result.result.firstTextMs>=59000,
        JSON.stringify([result.retry,result.channel,result.result]));
      assert.equal(calls.length,start+2);assert.equal(saved().mes,slowText);
      assert.deepEqual(saved().swipes,[slowText]);
      assert.equal(await page.locator('[data-hemini-wait]').count(),0);
      console.log('实时时钟下的同楼自动重抽到达并写入原候选组，首帧、首字毫秒',result.result.firstFrameMs,result.result.firstTextMs);
    } finally { await page.evaluate(()=>window.restoreSlowFixture()); }
  }
  await page.evaluate(()=>{
    const c=window.SillyTavern.getContext();
    c.eventSource.once(c.eventTypes.STREAM_TOKEN_RECEIVED,async()=>{
      window.__bodyProbe.stopWait=!!document.querySelector('[data-hemini-wait]');
      c.stopGeneration();
    });
  });
  respond('玩家点停后不应追写这段。','batch');
  const aborted=await generate('等一下。',true);
  await page.waitForTimeout(300);
  assert(await page.evaluate(()=>window.__bodyProbe.stopWait));
  assert.equal(await page.locator('[data-hemini-wait]').count(),0);
  assert(aborted.result.stopped && aborted.channel.path==='stopped');
  assert(await page.evaluate(()=>window.__bodyProbe.parse===SillyTavern.getContext().ToolManager.parseToolCalls));
  assert(!(await state()).txt.includes('不应追写这段'));
  console.log('首帧到达即点停，临时提示移除且没有追写正文。');
  assert.equal(errors.length,0,'测试页报错 '+JSON.stringify(errors));
  console.log('点停不会追写，下一轮正常。浏览器确认未转义的 $ 选择器报错。共',calls.length,'次合成请求。');
}
