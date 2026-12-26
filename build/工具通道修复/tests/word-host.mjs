// 隔离酒馆，走设置页和工具正文的完整链路。数值只影响字数规则，不得截短回复或额外重试。
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { panelSteps } from './panel-steps.mjs';

export async function testWords({page, calls, generate, respond, inspect, errors}) {
  const original = await page.evaluate(() => {
    const s = SillyTavern.getContext().chatCompletionSettings;
    Object.assign(s, {chat_completion_source:'custom',custom_model:'pg-gemini-4-neon',
      custom_url:'http://127.0.0.1:1',custom_prompt_post_processing:'',openai_max_tokens:65535,openai_max_context:2000000});
    return s.prompts.find(p=>p.identifier==='hemini_word_count_2000').content;
  });
  const panel = panelSteps(page), T = panel.card;
  const min = T.locator('[data-word="min"]'), max = T.locator('[data-word="max"]'), hint = T.locator('#word-hint'), link = T.locator('[data-act="wordLink"]');
  const words = () => calls.at(-1).messages.filter(m=>m.content?.includes('<length_target>'));
  // 打开「回复篇幅」，选「自定义」，露出上下限两个输入框
  const own = async () => { await panel.look('words'); if (await panel.inCard('wordSize|own').getAttribute('aria-checked')!=='true') await panel.inCard('wordSize|own').click(); await min.waitFor({timeout:5000}); };
  const open = async () => { await panel.open('write'); await own(); };
  const shot = async name => {
    await T.locator('.word-range').evaluate(el=>el.scrollIntoView({block:'center'}));
    await page.waitForTimeout(250);
    const ok = await T.locator('.word-fields').evaluate(el=> {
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
  const range = async (a,b) => assert.deepEqual([await min.inputValue(),await max.inputValue()],[String(a),String(b)]);
  const stored = async (a,b) => { await panel.saved(); const c=(await inspect()).config; assert.deepEqual([c.wordMin,c.wordMax],[a,b]); };
  const linked = async on => assert.equal(await link.getAttribute('aria-checked'),String(on));
  // 一、双视角：能搜到，单独切换，一步步撤销，保存后重开还在，恢复默认后还原
  const dual='prompt|hemini_pov_dual';
  await panel.open('write'); await panel.find('双视角','dual');
  assert.equal(await panel.on(dual),false);
  await panel.flip(dual); await panel.choose('pov','pov|third');
  assert.equal(await panel.on(dual),true);
  await panel.all('undo').click(); assert.equal(await panel.on(dual),true);
  await panel.all('undo').click(); assert.equal(await panel.on(dual),false);
  await panel.choose('pov','pov|first'); await panel.flip(dual); await panel.saved(); await panel.close();
  await panel.open('write'); assert.equal(await panel.on(dual),true);
  const pov=await page.evaluate(()=>SillyTavern.getContext().chatCompletionSettings.prompt_order
    .filter(po=>Number(po.character_id)===100001).flatMap(po=>po.order.filter(i=>i.enabled && i.identifier.startsWith('hemini_pov_')).map(i=>i.identifier)));
  assert.deepEqual(pov.sort(),['hemini_pov_dual','hemini_pov_first']);
  await panel.find('插图','mvu'); assert.notEqual(await panel.row('mvu').getAttribute('data-at'),null);
  await panel.room('wake'); await panel.enter('restore','askReset');
  await page.locator(panel.HOST+' .confirm-dlg [data-cact="ok"]').click({timeout:3500}); await panel.saved();
  await panel.room('write'); assert.equal(await panel.on(dual),false);
  console.log('双视角独立切换、撤销、保存重开、恢复默认以及插图搜索通过。');
  // 二、上下限：默认值、联动、差值不够、超出额度。填错时只提示，不写进去
  await own(); await range(1700,2400);
  assert.match(await hint.innerText(),/20,000/);
  await shot('24-回复篇幅');
  await page.setViewportSize({width:320,height:568}); await own(); await shot('25-回复篇幅-窄屏'); await panel.back();
  await page.setViewportSize({width:1240,height:868});
  await linked(false);
  await min.fill('6000');await max.fill('8000');
  await link.click(); await linked(true);
  await min.fill('7000');await range(7000,9000);
  await max.fill('8000');await range(6000,8000);
  await min.fill('');await min.fill('6500');await range(6500,8500);
  await max.fill('8000');
  await shot('31-锁定字数差值');
  await stored(6000,8000); assert.equal((await inspect()).config.wordLinked,true);
  await panel.close(); await open();
  await range(6000,8000); await linked(true);
  await max.fill('1000'); assert.match(await hint.innerText(),/差值/); await stored(6000,8000);
  await max.fill('8000');await range(6000,8000);
  await min.fill('18500');assert.match(await hint.innerText(),/差值/);
  await min.fill('18000');await range(18000,20000);
  await link.click(); await linked(false); await min.fill('8000'); await range(8000,20000); await stored(8000,20000);
  await max.fill('20001'); assert.match(await hint.innerText(),/最多可填 20000/); await stored(8000,20000);
  await max.fill('8000');await link.click();
  await min.fill('5000');await range(5000,5000);
  await link.click();await min.fill('4999');await range(4999,5000);
  // 三、撤销能一路退回这次打开时的样子；点「适中」回到默认
  for(let i=0;i<70 && await panel.all('undo').isEnabled();i++) await panel.all('undo').click();
  await own(); await range(6000,8000); await linked(true); await stored(6000,8000);
  await panel.inCard('wordSize|mid').click(); await stored(1700,2400); await own(); await range(1700,2400); await linked(false);
  // 四、额度偏低时给出提示，自定义目标可照常保存
  await panel.room('engine'); await panel.look('limit'); await panel.card.locator('[data-param="openai_max_tokens"]').fill('8192');
  await panel.room('write'); await own();
  await max.fill('10000'); await min.fill('7000'); assert.match(await hint.innerText(),/8,192 Token/);
  assert.equal(await max.getAttribute('aria-invalid'),'false'); await stored(7000,10000);
  await panel.close(); respond('这是一次短回复。'); await generate('测试自选篇幅。',true);
  assert.match(words()[0].content,/目标约 8,500 字，常规范围 7,000～10,000 字/);
  assert.match(JSON.parse(calls.at(-1).messages.at(-1).content).format_checklist,/7000～10000 字.*至少写满 7000 字/);
  assert.equal(calls.at(-1).max_tokens,8192); await open(); await range(7000,10000);
  await panel.room('engine'); await panel.look('limit'); await panel.card.locator('[data-param="openai_max_tokens"]').fill('65535');
  await panel.room('write'); await panel.look('words'); await panel.inCard('wordSize|mid').click(); await own(); await range(1700,2400); await stored(1700,2400);
  // 五、换页再回来，填了一半的数还在；上下限颠倒时不写进去；认得全角数字
  await min.fill('1000');await max.fill('1400');
  await panel.room('reader'); await panel.room('write'); await own(); await range(1000,1400);
  await min.fill('1700'); assert.match(await hint.innerText(),/上限不能小于下限/); await stored(1000,1400);
  await min.fill('１，０００'); await max.fill('1800');
  await page.setViewportSize({width:390,height:844}); await own(); await shot('26-自定义篇幅-手机');
  await stored(1000,1800); await panel.close();
  await open(); await range(1000,1800); await panel.close();
  respond('店员拿走了茶盘。');
  const custom=await generate('收起茶具。',true);
  assert.equal(custom.channel.path,'tool');
  assert.equal(calls.at(-1).max_tokens,65535);
  assert.equal(words().length,1);
  assert.match(words()[0].content,/目标约 1,400 字，常规范围 1,000～1,800 字/);
  assert.match(words()[0].content,/本轮写满 1,000 字再收束，临近 1,800 字/);
  assert.match(JSON.parse(calls.at(-1).messages.at(-1).content).format_checklist,/1000～1800 字.*至少写满 1000 字/);
  assert(!/2000字|2,400|三四千/.test(words()[0].content));
  assert.equal(await page.evaluate(()=>SillyTavern.getContext().chat.at(-1).mes),'店员拿走了茶盘。');
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__heminiPanelRuntime?.getProtocol?.() && !document.querySelector('#loader')?.offsetParent);
  await page.waitForLoadState('networkidle');
  // 刷新后酒馆可能回到无角色的欢迎页。选回同一个测试角色再核对归档和落盘。
  await page.evaluate(async()=>{
    if(String(SillyTavern.getContext().characterId)!=='0')await (await import('/script.js')).selectCharacterById(0);
  });
  assert.deepEqual(await page.evaluate(()=>SillyTavern.getContext().chat.map(m=>m.mes).slice(1)),['测试自选篇幅。','这是一次短回复。','收起茶具。','店员拿走了茶盘。']);
  await page.evaluate(()=>Object.assign(SillyTavern.getContext().chatCompletionSettings, {
    chat_completion_source:'custom',custom_url:'http://127.0.0.1:1',custom_model:'pg-gemini-4-neon',custom_prompt_post_processing:''}));
  await open(); await range(1000,1800);
  const toggle = panel.inCard('prompt|hemini_word_count_2000');
  await toggle.click(); await panel.saved(); await panel.close();
  await generate('合上书。',true);
  assert.equal(words().length,0);
  await panel.open('write'); await panel.look('words'); await toggle.click();
  await range(1000,1800);
  await panel.inCard('wordSize|mid').click(); await panel.saved(); await panel.close();
  await generate('再看看桌面。',true);
  assert(String(words()[0]?.content || "").includes(original));   // 工具对话默认开着，各段规则并在一条里
  assert.equal(errors.length,0);
  console.log('联动、解除、零差值、超限、填错不写入、撤销退回默认和跨次保存通过。');
  console.log('篇幅的默认值、窄屏、换页保留、额度变化、上下限颠倒、全角输入和重开通过。');
  console.log('工具正文收到自选篇幅，短回复照常入楼，刷新保留，关掉不发送，恢复默认后原规则逐字相同。');

  // 完整走一次自动归档。前面已有四轮短回复，两次长回复移出最近六条后，
  // 只凑到十二条旧消息，尚未达到手选的十四条。让真实收件事件触发计时器。
  await page.evaluate(()=>Object.assign(SillyTavern.getContext().chatCompletionSettings, {
    openai_max_tokens:65535,openai_max_context:2000000}));
  await open();await min.fill('6000');await max.fill('8000');await link.click();await panel.saved();await panel.close();
  const badge=()=>page.evaluate(()=>window.__heminiPanelRuntime.getSummaryEngine().getBadge());
  assert.equal((await badge()).autoEnabled,false);
  await page.evaluate(()=>window.__heminiPanelRuntime.setSummaryConfig({
    batchSize:14,keepRecent:6,autoEnabled:true,modelMode:'main'}));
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
  assert.equal(quiet.type,'quiet');
  assert.deepEqual(quiet.tools.map(t=>t.function.name),['hemini_archive']);
  assert.equal(quiet.tool_choice,'required');
  assert(!summaryText.includes('<length_target>'));
  assert(summaryText.includes('水'.repeat(8000))&&summaryText.includes('山'.repeat(8000)));
  assert(!summaryText.includes('一叶小舟驶来。'));
  const result=()=>page.evaluate(()=>{
    const ctx=SillyTavern.getContext(),chat=ctx.chat;
    return [ctx.chatMetadata.hemini_summary?.volumes?.[0]?.hiddenIds,
      chat[0].is_system===true,chat.slice(-6).every(m=>!m.is_system),chat.filter(m=>m.mes?.length===8000).length];
  });
  const expected=[Array.from({length:12},(_,i)=>i+1),false,true,2];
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
