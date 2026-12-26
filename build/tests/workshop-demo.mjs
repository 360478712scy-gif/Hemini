// 直接打开试玩入口，验证无需注入脚本或用户日常配置就能进入工坊。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright');
const port=+(process.env.DEMO_PORT||18796),work=+(process.env.DEMO_WORKER_PORT||18795);
const st='http://127.0.0.1:'+port,server='http://127.0.0.1:'+work;
const browser=await chromium.launch();
try {
 const page=await browser.newPage({viewport:{width:1400,height:880},serviceWorkers:'block',reducedMotion:'reduce'});
 const failures=[],errors=[],calls=new Set(),external=new Set();
 page.on('pageerror',err=>errors.push(err.message.slice(0,90)));
 page.on('response',r=>{if(r.status()>=400)failures.push(r.status()+' '+new URL(r.url()).pathname.slice(0,80));});
 await page.route('**/*',r=>{
   const u=new URL(r.request().url());
   if([st,server].includes(u.origin)){if(u.origin===server)calls.add(u.pathname);return r.continue();}
   external.add(u.hostname);
   return r.abort();
 });
 try {
   await page.goto(st,{waitUntil:'domcontentloaded'});
   await page.locator('#hemini-shop-host dialog.mall[open]').waitFor({timeout:35000});
   await page.waitForTimeout(1900);
   const state=await page.evaluate(()=>({preset:SillyTavern.getContext().chatCompletionSettings.preset_settings_openai,base:localStorage.getItem('hemini-cloud-base')}));
   assert.equal(state.base,server);assert.equal(state.preset,'Hemini-工坊体验版');
   assert.ok(calls.has('/v1/catalog'));
   const {works}=await (await fetch(server+'/v1/catalog')).json();
   const cases=works.filter(w=>w.author==='工坊示例');
   assert.deepEqual(cases.map(x=>[x.kind,x.shotCount]).sort(),[['card',0],['panel',2],['patch',3]]);
   for(const w of cases){
    const v=await (await fetch(server+'/v1/works/'+w.id+'/preview')).json();
    assert.ok(v.body && !Object.hasOwn(v.body,'content'));
    assert.equal(v.shots.length,w.shotCount);
    for(const s of v.shots){
      const img=await fetch(server+'/v1/cover/'+s.key);
      assert.equal(img.status,200); assert.ok((await img.arrayBuffer()).byteLength>1000);
    }
   }
   console.log('开箱载入 3 件示例，角色卡有独立封面，5 张独立截图均可查看。');
   assert.ok(cases.some(x=>x.kind==='card'&&x.cover));
   assert.deepEqual(errors,[]);
   console.log('试玩入口正常，已自动打开本机工坊',state,'外部请求已隔离',external.size);
 } catch(e) {
   console.log('诊断',await page.evaluate(()=>({ST:!!window.SillyTavern, ready:!!window.__heminiPanelRuntime,loader:document.querySelector('#loader')?.offsetParent!=null, base:localStorage.getItem('hemini-cloud-base')})),errors,failures.slice(-4),[...external].slice(-6));
   throw e;
 } finally {await page.screenshot({path:path.resolve(import.meta.dirname,'../../验证/体验入口.png')});}
}finally{await browser.close();}
