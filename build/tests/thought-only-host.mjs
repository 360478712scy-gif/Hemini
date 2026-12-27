import assert from 'node:assert/strict';

// 临时酒馆中，模拟中转的分段返回和整包返回。只记录请求数和合成样本是否完整。
export async function checkThoughtOnly({page,generate,endpoint,packets,errors,respond}) {
  await page.evaluate(endpoint=>{
    const c=SillyTavern.getContext();
    window.__heminiPanelRuntime.getProtocol().setConfig({mode:'full',toolBody:true,apologyRetry:false});
    Object.assign(c.chatCompletionSettings,{chat_completion_source:'custom',custom_model:'pg-gemini-4-neon',
      custom_url:endpoint,custom_prompt_post_processing:'',function_calling:true,reverse_proxy:'',openai_max_context:64000});
  },endpoint);
  const initialErrors=errors.length;
  console.log('fixture',await page.evaluate(()=>[navigator.userAgent,innerWidth,innerHeight,devicePixelRatio,
    matchMedia('(prefers-color-scheme: dark)').matches,SillyTavern.getContext().chat.length]));
  const slate='【局势】车站\n【因果】大雾\n【黑箱】客流\n【活人】旅客\n【镜头】站台';
  const note='<think>'+slate+'</think>';
  const delta=(d,end=null,msg)=>({choices:[{index:0,delta:d,message:msg,finish_reason:end}]});
  const out=(message,finish_reason='tool_calls')=>({choices:[{index:0,message,finish_reason}]});
  const fn=text=>({tool_calls:[{type:'function',id:'call_demo',index:0,function:{name:'hemini_reply',
    arguments:JSON.stringify({reply_text:text})}}]});
  const sse=(...frames)=>frames.map(j=>'data: '+JSON.stringify(j)+'\n\n').join('')+'data: [DONE]\n\n';
  const thought={reasoning_content:'模拟的推理字段'};
  const bad=[];
  for (const [n,kind] of ['native','tag','slots','plainSlots','stopLast','earlyLast','sameFrame','latePlain','toolOk','plainOk','wholeSlots','wholeOk',
      'bareLast','sameFramePlain','plainBeforeTool'].entries()){
    const text='车票号码是'+(750+n)+'，请收好。', backup='列车停在第'+(801+n)+'站。';
    const before=packets.length;
    const again=['native','tag','slots','plainSlots','wholeSlots'].includes(kind);
    const target=again ? backup : text;
    respond(body=>{
      const full=v=>body.stream ? sse(delta(fn(v),'tool_calls')) : out(fn(v));
      if(packets.length>before+1) return full(backup);
      const intro=delta(thought);
      switch(kind){
        case 'native':return sse(intro,delta({},'stop'));
        case 'tag':return full(note);
        case 'slots':case 'wholeSlots':return full(slate);
        case 'plainSlots':return sse(intro,delta({content:slate},'stop'));
        case 'stopLast':return sse(delta(thought,'stop'),out(fn(text)));
        case 'earlyLast':return sse(delta({content:note},'stop'),out(fn(text)));
        case 'bareLast':return sse(delta({content:slate},'stop'),out(fn(text)));
        case 'sameFramePlain':return sse(delta({content:note},'stop',{content:text}));
        case 'plainBeforeTool':return sse(delta({content:'列车即将到站。'}),delta(fn(text),'tool_calls'));
        case 'sameFrame':return sse(delta({content:note},'tool_calls',fn(text)));
        case 'latePlain':return sse(delta(thought,'stop'),delta({content:''},'stop',{content:text}));
        case 'plainOk':return sse(intro,delta({content:note+text},'stop'));
        default:return full(text);
      }
    });
    const report=await generate('检票'+n,!kind.startsWith('whole'));
    const seen=await page.evaluate(target=>{
      const c=SillyTavern.getContext(),m=c.chat.at(-1);
      const elem=document.querySelector('#chat .mes.last_mes .mes_text');
      return {raw:!m.is_user && m.mes?.split(target).length===2,visible:elem?.innerText.split(target).length===2};
    },target);
    const num=packets.length-before, tool=packets[before].body.tools.find(t=>t.function.name==='hemini_reply');
    console.log(kind,num,report.channel?.path,report.result?.classification,!!tool?.function?.parameters?.properties?.scene_brief,seen);
    if(num!==(again?2:1) || !seen.raw || !seen.visible || !tool) bad.push(kind);
  }
  assert.deepEqual(bad,[]);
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
            return [rec?.channel?.frames,rec?.result?.streamChars,SillyTavern.getContext().chat.at(-1)?.mes.includes(t),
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
