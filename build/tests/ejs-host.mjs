// HEMINI_EJS_TEST=1 node tests/host-fixture.mjs
// 使用临时酒馆、实际提示词模板扩展与合成世界书，检查发包前的最终结果。
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

export async function testEjs({page, generate, calls, errors, root, logs}) {
  const id = '8c14a9f0-31b2-4e7a-9c11-01a5b7d2e004';
  const old = JSON.parse(fs.readFileSync(path.join(root,'base/Hemini.base.json'),'utf8'))
    .extensions.regex_scripts.find(r=>r.id===id);
  const label = 'Hemini-EJS-Fixture';
  const content = ['<%','{','    const children = [3, 5, 7];',
    '    const hasChildren = children.length > 0;',
    '    if (hasChildren) print("HM_EJS_WI_" + children.reduce((a,b)=>a+b,0));','}','%>'].join('\n');
  const initial = await page.evaluate(async ({label,content,id,old})=>{
    const wi = await import('/scripts/world-info.js');
    const re = await import('/scripts/extensions/regex/engine.js');
    const entry = re.getRegexScripts({allowedOnly:true}).find(r=>r.id===id);
    const book = {entries:{}};
    Object.assign(wi.createWorldInfoEntry(label,book), {constant:true, order:1370, key:[],
      content, position:4, depth:0, role:0, probability:100, vectorized:false, selective:false, disable:false});
    wi.worldInfoCache.set(label,book);
    wi.selected_world_info.push(label);
    const damaged = re.runRegexScript({...old,disabled:false},content);
    let error = '';
    try { new Function(damaged.slice(2,-2)); } catch(e) { error = e.name; }
    return {placements:entry?.placement, disabled:entry?.disabled,
      damagedAt:damaged.split('\n')[2].indexOf('\u2060')+1, error};
  },{label,content,id,old});
  assert.deepEqual(initial,{placements:[1,2],disabled:true,damagedAt:14,error:'SyntaxError'});
  console.log('旧规则在第 14 列插入不可见字符，已复现编译错误。');
  const control = cmd=>page.locator('#hemini-settings-host [data-act="'+cmd+'"]');
  const switchRule = async enabled=>{
    await page.evaluate(()=>window.__heminiPanelRuntime.open());
    await control('tab|tools').click();
    const button = control('regex|'+id);
    assert.equal(await button.getAttribute('aria-label'),'反代文本兼容');
    if (await button.getAttribute('aria-checked')!==String(enabled)) {
      await button.click();
      await control('save').click();
      await page.locator('#hm-foot .tag').filter({hasText:'已同步'}).waitFor();
    }
    assert.equal(await button.getAttribute('aria-checked'),String(enabled));
    await page.evaluate(()=>window.__heminiPanelRuntime.close());
  };
  for (const [i,enabled] of [false,true,true,false].entries()) {
    await switchRule(enabled);
    const before = calls.length;
    const probe = await page.evaluate(async ({id,content})=>{
      const re = await import('/scripts/extensions/regex/engine.js');
      const entry = re.getRegexScripts({allowedOnly:true}).find(r=>r.id===id);
      const process = (t,p)=>re.getRegexedString(t,p,{depth:0,isPrompt:true,isMarkdown:false});
      return {enabled:!entry.disabled,scope:entry.placement,
        changed:process('children',1)!=='children',clean:[1,2,5].every(p=>process(content,p)===content)};
    },{id,content});
    assert.deepEqual(probe,{enabled,scope:[1,2],changed:enabled,clean:true});
    await generate('测试第'+(i+1)+'次。',i%2===1);
    assert.equal(calls.length,before+1);
    const raw = JSON.stringify(calls.at(-1).messages);
    const n = raw.split('HM_EJS_WI_15').length-1;
    const bad = await page.locator('#toast-container .toast-error').filter({hasText:/EJS|initializer/}).count();
    assert(n===1 && !raw.includes('const children') && !raw.includes('const chi\u2060') && !bad,
      JSON.stringify({i,enabled,n,bad,unresolved:raw.includes('HM_EJS_WI_'),logs:logs.filter(l=>/initializer|EJS/.test(l)).length}));
  }
  assert.deepEqual(errors,[]);
  console.log('实际酒馆、酒馆助手、EJS 扩展，文本兼容开关来回切换，4 次模拟生成均只带一份计算结果，未发送模板源码。');
}
