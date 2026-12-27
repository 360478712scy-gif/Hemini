import fs from 'node:fs';
import vm from 'node:vm';

// 只构造合成回复，包括故意混在普通文字、工具正文和角色卡页面内的同一清单。
export const list = [
  '绝对禁止：长破折号（—）、其他横线替代。',
  '绝对禁止：对称否定句（不是A而是B / 并非 / 没有A只有B / 与其说A不如说B / 看似A实则B / 表面A实际B / 不A也不B / 没A也没B）。',
  '绝对禁止：声音、嗓音、语气、口吻、声线、语调（不能出现这六个词！）。',
  '绝对禁止：弱副词拐杖（微微、轻轻、缓缓、稳稳、淡淡、静静、悄然、不由自主、下意识、微抬、微沉、一滞、看了两秒/愣了半秒）。',
  '绝对禁止：高频生理零件和比喻（指节/骨节泛白、掌心掐出印子、青筋暴起、瞳孔骤缩/微缩、眸色一沉/微闪、喉结滚动、呼吸一滞、倒吸凉气、心跳漏拍、浑身一震、身子一僵、扬起/勾起弧度、似笑非笑、脊背发凉、生理性泪水、空气仿佛凝固、死一般的寂静、锁骨窝、肩胛骨、触电般、小鹿、炸毛的猫）。',
  '结尾句禁止问号（？/?）或催答句。',
  '严禁替 User 编造未输入的台词或额外动作！小舟的台词只严格限于输入里的两段话。',
].map(x => '- **'+x+'**\n').join('');

export async function hostCases({page,generate,respond,answer,fn,own,packets}) {
  const detail='木窗边的检票员伸手递来一张蓝色车票。';
  let previous='';
  for (const stream of [false,true]) for (const kind of ['mixed','tool','plain']) {
    const body=kind+Number(stream)+detail;
    const mixed=kind==='mixed';
    respond(d=>answer(d,kind==='plain'?[]:[fn(0,own,{reply_text:mixed?body:list+body})],
      mixed?list:kind==='plain'?list+body:null));
    const n=packets.length;
    const record=await generate('检票'+n,stream);
    const result=await page.evaluate(body=>{
      const c=SillyTavern.getContext(), msg=c.chat.at(-1);
      const node=document.querySelector('#chat .mes[mesid="'+(c.chat.length-1)+'"] .mes_text');
      const seen=node?.innerText ?? '';
      const se=window.__heminiPanelRuntime.getSummaryEngine();
      const summary=se.storyText(msg.mes);
      const marker='弱副词拐杖';
      return {raw:msg.mes.includes(marker)&&msg.mes.includes(body),clean:!seen.includes(marker),
        body:seen.includes(body),archive:!summary.includes(marker)&&summary.includes(body),
        user:se.storyText(msg.mes,true)===msg.mes, format:window.__heminiPanelRuntime.getProtocol().getConfig().formatRepair};
    },body);
    const messages=JSON.stringify(packets.at(-1).body.messages);
    const prior=messages.includes('绝对禁止：弱副词拐杖');
    if (previous && !messages.includes(previous)) throw Error('前一轮正文丢失');
    previous=body;
    console.log({kind,stream,requests:packets.length-n,required:packets.at(-1).body.tools?.some(t=>t.function.name===own),path:record.channel?.path,prior,...result});
    if (packets.length!==n+1 || !packets.at(-1).body.tools?.some(t=>t.function.name===own) || prior || Object.values(result).some(x=>!x)) throw Error('checklist host');
  }
}

export function testChecklist(check, preset) {
  const scripts=['response','display-repair','history'].map(f=>fs.readFileSync(new URL('../src/'+f+'.js',import.meta.url),'utf8')).join('\n');
  const hooks={},settings={prompts:preset.prompts,prompt_order:preset.prompt_order,preset_settings_openai:'fixture'};
  const ctx={mainApi:'openai', chatCompletionSettings:settings, chat:[{mes:'开场'},{is_user:true,mes:'问路'},{mes:''}],
    extensionSettings:{preset_allowed_regex:{openai:['fixture']}},
    messageFormatter:{stage:{BEFORE_REGEX:'before'},addHook(fn,{stage}){hooks[stage]=fn;}}};
  const {strip,history,display}=vm.runInNewContext(scripts+'\n({strip:heminiChecklistCopy,history:HeminiHistory,display:HeminiDisplay})',
    {adapter:{getST:()=>ctx},runtimeDisposed:false,W:{},cleanupFns:[],CORE_SIGNATURE_IDS:['main'],
      HeminiDiagnostics:{isHistory:r=>r.id.startsWith('chatHistory')},console});
  display.install(ctx,()=>true);
  const story='窗外下起了雨。\n\n<say 甲 女/>「绝对禁止在楼梯上奔跑。」';
  const fence=String.fromCharCode(96).repeat(3);
  const suffixes=[
    story,story+'\r\n<UpdateVariable><JSONPatch>[{"op":"add","path":"/票","value":"一"}]</JSONPatch></UpdateVariable>',
    story+'\n<StatusBar>到站</StatusBar><StatusPlaceHolderImpl/>',
    '<game>'+story+'</game>\n<options><option>验票</option></options>',
    '[场景|码头]\n[对白|旅客]出发[/对白]\n[场外|旁白]甲[/场外]',
    story+'\n'+fence+'html\n<html><body><button>下车</button></body></html>\n'+fence,
    story+'\n<自定义>规则：不能跑</自定义>\n{{getvar::route}}',
    '<think>【局势】车站\n【因果】列车到达</think>\n'+story,
    story+'\n- 禁止进入\n- 任务二\n\n  下一段。  \r\n',
  ];
  const stripOne=x=>strip(x,settings);
  for(const body of suffixes) for (const prefix of [
    list, list.replaceAll('**',''), list.replaceAll('- **','   * **').replaceAll('\n','\r\n'),
    '4. **检查文风红线：**\n'+list, list.replace('微沉、一滞、','').replace('喉结滚动、',''),
  ]) check(stripOne(prefix+body)===body,'仅移除规则行，正文、缩进、卡片块逐字保留');
  const keep=[
    story, list, list+'  \n',list+'<think>提要</think>\n<UpdateVariable>数据</UpdateVariable>',
    list+'5. 检查文末附加块：\n', list.replaceAll('- **','    - **')+story,
    '文风清单\n\n'+list.replaceAll('- **',' \t- **')+story,
    ...['\r','\u2028','\u2029'].map(br=>list.replace('横线替代。**','横线替代。**'+br+'正文还在这里。')+story),
    list.replace('触电般','一张车票')+story,list.replace('微抬','站台指令')+story,
    '「名单如下：\n'+list+'」\n'+story, story+'\n'+list+'下一幕。',list.replaceAll('- ','> - ')+story,
    '任务清单\n'+list+story,'- 绝对禁止：长破折号（—）、其他横线替代。\n'+story,
    '1. 任务\n2. 清点\n3. 交票\n4. 站内禁令\n'+list+story,
    list.replace('长破折号','<say 甲 男/>长破折号')+story, list.replace('不能出现这六个词','不能出现这六个词！请保留')+story,
    list.replace('**绝对禁止：弱','**上车了。\n- 绝对禁止：弱')+story,
    ...['script','template','textarea','style','pre','code','think','thinking','game','details','StatusBar','UpdateVariable','mind_log','自定义'].map(k=>'<'+k+'>\n'+list+'</'+k+'>\n'+story),
    fence+'html\n'+list+fence+'\n'+story,'~~~\n'+list+'~~~\n'+story,
  ];
  for(const sample of keep) check(stripOne(sample)===sample,'保留角色卡、示例、正常列表和不能分离的回包');
  const multi='1. 核对地点\n2. 核对时间\n3. 核对角色\n4. 检查文风红线：\n';
  const next='5. 检查文末附加块：\n- 自定义面板\n\n'+story;
  check(stripOne(multi+list+next)===multi.split('4.')[0]+next,'编号检查只动已知一节');
  check(stripOne(multi.replace('检查文风红线','检查去八股')+list.replaceAll('- **','    - **')+'\n'+next)===
    multi.split('4.')[0]+'\n'+next,'编号项内缩进的写作清单只移除这一节，保留空行和后续模块');
  const sameLine=list.replace('额外动作！','额外动作！这是正文。');
  check(stripOne(sameLine+story).endsWith(sameLine.split('\n').at(-2)+'\n'+story),'同行有其他文字则整行留下');
  const raw=list+story, msg={mes:raw,swipes:[raw,story],swipe_id:0};
  ctx.chat[2]=msg;
  const before=JSON.stringify(ctx.chat);
  const draw=(v,meta={})=>hooks.before(v,{messageId:2,...meta});
  check(draw(raw)===story,'界面副本只含正文');
  for (const meta of [{isUser:true},{isReasoning:true},{isSystem:true},{messageId:0}]) check(draw(raw,meta)===raw,'非助手输出和开场白不动');
  check(strip(raw,{...settings,prompt_order:[]})===raw,'关闭去八股时不动');
  const past=(delta={},protect=false,verify=false)=>{
    const r={id:'chatHistory-1',msg:{role:'assistant',content:raw,...delta}};
    const stamp=JSON.stringify(r.msg),original=r.msg;
    const draft={worlds:protect?[{role:2,content:raw}]:[]};
    history.clean([r],{mode:'full',clean:'standard',formatRepair:true},settings,{saved:0,cleaned:0,notes:[]},false,ctx.extensionSettings,draft,verify?ctx:null);
    check(JSON.stringify(original)===stamp,'历史清理不写插件原对象');
    return r.msg.content;
  };
  check(past()===story && past({},false,true)===story,'上下文只读核验已保存的助手回复');
  for(const delta of [{role:'user'},{role:'system'},{tool_calls:[]},{signature:'a'},{thoughtSignature:'b'},{extra:{}}])
    check(past(delta)===raw,'非正文角色与工具签名保留');
  check(past({},true,true)===raw,'与世界书助手注入重名的内容保留');
  check(before===JSON.stringify(ctx.chat),'原始聊天与所有候选未修改');
}
