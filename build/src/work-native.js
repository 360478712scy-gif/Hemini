// 原生资源导入后由酒馆管理，作品停用/卸载不删除玩家的角色、聊天或快速回复。
const heminiNativeWorks = (() => {
  const st=()=>adapter.getST();
  function read(p) {
    const v=heminiAssets.inspect(p.kind,JSON.parse(p.content));
    if (!v) throw Error('请检查「'+p.name+'」的文件格式。');
    return v;
  }
  async function card(v) {
    const ctx=st(), png=!!v.portrait;
    const data=v.files?heminiCharX.write(v):png ? heminiImages.cardPng(v) : JSON.stringify(v.character);
    const type=v.files?'charx':png?'png':'json', form=new W.FormData();
    form.append('avatar',new W.File([data],'workshop.'+type,{type:v.files?'application/octet-stream':png?'image/png':'application/json'}));
    form.append('file_type',type);
    form.append('user_name',ctx.name1||'');
    const resp=await W.fetch('/api/characters/import',{method:'POST',headers:ctx.getRequestHeaders({omitContentType:true}),body:form,cache:'no-cache'});
    const value=resp.ok && await resp.json();
    if (!value?.file_name || value.error) throw Error('角色卡导入失败。请检查卡片格式和酒馆的导入设置。');
    try { await ctx.getCharacters?.(); } catch { W.toastr?.info('已导入角色卡。刷新酒馆即可看到新角色。'); }
    return value.file_name;
  }
  async function quick(v) {
    const api=W.quickReplyApi;
    if (!api?.createSet || !api?.createQuickReply || !api?.listSets) throw Error('请先在酒馆启用「快速回复」扩展。');
    const base='工坊·'+v.name.trim().replaceAll('<','＜').replaceAll('>','＞'), names=api.listSets();
    let name=base;
    for (let i=2;names.includes(name);i++) name=base+' '+i;
    const set=await api.createSet(name,{disableSend:!!v.disableSend,placeBeforeInput:!!v.placeBeforeInput,injectInput:!!v.injectInput});
    try {
      for (const q of v.qrList) api.createQuickReply(name,q.label,{message:q.message,title:typeof q.title==='string'?q.title:'',showLabel:true});
      await set.save?.();
    } catch (e) { try { await api.deleteSet(name); } catch { } throw e; }
    return name;
  }
  async function persona(v) {
    const ctx=st(), module=await W.eval('import("/scripts/personas.js")').catch(()=>null);
    if(!module?.initPersona || !module.getUserAvatars)throw Error('这个酒馆版本不支持人设导入，请升级后重试。');
    const img=await W.fetch('/img/user-default.png');
    if(!img.ok) throw Error('找不到酒馆默认头像。');
    const data=new W.FormData();
    data.append('avatar',new W.File([await img.blob()],'avatar.png',{type:'image/png'}));
    const response=await W.fetch('/api/avatars/upload',{method:'POST',headers:ctx.getRequestHeaders({omitContentType:true}),body:data,cache:'no-cache'});
    const id=response.ok&&(await response.json())?.path;
    if(!id)throw Error('导入人设时创建头像失败。');
    await module.initPersona(id,v.name,v.description,v.title,{position:v.position,depth:v.depth,role:v.role});
    await module.getUserAvatars(true,id).catch(()=>{});
    return v.name;
  }
  async function template(v) {
    const ctx=st(), pm=ctx.getPresetManager?.(v.api), list=pm?.getPresetList?.();
    if(!list?.presets || !Array.isArray(list.preset_names)) throw Error('酒馆没有启用「'+heminiAssets.types[v.api]+'」管理器。');
    const stem='工坊·'+v.name.trim().replace(/[\\/:*?"<>|\x00-\x1F]/g,'_').slice(0,68);
    const used=new Set(list.preset_names.map(n=>String(n).toLowerCase()));
    let name=stem;
    for(let i=2;used.has(name.toLowerCase());i++)name=stem+' '+i;
    const preset={...v.settings,name};
    // 原生 savePreset 会立即选中新模板。这里只登记新选项，保留玩家原来正在使用的设置。
    const res=await W.fetch('/api/presets/save',{method:'POST',headers:ctx.getRequestHeaders(),body:JSON.stringify({preset,name,apiId:v.api})});
    const actual=res.ok && (await res.json())?.name;
    if(!actual)throw Error('酒馆没有保存这份模板，请检查文件名。');
    list.presets.push({...preset,name:actual});
    if(v.api==='textgenerationwebui')list.preset_names.push(actual);
    const select=pm.select?.[0]||pm.select;
    if (select?.add) select.add(new W.Option(actual,actual,false,false));
    return actual;
  }
  // 导入记录独立于开关和版本。切换整包、还原版本、同一文件再次启用都不重复建卡。
  async function save(it,p,box,print) {
    const v=read(p), record = p.kind+'_'+print(v);
    const key=it.id+'_'+record, kept=box.imports ||= {};
    const handler={card,quick,persona,template,sampler:template}[p.kind];
    const cached=kept[key], api=W.quickReplyApi;
    const removed=p.kind==='quick' && cached && api?.listSets && !api.listSets().includes(cached);
    const name=cached && !removed ? cached : await handler(v);
    kept[key]=name;
    (it.imports ||= {})[p.i]={kind:p.kind,name};
    st()?.saveSettingsDebounced?.();
  }
  return { read,save };
})();
