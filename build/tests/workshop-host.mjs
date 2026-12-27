// 仅限 tests/host-fixture.mjs 创建的临时副本。页面走真实酒馆，生成端点始终由浏览器本地替身回复。
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { panelSteps } from './panel-steps.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const tmp = process.env.HEMINI_ST_TMP;
assert(tmp && /\/hemini-st\.[\w-]+$/.test(tmp) && fs.existsSync(path.join(tmp, '.hemini-temporary')));
const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const port = +process.env.HEMINI_ST_PORT || 17841;
const url = 'http://127.0.0.1:' + port;
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const ver = read(path.join(root, 'version.json')).version;
const preset = read(path.join(root, 'dist/Hemini-工坊体验版.json'));
const data = path.join(tmp, 'data/default-user');
const settings = read(path.join(tmp, 'default/content/settings.json'));
settings.firstRun = false;
settings.extension_settings.hemini_cloud={terms:1};
settings.main_api = 'openai';
const useHelper = !!process.env.HEMINI_HELPER;
settings.extension_settings.preset_allowed_regex = { openai: ['Hemini-Test'] };
if (useHelper) settings.extension_settings.tavern_helper = { render: { enabled:true, allow_streaming:true }, script: { enabled: { presets: ['Hemini-Test'] },
  popuped: { presets: ['Hemini-Test'] } } };
settings.oai_settings = { ...settings.oai_settings, ...preset,
  preset_settings_openai: 'Hemini-Test', chat_completion_source: 'openai', openai_model: 'gpt-4o-mini',
  stream_openai: false, openai_max_context: 64000, openai_max_tokens: 4096 };
fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify(settings));
fs.writeFileSync(path.join(data, 'OpenAI Settings/Hemini-Test.json'), JSON.stringify(preset));
import { testID, revised, panel, delta, cardPNG, charx, card, quick, pic, theme, people, template, sampler } from './workshop-examples.mjs';
const mobile=process.env.HEMINI_TEST_WIDTH==='mobile', platform=process.env.HEMINI_WEBKIT==='1'?'webkit':'chromium';
const server=process.env.WORKSHOP_SERVER || 'http://127.0.0.1:18785';
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(server));
const target=path.resolve(root,'../验证',platform+(mobile?'-mobile':'-desktop'));
fs.mkdirSync(target,{recursive:true});
const browser=await (platform==='webkit'?webkit:chromium).launch({headless:true,...(platform==='chromium'&&process.env.HEMINI_CHROME?{channel:'chrome'}:{})});
const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1480,height:910},...(mobile?{hasTouch:true,isMobile:true}:{}),reducedMotion:'reduce',serviceWorkers:'block'});
page.setDefaultTimeout(10500);
const errors=[],bad=[],messages=[],sent=[];
page.on('pageerror',e=>errors.push(e.message.slice(0,180)));
page.on('console',m=>{if(m.type()==='error'||m.type()==='warning')messages.push(m.text().slice(0,170));});
page.on('response',r=>{if(r.status()>=400)bad.push([r.status(),new URL(r.url()).pathname.slice(0,90)]);});
await page.route('**/*',async route=>{
 const r=route.request(),u=new URL(r.url());
 if (u.origin===server) {
   if (r.method()==='POST'&&u.pathname==='/v1/works') sent.push(r.postDataJSON());
   return route.continue();
 }
 if(u.origin===url){
   if(u.pathname.includes('/backends/chat-completions/generate'))return route.fulfill({json:{choices:[{message:{content:'测试成功'},finish_reason:'stop'}]}});
   return route.continue();
 }
 const libs=new Map([['/npm/jquery/dist/jquery.min.js','jquery-3.5.1.min.js'],['/npm/jquery-ui/dist/jquery-ui.min.js','jquery-ui.min.js'],['/npm/jquery-ui-touch-punch','jquery.ui.touch-punch.min.js']]);
 if(u.hostname==='testingcf.jsdelivr.net'&&libs.has(u.pathname))return route.fulfill({path:path.join(tmp,'public/lib',libs.get(u.pathname)),contentType:'text/javascript'});
 return route.abort();
});
await page.addInitScript(base=>{
 for (let n=1;n<=5;n++)localStorage.setItem('hemini-guide-seen-v'+n,'1');
 for (const k of ['bar-v1','shop-v1','shop-pub-v1'])localStorage.setItem('hemini-guide-'+k,'1');
 localStorage.setItem('hemini-auto-update-v1','0');localStorage.setItem('hemini-theme-offer-v1','1');
 localStorage.setItem('hemini-pack-ask-v1','1.2');localStorage.setItem('hemini-vector-offer','1');localStorage.setItem('hemini-cloud-base',base);
},server);
const pause=ms=>page.waitForTimeout(ms),shot=async n=>{await pause(400);await page.screenshot({path:path.join(target,n+'.png'),animations:'disabled'});};
const S='#hemini-shop-host ',P='#hemini-settings-host ',L=q=>page.locator(S+q),act=(key,scope=S)=>page.locator(scope+'[data-act="'+key+'"]:visible').first();
const click=async(key,scope)=>{await act(key,scope).click();await pause(180);};
const file=async(name,source)=>{const [picker]=await Promise.all([page.waitForEvent('filechooser'),click('load')]);await picker.setFiles({name,mimeType:name.endsWith('.png')?'image/png':'application/json',buffer:Buffer.isBuffer(source)?source:Buffer.from(JSON.stringify(source))});await pause(260);};
const center=async (locator,file)=>{
 await locator.first().evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 await pause(250); await shot(file);
};
const choose=async (name,v)=>{await file(v[0],v[1]);};
const shop=async()=>{
 await page.evaluate(()=>window.__heminiPanelRuntime.openShop());await L('dialog.mall[open]').waitFor();await pause(780);
 if (await L('.confirm-dlg[open] h2').textContent({timeout:120}).catch(()=> '') === '显示成人向作品吗？') await click('no');
};
const write=async()=>{await click('write');await L('form.write').waitFor();await pause(220);};
const fill=async(name)=>{await L('[name=name]').fill(name);await L('[name=desc]').fill('隔离宿主测试的合成作品');await pause(180);};
const keyOf=async id=>page.evaluate(id=>window.SillyTavern.getContext().extensionSettings.hemini_shop?.items?.[id],id);
const newId=async()=>{await L('section.work').waitFor();return (await L('section.work').getAttribute('data-key')).slice(2);};
const local=async name=>{await fill(name);await click('local');await pause(470);return newId();};
const install=async id=>{
 await click('install|'+id);
 if(await act('yes').isVisible())await click('yes');
 await page.waitForFunction(k=>window.SillyTavern.getContext().extensionSettings.hemini_shop.items[k]?.enabled,id);
 await pause(650);
};
const collect=async()=>page.evaluate(async k=>{
 const {promptManager:pm}=await import('/scripts/openai.js'),s=SillyTavern.getContext().chatCompletionSettings;
 const ps=pm.getPromptCollection('normal').collection;
 return {applied:ps.filter(p=>p.identifier===k&&p.content.includes('工坊演示 A')).length,
   second:ps.filter(p=>p.identifier==='ws-sample-note').length, switch:ps.some(p=>p.content?.includes('示例开关')),
   original:s.prompts.find(p=>p.identifier===k)?.content?.includes('工坊演示 A')||false,
   base:!!s.prompts.find(p=>p.identifier===k), bind:pm.serviceSettings===s, overridden:!!Object.hasOwn(pm,'getPromptCollection')};
},testID);
// 走到酒馆实际整理好消息的步骤。生成内容均为合成标识，只带回这些标识的出现次数。
const assembled=()=>page.evaluate(async()=>{
 const {prepareOpenAIMessages}=await import('/scripts/openai.js');
 const [chat]=await prepareOpenAIMessages({name2:'验收员',charDescription:'',charPersonality:'',scenario:'',
  worldInfoBefore:'',worldInfoAfter:'',bias:'',type:'normal',quietPrompt:'',quietImage:'',extensionPrompts:{},
  cyclePrompt:'',systemPromptOverride:'',jailbreakPromptOverride:'',messages:[{role:'user',content:'WORKSHOP_TEST_TURN'}],messageExamples:[]},true);
 const text=JSON.stringify(chat);
 return ['工坊演示 A','工坊演示 B','示例开关','WORKSHOP_TEST_TURN'].map(k=>text.split(k).length-1);
});
const boot=async()=>{
 await page.goto(url,{waitUntil:'domcontentloaded'});
 await page.waitForFunction(()=>window.SillyTavern?.getContext?.()?.characters?.length>0&&document.querySelector('#loader')?.offsetParent==null,null,{timeout:60000});
 await page.evaluate(async()=>{ const st=await import('/script.js'); await st.selectCharacterById(0); });
 if(useHelper) await page.waitForFunction(()=>window.__heminiPanelRuntime?.openShop,null,{timeout:45000}); else await page.addScriptTag({content:preset.extensions.tavern_helper.scripts[0].content});
 await pause(1300);
};
try {
 await boot();
 console.log('已载入副本',platform,mobile,'助手',useHelper);
 await shop(); await shot('01-home'); await write(); await shot('02-write');
 await file('条目对照.json',revised);await L('.ws-rows li').first().waitFor();
 assert.equal(await L('.ws-rows li').count(),3);
 assert.equal(await L('.ws-rows [aria-checked=true]').count(),2);
 await shot('03-patch');
 const addShots=async values=>{
   const [picker]=await Promise.all([page.waitForEvent('filechooser'),click('shot-add')]);
   await picker.setFiles(values.map(k=>path.join(target,k+'.png')));
   await L('[data-caption="0"]').waitFor();
 };
 await addShots(['01-home','02-write','03-patch']);
 await L('[data-caption="0"]').fill('首页预览');
 await L('[data-caption="1"]').fill('投稿表单');
 await L('[data-caption="2"]').fill('条目差异');
 await click('shot-up|2');await click('shot-remove|2');
 await center(L('.pics'),'03-pictures');
 assert.equal(await L('[data-caption="1"]').inputValue(),'条目差异');
 const id=await local('条目对照');await shot('04-detail');
 let downloaded;
 if(!mobile){
   const [download]=await Promise.all([page.waitForEvent('download'),click('export|'+id)]);
   downloaded=fs.readFileSync(await download.path());
   const x=JSON.parse(downloaded);
   assert.equal(x.format,'hemini-local-work-1');
   assert.deepEqual(x.work.shots.map(q=>q.caption),['首页预览','条目差异']);
   assert.ok(x.work.shots.every(q=>/^data:image/.test(q.upload)));
   assert.equal(JSON.parse(x.work.sample).entries.length,2);
   assert.ok(!downloaded.includes('VERIFY_NO_TRANSFER')&&!downloaded.includes('must-not-be-submitted'));
 }
 assert.deepEqual(await L('.shots figcaption').allTextContents(),['首页预览','条目差异']);
 await center(L('.shots .reel'),'04-grid');
 await page.waitForFunction(()=>[...document.querySelector('#hemini-shop-host').shadowRoot.querySelectorAll('.shots [data-shot]')].every(q=>q.querySelector('img')));
 assert.ok(await L('.shots .reel').evaluate(el=>[...el.querySelectorAll('.shot')].every(q=>{const r=q.getBoundingClientRect(),i=q.querySelector('img');return Math.abs(r.width/r.height-Math.max(.46,Math.min(2.1,i.naturalWidth/i.naturalHeight)))<.03;})),'截图按原比例显示');
 await click('shot-open|1');await L('.lens').waitFor();await pause(500);
 const big=()=>L('.ln-cell').nth(1).locator('img').evaluate(i=>i.getBoundingClientRect().width), small=await big();
 await page.mouse.click(page.viewportSize().width/2,page.viewportSize().height/2);
 if(mobile){await pause(80);await page.keyboard.press('+');} await pause(420);
 assert.ok(await big()>small*1.4,'大图能放大');await page.keyboard.press('0');await pause(300);
 await page.keyboard.press('ArrowLeft');await pause(500);
 assert.equal(await L('.ln-ft p').textContent(),'首页预览');
 await shot('04-gallery');
 await page.keyboard.press('ArrowRight');await pause(500);assert.equal(await L('.ln-ft p').textContent(),'条目差异');
 await page.keyboard.press('Escape');await pause(400);
 assert.equal(await L('.lens').isVisible(),false);
 assert.equal(await newId(),id);
 await click('edit|'+id);await L('[data-caption="0"]').waitFor();
 assert.equal(await L('[data-caption="1"]').inputValue(),'条目差异');
 await click('shot-remove|0');await local('条目对照');
 assert.equal(await L('.shots figure').count(),1);
 console.log('截图多选、排序、图注、放大、回到详情、重开编辑和移除通过');
 await install(id);
 const inspect=await collect();console.log('条目实际生成检查',inspect);
 assert.equal(inspect.applied,1);assert.equal(inspect.second,1);assert.equal(inspect.original,false);
 if(!mobile)assert.deepEqual(await assembled(),[1,1,0,1]);
 await click('toggle|'+id);assert.equal((await collect()).applied,0);
 if(!mobile)assert.deepEqual(await assembled(),[0,0,0,1]);
 await click('toggle|'+id);assert.equal((await collect()).applied,1);
 // 不靠文件导入，直接编辑原条目。通过界面切换优先级、更新、还原和卸载。
 const current=async()=>page.evaluate(async id=>(await import('/scripts/openai.js')).promptManager.getPromptCollection('normal').collection
    .filter(x=>x.identifier===id).map(x=>x.content.includes('直接修改一')?'one':x.content.includes('直接修改二')?'two':'other'),testID);
 await write();await click('start|patch');await click('studio|take|'+testID);
 await L('textarea[data-wk="entryContent"]').fill('直接修改一');await shot('04-manual');
 const mID=await local('手工条目');await install(mID);
 assert.deepEqual(await current(),['one']);
 await click('edit|'+mID);await L('textarea[data-wk="entryContent"]').fill('直接修改二');
 assert.equal(await local('手工条目'),mID);await install(mID);
 assert.deepEqual(await current(),['two']);
 await click('roll|'+mID);await pause(400);
 assert.deepEqual(await current(),['one']);
 const detail=async k=>{await click('go|own');await click('open|'+k);await pause(220);};
 await detail(id);await click('prefer|'+id);await pause(300);
 assert.equal((await collect()).applied,1);
 await detail(mID);await click('prefer|'+mID);await pause(300);
 assert.deepEqual(await current(),['one']);
 await click('uninstall|'+mID);await pause(300);assert.equal((await collect()).applied,1);
 console.log('原条目直接编辑、两个作品切换优先级、更新、恢复与卸载通过');
 await write();await choose('panel',['写作扩展.json',{format:'hemini-panel-1',title:'写作辅助',tab:'write',
   controls:[{id:'shade',label:'突出输入框',chatCss:'#send_textarea{--work-test-mark:on}'}]}]);
 const more=await local('写作辅助');await install(more);
 await write(); await choose('panel',['场景设置.json',panel]);await shot('05-panel');
 const mod=await local('场景工具');await install(mod);
 assert.equal((await collect()).switch,true);
 if(!mobile)assert.deepEqual(await assembled(),[1,1,1,1]);
 await click('panel');await page.locator(P+'#hm-tabs').waitFor();await pause(680);
 await click('tab|write',P);
 const badge='workSwitch|wk_'+more+'_0_shade';
 await act(badge,P).waitFor();await center(act(badge,P),'06-existing');
 await click(badge,P);
 const inputMark=()=>page.locator('#send_textarea').evaluate(el=>getComputedStyle(el).getPropertyValue('--work-test-mark').trim());
 assert.equal(await inputMark(),'on');await click(badge,P);assert.equal(await inputMark(),'');
 await click('tab|wk_'+mod+'_0',P);await shot('06-tab');
 const headMark=()=>page.locator(P+'#hm-heading').evaluate(el=>getComputedStyle(el).getPropertyValue('--wk-case').trim());
 const mark='workSwitch|wk_'+mod+'_0_read';
 await click(mark,P);assert.equal(await headMark(),'1');await click(mark,P);assert.equal(await headMark(),'');
 console.log('已有分区加开关、新分区、面板样式与酒馆样式分别生效并可撤销');
 const sk='wk_'+mod+'_0_scene';
 await click('workSwitch|'+sk,P);await pause(210);assert.equal((await collect()).switch,false);
 await click('tab|wk_entries',P);await shot('07-entries');
 const firstSwitch=page.locator(P+'[data-act^="workEntry|"]:visible').first();
 await firstSwitch.click();await pause(350);
 if(!mobile)assert.equal((await assembled()).slice(0,2).reduce((a,b)=>a+b,0),1);
 await firstSwitch.click();await pause(350);
 if(!mobile)assert.deepEqual(await assembled(),[1,1,0,1]);
 await click('close',P);await pause(1200);
 await boot();
 assert.equal((await collect()).applied,1);assert.equal((await collect()).switch,false);
 console.log('重载保留修改和开关');
 await page.evaluate(async id=>{
   const {promptManager:p}=await import('/scripts/openai.js'),s=p.serviceSettings;
   s.prompts=s.prompts.filter(q=>q.identifier!==id);
   for(const l of s.prompt_order)l.order=l.order.filter(q=>q.identifier!==id);
 },testID);
 const after=await collect();assert.equal(after.applied,1);assert.equal(after.base,false);
 console.log('原版移除条目后补回且只出现一次');
 if(!mobile){
  assert.deepEqual(await assembled(),[1,1,0,1]);
  console.log('实际酒馆整理消息时，启用、停用、面板开关、基准条目消失均无误');
 }
 await shop();await write();await file('馆员.png',cardPNG);
 await shot('08-card'); const cardId=await local('馆员测试'); await install(cardId);
 const installed=await keyOf(cardId);assert.ok(installed.imports[0].name);
 const count=()=>page.evaluate(()=>SillyTavern.getContext().characters.filter(c=>c.name==='工坊测试馆员').length);
 assert.equal(await count(),1); await click('uninstall|'+cardId);assert.equal(await count(),1);
 console.log('带头像与世界书的 PNG 角色卡导入、保留');
 await write();await file('工坊值班员.charx',charx);await L('.cd img').waitFor();
 assert.ok(/附带图片\s*3 张/.test(await L('.cd').textContent()));
 await shot('08-charx');const xid=await local('角色卡附件测试');await install(xid);
 assert.equal(await page.evaluate(()=>SillyTavern.getContext().characters.some(x=>x.name==='工坊值班员')),true);
 assert.ok(fs.existsSync(path.join(data,'characters/工坊值班员/smile.png')),'导入表情');
 assert.ok(fs.existsSync(path.join(data,'characters/工坊值班员/backgrounds/office.png')),'导入背景');
 console.log('CharX 角色、头像、表情和背景导入通过');
 await write();await file('回复.json',quick);const qrId=await local('常用语测试');await install(qrId);
 assert.equal(await page.evaluate(()=>!!window.quickReplyApi?.getSetByName('工坊·工坊常用语')?.qrList[0]),true);
 console.log('原生快速回复可查');
 await write();await file('主题.json',theme);const skinId=await local('配色测试');await install(skinId);
 const styled=()=>page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--ws-theme-test').trim());
 assert.equal(await styled(),'1');await click('toggle|'+skinId);assert.equal(await styled(),'');
 console.log('主题实时生效与撤销');
 const personaNow=()=>page.evaluate(()=>SillyTavern.getContext().name1);
 const prevPerson=await personaNow();
 await write();await file('人设备份.json',people);await L('select[data-persona]').waitFor({state:'attached'});
 await L('select[data-persona]').evaluate(el=>{el.value='1';el.dispatchEvent(new Event('change',{bubbles:true}));});
 await click('yes');await pause(400);
 const pId=await local('读者人设');await install(pId);
 assert.equal(await personaNow(),prevPerson);
 assert.equal(await page.evaluate(()=>Object.values(SillyTavern.getContext().powerUserSettings.personas).filter(x=>x==='工坊测试玩家').length),1);
 assert.equal(await page.evaluate(()=>Object.values(SillyTavern.getContext().powerUserSettings.personas).includes('来访者')),false);
 console.log('人设备份只导入勾选的身份，当前玩家不变');
 for(const [api,name,sample] of [['sysprompt','模板',template],['textgenerationwebui','采样',sampler]]) {
   const readList=()=>page.evaluate(api=>{
     const pm=SillyTavern.getContext().getPresetManager(api);
     return {current:pm.getSelectedPresetName(),list:pm.getPresetList().preset_names.length};
   },api);
   const was=await readList();
   await write();await file(name+'.json',sample);const wid=await local(name+'测试');await install(wid);
   const next=await readList();assert.equal(next.list,was.list+1);assert.equal(next.current,was.current);
   console.log('新增'+name+'，当前选用项不变');
 }
 await write();await file('新版.json',revised);await fill('本地测试 '+Date.now());await addShots(['02-write','01-home']);
 await L('[data-caption="0"]').fill('投稿界面');
 const [posted]=await Promise.all([page.waitForResponse(r=>r.url()===server+'/v1/works'&&r.request().method()==='POST',{timeout:40000}),click('publish')]);
 assert.equal(posted.status(),201);assert.equal(sent.length,1);
 assert.equal(sent[0].shots?.length,2);assert.ok(sent[0].shots[0].key?.length===40);
 assert.ok(!JSON.stringify(sent).includes('data:image'));
 await L('section.work .shots figure').first().waitFor();
 assert.equal(await L('.shots figcaption').first().textContent(),'投稿界面');
 assert.equal(sent[0].kind,'patch');assert.equal(JSON.parse(sent[0].content).entries.length,2);
 assert.ok(!JSON.stringify(sent).includes('VERIFY_NO_TRANSFER')&&!JSON.stringify(sent).includes('must-not-be-submitted'));
 console.log('本机投稿仅发送所选修改');
 await shot('09-submitted');
 if(!mobile) {
  await write();await file('保存的作品.json',downloaded);
  await L('[data-caption="1"]').waitFor();
  assert.equal(await L('[data-caption="1"]').inputValue(),'条目差异');
  assert.equal(await L('[name=name]').inputValue(),'条目对照');
  const copyId=await local('导出再导入');
  assert.notEqual(id,copyId);
  assert.equal(await L('.shots figure').count(),2);
  console.log('条目和有序图集导出再导入通过');
  await write();
  await file('大草稿.txt',Buffer.from('D'.repeat(1_100_000)));
  await L('[name=sample]').waitFor({state:'attached'});
  await fill('本地大草稿');await addShots(['02-write']);
  await L('[data-caption="0"]').fill('草稿图注');
  await click('go|own');
  await page.waitForFunction(()=>localStorage.getItem('hemini-workshop-draft-v2')==='workshop-indexed-v1');
  await boot();await shop();await write();
  assert.equal(await L('[name=name]').inputValue(),'本地大草稿');
  assert.equal(await L('[name=sample]').evaluate(t=>t.value.length),1_100_000);
  assert.equal(await L('[data-caption="0"]').inputValue(),'草稿图注');
  assert.equal(sent.length,1);
  console.log('大草稿和图片在本地重开后仍可继续编辑');
 }
 assert.equal(errors.length,0);
 console.log('宿主检查通过');
} catch(e) {
 await shot('error').catch(()=>{});
 console.log('运行错误',errors.slice(-5),'网络',bad.slice(-5),'控制台',messages.slice(-6));
 console.log(await L('.hm-toast,.note,.toast,.confirm-dlg[open]').allTextContents().then(a=>a.map(s=>s.slice(0,80))));
 console.log(String(e).slice(0,500),e.stack?.split('\n').find(t=>t.includes('workshop-host.mjs')));process.exitCode=1;
} finally {await browser.close();}
