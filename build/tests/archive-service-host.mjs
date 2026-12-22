// 临时酒馆。经宿主原生 ChatCompletionService 收取本地构造的非流式回包。
import assert from 'node:assert/strict';
import path from 'node:path';
export async function testArchiveService({page,errors}) {
  const sent = [], name = 'gemini-3.5-flash';
  const answer = (n,end='stop') => ({json:{choices:[{finish_reason:end,
    message:{role:'assistant',content:JSON.stringify({volume_summary:'站台纪要'+n,ledger:{inventory:'票据'+n}})}}]}});
  let reply=answer(1);
  await page.route('**/api/backends/chat-completions/generate',async route=>{
    sent.push(route.request().postDataJSON());
    if (reply==='abort') return route.abort('failed');
    return route.fulfill(reply);
  });
  await page.evaluate(name=>{
    const rt=window.__heminiPanelRuntime,c=SillyTavern.getContext();
    Object.assign(c.chatCompletionSettings,{chat_completion_source:'custom',custom_url:location.origin+'/fixture/archive'});
    c.chat.splice(1);
    for (let i=1;i<=34;i++) c.chat.push({is_system:false,is_user:i%2===1,name:i%2?'旅客':'站长',
      mes:'车次'+String(i).padStart(2,'0')+'，核对车票。'.repeat(48),extra:{}});
    rt.setSummaryConfig({batchSize:14,keepRecent:6,modelMode:'custom',customModel:name,autoEnabled:false});
    rt.getSummaryEngine().openModal();
  },name);
  const button = k=>page.locator('[data-sa="'+k+'"]');
  const status=()=>page.locator('#sum-msg').innerText();
  const shot=async fn=>{
    if(process.env.HEMINI_SHOTS)await page.screenshot({path:path.join(process.env.HEMINI_SHOTS,fn+'.png')});
  };
  const snapshot=()=>page.evaluate(()=>{
    const c=SillyTavern.getContext(),s=c.chatMetadata.hemini_summary;
    return {volumes:s?.volumes?.map(v=>[v.from,v.to])||[],ledger:s?.ledger?.inventory,hidden:c.chat.map((m,i)=>m.is_system?i:0).filter(Boolean),
      total:c.chat.length,saved:JSON.stringify([c.chat.map(m=>[m.mes,m.is_system,m.extra?.hemini_archive]),s])};
  });
  const run = async (id='runNow')=>{
    const before=sent.length;
    await button(id).click();
    await page.waitForFunction(()=>!window.__heminiPanelRuntime.getSummaryEngine().getBadge().busy);
    assert.equal(sent.length,before+1);
    const data=sent.at(-1);
    assert(data.model===name && data.stream===false && data.messages.length===2 && !data.tools);
    assert(!data.messages[1].content.includes('车次29'));
    return await status();
  };
  assert.match(await button('runNow').innerText(),/14/);
  await run();
  const saved=await snapshot();
  assert.deepEqual(saved.volumes,[[1,14]]);
  assert.equal(saved.ledger,'票据1');
  assert.deepEqual(saved.hidden,Array.from({length:14},(_,i)=>i+1));
  const sampleErr = message=>({json:{error:{message}}});
  const generic='请核对模型配置、返回格式或聊天是否变化';
  const cases=[
    [sampleErr('Bad Request'),/拒绝|参数|请求无效|请求有误/],
    [sampleErr('Too Many Requests'),/频繁|限流|稍后/],
    [sampleErr('Prompt was blocked due to : SAFETY'),/拦截|阻止|安全|过滤/],
    [sampleErr('Failed to fetch'),/连接|网络/],
    [sampleErr('Provider error with dummy-token-654'),/后台/],
    [sampleErr('context_length_exceeded'),/减少每卷消息数/],
    [answer(2,'length'),/输出上限/],
    [answer(2,'content_filter'),/拦截/],
    [{json:{choices:[{message:{refusal:'dummy-token-654'}}]}},/拒绝生成/],
    [{json:{choices:[{message:{content:'{"volume_summary":'}}]}},/JSON/]
  ];
  for (const [res,expected] of cases) {
    reply=res;
    const msg=await run();
    assert(!msg.includes('dummy-token-654'));
    assert.deepEqual(await snapshot(),saved);
    assert(!msg.includes(generic) && msg.includes('15～28') && expected.test(msg),msg);
    if(res===cases[5][0]) {
      await shot('archive-context');
      for(const width of [320,390]) {
        await page.setViewportSize({width,height:width===320?568:844});
        assert(await page.locator('#sum-ft').evaluate(n=>n.scrollWidth<=n.clientWidth+1 &&
          n.getBoundingClientRect().bottom<=innerHeight+1),'归档错误与按钮应适配窄屏');
      }
    }
  }
  reply=sampleErr('Too Many Requests');
  const auto=()=>page.evaluate(()=>window.__heminiPanelRuntime.getSummaryEngine().summarizeNow(true));
  const before=sent.length;
  assert(!(await auto()).ok);
  assert(!(await auto()).ok);
  assert.equal(sent.length,before+1,'同一批未改动，不重复扣费');
  assert.deepEqual(await snapshot(),saved);
  reply=answer(2);
  await page.evaluate(()=>window.__heminiPanelRuntime.getSummaryEngine().updateCfg({customModel:'fixture-backup'}));
  assert.equal(sent.length,before+1,'改设置时不后台请求');
  assert((await auto()).ok,'换总结模型后下一次自动归档能继续');
  assert.equal(sent.length,before+2);
  assert.equal(sent.at(-1).model,'fixture-backup');
  assert(!sent.at(-1).messages[1].content.includes('车次29'));
  const result=await snapshot();
  assert.deepEqual(result.volumes,[[1,14],[15,28]]);
  assert.equal(result.ledger,'票据2');
  assert.equal(result.total,35);
  assert.deepEqual(result.hidden,Array.from({length:28},(_,i)=>i+1));
  assert.equal(errors.length,0);
  console.log('归档回归通过。十类失败保留原文和首卷，切换模型后第二卷成功，开场与最近六条保留。');
}
