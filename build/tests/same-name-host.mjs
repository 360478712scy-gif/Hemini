// 只在 host-fixture 的临时酒馆运行。通过酒馆自身导入同名文件，验证助手与磁盘的真实副本。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

export async function testSameName({page, data, preset, calls, errors}) {
  const name='Hemini-Test';
  const file=path.join(data,'OpenAI Settings',name+'.json');
  const disk=()=>JSON.parse(fs.readFileSync(file,'utf8')).extensions.tavern_helper.scripts[0];
  const base=preset.extensions.tavern_helper.scripts[0].content;
  const incoming=base+'\n// same-name-fixture';
  const changed=structuredClone(preset);
  changed.extensions.tavern_helper.scripts[0].content=incoming;
  const before=calls.length;
  const confirm=page.locator('dialog[open]').filter({hasText:'加载刚导入的 Hemini'});
  const snapshot=()=>page.evaluate(value=>{
    const c=window.SillyTavern.getContext(), pm=c.getPresetManager('openai');
    const matches=script=>script?.content===value ? 'updated' : script?.content===window.__sameNameBase ? 'base' : 'other';
    const from=p=>matches(p?.extensions?.tavern_helper?.scripts?.[0]);
    return {
      name:c.chatCompletionSettings.preset_settings_openai,
      active:from(c.chatCompletionSettings),
      cached:from(pm.getCompletionPresetByName('Hemini-Test')),
      helper:matches(window.TavernHelper.getScriptTrees({type:'preset'})[0]),
      original:window.__sameNameRuntime===window.__heminiPanelRuntime,
      loaded:!!window.__heminiPanelRuntime?.getProtocol?.(),
    };
  },incoming);
  const expect=async (fresh,helper,original)=>{
    const state=await snapshot();
    const expected=fresh?'updated':'base';
    assert.deepEqual(state, {name,active:expected,cached:expected,helper,original,loaded:true});
    assert(disk().content===(fresh?incoming:base),'磁盘文件被助手写回旧版');
  };
  async function overwrite(value) {
    await page.locator('#openai_preset_import_file').setInputFiles({
      name:name+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))
    });
    await page.locator('dialog[open] .popup-button-ok').first().click();
    await page.waitForTimeout(580);
  }
  async function reload() {
    // 酒馆的全局设置用延迟保存。记录磁盘和内存各自在什么时候更新。
    const activeFile=path.join(data,'settings.json');
    const synced=()=>{
      const settings=JSON.parse(fs.readFileSync(activeFile,'utf8'));
      return settings.oai_settings?.extensions?.tavern_helper?.scripts?.[0]?.content===disk().content;
    };
    assert(synced(),'在出现刷新提示之前，活动设置必须已落盘');
    await page.reload({waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.__heminiPanelRuntime?.getProtocol?.() &&
      window.TavernHelper?.getScriptTrees?.({type:'preset'})?.length);
    await page.waitForLoadState('networkidle');
  }
  await page.evaluate(base=>{
    window.__sameNameBase=base;
    window.__sameNameRuntime=window.__heminiPanelRuntime;
  },base);
  await expect(false,'base',true);
  await overwrite(preset);
  assert.equal(await confirm.count(),0,'相同脚本不应额外提示');
  await expect(false,'base',true);
  await overwrite(changed);
  await confirm.waitFor({state:'visible'});
  await confirm.locator('.popup-button-cancel').click();
  await expect(true,'base',true);
  await reload();
  await expect(true,'updated',false);
  // 再次覆盖，使用相反的方向测试接受。比较完整脚本，不靠版本号或文件长度。
  await page.evaluate(base=>{
    window.__sameNameBase=base;
    window.__sameNameRuntime=window.__heminiPanelRuntime;
  },base);
  await overwrite(preset);
  await confirm.locator('.popup-button-ok').click();
  await page.waitForFunction(()=>window.__heminiPanelRuntime!==window.__sameNameRuntime &&
    window.__heminiPanelRuntime?.getProtocol?.() && window.TavernHelper.getScriptTrees({type:'preset'})[0]?.content===window.__sameNameBase);
  await expect(false,'base',false);
  await page.evaluate(async()=>{
    const helper=window.TavernHelper, scripts=helper.getScriptTrees({type:'preset'});
    scripts[0].data={...scripts[0].data,probe:'save-again'};
    await helper.replaceScriptTrees(scripts,{type:'preset'});
  });
  for (let i=0; i<60 && disk().data?.probe!=='save-again'; ++i) await page.waitForTimeout(100);
  assert.equal(disk().data?.probe,'save-again');
  await expect(false,'base',false);
  await reload();
  await page.evaluate(base=>{window.__sameNameBase=base;},base);
  await expect(false,'base',false);
  assert.equal(calls.length,before);
  assert.deepEqual(errors,[]);
  console.log('同名预设覆盖通过。相同文件、拒绝重载、重新打开、接受重载、助手再次保存、刷新后四份脚本一致。');
}
