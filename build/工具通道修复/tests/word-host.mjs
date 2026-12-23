// 隔离酒馆，走设置页和工具正文的完整链路。数值只影响字数规则，不得截短回复或额外重试。
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';

export async function testWords({page, calls, generate, respond, inspect, errors}) {
  const original = await page.evaluate(() => {
    const s = SillyTavern.getContext().chatCompletionSettings;
    Object.assign(s, {chat_completion_source:'custom',custom_model:'pg-gemini-4-neon',
      custom_url:'http://127.0.0.1:1',custom_prompt_post_processing:'',openai_max_tokens:65535,openai_max_context:2000000});
    return s.prompts.find(p=>p.identifier==='hemini_word_count_2000').content;
  });
  const action = act => page.locator('#hemini-settings-host [data-act="'+act+'"]').click({timeout:5000});
  const open = async () => {
    await page.evaluate(()=>window.__heminiPanelRuntime.open());
    await action('tab|style');
  };
  const min = page.locator('[data-word="min"]'), max = page.locator('[data-word="max"]');
  const words = () => calls.at(-1).messages.filter(m=>m.content?.includes('<length_target>'));
  const hint = page.locator('#word-hint');
  const save = async () => { await action('save'); await page.waitForTimeout(250); };
  const shot = async name => {
    await page.locator('.word-range').evaluate(el=>el.scrollIntoView({block:'center'}));
    await page.waitForTimeout(250);
    const ok = await page.locator('.word-fields').evaluate(el=> {
      const b=el.getBoundingClientRect();
      return b.left>=0 && b.right<=innerWidth && el.scrollWidth<=el.clientWidth+1 &&
        [...el.querySelectorAll('input')].every(i=>i.getBoundingClientRect().width>=45);
    });
    assert(ok,'篇幅控件适配 '+name);
    if(process.env.HEMINI_SHOTS) {
      fs.mkdirSync(process.env.HEMINI_SHOTS,{recursive:true});
      await page.screenshot({path:path.join(process.env.HEMINI_SHOTS,name+'.png')});
    }
  };
  await open();
  await min.waitFor({timeout:5000});
  const dual='prompt|hemini_pov_dual';
  const isDual=()=>page.locator('[data-act="'+dual+'"]').getAttribute('aria-checked');
  await action('find');
  await page.locator('input[data-find]').fill('双视角');
  await action('jump|narrative|dual');
  assert.equal(await isDual(),'false');
  await action(dual);
  await action('pov|third');
  assert.equal(await isDual(),'true');
  await action('discard');
  assert.equal(await isDual(),'false');
  await action('pov|first');
  await action(dual);
  await save();
  await action('close');
  await open();
  await action('tab|narrative');
  assert.equal(await isDual(),'true');
  const pov=await page.evaluate(()=>SillyTavern.getContext().chatCompletionSettings.prompt_order
    .filter(po=>Number(po.character_id)===100001).flatMap(po=>po.order.filter(i=>i.enabled && i.identifier.startsWith('hemini_pov_')).map(i=>i.identifier)));
  assert.deepEqual(pov.sort(),['hemini_pov_dual','hemini_pov_first']);
  await action('find');
  await page.locator('input[data-find]').fill('插图');
  await action('jump|tools|mvu');
  await action('askReset');
  await page.getByRole('button',{name:'确认恢复',exact:true}).click({timeout:3500});
  await page.waitForTimeout(500);
  await action('tab|narrative');
  assert.equal(await isDual(),'false');
  await action('tab|style');
  console.log('双视角独立切换、丢弃、保存重开、还原以及插图搜索通过。');
  assert.deepEqual([await min.inputValue(),await max.inputValue()],['1700','2400']);
  assert.match(await hint.innerText(),/建议相差约 700 字/);
  await shot('24-回复篇幅');
  await page.setViewportSize({width:320,height:568});
  await shot('25-回复篇幅-窄屏');
  const link=page.locator('[data-act="wordLink"]');
  const range=async(a,b)=>assert.deepEqual([await min.inputValue(),await max.inputValue()],[String(a),String(b)]);
  assert.equal(await link.getAttribute('aria-pressed'),'false');
  await min.fill('6000');await max.fill('8000');
  await link.click();
  assert.equal(await link.getAttribute('aria-pressed'),'true');
  await min.fill('7000');await range(7000,9000);
  await max.fill('8000');await range(6000,8000);
  await min.fill('');await min.fill('6500');await range(6500,8500);
  await max.fill('8000');
  await shot('31-锁定字数差值');
  await save();
  assert.equal((await inspect()).config.wordLinked,true);
  await action('close');await open();
  await range(6000,8000);assert.equal(await link.getAttribute('aria-pressed'),'true');
  await max.fill('1000');assert.match(await hint.innerText(),/差值/);
  await max.fill('8000');await range(6000,8000);
  await min.fill('18500');assert.match(await hint.innerText(),/差值/);
  await min.fill('18000');await range(18000,20000);
  await link.click();await min.fill('8000');await range(8000,20000);
  await max.fill('20001');await save();assert.match(await hint.innerText(),/最多可填 20000/);
  assert.equal((await inspect()).config.wordMax,8000);
  await max.fill('8000');await link.click();
  await min.fill('5000');await range(5000,5000);
  await link.click();await min.fill('4999');await range(4999,5000);
  await action('discard');await range(6000,8000);
  assert.equal(await link.getAttribute('aria-pressed'),'true');
  await action('wordReset');await save();
  await range(1700,2400);
  assert.equal(await link.getAttribute('aria-pressed'),'false');
  await action('tab|engine');
  await page.locator('[data-param="openai_max_tokens"]').fill('8192');
  await action('tab|style');
  await max.fill('5462');await save();assert.match(await hint.innerText(),/5461/);
  await max.fill('5461');
  assert.equal(await max.getAttribute('aria-invalid'),'false');
  await action('discard');
  await range(1700,2400);
  await min.fill('1000');
  await action('wordSuggest');
  assert.equal(await max.inputValue(),'1400');
  await action('tab|reader'); await action('tab|style');
  assert.equal(await max.inputValue(),'1400');
  await action('discard');
  assert.equal(await min.inputValue(),'1700');
  await max.fill('1500'); await save();
  assert.match(await hint.innerText(),/上限不能小于下限/);
  assert.equal((await inspect()).config.wordMax,2400);
  await min.fill('１，０００'); await max.fill('1800');
  await page.setViewportSize({width:390,height:844});
  await page.waitForTimeout(2900);
  await shot('26-自定义篇幅-手机');
  await save(); await action('close');
  const cfg=(await inspect()).config;
  assert.deepEqual([cfg.wordMin,cfg.wordMax],[1000,1800]);
  await open();
  assert.deepEqual([await min.inputValue(),await max.inputValue()],['1000','1800']);
  await action('close');
  respond('店员拿走了茶盘。');
  const custom=await generate('收起茶具。',true);
  assert.equal(custom.channel.path,'tool');
  assert.equal(calls.at(-1).max_tokens,65535);
  assert.equal(words().length,1);
  assert.match(words()[0].content,/目标 1,400 字，常规范围 1,000～1,800 字，上限封顶于 1,800 字/);
  assert.match(words()[0].content,/接近 1,476 字.*写到约 1,800 字/);
  assert.match(words()[0].content,/篇幅可靠近下限/);
  assert(!/2000字|2,400|三四千/.test(words()[0].content));
  assert.equal(await page.evaluate(()=>SillyTavern.getContext().chat.at(-1).mes),'店员拿走了茶盘。');
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__heminiPanelRuntime?.getProtocol?.() && !document.querySelector('#loader')?.offsetParent);
  await page.waitForLoadState('networkidle');
  // 刷新后酒馆可能回到无角色的欢迎页。选回同一个测试角色再核对归档和落盘。
  await page.evaluate(async()=>{
    if(String(SillyTavern.getContext().characterId)!=='0')await (await import('/script.js')).selectCharacterById(0);
  });
  assert.deepEqual(await page.evaluate(()=>SillyTavern.getContext().chat.map(m=>m.mes).slice(1)),['收起茶具。','店员拿走了茶盘。']);
  await page.evaluate(()=>Object.assign(SillyTavern.getContext().chatCompletionSettings, {
    chat_completion_source:'custom',custom_url:'http://127.0.0.1:1',custom_model:'pg-gemini-4-neon',custom_prompt_post_processing:''}));
  await open();
  assert.deepEqual([await min.inputValue(),await max.inputValue()],['1000','1800']);
  const toggle = 'prompt|hemini_word_count_2000';
  await action(toggle); await save(); await action('close');
  await generate('合上书。',true);
  assert.equal(words().length,0);
  await open(); await action(toggle);
  assert.equal(await max.inputValue(),'1800');
  await action('wordReset'); await save(); await action('close');
  await generate('再看看桌面。',true);
  assert.equal(words()[0]?.content,original);
  assert.equal(errors.length,0);
  console.log('锁定、解锁、两端联动、零差值、超限、恢复和跨次保存通过。');
  console.log('篇幅的默认值、推荐差值、窄屏、跨页草稿、放弃、无效范围、全角输入和保存重开通过。');
  console.log('工具正文收到自选篇幅，短回复照常入楼，刷新保留，关掉不发送，恢复默认后原规则逐字相同。');

  // 完整走一次自动归档。前面已有三轮短回复，两次长回复移出最近六条后，
  // 只凑到十条旧消息，尚未达到手选的十二条。让真实收件事件触发计时器。
  await page.evaluate(()=>Object.assign(SillyTavern.getContext().chatCompletionSettings, {
    openai_max_tokens:65535,openai_max_context:2000000}));
  await open();await min.fill('6000');await max.fill('8000');await link.click();await save();await action('close');
  const badge=()=>page.evaluate(()=>window.__heminiPanelRuntime.getSummaryEngine().getBadge());
  assert.equal((await badge()).autoEnabled,false);
  await page.evaluate(()=>window.__heminiPanelRuntime.setSummaryConfig({
    batchSize:12,keepRecent:6,autoEnabled:true,modelMode:'main'}));
  assert.equal((await badge()).autoThreshold,16000);
  const start=calls.length;
  for(const [i,text] of ['水'.repeat(8000),'山'.repeat(8000),'雾散了。','一叶小舟驶来。','船靠了岸。'].entries()) {
    respond(text);
    await generate('看向远处第'+(i+1)+'次。',true);
    if(i===3) {
      assert.equal((await badge()).autoReady,false);
      await page.waitForTimeout(1800);
      assert.equal(calls.length,start+4,'只有一条长旧楼时不提前归档');
    }
  }
  respond(JSON.stringify({volume_summary:'山水之间，船已靠岸。',ledger:{timePlace:'渡口'}}));
  await page.waitForFunction(()=>window.__heminiPanelRuntime.getSummaryEngine().getBadge().volumeCount===1);
  assert.equal(calls.length,start+6);
  const quiet=calls.at(-1),summaryText=JSON.stringify(quiet.messages);
  assert.equal(quiet.type,'quiet');assert(!quiet.tools?.length);
  assert(summaryText.includes('水'.repeat(8000))&&summaryText.includes('山'.repeat(8000)));
  assert(!summaryText.includes('一叶小舟驶来。'));
  const result=()=>page.evaluate(()=>{
    const ctx=SillyTavern.getContext(),chat=ctx.chat;
    return [ctx.chatMetadata.hemini_summary?.volumes?.[0]?.hiddenIds,
      chat[0].is_system===true,chat.slice(-6).every(m=>!m.is_system),chat.filter(m=>m.mes?.length===8000).length];
  });
  const expected=[Array.from({length:10},(_,i)=>i+1),false,true,2];
  assert.deepEqual(await result(),expected);
  await page.evaluate(async()=>{
    const ctx=SillyTavern.getContext(),id=ctx.chat.length-1;
    await ctx.eventSource.emit(ctx.eventTypes.CHARACTER_MESSAGE_RENDERED,id);
  });
  await page.waitForTimeout(1800);
  assert.equal(calls.length,start+6,'同楼重绘不会重复发起总结');
  await page.evaluate(()=>SillyTavern.getContext().reloadCurrentChat());
  await page.waitForFunction(()=>window.__heminiPanelRuntime.getSummaryEngine().getBadge().volumeCount===1);
  assert.deepEqual(await result(),expected);
  assert.equal(errors.length,0);
  console.log('两条 8000 字长回复提前归档，单次后台请求，保留完整原文、开场和最近六条，同楼重绘与重载通过。');
}
