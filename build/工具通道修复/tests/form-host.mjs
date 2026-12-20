// 只在临时酒馆中运行。使用真实世界书引擎、表单开场、酒馆事件与候选组。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { opening, submission, worldText } from './form-history.mjs';
export async function testForms({page, calls, inspect, generate, respond, useHelper}) {
  assert(useHelper);
  const state=()=>page.evaluate(()=>{
    const c=SillyTavern.getContext(),m=c.chat.at(-1);
    return { len:c.chat.length, first:c.chat[0]?.mes,player:c.chat[1]?.mes,last:m?.mes,
      options:m?.swipes,rendered:document.querySelector('#chat .mes.last_mes .mes_text')?.textContent?.trim(),
      count:{...window.__formEvents}, registered:c.ToolManager.tools.length };
  });
  const open=target=>page.evaluate(t=>window.__heminiPanelRuntime.getProtocol().open(t),target);
  const btn=key=>page.locator('#hemini-protocol-host [data-p="'+key+'"]');
  const control=key=>page.locator('#hemini-settings-host [data-act="'+key+'"]');
  const tools=async()=>{
    await page.evaluate(()=>window.__heminiPanelRuntime.open());
    await control('tab|tools').click();
  };
  const form=control('protocol|flag|toolForms');
  const init=await page.evaluate(async({opening,worldText})=>{
    const c=SillyTavern.getContext(),p=window.__heminiPanelRuntime.getProtocol();
    Object.assign(c.chatCompletionSettings,{chat_completion_source:'custom',custom_model:'pg-gemini-4-neon',
      custom_url:'http://127.0.0.1:1',custom_prompt_post_processing:'',openai_max_tokens:65535,openai_max_context:2000000});
    const wi=await import('/scripts/world-info.js');
    const label='FormFixture', book={entries:{}},row=wi.createWorldInfoEntry(label,book);
    Object.assign(row,{constant:true,order:91,key:[],content:worldText,position:4,role:1,depth:0,
      selective:false,vectorized:false,disable:false,probability:100});
    wi.worldInfoCache.set(label,book);
    wi.selected_world_info.push(label);
    const m=c.chat[0];c.chat.splice(1);m.mes=opening;m.swipes=[opening];m.swipe_id=0;
    if(m.swipe_info)m.swipe_info=m.swipe_info.slice(0,1);
    await c.saveChat();
    const count=window.__formEvents={received:0,rendered:0,tool:0};
    for (const [k,v] of [['MESSAGE_RECEIVED','received'],['CHARACTER_MESSAGE_RENDERED','rendered'],['TOOL_CALLS_PERFORMED','tool']])
      c.eventSource.on(c.eventTypes[k],()=>{count[v]++});
    p.action('capture');
    return p.getConfig();
  },{opening,worldText});
  await tools();assert(await form.isEnabled());
  assert.equal(init.toolForms,true,'新安装默认识别符合条件的开场表单');
  assert((await inspect()).config.toolForms);
  await control('close').click();
  const verify=(packet,r)=>{
    const items=packet.messages, index=items.findIndex(m=>m.tool_calls?.[0]?.function?.name==='soliumbra_reply');
    assert(index>0,JSON.stringify([r?.channel,items.map(m=>[m.role,m.content?.length])]));
    const call=items[index].tool_calls[0],v=items[index+1];
    assert.equal(items[index-1].role,'user');assert.equal(items[index-1].content,worldText);
    assert.equal(v.role,'tool');assert.equal(v.tool_call_id,call.id);
    assert.deepEqual(JSON.parse(v.content),{role:'user',user_input:submission});
    const clean=JSON.parse(call.function.arguments).game_content;
    assert(clean.includes('选一张桌子')&&!clean.includes('<script>')&&!clean.includes('<style>'));
    assert.equal(packet.tools.length,1);assert.equal(packet.tool_choice,'required');
    assert.equal(r.channel.form,true);assert.equal(r.channel.path,'tool');
    assert(!r.lcp&&!r.streak);
    assert(!JSON.stringify(r.preview||{}).includes('蓝色'));
    assert.equal(r.layout[index+1].source,'玩家提交');
  };
  const reply='她把蓝色的桌牌放在了窗边。';
  respond(reply);
  const first=await generate(submission,true);
  verify(calls.at(-1),first);
  const s=await state();
  assert.equal(s.len,3);assert.equal(s.first,opening);assert.equal(s.player,submission);
  assert.deepEqual(s.count,{received:1,rendered:1,tool:0});assert.equal(s.registered,0);
  assert.equal(s.last,reply);assert(s.rendered.includes('蓝色'));assert.deepEqual(s.options,[reply]);
  const shoot=async name=>{
    if(!process.env.HEMINI_SHOTS)return;
    fs.mkdirSync(process.env.HEMINI_SHOTS,{recursive:true});
    await page.locator('#hemini-protocol-host dialog[open]').evaluate(async el=>{
      await Promise.allSettled(el.getAnimations({subtree:true})
        .filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished));
    });
    await page.screenshot({path:path.join(process.env.HEMINI_SHOTS,name+'.png')});
  };
  await open('health');
  assert((await page.locator('#hemini-protocol-host .detail').innerText()).includes('开场表单 · 已识别提交'));
  await shoot('21-表单诊断');
  await btn('close').click();
  const regen='店员重新摆好了茶具。';respond(regen);
  {
    const rec=await generate('',true,'regenerate');verify(calls.at(-1),rec);
    assert.equal((await state()).last,regen);
  }
  const more='店员又添了一杯茶。';respond(more);
  await page.evaluate(async()=>{
    (await import('/script.js')).setOnlineStatus('fixture');
    await SillyTavern.getContext().swipe.right();
  });
  await page.waitForFunction(t=>SillyTavern.getContext().swipe.state()==='none'&&SillyTavern.getContext().chat.at(-1)?.mes===t,more);
  verify(calls.at(-1),(await inspect()).records[0]);assert.deepEqual((await state()).options,[regen,more]);
  const follow='我点头，拉开椅子坐下。';
  respond('她递来一份菜单。');
  const later=await generate(follow,true),normal=calls.at(-1);
  assert(!later.channel.form);assert(normal.messages.some(m=>m.role==='user'&&m.content===follow));
  assert(normal.messages.some(m=>m.role==='assistant'&&m.content===more));assert(!normal.messages.some(m=>m.tool_calls));
  assert.equal((await state()).first,opening);
  await page.evaluate(async()=>{await SillyTavern.getContext().reloadCurrentChat()});
  const reloaded=await state();assert.equal(reloaded.first,opening);assert.equal(reloaded.player,submission);
  assert.equal(reloaded.last,'她递来一份菜单。');assert.equal(reloaded.len,5);
  await tools();await form.click();assert(!(await inspect()).config.toolForms);await control('close').click();
  await page.evaluate(()=>SillyTavern.getContext().chat.splice(1));
  respond('普通发送。');const off=await generate(submission,true);
  assert(!off.channel.form);assert(calls.at(-1).messages.some(m=>m.content===submission&&m.role==='user'));
  assert.equal((await state()).last,'普通发送。');
  await tools();await form.click();await control('close').click();
  await page.evaluate(()=>SillyTavern.getContext().chat.splice(1));respond('普通聊天。');
  const plain=await generate('只打个招呼。',true);
  assert(!plain.channel.form);assert(calls.at(-1).messages.some(m=>m.role==='user'&&m.content==='只打个招呼。'));
  await page.evaluate(()=>SillyTavern.getContext().chat.splice(1));
  const notice='I’m sorry, but I can’t assist with that request.';
  const receipt='blockReason: PROHIBITED_CONTENT\nblockReasonMessage: Your prompt may violate a policy. Send feedback at https://example.google.com/test';
  const success='店员点头，收好了订单。';
  const waitRetry=status=>page.waitForFunction(status=>{
    const r=window.__heminiPanelRuntime.getProtocol().snapshot().records[0];
    return SillyTavern.getContext().swipe.state()==='none' && r.retry===status;
  },status,{timeout:10000});
  const begin=calls.length;
  let tries=0;
  respond(receipt,'filtered',()=>++tries===1 ? {text:notice,scenario:'filtered'} : {text:success,scenario:'batch'});
  await generate(submission,true);await waitRetry('received');
  const saved=await state(), history=(await inspect()).records;
  assert.deepEqual(calls.slice(begin).map(r=>r.type),['normal','swipe','swipe']);
  assert(calls.slice(begin).every(r=>r.tools?.length===1&&r.tool_choice==='required'&&
    !JSON.stringify(r.messages).includes('blockReason')&&JSON.parse(r.messages.find(m=>m.role==='tool').content).user_input===submission));
  assert(history.every(r=>r.channel.form&&r.retry==='received'&&r.retryAttempt===2));
  assert.equal(history[0].channel.path,'tool');
  assert(history.slice(1).every(r=>r.result.classification==='provider_blocked'&&r.channel.filtered));
  assert.equal(saved.len,3);assert.equal(saved.first,opening);assert.equal(saved.player,submission);
  assert.deepEqual(saved.options,[receipt,notice,success]);assert.equal(saved.last,success);
  await open('health');
  assert((await page.locator('#hemini-protocol-host .detail').innerText()).includes('2 / 2 · 已收到新回复'));
  await shoot('22-PG重试诊断');
  await btn('close').click();
  await page.evaluate(()=>SillyTavern.getContext().reloadCurrentChat());
  assert.deepEqual((await state()).options,saved.options);
  await page.evaluate(()=>SillyTavern.getContext().chat.splice(1));
  const n=calls.length;
  respond(notice,'filtered');
  await generate(submission,true);await waitRetry('repeat');
  await page.waitForTimeout(580);
  const blocked=(await inspect()).records[0];
  assert(blocked.channel.form&&blocked.channel.filtered);
  assert.equal(blocked.result.classification,'provider_blocked');
  assert.equal(blocked.retryAttempt,2);
  assert.deepEqual((await state()).options,[notice,notice,notice]);
  assert.equal((await state()).last,notice);
  assert.equal(calls.length,n+3);
  respond(success,'batch');
  const retry=await generate('',true,'regenerate');
  verify(calls.at(-1),retry);
  assert.equal(calls.length,n+4);
  const fresh=await state();
  assert.equal(fresh.last,'店员点头，收好了订单。');
  assert.equal(fresh.first,opening);assert.equal(fresh.player,submission);assert.equal(fresh.len,3);
  console.log('开场表单实机通过，覆盖默认开启、首次提交、重新生成、向右重抽、普通下一轮、重载、关闭、手打输入、两次重试成功与封顶、诊断计数和手动重生成。');
}
