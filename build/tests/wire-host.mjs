// 本机回环服务观测酒馆转发后的请求。只使用临时账号、合成消息和测试参数。
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';

function stream(body, { end='stop', corrupt, native, wrapped } = {}) {
  const frame = (delta, finish_reason=null) => 'data: '+JSON.stringify({choices:[{index:0,delta,finish_reason}]})+'\n\n';
  let data = frame({role:'assistant'});
  for (let i=0;i<body.length;i+=5) data+=frame({content:body.slice(i,i+5)});
  if (corrupt) return data+'data: {"choices":[\n\n';
  if (native) data += 'data: '+JSON.stringify({candidates:[{index:0,finishReason:native}]})+'\n\n';
  else if (wrapped) data += 'data: '+JSON.stringify({choices:[{index:0,delta:{},finish_reason:end,native_finish_reason:wrapped}]})+'\n\n';
  else data += frame({},end);
  return data+'data: [DONE]\n\n';
}

function assertPlain(packet) {
  assert.equal(packet.tools?.length ?? 0,0);
  assert([undefined,'auto','none'].includes(packet.tool_choice));
  assert.equal(packet.toolConfig,undefined);
}

export async function testWire({page,generate,calls,errors,url,inspect}) {
  let response;
  const packets=[];
  const server = createServer(async (req,res)=>{
    try {
      assert.equal(req.method,'POST');
      assert.equal(req.url,'/v1/chat/completions');
      const chunks=[];
      for await (const piece of req) chunks.push(piece);
      const body=JSON.parse(Buffer.concat(chunks));
      packets.push({body,tag:req.headers['x-archive-test']});
      const answer=typeof response==='function'?response(body):response;
      res.writeHead(200,{'Content-Type':body.stream?'text/event-stream':'application/json'});
      if (body.stream && typeof answer==='function') return await answer(res);
      res.end(body.stream ? answer : JSON.stringify(answer));
    } catch(e) { errors.push(e.name); res.destroy(); }
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const endpoint='http://127.0.0.1:'+server.address().port+'/v1';
  const routeUrl=url+'/api/backends/chat-completions/generate';
  const redirect=async route=>{
    const req=route.request().postDataJSON();
    if (req.custom_url!==endpoint || req.chat_completion_source!=='custom' || req.reverse_proxy)
      return route.abort();
    calls.push(req);
    return route.continue();
  };
  await page.route(routeUrl,redirect);
  try {
    if (process.env.HEMINI_COMPAT_TEST==='thought-only') {
      const {checkThoughtOnly}=await import('./thought-only-host.mjs');
      return await checkThoughtOnly({page,generate,endpoint,packets,errors,respond:fn=>{response=fn;}});
    }
    if (process.env.HEMINI_COMPAT_TEST) {
      const {checkCompat}=await import('./compat-host.mjs');
      return await checkCompat({page,generate,endpoint,packets,errors,respond:fn=>{response=fn;}});
    }
    await page.evaluate(endpoint=>{
      const c=SillyTavern.getContext();
      Object.assign(c.chatCompletionSettings,{chat_completion_source:'custom',custom_model:'pg-gemini-4-neon',
        custom_url:endpoint,custom_prompt_post_processing:'',reverse_proxy:'',openai_max_tokens:65535,openai_max_context:2000000});
      // 剪贴板只读写本页的替身，不占用系统剪贴板。
      let local='';
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async v=>{local=v},readText:async()=>local}});
    },endpoint);
    const row='#chat .mes.last_mes ', text=page.locator(row+'.mes_text');
    const next=text.locator('[data-hemini-continue] button'), fragment=text.locator('[data-hemini-recovered]');
    const snapshot=()=>page.evaluate(()=>{const c=SillyTavern.getContext();return {len:c.chat.length,mes:c.chat.at(-1).mes}});
    const normal='站长从抽屉里取出两张旧车票，抬起头看向窗外。';
    for (const [kind,opts,body=normal] of [
      ['full',{}],['filter',{end:'content_filter'}],
      ['options',{},normal+'<options>试乘\n车门已经打开，车外响起清脆的铃声。'],
      ['mind',{},normal+'<mind_log>他在想什么。\n车门已经打开，车外响起清脆的铃声。'],
      ['unclear',{},normal+'<options>未完的选项'],
      ['length',{end:'length'},normal+'车门一开'],
      ['native',{native:'MAX_TOKENS'},normal+'乘客刚进站'],
      ['wrapped',{end:'stop',wrapped:'MAX_TOKENS'},normal+'乘客刚进站'],
      ['error',{corrupt:true},normal+'列车慢慢开进站台'],
    ]) {
      response=stream(body,opts);
      const n=packets.length;
      await generate('看看铁轨。',true);
      await page.waitForTimeout(230);
      const m=await snapshot(), r=(await inspect()).records[0];
      assert.equal(packets.length,n+1);
      assertPlain(packets[n].body);
      assert.equal(r.channel.path,'direct');
      if (kind!=='error') assert.equal(m.mes,body,kind);
      if (['full','filter'].includes(kind)) {
        assert.equal(await next.count(),0);
        assert.equal(await fragment.count(),0);
      }
      if (kind==='options'||kind==='mind') assert((await text.innerText()).includes('车外响起清脆的铃声'));
      if (kind==='unclear') {
        // 未闭合 options 已在显示阶段去除起始标签，选项原文应直接可读。
        const visible=await text.innerText();
        assert(visible.includes(normal) && visible.includes('未完的选项') && !visible.includes('<options>'),
          '未闭合的选项与正文要同时可见 '+JSON.stringify(visible));
        console.log('残缺选项直接显示，原文完整留在当前楼。');
      }
      if (['length','native','wrapped'].includes(kind)) {
        assert.equal(r.result.classification,'length_limit');
        assert.equal(await next.count(),1);
        if (kind==='length') {
          response=stream('风吹进了站台。');
          await page.fill('#send_textarea','草稿');
          await next.click();
          assert.equal(await page.inputValue('#send_textarea'),'草稿');
          assert.equal(packets.length,n+1);
          await page.fill('#send_textarea','');
          await next.click();
          await page.waitForFunction(()=>SillyTavern.getContext().chat.at(-1).mes.includes('风吹进了站台。'));
          await page.waitForTimeout(290);
          const after=await snapshot();
          assert.equal(after.len,m.len);
          assert(after.mes.includes(body) && after.mes.endsWith('风吹进了站台。'));
          // 玩家手动续写只生成一次，继续使用普通文本。
          assert.equal(packets.length,n+2);
          assertPlain(packets[n+1].body);
          assert.equal(after.mes.split('风吹进了站台。').length,2);
          assert.equal(await next.count(),0);
        }
      }
      if (kind==='error' && m.mes!==body) {
        const saved=m.mes==='...'?'':m.mes;
        assert(body.startsWith(saved));
        const suffix=body.slice(saved.length);
        assert.equal(await fragment.locator('div').textContent(),suffix);
        await fragment.getByText('复制片段').click();
        assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),suffix);
        await fragment.getByText('放入编辑框').click();
        assert.equal(await page.locator(row+'.edit_textarea').inputValue(),body);
        assert.deepEqual(await page.locator(row+'.edit_textarea').evaluate(el=>[el.selectionStart,el.selectionEnd]),[body.length,body.length]);
        assert.deepEqual(await snapshot(),m);
        await page.locator(row+'.mes_edit_done').click();
        await page.waitForFunction(body=>SillyTavern.getContext().chat.at(-1).mes===body,body);
        assert.equal(packets.length,n+1);
      }
    }
    console.log('模拟流通过，覆盖未闭合标签、截断码、草稿保护、同楼续写和中断保文。');
    // 只用合成消息。这里核对酒馆实际发出、收到和写进楼层的值。
    const frame=(delta,finish_reason=null)=>'data: '+JSON.stringify({choices:[{index:0,delta,finish_reason}]})+'\n\n';
    const whole=(message,finish_reason)=>({choices:[{index:0,message:{role:'assistant',...message},finish_reason}]});
    for(const live of [true,false]){
      const n=packets.length;
      const original='车门打开，旅客已经下车。';
      await page.evaluate(()=>Object.assign(SillyTavern.getContext().chatCompletionSettings,{custom_model:'pg-gemini-4-hydrogen'}));
      response=d=>{
        const second=packets.length===n+2;
        const value={content:second?'片段未完':original},reason=second?'content_filter':'stop';
        return d.stream ? frame(value)+frame({},reason)+'data: [DONE]\n\n' : whole(value,reason);
      };
      await page.evaluate(async stream=>{
        const st=await import('/script.js'), ctx=SillyTavern.getContext();
        st.setOnlineStatus('fixture');
        ctx.chatCompletionSettings.stream_openai=stream;
        document.querySelector('#send_textarea').value='看看车门。';
        await ctx.generate('normal');
      },live);
      await page.waitForTimeout(300);
      assert.equal(packets.length,n+1);
      assert.equal(packets[n].body.model,'pg-gemini-4-hydrogen');
      assertPlain(packets[n].body);
      assert.equal((await snapshot()).mes,original);
      assert((await text.innerText()).includes(original));
      const r=(await inspect()).records[0];
      assert.equal(r.channel.path,'direct');
      assert(!r.retry && !r.retryAttempt && !r.attempts?.length);
      assert(r.result.bodyPresent && r.result.ended);
    }
    console.log('普通回复通过，流式和非流式均只请求一次，正文未被重复生成。');
    await page.evaluate(()=>{
      const c=SillyTavern.getContext();
      c.chat.splice(1);
      for(let i=1;i<=30;i++) c.chat.push({is_user:!!(i%2),is_system:false,name:'旅人',mes:'车票合成记录 '+i,extra:{}});
      c.extensionSettings.connectionManager.profiles.push({id:'w-profile',name:'票据',mode:'cc',api:'custom',
        model:'pg-gemini-helium','api-url':c.chatCompletionSettings.custom_url});
      Object.assign(c.chatCompletionSettings,{custom_include_headers:'X-Archive-Test: station',custom_include_body:'visitor: "{{user}}"\nreasoning_effort: medium',
        custom_exclude_body:'- temperature',custom_prompt_post_processing:'merge'});
    });
    // 预算不足时，即使给出一份可解析的 JSON，也不能隐藏原文。
    response=({max_tokens})=>({choices:[{index:0,finish_reason:max_tokens>=10000?'stop':'length',
      message:{role:'assistant',content:JSON.stringify({volume_summary:'站台核验车票。',ledger:{inventory:'两张票'}})}}]});
    const archive=async(mode,cap,model='pg-gemini-4-hydrogen')=>{
      const n=packets.length;
      const ok=await page.evaluate(async({mode,cap,model})=>{
        const c=SillyTavern.getContext(), rt=window.__heminiPanelRuntime;
        c.chatCompletionSettings.openai_max_tokens=cap;
        rt.setSummaryConfig({batchSize:6,keepRecent:6,modelMode:mode,customModel:model,profileId:'w-profile',autoEnabled:false});
        return (await rt.getSummaryEngine().summarizeNow(false)).ok;
      },{mode,cap,model});
      assert.equal(packets.length,n+1);
      assert.equal(ok,cap>=10000);
      return packets.at(-1);
    };
    const first=await archive('custom',8192);
    assert.equal(first.tag,'station');
    assert.equal(first.body.visitor,'小舟');
    assert(!('temperature' in first.body));
    assert.equal(first.body.reasoning_effort,'medium');
    assert.equal(await page.evaluate(()=>SillyTavern.getContext().chat[1].is_system),false);
    const isolated=await archive('profile',65535);
    assert(!isolated.tag && !isolated.body.visitor);
    assert.equal(isolated.body.max_tokens,16384);
    assert.equal(isolated.body.reasoning_effort,'low');
    await page.evaluate(()=>Object.assign(SillyTavern.getContext().chatCompletionSettings,
      {custom_include_headers:'',custom_include_body:'',custom_exclude_body:'',custom_prompt_post_processing:''}));
    for(const model of ['pg-gemini-4-hydrogen','pg-gemini-helium','other-model']) {
      const {body}=await archive('custom',65535,model);
      assert.equal(body.max_tokens,16384);
      assert.equal(body.model,model);
      assert.equal(body.reasoning_effort,model==='other-model'?undefined:'low');
    }
    assert.deepEqual(await page.evaluate(()=>SillyTavern.getContext().chatMetadata.hemini_summary.volumes.map(v=>[v.from,v.to])),
      [[1,6],[7,12],[13,18],[19,24]]);
    assert.deepEqual(errors,[]);
    console.log('本地服务实收归档请求。请求头、宏、附加参数、排除项、两种 PG 模型与独立配置隔离通过。');
  } finally {
    await page.unroute(routeUrl,redirect);
    server.closeAllConnections();
    server.close();
  }
}
