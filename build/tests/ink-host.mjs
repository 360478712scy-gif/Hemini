// HEMINI_DIRECT_TEST=ink node tests/host-fixture.mjs
// 临时酒馆，测试数据仅包含示例提示词。请求直接在本机拦下，不把玩家资料传出去。
import { panelSteps } from './panel-steps.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

export function addInkFixture(settings,data) {
  if (process.env.INK_AUTHOR) { settings.extension_settings.hemini_cloud={terms:1}; return; }
  const it={id:'my-ink-example',name:'环境细节',author:'本地',kind:'patch',version:'1.0.0',at:10,enabled:true};
  const entry=(id,name,content,enabled,panel)=>({id,op:'add',prompt:{identifier:id,name,content},enabled,before:'chatHistory',panel});
  const content=JSON.stringify({format:'hemini-entries-1',entries:[
    entry('test_night','夜景描写','fixture_night',false,{tab:'write',pos:'after.style'}),
    entry('test_plant','植物描写','fixture_plant',true,{tab:'hidden'}),
    entry('test_legacy','旧作品','fixture_legacy',false)
  ]});
  settings.extension_settings.hemini_shop={v:1,items:{[it.id]:it}};
  fs.mkdirSync(path.join(data,'user/files'),{recursive:true});
  fs.writeFileSync(path.join(data,'user/files/hemini-work-'+it.id+'.json'),JSON.stringify({content}));
}
export async function testInk({page,calls,generate,errors}) {
  if (process.env.INK_AUTHOR) return author(page,calls,generate,errors);
  const p=panelSteps(page), screen=process.env.INK_SCREEN || 'desktop';
  if(screen==='narrow') await page.setViewportSize({width:320,height:680});
  const shot=async label=>{
    await page.waitForTimeout(370);
    if(process.env.INK_DIR) await page.screenshot({path:path.join(process.env.INK_DIR,screen+'-'+label+'.png'),scale:'css'});
    const sizes=await p.inside(r=>[...r.querySelectorAll('#hm-detail, .ink-edit, .ink-book, .wk-loc')].map(x=>[x.className,x.clientWidth,x.scrollWidth]));
    for(const [name,w,v] of sizes) assert.ok(v<=w+2,JSON.stringify({name,w,v}));
  };
  const saved=async()=>{
    await page.waitForTimeout(120);
    await page.waitForFunction(()=>{const t=document.getElementById('hemini-settings-host')?.shadowRoot?.getElementById('hm-state')?.textContent;return t&&!t.includes('正在保存');},null,{timeout:22000});
    assert.doesNotMatch(await p.inside(r=>r.getElementById('hm-state').textContent),/失败/);
  };
  const get=()=>page.evaluate(()=>SillyTavern.getContext().extensionSettings.hemini_kits);
  const field=n=>p.card.locator('[data-ink="'+n+'"]');
  const loc=k=>p.card.locator('select[data-place="'+k+'"]');
  const ids=()=>p.inside(r=>[...r.querySelectorAll('#hm-list .item')].map(x=>x.dataset.setting));
  const source='细写光影，保留对白。\n第三行 & <em>保留格式</em>。\nink_sample_original';
  const send=async (tag,hit,night,plant=true)=>{
    await generate('测试'+tag);
    const text=calls.at(-1).messages.map(m=>m.content).join('\n');
    for(const [part,expected] of [['ink_sample_original',hit],['fixture_night',night],['fixture_plant',plant],['fixture_legacy',false]]) {
      assert.equal(text.split(part).length-1,Number(expected),tag+' / '+part);
    }
    console.log(tag,'请求校验通过');
  };
  await page.evaluate(()=>Object.assign(SillyTavern.getContext().chatCompletionSettings,{chat_completion_source:'custom',custom_model:'example',custom_url:'http://127.0.0.1:1',squash_system_messages:false}));
  await p.open('write'); await p.look('style');
  const rows=await ids(); console.log('文风后与页尾',rows[rows.indexOf('style')+1],rows.at(-1));
  assert.ok(rows[rows.indexOf('style')+1].startsWith('wkp_'));assert.equal(rows.filter(x=>x.startsWith('wkp_')).length,2);
  const night=rows[rows.indexOf('style')+1];
  await p.inCard('styleForm|new').click();
  await field('name').fill('窗外的光');await field('text').fill(source);await shot('新建');
  await p.card.locator('.ink-edit button[type=submit]').click(); await saved();
  const style=(await get()).book.active;
  assert.equal(style.text,source);assert.equal(await p.inCard('style|'+style.id).getAttribute('aria-checked'),'true');
  assert.equal(await p.card.locator('.ink-book em').count(),0);
  await shot('文风');
  await p.look('schemes');
  for (const key of ['recommended','hardcore','fast','intimate']) assert.equal(await p.inCard('scheme|'+key).count(),1);
  assert.equal(await p.inCard('scheme|recommended').getAttribute('aria-pressed'),'false');
  await p.inCard('kitForm|new').click();
  await p.card.locator('.kit-form input').fill('傍晚');await p.card.locator('.kit-form button[type=submit]').click();
  await p.card.locator('.kit[data-key]').first().waitFor();
  const kit=(await get()).list[0];assert.equal(kit.state.style.text,source);
  await p.close(); await send('新增文风',true,false);
  await p.open('write'); await p.look('style');
  await p.inCard('styleForm|'+style.id).click(); await field('text').fill('样例改写');
  await p.card.locator('.ink-edit button[type=submit]').click(); await saved();
  await p.inCard('style|style_2_light_novel').click();await saved();
  assert.equal((await get()).book.active,null);
  await p.close(); await send('切换内置文风',false,false);
  await p.open('write');await p.look('schemes');await p.inCard('kit|'+kit.id).and(p.card.locator('.scheme')).click();await saved();
  assert.equal((await get()).book.active.text,source);
  await p.look('style');assert.equal(await p.inCard('style|snapshot').getAttribute('aria-checked'),'true');
  await p.look(night);await shot('位置');
  await loc('on').selectOption('on');
  await loc('tab').selectOption('reader'); await page.waitForTimeout(420);
  await loc('pos').selectOption('before.clock');await page.waitForTimeout(390);
  const moved=await ids();assert.equal(moved[moved.indexOf('clock')-1],night);
  await p.close();await send('恢复方案与移动条目',true,true);
  await p.open('reader');await p.look(night);await loc('tab').selectOption('hidden');await page.waitForTimeout(420);
  await p.room('reader');assert.ok(!(await ids()).includes(night));
  await p.close();await send('隐藏开关仍保留启用',true,true);
  await p.open('wk_entries');
  const manager=night.replace('wkp_','wke_');await p.look(manager);await loc('tab').selectOption('memory');await loc('pos').selectOption('first');
  await p.room('memory');assert.equal((await ids())[0],night);await p.flip('workEntry|'+night);
  await p.close(); await send('条目关闭',true,false);
  assert.deepEqual(errors,[]);console.log('样式和位置、保存方案、请求内容、开关与隐藏通过');
}

async function author(page,calls,generate,errors) {
  const p=panelSteps(page),shop=q=>page.locator('#hemini-shop-host '+q);
  const action=async key=>{await shop('[data-act="'+key+'"]:visible').first().click();await page.waitForTimeout(240);};
  const field=k=>shop('[data-wk="'+k+'"]');
  const screen=process.env.INK_SCREEN||'author';
  const shot=async label=>{
    await page.waitForTimeout(500);
    if(process.env.INK_DIR) await page.screenshot({path:path.join(process.env.INK_DIR,screen+'-'+label+'.png'),scale:'css'});
  };
  // 未安装任何作品时也必须可用。工具和合并系统消息打开时，样例文风也只出现一次。
  await page.evaluate(()=>Object.assign(SillyTavern.getContext().chatCompletionSettings,{
    chat_completion_source:'custom',custom_model:'pg-gemini-4-neon',custom_url:'http://127.0.0.1:1',
    openai_max_tokens:65535,openai_max_context:2000000,squash_system_messages:true
  }));
  await p.open('write');await p.look('style');await p.inCard('styleForm|new').click();
  await p.card.locator('[data-ink=name]').fill('样例文风');
  await p.card.locator('[data-ink=text]').fill('ink_no_install');
  await p.card.locator('.ink-edit button[type=submit]').click();await p.saved();
  await p.close();await generate('测试文风');
  assert.equal(JSON.stringify(calls.at(-1).messages).split('ink_no_install').length,2);
  console.log('未安装作品时，请求中的拓展文风只有一份');
  await page.evaluate(()=>{
    for (const k of ['shop-v1','shop-pub-v1']) localStorage.setItem('hemini-guide-'+k,'1');
    return window.__heminiPanelRuntime.openShop();
  });
  await shop('dialog.mall[open]').waitFor(); await page.waitForTimeout(1100);
  await shop('.confirm-dlg[open]').filter({hasText:'显示成人向作品吗'}).waitFor();
  await action('no');
  try {
    await action('write');await shop('form.write').waitFor();
    await action('start|patch');await action('studio|add');
    await field('entryName').fill('光线描写');await field('entryContent').fill('fixture_lamp');
    await field('entryOn').selectOption('off');await field('entryTab').selectOption('hidden');
    assert.equal(await field('entryPlace').count(),0);
    await field('entryTab').selectOption('reader');await field('entryPlace').selectOption('after.clock');
    await field('entryPlace').scrollIntoViewIfNeeded();await shot('工坊编辑');
    await shop('[name=name]').fill('示例条目');await shop('[name=desc]').fill('本机测试作品');
    await action('local');await shop('section.work').waitFor();
    const id=(await shop('section.work').getAttribute('data-key')).slice(2);assert.ok(id.startsWith('my-'));
    await action('install|'+id);
    if (await shop('[data-act=yes]:visible').count()) await action('yes');
    await page.waitForFunction(k=>window.SillyTavern.getContext().extensionSettings.hemini_shop.items[k]?.enabled,id);
    await page.waitForTimeout(670);
    const entry=await page.evaluate(async id=>{
      const it=SillyTavern.getContext().extensionSettings.hemini_shop.items[id];
      const v=await (await fetch('/user/files/hemini-work-'+id+'.json')).json();
      return JSON.parse(v.content).entries[0];
    },id);
    assert.deepEqual(entry.panel,{tab:'reader',pos:'after.clock'});assert.equal(entry.enabled,false);
    await action('panel');
    await page.locator('#hemini-settings-host #hm-tabs').waitFor();await page.waitForTimeout(950);
    await p.room('reader');
    const order=await p.inside(r=>[...r.querySelectorAll('#hm-list .item')].map(x=>x.dataset.setting));
    const key=order[order.indexOf('clock')+1];
    assert.ok(key.startsWith('wkp_'));assert.equal(await p.on('workEntry|'+key),false);
    await p.look(key);await shot('安装结果');
    assert.deepEqual(errors,[]);console.log('工坊新建 → 选分区、相邻项和默认关闭 → 保存本机 → 安装 → 位置和状态一致');
  } catch(e) {await shot('联调');throw e;}
}
