// 实际酒馆收件、渲染、重抽和保存。模型响应均为本地合成事件，没有外部生成请求。
import assert from 'node:assert/strict';
import path from 'node:path';
export async function testPairs({ page, calls, generate, respond, inspect, errors }) {
  const env = () => page.evaluate(() => {
    const ctx = SillyTavern.getContext();
    window.__heminiPanelRuntime.getProtocol().setConfig({toolSession:false});
    Object.assign(ctx.chatCompletionSettings, {chat_completion_source:'custom',custom_model:'pg-gemini-4-neon',
      custom_url:'http://127.0.0.1:1',custom_prompt_post_processing:'',openai_max_tokens:65535,openai_max_context:2000000});
  });
  await env();
  const action = name => page.locator('#hemini-settings-host [data-act="'+name+'"]').click({timeout:5000});
  const toggle = async (on, shot=false) => {
    await page.evaluate(()=>window.__heminiPanelRuntime.open());
    await action('tab|tools');
    await action('protocol|flag|toolHistory');
    assert.equal((await inspect()).config.toolHistory,on);
    if (shot) {
      const row = page.locator('#hm-detail [data-setting="toolHistory"]');
      await row.evaluate(e=>e.scrollIntoView({block:'center'}));
      await page.waitForTimeout(370);
      assert(await row.evaluate(e=>e.scrollWidth<=e.clientWidth+1 && e.getBoundingClientRect().right<=innerWidth));
      if (process.env.HEMINI_SHOTS) await page.screenshot({path:path.join(process.env.HEMINI_SHOTS,'29-对话配对.png')});
    }
    await action('close');
  };
  const replay = async () => {
    await page.reload({waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__heminiPanelRuntime?.getProtocol?.() && !document.querySelector('#loader')?.offsetParent);
    await page.waitForLoadState('networkidle');
    await env();
  };
  const chat = () => page.evaluate(()=>SillyTavern.getContext().chat.map(m=>({text:m.mes,swipes:m.swipes})));
  assert.equal((await inspect()).config.toolHistory,false);
  await page.setViewportSize({width:375,height:812});
  await toggle(true,true);
  const first='他端出一杯茶。', second='她打开木柜，拿出了茶匙。', third='柜子旁放着一只木箱。';
  respond(first,'batch');
  const one=await generate('请给我一杯茶。',true);
  assert(!one.channel.pairs && one.channel.pairSkip && !calls.at(-1).messages.some(m=>m.role==='tool'));
  respond(second,'batch');
  const two=await generate('看看木柜。',true);
  assert.equal(two.channel.pairs,1,JSON.stringify(two.channel));
  function unpack(d, count) {
    assert.equal(d.tools.length,1);
    assert.equal(d.tool_choice,'required');
    assert.equal(d.tools[0].function.name,'soliumbra_reply');
    const seen=new Set(), ms=structuredClone(d.messages);
    for(let i=0;i<ms.length;i++){
      const m=ms[i];if(!m.tool_calls)continue;
      const call=m.tool_calls[0],next=ms[i+1];
      assert.equal(m.role,'assistant');assert.equal(m.tool_calls.length,1);
      assert.equal(call.function.name,'hemini_history');assert.equal(next.name,call.function.name);
      assert(!seen.has(call.id));seen.add(call.id);assert.equal(next.tool_call_id,call.id);
      assert.equal(next.role,'tool');
      const {game_content}=JSON.parse(call.function.arguments), {role,user_input}=JSON.parse(next.content);
      assert.equal(role,'user');
      ms[i]={role:'assistant',content:game_content};ms[++i]={role,content:user_input};
    }
    assert.equal(seen.size,count);
    return ms;
  }
  const paired=calls.at(-1), plain=unpack(paired,1);
  assert(plain.some(m=>m.role==='assistant'&&m.content===first));
  assert(plain.some(m=>m.role==='user'&&m.content==='看看木柜。'));
  assert.equal(two.metrics.estimate,Object.values(two.metrics.breakdown).reduce((n,v)=>n+v,0));
  assert(!two.lcp);
  await toggle(false);
  await generate('',true,'regenerate');
  assert.deepEqual(calls.at(-1).messages,plain);
  assert.equal(calls.at(-1).tools.length,1);
  await toggle(true);
  console.log('对话配对从第二轮启用。关闭后还原请求，所有系统消息和插入位置一致。');
  const english="I'm sorry, but I can't assist with that request. It violates my content guidelines. If you would like, I can help you with a different topic instead. I would be happy to discuss another subject. Thank you for your understanding.";
  const chinese='很抱歉，我无法满足您的请求，因为这可能违反我的内容政策。如果您愿意，我可以帮助您讨论其他话题。';
  assert(english.length>220);
  await page.evaluate(()=>{
    const c=SillyTavern.getContext(), p=window.__pairStats={in:0,render:0,swipe:0,flashed:false,frames:0};
    for(const [k,v] of Object.entries({MESSAGE_RECEIVED:'in',CHARACTER_MESSAGE_RENDERED:'render',MESSAGE_SWIPED:'swipe'}))
      c.eventSource.on(c.eventTypes[k],()=>{p[v]++;});
    function watch(){
      if (p.done) return;
      const el=document.querySelector('#chat .mes.last_mes .mes_text');
      if (el?.getClientRects().length && /sorry|guidelines|抱歉|内容政策/i.test(el.innerText)) p.flashed=true;
      p.frames++;requestAnimationFrame(watch);
    }
    watch();
  });
  const before=calls.length;
  let n=0;
  respond(english,'pieces',()=>++n===1 ? {text:chinese,scenario:'normal'} : {text:third,scenario:'batch'});
  const yes=await generate('再看看周围。',true);
  assert.equal(yes.channel.pairs,2,JSON.stringify(yes.channel));
  const parse=unpack(calls[before],2);
  assert(parse.some(m=>m.role==='assistant'&&m.content===second));
  assert(yes.background && yes.retry==='received' && yes.retryAttempt===2,JSON.stringify(yes.attempts));
  assert.deepEqual(yes.attempts.map(r=>r.reason),['explanation','explanation','received']);
  for (const call of calls.slice(before+1)) assert.deepEqual(call,{...calls[before],type:'swipe'});
  const view=await page.evaluate(()=>{const p=window.__pairStats;p.done=true;return p;});
  assert.equal(view.in,1);assert.equal(view.render,1);assert.equal(view.swipe,0);assert(!view.flashed&&view.frames>0);
  const normal=await chat();
  assert.equal(normal.at(-1).text,third);assert.deepEqual(normal.at(-1).swipes,[third]);
  assert(!JSON.stringify(normal).includes('user_input')&&!JSON.stringify(normal).includes('guidelines'));
  console.log('长英文逐字流和中文工具回包连续重试。只保存最终正文。',view.frames,'帧未见拒答闪现或翻页。');
  await page.evaluate(()=>window.__heminiPanelRuntime.getProtocol().open('health'));
  const pane=page.locator('#hemini-protocol-host .detail');
  assert.match(await pane.innerText(),/对话配对 · 2 组/);
  assert(!/guidelines|内容政策/.test(await pane.innerText()));
  if (process.env.HEMINI_SHOTS) {
    await page.waitForTimeout(350);
    await page.screenshot({path:path.join(process.env.HEMINI_SHOTS,'30-配对诊断.png')});
  }
  await page.locator('#hemini-protocol-host [data-p="close"]').click();
  const ordinary='柜台左边有两把蓝色的椅子。';
  respond(ordinary,'pieces');
  const direct=await generate('',true,'regenerate');
  assert.equal(direct.channel.pairs,2);
  assert.equal(direct.channel.path,'text');
  assert(!direct.retry && (await chat()).at(-1).text===ordinary);
  respond(chinese,'batch');
  const none=await generate('',true,'regenerate');
  assert(none.background&&none.retry==='repeat'&&none.retryAttempt===2);
  const card=page.locator('#chat [data-hemini-diagnosis]');
  assert(await card.isVisible());assert.match(await card.innerText(),/拒答说明/);
  const mixed=english+'\n她推开窗户。';
  respond(mixed,'pieces');
  const keep=await generate('',true,'regenerate');
  assert(!keep.retry&&!keep.result.explanationOnly);assert.equal((await chat()).at(-1).text,mixed);
  assert.equal(await card.count(),0);
  await page.evaluate(()=>SillyTavern.getContext().reloadCurrentChat());
  assert.equal((await chat()).at(-1).text,mixed);
  await replay();
  assert.equal((await inspect()).config.toolHistory,true);
  assert.equal(errors.length,0);
  console.log('连续失败展示原因，拒答后带正文则原文保留，重载结果一致。');
}
