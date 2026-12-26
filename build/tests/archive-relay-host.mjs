// 临时酒馆 + 本机无 CORS 的模拟中转。浏览器和酒馆服务端都参与；不接触日常数据和外部站点。
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';

export async function testArchiveRelay({page,url}) {
  const key='local-test-key', seen=[], probes=[], routed=[];
  const site=createServer(async(req,res)=>{
    const u=new URL(req.url,'http://localhost');
    const [,prefix,provider]=u.pathname.split('/');
    if(req.method==='OPTIONS'||req.headers.origin) { probes.push(provider);res.writeHead(403).end();return; }
    const chunks=[];
    for await (const chunk of req) chunks.push(chunk);
    const body=chunks.length?JSON.parse(Buffer.concat(chunks)):null;
    seen.push({provider,path:u.pathname,headers:req.headers,body,key:u.searchParams.get('key')});
    const ok=obj=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(obj));};
    if (req.method==='GET') {
      return ok(provider==='gemini'?{models:[{name:'models/test-gemini',supportedGenerationMethods:['generateContent']},
        {name:'models/not-for-chat',supportedGenerationMethods:['embedContent']}]}:{data:[{id:'test-'+provider}]});
    }
    const i=seen.filter(x=>x.body).length, name='hemini_archive';
    const args={volume_summary:'第'+i+'次站台交接',ledger:{inventory:'车票'+i},events:[{at:(6*(i-1)+2)+'楼',key:'车次',fact:'站台确认车次'+i}]};
    const text=JSON.stringify(args);
    if (prefix!=='relay') return res.writeHead(404).end();
    if(provider==='gemini')return ok({candidates:[{finishReason:'STOP',content:{role:'model',parts:[{functionCall:{name,args}}]}}]});
    if(provider==='claude')return ok({type:'message',role:'assistant',stop_reason:'tool_use',content:[{type:'tool_use',id:'t1',name,input:args}]});
    if(provider==='responses')return ok({status:'completed',output:[{type:'function_call',name,arguments:text,status:'completed'}]});
    return ok({choices:[{finish_reason:'tool_calls',message:{role:'assistant',content:null,tool_calls:[{type:'function',id:'t1',function:{name,arguments:text}}]}}]});
  });
  site.listen(0,'127.0.0.1'); await once(site,'listening');
  const origin='http://127.0.0.1:'+site.address().port;
  const forward=async route=>{
    const d=route.request().postDataJSON();
    assert((d.reverse_proxy||d.custom_url||'').startsWith(origin+'/relay/'));
    routed.push(d.chat_completion_source);
    return route.continue();
  };
  try {
    await page.route(origin+'/**',r=>r.continue());
    await page.route(url+'/api/backends/chat-completions/*',forward);
    const ensureMain=()=>page.evaluate(()=>{
      const s=SillyTavern.getContext().chatCompletionSettings;
      return JSON.stringify([s.chat_completion_source,s.custom_url,s.custom_model,s.openai_model,s.openai_max_tokens]);
    });
    const orig=await ensureMain();
    await page.evaluate(()=>{
      const r=window.__heminiPanelRuntime,c=SillyTavern.getContext();
      c.chat.splice(1);
      for(let i=1;i<=40;i++)c.chat.push({is_system:false,is_user:i%2===1,name:i%2?'乘客':'站长',mes:'第'+i+'楼，站台交接。',extra:{}});
      r.setSummaryConfig({batchSize:6,keepRecent:4,modelMode:'api',autoEnabled:false});
    });
    for (const [i,provider] of ['chat','chat','gemini','claude','responses'].entries()) {
      const model='test-'+provider;
      const form={provider,url:origin+'/relay/'+provider+(provider==='gemini'?'/v1beta':'/v1'),model,key};
      const report=await page.evaluate(async ({form,again})=>{
        const r=window.__heminiPanelRuntime.getSummaryEngine(),c=SillyTavern.getContext();
        if (!again) {
          const list=await r.api.models(form);
          if(list.length!==1||list[0]!==form.model)throw Error('中转模型列表不完整');
          r.api.save(form);
        }
        const summary=await r.summarizeNow(false);
        const store=c.chatMetadata.hemini_summary;
        return {n:store?.volumes?.length,item:store?.ledger?.inventory,err:summary?.ok?'':summary?.msg,
          leaked:JSON.stringify([localStorage,c.extensionSettings,c.chatMetadata]).includes(form.key)};
      },{form,again:i===1});
      assert.equal(report.leaked,false);
      if(provider==='responses' && !process.env.HEMINI_TEST_RESPONSES_PROXY) {
        assert.equal(report.n,i);assert.match(report.err||'',/Responses/);
        continue;
      }
      assert.equal(report.n,i+1,provider+' '+(report.err||'归档失败'));
      assert.equal(report.item,'车票'+(i+1));
      const out=seen.at(-1),b=out.body;
      assert.equal(out.provider,provider);
      assert.equal(out.path,'/relay/'+provider+({chat:'/v1/chat/completions',gemini:'/v1beta/models/test-gemini:generateContent',
        claude:'/v1/messages',responses:'/v1/responses'})[provider]);
      assert.equal(out.key||out.headers['x-api-key']||out.headers.authorization,provider==='gemini'||provider==='claude'?key:'Bearer '+key);
      assert(!out.headers.cookie && !out.headers['x-csrf-token'] && !JSON.stringify(b).includes(key));
      const tool=b.tools[0];
      assert.equal((tool.function||tool.functionDeclarations?.[0]||tool.function_declarations?.[0]||tool).name,'hemini_archive');
      if(provider==='gemini')assert.deepEqual(b.toolConfig.functionCallingConfig,{mode:'ANY',allowedFunctionNames:['hemini_archive']});
      else if(provider==='claude')assert.equal(b.tool_choice.type,'any');
      else assert.equal(b.tool_choice,'required');
      assert.equal(await ensureMain(),orig);
    }
    assert.equal(seen.filter(x=>!x.body).length,4);
    for(const {provider,headers} of seen.filter(x=>!x.body)) {
      const actual=headers['x-goog-api-key']||headers['x-api-key']||headers.authorization;
      assert.equal(actual,['gemini','claude'].includes(provider)?key:'Bearer '+key);
      assert(!headers.cookie&&!headers['x-csrf-token']);
    }
    assert.equal(routed.length,8);
    assert(probes.filter(x=>x==='chat').length<=2);
    // 切到同一站点下另一个免密路径，主聊天的模拟密钥不得跟着发出。
    await page.evaluate(async url=>{
      const engine=window.__heminiPanelRuntime.getSummaryEngine();
      const form={url,provider:'chat',model:'test-chat',key:''};
      await engine.api.models(form);engine.api.save(form);
      const r=await engine.summarizeNow(false);
      if(!r.ok)throw Error(r.msg);
    },origin+'/relay/public/v1');
    assert.deepEqual(seen.slice(-2).map(x=>x.provider),['public','public']);
    assert(seen.slice(-2).every(x=>!x.headers.authorization));
    assert(!JSON.stringify(seen).includes('unused-main-secret-fixture'));
    assert.equal(await ensureMain(),orig);
    console.log('无跨域许可的本机中转通过，列模型、连续归档、工具约束、主连接与密钥隔离。');
  } finally { site.closeAllConnections();site.close(); }
}
