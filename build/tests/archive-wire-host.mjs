// 真正经过酒馆后端，只有模型由本机 HTTP 服务代替。该服务只用合成数据，不保存原始请求。
import {createServer} from 'node:http';
import {once} from 'node:events';
import assert from 'node:assert/strict';
export async function testArchiveWire({page,errors}) {
  const seen=[];
  const server=createServer(async(req,res)=>{
    let raw='';
    for await (const chunk of req) raw+=chunk;
    const body=JSON.parse(raw), n=seen.length+1;
    seen.push([req.url,body.model,body.tool_choice,body.tools?.map(t=>t.function?.name),body.stream,body.messages.length]);
    const args=JSON.stringify({volume_summary:'第'+n+'次交接',ledger:{inventory:'票据'+n},events:[{at:6*n,key:'车票',fact:'交给乘客'+n}]});
    const call={type:'function',id:'ticket_'+n,function:{name:'hemini_archive',arguments:args}};
    const choice=body.tools ? {finish_reason:'tool_calls',message:{role:'assistant',content:null,tool_calls:[call]}}
      : {finish_reason:'stop',message:{role:'assistant',content:args}};
    res.writeHead(200,{'content-type':'application/json'});
    res.end(JSON.stringify({id:'local',object:'chat.completion',choices:[{index:0,...choice}]}));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port+'/v1';
  try {
    await page.route('**/api/backends/chat-completions/generate',route=>{
      const data=route.request().postDataJSON();
      if(data.chat_completion_source!=='custom'||data.custom_url!==base)return route.abort();
      return route.continue();
    });
    await page.evaluate(base=>{
      const c=SillyTavern.getContext();
      Object.assign(c.chatCompletionSettings,{chat_completion_source:'custom',custom_url:base,custom_model:'test-main',
        custom_prompt_post_processing:'semi_tools',custom_include_body:'',custom_exclude_body:'',function_calling:false});
      c.extensionSettings.connectionManager.profiles.push({id:'local-cc',mode:'cc',name:'独立模型',api:'custom',
        model:'test-profile','prompt-post-processing':'semi_tools','api-url':base});
      c.chat.splice(1);
      for(let i=1;i<=39;i++)c.chat.push({is_system:false,is_user:i%2===1,name:i%2?'乘客':'站长',mes:'车票交接 '+i,extra:{}});
    },base);
    for(const [i,mode] of ['main','custom','profile','custom','main'].entries()){
      const enabled=i!==3;
      const outcome=await page.evaluate(async({i,mode,enabled})=>{
        const rt=window.__heminiPanelRuntime,c=SillyTavern.getContext();
        rt.getProtocol().setConfig({toolBody:enabled});
        rt.setSummaryConfig({batchSize:6,keepRecent:4,autoEnabled:false,modelMode:mode,customModel:'test-custom',profileId:'local-cc'});
        const result=await rt.getSummaryEngine().summarizeNow(i%2===1);
        const s=c.chatMetadata.hemini_summary;
        return {ok:result.ok,msg:result.msg,vol:s?.volumes?.length,last:s?.volumes?.at(-1)?.events?.[0]?.n,
          ledger:s?.ledger?.inventory,count:c.chat.length};
      },{i,mode,enabled});
      assert(outcome.ok,mode+' '+outcome.msg+' packets='+seen.length);
      assert.equal(seen.length,i+1);
      assert.deepEqual(seen[i],['/v1/chat/completions','test-'+mode,enabled?'required':undefined,enabled?['hemini_archive']:undefined,false,2]);
      assert.deepEqual([outcome.vol,outcome.last,outcome.ledger,outcome.count],[i+1,5,'票据'+(i+1),40]);
    }
    assert.equal(errors.length,0);
    console.log('归档实发通过。临时酒馆后端 → 本机模拟模型，跟随主模型、另选模型、连接配置、关闭工具、重新开启，5 次请求写入 5 卷，聊天条数不变。');
  } finally { server.closeAllConnections();server.close(); }
}
