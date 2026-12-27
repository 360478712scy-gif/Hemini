// 从真实成品取事件处理代码。无外网访问，不触发酒馆现有账号。
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
const js = readFileSync(new URL('../dist/设置面板.js', import.meta.url), 'utf8');
const src = js.slice(js.indexOf('  function countReplies() {'), js.indexOf('\n  function start()',js.indexOf('  function countReplies() {')));
const code = readFileSync(new URL('../src/response.js',import.meta.url),'utf8');
assert(js.includes(src) && src.includes('hemini-replies-since-') && js.includes(code.trim()));
const reported=[], clicks=[], key='hemini-replies-since-1.2.16';
const data=new Map(), store={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
const ctx={accountStorage:store,chatCompletionSettings:{prompts:[{identifier:'preset'}]},chat:Array.from({length:320},()=>({mes:'旧消息。'}))};
function mount(){
 const on={};
 runInNewContext(code+'\n'+src+'\ncountReplies();',{W:{open:(...a)=>clicks.push(a)},CORE_SIGNATURE_IDS:['preset'],st:()=>ctx,listen:(k,f)=>on[k]=f,heminiNote:{show:(k,info)=>reported.push(info)}});
 return on;
}
let e=mount();
const receive=(msg={},type='normal')=>{ctx.chat.push({mes:'今晚有一场雨。',...msg});e.MESSAGE_RECEIVED(ctx.chat.length-1,type)};
const turn=(msg={},type='normal',dry=false)=>{e.GENERATION_STARTED(type,{},dry);receive(msg,type);e.MESSAGE_RECEIVED(ctx.chat.length-1,type);};
receive();turn({},'normal',true);turn({},'quiet');turn({},'impersonate');turn({is_system:true});turn({is_user:true});turn({extra:{tool_invocations:[{}]}});turn({mes:''});turn({mes:'...'});turn({mes:'<think>测试占位</think>'});
e.GENERATION_STARTED('normal');e.GENERATION_STOPPED();receive();
e.GENERATION_STARTED('normal');e.CHAT_CHANGED();receive();
e.GENERATION_STARTED('normal');e.OAI_PRESET_CHANGED_AFTER();receive();
ctx.chatCompletionSettings.prompts=[];turn();ctx.chatCompletionSettings.prompts=[{identifier:'preset'}];
assert.equal(data.size,0);
for(let i=0;i<99;i++)turn();
assert.equal(data.get(key),'99');e=mount();
turn({},'swipe');assert.equal(data.get(key),'100');assert.equal(reported.length,0);
turn({},'regenerate');assert.equal(data.get(key),'101');assert.equal(reported.length,1);
assert.equal(reported[0].text,'你已经用Hemini生成超过100次了！不考虑点个赞吗！');
assert.equal(reported[0].acts[0].t,'点赞！');assert.equal(clicks.length,0);
reported[0].acts[0].run();assert.equal(clicks.length,1);
assert.equal(clicks[0][0],'https://discord.com/channels/1134557553011998840/1583875287165177856');
e=mount();turn();turn();assert.equal(reported.length,1);assert.equal(data.size,1);
console.log('通过。旧楼、预演、后台、空回复、手停、切聊、其他预设不计。重复事件仅计一次。第 100 次不提示，第 101 次提示，重载后不再提示。仅点击才打开指定链接。');
