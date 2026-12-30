// 工坊本地后台的内存环境，不创建线上账号，不访问玩家的酒馆。
import {runInNewContext} from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const root=process.env.HEMINI_SERVER_ROOT || path.join(os.homedir(),'Developer/hemini-workshop-server');
const {boot}=await import(path.join(root,'test/sim.mjs'));
const {call}=await boot();
const src=['kits','cloud'].map(n=>readFileSync(new URL('../src/'+n+'.js',import.meta.url),'utf8')).join('\n');
const mock={isHemini:true,canWritePrompts:true,prompts:{style_2_light_novel:false},params:{},regexes:{}};
const identity=x=>x;
function client(saved={}) {
  let store=saved;
  const ctx={extensionSettings:store,saveSettingsDebounced(){store=JSON.parse(JSON.stringify(ctx.extensionSettings));}};
  const W={AbortController,crypto,localStorage:{getItem(){}},atob,btoa,CompressionStream,DecompressionStream,Blob,Response,async fetch(u,o) {
    const path=u.split('/v1/')[1],t=o.headers.authorization?.slice(7);
    const {s,v}=await call(o.method,path,{t,b:o.body&&JSON.parse(o.body)});
    return {ok:s<300,status:s,json:async()=>v};
  }};
  const {K,C}=runInNewContext(src+'\n;({K:heminiKits,C:heminiCloud})',{
    adapter:{getST:()=>ctx,load:async()=>mock,save:async()=>{}},cleanupFns:[],runtimeDisposed:false,
    STYLE_ITEMS:[{id:'style_2_light_novel'}],readBdsmPref:()=>false,externalProtocol:null,
    heminiCompat:{plain:identity,mask:identity},nativeReasoningView:{available:()=>false},
    W,console,setTimeout,clearTimeout,TextEncoder,TextDecoder,Blob,Response,atob,btoa
  });
  C.share('kits',{pack:K.pack,merge:K.merge});
  return {S:K.styles,K,C,store:()=>store};
}
const a=client(),b=client(),pass='local-fixture-password',one='ink_writer_1',two='ink_writer_2';
const text='<writing_style>\n保留原文 & 空格 \n</writing_style>';
const v=a.S.save('','自定义',text);a.S.select(v);
const k=a.K.add('第一份方案',a.K.shape(mock));
assert.equal(k.state.style.text,text);
await a.C.agree();await a.C.signup(one,pass);await a.C.sync();
await b.C.login(one,pass);await b.C.sync();
assert.equal(b.S.get(v.id).text,text);
await b.K.use(k.id); assert.equal(b.S.active().text,text);
const newer=b.S.save(v.id,'新版','另一份内容');b.S.select(newer);
await b.C.sync();await a.C.sync();
assert.equal(a.S.get(v.id).name,'新版');
assert.equal(a.S.active().text,newer.text);
a.S.remove(v.id);await a.C.sync();await b.C.sync();
assert.equal(b.S.list().length,0);assert.equal(b.S.active(),null);
await b.K.use(k.id);assert.equal(b.S.active().text,text);
assert.equal(client(b.store()).S.active().text,text);
await b.C.logout();assert.equal(b.S.list().length,0);assert.equal(b.S.active(),null);
await b.C.agree();await b.C.signup(two,pass);
const own=b.S.save('','另一账号','只属于账号二');b.S.select(own);await b.C.sync();
await b.C.login(one,pass);await b.C.sync();
assert.equal(b.S.list().length,0); assert.equal(b.S.active().text,text);
await b.C.login(two,pass);await b.C.sync();
assert.equal(b.S.active().text,own.text);assert.equal(b.K.list().length,0);
console.log('本机转注册、跨设备合并、编辑与删除、方案还原、重启、切换账号通过');
for(let i=0;i<360;i++) a.S.save('','文风 '+i,'本地样例 '+i+'\n'+'文字示例'.repeat(115));
assert.equal(a.S.list().length,360);assert.equal(a.K.list().length,1);
const bytes=Buffer.byteLength(JSON.stringify(a.K.pack()));
await a.C.sync();
const c=client(); await c.C.login(one,pass);await c.C.sync();
assert.equal(c.S.list().length,360);assert.equal(c.K.get(k.id).state.style.text,text);
assert.equal(c.S.get(a.S.list()[55].id).text,a.S.list()[55].text);
console.log('同步文风 360 份，原始数据 '+bytes+' 字节，方案中的文风原样保留');
