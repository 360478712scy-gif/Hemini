// 临时酒馆。复查自动总结不需要玩家插手的几种情况，总结回包均为本地合成。
import assert from 'node:assert/strict';
export async function testArchiveRecoveryHost({page,errors}) {
  const answer = n => ({json:{choices:[{finish_reason:'stop',message:{role:'assistant',
    content:JSON.stringify({volume_summary:'第'+n+'批纪要',ledger:{timePlace:'时间'+n}})}}]}});
  const sent = [], chats = [];
  let respond = route=>route.fulfill(answer(sent.length));
  await page.route('**/api/backends/chat-completions/generate',async route=>{
    const d=route.request().postDataJSON(), text=JSON.stringify(d.messages);
    if (text.includes('小说剧情档案员')) { sent.push(d); return respond(route); }
    chats.push(text);
    return route.fulfill({json:{choices:[{finish_reason:'stop',message:{role:'assistant',content:'窗外又下起了雨。'}}]}});
  });
  const seed = (n,cfg={})=>page.evaluate(async({n,cfg})=>{
    const st=await import('/script.js');
    await st.doNewChat({deleteCurrentChat:false});
    const c=SillyTavern.getContext();
    for(let i=1;i<=n;i++){
      const mes='第'+i+'楼，核对车票。'.repeat(12), u=i%2===1;
      c.chat.push({is_system:false,is_user:u,name:u?c.name1:c.name2,mes,extra:{},...(u?{}:{swipe_id:0,swipes:[mes],swipe_info:[{extra:{}}]})});
    }
    await c.saveChat();await c.reloadCurrentChat();
    window.__heminiPanelRuntime.setSummaryConfig({autoEnabled:false,batchSize:6,keepRecent:4,modelMode:'main',profileId:'',customModel:''});
    window.__heminiPanelRuntime.setSummaryConfig({autoEnabled:true,...cfg});
  },{n,cfg});
  const turn = (stream=false)=>page.evaluate(async stream=>{
    const st=await import('/script.js'),c=SillyTavern.getContext();
    st.setOnlineStatus('fixture');c.chatCompletionSettings.stream_openai=stream;
    document.querySelector('#send_textarea').value='继续往前走。';
    await c.generate('normal');
  },stream);
  const state = ()=>page.evaluate(()=>{
    const c=SillyTavern.getContext(),b=window.__heminiPanelRuntime.getSummaryEngine().getBadge();
    return {ranges:window.__heminiPanelRuntime.getSummaryEngine().album().volumes.map(v=>v.from+'-'+v.to).join(),
      hidden:c.chat.filter(m=>m.is_system).length,busy:b.busy,issue:b.issue};
  });
  const until = ranges=>page.waitForFunction(r=>window.__heminiPanelRuntime.getSummaryEngine().album().volumes
    .map(v=>v.from+'-'+v.to).join()===r,ranges,{timeout:8000});

  await seed(9); await turn(); await until('1-6');
  assert.equal(sent.length,1,'关闭流式也会自动归档');

  await seed(9); respond=route=>route.fulfill({json:{error:{message:'Too Many Requests'}}});
  let n=sent.length;
  await turn(); await page.waitForTimeout(2100);
  assert.equal(sent.length,n+1); assert.equal((await state()).issue,'','偶发限流不提示玩家');
  respond=route=>route.fulfill(answer(2)); await turn(); await until('1-6');

  let give; const hold=()=>{respond=async route=>{await new Promise(r=>{give=r});await route.fulfill(answer(3)).catch(()=>{})}};
  const busy = v=>page.waitForFunction(v=>window.__heminiPanelRuntime.getSummaryEngine().isBusy()===v,v,{timeout:8000});
  await seed(9); hold(); await turn(); await busy(true); await page.waitForTimeout(300);
  await page.evaluate(()=>SillyTavern.getContext().stopGeneration()); await page.waitForTimeout(300);
  assert.equal((await state()).busy,true,'点停正文不影响后台总结'); give(); await until('1-6');
  assert.equal(await page.locator('#toast-container .toast-error').count(),0,'失败和打断都不弹酒馆的红框');

  await seed(9); hold(); await turn(); await busy(true);
  await page.evaluate(()=>SillyTavern.getContext().reloadCurrentChat()); await turn(); give(); await until('1-6');
  assert.equal((await state()).hidden,6,'等待时重载聊天并继续聊，结果照常写入');

  respond=route=>route.fulfill(answer(5));
  for (const refresh of ['affected','all']) {
    await seed(13);
    await page.evaluate(refresh=>window.TavernHelper.createChatMessages([{role:'user',message:'脚本代写'},{role:'assistant',message:'脚本回复'}],{refresh}),refresh);
    await until('1-6');
  }

  await seed(24,{autoEnabled:false});
  for(let i=0;i<3;i++) await page.evaluate(()=>window.__heminiPanelRuntime.getSummaryEngine().summarizeNow(false));
  assert.equal((await state()).ranges,'1-6,7-12,13-18');
  await page.evaluate(()=>document.querySelector('.mes[mesid="8"] .mes_edit').click());
  await page.locator('#curEditTextarea').waitFor();
  await page.evaluate(()=>{document.querySelector('#curEditTextarea').value='改成另一段剧情。';document.querySelector('.mes[mesid="8"] .mes_edit_done').click()});
  await until('1-6,13-18');
  await page.evaluate(()=>window.__heminiPanelRuntime.setSummaryConfig({autoEnabled:true}));
  await turn(); await until('1-6,7-12,13-18');
  assert(JSON.stringify(sent.at(-1).messages).includes('改成另一段剧情'));

  // 换预设后原文要能发出去，存盘后重新打开也一样。换回来自动收起。
  const preset = name=>page.evaluate(async name=>{await SillyTavern.getContext().executeSlashCommandsWithOptions('/preset '+name)},name);
  await preset('Default');
  await page.waitForFunction(()=>!SillyTavern.getContext().chat.some(m=>m.is_system));
  await page.waitForTimeout(600); await page.evaluate(()=>SillyTavern.getContext().reloadCurrentChat());
  await turn(); assert(chats.at(-1).includes('第1楼') && chats.at(-1).includes('第17楼'),'别的预设能看到全部原文');
  await preset('Hemini-Test');
  await page.waitForFunction(()=>window.__heminiPanelRuntime?.getSummaryEngine?.()?.album?.().volumes.length===3 &&
    SillyTavern.getContext().chat.filter(m=>m.is_system).length===18,null,{timeout:12000});
  await turn(); assert(!chats.at(-1).includes('第1楼') && chats.at(-1).includes('批纪要'));
  assert.equal(errors.length,0);
  console.log('自动总结自愈通过。非流式触发、限流重试、点停、途中重载与续聊、脚本写楼、改旧楼、换预设均无需玩家操作。');
}
