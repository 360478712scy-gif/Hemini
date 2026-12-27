// 真实 ST + 酒馆助手 + 本机回环服务。只使用 host-fixture 的临时账户和合成数据。
import assert from 'node:assert/strict';

export async function checkCompat({page, generate, endpoint, packets, errors, respond}) {
  const panel=page.locator('#hemini-settings-host');
  // 只向测试账户加入两个合成的同地址模型和一个不可连接的异址档案。
  await page.evaluate(endpoint=>{
    const c=SillyTavern.getContext(), o=c.chatCompletionSettings;
    const model='pg-gemini-4-neon';
    Object.assign(o,{chat_completion_source:'custom',custom_model:model,custom_url:endpoint,custom_prompt_post_processing:''});
    document.getElementById('custom_model_id').value=model;
    const cm=c.extensionSettings.connectionManager;
    window.prevTestProfiles={profiles:cm.profiles,selectedProfile:cm.selectedProfile};
    const profile={mode:'cc',api:'custom','api-url':endpoint};
    Object.assign(cm,{selectedProfile:'line_a',profiles:[
      {...profile,id:'line_a',name:'同址 A',model},
      {...profile,id:'line_b',name:'同址 B',model:'pg-gemini-4-carbon',preset:'foreign','regex-preset':'other'},
      {...profile,id:'line_c',name:'异址 C',model:'another-model','api-url':'https://other.invalid/'}
    ]});
    window.testProfiles=JSON.stringify(cm.profiles);
    window.__heminiPanelRuntime.open();
  },endpoint);
  await panel.locator('[data-act="tab|engine"]').click();
  const fold=panel.locator('[data-act="fold|tools"]');
  if (await fold.getAttribute('aria-expanded')==='false') await fold.click();
  for (const key of ['lightRoute','toolBody']) {
    const toggle=panel.locator('.item[data-setting="'+key+'"] [role="switch"]');
    assert.equal(await toggle.getAttribute('aria-checked'),'true');
    for(const target of [false,true]){
      await toggle.click();
      await page.waitForFunction(({key,target})=>window.__heminiPanelRuntime.getProtocol().getConfig()[key]===target,{key,target});
      assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem('hemini-protocol-cfg-v1'))[k],key),target);
    }
  }
  assert.equal(await panel.locator('[data-setting="toolCoexist"]').count(),0);
  await panel.locator('.item[data-setting=routeRefresh] .item-b').click({timeout:6000});
  const swap=panel.locator('[data-act=switchLine]');
  await swap.click({timeout:6000});
  await panel.locator('.hm-pick button').filter({hasText:'同址 B'}).first().click({timeout:4500});
  await page.waitForFunction(()=>SillyTavern.getContext().chatCompletionSettings.custom_model==='pg-gemini-4-carbon',null,{timeout:4000});
  assert.equal(await page.evaluate(endpoint=>{
    const c=SillyTavern.getContext(),cm=c.extensionSettings.connectionManager;
    const ok=c.chatCompletionSettings.custom_url===endpoint && cm.selectedProfile==='line_a' &&
      c.chatCompletionSettings.preset_settings_openai==='Hemini-Test' && JSON.stringify(cm.profiles)===window.testProfiles;
    Object.assign(cm,window.prevTestProfiles);
    return ok;
  },endpoint),true);
  assert.equal(packets.length,0);
  await panel.locator('[data-act=close]').first().click();
  await page.waitForTimeout(380);
  console.log('工具调用和防路由默认开启，独立开关已验证');
  const model='market/anko的/gemini-4-helium', own='hemini_reply';
  const foreign='fixture_weather', text='车门已经打开。';
  const names=b=>(b.tools||[]).map(t=>t.function.name);
  const fn=(index,name,args)=>({id:'demo_'+index,type:'function',index,function:{name,arguments:JSON.stringify(args)}});
  const answer=(d,tools,body=null)=>{
    const finish_reason=tools.length?'tool_calls':'stop';
    const message={role:'assistant',content:body,...(tools.length?{tool_calls:tools}:{})};
    if (!d.stream) return {choices:[{index:0,message,finish_reason}]};
    const frame=(delta,end=null)=>'data: '+JSON.stringify({choices:[{index:0,delta,finish_reason:end}]})+'\n\n';
    return frame(message)+frame({},finish_reason)+'data: [DONE]\n\n';
  };
  const normal=d=>names(d).includes(own)?answer(d,[fn(0,own,{reply_text:text})]):answer(d,[],text);
  respond(normal);
  await page.evaluate(({endpoint,model})=>{
    const c=SillyTavern.getContext(),p=window.__heminiPanelRuntime.getProtocol();
    p.setConfig({mode:'full',toolBody:true,apologyRetry:false});
    Object.assign(c.chatCompletionSettings,{chat_completion_source:'custom',custom_model:model,custom_url:endpoint,
      custom_prompt_post_processing:'',function_calling:true,reverse_proxy:'',openai_max_context:64000});
    c.eventSource.makeFirst(c.eventTypes.CHAT_COMPLETION_SETTINGS_READY,d=>{
      const k=window.fixtureCase;
      if (k==='missing') delete d.type;
      if (k==='clone'||k==='both') d.messages=structuredClone(d.messages);
      if (k==='empty'||k==='both') d.tools=[];
      if (k==='auto'||k==='both') d.tool_choice='auto';
      if (k==='none') d.tool_choice='none';
      if (k==='named') d.tool_choice={type:'function',function:{name:'fixture_weather'}};
      if (k==='collision'||k==='mvu') {
        d.tools=[{type:'function',function:{name:k==='mvu'?'mvu_VariableUpdate':'hemini_scene',parameters:{type:'object',properties:{}}}}];
        d.tool_choice='auto';
      }
    });
  },{endpoint,model});
  if (process.env.HEMINI_COMPAT_TEST === 'checklist') {
    const {hostCases}=await import('./checklist.mjs');
    return hostCases({page,generate,respond,answer,fn,own,packets});
  }
  const check=async(k,stream,post='',share=false)=>{
    await page.evaluate(({k,post,share})=>{
      window.fixtureCase=k;
      window.__heminiPanelRuntime.getProtocol().setConfig({toolBody:k!=='offShare'});
      Object.assign(SillyTavern.getContext().chatCompletionSettings,{function_calling:k!=='off',custom_prompt_post_processing:post});
    },{k,post,share});
    const n=packets.length;
    const rec=await generate('合成测试 '+n,stream);
    assert.equal(packets.length,n+1,k);
    const b=packets.at(-1).body;
    assert.equal(b.model,model);
    const matches=await page.evaluate(t=>SillyTavern.getContext().chat.at(-1).mes===t,text);
    if(!matches) console.log('未写回',k,stream,post,n,names(b),b.tool_choice,rec.channel,await page.evaluate(()=>SillyTavern.getContext().chat.at(-1).mes?.length));
    assert(matches,k);
    return {b,c:rec.channel};
  };
  for (const [k,stream,post] of [['normal',true],['missing',true,'semi_tools'],['missing',false],['clone',true],['clone',false],
    ['empty',false],['auto',true],['both',true],['normal',false,'strict_tools'],['off',false],['off',true],['normal',true,'merge'],['normal',true,'semi'],['normal',false,'strict']]) {
    const {b,c}=await check(k,stream,post);
    assert.deepEqual(names(b),[own,'hemini_scene'],k);
    assert.deepEqual(b.tool_choice,{type:'function',function:{name:own}});
    assert(c.sent && c.compat && c.path==='tool' && c.frames>0,k);
  }
  for (const [k,stream,post] of [['none',true],['mvu',true],['collision',false]]) {
    const {b,c}=await check(k,stream,post,true);
    const peers=k==='mvu'?['mvu_VariableUpdate']:k==='collision'?['hemini_scene']:[];
    assert.deepEqual(names(b),[...peers,own,k==='collision'?'hemini_scene_1':'hemini_scene'],k);
    assert.deepEqual(b.tool_choice,peers.length?'required':{type:'function',function:{name:own}},k);
    assert(c.sent && c.compat && c.path==='tool' && c.frames>0,k);
    assert.equal(!!c.shared,!!peers.length,k);
  }
  console.log('主请求、空工具、完整复制、指定格式及函数开关验证通过。');
  await page.evaluate(name=>{
    window.pluginCalls=[];
    SillyTavern.getContext().registerFunctionTool({name,displayName:'天气',description:'模拟天气',
      parameters:{type:'object',properties:{city:{type:'string'}},required:['city']},
      action:async args=>{window.pluginCalls.push(args.city);return '晴天';}});
  },foreign);
  for (const [k,stream,share] of [['offShare',true,false],['named',false,true],['share',true,true],['share',false,true]]) {
    const {b,c}=await check(k,stream,'',share);
    const enabled=k!=='offShare';
    assert.deepEqual(names(b),enabled?[foreign,own,'hemini_scene']:[foreign],k);
    assert.equal(!!c.shared,enabled);
    assert.equal(b.tools[0].function.parameters.properties.city.type,'string');
    assert.deepEqual(b.tool_choice,enabled?'required':'auto');
    assert.equal(b.messages.some(m=>m.role==='tool'),enabled);
  }
  console.log('实际插件注册、开关、工具顺序和指定选择验证通过。');
  for (const stream of [true,false]) for (const mixed of [true,false]) {
    await page.evaluate(async()=>{
      const c=SillyTavern.getContext();
      while(c.chat.length>1) await c.deleteLastMessage();
      window.pluginCalls=[];
    });
    const n=packets.length;
    respond(d=>{
      const tools=mixed?[fn(0,own,{reply_text:text})]:[];
      tools.push(fn(tools.length,foreign,{city:'上海'}));
      return packets.length===n+1 ? answer(d,tools) : answer(d,[],'天气结果。');
    });
    const result=await page.evaluate(async stream=>{
      const c=SillyTavern.getContext(),p=window.__heminiPanelRuntime.getProtocol();
      p.setConfig({toolBody:true,apologyRetry:true});
      c.chatCompletionSettings.stream_openai=stream;
      const st=await import('/script.js');st.setOnlineStatus('fixture');
      document.querySelector('#send_textarea').value='查询天气';
      await c.generate('normal');
      return {calls:window.pluginCalls,final:c.chat.at(-1).mes,stories:c.chat.filter(m=>m.mes==='车门已经打开。').length};
    },stream);
    assert.deepEqual(result.calls,['上海']);
    assert.equal(result.final,'天气结果。');
    assert.equal(result.stories,mixed?1:0);
    assert.equal(packets.length,n+2);
    assert.deepEqual(names(packets[n].body),[foreign,own,'hemini_scene']);
    const follow=packets[n+1].body;
    // 分层续轮同时有上下文、历史及真实插件回执。逐项匹配，不将历史计作插件执行。
    assert.deepEqual(names(follow),[foreign,own,'hemini_scene']);
    assert.equal(follow.tool_choice,'required');
    const calls=follow.messages.flatMap(m=>m.tool_calls || []);
    const results=follow.messages.filter(m=>m.role==='tool');
    assert.equal(new Set(calls.map(t=>t.id)).size,calls.length);
    assert.deepEqual(results.map(m=>m.tool_call_id).sort(),calls.map(t=>t.id).sort());
    const weather=calls.filter(t=>t.function.name===foreign);
    assert.equal(weather.length,1);
    assert.equal(results.filter(m=>m.tool_call_id===weather[0].id && m.content.includes('晴天')).length,1);
    assert(!calls.some(t=>t.function.name===own && t.id==='demo_0'));
    console.log('插件执行一次，宿主续轮一次',stream,mixed);
  }
  assert.deepEqual(errors,[]);
  console.log('兼容回环通过，实际收到',packets.length,'次请求');
}
