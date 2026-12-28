import vm from 'node:vm';
import fs from 'node:fs';

export async function testArchiveRelayCases(check) {
  const src=fs.readFileSync(new URL('../src/summary-api.js',import.meta.url),'utf8');
  class ArchiveError extends Error {constructor(msg,kind='fatal'){super(msg);this.kind=kind;}}
  const ok=x=>({ok:true,status:200,json:async()=>x});
  const net=()=>{throw new TypeError('Failed to fetch');};
  const form={provider:'chat',url:'https://relay.example.test/svc/v1/chat/completions',model:'test-chat',key:'relay-test-key'};
  const turns=[{role:'system',content:'只作本地测试'},{role:'user',content:'交接'}];
  const norm='https://relay.example.test/svc/v1', gen='/api/backends/chat-completions/generate';
  function harness(response) {
    const log=[],storage=new Map();
    const ctx={getRequestHeaders:()=>({'X-CSRF-Token':'host-only'}),chatCompletionSettings:{custom_url:'https://unused.example.test',custom_include_headers:'not-for-relay'}};
    const W={AbortController,localStorage:storage,fetch:async(url,init)=>{
      const body=init.body?JSON.parse(init.body):null;
      log.push({url,body,init});return response(url,init,body);
    }};
    storage.getItem=key=>storage.get(key);storage.setItem=(k,v)=>storage.set(k,v);
    const service=vm.runInNewContext(src+'\ncreateArchiveService',{W,URL,setTimeout,clearTimeout})(ArchiveError,
      e=>new ArchiveError('http '+e.status),res=>res.text,()=>ctx);
    service.save(form);
    const run=signal=>service.generate(turns,8192,signal||new AbortController().signal);
    return {service,log,run,storage};
  }
  const normal=harness(()=>ok({text:'ok'}));
  check(await normal.run()==='ok'&&normal.log.length===1&&normal.log[0].url===form.url,'直连成功时无需酒馆转发');
  check(normal.log[0].init.credentials==='omit'&&!normal.log[0].init.headers['X-CSRF-Token'],'直连不附酒馆登录信息');
  for(const status of [400,401,403,404,429,503]) {
    const h=harness(()=>({ok:false,status,json:async()=>({error:{message:'test'}})}));
    const err=await h.run().catch(e=>e);
    check(err.message==='http '+status&&h.log.length===1,'明确 HTTP '+status+' 不重复归档');
  }
  for(const data of [{ok:true,status:200,json:async()=>{throw new SyntaxError('bad');}},ok({error:{message:'bad'}})]){
    const h=harness(()=>data);
    check((await h.run().catch(e=>e)) instanceof ArchiveError && h.log.length===1,'错误 JSON 或业务错误不重复归档');
  }
  const h=harness(url=>url===gen?ok({text:'ok'}):net());
  check(await h.run()==='ok'&&await h.run()==='ok'&&h.log.length===3,'手填模型时首次网络失败转发，后续直达同站酒馆转发');
  const forwarded=h.log[1];
  check(forwarded.body.custom_url===norm&&forwarded.body.model===form.model&&forwarded.body.max_tokens===8192&&
    JSON.stringify(forwarded.body.messages)===JSON.stringify(turns) &&
    [normal.log[0],forwarded].every(({body})=>!body.tools && !body.tool_choice),
    '归档直连和转发都不附带工具，保留中转子路径、归档模型、额度、消息');
  check(forwarded.init.headers['X-CSRF-Token']==='host-only' &&
    JSON.parse(forwarded.body.custom_include_headers).Authorization==='Bearer '+form.key &&
    !JSON.stringify([...h.storage]).includes(form.key),'转发只使用独立密钥且不落盘');
  h.service.save({...form,url:'https://relay.example.test/other/v1',key:''});
  await h.run();
  check(h.log[3].url==='https://relay.example.test/other/v1/chat/completions'&&
    JSON.parse(h.log[4].body.custom_include_headers).Authorization==='','同域不同子路径、免密站均不继承其他线路凭据');
  const cancelled=new AbortController();
  const abort=harness(()=>{cancelled.abort();net();});
  check((await abort.run(cancelled.signal).catch(e=>e)).kind==='stale'&&abort.log.length===1,'已取消请求不能再次转发');
  const changed=harness(()=>{changed.service.dispose();net();});
  check((await changed.run().catch(e=>e)).kind==='stale'&&changed.log.length===1,'撤销连接后不再转发旧请求');
  const broken=harness(()=>net());
  check((await broken.run().catch(e=>e)).kind==='net'&&broken.log.length===2,'酒馆转发也失败时不循环请求');
  const unsupported=harness(()=>{throw Object.assign(new Error('Bad auth'),{status:401});});
  check((await unsupported.run().catch(e=>e)).message==='http 401'&&unsupported.log.length===1,'扩展返回 HTTP 错误也不重复');
  const pages=harness((url)=>url.includes('after_id=')?ok({data:[{id:'b'}]}):ok({data:[{id:'a'}],has_more:true,last_id:'c'}));
  check((await pages.service.models(form)).join(',')==='a,b'&&pages.log.length===2,'可直连的模型列表仍正常翻页');
}
