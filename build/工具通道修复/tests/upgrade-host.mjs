// 旧版更新器不读取新版更新代码，必须从旧脚本启动并实际执行。全部下载和生成均在隔离酒馆内模拟。
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

export async function testUpgrade({page, data, root, seen, calls, generate, ver}) {
  const state = () => page.evaluate(() => {
    const ctx = SillyTavern.getContext(), pm = ctx.getPresetManager('openai');
    return [window.__heminiPanelRuntime.getUpdater().getState().version,
      ctx.chatCompletionSettings.function_calling,
      pm.getCompletionPresetByName(pm.getSelectedPresetName()).function_calling,
      document.querySelector('#openai_function_calling').checked];
  });
  const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
  const file = path.join(data, 'OpenAI Settings/Hemini-1.0.1.json');
  const initial = read(file);
  const from = process.env.HEMINI_UPGRADE_FROM;
  assert.deepEqual(await state(), [from,false,false,false]);
  assert.equal(await page.evaluate(() => SillyTavern.getContext().chatCompletionSettings.temp_openai),
    initial.temperature, '升级前酒馆实时温度应和用例中写入的预设温度一致');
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
  // 名字跟着版本走：下拉框、当前设置、磁盘文件三处都换成新名字；正则和酒馆助手记着的“已允许”也跟过去，不弹窗问玩家
  const NEW = 'Hemini-' + ver, fresh = path.join(data, 'OpenAI Settings', NEW + '.json');
  await page.waitForFunction(n => SillyTavern.getContext().chatCompletionSettings.preset_settings_openai === n && document.querySelector('#settings_preset_openai')?.selectedOptions[0]?.textContent === n, NEW, {timeout:45000});
  assert(fs.existsSync(fresh) && fs.existsSync(file), '旧文件要先留着，等新名字确实存住了再删');
  // 名字一换，酒馆助手会把脚本重新加载一次；等它回来
  await page.waitForFunction(() => window.__heminiPanelRuntime?.getProtocol?.(), null, {timeout:12000});
  const held = await page.evaluate(old => { const c = SillyTavern.getContext(), x = c.extensionSettings; return { 正则: x.preset_allowed_regex?.openai ?? null, 脚本: x.tavern_helper?.script?.enabled?.presets ?? null, 旧选项: [...document.querySelectorAll('#settings_preset_openai option')].some(o => o.textContent === old), 弹窗: document.querySelectorAll('dialog[open].popup, .TH-popup').length, 面板: !!document.querySelector('#hemini-quickbar-host, #hemini-nav-panel, #hemini-float-host') || !!window.__heminiPanelRuntime }; }, 'Hemini-1.0.1');
  console.log(from, '改名后', JSON.stringify(held)); assert(!held.旧选项 && held.弹窗 === 0 && held.面板, '改名后还有旧名字或多出弹窗'); for (const k of ['正则', '脚本']) if (held[k]) assert(!held[k].includes('Hemini-1.0.1'), k + '还记着旧名字');
  assert.deepEqual(await state(),expected);
  const saved = read(fresh), target = read(path.join(root,'dist/Hemini-'+ver+'.json'));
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
  // 撤掉的规则：旧面板会把它当成玩家自建的带过来，新面板要自己清掉，开着的也清
  const gone = l => !l.some(r => r.id.endsWith('01a5b7d2e004'));
  const [major, minor, patch] = from.split('.').map(Number);
  const removed = major > 1 || (major === 1 && (minor > 2 || (minor === 2 && patch >= 5)));
  assert.equal(gone(initial.extensions.regex_scripts), removed, '1.2.5 起原版已经移除旧规则，早期版本应带有该规则'); assert(gone(saved.extensions.regex_scripts), '硬盘上的新预设里还有撤掉的规则');
  assert(gone(await page.evaluate(() => SillyTavern.getContext().chatCompletionSettings.extensions.regex_scripts)), '当前设置里还有撤掉的规则');
  for (const rules of [saved.extensions.regex_scripts,await page.evaluate(() => SillyTavern.getContext().chatCompletionSettings.extensions.regex_scripts)]) {
    assert.equal(rules.filter(r=>r.id.endsWith('01a5b7d2e028')).length,1,'升级后重复格式清理必须生效且只有一份');
    // 场记、五栏和重复格式清理都要先于思考与状态栏美化，GAL 行也要赶在美化前处理。
    const expectedOrder = ['029','035','036','028','001','030','031','032','033','034','013'];
    assert.deepEqual(rules.slice(0, expectedOrder.length).map(r => r.id.slice(-3)), expectedOrder, '升级后前置规则的执行顺序不正确');
    const bundled = new Set(target.extensions.regex_scripts.map(r => r.id));
    assert.deepEqual(rules.filter(r => bundled.has(r.id)).map(r => r.id), [...bundled], '升级应完整保留正式包的内置规则和顺序');
    for (const tag of ['029','035','036','030','031','032','033','034']) {
      const rule = rules.find(r => r.id.endsWith('01a5b7d2e' + tag));
      const shipped = target.extensions.regex_scripts.find(r => r.id === rule?.id);
      assert(rule && shipped && rule.markdownOnly && !rule.promptOnly && !rule.disabled, tag + ' 应只处理界面显示');
      assert.equal(rule.findRegex, shipped.findRegex, tag + ' 仍使用旧版匹配规则');
      assert.equal(rule.replaceString, shipped.replaceString, tag + ' 仍使用旧版替换规则');
    }
    const notes = rules.filter(r => r.id.endsWith('01a5b7d2e029'));
    assert.equal(notes.length, 1, '升级后场记显示规则应只有一份');
    assert(!notes[0].disabled && notes[0].markdownOnly && !notes[0].promptOnly, '默认只在显示时隐藏场记');
    assert.deepEqual(notes[0].placement, [2], '仅处理助手回复');
  }
  if (from !== '1.0.1') assert.equal(await page.evaluate(() => window.__heminiPanelRuntime.getProtocol().getConfig().apologyRetry), true, '旧版里开着的拒答自动重试，升级后要保持开着');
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
  // 第二次打开：新名字存住了，旧文件这时才删，下拉框里也没有了
  for (let i = 0; i < 300 && fs.existsSync(file); i++) await page.waitForTimeout(100);
  assert(fs.existsSync(fresh) && !fs.existsSync(file), '第二次打开以后，磁盘上应该只剩新名字的那一份');
  assert(await page.evaluate(() => { const c = SillyTavern.getContext(); return ![...document.querySelectorAll('#settings_preset_openai option')].some(o => o.textContent === 'Hemini-1.0.1') && c.extensionSettings.hemini_renamed === undefined && c.chatCompletionSettings.preset_settings_openai.startsWith('Hemini-1.2'); }), '第二次打开以后还留着旧名字或记录');
  assert.deepEqual(await state(),expected);
  if (!shouldEnable) {
    console.log(from, '升级到',ver,'用户手动关闭的函数调用与个人档位在刷新后保持不变。');
    return;
  }
  await page.evaluate(()=>Object.assign(SillyTavern.getContext().chatCompletionSettings, {
    chat_completion_source:'custom',custom_url:'http://127.0.0.1:1',custom_model:'pg-gemini-4-neon',custom_prompt_post_processing:''}));
  const view = await generate('试着打开窗户。',true);
  assert.equal(calls.length,1);
  assert.equal(calls[0].tools?.[0]?.function?.name,'hemini_reply');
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
