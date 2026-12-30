// 内置对照只含官方提示词和顺序。安装作品完全独立于预设、聊天、连接设置。
const workFactory = /* @workshop-base */{};
const heminiWorkLayer = (() => {
  const A=heminiAssets, E=heminiEntries;
  const baseIds = new Set(workFactory.prompts.map(x=>x.identifier));
  const ordered = list => [...list].sort((a,b)=>(a.it.priority ?? a.it.at)-(b.it.priority ?? b.it.at) || a.it.id.localeCompare(b.it.id) || a.i-b.i);
  const st = () => adapter.getST();
  let parts=[], layers=[], editable=new Map(), added=new Map(), sections=[], panelSkin='', chatSkin=null, manager=null, release=null;
  const baseTabs = TABS.slice();
  function ours(s) {
    if (!s?.prompts?.length) return false;
    const ids = new Set(s.prompts.filter(Boolean).map(p=>p.identifier));
    return CORE_SIGNATURE_IDS.every(k=>ids.has(k)) || [...ids].filter(k=>baseIds.has(k) && !A.markers.has(k)).length>=20;
  }
  // 私人文风只进入本轮组包视图。工坊对照、导出预设、其它作品的条目页都看不到它。
  const personal = () => typeof heminiKits === 'undefined' ? null : heminiKits.styles.active();
  const personalId='hemini_user_writing_style';
  const hasRules = () => layers.length || !!personal();
  const styleText = x => /^\s*<writing_style[\s>]/i.test(x.text) ? x.text : '<writing_style>\n'+x.text+'\n</writing_style>';
  function view(s = st()?.chatCompletionSettings, pm = manager, forTurn = false) {
    if (!s?.prompts) return null;
    let order;
    if (pm?.activeCharacter && pm.serviceSettings===s) order=pm.getPromptOrderForCharacter(pm.activeCharacter);
    if (!Array.isArray(order)) {
      const rows=Array.isArray(s.prompt_order)?s.prompt_order:[];
      order=rows.find(x=>String(x?.character_id)==='100001' && Array.isArray(x.order))?.order
        || rows.find(x=>Array.isArray(x?.order))?.order || s.prompts.filter(Boolean).map(p=>({identifier:p.identifier,enabled:p.enabled!==false}));
    }
    const oursNow=ours(s), style=forTurn && oursNow && personal();
    if (!style) return E.merge(s,order,oursNow?layers:[]);
    const prompt=A.normalizePrompt({identifier:personalId,name:style.name,content:styleText(style)});
    const entries=[{id:personalId,op:'add',prompt,enabled:true,after:'style_5_punchy_webnovel',before:'hemini_r18_base'}];
    return E.merge(s,order,[...layers,{owner:'personal',entries}]);
  }
  // 不动原始 prompts / prompt_order。只让酒馆在构建该次生成的 PromptCollection 时读到合并结果。
  function settings(s) {
    if (!hasRules() || !ours(s)) return s;
    // 这是当前回合内部使用的临时视图。与酒馆实际选中的排列保持一致，无需重建其他角色的排列。
    const r=view(s,manager,true), active=manager?.activeCharacter?.id ?? st()?.characterId ?? 100001;
    return {...s, prompts:r.prompts, prompt_order:[{character_id:active,order:r.order}]};
  }
  function link(pm) {
    if (pm===manager && release?.current()) return true;
    release?.(); release=null; manager=null;
    if (!pm?.getPromptCollection || !pm.isPromptDisabledForActiveCharacter || !pm.getPromptOrderForCharacter) return false;
    const collect=pm.getPromptCollection, disabled=pm.isPromptDisabledForActiveCharacter;
    const ownCollect=Object.hasOwn(pm,'getPromptCollection'), ownDisabled=Object.hasOwn(pm,'isPromptDisabledForActiveCharacter');
    const active=ctx=>!runtimeDisposed && manager===pm && release===teardown && hasRules() && ctx.activeCharacter && ours(ctx.serviceSettings);
    function collection(...args) {
      if (!active(this)) return collect.apply(this,args);
      const s=this.serviceSettings, r=view(s,this,true);
      const ctx=Object.create(this,{serviceSettings:{value:{...s,prompts:r.prompts,prompt_order:[{character_id:this.activeCharacter.id,order:r.order}]}}});
      return collect.apply(ctx,args);
    }
    function off(id,...rest) {
      if (id===personalId && personal() && active(this)) return false;
      if (active(this) && layers.some(l=>l.entries.some(e=>e.id===id))) {
        const f=view(this.serviceSettings,this).forced;
        if (f.has(id)) return !f.get(id);
      }
      return disabled.call(this,id,...rest);
    }
    function teardown() {
      if (pm.getPromptCollection===collection) { if (ownCollect) pm.getPromptCollection=collect; else delete pm.getPromptCollection; }
      if (pm.isPromptDisabledForActiveCharacter===off) { if (ownDisabled) pm.isPromptDisabledForActiveCharacter=disabled; else delete pm.isPromptDisabledForActiveCharacter; }
    }
    teardown.current=()=>pm.getPromptCollection===collection && pm.isPromptDisabledForActiveCharacter===off;
    try {
      pm.getPromptCollection=collection; pm.isPromptDisabledForActiveCharacter=off;
      manager=pm; release=teardown;
      return true;
    } catch { teardown(); return false; }
  }
  async function bind() {
    if (!hasRules() || runtimeDisposed) return;
    const pm = st()?.promptManager || (await adapter.loadStOpenAi().catch(()=>null))?.promptManager;
    if (!runtimeDisposed && hasRules()) link(pm);
  }
  const styleMap = {main_text:'Body', italics_text:'Em', underline_text:'Underline', quote_text:'Quote', blur_tint:'BlurTint',
    chat_tint:'ChatTint', user_mes_blur_tint:'UserMesBlurTint', bot_mes_blur_tint:'BotMesBlurTint', shadow:'Shadow', border:'Border'};
  function theme(v) {
    const colors=[];
    for (const [k,key] of Object.entries(styleMap)) {
      const value=A.themeColor(v[k+'_color'],W.CSS);
      if (value) colors.push('--SmartTheme'+key+'Color:'+value+' !important');
    }
    for (const [k,key,unit] of [['font_scale','fontScale',''],['blur_strength','blurStrength','px'],['shadow_width','shadowWidth','px']]) {
      if (Number.isFinite(v[k]) && v[k]>=0) colors.push('--'+key+':'+v[k]+unit+' !important');
    }
    return ':root{'+colors.join(';')+'}\n'+(v.custom_css||'');
  }
  function rebuild() {
    const chat=[], skin=[], out=[], groups=[];
    const byWork=new Map();
    for (const {it,kind,v} of parts) if (kind==='panel') for (const c of v.controls) {
      if (!byWork.has(it)) byWork.set(it,new Map());
      const count=byWork.get(it);
      count.set(c.id,(count.get(c.id)||0)+1);
    }
    for (const {it,i,kind,v} of parts) {
      const owner=it.id;
      if (kind==='patch') out.push({owner,entries:v.entries,editable:true});
      if (kind==='theme') chat.push(theme(v));
      if (kind==='background') chat.push('#bg1{background-image:url("data:'+v.mime+';base64,'+v.data+'") !important}');
      if (kind!=='panel') continue;
      const code='wk_'+owner.replace(/[^\w-]/g,'_')+'_'+i, tab=v.tab==='new'?code:v.tab;
      if (v.css) skin.push(v.css);
      const controls=[];
      for (const c of v.controls) {
        const legacy=i+'_'+c.id;
        // 包里的文件顺序可能因作者更新而变化。只在开关标识重复时才用部件位置消歧。
        const setting=byWork.get(it).get(c.id)===1?'id_'+c.id:legacy, key=code+'_'+c.id;
        const on=it.switches?.[setting] ?? it.switches?.[legacy] ?? c.default===true;
        controls.push({key,it,setting,on,label:c.label,hint:c.hint||'',target:c.target,
          effects:[c.target&&'切换条目 '+c.target,c.entries&&'修改 '+c.entries.length+' 个条目',c.prompt&&'添加提示词',c.css&&'调整预设面板样式',c.chatCss&&'调整酒馆界面样式'].filter(Boolean),prompt:c.prompt||''});
        if (c.target) out.push({owner,entries:[{id:c.target,op:'switch',enabled:on}]});
        if (!on) continue;
        if (c.entries) out.push({owner,entries:c.entries});
        if (c.prompt) {
          const prompt=A.normalizePrompt({identifier:key,name:c.label,content:c.prompt});
          out.push({owner,entries:[{id:key,op:'add',prompt,enabled:true,before:'chatHistory'}]});
        }
        if (c.chatCss) chat.push(c.chatCss);
        if (c.css) skin.push(c.css);
      }
      if (controls.length) groups.push({code,tab,it,title:v.title,controls});
    }
    editable=new Map(); added=new Map();
    for (const l of out) for (const e of l.entries) {
      if (l.editable && e.op==='add' && !baseIds.has(e.id) && !e.prompt?.marker) added.set(e.id,e);
      else added.delete(e.id);
      if (l.editable && e.op!=='remove') editable.set(e.id,l.owner); else editable.delete(e.id);
    }
    for (const it of new Set(parts.filter(p=>p.kind==='patch').map(p=>p.it))) {
      const defaults=Object.entries(it.entryPlaces||{}).filter(([id,x])=>added.has(id) && typeof x?.on==='boolean').map(([id,x])=>[id,x.on]);
      const entries=Object.entries({...Object.fromEntries(defaults),...it.entrySettings}).filter(([id])=>editable.get(id)===it.id)
        .map(([id,enabled])=>({id,op:'switch',enabled}));
      if (entries.length) out.push({owner:it.id,entries});
    }
    layers=out; sections=groups; panelSkin=skin.join('\n');
    if (chat.length) {
      if (!chatSkin) { chatSkin=D.createElement('style'); chatSkin.id='hm-workshop-theme'; D.head.append(chatSkin); }
      const css=chat.join('\n');
      if (chatSkin.textContent!==css) chatSkin.textContent=css;
    } else { chatSkin?.remove(); chatSkin=null; }
    if (!hasRules()) { release?.(); release=null; manager=null; }
  }
  async function apply(next) {
    if (runtimeDisposed) return;
    parts=ordered(next);
    rebuild();
    await bind();
  }
  const available=()=>!hasRules() || !!release?.current();
  // 旧宿主未提供条目管理器时，沿用酒馆扩展提示词入口。两种方式只会发出一份。
  function extraStyle() {
    const x=personal();
    return x && !release?.current() && ours(st()?.chatCompletionSettings) ? styleText(x) : '';
  }
  const controls=()=>sections.flatMap(g=>g.controls);
  async function change(key) {
    const c=controls().find(q=>q.key===key);
    if (!c) return;
    (c.it.switches ||= {})[c.setting]=!c.on;
    rebuild(); heminiWorks.keep(); await bind();
  }
  async function switchEntry(record,reset) {
    if (!record?.prompt || editable.get(record.id)!==record.owner) return;
    const it=heminiWorks.get(record.owner);
    if (!it?.enabled) return;
    it.entrySettings ||= {};
    if (reset) delete it.entrySettings[record.id];
    else it.entrySettings[record.id]=!record.enabled;
    rebuild(); heminiWorks.keep(); await bind();
  }
  function location(e) {
    const source=added.get(e.id), it=heminiWorks.get(e.owner);
    if (!source || !it || !e.editable || !e.restored || !e.prompt) return null;
    const preset=source.panel || {tab:'write',pos:'last'};
    const own=it.entryPlaces?.[e.id];
    const tab=entryTabs.some(([key])=>key===own?.tab)?own.tab:preset.tab;
    const pos=own?.pos || preset.pos;
    return {tab,pos,on:own?.on,from:source.enabled ?? source.fallback ?? true,custom:!!own};
  }
  async function place(e,field,value) {
    const it=heminiWorks.get(e.owner), was=location(e);
    if (!was || !it.enabled || editable.get(e.id)!==e.owner) return;
    const all=it.entryPlaces ||= {}, next={...all[e.id]};
    if (field==='tab' && entryTabs.some(([key])=>key===value)) Object.assign(next,{tab:value,pos:'last'});
    else if (field==='pos' && entryPlaces(was.tab).some(([key])=>key===value)) Object.assign(next,{tab:was.tab,pos:value});
    else if (field==='on' || field==='reset') {
      if (field==='reset') delete all[e.id];
      else if (value==='auto') delete next.on;
      else next.on=value==='on';
      if (it.entrySettings) delete it.entrySettings[e.id];
    } else return;
    if (field!=='reset') {
      if (Object.keys(next).length) all[e.id]=next;
      else delete all[e.id];
    }
    if (field==='on'||field==='reset') rebuild();
    heminiWorks.keep();
    if (field==='on'||field==='reset') await bind();
  }
  function tabs() {
    const list=baseTabs.slice();
    for (const g of sections) if (g.tab===g.code) list.push({key:g.tab,icon:'gear',label:g.title,title:g.it.name,work:true});
    if (parts.some(x=>x.kind==='patch'||x.kind==='panel' && x.v.controls.some(c=>c.entries||c.target||c.prompt))) {
      list.push({key:'wk_entries',icon:'edit',label:'工坊条目',title:'查看生效的修改与来源',work:true});
    }
    return list;
  }
  function entries() {
    const s=st()?.chatCompletionSettings, r=view(s);
    if (!r) return [];
    const list=new Map(r.prompts.map(p=>[p.identifier,p]));
    const order=r.order.map(e=>e.identifier);
    return [...r.owners].map(([id,part])=>({id,...part,editable:editable.get(id)===part.owner,prompt:list.get(id),enabled:r.forced.get(id),index:order.indexOf(id)})).sort((a,b)=>a.index-b.index);
  }
  cleanupFns.push(()=>{ release?.(); chatSkin?.remove(); parts=[]; layers=[]; sections=[]; });
  return { bind,extraStyle,location,place,apply,change,switchEntry,settings,entries,tabs,available,view,controls,ours, get sections(){return sections;}, get skin(){return panelSkin;} };
})();
