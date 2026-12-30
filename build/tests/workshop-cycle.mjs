// 每轮都新建运行环境，只共享持久化后的设置和本机文件。模拟重启、升级、撤销及失败。
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {base, panel, testID as id} from './workshop-examples.mjs';
const read=f=>readFileSync(new URL('../src/'+f+'.js',import.meta.url),'utf8');
const lib=['work-assets','work-entries','work-images','work-charx','works-split','work-layer','work-native','works']
  .map(n=>read(n).replace(/^import .*$/gm,'').replace(/^export /gm,'').replace('/* @workshop-base */{}',()=>JSON.stringify(base))).join('\n');
const copies=new Map(), warnings=[], cloud=new Map();
let persisted='{}', failWrite=false, saves=0;
const json=v=>JSON.parse(JSON.stringify(v));
const patch=text=>({format:'hemini-entries-1',entries:[{op:'replace',id,prompt:{identifier:id,name:'对话标记',content:text},fallback:true,before:'chatHistory'}]});
const pack=items=>({format:'hemini-pack-1',items:items.map(([kind,value])=>({kind,content:JSON.stringify(value)}))});
const info=(id,version=1,kind='patch')=>({id,name:'演示 '+id,version,kind,author:'demo'});
const body=val=>({content:JSON.stringify(val)});
function config(content) {
 const s=json(base);
 if(content==null){s.prompts=s.prompts.filter(p=>p.identifier!==id);for(const r of s.prompt_order)r.order=r.order.filter(p=>p.identifier!==id);}
 else {s.prompts.find(p=>p.identifier===id).content=content;for(const r of s.prompt_order)r.order.find(p=>p.identifier===id).enabled=true;}
 return s;
}
async function boot(config,timers={}){
  const raw=JSON.stringify(config);
  const st={chatCompletionSettings:config, extensionSettings:JSON.parse(persisted),getRequestHeaders:()=>({}),saveSettingsDebounced(){saves++;persisted=JSON.stringify(st.extensionSettings);}};
  const pm=st.promptManager={
    serviceSettings:config,activeCharacter:{id:100001},
    getPromptOrderForCharacter(c){return this.serviceSettings.prompt_order.find(o=>o.character_id==c.id)?.order||[];},
    getPromptCollection(){const s=this.serviceSettings;
      return this.getPromptOrderForCharacter(this.activeCharacter).filter(x=>x.enabled).map(x=>s.prompts.find(p=>p.identifier===x.identifier)).filter(Boolean);
    },
    isPromptDisabledForActiveCharacter(k){return !this.getPromptOrderForCharacter(this.activeCharacter).find(p=>p.identifier===k)?.enabled;}
  };
  const orig=pm.getPromptCollection,cleanupFns=[],styles=new Set();
  const W={btoa,atob,async fetch(url,options){
    const v=options?.body && JSON.parse(options.body);
    if(url==='/api/files/upload'){
      if(failWrite)return new Response('',{status:507});
      copies.set(v.name,JSON.parse(Buffer.from(v.data,'base64').toString('utf8')));
    } else if(url==='/api/files/delete')copies.delete(v.path.split('/').pop());
    else if(url.startsWith('/user/files/')){
      const x=copies.get(url.split('/').pop());
      return x ? Response.json(x): new Response('',{status:404});
    } else throw Error('Unexpected request '+url);
    return Response.json({});
  }};
  const D={body:{dataset:{}},getElementById(){},querySelectorAll(){return [];},
    createElement(){return {remove(){styles.delete(this);}}},head:{append(s){styles.add(s);}}};
  const {X,L}=runInNewContext(lib+'\n;({X:heminiWorks,L:heminiWorkLayer})',{
    console:{warn(...a){warnings.push(a);}},TextEncoder,TextDecoder,W,D,btoa,atob,cleanupFns,
    adapter:{getST:()=>st},heminiCloud:{call:async(_,path)=>cloud.get(path)},runtimeDisposed:false,
    TABS:[],CORE_SIGNATURE_IDS:['main','craft_character_stance_speech'],setTimeout(){},clearTimeout(){},...timers
  });
  await X.ready();
  const values=(k=id)=>Array.from(pm.getPromptCollection().filter(x=>x.identifier===k),p=>p.content);
  return {X,L,pm,values,styles,st,W,close(){for (const cleanup of cleanupFns)cleanup();
    assert.equal(pm.getPromptCollection,orig);assert.equal(JSON.stringify(config),raw,'原预设被改写');assert.equal(styles.size,0);}};
}
let h=await boot(config('原版'));
const put=(name,x,version=1,kind='patch')=>h.X.install(info(name,version,kind),body(x));
const check=text=>{
  assert.deepEqual(h.values(),text==null?[]:[text]);assert.equal(h.pm.isPromptDisabledForActiveCharacter(id),text==null);
  const s=h.L.settings(h.st.chatCompletionSettings);
  const got=s.prompt_order[0].order.find(o=>o.identifier===id);
  assert.equal(!!got?.enabled,text!=null);
};
const state=()=>h.L.entries().find(e=>e.id===id);
check('原版');
await put('my-one',patch('第一件'));check('第一件');
assert.equal(state().owner,'my-one');
await h.L.switchEntry(state(),false);check(null);
h.close();h=await boot(config('上游已改版'));check(null);
await h.L.switchEntry(state(),true);check('第一件');
assert.equal(state().restored,false);
h.close();h=await boot(config(null));check('第一件');
assert.equal(state().restored,true);
assert.ok(h.L.view().order.findIndex(v=>v.identifier===id)<h.L.view().order.findIndex(v=>v.identifier==='chatHistory'));
await put('my-two',patch('第二件'));check('第二件');
assert.ok(state().others.includes('my-one'));
await h.X.prefer('my-one');check('第一件');
h.close();h=await boot(config(null));check('第一件');
await h.X.toggle('my-one',false);check('第二件');
await h.X.toggle('my-one',true);check('第一件');
await h.X.remove('my-two');
await put('my-one',patch('第二版'),2);check('第二版');
const snap=JSON.stringify([...copies]);
failWrite=true;
await assert.rejects(put('my-one',patch('写盘失败'),3),/507/);failWrite=false;
assert.equal(JSON.stringify([...copies]),snap);check('第二版');
await assert.rejects(put('my-one',pack([['patch',patch('导入失败')],['quick',{name:'临时组',version:2,qrList:[{label:'hi',message:'hi'}]}]]),3,'pack'),/快速回复/);
assert.equal(JSON.stringify([...copies]),snap);check('第二版');
assert.equal(h.X.get('my-one').previous,1);
h.close();h=await boot(config('历史升级'));check('第二版');
await h.X.back('my-one');check('第一件');assert.equal(h.X.get('my-one').version,1);
assert.equal(copies.size,1);
for(let n=3;n<=9;n++){
 await put('my-one',patch('第'+n+'版'),n);check('第'+n+'版');assert.equal(copies.size,2);
}
await h.X.back('my-one');check('第8版');assert.equal(copies.size,1);
copies.clear();copies.set('hemini-workshop.json',{works:[{...info('my-one',8),...body(patch('第8版'))}]});
h.close();h=await boot(config(null));check('第8版');assert.equal(copies.size,2);
copies.clear();copies.set('hemini-workshop.json',{works:[{...info('my-one',8),...body(patch('冒名版本'))}]});
h.close();h=await boot(config('安全恢复'));check('安全恢复');assert.ok(h.X.get('my-one').loadError);
await put('my-one',patch('恢复版'),9);check('恢复版');
await h.X.remove('my-one');check('安全恢复');
const common=[['panel',panel],['patch',patch('组合版')]];
await put('my-kit',pack(common),1,'pack');check('组合版');
assert.ok(h.L.controls()[0].on && state().editable);
await h.L.change(h.L.controls()[0].key);
await put('my-kit',pack(common.slice().reverse()),2,'pack');
assert.equal(h.L.controls()[0].on,false,'包内位置变动后开关丢失');
await h.L.change(h.L.controls()[1].key);assert.ok(h.L.skin.includes('--wk-case'));
await h.L.change(h.L.controls()[2].key);assert.equal(h.styles.size,1);
h.close();h=await boot(config(null));check('组合版');assert.equal(h.L.controls()[0].on,false);assert.equal(h.styles.size,1);
await h.X.toggle('my-kit',false);check(null);assert.equal(h.styles.size,0);
await h.X.toggle('my-kit',true);check('组合版');
await h.X.remove('my-kit');check(null);
let group='',imports=0;const groups=['工坊·＜组＞'];
h.W.quickReplyApi={
  listSets:()=>groups,createSet:name=>{group=name;groups.push(name);imports++;return {};},
  createQuickReply(name){assert.equal(name,group);}
};
await put('group',{name:'<组>',version:2,qrList:[{label:'hello',message:'hi'}]},1,'quick');
assert.equal(group,'工坊·＜组＞ 2');
await h.X.remove('group');
const q={name:'<组>',version:2,qrList:[{label:'hello',message:'hi'}]};
await put('group',q,1,'quick');assert.equal(imports,1,'已导入的组重复创建');
await h.X.remove('group');groups.pop();
await put('group',q,1,'quick');assert.equal(imports,2,'手动删除组后无法重新导入');
await h.X.remove('group');
await put('type-change',patch('可停用'));
await h.X.toggle('type-change',false);
await put('type-change',q,2,'quick');
assert.equal(imports,3,'由停用的作品改为原生资源后没有导入');
await h.X.remove('type-change');
{
 const books=new Map();
 h.W.TavernHelper={getWorldbookNames:()=>[...books.keys()],
   importRawWorldbook:(n,b)=>books.set(n,JSON.parse(b)), deleteWorldbook:n=>books.delete(n)};
 h.st.loadWorldInfo=n=>books.get(n);
 const book={entries:{0:{comment:'标题',content:'测试条目',key:['测试'],order:100,extensions:{depth:4}}}};
 for (const [key,edit] of [['unchanged',()=>{}],['order',e=>e.order++],['depth',e=>e.extensions.depth++],['legacy',e=>e.order++],['legacy-plain',()=>{}]]) {
   await put(key,book,1,'world');
   if(key.startsWith('legacy'))h.X.get(key).prints.w0='old';
   const name=[...books.keys()].at(-1);edit(books.get(name).entries[0]);
   await h.X.remove(key);
   assert.equal(books.has(name),!['unchanged','legacy-plain'].includes(key),'卸载世界书时的修改识别 '+key);
 }
}
const pkg={...info('demo'),hash:'version-a',caps:[{id:'net',hosts:['a.example'],more:1,sum:'host-digest'}]};
await h.X.install(pkg,body(patch('远端版本')));
cloud.set('works/demo',{...pkg,body:body(patch('远端版本'))});
copies.clear();h.close();h=await boot(config('最新原版'));check('远端版本');
assert.equal(copies.size,1);
assert.equal(h.X.get('demo').caps[0].sum,'host-digest');
let again, release;
const online=cloud.get('works/demo');
const hidden=new Promise(resolve=>release=resolve);
cloud.set('works/demo',hidden);copies.clear();h.close();
const slow=boot(config('离线启动'),{setTimeout(fn,ms){if(ms===1500){assert.equal(again,undefined);again=fn;}}});
await new Promise(r=>setImmediate(r));
assert.equal(typeof again,'function');again();h=await slow;
await h.X.ready();check('离线启动');
release(online);await new Promise(r=>setImmediate(r));check('远端版本');
cloud.set('works/demo',online);
copies.clear();cloud.get('works/demo').hash='not-same';
h.close();h=await boot(config('最新原版'));check('最新原版');
assert.ok(h.X.get('demo').loadError);
await h.X.remove('demo');assert.ok(saves>10);h.close();
assert.ok(warnings.length>=2);
console.log('工坊 / 冷启动、升级覆盖、原版删除、冲突、暂停、卸载、更新失败、回退、本地与同版恢复、组合开关通过');

// 多层前置在冷启动、升级、回退和停用后仍须按已安装的版本判断。
const dep='w00000000001', mid='w00000000002', child='w00000000003';
h=await boot(config('原版'));
const add=(id,refs,v=1)=>h.X.install(info(id,v,'text'),{content:'隔离测试 '+id,requires:refs});
await assert.rejects(add(child,[mid]),/未安装/);
assert(!h.X.get(child));
await add(dep,[]);
await add(mid,[dep]);
await add(child,[mid]);
await assert.rejects(add(dep,[child],2),/循环依赖/);
assert.equal(h.X.get(dep).version,1);
await h.X.toggle(child,false);
await h.X.toggle(dep,false);
h.close();h=await boot(config('原版'));
await assert.rejects(h.X.toggle(child,true),/未启用/);
assert(!h.X.get(child).enabled);
await h.X.toggle(dep,true);
await h.X.toggle(child,true);
await add(child,[],2);
assert(!h.X.get(child).requires);
await h.X.back(child);
assert.deepEqual(json(h.X.get(child).requires),[mid]);
await h.X.toggle(child,false);
await h.X.remove(dep);
await assert.rejects(h.X.toggle(child,true),/未安装/);
await h.X.remove(child);await h.X.remove(mid);h.close();
console.log('多层前置、停用再启用、重启、环路、删除和版本回退通过');

// 新条目可直接放到普通设置页，作者默认值和玩家开关各自独立。
persisted='{}';
const entryID='custom-after-style';
const addon=(on,content='样例一',panel={tab:'write',pos:'after.style'})=>({
  format:'hemini-entries-1',entries:[
    {id:entryID,op:'add',prompt:{identifier:entryID,name:'样例',content},enabled:on,before:'chatHistory',panel},
    {id:'hidden-entry',op:'add',prompt:{identifier:'hidden-entry',name:'隐藏项',content:'隐藏仍启用'},enabled:true,panel:{tab:'hidden'}},
    {id:'legacy-entry',op:'add',prompt:{identifier:'legacy-entry',name:'旧格式',content:'禁用'},fallback:false}
  ]
});
const start=()=>boot(config('原版'),{entryTabs:['write','reader','memory','engine','wake','hidden'].map(k=>[k]),
  entryPlaces:()=>[['first'],['last'],['before.clock']]});
const record=(key=entryID)=>h.L.entries().find(x=>x.id===key);
const pos=()=>h.L.location(record()), change=(field,v)=>h.L.place(record(),field,v);
const at=()=>h.L.view().order.findIndex(x=>x.identifier===entryID);
h=await start();
await put('my-placement',addon(false));
assert.equal(pos().pos,'after.style');
assert.equal(h.L.location(record('hidden-entry')).tab,'hidden');
assert.equal(h.L.location(record('legacy-entry')).pos,'last');
assert.deepEqual(h.values('hidden-entry'),['隐藏仍启用']);
assert.deepEqual(h.values('legacy-entry'),[]);
const order=at();assert.ok(order>=0);
await change('tab','reader');await change('pos','before.clock');assert.equal(at(),order);
assert.deepEqual(h.values(entryID),[]);
await change('on','on');assert.deepEqual(h.values(entryID),['样例一']);
await h.L.switchEntry(record(),false);assert.deepEqual(h.values(entryID),[]);
h.close();h=await start();
assert.equal(pos().pos,'before.clock');assert.equal(pos().on,true);assert.equal(record().enabled,false);
await h.L.switchEntry(record(),true);assert.equal(record().enabled,true);
await change('tab','hidden');assert.deepEqual(h.values(entryID),['样例一']);
await put('my-placement',addon(false,'样例二',{tab:'memory',pos:'first'}),2);
assert.equal(pos().tab,'hidden');assert.deepEqual(h.values(entryID),['样例二']);
await h.X.toggle('my-placement',false);assert.equal(record(),undefined);assert.deepEqual(h.values(entryID),[]);
await h.X.toggle('my-placement',true);assert.equal(pos().tab,'hidden');assert.equal(record().enabled,true);
await change('reset');assert.equal(pos().tab,'memory');assert.equal(record().enabled,false);
await h.X.back('my-placement');assert.equal(pos().pos,'after.style');
await change('tab','engine');await change('on','off');assert.equal(record().enabled,false);
await h.X.remove('my-placement');assert.equal(record(),undefined);assert.deepEqual(h.values(entryID),[]);
await put('my-placement',addon(true));assert.equal(pos().tab,'write');assert.equal(record().enabled,true);
await put('only-existing',patch('替换原有条目'));assert.equal(h.L.location(state()),null);
h.close();
console.log('工坊条目显示位置、隐藏、开关、默认值、重启、升级、停用、回退、重装与原始顺序通过');
