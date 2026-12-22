// 临时酒馆，真实消息格式化器、宿主生成事件、模拟回复。
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';

export async function testLayers({page, calls, inspect, generate, respond, errors}) {
  const act=act=>page.locator('#hemini-settings-host [data-act="'+act+'"]').click({timeout:5000});
  async function shot(name,key) {
    if (!process.env.HEMINI_SHOTS) return;
    await page.locator('[data-setting="'+key+'"]').first().evaluate(e=>e.scrollIntoView({block:'center'}));
    await page.waitForTimeout(250);
    fs.mkdirSync(process.env.HEMINI_SHOTS,{recursive:true});
    await page.screenshot({path:path.join(process.env.HEMINI_SHOTS,name+'.png')});
  }
  const markup='<think>占位\n<now_plot>\n檐下亮起灯。\n</now_plot>';
  const view=()=>page.evaluate(()=>{
    const ctx=SillyTavern.getContext(),m=ctx.chat.at(-1),el=document.querySelector('#chat .mes.last_mes .mes_text');
    return {text:el?.textContent,raw:m.mes,swipe:m.swipes?.[m.swipe_id],fold:el?.querySelectorAll('[data-hm-original]').length};
  });
  assert.equal((await inspect()).config.formatRepair,true);
  assert((await inspect()).canRepair);
  await page.setViewportSize({width:375,height:812});
  await page.evaluate(()=>window.__heminiPanelRuntime.open());
  await act('tab|engine');
  await shot('修复开关','formatRepair');
  await act('protocol|flag|formatRepair');
  assert(!(await inspect()).config.formatRepair);
  await act('protocol|flag|formatRepair');
  await act('close');
  respond(markup);
  await generate('点灯。',true);
  const one=await view();
  assert(one.text.includes('檐下亮起灯。'),one.text.slice(-140));
  const diag=(await inspect()).records[0].result;
  assert(diag.bodyPresent && diag.malformed.includes('think'));
  assert.equal(one.raw,markup);
  if(one.swipe)assert.equal(one.swipe,markup);
  const before=calls.length;
  const safety=await page.evaluate(async()=>{
    const c=SillyTavern.getContext(),id=c.chat.length-1,msg=c.chat[id],format=c.messageFormatter,
      run=meta=>format.runStage(format.stage.BEFORE_REGEX,msg.mes,{messageId:id,...meta});
    const normal=run({}),unchanged=[{isReasoning:true},{isSystem:true},{isUser:true},{messageId:0}].every(m=>run(m)===msg.mes);
    window.__heminiPanelRuntime.getProtocol().setConfig({formatRepair:false});
    const off=run({})===msg.mes;
    window.__heminiPanelRuntime.getProtocol().setConfig({formatRepair:true});
    return [normal.includes('</think>'),unchanged,off];
  });
  assert.deepEqual(safety,[true,true,true]);
  assert.equal(calls.length,before);
  const uncertain='<think>测试占位\n不确定边界的下一段。';
  respond(uncertain);
  await generate('抬头。');
  const recovered=calls.at(-1).messages.find(m=>m.role==='assistant' && m.content?.includes('檐下亮起灯。'));
  assert(recovered && (!recovered.content.includes('<think>') || recovered.content.includes('</think>')));
  assert.equal((await view()).fold,1);
  const fold=page.locator('#chat .mes.last_mes [data-hm-original]');
  await fold.locator('summary').click();
  await page.waitForFunction(()=>document.querySelector('#chat .mes.last_mes [data-hm-original]')?.textContent.includes('不确定边界'));
  assert.equal((await view()).raw,uncertain);
  assert.equal(calls.length,before+1);
  await fold.locator('summary').click();
  respond('车停了。\n<options>\n<option>看看窗外。</option>\n<option>开门。</option>\n<option>等一等。</option>');
  await generate('继续。',true);
  assert.equal((await view()).raw.includes('</options>'),false);
  assert.equal(await page.locator('#chat .mes.last_mes .custom-hm-options').count(),1);
  async function clickRestored() {
    const root=page.locator('#chat .mes.last_mes [data-hemini-deck]');
    const buttons=root.locator('.opt');
    await buttons.first().waitFor({timeout:3000});
    assert.equal(await buttons.count(),3);
    await root.locator('[data-mode=replace]').click({timeout:2000});
    await buttons.first().click({timeout:2000});
    const box=page.locator('#send_textarea');
    assert.equal(await box.inputValue(),'看看窗外。');
    await box.fill('');
  }
  await clickRestored();
  assert.equal(calls.length,before+2);
  await page.evaluate(()=>SillyTavern.getContext().reloadCurrentChat());
  await page.waitForFunction(()=>document.querySelector('#chat .mes.last_mes .custom-hm-options'));
  assert.equal((await view()).raw.includes('</options>'),false);
  await clickRestored();
  assert.equal(errors.length,0);
  console.log('显示修复实机通过，覆盖流式、缺失标签、原文折叠、选项、重载、开关和原消息保护。');
  // 在临时页面挂一条纯文本卡片正则，核对先修显示副本、再交还卡片的实际顺序。
  const scoped=await page.evaluate(async()=>{
    const c=SillyTavern.getContext(),st=await import('/script.js');
    const ch=c.characters[c.characterId],ext=c.extensionSettings,id=c.chat.length-1,msg=c.chat[id];
    const source='<scene_time>周一｜傍晚｜街角｜晴</scene_time>\n雨停了。\n<action>往前走</action>';
    const old=msg.mes,rx=ch.data.extensions.regex_scripts,allowed=ext.character_allowed_regex,sp=c.streamingProcessor;
    const run=()=>c.messageFormatter.runStage(c.messageFormatter.stage.BEFORE_REGEX,msg.mes,{messageId:id});
    const rule={id:'format-fixture',scriptName:'测试排版',markdownOnly:true,placement:[2],disabled:false,promptOnly:false,
      minDepth:null,maxDepth:null,runOnEdit:true,substituteRegex:0,trimStrings:[],
      findRegex:'/<now_plot>([\\s\\S]*?)<\\/now_plot>/gi', replaceString:'【排版开始】$1【排版结束】'};
    try {
      msg.mes=source;
      ch.data.extensions.regex_scripts=[rule];
      ext.character_allowed_regex=[];
      const untrusted=run()===source;
      ext.character_allowed_regex=[ch.avatar];
      const wrapped=run();
      const rendered=st.messageFormatting(msg.mes,c.name2,false,false,id);
      const ordered=rendered.includes('【排版开始】') && rendered.indexOf('【排版开始】')<rendered.indexOf('雨停了。') &&
        rendered.indexOf('雨停了。')<rendered.indexOf('【排版结束】') && rendered.indexOf('【排版结束】')<rendered.indexOf('往前走');
      rule.disabled=true;
      const disabled=run()===source, intact=msg.mes===source && c.streamingProcessor===sp;
      msg.mes='<think>占位'+'\n'.repeat(85000);
      const start=performance.now();
      const blank=run()===msg.mes,elapsed=performance.now()-start;
      return {blank,elapsed,untrusted,wrapped:wrapped.includes('<now_plot>') && wrapped.includes('</now_plot>\n<action>'),
        ordered,disabled,intact};
    } finally {
      msg.mes=old;
      ch.data.extensions.regex_scripts=rx;
      ext.character_allowed_regex=allowed;
    }
  });
  const {elapsed,...flags}=scoped;
  assert(elapsed<500);
  console.log('8.5 万个连续空行，完整显示前处理耗时',elapsed.toFixed(2),'毫秒。');
  assert.deepEqual(flags,{blank:true,untrusted:true,wrapped:true,ordered:true,disabled:true,intact:true});
  console.log('临时卡片正则实机通过，卡片未授权和单条停用均保留原样，授权后只给正文排版，行动栏独立。');
  const keys=['worldDelta','stableCache','pluginSplit'];
  for (const k of keys) assert.equal((await inspect()).config[k],false);
  await page.evaluate(()=>window.__heminiPanelRuntime.open());
  await act('tab|tools');
  assert.equal(await page.locator('#hemini-settings-host details[data-fold="advanced"]').count(),0);
  for (const k of keys) await act('protocol|flag|'+k);
  await shot('资料与前缀','stableCache');
  await act('close');
  await page.evaluate(async()=>{
    const c=SillyTavern.getContext(),p=window.__heminiPanelRuntime.getProtocol();
    Object.assign(c.chatCompletionSettings,{chat_completion_source:'custom',custom_model:'pg-gemini-4-neon',
      custom_url:'http://127.0.0.1:1',custom_prompt_post_processing:'',openai_max_tokens:65535,openai_max_context:2000000});
    const wi=await import('/scripts/world-info.js'), st=await import('/script.js');
    const label='LayersFixture', book={entries:{}};
    for (const [content,order,constant] of [['东街常驻',10,true],['檐铃旧注',20,false],['雨声未歇',30,false]]) {
      const row=wi.createWorldInfoEntry(label,book);
      Object.assign(row,{constant,order,key:constant ? []:['喵喵桥'],content,position:0,role:0,
        selective:false,vectorized:false,disable:false,probability:100});
    }
    wi.worldInfoCache.set(label,book);
    wi.selected_world_info.push(label);
    st.setExtensionPrompt('1_memory','临时摘要甲',0,1,false,0);
    c.eventSource.on(c.eventTypes.WORLD_INFO_ACTIVATED,()=>st.setExtensionPrompt('4_vectors_data_bank','临时资料乙',0,1,false,0));
    const m=c.chat[0];c.chat.splice(1);m.mes='桥边的早晨。';m.swipes=[m.mes];m.swipe_id=0;
    if(m.swipe_info)m.swipe_info=m.swipe_info.slice(0,1);
    await c.saveChat();
    p.setConfig({toolSession:true,toolBody:true});
  });
  respond('伞面响了一声。');
  const first=await generate('去喵喵桥。',true);
  const audit=r=>JSON.stringify([r?.trusted,r?.notes,r?.channel,r?.worldDelta,r?.prefixMatch,r?.pluginRows,
    r?.layout?.map(l=>[l.source,l.chars]).filter(([n])=>!n.startsWith('hemini_')&&!n.startsWith('craft_'))]);
  assert(first?.channel?.session,audit(first));
  assert.equal(first.worldDelta?.initial,1,audit(first));
  assert.equal(first.pluginRows,2,audit(first));
  const firstBody=calls.at(-1).messages;
  const idx=token=>firstBody.findIndex(m=>m.content?.includes(token));
  assert(idx('东街常驻')>=0 && idx('东街常驻')<idx('去喵喵桥') && idx('去喵喵桥')<idx('檐铃旧注'));
  assert(idx('去喵喵桥')<idx('临时摘要甲') && idx('临时摘要甲')<idx('临时资料乙'));
  await page.evaluate(async()=>{
    const wi=await import('/scripts/world-info.js'),book=wi.worldInfoCache.get('LayersFixture');
    Object.values(book.entries).find(e=>e.order===20).content='檐铃新注';
    wi.worldInfoCache.set('LayersFixture',book);
  });
  respond('水面泛起圆圈。');
  const second=await generate('走到喵喵桥东边。',true);
  assert.equal(second.worldDelta?.changed,1,audit(second));
  assert.equal(second.worldDelta?.same,1);
  assert(second.prefixMatch?.common>0,audit(second));
  const secondBody=calls.at(-1).messages;
  assert(!JSON.stringify(secondBody).includes('檐铃旧注'));
  assert(secondBody.some(m=>m.content==='雨声未歇\n檐铃新注'));
  const firstEnd=firstBody.findIndex(m=>m.tool_call_id==='hm_sync_1');
  assert(firstEnd>0 && second.prefixMatch.common>=firstEnd+1);
  assert.deepEqual(secondBody.slice(0,firstEnd+1),firstBody.slice(0,firstEnd+1));
  await page.evaluate(async()=>{
    const wi=await import('/scripts/world-info.js');
    wi.selected_world_info.splice(wi.selected_world_info.indexOf('LayersFixture'),1);
  });
  const third=await generate('去码头。',true);
  assert.equal(third.worldDelta?.removed,2,audit(third));
  assert(!/檐铃|雨声未歇|东街常驻/.test(JSON.stringify(calls.at(-1).messages)));
  assert(!errors.length);
  console.log('实机资料检查通过，世界书刷新、撤下、2 类插件、分层对话连续发包，第二轮相同前缀',second.prefixMatch.common,'条。');
}
