// 临时酒馆。经宿主原生 ChatCompletionService 收取本地构造的非流式回包。
import assert from 'node:assert/strict';
import path from 'node:path';
export async function testArchiveService({page,errors}) {
  const sent = [], name = 'gemini-3.5-flash';
  const answer = (n,end='stop') => ({json:{choices:[{finish_reason:end,
    message:{role:'assistant',content:JSON.stringify({volume_summary:'站台纪要'+n,ledger:{inventory:'票据'+n}})}}]}});
  const tool = (n,reason='tool_calls')=>({json:{choices:[{finish_reason:reason,message:{role:'assistant',content:null,
    tool_calls:[{id:'archive_'+n,type:'function',function:{name:'hemini_archive',arguments:answer(n).json.choices[0].message.content}}]}}]}});
  const checkTool = data=>{
    assert.equal(data.tool_choice,'required');
    assert.deepEqual(data.tools.map(t=>t.function.name),['hemini_archive']);
    assert.deepEqual(data.tools[0].function.parameters.required,['volume_summary','ledger','events']);
  };
  let reply=tool(1);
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
  // 被拦或过长时会自动缩小下一批。逐条核对提示前先恢复原批次。
  const fresh = ()=>page.evaluate(()=>{
    const rt=window.__heminiPanelRuntime;
    rt.setSummaryConfig({autoEnabled:true});rt.setSummaryConfig({autoEnabled:false});
  });
  const run = async (id='runNow')=>{
    await fresh();
    const before=sent.length;
    await button(id).click();
    await page.waitForFunction(()=>!window.__heminiPanelRuntime.getSummaryEngine().getBadge().busy);
    assert.equal(sent.length,before+1);
    const data=sent.at(-1);
    assert(data.model===name && data.stream===false && data.messages.length===2);
    checkTool(data);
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
    [sampleErr('Bad Request: tools are not supported'),/不支持工具/],
    [sampleErr('Bad Request'),/拒绝|参数|请求无效|请求有误/],
    [sampleErr('Too Many Requests'),/频繁|限流|稍后/],
    [sampleErr('Prompt was blocked due to : SAFETY'),/拦截了总结输入/],
    [sampleErr('Failed to fetch'),/连接|网络/],
    [sampleErr('Provider error with dummy-token-654'),/后台/],
    [sampleErr('context_length_exceeded'),/减少每卷消息数/],
    [answer(2,'length'),/输出上限/],
    [tool(2,'length'),/输出上限/],
    [tool(2,'content_filter'),/过滤了总结输出/],
    [{json:{...answer(2,'length').json,usage:{completion_tokens_details:{reasoning_tokens:2378}}}},/思考用了 2378 Token/],
    [{json:{...answer(2).json,status:'incomplete',incomplete_details:{reason:'max_output_tokens'},usageMetadata:{thoughtsTokenCount:8191}}},/思考用了 8191 Token/],
    [{json:{...answer(2).json,status:'incomplete'}},/中断/],
    [{json:{choices:[{message:{content:'{"volume_summary":"前半"}\n{"ledger":'}}]}},/格式不完整/],
    [answer(2,'content_filter'),/过滤了总结输出/],
    [sampleErr('Bad Request: Unsupported safety settings for this model'),/不支持这项安全参数/],
    [sampleErr('Forbidden: not allowed to change safety settings'),/无权修改安全设置/],
    [sampleErr('Unknown parameter: content_filter is not supported'),/安全参数/],
    [sampleErr('Please check safety settings'),/未取得具体原因/],
    [{json:{promptFeedback:{blockReason:'BLOCK_REASON_UNSPECIFIED'}}},/未返回文本/],
    [{json:{promptFeedback:{blockReason:'SAFETY'}}},/拦截了总结输入/],
    [{json:{candidates:[{finishReason:'MAX_TOKENS'}]}},/输出上限/],
    [{json:{candidates:[{finishReason:'SAFETY'}]}},/过滤了总结输出/],
    [{json:{choices:[{message:{refusal:'dummy-token-654'}}]}},/拒绝生成/],
    [{json:{choices:[{message:{content:'{"volume_summary":'}}]}},/格式不完整/]
  ];
  for (const [res,expected] of cases) {
    reply=res;
    const msg=await run();
    assert(!msg.includes('dummy-token-654'));
    assert.deepEqual(await snapshot(),saved);
    assert(!msg.includes(generic) && msg.includes('15～28') && expected.test(msg),msg);
    if(res===cases[6][0]) {
      await shot('archive-context');
      for(const width of [320,390]) {
        await page.setViewportSize({width,height:width===320?568:844});
        assert(await page.locator('#sum-ft').evaluate(n=>n.scrollWidth<=n.clientWidth+1 &&
          n.getBoundingClientRect().bottom<=innerHeight+1),'归档错误与按钮应适配窄屏');
      }
    }
  }
  // 即使收到能解析的完整 JSON，明确的截断、过滤也不允许改变首卷和聊天。
  await page.evaluate(()=>{
    const c=SillyTavern.getContext();
    c.extensionSettings.connectionManager.profiles.push({id:'archive-only',name:'归档测试',api:'custom',mode:'cc',
      model:'pg-gemini-helium','api-url':location.origin+'/fixture/other'});
    Object.assign(c.chatCompletionSettings,{custom_model:'fixture-main',openai_max_tokens:65535,
      custom_include_headers:'X-Archive: {{user}}',custom_include_body:'detail: "{{user}}"',
      custom_exclude_body:'- frequency_penalty',custom_prompt_post_processing:'merge'});
  });
  const select = (mode,cap=65535,model='pg-gemini-4-hydrogen') => page.evaluate(({mode,cap,model})=>{
    const c=SillyTavern.getContext();
    c.chatCompletionSettings.openai_max_tokens=cap;
    window.__heminiPanelRuntime.setSummaryConfig({modelMode:mode,profileId:'archive-only',customModel:model});
  },{mode,cap,model});
  const attempt = async (value,expected)=>{
    await fresh();
    const n=sent.length;
    reply=value;
    const result=await page.evaluate(()=>window.__heminiPanelRuntime.getSummaryEngine().summarizeNow(false));
    assert.equal(sent.length,n+1);
    assert(!result.ok && expected.test(result.msg) && !result.msg.includes('X-Archive'),result.msg);
    assert.deepEqual(await snapshot(),saved);
    return sent.at(-1);
  };
  for(const mode of ['main','profile','custom']){
    await select(mode);
    for(const [reason,msg] of [['length',/输出上限/],[' MAX_TOKENS ',/输出上限/],['safety',/过滤了总结输出/],
      ['content_filter',/过滤了总结输出/],['blocklist',/过滤了总结输出/],['recitation',/过滤了总结输出/],['refusal',/拒绝生成/]]){
      const d=await attempt(answer(2,reason),msg);
      checkTool(d);
      assert.equal(d.max_tokens,mode==='main'?65535:16384);
      if(mode==='profile'){
        assert.equal(d.model,'pg-gemini-helium');
        assert(!d.custom_include_headers && !d.custom_exclude_body && !d.custom_prompt_post_processing);
        assert.equal(d.custom_include_body,'reasoning_effort: low');
      }else{
        assert.equal(d.custom_include_headers,'X-Archive: 小舟');
        assert.equal(d.custom_include_body,'detail: "小舟"');
        assert.equal(d.custom_exclude_body,'- frequency_penalty');
        assert.equal(d.custom_prompt_post_processing,'merge');
      }
    }
  }
  await page.evaluate(()=>Object.assign(SillyTavern.getContext().chatCompletionSettings,
    {custom_include_headers:'',custom_include_body:'',custom_exclude_body:'',custom_prompt_post_processing:''}));
  for(const mode of ['custom','profile'])for(const cap of [4096,8192,12500,16384,65535]){
    await select(mode,cap);
    const d=await attempt(answer(2,'length'),/输出上限/);
    assert.equal(d.max_tokens,Math.max(8192,Math.min(cap,16384)));
    assert.equal(d.custom_include_body,'reasoning_effort: low');
    assert.equal(await page.evaluate(()=>SillyTavern.getContext().chatCompletionSettings.openai_max_tokens),cap);
  }
  // 只核对发给本机宿主的请求，连接请求由本页接收，不会访问外部模型。
  for (const [source,model,effort] of [['makersuite','gemini-4-neon',undefined],['makersuite','gemini-2.5-flash','low'],
    ['vertexai','gemini-3.5-flash','low'],['makersuite','gemini-2.0-flash',undefined],
    ['custom','gemini-3.5-flash',undefined]]) {
    await page.evaluate(source=>{SillyTavern.getContext().chatCompletionSettings.chat_completion_source=source},source);
    await select('custom',12000,model);
    const d=await attempt({json:{candidates:[{finishReason:'MAX_TOKENS'}]}},/输出上限/);
    assert.equal(d.chat_completion_source,source);
    assert.equal(d.model,model);
    assert.equal(d.max_tokens,12000);
    if (model === 'gemini-4-neon') assert.equal(d.include_reasoning,true);
    // 参数由酒馆组装，自动档可能不写，也可能写成 auto。
    assert.equal(d.reasoning_effort??'auto',effort??'auto');
    assert(!d.custom_include_body);
    if(source!=='custom') assert(!d.custom_url);
  }
  await select('custom',65535,name);
  reply=sampleErr('Too Many Requests');
  const auto=()=>page.evaluate(()=>window.__heminiPanelRuntime.getSummaryEngine().summarizeNow(true));
  const before=sent.length;
  await fresh();
  assert(!(await auto()).ok);
  assert(!(await auto()).ok);
  assert.equal(sent.length,before+2,'偶发失败后下一次就重试');
  assert(!(await auto()).ok);
  assert.equal(sent.length,before+2,'接着失败就先让过，不逐轮扣费');
  assert.deepEqual(await snapshot(),saved);
  reply=tool(2);
  await page.evaluate(()=>window.__heminiPanelRuntime.getSummaryEngine().updateCfg({customModel:'fixture-backup'}));
  assert.equal(sent.length,before+2,'改设置时不后台请求');
  assert((await auto()).ok,'换总结模型后下一次自动归档能继续');
  assert.equal(sent.length,before+3);
  assert.equal(sent.at(-1).model,'fixture-backup');
  checkTool(sent.at(-1));
  assert(!sent.at(-1).messages[1].content.includes('车次29'));
  const result=await snapshot();
  assert.deepEqual(result.volumes,[[1,14],[15,28]]);
  assert.equal(result.ledger,'票据2');
  assert.equal(result.total,35);
  assert.deepEqual(result.hidden,Array.from({length:28},(_,i)=>i+1));
  assert.equal(errors.length,0);
  console.log('归档回归通过。三条连接的归档工具、截断保护、参数隔离、思考档和额度通过。切换模型后第二卷成功，开场与最近六条保留。');
}
