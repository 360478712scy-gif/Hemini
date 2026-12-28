// 走实装脚本的消息链。只用合成材料和进程内接口替身。
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
export async function testArchiveMemory({se,ctx,oai,win,storage,check,reset,fire,extPrompts,src,def,run,user,ai,text,latest,api}) {
  const old = { fetch:win.fetch,abort:win.AbortController,raw:ctx.generateRaw,config:se.readCfg(),
    squash:oai.squash_system_messages, max:oai.openai_max_context, out:oai.openai_max_tokens };
  const sum = () => ctx.chatMetadata.hemini_summary;
  const xml = () => extPrompts.hemini_memory_summary;
  const verify = (v,m) => check(!!v,'归档记忆：'+m);
  const archive = () => se.summarizeNow(false);
  const start = (lines=[],opts={}) => {
    reset();oai.openai_max_context=32000;oai.openai_max_tokens=8192;
    ctx.chat=[ai('合成开场'), ...Array.from({length:24},(_,j)=>(j%2 ? ai : user)(lines[j] || '普通对白'+(j+1))),user('继续')];
    se.updateCfg({batchSize:6,keepRecent:4,modelMode:'main',autoEnabled:false,customModel:'',profileId:'', ...opts});
    fire('CHAT_CHANGED');
  };
  const ask = (q,opt={}) => {
    ctx.chat.at(-1).mes=q;
    const items=def();
    if (xml()) items.splice(1,0,src('hemini_memory_summary',xml()));
    const response=run(items,opt);
    return text(response);
  };
  try {
    {
      const failure='抱歉，我无法满足这个请求。', role='“抱歉，我无法满足这个请求。”他说。';
      start(['先前的有效输入一',failure,'先前的有效输入二',role]);
      const requests=[];
      ctx.generateRaw=async arg=>{requests.push(arg); return JSON.stringify({volume_summary:'合成回忆',ledger:{}});};
      const ok=(await archive()).ok, input=requests[0]?.prompt||'';
      verify(requests.length===1 && !requests[0].tools && !requests[0].tool_choice,'跟随主模型的归档只发一次普通请求');
      verify(ok && input.includes('先前的有效输入一') && input.includes(role) && input.split(failure).length===2,
        '纯服务提示不送入归档，保留玩家发言和角色原话');
      verify(ok && ctx.chat[2].mes===failure && !ctx.chat[2].is_system && !sum().volumes[0].hiddenIds.includes(2),
        '未参与归档的失败楼保持原样');
      await se.undoLastVolume();
      verify(!ctx.chat.slice(1,8).some(m=>m.is_system),'跳过失败楼后撤销归档恢复正确范围');
    }
    for (const [field,initial,updated,other] of [
      ['inventory','长途列车上的信物仍存放在柜子里。','归还了','伞在家'],
      ['relations','小冯和邻居误会很深，双方拒绝往来。','和好了','原校友'],
      ['promises','书店的签售会定在下星期三举行。','改下周五','周六回访'],
      ['blindspots','朋友尚不知捐书的人究竟是谁。','已经知情','同事不知']]) {
      start();let n=0;
      ctx.generateRaw=async()=>JSON.stringify({volume_summary:'摘要'+(++n),ledger:{[field]:n===1?other:initial+'；'+other,timePlace:'第'+n+'天'}});
      await archive();await archive();await archive();
      ctx.chat[8].mes=updated;fire('MESSAGE_EDITED',8);
      ctx.generateRaw=async()=>JSON.stringify({volume_summary:'校订',ledger:{[field]:updated,timePlace:'旧日'}});
      verify((await archive()).ok&&sum().ledger[field].includes(updated)&&sum().ledger[field].includes(other)&&
        !sum().ledger[field].includes(initial)&&sum().ledger.timePlace==='第3天',field+' 短更新与同栏无关项');
      await se.undoLastVolume();
      verify(sum().ledger[field].includes(updated)&&!sum().ledger[field].includes(initial),field+' 撤销后卷不复活旧状态');
    }
    start();
    let n=0;
    ctx.generateRaw=async()=>JSON.stringify({volume_summary:'交接'+(++n),ledger:{inventory:['甲持有','乙持有','丙持有'][n-1]}});
    await archive();await archive();await archive();
    ctx.chat[8].mes='改由丁暂管';fire('MESSAGE_EDITED',8);
    ctx.generateRaw=async()=>JSON.stringify({volume_summary:'校订',ledger:{inventory:'丁暂管'}});
    verify((await archive()).ok&&sum().ledger.inventory==='丙持有','早期订正不覆盖后来的新持有人');
    await se.undoLastVolume();
    verify(sum().ledger.inventory==='丁暂管','撤销到早期才采用订正');
    start();
    ctx.generateRaw=async()=>JSON.stringify({volume_summary:'楼号变体',ledger:{},events:
      [1,'2楼','第 3 楼','＃４','楼层：5','6',true,'1-3楼','7楼','第3楼与第4楼',null,{},'3.5楼'].map((at,i)=>({at,key:'事件'+i,fact:'记录'+i}))});
    verify((await archive()).ok && sum().volumes[0].events?.map(e=>e.n).join(',')==='0,1,2,3,4,5',
      '数字、带楼字、全角、带井号等单个楼号可用，排除多楼、非数字与越界值');
    start(['去典当行问。','青铜印交给梁清代管，柜号为丙十七。','拿张便签。','柜台收条写着蓝鹭编号7429。后附取件地点东廊。',
      '不用再提。','<think>蓝鹭编号错误000</think>街边吃饭。<UpdateVariable>蓝鹭编号错误888</UpdateVariable>',
      '问一下后续。','梁清把青铜印转给申宁，寄存在北仓。','新的事。','<script>蓝鹭编号错误777</script>一切正常。']);
    const note = (at,key,fact)=>({at,key,fact});
    n=0;
    ctx.generateRaw=async arg=>{
      n++;
      if(n===2)verify(arg.prompt.includes('青铜印保管人'),'后卷复用已存事项名');
      return JSON.stringify({volume_summary:'办妥交接'+n,ledger:{inventory:'保管手续已办完'},events:
        n===1?[note(2,'青铜印保管人','梁清代管'),note(99,'假楼','不得出现'),note(2,'<style>','不得出现'),note(2,'青铜印保管人','梁清代管')]:
        [note(8,'青铜印保管人','申宁接手')]});
    };
    await archive();await archive();
    verify(sum().volumes.every(v=>v.events?.length===1),'去掉重复、越界、含标签事件');
    const source=JSON.stringify(sum());
    const evidence=ask('蓝鹭编号是多少？');
    verify(evidence.includes('7429')&&evidence.includes('东廊')&&!evidence.includes('蓝鹭编号错误'),'找回漏掉的细节和相邻句，排除思考、脚本、变量');
    verify(!JSON.stringify(api.snapshot()).includes('7429')&&latest().memory.used<=latest().memory.budget,'统计中不写原句，摘录共用现有额度');
    const when=ask('青铜印最初由谁保管？');
    verify(when.includes('梁清代管')&&when.includes('申宁')&&when.indexOf('梁清代管')<when.indexOf('申宁'),'同一事项先后变化按楼号排列');
    verify(ask('现在青铜印归谁？').includes('申宁'),'现状优先保留最近有效证据');
    verify(ask('第4楼').includes('7429'),'直接点名楼号即使纪要在常驻区也能查原句');
    verify(!ask('继续').includes('7429')&&!ask('蓝鹭编号呢',{params:{max_tokens:32000}}).includes('7429'),'无关或无可用空间不追加原句');
    verify(JSON.stringify(sum())===source,'临时召回不改卷和账本');
    const plugin={tools:[{type:'function',function:{name:'read_state',parameters:{type:'object'}}}],tool_choice:'auto'};
    const prior=JSON.stringify(plugin);
    verify(ask('蓝鹭编号呢',{params:plugin}).includes('7429')&&JSON.stringify(plugin)===prior,'插件工具存在时本地召回且不改工具');
    verify(!ask('蓝鹭编号呢',{params:{json_schema:{name:'own'}}}).includes('7429'),'独立结构化任务不追加回忆');
    const before=oai.squash_system_messages;
    oai.squash_system_messages=true;
    ctx.chat.at(-1).mes='蓝鹭编号是什么？';
    const items=def();items[0].content+='\n'+xml()+'\n另一个系统区块';
    verify(text(run(items)).includes('7429')&&!latest().trusted,'合并系统消息只认档案来源');
    verify(text(run(items,{params:plugin})).includes('7429'),'消息合并且有插件工具时仍能召回');
    verify(!text(run(items,{type:'quiet'})).includes('7429'),'后台请求不追加档案');
    verify(!text(run(items,{mutate:chat=>{chat[0].content+='更改';}})).includes('7429'),'合并后改写的来源不混入');
    oai.squash_system_messages=before;
    verify(ask('蓝鹭编号呢',{mutate:chat=>{chat[1].content+='\n';}}).includes('7429'),'宿主追加外层换行');
    const stamp = runInNewContext(readFileSync(new URL('../src/stamp.js',import.meta.url),'utf8') + '\nheminiStamp;');
    const cfg = { mode:'full', memory:'auto' };
    oai.openai_max_context=8200; se.syncInjection(cfg);
    const row = {id:'hemini_memory_summary',msg:{role:'system',content:xml()}};
    const para = sig => se.recall(ctx,[row],{input:'那枚老物件托付给哪位了？',recent:'',existing:new Set(),available:800,cfg,
      ranked:new Map([['v/1',{stamp:sig,bonus:125,reason:'语义'}]])});
    const match=para(stamp('办妥交接1\n2楼·青铜印保管人：梁清代管'));
    verify(match?.content?.includes('梁清代管')&&!match.content.includes('柜号')&&match.stats.used<=800,
      '换说法仅命中语义时带出参与检索的事实，不猜测原句');
    verify(!para('失效索引')?.content?.includes('梁清代管'),'失效的语义结果不能映射到新卷');
    oai.openai_max_context=32000; se.syncInjection();
    sum().volumes[0].manual=true;se.syncInjection();
    verify(!ask('蓝鹭编号呢').includes('7429'),'手工改卷后不自动恢复旧楼细节');
    delete sum().volumes[0].manual;
    ctx.chat[4].mes='换到了西门。';fire('MESSAGE_EDITED',4);
    verify(!ask('蓝鹭编号呢').includes('7429'),'改写来源后撤出失效摘录');
    reset();verify(!xml()&&!text(run(def())).includes('7429'),'换聊天后撤下所有摘录');

    // 真实短卷取用原话时不重复注入扩写。生成纪要和账本仍可修改、回退。
    const tiny=['从南码头出发。','换到北码头。','新通知贴在哪里？','在门后。','门票呢？','已领走。'];
    start(tiny);
    const overlong='天气记录。'.repeat(58);
    ctx.generateRaw=async()=>JSON.stringify({volume_summary:overlong,ledger:{timePlace:'本轮自动记录'}});
    verify((await archive()).ok && xml().includes('北码头') && !xml().includes(overlong) &&
      !xml().includes('本轮自动记录') && sum().ledger.timePlace==='本轮自动记录' && sum().volumes[0].summary===overlong,
      '短对话原文更省时只送一份，档案面板保留纪要与账本');
    verify(ask('北码头').split('换到北码头').length===2,'短卷命中不重复引用');
    sum().ledger.promises='玩家另写的约定';se.syncInjection();
    verify(xml().includes('玩家另写的约定'),'玩家手写账本始终保留');
    sum().volumes[0].pinned=true;se.syncInjection();
    verify(xml().includes(overlong)&&!xml().includes('北码头'),'置顶原卷按玩家设定保留');
    await se.undoLastVolume();
    verify(!xml() && ctx.chat[2].mes===tiny[1]&&!ctx.chat[2].is_system,'短卷撤销释放真实原楼');
    start(['旧码头有时间表。','<think>错误时刻999</think>月轮号早班为六点。','后续呢？',
      '小雨。'.repeat(140)+'石楠航线的票根收据为518763'+'湖'.repeat(900),'还有什么变了？','今晨月轮号早班已改为八点。']);
    ctx.generateRaw=async()=>JSON.stringify({volume_summary:'岛上航班调整。',ledger:{},events:[
      {at:2,key:'月轮号早班',fact:'已知月轮号第一班为清晨六点整'},
      {at:6,key:'月轮号早班',fact:'已知月轮号第一班为清晨八点整'}]});
    await archive();
    const ticket=ask('石楠航线的票根收据呢？'),flight=ask('月轮号早班现在几点？');
    verify(ticket.includes('518763') && !ticket.includes('湖'.repeat(280)),'长段无标点命中附近摘录，仍遵守上限');
    verify(flight.includes('已改为八点') && flight.includes('为六点') && flight.indexOf('为六点')<flight.indexOf('已改为八点') &&
      !flight.includes('错误时刻999')&&!flight.includes('清晨六点整'),'变更按原始时序，不重复事件转述');
    const excerptOnly=(input,available=800)=>se.recall(ctx,[{id:'hemini_memory_summary',msg:{role:'system',content:xml()}}],
      {input,recent:'',existing:new Set(),available,cfg:{mode:'full',memory:'auto'}});
    verify(!excerptOnly('继续')?.content && !excerptOnly('画册')?.content,'没有独立话题时不补无关旧楼');
    for(const budget of [0,40,95,180,512,2400]) {
      const r=excerptOnly('石楠航线',budget);
      verify(r && r.stats.used<=budget,'摘录遵守剩余预算 '+budget);
    }
    for (const letter of ['```text\n暗号是白鹭。\n```','<details>暗号是白鹭。</details>','<pre>暗号是白鹭。</pre>']) {
      start(['信呢？','她留下了一封信。\n'+letter,'谁寄的？','阿青。','知道了。','嗯。']);
      ctx.generateRaw=async()=>JSON.stringify({volume_summary:'信里暗号是白鹭。'+overlong,ledger:{promises:'凭暗号白鹭过关'}});
      verify((await archive()).ok && xml().includes('暗号是白鹭') && xml().includes('凭暗号白鹭过关'),
        '信件被清洗后仍保留纪要与账本 '+letter.slice(0,3));
    }
    start(['问班次。','月轮号早班原定六点出发。'+'下雨了。'.repeat(95)+'她把出发时间改到八点。']);
    ctx.generateRaw=async()=>JSON.stringify({volume_summary:'早班船改期。',ledger:{},events:[
      {at:2,key:'月轮号早班',fact:'首班船改为八点出发。'}]});
    await archive();
    verify(excerptOnly('月轮号早班现在几点？',2000)?.content?.includes('八点'),'长楼前段是旧时间，保留同楼最终改期');

    start(['青铜印交给甲，银章交给乙。','有变化么？','印交给李师傅。','章归赵掌柜。']);
    const handovers=[{at:1,key:'青铜印',fact:'由甲保管'},{at:1,key:'银章',fact:'由乙保管'},
      {at:3,key:'青铜印',fact:'李师傅保管'},{at:4,key:'银章',fact:'赵掌柜保管'}];
    ctx.generateRaw=async()=>JSON.stringify({volume_summary:'交接',ledger:{},events:handovers});
    await archive();
    const line=e=>e.at+'楼·'+e.key+'：'+e.fact;
    const proof=se.getMemoryPlan(ctx).evidence({topic:new Set(['信物']),volumes:[],floors:[]},'两件信物如今各归谁？',
      [{vol:sum().volumes[0],number:1,semantic:true,locations:handovers.slice(0,2).map(e=>({at:e.at,stamp:stamp(line(e)),bonus:100}))}],800,xml(),new Set());
    verify(proof?.text.includes('李师傅') && proof.text.includes('赵掌柜') && proof.text.split('由甲保管').length===2 &&
      proof.text.split('由乙保管').length===2,'同楼两项语义命中分别追踪交接且不重复');
    start(['书架的摆放。','<game>文竹花盆下有一张收据。</game><script>错误字串</script>',
      '里面还有什么？','有枚印章。','不公开。','好的。']);
    ctx.chat[5].extra={hemini_director:true};
    ctx.generateRaw=async()=>JSON.stringify({volume_summary:overlong,ledger:{timePlace:'房间'}});
    await archive();
    verify(!xml().includes('不公开。') && !ask('文竹花盆').includes('错误字串'),'整卷原文不带导演指示和脚本');


    // 独立连接不使用酒馆主密钥，服务失败不切到另一个服务。
    const sentinel='fixture-api-secret';win.AbortController=AbortController;
    let count=0,raw=0,response;
    ctx.generateRaw=async()=>{raw++;throw Error('unexpected')};
    win.fetch=async(url,o)=>{count++;return {ok:true,json:async()=>response};};
    start([],{modelMode:'api'});
    verify(!(await archive()).ok&&!count&&!raw&&!sum()?.volumes?.length,'无连接不发包');
    const form={provider:'chat',url:'https://offline.invalid/v1/chat/completions',key:sentinel,model:'fixture'};
    for(const url of ['http://remote.invalid','https://blocked.invalid/?key=bad','https://u:p@test.invalid/']) {
      let refused=false;try{se.api.save({...form,url})}catch{refused=true}
      verify(refused,'地址不携带密码或查询参数');
    }
    se.api.save(form);
    verify(se.api.view().url==='https://offline.invalid/v1'&&!JSON.stringify([...storage.values(),se.readCfg(),se.api.view()]).includes(sentinel),'地址去尾，密钥不进配置');
    const json=JSON.stringify({volume_summary:'测试纪要',ledger:{timePlace:'凌晨'}});
    for (const r of [{choices:[{finish_reason:'length',message:{content:json}}]},
      {status:'incomplete',incomplete_details:{reason:'max_output_tokens'},output_text:json},
      {stop_reason:'max_tokens',content:[{type:'text',text:json}]},
      {candidates:[{finishReason:'MAX_TOKENS',content:{parts:[{text:json}]}}]},
      {error:{message:'bad '+sentinel}},
      {output:[{type:'message',content:[{type:'refusal',refusal:'no'}]}]}]) {
      response=r;const result=await archive();
      verify(!result.ok&&!result.msg.includes(sentinel)&&!sum()?.volumes?.length&&!ctx.chat[1].is_system,'异常或截断保留原文且不回传错误正文');
    }
    let posts=[];
    win.fetch=async(url,o)=>{posts.push(JSON.parse(o.body));return {ok:false,status:400,json:async()=>({error:{message:'tools are not supported'}})}};
    const refused=await archive();
    verify(!refused.ok && posts.length===1 && !posts[0].tools && !posts[0].tool_choice &&
      !sum()?.volumes?.length && !ctx.chat[1].is_system,'独立归档直接请求 JSON，接口拒绝时不补发、不隐藏原文');
    win.fetch=async(url,o)=>{posts.push(JSON.parse(o.body));return {ok:true,json:async()=>({choices:[{message:{content:json}}]})}};
    const followup=await archive();
    const restored = sum()?.volumes?.[0];
    verify(followup.ok && posts.length===2 && !posts[1].tools && !posts[1].tool_choice && restored?.summary === '测试纪要' &&
      restored.hiddenIds.length && restored.hiddenIds.every(i=>ctx.chat[i].is_system && JSON.stringify(posts[1]).includes('[第 '+i+' 楼')),
      '再次归档只发一次普通请求，按 JSON 纪要隐藏对应楼层');
    let cached;
    win.fetch=async(url,o)=>{cached={url,headers:o.headers};return {ok:true,json:async()=>({data:[{id:'a'},{id:'b'}]})}};
    verify((await se.api.models({...form,url:'https://new.invalid/v1',key:''})).length===2&&!cached.headers.Authorization,'换地址不沿用之前的密钥');
    verify(!raw,'任何异常都没有改走主模型');
    se.updateCfg({modelMode:'main'});
    se.updateCfg({modelMode:'api'});
    verify(se.api.view().enabled && se.api.view().keyed && !se.api.view().remember,'切换后连接仍可用，默认不落盘');
    se.api.forget();
    verify(!se.api.view().enabled && !se.api.view().keyed,'显式断开才清除密钥');
  } finally {
    win.fetch=old.fetch;win.AbortController=old.abort;ctx.generateRaw=old.raw;
    oai.squash_system_messages=old.squash;oai.openai_max_context=old.max;oai.openai_max_tokens=old.out;
    se.updateCfg(old.config);reset();
  }
}
