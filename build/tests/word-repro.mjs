// HEMINI_DIRECT_TEST=range node tests/host-fixture.mjs
// 真实 PromptManager + 面板，只使用测试角色和本地生成端点。核对请求本身，不采信上一轮诊断。
import {panelSteps} from './panel-steps.mjs';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';

export async function testWordRepro({page,generate,calls,inspect,respond,errors}) {
  const panel=panelSteps(page), id='hemini_word_count_2000', pace='hemini_pace_very_slow';
  const init=()=>page.evaluate(()=>{
    Object.assign(SillyTavern.getContext().chatCompletionSettings,{chat_completion_source:'custom',
      custom_model:'pg-gemini-4-neon',custom_url:'http://127.0.0.1:1',custom_prompt_post_processing:'',
      openai_max_tokens:65535,openai_max_context:2000000,squash_system_messages:false});
  });
  const native=()=>page.evaluate(([id,pace])=>{
    const s=SillyTavern.getContext().chatCompletionSettings;
    const rule=s.prompts.find(r=>r.identifier===id), slow=s.prompts.find(r=>r.identifier===pace);
    return {name:rule.name,body:rule.content,slow:slow.content};
  },[id,pace]);
  const field=key=>panel.card.locator('[data-word="'+key+'"]');
  const chosen=async()=>{
    const {wordMin,wordMax}=(await inspect()).config;
    assert.deepEqual([wordMin,wordMax],[5000,8000]);
    const n=await native();
    assert.match(n.name,/5000～8000字/);
    assert.match(n.body,/目标约 6,500 字，常规范围 5,000～8,000 字/);
    assert.doesNotMatch(n.slow,/低于 2000 字/);
    return n;
  };
  await init();
  const base=await native();
  await panel.open('write');
  await panel.choose('agency','agency|hemini_agency_full');
  await panel.choose('pace','pace|'+pace);
  await panel.choose('words','wordSize|own');
  await field('min').fill('5000'); await field('max').fill('8000'); await panel.saved();
  assert.match(await panel.inCard('wordSize|mid').innerText(),/2,000/);
  await panel.close();
  const n=await chosen();
  // 打开用户截图中的原生编辑表单，读取实际显示的名字和正文。
  const edit=page.locator('[data-pm-identifier="'+id+'"] .prompt-manager-edit-action').first();
  await edit.waitFor({state:'attached'});
  await edit.evaluate(el=>el.click());
  const popup=page.locator('#completion_prompt_manager_popup');
  await popup.waitFor({state:'visible'});
  assert.equal(await popup.locator('[id$="_form_name"]').first().inputValue(),n.name);
  assert.equal(await popup.locator('[id$="_form_prompt"]').first().inputValue(),n.body);
  if (process.env.HEMINI_SHOTS) {
    fs.mkdirSync(process.env.HEMINI_SHOTS,{recursive:true});
    await page.waitForTimeout(440);
    await popup.screenshot({path:path.join(process.env.HEMINI_SHOTS,page.viewportSize().width<760?'手机原生篇幅.png':'电脑原生篇幅.png')});
  }
  await page.evaluate(async()=>{(await import('/scripts/openai.js')).promptManager.hidePopup();});
  console.log('面板保存、酒馆原生提示词名称与内容均为 5000～8000 字，目标 6500。');
  await page.evaluate(()=>{
    const c=SillyTavern.getContext();
    c.eventSource.makeFirst(c.eventTypes.CHAT_COMPLETION_SETTINGS_READY,d=>{
      if (window.wordCase==='clone') d.messages=structuredClone(d.messages);
      if (window.wordCase==='tool') {
        d.tools=[{type:'function',function:{name:'other',parameters:{type:'object'}}}];
        d.tool_choice='required';
      }
      if (window.wordCase==='extra') d.messages.unshift({role:'system',content:'卡片自己的范围 12～30 字。'});
    });
  });
  for (const label of ['normal','nonstream','merged','extra','clone','tool']) {
    await page.evaluate(mode=>{
      window.wordCase=mode;
      SillyTavern.getContext().chatCompletionSettings.squash_system_messages=mode==='merged';
    },label);
    const before=calls.length;
    respond('这是一条短回复。');
    await generate('测试'+label,label!=='nonstream');
    assert.equal(calls.length,before+1,'每轮只发一次 '+label);
    assert.equal(await page.evaluate(()=>SillyTavern.getContext().chat.at(-1).mes),'这是一条短回复。',label+' 偏短回复仍原样保留');
    const d=calls.at(-1), text=d.messages.map(m=>m.content).join('\n');
    assert.equal(text.split('<length_target>').length-1,1,label);
    assert.ok(text.includes('正文共 62 个自然段') && text.includes('第 62 段结束') && text.includes(n.body) && text.includes('在本轮篇幅范围内写透当前一拍'),label);
    assert.ok(!/低于 2000 字|1,700～2,400/.test(text),label);
    assert.equal(d.max_tokens,65535);
    if (label==='tool') {
      assert.equal(d.tool_choice,'required');
      assert.deepEqual(d.tools,[{type:'function',function:{name:'other',parameters:{type:'object'}}}]);
    }
    if (label==='extra') assert.equal(d.messages[0].content,'卡片自己的范围 12～30 字。');
    console.log(label,'一条篇幅规则，5000～8000 字，目标 6500，极慢无旧下限。');
  }
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__heminiPanelRuntime?.getProtocol?.() && !document.querySelector('#loader')?.offsetParent);
  await page.waitForLoadState('networkidle');
  await page.evaluate(async()=>{
    if(String(SillyTavern.getContext().characterId)!=='0')await (await import('/script.js')).selectCharacterById(0);
  });
  await init(); await chosen();
  // 重新装入出厂词条，模拟本地还留着旧版保存的范围。打开面板前就要能用。
  await page.evaluate(([id,pace,base])=>{
    const s=SillyTavern.getContext().chatCompletionSettings;
    const rule=s.prompts.find(r=>r.identifier===id);
    Object.assign(rule,{name:base.name,content:base.body});
    s.prompts.find(r=>r.identifier===pace).content=base.slow;
  },[id,pace,base]);
  await page.evaluate(()=>window.__heminiPanelRuntime.getProtocol().setConfig({mode:'off'}));
  await generate('嗯。',true);
  await chosen();
  assert.ok(calls.at(-1).messages.some(m=>m.content?.includes(n.body)));
  for (const mode of ['lite','full','off']) {
    await page.evaluate(mode=>window.__heminiPanelRuntime.getProtocol().setConfig({mode}),mode);
    await generate('嗯。',true);
    const sent = calls.at(-1).messages.map(m=>m.content).join('\n');
    assert.equal(sent.split(n.body).length,2,mode);
    assert.doesNotMatch(sent,/低于 2000 字|低于下限/);
  }
  console.log('原生模式首轮、兼容和满血短输入均采用保存范围。');
  await panel.open('write'); await panel.look('words');
  assert.deepEqual([await field('min').inputValue(),await field('max').inputValue()],['5000','8000']);
  await panel.inCard('wordSize|short').click(); await panel.saved();
  assert.match((await native()).body,/700～1,100 字/);
  await page.evaluate(()=>window.__heminiPanelRuntime.getProtocol().setConfig({mode:'full'}));
  await panel.back(); await panel.all('undo').click(); await panel.saved(); await chosen();
  await panel.look('words');
  await panel.inCard('prompt|'+id).click(); await panel.saved(); await panel.close();
  await generate('测试关闭',true);
  assert.ok(!JSON.stringify(calls.at(-1).messages).includes('<length_target>'));
  await panel.open('write'); await panel.look('words');
  await panel.inCard('prompt|'+id).click(); await panel.saved(); await chosen();
  await panel.inCard('wordSize|mid').click(); await panel.saved(); await panel.close();
  // 初次打开时极慢未启用。改回适中后仍处于极慢，不能带回旧的降档例外。
  assert.deepEqual(await native(),{...base,slow:n.slow});
  await generate('嗯。',true);
  const defaultText=calls.at(-1).messages.map(m=>m.content).join('\n');
  assert.ok(defaultText.includes(base.body) && defaultText.includes('在本轮篇幅范围内写透当前一拍'));
  assert.doesNotMatch(defaultText,/低于 2000 字|低于下限|5,000～8,000/);
  console.log('刷新重开、短篇、撤销、关闭不发、重新启用、恢复默认原文通过。');
  await page.evaluate(([id,pace])=>{
    const s=SillyTavern.getContext().chatCompletionSettings;
    s.prompts.find(r=>r.identifier===id).content+='手改篇幅';
    s.prompts.find(r=>r.identifier===pace).content+='手改节奏';
  },[id,pace]);
  const edited=await native();
  await page.evaluate(()=>{window.__heminiPanelRuntime.getProtocol().setConfig({wordMin:5100,wordMax:8000});});
  await generate('测试手改内容',false);
  assert.deepEqual(await native(),edited);
  const text=calls.at(-1).messages.map(m=>m.content).join('\n');
  assert.ok(text.includes(edited.body) && text.includes('手改节奏'));
  assert.equal(errors.length,0);
  console.log('手写规则逐字保留，无页面异常。');
}
