// 只用于 check.mjs --switch 的临时酒馆。两版的脚本 ID 相同，必须检查实际加载的代码和当前楼层。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const updated = 'Hemini-' + JSON.parse(fs.readFileSync(new URL('../version.json', import.meta.url), 'utf8')).version;
const streaming = process.env.HEMINI_SWITCH_TEST === 'stream';
const noRenderer = process.env.HEMINI_SWITCH_TEST === 'no-renderer';
const target = '#chat .mes.last_mes .mes_text';
const text = '茶香淡了下来。\n<options>\n<option>拿起杯子</option>\n<option>叫她进来</option>\n<option>走到窗边</option>\n</options>';

export function seedSwitch({settings, root, data, preset}) {
  assert(process.env.HEMINI_ST_TMP && data === path.join(process.env.HEMINI_ST_TMP,'data/default-user'));
  const helper = settings.extension_settings.tavern_helper;
  assert(helper?.script,'此用例需要酒馆助手');
  Object.assign(helper.render,{enabled:!noRenderer,allow_streaming:streaming,collapse_code_block:'frontend_only',depth:0});
  for (const names of [settings.extension_settings.preset_allowed_regex.openai,helper.script.enabled.presets,
    helper.script.popuped.presets]) names.push(updated);
  fs.writeFileSync(path.join(data,'OpenAI Settings',updated+'.json'),JSON.stringify(preset));
  const previous = JSON.parse(fs.readFileSync(path.join(root,'previous.json'),'utf8'));
  Object.assign(preset,previous);
  settings.oai_settings.extensions = previous.extensions;
}

export async function testSwitch({page, generate, calls, respond}) {
  const inspect = () => page.evaluate(target => {
    const c = SillyTavern.getContext(), o = c.chatCompletionSettings, el = document.querySelector(target);
    const size = rows=>new TextEncoder().encode(rows?.find(r=>r.scriptName.includes('引导行动选项'))?.replaceString || '').length;
    const old = [...el.querySelectorAll('pre')].filter(x=>x.textContent.includes('hemini-option-mode'));
    return { preset:o.preset_settings_openai,rx:size(o.extensions.regex_scripts),mirror:size(o.extensions.SPreset?.RegexBinding?.regexes),
      tool:window.__heminiPanelRuntime?.getProtocol?.()?.getConfig?.()?.toolBody === true,
      code:old.length, iframe:el.querySelectorAll('iframe').length, panels:el.querySelectorAll('[data-hemini-deck]').length,
      items:el.querySelector('[data-hemini-deck]')?.shadowRoot?.querySelectorAll('.opt').length || 0,
      main:el.innerText.includes('茶香淡了下来'), raw:c.chat.at(-1).mes };
  },target);
  const redraw = async () => page.evaluate(async()=>{
    const c=SillyTavern.getContext(), id=c.chat.length-1;
    c.updateMessageBlock(id,c.chat[id]);
    await c.eventSource.emit(c.eventTypes.MESSAGE_UPDATED,id);
  });
  const deck=page.locator('#chat .mes.last_mes [data-hemini-deck]');
  async function check(label) {
    await deck.waitFor({state:'visible',timeout:6000}).catch(async e=>{
      console.log('可见性排查',await page.locator(target).evaluate(el=>[...el.parentNode.children].map(x=>[
        x.className,x.offsetHeight,x.querySelectorAll('iframe').length,x.querySelectorAll('[data-hemini-deck]').length,
        !!x.querySelector('iframe[srcdoc*="hemini-option-mode"]'),!!x.querySelector('[data-hemini-options]')])));
      throw e;
    });
    const {raw,...view}=await inspect();
    assert.equal(raw,text);
    assert.deepEqual(view,{preset:updated,rx:62,mirror:62,tool:true,code:0,iframe:0,panels:1,items:3,main:true});
    console.log(label,JSON.stringify(view));
  }
  await page.locator('#spreset_inject').waitFor({state:'attached'});
  respond(text);
  await generate('等一等。',true);
  await redraw();
  await page.waitForTimeout(500);
  const {raw,...old}=await inspect();
  assert.equal(raw,text);assert.equal(old.rx,13394);assert.equal(old.mirror,13394);assert.equal(old.code,1);
  console.log('切换前',streaming?'允许流式渲染':noRenderer?'关闭前端渲染':'常规渲染',JSON.stringify(old));
  if (streaming || noRenderer) {
    // 旁边放一个标题相同的正常示例和临时节点，验证没有粗暴清掉代码或重绘整楼。
    await page.locator(target).evaluate(el=>{
      const example=document.createElement('pre'),code=document.createElement('code');
      code.textContent='<title>下一步</title>这是要保留的 HTML 示例';
      example.append(code); el.append(example); window.__unrelatedCode=example;
    });
  }
  await page.evaluate(async name=>{
    const manager=SillyTavern.getContext().getPresetManager('openai');
    const option=[...document.querySelector('#settings_preset_openai').options].find(o=>o.text===name);
    await manager.selectPreset(option.value);
  },updated);
  if (streaming || noRenderer) {
    await check('旧代码无须手动重绘即可恢复');
    assert(await page.evaluate(()=>window.__unrelatedCode.isConnected && window.__unrelatedCode.innerText.includes('这是要保留的 HTML 示例')));
  }
  for(let i=0;i<2;i++){await redraw();await check('重绘 '+(i+1));}
  await page.waitForTimeout(1500);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__heminiPanelRuntime?.getProtocol?.() && !document.querySelector('#loader')?.offsetParent);
  await page.evaluate(async text=>{
    if (SillyTavern.getContext().chat.at(-1)?.mes!==text) await (await import('/script.js')).selectCharacterById(0);
  },text);
  await check('刷新后');
  assert.equal(calls.length,1,'恢复旧选项不能触发额外生成');
  if (streaming) {
    // 同楼另有独立前端时，酒馆助手会显示一份副本。填入选项不能重挂它或多发请求。
    const fence = '\x60'.repeat(3);
    const content = text + '\n\n' + fence + 'html\n<!DOCTYPE html><html><head><title>独立状态</title></head>' +
      '<body><p>独立状态</p></body></html>\n' + fence;
    respond(content);
    await generate('同步状态。',true);
    const copy = page.locator('#chat .mes.last_mes .TH-streaming');
    const frame = copy.locator('iframe');
    await frame.waitFor({state:'attached',timeout:6000}).catch(async err=>{
      console.log('同楼结构',await page.locator('#chat .mes.last_mes .mes_block').evaluate(el=>{
        const p=window.SillyTavern.getContext();
        return {enabled:p.extensionSettings.tavern_helper.render.enabled,stream:p.extensionSettings.tavern_helper.render.allow_streaming,
          rows:[...el.children].map(n=>[n.className,n.offsetHeight,n.querySelectorAll('iframe').length,n.querySelectorAll('pre').length,
            n.querySelectorAll('[data-hemini-deck]').length,n.textContent.includes('独立状态')])};
      }));
      throw err;
    });
    const visible = copy.locator('[data-hemini-deck]');
    await visible.waitFor({state:'visible',timeout:6000});
    assert.equal(await visible.locator('.opt').count(),3);
    await frame.evaluate(el=>{window.__independentPanel=el;});
    await visible.locator('[data-mode="replace"]').click();
    await visible.locator('.opt').first().click();
    assert.equal(await page.locator('#send_textarea').inputValue(),'拿起杯子');
    assert(await frame.evaluate(el=>el===window.__independentPanel && el.isConnected));
    assert.equal((await inspect()).raw,content);
    assert.equal(await deck.count(),1);
    assert.equal(calls.length,2);
    console.log('同楼独立前端保持原节点，唯一可见选项填入成功，未另发请求。');
    await page.locator('#send_textarea').fill('');
    const panel = label => fence + '\n<!DOCTYPE html><html><head><title>'+label+
      '</title></head><body><p>'+label+'</p></body></html>\n'+fence;
    const both=panel('前一页')+'\n\n'+text+'\n\n'+panel('后一页');
    respond(both);await generate('同时查看两页。',true);
    await visible.waitFor({state:'visible',timeout:6000});
    await page.waitForFunction(()=>document.querySelectorAll('#chat .mes.last_mes .TH-streaming iframe').length===2,
      undefined,{timeout:6000});
    const panels=await copy.locator('iframe').evaluateAll(list=>list.map(f=>[f.srcdoc.includes('前一页'),f.srcdoc.includes('后一页')]));
    assert.deepEqual(panels,[[true,false],[false,true]]);
    assert.equal((await inspect()).raw,both);
    assert.equal(await visible.locator('.opt').count(),3);
    assert.equal(calls.length,3);
    console.log('选项前后各有一页无语言标记的独立 HTML，两页顺序与三条选项均保留。');
  }
}
