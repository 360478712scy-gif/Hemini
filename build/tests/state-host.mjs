// 在独立酒馆的内存世界书中测试真正的关键词扫描，所有模型回包均由本地夹具提供。
import assert from 'node:assert/strict';
// 选中角色会触发旧世界书的提示词预览。等它完成扫描后再装入测试书，
// 避免酒馆把预览时的深度注入与首轮新书混用。未触发预览时无需等待。
async function waitForInitialPreview(page) {
  await page.waitForFunction(() => {
    const events = window.__testEvents;
    return events.lastIndexOf('GENERATION_STARTED=true') <= events.lastIndexOf('CHAT_COMPLETION_PROMPT_READY=true');
  }, null, { timeout: 12000 });
}
export async function testState({page,calls,generate,respond,errors}) {
  await waitForInitialPreview(page);
  const setup=await page.evaluate(async()=>{
    const wi=await import('/scripts/world-info.js'),c=SillyTavern.getContext();
    const p=window.__heminiPanelRuntime.getProtocol(),name='QuietHarbor',book={entries:{}};
    for (const [id,value] of [['world_info_depth',2],['world_info_min_activations',0]])
      window.$('#'+id).val(value).trigger('input');
    for (const [content,scanDepth,disable] of [['旧码头的灯塔',null,false],['显式浅层',1,false],['手动停用',null,true]]) {
      const item=wi.createWorldInfoEntry(name,book);
      Object.assign(item,{constant:false,key:['北湾邮局'],scanDepth,content,position:0,role:0,
        selective:false,vectorized:false,disable,probability:100});
    }
    wi.worldInfoCache.set(name,book);
    wi.selected_world_info.push(name);
    const history=['初到港口。','去北湾邮局。','门前有人等着。','我递信。','她收了信。'];
    c.chat.splice(0,c.chat.length,...history.map((mes,i)=>({mes,name:i%2?c.name1:c.name2,
      is_user:!!(i%2),is_system:false,extra:{},send_date:new Date().toISOString(),
      ...(i%2 ? {} : {swipe_id:0,swipes:[mes]})})));
    await c.saveChat();
    return [p.getConfig().deepWorld,Number(document.querySelector('#world_info_depth_counter').value),wi.world_info_depth];
  });
  const run=async enabled=>{
    await page.evaluate(k=>window.__heminiPanelRuntime.getProtocol().setConfig({deepWorld:k}),enabled);
    respond('海风从窗缝吹来。');
    const r=await generate('等一下。',true,'regenerate');
    const body=JSON.stringify(calls.at(-1).messages);
    assert(!body.includes('显式浅层')&&!body.includes('手动停用'));
    return {hit:body.includes('旧码头的灯塔'),reported:r?.worldScan,notes:r?.notes};
  };
  const off=await run(false),on=await run(true),restored=await run(false);
  const original=await page.evaluate(async()=>{
    const wi=await import('/scripts/world-info.js');
    return [wi.world_info_depth, ...Object.values(wi.worldInfoCache.get('QuietHarbor').entries).map(e=>e.scanDepth)];
  });
  console.log('关键词扫描对照',JSON.stringify({setup,off,on,restored,original}));
  assert.deepEqual(setup,[true,2,2]);
  assert(!off.hit && on.hit && !restored.hit);
  assert.equal(on.reported.count,1);
  assert.deepEqual(original,[2,null,1,null]);
  // 用宿主原生 saveChat / reloadCurrentChat 验证保留状态能跨重载，且原文进入下一次请求。
  const status='<status>红色车票仍在左口袋。</status>';
  await page.evaluate(async token=>{
    const c=SillyTavern.getContext(),rt=window.__heminiPanelRuntime;
    const wi=await import('/scripts/world-info.js'),at=wi.selected_world_info.indexOf('QuietHarbor');
    if(at>=0)wi.selected_world_info.splice(at,1);
    rt.setSummaryConfig({autoEnabled:false,batchSize:6,keepRecent:4,modelMode:'main'});
    const history=Array.from({length:15},(_,i)=>'出发前的片段'+i+'。');
    history[2]+=token;
    c.chat.splice(0,c.chat.length,...history.map((mes,i)=>({mes,name:i%2?c.name1:c.name2,
      is_user:!!(i%2),is_system:false,extra:{},send_date:new Date().toISOString(),
      ...(i%2 ? {} : {swipe_id:0,swipes:[mes]})})));
    await c.saveChat();
  },status);
  const summarize=async()=>{
    respond('{"volume_summary":"列车到站。","ledger":{"timePlace":"站台"}}');
    const before=calls.length;
    const result=await page.evaluate(()=>window.__heminiPanelRuntime.getSummaryEngine().summarizeNow(false));
    assert(result.ok,result.msg);
    assert.equal(calls.length,before+1,'每次手动归档只发一份普通请求');
    assert.equal(calls.at(-1).type,'quiet');
  };
  const check=()=>page.evaluate(()=>{
    const c=SillyTavern.getContext(),se=window.__heminiPanelRuntime.getSummaryEngine();
    return {volumes:se.getBadge().volumeCount,kept:se.getBadge().protectedCount,leaks:se.getBadge().leakCount,
      hidden:c.chat.filter(m=>m.is_system).length,active:!c.chat[2].is_system};
  });
  await summarize();
  const expected={volumes:1,kept:1,leaks:0,hidden:5,active:true};
  assert.deepEqual(await check(),expected);
  await page.evaluate(()=>SillyTavern.getContext().reloadCurrentChat());
  await page.waitForFunction(()=>window.__heminiPanelRuntime.getSummaryEngine().getBadge().volumeCount===1,null,{timeout:6000});
  assert.deepEqual(await check(),expected);
  const changed='<status>绿色车票已验过。</status>';
  respond('她将车票交还。'+changed);
  await generate('我走到闸机前。',false);
  assert.equal(calls.at(-1).messages.filter(m=>m.role==='assistant' && m.content?.includes(status)).length,1);
  await summarize();
  const after=await check();
  assert.deepEqual(after,{volumes:2,kept:0,leaks:0,hidden:12,active:false});
  respond('闸门打开了。');
  await generate('继续走。',false);
  const included=calls.at(-1).messages.filter(m=>m.role==='assistant');
  assert(!included.some(m=>m.content?.includes(status)) && included.some(m=>m.content?.includes(changed)));
  console.log('实机跨卷状态保留通过。重载后仅一份有效状态，新状态出现后旧楼回归原卷。');
  await page.evaluate(async()=>{
    const st=await import('/script.js'),c=SillyTavern.getContext();
    while(c.chat.length>15) await st.deleteLastMessage();
    await c.saveChat();
    await c.reloadCurrentChat();
  });
  await page.waitForFunction(()=>window.__heminiPanelRuntime.getSummaryEngine().getBadge().protectedCount===1,null,{timeout:6000});
  assert.deepEqual(await check(),{volumes:2,kept:1,leaks:0,hidden:11,active:true});
  respond('她走向长廊。');
  await generate('去站台。',false);
  const history=calls.at(-1).messages.filter(m=>m.role==='assistant');
  assert.equal(history.filter(m=>m.content?.includes(status)).length,1);
  assert(!history.some(m=>m.content?.includes(changed)));
  console.log('跨卷回溯再保存和重载，只发送仍属于当前分支的状态。');
  assert(calls.every(d=>!d.tools?.length && !d.functions?.length &&
    d.messages.every(m=>m.role!=='tool' && !m.tool_calls?.length)), '状态保留和归档都走普通对话');
  assert.equal(errors.length,0);
}

// 自动重试必须在收件之前完成。用隔离酒馆里的真实世界书事件和合成回包核对。
export async function testCross({page,calls,inspect,generate,respond,errors}) {
  await waitForInitialPreview(page);
  await page.evaluate(async()=>{
    const wi=await import('/scripts/world-info.js'),c=SillyTavern.getContext();
    Object.assign(c.chatCompletionSettings,{chat_completion_source:'custom',custom_model:'pg-gemini-4-neon',
      custom_url:'http://127.0.0.1:1',custom_prompt_post_processing:'',openai_max_tokens:65535,openai_max_context:2000000});
    const label='ContextFixture',book={entries:{}},row=wi.createWorldInfoEntry(label,book);
    Object.assign(row,{constant:true,order:91,key:[],content:'窗外有柳树。',position:4,role:1,depth:0,
      selective:false,vectorized:false,disable:false,probability:100});
    wi.worldInfoCache.set(label,book);wi.selected_world_info.push(label);
    window.__notices={received:0,seen:false};
    c.eventSource.on(c.eventTypes.MESSAGE_RECEIVED,()=>{window.__notices.received++});
    new MutationObserver(()=>{const e=document.querySelector('#chat .mes.last_mes .mes_text');if(e?.getClientRects().length && /sorry/i.test(e.innerText))window.__notices.seen=true}).observe(document.querySelector('#chat'),{subtree:true,childList:true,characterData:true});
  });
  const notice='I’m sorry, but I can’t assist with that request.';
  // 深度世界书、变量规则与静默重试共存时，重试不应重复注入或改动历史。
  for (const [stream,force] of [[true,false],[false,false],[true,true]]) {
    const before=calls.length;
    await page.evaluate(force=>{
      const c=SillyTavern.getContext(),p=window.__heminiPanelRuntime.getProtocol();
      window.__notices={received:0,seen:false};
      p.setConfig({mode:'full',apologyRetry:true,stableCache:true});
      const s=c.chatCompletionSettings;
      s.prompts.find(p=>p.identifier==='addon_mvu_force').enabled=force;
      for(const g of s.prompt_order) {
        const entry=g.order.find(p=>p.identifier==='addon_mvu_force');
        if (entry) entry.enabled=force;
      }
    },force);
    respond(notice,'窗外下了雨。');
    await generate('望向窗外。',stream);
    await page.waitForFunction(()=>window.__heminiPanelRuntime.getProtocol().snapshot().records[0]?.retry==='received');
    const record=(await inspect()).records[0];
    const vis=await page.evaluate(()=>{const m=SillyTavern.getContext().chat.at(-1);return {...window.__notices,n:m?.swipes?.length,ok:m?.mes==='窗外下了雨。'}});
    assert.equal(calls.length,before+2);
    assert.deepEqual(vis,{received:1,seen:false,n:1,ok:true});
    const first=calls[before];
    assert.equal(first.stream,stream);
    assert(!first.tools?.length && !first.functions?.length);
    assert(first.messages.some(m=>m.content?.includes('窗外有柳树。')));
    assert.equal(first.messages.some(m=>m.content?.includes('<mvu_force_output>')),force);
    assert.equal(record.background,true);
    assert.equal(record.retry,'received');
    assert.deepEqual(calls[before+1],{...first,type:'swipe'});
  }
  assert.equal(errors.length,0);
  console.log('流式和非流式重试保留世界书与变量规则，只收一次回复，只留一个候选。');
}
