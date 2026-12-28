// 真实 SillyTavern + 酒馆助手，合成卡不含脚本。HEMINI_CARD_TEST=standard 走非流式助手渲染。
// HEMINI_CARD_TEST=1 node tests/host-fixture.mjs 可单独运行。本机生成端点仍由 host-check 拦截。
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';

const fence = '\x60\x60\x60';
const status = '<maintext>船已经停在岸边了。</maintext>\n<StatusBar>河畔 · 17:00</StatusBar>';
const rule = (name, findRegex, detail) => ({
  scriptName: name, findRegex, placement:[1,2], disabled:false, markdownOnly:true, promptOnly:false,
  trimStrings:[], runOnEdit:true, substituteRegex:0, minDepth:null, maxDepth:null,
  replaceString:['', '', fence, '<!DOCTYPE html>', '<html lang="zh-CN"><head><style>',
    'body{margin:0;font:16px/1.6 sans-serif;color:#21443d}',
    '.jade-mode .status-block{padding:16px 22px;background:#eef6f3;border-left:3px solid #518875}',
    '.jade-mode h3{margin:0 0 4px;font-size:15px;font-weight:600;color:#53736b}',
    '</style></head><body class="jade-mode"><div class="status-block">',
    '<h3>'+name+'</h3><span>'+detail+'</span></div></body></html>', fence, '', ''].join('\n'),
});

export async function testCard({page,generate,calls,errors,respond}) {
  const dir = process.env.HEMINI_SHOTS;
  const row = id => page.locator('#chat > .mes[mesid="'+id+'"]');
  const photos = async name => {
    if (dir) await row(4).locator('.mes_text').screenshot({path:path.join(dir,name+'.png')});
  };
  await page.evaluate(async rules => {
    const c = SillyTavern.getContext(), ch = c.characters[c.characterId];
    ch.data.extensions.regex_scripts = rules.map(r => ({...r,id:crypto.randomUUID()}));
    c.extensionSettings.character_allowed_regex = [ch.avatar];
    const st = await import('/script.js');
    window.cardLog = [];
    for (const k of ['TH_REQUEST_RENDER_MESSAGE','MESSAGE_RECEIVED','CHARACTER_MESSAGE_RENDERED',
      'MESSAGE_UPDATED','MESSAGE_EDITED','GENERATION_STARTED','MESSAGE_SWIPED']) {
      c.eventSource.on(c.eventTypes[k] || k, (id,opts,dryRun) => {
        // 酒馆刷新输入 token 预估也会发 GENERATION_STARTED，第三个参数会标明仅预览。
        if (k==='GENERATION_STARTED' && dryRun===true) return;
        window.cardLog.push([k,id]);
      });
    }
    window.drawCard = id => st.updateMessageBlock(id,c.chat[id]);
    window.seedCard = async (id,text) => {
      c.chat[id].mes = text;
      delete c.chat[id].extra?.display_text;
      window.drawCard(id);
      await c.eventSource.emit('TH_REQUEST_RENDER_MESSAGE',id);
    };
  }, [rule('当前状态',String.raw`<StatusBar>([\s\S]*?)</StatusBar>`,'$1'),
    rule('角色资料','<StatusPlaceHolderImpl/>','角色 A'),rule('天气','<Forecast/>','小雨')]);
  const log = () => page.evaluate(() => window.cardLog.splice(0));
  const body = id => row(id).locator('.mes_text');
  const check = async (id, labels) => {
    const frames = body(id).locator('.TH-render iframe');
    await frames.nth(labels.length-1).waitFor({state:'attached'});
    for (const [i,value] of labels.entries()) {
      const entry = frames.nth(i).contentFrame().locator('.status-block span');
      await entry.waitFor({state:'visible'});
      assert.equal(await entry.textContent(),value);
    }
    assert.equal(await frames.count(),labels.length);
    assert.equal(await body(id).locator('pre:visible').count(),0);
  };
  const display = '河畔 · 17:00';
  const render = 'TH_REQUEST_RENDER_MESSAGE';
  respond(status);
  await generate('看下现在几点。',true);
  await check(4,[display]);
  const first = await log();
  for (const k of ['MESSAGE_RECEIVED','CHARACTER_MESSAGE_RENDERED']) assert.equal(first.filter(([a])=>a===k).length,1);
  const requests = calls.length;
  const initial = await page.evaluate(() => JSON.stringify(SillyTavern.getContext().chat[4]));
  await page.evaluate(() => {
    window.__heminiPanelRuntime.getProtocol().setConfig({ formatRepair:false });
    drawCard(4);
  });
  await page.waitForTimeout(440);
  assert.equal(await body(4).locator('pre:visible').count(),1,'控制组应能复现只重画文字后看见源码');
  await photos('before');
  assert.deepEqual(await log(),[]);
  await page.evaluate(async () => {
    window.__heminiPanelRuntime.getProtocol().setConfig({ formatRepair:true });
    await SillyTavern.getContext().eventSource.emit('TH_REQUEST_RENDER_MESSAGE',4);
  });
  await check(4,[display]);
  await log();
  await page.evaluate(() => { drawCard(4); drawCard(4); });
  await check(4,[display]);
  await photos('after');
  await page.waitForTimeout(360);
  assert.deepEqual(await log(),[[render,4]]);
  assert.equal(await page.evaluate(() => JSON.stringify(SillyTavern.getContext().chat[4])),initial);
  // 两个同时重绘的非末楼，包含开场、旧占位符和另一个自定义前端。
  await page.evaluate(async () => {
    await seedCard(0,'<Forecast/>');
    await seedCard(2,'<StatusPlaceHolderImpl/>\n\n<Forecast/>');
  });
  await check(0,['小雨']);
  await check(2,['角色 A','小雨']);
  await log();
  await page.evaluate(() => { drawCard(0); drawCard(2); });
  await check(0,['小雨']);
  await check(2,['角色 A','小雨']);
  assert.deepEqual((await log()).sort((a,b)=>a[1]-b[1]),[[render,0],[render,2]]);
  // 原生事件跟得上时不重画。普通示例代码、失效的旧楼和权限变更也不触发。
  await page.evaluate(async () => {
    const c = SillyTavern.getContext();
    drawCard(4);
    await c.eventSource.emit(c.eventTypes.CHARACTER_MESSAGE_RENDERED,4);
  });
  await check(4,[display]);
  await page.waitForTimeout(390);
  assert.deepEqual(await log(),[['CHARACTER_MESSAGE_RENDERED',4]]);
  const guards = ['changed-code','changed-swipe','edit','permission','depth','code-example','chat-changed'];
  for (const test of guards) {
    const id = test==='depth' ? 2 : 4;
    const example = test==='code-example' ? status+'\n\n'+fence+'css\n.test {color: teal}\n'+fence : status;
    await page.evaluate(({id,example}) => seedCard(id,example),{id,example});
    await body(id).locator('.TH-render iframe').first().waitFor({state:'attached'});
    await log();
    await page.evaluate(async ({test,id}) => {
      const c = SillyTavern.getContext(), m = c.chat[id], ext = c.extensionSettings;
      const oldChoice=m.swipe_id, oldText=m.mes, allowed=ext.character_allowed_regex, render=ext.tavern_helper.render;
      const backup=render.depth;
      window.undoCardCase=()=>{ m.swipe_id=oldChoice; m.mes=oldText; ext.character_allowed_regex=allowed; render.depth=backup; };
      if (test==='changed-code') m.mes=m.mes.replace('17:00','18:00');
      if (test==='depth') render.depth=1;
      drawCard(id);
      await new Promise(resolve=>setTimeout(resolve,40));
      if (test==='changed-swipe') m.swipe_id=100;
      if (test==='edit') m.mes+='更新';
      if (test==='permission') ext.character_allowed_regex=[];
      if (test==='chat-changed') await c.eventSource.emit(c.eventTypes.CHAT_CHANGED,c.chatId);
    },{test,id});
    await page.waitForTimeout(395);
    assert.deepEqual((await log()).filter(([name])=>name===render),[],test+' 不应发重画事件');
    await page.evaluate(()=>window.undoCardCase());
  }
  // 早期写入器只 addOneMessage，不发收到或已绘制事件。只能重画，不能再触发一轮。
  await log();
  await page.evaluate(async text => {
    const c=SillyTavern.getContext();
    const m={name:c.name2,mes:text,is_user:false,is_system:false,swipe_id:0,swipes:[text],
      send_date:new Date().toISOString(),extra:{api:'custom',model:'pg-gemini-4-neon',reasoning:''}};
    c.chat.push(m);
    c.addOneMessage(m);
  },status);
  await check(5,[display]);
  await page.waitForTimeout(350);
  assert.deepEqual(await log(),[[render,5]]);
  assert.equal(await page.evaluate(()=>SillyTavern.getContext().chat[5].mes),status);
  assert.equal(calls.length,requests);
  assert.deepEqual(errors,[]);
  const results = { first:'正常', single:1, simultaneous:[0,2], multiple:2, extraRequests:calls.length-requests, skipped:guards };
  if (dir) fs.writeFileSync(path.join(dir,'card.json'),JSON.stringify(results,null,2)+'\n');
  console.log('状态栏回归通过',JSON.stringify(results));
}
