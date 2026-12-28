// HEMINI_DIRECT_TEST=folds 仅限隔离酒馆，手动控制本机 SSE 分片间隔，点击真实折叠栏。
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';

export async function testFolds({page,errors}) {
  const lead='<think>【局势】渡口。\n【因果】等船。\n【黑箱】余票。\n【活人】船长。\n【镜头】蓝票。</think>\n\n潮水退去了。\n\n<mind_veil>林湛｜风停了。</mind_veil>\n\n<mind_veil>林湛｜船呢。</mind_veil>\n\n出发。';
  const tail='\n\n<mind_veil>叶晓｜赶上了。</mind_veil>\n\n远处一声汽笛。';
  const last='帆船靠岸。';
  let send,requests=0;
  const server=createServer(async(req,res)=>{
    if(req.url!=='/v1/chat/completions'){res.writeHead(404);res.end();return;}
    for await(const data of req) void data;
    requests++;
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    const emit=(delta,finish_reason=null)=>res.write('data: '+JSON.stringify({choices:[{index:0,delta,finish_reason}]})+'\n\n');
    send=content=>{
      if(content) {emit({content:content.slice(0,-1)});setTimeout(()=>emit({content:content.slice(-1)}),300);}
      else {emit({},'stop');res.end('data: [DONE]\n\n');}
    };
    emit({role:'assistant'}); setTimeout(()=>send(lead),220);
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  try{
    const base='http://127.0.0.1:'+server.address().port+'/v1';
    await page.route('**/api/backends/chat-completions/generate', route=>{
      const data=route.request().postDataJSON();
      if(data.custom_url===base && data.chat_completion_source==='custom' && data.stream) return route.continue();
      return route.abort();
    });
    const body=page.locator('#chat > .mes.last_mes > .mes_block > :is(.mes_text,.TH-streaming):visible');
    const folds=body.locator('details.custom-hm-slate,details.custom-hm-vo-veil');
    const state=()=>folds.evaluateAll(ds=>ds.map(d=>d.open));
    const press=i=>folds.nth(i).locator('summary').click();
    for(const fade of [false,true]) {
      const initial=await page.evaluate(async({base,fade})=>{
        const st=await import('/script.js'),c=SillyTavern.getContext();
        Object.assign(c.chatCompletionSettings,{chat_completion_source:'custom',custom_url:base,
          custom_model:'test-folds',stream_openai:true,custom_prompt_post_processing:''});
        c.powerUserSettings.stream_fade_in=fade;
        c.powerUserSettings.reasoning.auto_parse=false;
        st.setOnlineStatus('fixture');
        document.querySelector('#send_textarea').value='等船。';
        const length=c.chat.length; window.__foldPromise=c.generate('normal'); return length;
      },{base,fade});
      await page.waitForFunction(n=>document.querySelector('#chat .mes.last_mes[mesid="'+(n+1)+'"] .mes_text')?.textContent.includes('出发。'),initial);
      await folds.nth(2).waitFor();
      assert.deepEqual(await state(),[false,false,false]);
      await press(0);await press(2);
      assert.deepEqual(await state(),[true,false,true]);
      send(tail);
      await folds.nth(3).waitFor();
      console.log('续传后',fade,await state());
      assert.deepEqual(await state(),[true,false,true,false]);
      await press(2);await press(1);
      await page.waitForFunction(()=>document.querySelector('#chat .mes.last_mes .mes_text')?.textContent.includes('远处一声汽笛。'));
      send(last);
      await page.waitForFunction(()=>document.querySelector('#chat .mes.last_mes .mes_text')?.textContent.includes('帆船靠岸。'));
      assert.deepEqual(await state(),[true,true,false,false]);
      send(null);
      await page.evaluate(async()=>{await window.__foldPromise; delete window.__foldPromise;});
      assert.deepEqual(await state(),[true,true,false,false]);
      assert.equal(await page.evaluate(()=>SillyTavern.getContext().chat.at(-1).mes),lead+tail+last);
      console.log('流式结束',fade,await state());
    }
    // 相同正文的另一条候选也应该独立，切回去保留原来的展开选择。
    await page.evaluate(async()=>{
      const c=SillyTavern.getContext(), m=c.chat.at(-1);
      m.swipes.push(m.mes);
      m.swipe_info.push(structuredClone(m.swipe_info[0]));
      await c.swipe.right();
    });
    await page.waitForFunction(()=>SillyTavern.getContext().chat.at(-1).swipe_id===1);
    await folds.nth(3).waitFor();
    assert.deepEqual(await state(),[false,false,false,false]);
    await page.evaluate(()=>SillyTavern.getContext().swipe.left());
    await page.waitForFunction(()=>SillyTavern.getContext().chat.at(-1).swipe_id===0);
    await folds.nth(3).waitFor();
    assert.deepEqual(await state(),[true,true,false,false]);
    console.log('候选切换与返回通过');
    assert.equal(requests,2);assert(!errors.length,JSON.stringify(errors));
  } finally { server.closeAllConnections();server.close(); }
}
