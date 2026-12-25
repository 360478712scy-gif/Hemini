// HEMINI_EJS_TEST=1 node tests/host-fixture.mjs
// 使用临时酒馆、实际提示词模板扩展与合成世界书，检查发包前的最终结果。
import assert from 'node:assert/strict';

export async function testEjs({page, generate, calls, errors, logs}) {
  const label = 'Hemini-EJS-Fixture';
  const content = ['<%','{','    const children = [3, 5, 7];',
    '    const hasChildren = children.length > 0;',
    '    if (hasChildren) print("HM_EJS_WI_" + children.reduce((a,b)=>a+b,0));','}','%>'].join('\n');
  const initial = await page.evaluate(async ({label,content})=>{
    const wi = await import('/scripts/world-info.js');
    const re = await import('/scripts/extensions/regex/engine.js');
    const book = {entries:{}};
    Object.assign(wi.createWorldInfoEntry(label,book), {constant:true, order:1370, key:[],
      content, position:4, depth:0, role:0, probability:100, vectorized:false, selective:false, disable:false});
    wi.worldInfoCache.set(label,book);
    wi.selected_world_info.push(label);
    const process = (t,p)=>re.getRegexedString(t,p,{depth:0,isPrompt:true,isMarkdown:false});
    return {rule:re.getRegexScripts({allowedOnly:true}).some(r=>r.id.endsWith('01a5b7d2e004')),clean:[1,2,5].every(p=>process(content,p)===content && process('children',p)==='children')};
  },{label,content});
  assert.deepEqual(initial,{rule:false,clean:true});
  for (let i = 0; i < 2; i++) {
    const before = calls.length;
    await generate('测试第'+(i+1)+'次。',i%2===1);
    assert.equal(calls.length,before+1);
    const raw = JSON.stringify(calls.at(-1).messages);
    const n = raw.split('HM_EJS_WI_15').length-1;
    const bad = await page.locator('#toast-container .toast-error').filter({hasText:/EJS|initializer/}).count();
    assert(n===1 && !raw.includes('const children') && !raw.includes('\u2060') && !bad,
      JSON.stringify({i,n,bad,unresolved:raw.includes('HM_EJS_WI_'),logs:logs.filter(l=>/initializer|EJS/.test(l)).length}));
  }
  assert.deepEqual(errors,[]);
  console.log('实际酒馆、酒馆助手、EJS 扩展，2 次模拟生成均只带一份计算结果，未发送模板源码，没有不可见字符。');
}
