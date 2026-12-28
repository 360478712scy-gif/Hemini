import assert from 'node:assert/strict';

// 临时酒馆中，模拟中转的分段返回和整包返回。只记录请求数和合成样本是否完整。
export async function checkThoughtOnly({page,generate,endpoint,packets,errors,respond}) {
  await page.evaluate(endpoint=>{
    const c=SillyTavern.getContext();
    window.__heminiPanelRuntime.getProtocol().setConfig({mode:'full',apologyRetry:false});
    Object.assign(c.chatCompletionSettings,{chat_completion_source:'custom',custom_model:'pg-gemini-4-neon',
      custom_url:endpoint,custom_prompt_post_processing:'',reverse_proxy:'',openai_max_context:64000});
  },endpoint);
  const initialErrors=errors.length;
  console.log('fixture',await page.evaluate(()=>[navigator.userAgent,innerWidth,innerHeight,devicePixelRatio,
    matchMedia('(prefers-color-scheme: dark)').matches,SillyTavern.getContext().chat.length]));
  const slate='【局势】车站\n【因果】大雾\n【黑箱】客流\n【活人】旅客\n【镜头】站台';
  const note='<think>'+slate+'</think>';
  const delta=(d,end=null)=>({choices:[{index:0,delta:d,finish_reason:end}]});
  const sse=(...frames)=>frames.map(j=>'data: '+JSON.stringify(j)+'\n\n').join('')+'data: [DONE]\n\n';
  const thought={reasoning_content:'模拟的推理字段'};
  // 单独的思考首帧、思考与正文同帧、整包返回都只应写入一次正文。
  for (const [n,kind] of ['native','tag','sameFrame','whole'].entries()){
    const text='车票号码是'+(750+n)+'，请收好。';
    const before=packets.length;
    respond(()=>{
      switch(kind){
        case 'native':return sse(delta(thought),delta({content:text},'stop'));
        case 'tag':return sse(delta({content:note}),delta({content:text},'stop'));
        case 'sameFrame':return sse(delta({...thought,content:note+text},'stop'));
        case 'whole':return {choices:[{index:0,message:{role:'assistant',...thought,content:note+text},finish_reason:'stop'}]};
      }
    });
    const report=await generate('检票'+n,kind!=='whole');
    const seen=await page.evaluate(target=>{
      const c=SillyTavern.getContext(),m=c.chat.at(-1);
      const elem=document.querySelector('#chat .mes.last_mes .mes_text');
      return {raw:!m.is_user && m.mes?.split(target).length===2,visible:elem?.innerText.split(target).length===2};
    },text);
    assert.equal(packets.length,before+1,kind);
    assert.equal(packets[before].body.tools?.length ?? 0,0,kind);
    assert.equal(report.channel?.path,'direct',kind);
    assert.deepEqual(seen,{raw:true,visible:true},kind);
  }
  // 模拟带正文的普通流。服务先不结束，确认页面已经收到第一段，再发后续内容及错误。
  const before=packets.length;
  const prefix='纸票的左上角盖着蓝色的站章。';
  const body=(prefix+'乘客走到检票口。'.repeat(2000)).slice(0,14927);
  await page.evaluate(()=>{
    window.__heminiPanelRuntime.getProtocol().setConfig({apologyRetry:true});
    Object.assign(SillyTavern.getContext().chatCompletionSettings,{custom_model:'pg-gemini-4-hydrogen'});
  });
  let early=0;
  respond(()=>async res=>{
    const send=j=>res.write('data: '+JSON.stringify(j)+'\n\n');
    send(delta({role:'assistant',content:body.slice(0,77)}));
    for(let i=0;i<192;i++){
      if(!early && [0,4,16].includes(i)){
        try {
          await page.waitForFunction(t=>document.querySelector('#chat .mes.last_mes .mes_text')?.innerText.includes(t),prefix,{timeout:1500});
          early=i+1;
        } catch {
          console.log('progress',i+1,await page.evaluate(t=>{
            const rec=window.__heminiPanelRuntime.getProtocol().snapshot().records[0];
            return [rec?.result?.firstFrameMs,rec?.result?.streamChars,SillyTavern.getContext().chat.at(-1)?.mes.includes(t),
              document.querySelector('#chat .mes.last_mes .mes_text')?.textContent.includes(t)];
          },prefix));
        }
      }
      const at=n=>77+Math.floor((body.length-77)*n/192);
      send(delta({content:body.slice(at(i),at(i+1))}));
    }
    send({error:{type:'api_error',message:'fixture aborted'}});
    res.end('data: [DONE]\n\n');
  });
  await generate('检票，换乘。',true);
  const saved=await page.evaluate(t=>SillyTavern.getContext().chat.at(-1)?.mes===t,body);
  console.log('plain-abort',{early,saved,requests:packets.length-before});
  assert(early && saved && packets.length===before+1);
  assert.equal(errors.length,initialErrors);
}
