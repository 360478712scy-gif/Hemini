// 只在 host-fixture 的出厂副本里运行。预览、存储、重载、切换与卸载分别检查。
import assert from 'node:assert/strict';
import path from 'node:path';
import { createHash } from 'node:crypto';

export async function testAppearance({page,calls,errors}) {
  const before = calls.length;
  const bar = v => page.locator('#hemini-settings-host [data-act="'+v+'"]');
  const click = v => bar(v).click();
  const action = v => page.locator('#hemini-guide-host [data-g="'+v+'"]').click();
  const shot = file => page.screenshot({path:path.join(process.env.HEMINI_SHOTS,file+'.png')});
  const style = '#hemini-tavern-appearance';
  const waitLook = async (look,tone)=>{
    await page.waitForFunction(([id,mode,t])=>{
      const node=document.querySelector(id);
      if (mode==='off') return !node;
      return node?.dataset.look===mode && node.dataset.tone===t &&
        getComputedStyle(document.documentElement).getPropertyValue('--tide-scheme').trim()===t;
    },[style,look,tone],{timeout:3500});
    assert.equal(await page.locator(style).count(),look==='off'?0:1);
  };
  const saved = () => page.evaluate(()=>{
    const read = k => localStorage.getItem(k);
    const c = SillyTavern.getContext();
    return {tone:read('hemini-panel-theme-v3'), mode:read('hemini-tavern-appearance-v1'),
      host:JSON.stringify([c.powerUserSettings.theme,c.powerUserSettings.custom_css,
        document.querySelector('#themes')?.value,document.querySelector('#custom-style')?.textContent]),
      signature:JSON.stringify([c.chatCompletionSettings.prompts,c.chatCompletionSettings.prompt_order])};
  }).then(({signature,host,...rest})=>{
    const hash = text=>createHash('sha256').update(text).digest('hex');
    return {...rest,signature:hash(signature),host:hash(host)};
  });
  const current = await saved();
  if (await page.locator('#hemini-guide-host').count()) await action('skip');
  await page.evaluate(()=>window.__heminiPanelRuntime.open());
  await click('tab|reader');
  for (const look of ['off','colors','tide']) {
    await click('tavernLook|'+look);
    for (const tone of ['dark','light']) {
      await click('theme|'+tone); await waitLook(look,tone);
      assert.equal(await bar('theme|'+tone).getAttribute('aria-pressed'),'true');
      assert.equal(await bar('tavernLook|'+look).getAttribute('aria-pressed'),'true');
      assert.equal(await bar('save').isEnabled(),false);
    }
  }
  const baseline=await saved();
  assert.deepEqual(baseline,{...current,tone:'light',mode:'tide'});
  await shot('29-reader');
  await click('tab|wake');
  await click('openGuide');
  await action('tone|dark');await action('look|colors');
  await waitLook('colors','dark');
  await action('preview');
  await page.locator('#hemini-guide-host [data-g="unpreview"]').waitFor();
  await page.waitForTimeout(370);
  assert.equal(await bar('tab|wake').isVisible(),false);
  await shot('30-rewatch');
  await action('unpreview');
  await action('skip');
  await waitLook('tide','light');
  assert.deepEqual(await saved(),baseline);
  assert(await bar('tab|wake').isVisible());
  await click('openGuide'); await action('tone|dark');
  await action('apply');await waitLook('tide','dark');
  await page.locator('#hemini-guide-host [data-step="doors"]').waitFor();
  await action('skip'); await click('close');
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__heminiPanelRuntime?.getProtocol?.());
  await waitLook('tide','dark');
  assert.deepEqual(await saved(),{...baseline,tone:'dark'});
  const hover = await page.evaluate(()=>matchMedia('(hover: hover) and (pointer: fine)').matches);
  if (hover) {
    await page.evaluate(()=>{
      const sample = document.createElement('button');
      sample.id='fixture-tip';sample.textContent='测试';
      sample.title='打开设置';
      sample.style.cssText='position:fixed;bottom:10px;left:10px;z-index:2147483001';
      document.body.append(sample);
    });
    await page.locator('#fixture-tip').hover();
    await page.locator('#hemini-tide-tip.tide-on').waitFor({timeout:2500});
    assert.equal(await page.locator('#hemini-tide-tip').textContent(),'打开设置');
    await page.mouse.move(120,110);
    assert.equal(await page.locator('#fixture-tip').getAttribute('title'),'打开设置');
    await page.locator('#fixture-tip').evaluate(e=>e.remove());
  } else assert.equal(await page.locator('#hemini-tide-tip').count(),0);
  const compare = await page.evaluate(async selector=>{
    const n = document.documentElement, box = document.getElementById('custom-style');
    const tone = () => getComputedStyle(n).getPropertyValue('--tide-scheme').trim();
    const layer = () => document.querySelector(selector);
    const frame = () => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const initial=layer().textContent.length, old=box?.textContent;
    const css=document.createElement('style');
    css.textContent=':root{--tide-ink:#747474;--tide-scheme:light}';
    layer().before(css);
    n.dataset.tideTheme='paper';await frame();
    const withAddon=[tone(),layer().dataset.look,layer().textContent.length<initial];
    delete n.dataset.tideTheme;
    await frame();
    const withoutAddon=layer().textContent.length===initial;
    css.remove();
    let oldTheme;
    if (box) {
      box.textContent=':root{--tide-ink:#828282;--tide-scheme:light}';
      await frame();
      oldTheme=[tone(),layer().dataset.look,layer().textContent.length<initial];
      box.textContent=old;await frame();
    }
    return {withAddon,withoutAddon,oldTheme};
  },style);
  assert.deepEqual(compare.withAddon,['dark','colors',true]);
  assert(compare.withoutAddon);
  if (compare.oldTheme) assert.deepEqual(compare.oldTheme,['dark','colors',true]);
  await waitLook('tide','dark');
  // 由酒馆真实选择器同时切换提示词、顺序及助手脚本。切换时不能丢掉用户写的主题。
  const change = async back => {
    const name = await page.evaluate(back=>{
      const select = document.getElementById('settings_preset_openai');
      const selected = [...select.options].find(o=>!o.disabled && !!o.text.trim() && (o.text==='Hemini-Test')===back);
      if(!selected) throw Error('临时酒馆没有可切换的预设');
      select.value=selected.value;
      select.dispatchEvent(new Event('change',{bubbles:true}));
      return selected.text;
    },back);
    await page.waitForFunction(n=>SillyTavern.getContext().chatCompletionSettings.preset_settings_openai===n,name);
    await page.waitForTimeout(540);
    await waitLook(back?'tide':'off','dark');
  };
  await change(false);
  await change(true);
  assert.deepEqual(await saved(),{...baseline,tone:'dark'});
  await page.evaluate(()=>window.__heminiPanelRuntime.dispose());
  await waitLook('off');
  assert.equal(await page.locator('#hemini-tide-tip,#hemini-tide-tip-style,[data-hemini-tide-title]').count(),0);
  assert.equal(calls.length,before);
  assert.deepEqual(errors,[]);
  console.log('主题检查通过，配色、完整美化、预览回退、重看、刷新、已有主题、切出切回和卸载均正常。');
}
