// 只运行内存中的假连接和合成请求，不连接任何模型。
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const read = file => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
const line = JSON.parse(read('care-text.json')).line;
const ice = x => Object.freeze(x);
const base = { mode:'cc', api:'custom', 'api-url':'https://example.invalid/v1', proxy:'None', 'secret-id':'key-a', 'prompt-post-processing':'none' };
const profiles = ice([
  ice({ ...base, id:'a', name:'A', model:'model-a' }),
  ice({ ...base, id:'b', name:'B', model:'model-b', preset:'other', 'regex-preset':'foreign' }),
  ice({ ...base, id:'c', name:'C', mode:'tc' }),
  ice({ ...base, id:'url', name:'URL', model:'model-b', 'api-url':'https://example.invalid/v2' }),
  ice({ ...base, id:'host', name:'Host', model:'model-b', 'api-url':'https://other.invalid' }),
  ice({ ...base, id:'secret', name:'Secret', model:'model-b', 'secret-id':'key-b' }),
  ice({ ...base, id:'proxy', name:'Proxy', model:'model-b', proxy:'Other' }),
  ice({ ...base, id:'post', name:'Post', model:'model-b', 'prompt-post-processing':'semi_tools' }),
  ice({ ...base, id:'omit', name:'Omit', model:'model-c', 'secret-id':'key-b', exclude:ice(['secret-id']) }),
  ice({ ...base, id:'no-model', name:'No model', model:'model-a', exclude:ice(['model']) }),
  ice({ id:'or', name:'OR', mode:'cc', api:'openrouter', model:'x/foo' }),
  ice({ id:'typo', name:'Typo', mode:'cc', api:'openrouter', model:'x/fo' }),
  ice({ id:'google', name:'Google', mode:'cc', api:'google', model:'gemini' }),
]);
const cm = { profiles, selectedProfile:'a' };
const events = new EventEmitter(), changes = [], applied = [], messages = [], box = {};
const commands = Object.fromEntries(['api','api-url','proxy','secret-id','model','preset','regex-preset','prompt-post-processing'].map(key =>
  [key, {callback:async (opts,value) => { applied.push([key, value, opts.connect]); return base[key]; }}]));
const settings = {
  preset_settings_openai:'Hemini', chat_completion_source:'custom', custom_url:base['api-url'], custom_model:'model-a',
  custom_include_headers:'x-test: synthetic', custom_include_body:'x: 1', custom_prompt_post_processing:'',
  openrouter_model:'x/bar', google_model:'old',
};
const ctx = {
  extensionSettings:{ connectionManager:cm }, chatCompletionSettings:settings, mainApi:'openai',
  eventTypes:{CONNECTION_PROFILE_LOADED:'loaded', SECRET_ROTATED:'rotated'}, eventSource:events, onlineStatus:'connected',
  SlashCommandParser:{commands}
};
const select = {value:'a', dispatchEvent(){ changes.push('profile'); }};
const control = (key, options) => ({ value:settings[key], options:options?.map(value=>({value})), dispatchEvent(e) {
  changes.push([key,e.type,this.value]);
  if (e.type === (options ? 'change' : 'input')) settings[key] = this.value;
}});
const controls = { connection_profiles:select, custom_model_id:control('custom_model'), model_openrouter_select:control('openrouter_model',['x/foo','x/bar']), model_google_select:control('google_model',['gemini','old']) };
let writing = false, menu = null, connected = 0, native = 0;
const scope = vm.createContext({
  CARE_TEXT:{ line, leave:{generating:'wait'} }, D:{getElementById:id=>controls[id]}, W:{Event},
  runtimeDisposed:false, quickBar:{flash:msg=>messages.push(msg),sync(){}},
  heminiCare:{
    st:()=>ctx, box:()=>box, keep(){}, say:msg=>messages.push(msg), writing:()=>writing,
    link:async()=>{ connected++; return true; }, linkPage:()=>native++, listen:(key,fn)=>{ if(ctx.eventTypes[key]) events.on(ctx.eventTypes[key],fn); },
    text:(s,{name})=>s.replace('{name}',name)
  },
  heminiPick:{show:(_btn,items,on,cb)=>{ menu={items,on,cb}; }, tint(){}},
  esc:String, toggleSwitch:()=>'', titleOf:String, hintOf:String, HeminiAdvanced:{switches:{}}, heminiErrorLog:{list:()=>[]}
});
const api = vm.runInContext(read('lines.js') + '\n;heminiLines',scope);
const request = ice({ chat_completion_source:'openrouter', model:'one', provider:ice(['Chosen']),
  quantizations:ice(['q']), allow_fallbacks:true, use_fallback:true, messages:ice([]), tools:ice([]) });
const pinned = api.pinProvider(request);
assert.notEqual(pinned,request);
assert.deepEqual({...pinned},{...request, allow_fallbacks:false,use_fallback:false});
assert.equal(pinned.provider,request.provider);
assert.equal(request.allow_fallbacks,true);
for(const provider of [[], ['a','b'], null, undefined, 'a', [''], [' '], [{}], [42]]) {
  const other = ice({...request,provider});
  assert.equal(api.pinProvider(other),other);
}
for(const source of ['custom','openai','makersuite','vertexai','claude']) {
  const other = ice({...request,chat_completion_source:source,custom_include_body:'provider: custom',custom_include_headers:'x-test: sample'});
  assert.equal(api.pinProvider(other),other);
}
const ui = vm.runInContext(read('protocol-ui.js') + '\n;createProtocolUI({state:()=>({})})',scope);
const config = { mode:'full', toolBody:true, lightRoute:false };
ui.connect({snapshot:()=>({config,routeLayout:0})});
assert.match(ui.parts(false).routeRefresh,/data-act="switchLine">切换连接/);
assert.match(ui.parts(false).routeRefresh,/routeLayout\|next" disabled/);
config.lightRoute=true;
assert.match(ui.parts(false).routeRefresh,/routeLayout\|next">更换排版/);
assert.match(ui.parts(true).routeRefresh,/switchLine" disabled/);
let repaints = 0;
api.menu({}, () => repaints++);
assert.equal(menu.on,'a');
assert.equal(menu.items.some(it=>it.v==='b'),true);
assert.equal(menu.items.some(it=>it.v==='c'),false);
assert.equal(changes.length,0);
writing = true;
await api.use('b');
assert.deepEqual(changes,[]);
assert.equal(native,0);
writing = false;
const original = {...settings};
await menu.cb('b');
assert.equal(repaints,1);
assert.equal(api.status().on,'b');
assert.equal(box.lineBack,'a');
assert.equal(cm.selectedProfile,'a');
assert.equal(select.value,'a');
assert.deepEqual(changes,[['custom_model','input','model-b']]);
assert.deepEqual(applied,[['proxy','','false'],['secret-id','','false']]);
assert.deepEqual(settings,{...original,custom_model:'model-b'});
assert.equal(profiles[1].preset,'other');
assert.equal(profiles[1]['regex-preset'],'foreign');
assert.match(messages.at(-1),/已选择模型/);
assert.equal(native,0);
api.menu({});
await menu.cb(menu.items.find(i=>i.t?.startsWith('返回')).v);
assert.deepEqual(settings,original);
assert.equal(api.status().on,'a');
assert.equal(box.lineBack,'b');
// 手动改了模型后，不能被“已选中该档案”短路。
controls.custom_model_id.value = settings.custom_model = 'manuel';
assert.equal(api.status().on,'');
await api.use('a');
assert.deepEqual(settings,original);
const manual = async id => {
  const before = { ...settings }, count = native, n = changes.length;
  await api.use(id);
  assert.equal(native,count+1,id);
  assert.match(messages.at(-1),/API 连接/);
  assert.equal(changes.length,n);
  assert.deepEqual(settings,before);
  assert.equal(cm.selectedProfile,'a');
};
let closed = 0;
scope.activeTeardown = () => { closed++; scope.activeTeardown = null; };
for (const id of ['url','host','secret','proxy','post','no-model','or']) await manual(id);
assert.equal(closed,1);
assert.equal(box.lineBack,'b');
const secret = commands['secret-id'];
delete commands['secret-id'];
await manual('b');
await api.use('omit');
assert.equal(settings.custom_model,'model-c');
commands['secret-id'] = {callback:async()=>''};
await manual('b');
commands['secret-id'] = {callback:async()=>{throw new Error('test');}};
await manual('b');
commands['secret-id'] = secret;
await api.use('b');
assert.equal(api.status().on,'b');
events.emit('rotated');
assert.equal(api.status().on,'');
settings.custom_url = 'https://other.invalid';
await manual('b');
settings.custom_url = original.custom_url;
ctx.mainApi = 'textgenerationwebui';
await manual('a');
ctx.mainApi = 'openai';
commands['secret-id'] = {callback:async()=>{writing=true; return base['secret-id'];}};
await api.use('a');
assert.equal(settings.custom_model,'model-b');
writing = false;
commands['secret-id'] = {callback:async()=>{events.emit('rotated');return base['secret-id'];}};
await manual('a');
commands['secret-id'] = secret;
await api.use('a');
assert.deepEqual(settings,original);
// 原生下拉菜单必须精确匹配，不能让 /model 把相近名字替换成另一个模型。
settings.chat_completion_source = 'openrouter';
await manual('typo');
const or = controls.model_openrouter_select;
or.options[0].disabled = true;
await manual('or');
or.options[0].disabled = false;
const dispatch = or.dispatchEvent;
or.dispatchEvent = ()=>{}; // 模型列表尚未加载，酒馆忽略 change。
await manual('or');
assert.equal(or.value,'x/bar');
or.dispatchEvent = dispatch;
await api.use('or');
assert.equal(settings.openrouter_model,'x/foo');
assert.equal(api.status().on,'or');
settings.chat_completion_source = 'makersuite';
await api.use('google');
assert.equal(settings.google_model,'gemini');
assert.equal(api.status().on,'google');
assert.deepEqual(changes.at(-1),['google_model','change','gemini']);
const count = native;
api.menu({});
await menu.cb(null);
assert.equal(native,count+1);
assert.equal(connected,0);
assert.equal(select.value,'a');
assert.equal(cm.selectedProfile,'a');
assert.equal(changes.includes('profile'),false);
assert.ok(applied.every(([cmd,val,connect])=>['proxy','secret-id'].includes(cmd) && val === '' && connect === 'false'));
assert.equal(events.listenerCount('loaded'),1);
ctx.extensionSettings.disabledExtensions=['connection-manager'];
assert.match(ui.parts(false).routeRefresh,/switchLine" disabled/);
console.log('provider-route OK · OpenRouter 单选与多选、同渠道精确换模型、跨地址/密钥/代理转人工、保持档案与预设、无自动连接');
