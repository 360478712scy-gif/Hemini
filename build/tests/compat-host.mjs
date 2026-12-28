// 真实 ST + 酒馆助手 + 本机回环服务。只使用 host-fixture 的临时账户和合成数据。
import assert from 'node:assert/strict';
import { panelSteps } from './panel-steps.mjs';

export async function checkCompat({page, generate, endpoint, packets, errors, respond}) {
  const panel=page.locator('#hemini-settings-host');
  const steps=panelSteps(page);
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
  },endpoint);
  await steps.open('engine');
  await steps.enter('apiConnection','switchLine');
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
  await steps.close();
  console.log('同址切换仅更改模型，保留当前连接和预设。');
  const model='market/anko的/gemini-4-helium';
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
  respond(d=>answer(d,[],text));
  await page.evaluate(({endpoint,model})=>{
    const c=SillyTavern.getContext(),p=window.__heminiPanelRuntime.getProtocol();
    p.setConfig({mode:'full',apologyRetry:false});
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
      if (k==='mvu') {
        d.tools=[{type:'function',function:{name:'mvu_VariableUpdate',parameters:{type:'object',properties:{}}}}];
        d.tool_choice='auto';
      }
    });
  },{endpoint,model});
  if (process.env.HEMINI_COMPAT_TEST === 'checklist') {
    const {hostCases}=await import('./checklist.mjs');
    return hostCases({page,generate,respond,answer,packets});
  }
  const check=async(k,stream,post='')=>{
    await page.evaluate(({k,post})=>{
      window.fixtureCase=k;
      Object.assign(SillyTavern.getContext().chatCompletionSettings,{function_calling:k!=='off',custom_prompt_post_processing:post});
    },{k,post});
    const n=packets.length;
    const rec=await generate('合成测试 '+n,stream);
    assert.equal(packets.length,n+1,k);
    const b=packets.at(-1).body;
    assert.equal(b.model,model);
    const matches=await page.evaluate(t=>SillyTavern.getContext().chat.at(-1).mes===t,text);
    if(!matches) console.log('未写回',k,stream,post,n,names(b),b.tool_choice,rec.channel,await page.evaluate(()=>SillyTavern.getContext().chat.at(-1).mes?.length));
    assert(matches,k);
    assert.equal(rec.channel.path,'direct',k);
    return b;
  };
  for (const [k,stream,post] of [['normal',true],['missing',true,'semi_tools'],['missing',false],['clone',true],['clone',false],
    ['empty',false],['auto',true],['both',true],['normal',false,'strict_tools'],['off',false],['off',true],['normal',true,'merge'],['normal',true,'semi'],['normal',false,'strict']]) {
    const b=await check(k,stream,post);
    assert.deepEqual(names(b),[],k);
    assert([undefined,null,'auto','none'].includes(b.tool_choice),k);
    assert(!b.messages.some(m=>m.role==='tool' || m.tool_calls?.length),k);
  }
  const variable=await check('mvu',true);
  assert.deepEqual(names(variable),['mvu_VariableUpdate']);
  assert.equal(variable.tool_choice,'auto');
  console.log('普通文本、空工具、完整复制、指定格式及变量插件请求验证通过。');
  await page.evaluate(name=>{
    window.pluginCalls=[];
    SillyTavern.getContext().registerFunctionTool({name,displayName:'天气',description:'模拟天气',
      parameters:{type:'object',properties:{city:{type:'string'}},required:['city']},
      action:async args=>{window.pluginCalls.push(args.city);return '晴天';}});
  },foreign);
  for (const [k,stream] of [['off',true],['named',false],['none',true],['auto',true],['auto',false]]) {
    const b=await check(k,stream);
    if (k==='off') {
      assert.deepEqual(names(b),[]);
      continue;
    }
    assert.deepEqual(names(b),[foreign],k);
    assert.equal(b.tools[0].function.parameters.properties.city.type,'string');
    assert.deepEqual(b.tool_choice,k==='named'?{type:'function',function:{name:foreign}}:k,k);
    assert(!b.messages.some(m=>m.role==='tool' || m.tool_calls?.length),k);
  }
  console.log('原生插件注册、开关、参数和指定选择验证通过。');
  for (const stream of [true,false]) {
    await page.evaluate(async()=>{
      const c=SillyTavern.getContext();
      while(c.chat.length>1) await c.deleteLastMessage();
      window.pluginCalls=[];
    });
    const n=packets.length;
    respond(d=>packets.length===n+1 ? answer(d,[fn(0,foreign,{city:'上海'})]) : answer(d,[],'天气结果。'));
    const result=await page.evaluate(async stream=>{
      const c=SillyTavern.getContext(),p=window.__heminiPanelRuntime.getProtocol();
      window.fixtureCase='normal';
      p.setConfig({apologyRetry:true});
      c.chatCompletionSettings.stream_openai=stream;
      const st=await import('/script.js');st.setOnlineStatus('fixture');
      document.querySelector('#send_textarea').value='查询天气';
      await c.generate('normal');
      return {calls:window.pluginCalls,final:c.chat.at(-1).mes};
    },stream);
    assert.deepEqual(result.calls,['上海']);
    assert.equal(result.final,'天气结果。');
    assert.equal(packets.length,n+2);
    assert.deepEqual(names(packets[n].body),[foreign]);
    const follow=packets[n+1].body;
    // 宿主应只续轮一次，且原生插件调用和回执一一对应。
    assert.deepEqual(names(follow),[foreign]);
    assert.equal(follow.tool_choice,'auto');
    const calls=follow.messages.flatMap(m=>m.tool_calls || []);
    const results=follow.messages.filter(m=>m.role==='tool');
    assert.equal(calls.length,1);
    assert.deepEqual(results.map(m=>m.tool_call_id).sort(),calls.map(t=>t.id).sort());
    const weather=calls.filter(t=>t.function.name===foreign);
    assert.equal(weather.length,1);
    assert.equal(results.filter(m=>m.tool_call_id===weather[0].id && m.content.includes('晴天')).length,1);
    console.log('插件执行一次，宿主续轮一次',stream);
  }
  assert.deepEqual(errors,[]);
  console.log('兼容回环通过，实际收到',packets.length,'次请求');
}
