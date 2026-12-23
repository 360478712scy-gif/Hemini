// 旧版更新器不读取新版更新代码，必须从旧脚本启动并实际执行。全部下载和生成均在隔离酒馆内模拟。
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

export async function testUpgrade({page, data, root, seen, calls, generate, ver}) {
  const state = () => page.evaluate(() => {
    const ctx = SillyTavern.getContext();
    return [window.__heminiPanelRuntime.getUpdater().getState().version,
      ctx.chatCompletionSettings.function_calling,
      ctx.getPresetManager('openai').getCompletionPresetByName('Hemini-1.0.1').function_calling,
      document.querySelector('#openai_function_calling').checked];
  });
  const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
  const file = path.join(data, 'OpenAI Settings/Hemini-1.0.1.json');
  const initial = read(file);
  const from = process.env.HEMINI_UPGRADE_FROM;
  assert.deepEqual(await state(), [from,false,false,false]);
  assert.deepEqual(seen, [], '升级前不应提前查询清单或下载预设');
  const updated = await page.evaluate(async () => {
    const updater = window.__heminiPanelRuntime.getUpdater();
    localStorage.removeItem('hemini-update-meta-v1');
    updater.setAutoUpdate(true);
    const result = await updater.checkSilent();
    return { ok:result.ok, version:result.version };
  });
  assert.deepEqual(updated,{ok:true,version:ver});
  assert.deepEqual(seen,['manifest.json','Hemini-'+ver+'.json']);
  const shouldEnable = ['1.0.1', '1.1.0'].includes(from);
  await page.waitForFunction(([ver,enabled]) => window.__heminiPanelRuntime?.getUpdater()?.getState().version === ver &&
    document.querySelector('#openai_function_calling')?.checked === enabled, [ver,shouldEnable], {timeout:12000});
  const expected=[ver,shouldEnable,shouldEnable,shouldEnable];
  assert.deepEqual(await state(),expected);
  const saved = read(file), target = read(path.join(root,'dist/Hemini-'+ver+'.json'));
  assert.equal(saved.function_calling,shouldEnable);
  const levels = p=>p.prompt_order.map(group=>group.order.filter(q=>q.enabled&&q.identifier.startsWith('hemini_r18_')).map(q=>q.identifier).sort());
  assert.deepEqual(levels(saved),levels(initial));
  assert(levels(target).every(items=>items.length===0));
  assert.equal(saved.temperature,initial.temperature);
  assert.equal(saved.prompts.find(p=>p.identifier==='hemini_pov_dual')?.enabled,false);
  for(const po of saved.prompt_order)
    assert.equal(po.order.find(i=>i.identifier==='hemini_pov_dual')?.enabled,false);
  assert(saved.prompts.some(p=>p.identifier==='hm_custom_upgrade'));
  assert(saved.extensions.tavern_helper.scripts[0].content===target.extensions.tavern_helper.scripts[0].content);
  const waitSave = async () => {
    await page.evaluate(async () => {
      const ctx = SillyTavern.getContext();
      const done = new Promise(r=>ctx.eventSource.once(ctx.eventTypes.SETTINGS_UPDATED,r));
      ctx.saveSettingsDebounced();
      await Promise.race([done,new Promise((_,reject)=>setTimeout(()=>reject(Error('等待酒馆保存超时')),9000))]);
    });
  };
  const reload = async () => {
    await waitSave();
    await page.reload({waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__heminiPanelRuntime?.getProtocol?.() && !document.querySelector('#loader')?.offsetParent);
    await page.waitForLoadState('networkidle');
  };
  await reload();
  assert.deepEqual(await state(),expected);
  if (!shouldEnable) {
    console.log(from, '升级到',ver,'用户手动关闭的函数调用与个人档位在刷新后保持不变。');
    return;
  }
  await page.evaluate(()=>Object.assign(SillyTavern.getContext().chatCompletionSettings, {
    chat_completion_source:'custom',custom_url:'http://127.0.0.1:1',custom_model:'pg-gemini-4-neon',custom_prompt_post_processing:''}));
  const view = await generate('试着打开窗户。',true);
  assert.equal(calls.length,1);
  assert.equal(calls[0].tools?.[0]?.function?.name,'soliumbra_reply');
  assert.equal(view.channel?.path,'tool');
  assert(view.result.received && view.result.bodyPresent);
  await page.evaluate(async()=>{
    const c = SillyTavern.getContext(),pm=c.getPresetManager('openai'), name=pm.getSelectedPresetName();
    const checkbox = document.querySelector('#openai_function_calling');
    checkbox.checked=false;
    checkbox.dispatchEvent(new Event('input',{bubbles:true}));
    const preset=pm.getCompletionPresetByName(name);
    preset.function_calling=false;
    await pm.savePreset(name,preset,{skipUpdate:true});
  });
  await reload();
  assert.deepEqual(await state(),[ver,false,false,false]);
  console.log(from,'升级到',ver,'原地启用、保存、刷新、工具请求与合成正文入楼、手动关闭后不再强开均通过。');
}
