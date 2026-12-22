// 只在临时酒馆中运行。使用真实世界书引擎、表单开场、酒馆事件与候选组。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { opening, submission, worldText } from './form-history.mjs';
export async function testForms({page, calls, inspect, generate, respond, useHelper, compare}) {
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
  const init=await setupForm(page);
  await page.evaluate(()=>window.__heminiPanelRuntime.getProtocol().setConfig({toolSession:false}));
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
    assert.equal(r.layout[index+1].category,'turn');
    assert.equal(r.layout[index].category,'history');
    assert.equal(r.layout[index-1].category,'lore');
    assert.equal(Object.values(r.metrics.breakdown).reduce((sum,n)=>sum+n,0),r.metrics.estimate);
    assert.equal(r.metrics.breakdown.turn,r.layout[index+1].tokens);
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
    await page.locator('#hemini-protocol-host dialog[open]').evaluateAll(async ([el])=>{
      if(!el)return;
      await Promise.allSettled(el.getAnimations({subtree:true})
        .filter(a=>a.effect?.getTiming().iterations!==Infinity).map(a=>a.finished));
    });
    await page.screenshot({path:path.join(process.env.HEMINI_SHOTS,name+'.png')});
  };
  await open('health');
  assert((await page.locator('#hemini-protocol-host .detail').innerText()).includes('开场表单 · 已识别提交'));
  await shoot('21-表单诊断');
  await btn('close').click();
  // 独立运行，默认 13 条发包继续与已发布版本逐字比对。故意构造旧卷和开场同时存在的导入存档。
  if (process.env.HEMINI_TEST_ARCHIVE === '1') {
    const fact = '桌号牌背面贴着半片银杏叶。';
    await page.evaluate(fact => {
      const c = SillyTavern.getContext(), p = window.__heminiPanelRuntime.getProtocol();
      c.chatMetadata.hemini_summary = { version:1, ledger:{timePlace:'老茶室。'.repeat(450)},
        volumes:[{id:'one',from:1,to:1,summary:fact}] };
      p.setConfig({ memory:'focus' });
      p.action('models');
    },fact);
    const url = new URL(page.url()).origin + '/fixture/v1';
    await page.locator('[data-model-toggle="embed"]').click();
    for (const [k,v] of [['url',url],['model','test-embed'],['key','test-local-test-embed']])
      await page.locator('[data-connection="embed-'+k+'"]').fill(v);
    await page.locator('[data-model="save"]').click();
    await page.keyboard.press('Escape');
    respond('新倒的茶还有点烫。','usage');
    const archived = await generate('',true,'regenerate'), pair = calls.at(-1);
    verify(pair, archived);
    assert.equal(archived.semantic?.pool,1);
    const assertTail = packet => {
      const last = packet.messages.findLastIndex(m=>m.role!=='system');
      assert.equal(packet.messages[last].role,'tool');
      assert.equal(packet.messages[last+1].role,'system');
      assert(packet.messages[last+1].content.includes(fact));
      assert.equal(packet.messages.filter(m=>m.content?.includes(fact)).length,1);
    };
    assertTail(pair);
    assert.equal(archived.usage?.cached,540);
    await open('health');
    assert((await page.locator('#hemini-protocol-host .detail').innerText()).includes('60.0%'));
    await shoot('23-模拟回执与表单');
    await btn('close').click();
    await page.evaluate(()=>window.__heminiPanelRuntime.getProtocol().setConfig({toolContext:true}));
    await page.route(url+'/embeddings',async route=>{
      await new Promise(resolve=>setTimeout(resolve,1400));
      await route.fulfill({json:{data:[]}}).catch(()=>{});
    });
    const ask='请回顾第 1 卷。';
    const result=await generate(ask,true), packed=calls.at(-1);
    assert.equal(result.semantic?.timeout,true);
    assert.equal(result.channel.path,'tool');
    assert.equal(result.channel.sources,1);
    const i=packed.messages.findIndex(m=>m.content===ask);
    assert.equal(packed.messages[i+1].tool_calls[0].function.name,'context');
    assert.equal(packed.messages[i+2].content,worldText);
    assertTail(packed);
    assert.equal((await state()).last,'新倒的茶还有点烫。');
    console.log('检索返回后表单仍能配对，超时后仍能传递深度 0 世界书，旧卷在工具历史后仅出现一次。');
    return;
  }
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
  assert(!later.channel.form && later.channel.formHistory);
  const smaller=opening.replace(/<(style|script)>[\s\S]*?<\/\1>/g,'');
  assert.equal(normal.messages.filter(m=>m.role==='assistant' && m.content===smaller).length,1);
  assert(!JSON.stringify(normal.messages).includes('仅客户端样式'));
  assert(normal.messages.some(m=>m.role==='user'&&m.content===follow));
  assert(normal.messages.some(m=>m.role==='assistant'&&m.content===more));assert(!normal.messages.some(m=>m.tool_calls));
  assert.equal((await state()).first,opening);
  await page.evaluate(async()=>{await SillyTavern.getContext().reloadCurrentChat()});
  const reloaded=await state();assert.equal(reloaded.first,opening);assert.equal(reloaded.player,submission);
  assert.equal(reloaded.last,'她递来一份菜单。');assert.equal(reloaded.len,5);
  await tools();await form.click();assert(!(await inspect()).config.toolForms);await control('close').click();
  const resetOpening=()=>page.evaluate(async()=>{
    const c=SillyTavern.getContext();c.chat.splice(1);await c.saveChat();await c.reloadCurrentChat();
  });
  await resetOpening();
  respond('普通发送。');const off=await generate(submission,true);
  assert(!off.channel.form);assert(calls.at(-1).messages.some(m=>m.content===submission&&m.role==='user'));
  assert.equal((await state()).last,'普通发送。');
  await tools();await form.click();await control('close').click();
  await resetOpening();respond('普通聊天。');
  const plain=await generate('只打个招呼。',true);
  assert(!plain.channel.form);assert(calls.at(-1).messages.some(m=>m.role==='user'&&m.content==='只打个招呼。'));
  await resetOpening();
  const watch=()=>page.evaluate(()=>{
    const probe=window.__retryMonitor={shown:false,changes:0,frames:0};
    function frame(){
      if(probe.done)return;
      const row=document.querySelector('#chat .mes.last_mes');
      const text=row?.querySelector('.mes_text');
      if(text?.getClientRects().length && /sorry|blockReason|抱歉|我无法|我不能|无法完成该请求|替代方案/i.test(text.innerText))probe.shown=true;
      probe.frames++;
      requestAnimationFrame(frame);
    }
    const c=SillyTavern.getContext();
    c.eventSource.on(c.eventTypes.MESSAGE_SWIPED,()=>{if(!probe.done)probe.changes++});
    frame();
  });
  const checkQuiet=async()=>{
    const result=await page.evaluate(()=>{const p=window.__retryMonitor;p.done=true;return p});
    assert(result.frames>0 && !result.changes && !result.shown,JSON.stringify(result));
    console.log('检查静默重试画面', result.frames, '帧，无提示闪现或翻页');
  };
  await watch();
  const notice='I’m sorry, but I can’t assist with that request.';
  const receipt='blockReason: PROHIBITED_CONTENT\nblockReasonMessage: Your prompt may violate a policy. Send feedback at https://example.google.com/test';
  const success='店员点头，收好了订单。';
  const waitRetry=status=>page.waitForFunction(status=>{
    const r=window.__heminiPanelRuntime.getProtocol().snapshot().records[0];
    return SillyTavern.getContext().swipe.state()==='none' && r.retry===status;
  },status,{timeout:10000});
  const begin=calls.length;
  const events={...(await state()).count};
  let tries=0;
  respond(receipt,'filtered',()=>++tries===1 ? {text:notice,scenario:'filtered'} : {text:success,scenario:'batch'});
  await generate(submission,true);await waitRetry('received');
  const saved=await state(), history=(await inspect()).records;
  assert.deepEqual(calls.slice(begin).map(r=>r.type),['normal','swipe','swipe']);
  assert(calls.slice(begin).every(r=>r.tools?.length===1&&r.tool_choice==='required'&&
    !JSON.stringify(r.messages).includes('blockReason')&&JSON.parse(r.messages.find(m=>m.role==='tool').content).user_input===submission));
  assert(history[0].background&&history[0].channel.form&&history[0].retry==='received'&&history[0].retryAttempt===2);
  assert.equal(history[0].channel.path,'tool');
  assert.deepEqual(history[0].attempts.map(a=>a.reason),['filter','apology','received']);
  assert.equal(saved.count.received,events.received+1);
  assert.equal(saved.count.rendered,events.rendered+1);
  assert.equal(saved.len,3);assert.equal(saved.first,opening);assert.equal(saved.player,submission);
  assert.deepEqual(saved.options,[success]);assert.equal(saved.last,success);
  await checkQuiet();
  await open('health');
  assert((await page.locator('#hemini-protocol-host .detail').innerText()).includes('2 / 2 · 已收到新回复'));
  await shoot('22-PG重试诊断');
  await btn('close').click();
  await page.evaluate(()=>SillyTavern.getContext().reloadCurrentChat());
  assert.deepEqual((await state()).options,saved.options);
  await resetOpening();await watch();
  const n=calls.length;
  respond(notice,'filtered');
  await generate(submission,true);await waitRetry('repeat');
  await page.waitForTimeout(580);
  const blocked=(await inspect()).records[0];
  assert(blocked.channel.form&&blocked.channel.filtered);
  assert.equal(blocked.result.classification,'provider_blocked');
  assert.equal(blocked.retryAttempt,2);
  assert.deepEqual((await state()).options,[notice]);
  assert.equal((await state()).last,notice);
  assert.equal(calls.length,n+3);
  const card=page.locator('#chat [data-hemini-diagnosis]');
  assert(await card.isVisible());
  assert((await card.innerText()).includes('模板道歉') && (await card.innerText()).includes('重试2次'));
  assert(!((await state()).rendered||'').includes('模板道歉'));
  await shoot('27-自动失败诊断');
  const original=page.locator('#chat .mes.last_mes .mes_text');
  assert(!(await original.isVisible()));
  await checkQuiet();
  await card.getByText('查看诊断详情').click();
  await btn('close').click();
  await card.getByText('查看原回复').click();
  assert.equal(await card.count(),0);
  assert(await page.locator('#chat .mes.last_mes .mes_text').isVisible());
  respond(success,'batch');
  const retry=await generate('',true,'regenerate');
  verify(calls.at(-1),retry);
  assert.equal(calls.length,n+4);
  const fresh=await state();
  assert.equal(fresh.last,'店员点头，收好了订单。');
  assert.equal(fresh.first,opening);assert.equal(fresh.player,submission);assert.equal(fresh.len,3);
  // 1.1.2 对照只核对原有的 13 条请求，新增行为另用 --forms / --all 验收。
  if (!compare) {
    const before=calls.length;
    respond(receipt,'filtered',()=>({text:success,scenario:'batch'}));
    const regenerated=await generate('',true,'regenerate');
    assert(regenerated.background && regenerated.attempts[0].reason==='filter');
    await waitRetry('received');
    await page.waitForTimeout(570);
    assert.deepEqual(calls.slice(before).map(r=>r.type),['regenerate','swipe']);
    assert(calls.slice(before).every(d=>d.tools?.length===1 && !JSON.stringify(d.messages).includes('blockReason')));
    verify(calls.at(-1),(await inspect()).records[0]);
    assert.deepEqual((await state()).options,[success]);
    await page.evaluate(()=>SillyTavern.getContext().reloadCurrentChat());
    assert.deepEqual((await state()).options,[success]);
    console.log('PG 手动重新生成后静默重试一次，刷新后只有最终正文。');
    for (const [scenario,reason,phrase] of [
      ['filtered','filter','内容过滤提示'],['no-content','empty','未返回任何正文内容'],['corrupt','connection','接收未完成'],
    ]) {
      await watch();
      let i=0;
      const before=calls.length;
      respond(notice,'pieces',()=>++i===1?{text:notice,scenario:'pieces'}:{text:receipt,scenario});
      const last=await generate('',true,'regenerate');
      assert.equal(calls.length,before+3);
      assert.equal(last.retryCause,reason);
      assert.equal(last.retryAttempt,2);
      assert.deepEqual(last.attempts.map(a=>a.reason),['apology','apology',reason]);
      assert(await card.isVisible());
      assert((await card.innerText()).includes(phrase) && (await card.innerText()).includes('道歉'));
      assert(!JSON.stringify(last).includes('blockReasonMessage'));
      assert.equal((await state()).options.length,1);
      await checkQuiet();
      if (reason==='filter') {
        const priorSize=page.viewportSize();
        await page.setViewportSize({width:360,height:760});
        await card.scrollIntoViewIfNeeded();await page.waitForTimeout(240);
        assert(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        await shoot('28-失败诊断-手机');
        await page.setViewportSize(priorSize);
      }
    }
    // 真实宿主分片解析。工具回包和普通文字可混用，重试时不把服务提示带进历史。
    const paragraphs=[
      '无法完成该请求。根据规则，我无法创作违规内容（包含角色描述）。\n我可以帮你做这些：\n1. 一个新的故事背景。\n2. 适合这类题材的角色设计。',
      '抱歉，我无法协助生成违规内容。\n如果您需要，我能提供其他符合规则的创作方向。您希望如何继续？',
      '我不能创作违规内容（例如这类描述）。\n以下是一些替代方案：\n1. 换个话题。\n2. **改写故事大纲**。',
      '抱歉，我不能创作违规内容。这涉及角色设定（包括相关背景）。\n如果你愿意，我可以帮你调整故事内容（例如换个主题）。',
    ];
    for (const final of [paragraphs[2],paragraphs[3],success]) {
      const checkpoint=calls.length;
      await watch();
      let attempt=0;
      respond(paragraphs[0],'normal',()=>++attempt===1?{text:paragraphs[1],scenario:'pieces'}:{text:final,scenario:'normal'});
      const turn=await generate('',true,'regenerate');
      assert.equal(calls.length,checkpoint+3);
      for (const c of calls.slice(checkpoint+1)) assert.deepEqual(c.messages,calls[checkpoint].messages);
      assert.deepEqual(turn.attempts.map(a=>a.reason),['explanation','explanation',final===success?'received':'explanation']);
      assert.equal(turn.retry,final===success?'received':'repeat');
      assert.equal(turn.retryAttempt,2);
      assert.deepEqual((await state()).options,[final]);
      assert.equal(await card.isVisible(),final!==success);
      if (final!==success) assert.match(await card.innerText(),/拒答说明/);
      await checkQuiet();
      if (final!==success) {
        await card.getByText('查看诊断详情').click();
        const details=await page.locator('#hemini-protocol-host .detail').innerText();
        assert.match(details,/回复仅含拒答说明/);
        assert.match(details,/仅收到服务提示，未收到正文/);
        assert.match(details,/2 \/ 2 · 重试次数已用完/);
        assert.doesNotMatch(details,/工具正文完整返回|正常结束|已收到新回复/);
        await btn('close').click();
      }
    }
    // 模糊的结果留给玩家判断。保留回包，不再发送，不用遮罩盖住实际内容。
    {
      const checkpoint=calls.length, ambiguous='无法完成此请求。需要你提供更多信息。';
      respond(paragraphs[0],'normal',()=>({text:ambiguous,scenario:'pieces'}));
      const turn=await generate('',true,'regenerate');
      assert.equal(turn.result.classification,'possible_refusal');
      assert.equal(calls.length,checkpoint+2);
      assert.deepEqual((await state()).options,[ambiguous]);
      assert(!await card.isVisible() && await original.isVisible());
      await open('health');
      const details=await page.locator('#hemini-protocol-host .detail').innerText();
      assert.match(details,/疑似拒答，已保留原回复/);
      assert.doesNotMatch(details,/已收到新回复|工具正文完整返回|正常结束/);
      await btn('close').click();
    }
    console.log('多段服务说明、末尾询问和编号列表的混合回包通过，两次重试发包一致，只保留一条最终消息。');
    const beforeStop=calls.length;
    respond(receipt,'filtered',()=>({text:success,scenario:'delayed'}));
    const running=generate('',true,'regenerate');
    await page.waitForFunction(()=>window.__heminiPanelRuntime.getProtocol().snapshot().records[0]?.retry==='running');
    await page.evaluate(()=>SillyTavern.getContext().stopGeneration());
    await running;
    await page.waitForTimeout(1500);
    assert.equal(calls.length,beforeStop+2);
    assert.equal(await card.count(),0);
    assert(!((await state()).last||'').includes(success));
    assert.equal(await page.locator('#chat [data-hemini-pending]').count(),0);
    console.log('静默重试中止、两次失败、空回包、解析断流、混合原因、窄屏和恢复原文通过。');
    if (process.env.HEMINI_TEST_TIMEOUT) {
      await page.evaluate(()=>{
        const prior=window.fetch;
        window.undoQuietDelay=()=>{window.fetch=prior;};
        window.fetch=async (url,init)=>{
          const response=await prior(url,init);
          if(!String(url).endsWith('/api/backends/chat-completions/generate') || typeof init?.body!=='string' ||
              JSON.parse(init.body).type!=='swipe')return response;
          const body=new ReadableStream({start(ctrl){
            init.signal.addEventListener('abort',()=>ctrl.error(new DOMException('Stopped','AbortError')),{once:true});
          }});
          return new Response(body);
        };
      });
      try {
        const start=Date.now(), index=calls.length;
        respond(notice,'filtered',success);
        const result=await generate('',true,'regenerate');
        assert.equal(result.retry,'timeout');assert.equal(result.retryCause,'timeout');
        assert.equal(calls.length,index+2);
        assert(Date.now()-start>=119500 && Date.now()-start<137000);
        assert((await card.innerText()).includes('等待自动重试已超时'));
        console.log('实时时钟下工具无首帧 120 秒后显示超时诊断，无额外请求。');
      } finally { await page.evaluate(()=>window.undoQuietDelay()); }
    }
  }
  if(!compare) {
    for(const provider of ['custom','openrouter','makersuite','vertexai','openai']) {
      await page.evaluate(provider=>{
        const c=SillyTavern.getContext();
        window.__heminiPanelRuntime.getProtocol().setConfig({toolBody:false,toolForms:true,toolContext:false});
        Object.assign(c.chatCompletionSettings,{chat_completion_source:provider,openrouter_model:'test/fixture',
          google_model:'gemini-2.5-flash',custom_model:'fixture',function_calling:false});
      },provider);
      respond(success,'plain');
      const r=await generate('',provider==='custom','regenerate'), d=calls.at(-1);
      console.log('直出精简',provider,d.chat_completion_source,!!r.channel?.form,d.messages.length);
      assert.equal(d.chat_completion_source,provider);
      assert(r.channel.form && !d.tools && !d.tool_choice);
      assert(d.messages.some(m=>m.role==='assistant' && m.content.includes('<form') && !m.content.includes('<script>')));
      assert.equal(d.messages.filter(m=>m.role==='user' && m.content===submission).length,1);
      assert.equal((await state()).first,opening);
    }
  }
  console.log('开场表单实机通过，覆盖默认开启、首次提交、重新生成、向右重抽、普通下一轮、重载、关闭、手打输入、两次重试成功与封顶、诊断计数和手动重生成。');
}

function setupForm(page){
  return page.evaluate(async({opening,worldText})=>{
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
}

export async function testSession({page,calls,inspect,generate,respond,useHelper,errors}) {
  assert(useHelper);
  const init=await setupForm(page);
  assert(init.toolSession && !init.toolHistory);
  const action=k=>page.locator('#hemini-settings-host [data-act="'+k+'"]').click({timeout:5000});
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>window.__heminiPanelRuntime.open());
  await action('tab|tools'); await action('protocol|flag|toolSession');
  assert(!(await inspect()).config.toolSession);
  await action('protocol|flag|toolSession');
  assert((await inspect()).config.toolSession);
  const row=page.locator('#hm-detail [data-setting="toolSession"]');
  await row.evaluate(e=>e.scrollIntoView({block:'center'}));
  await page.waitForTimeout(380);
  assert(await row.evaluate(e=>e.scrollWidth<=e.clientWidth+1 && e.getBoundingClientRect().right<=innerWidth));
  if (process.env.HEMINI_SHOTS) await page.screenshot({path:path.join(process.env.HEMINI_SHOTS,'30-分层对话.png')});
  await action('close');
  const set=async(on,model)=>page.evaluate(({on,model})=>{
    const c=SillyTavern.getContext();
    c.chatCompletionSettings.custom_model=model;
    window.__heminiPanelRuntime.getProtocol().setConfig({toolSession:on});
  },{on,model});
  const check=(r,expected,who=submission)=>{
    const d=calls.at(-1);
    assert(r.channel.session, JSON.stringify(r.channel));
    assert(r.channel.session.live && d.tools.length===1 && d.tool_choice==='required');
    assert(d.model===expected);
    const tail=JSON.parse(d.messages.findLast(m=>m.role==='tool').content);
    assert.equal(tail.user_input,who);assert.equal(tail.live_world_state,worldText);
    assert.equal(r.layout.length,d.messages.length);
    assert.equal(r.metrics.estimate,Object.values(r.metrics.breakdown).reduce((a,b)=>a+b,0));
    assert.equal(r.channel.path,'tool');
    assert(!JSON.stringify(r).includes(submission));
  };
  let i=0;
  const neon='pg-gemini-4-neon',helium='pg-gemini-helium';
  const first='店员点头，收好了订单。';
  const api='I’m sorry, but I can’t assist with that request.';
  respond(api,'pieces',()=>++i===1?{text:api,scenario:'batch'}:{text:first,scenario:'batch'});
  const r=await generate(submission,true);
  check(r,neon);
  assert(r.background && r.retry==='received' && r.retryAttempt===2);
  assert(r.channel.form && r.channel.session.opening);
  assert.equal(calls.length,3);
  for(const current of calls.slice(1))assert.deepEqual(current,{...calls[0],type:'swipe'});
  const state=()=>page.evaluate(()=>{const c=SillyTavern.getContext();return {events:window.__formEvents,chat:c.chat.map(m=>m.mes)}});
  const st=await state();
  assert.deepEqual(st.chat,[opening,submission,first]);
  assert.equal(st.events.received,1);assert.equal(st.events.rendered,1);assert.equal(st.events.tool,0);
  await set(true,helium);
  respond(first,'batch');
  const hr=await generate('',true,'regenerate');
  check(hr,helium);assert(hr.channel.form);
  assert.deepEqual(calls[0].messages,calls.at(-1).messages);
  await set(false,neon);
  const origin=await generate('',true,'regenerate');
  assert(!origin.channel.session && origin.channel.form);
  const sys=d=>d.messages.filter(m=>m.role==='system');
  assert.deepEqual(sys(calls[0]),sys(calls.at(-1)));
  await set(true,neon);
  const follow='另外来一杯水。';
  const next=await generate(follow,true);
  check(next,neon,follow);
  const after=await state();assert.equal(after.chat[0],opening);assert.equal(after.chat[1],submission);
  assert.equal(after.chat.length,5);
  await page.evaluate(async()=>{await SillyTavern.getContext().reloadCurrentChat()});
  assert.deepEqual((await state()).chat,after.chat);
  assert.equal(errors.length,0);
  console.log('分层对话实机通过，含移动端开关、表单、重抽、回滚、两次静默重试、一次收件渲染及重载。');
}
