// 只供 host-fixture 使用。临时酒馆、合成聊天、浏览器内接口替身，不连接真实服务。
import assert from 'node:assert/strict';
import path from 'node:path';
export async function testArchiveApi({page,errors,url}) {
  page.setDefaultTimeout(16000);
  const get = k => page.locator('[data-sapi="'+k+'"]:visible').first();
  const sa = k => page.locator('[data-sa="'+k+'"]:visible').first();
  const shot = async name => {
    if (process.env.HEMINI_SHOTS) await page.screenshot({path:path.join(process.env.HEMINI_SHOTS,name+'.png')});
  };
  const main = () => page.evaluate(()=> {
    const c=SillyTavern.getContext().chatCompletionSettings;
    return JSON.stringify([c.chat_completion_source,c.custom_url,c.custom_model,c.openai_model,c.openai_max_tokens]);
  });
  const sent=[], fixtures=['chat','gemini','claude','responses'];
  const key='sample-secret-not-real';
  await page.route(url+'/archive-test/**',async route=>{
    const req=route.request(), p=new URL(req.url()).pathname;
    const [, ,provider]=p.split('/');
    const headers=req.headers(), body=req.postDataJSON()||null;
    const n=fixtures.indexOf(provider)+1, name='archive-model-'+n;
    sent.push({p,headers,body});
    if (req.method()==='GET')
      return route.fulfill({json:provider==='gemini'?{models:[{name:'models/'+name},{name:'models/embedding',supportedGenerationMethods:['embedContent']}]}:{data:[{id:name}]}});
    const text=JSON.stringify({volume_summary:'第'+n+'次交接',ledger:{inventory:'车票交给第'+n+'位乘客'},
      events:[{at:((n-1)*6+2)+'楼',key:'车票保管人',fact:'第'+n+'位乘客接手车票'}]});
    const fn='hemini_archive', data=JSON.parse(text);
    const payload={
      chat:{choices:[{message:{content:null,tool_calls:[{id:'call1',type:'function',function:{name:fn,arguments:text}}]},finish_reason:'tool_calls'}]},
      responses:{status:'completed',output:[{type:'reasoning'},{type:'function_call',name:fn,arguments:text,status:'completed'}]},
      gemini:{candidates:[{finishReason:'STOP',content:{parts:[{thought:true,text:'skip'},{functionCall:{name:fn,args:data}}]}}]},
      claude:{stop_reason:'tool_use',content:[{type:'thinking',thinking:'skip'},{type:'tool_use',name:fn,input:data}]}
    };
    return route.fulfill({json:payload[provider]});
  });
  const original=await main();
  try {
    await page.evaluate(()=>{
      const rt=window.__heminiPanelRuntime,c=SillyTavern.getContext();
      localStorage.setItem('hemini-theme-offer-v1','1');
      c.chat.splice(1);
      for(let i=1;i<=34;i++)c.chat.push({is_system:false,is_user:i%2===1,name:i%2?'乘客':'站长',mes:'第'+i+'楼，站台交接。',extra:{}});
      rt.setSummaryConfig({batchSize:6,keepRecent:4,modelMode:'main',autoEnabled:false});
      rt.openSummary();
    });
    await sa('tab|settings').click();
    await sa('modelSel').selectOption('custom');
    await sa('customModel').fill('gemini-helium');
    await sa('customModel').blur();
    await page.waitForTimeout(520);
    const measure = el => {
      const rect = n => { const r=n.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round); };
      const root=el.getRootNode();
      return ['.arc-l','.arc-r','.arc-m','[data-sa="modelSel"]','.sum-cfg .set-row:nth-child(2)','.sum-cfg .set-row:nth-child(3)','.modal-foot'].map(q=>rect(root.querySelector(q)));
    };
    const normal=await sa('modelSel').evaluate(measure);
    await shot('archive-custom');
    await sa('modelSel').selectOption('api');
    await sa('editApi').waitFor();
    await page.waitForTimeout(300);
    assert.deepEqual(await sa('modelSel').evaluate(measure),normal,'独立连接与原来两行设置的布局一致');
    assert.equal(await page.locator('[data-sapi-form]').count(),0);
    await sa('editApi').click();
    await sa('backApi').click();
    await sa('editApi').waitFor();
    for(const [i,provider] of fixtures.entries()){
      const name='archive-model-'+(i+1), base=url+'/archive-test/'+provider+'/v1';
      await sa('editApi').click();
      await get('provider').selectOption(provider);
      await get('url').fill(base);
      await get('key').fill(key);
      await get('fetch').click();
      await get('list').selectOption(name);
      assert.equal(await get('list').inputValue(),name);
      assert.equal(await get('list').locator('option').count(),3);
      if(i===0) {
        const widths=await get('url').evaluate(el=>[el.offsetWidth,el.closest('.set-row').clientWidth]);
        assert(widths[0]>=widths[1]*0.60,'完整地址输入宽度 '+widths);
        await get('provider').scrollIntoViewIfNeeded();
        await page.waitForTimeout(450);
        await shot('archive-api');
      }
      await get('save').click();
      await sa('editApi').waitFor();
      assert.equal(await sa('editApi').innerText(),name);
      assert.equal(await page.locator('[data-sapi-form]').count(),0);
      if(i===0) {
        await page.waitForTimeout(380);
        assert.deepEqual(await sa('modelSel').evaluate(measure),normal,'保存连接后原归档布局不变');
        await shot('archive-connected');
      }
      await sa('runNow').click();
      await page.waitForFunction(()=>!window.__heminiPanelRuntime.getSummaryEngine().getBadge().busy);
      const latest=await page.evaluate(()=>{
        const store=SillyTavern.getContext().chatMetadata.hemini_summary;
        return [store?.volumes?.length,store?.volumes?.at(-1)?.events?.[0]?.n,store?.ledger?.inventory];
      });
      assert.deepEqual(latest,[i+1,1,'车票交给第'+(i+1)+'位乘客'],await page.locator('#sum-msg').innerText());
      const row=sent.at(-1);
      assert.equal(row.p,'/archive-test/'+provider+'/v1/'+({chat:'chat/completions',responses:'responses',
        gemini:'models/'+name+':generateContent',claude:'messages'})[provider]);
      assert.equal(row.headers.authorization||row.headers['x-api-key']||row.headers['x-goog-api-key'],
        ['chat','responses'].includes(provider)?'Bearer '+key:key);
      assert(!row.headers.cookie&&!row.headers.referer);
      if(provider!=='gemini')assert.equal(row.body.model,name);
      assert(!JSON.stringify(row.body).includes(key));
      const t=row.body.tools[0], fn=t.function || t.functionDeclarations?.[0] || t;
      assert.equal(fn.name,'hemini_archive');
      assert.deepEqual((fn.parameters||fn.input_schema).properties.events.items.required,['at','key','fact']);
      if(provider==='gemini')assert.deepEqual(row.body.toolConfig.functionCallingConfig,{mode:'ANY',allowedFunctionNames:[fn.name]});
      else if(provider==='claude')assert.deepEqual(row.body.tool_choice,{type:'tool',name:fn.name});
      else assert.equal(row.body.tool_choice,'required');
      assert.equal(await main(),original);
      assert.equal(sent.length,(i+1)*2);
    }
    assert(!await page.evaluate(key=>JSON.stringify([localStorage,SillyTavern.getContext().extensionSettings,
      SillyTavern.getContext().chatMetadata]).includes(key),key));
    await sa('close').click();
    await page.evaluate(()=>{const r=window.__heminiPanelRuntime; (r.openPanel||r.open)();});
    const panel=page.locator('#hemini-settings-host');
    await panel.locator('[data-act="tab|memory"]').click();
    const item=panel.locator('[data-setting="manual"] .item-b');
    await item.waitFor();
    assert.equal(await panel.locator('[data-setting="side"],[data-sapi],[data-summary]').count(),0);
    await page.waitForTimeout(500);
    await shot('panel-memory');
    await item.click();
    await page.waitForTimeout(500);
    if (!await sa('tab|settings').isVisible()) await panel.locator('[data-act="openSummary"]:visible').first().click();
    await sa('tab|settings').click();
    await sa('editApi').click();
    await get('model').waitFor();
    assert.equal(await get('key').inputValue(),'');
    assert.equal(await get('model').inputValue(),'archive-model-4');
    await get('model').fill('manual-model'); await get('save').click();
    assert.equal(await page.evaluate(()=>window.__heminiPanelRuntime.getSummaryEngine().api.view().model),'manual-model');
    await page.waitForTimeout(500);
    await shot('archive-manual');
    await sa('editApi').click();
    const sizes=await get('model').evaluate(el=>[el.parentElement.scrollWidth,el.parentElement.clientWidth,el.getBoundingClientRect().width]);
    assert(sizes[0]<=sizes[1]+1&&sizes[2]>120,'模型选择框宽度 '+sizes);
    await get('forget').click();
    assert.equal(await page.evaluate(()=>window.__heminiPanelRuntime.getSummaryEngine().api.view().enabled),false);
    assert.equal(await main(),original);
    assert(!errors.length,JSON.stringify(errors));
    console.log('独立总结接口，四种协议仅返回工具参数、取模型、手填、归档、密钥隔离、仅在剧情档案中可设置通过',sizes);
  } catch(e) { await shot('api-failure'); throw e; }
}
