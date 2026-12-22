// 出厂配置下走酒馆自己的导入入口。仅使用 host-fixture 启动的临时酒馆。
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const tmp = process.env.HEMINI_ST_TMP;
assert(tmp && /\/hemini-st\.[\w-]+$/.test(tmp) && fs.existsSync(path.join(tmp,'.hemini-temporary')));
assert.equal(process.env.HEMINI_HELPER,'1','导入测试需要酒馆助手');
const dir = process.env.HEMINI_SHOTS;
if (dir) fs.mkdirSync(dir,{recursive:true});
const read = p=>JSON.parse(fs.readFileSync(p,'utf8'));
const name = 'Hemini-'+read(path.join(root,'version.json')).version;
const source = path.join(root,'dist',name+'.json');
const data = path.join(tmp,'data/default-user');
const dest = path.join(data,'OpenAI Settings',name+'.json');
const origin = 'http://127.0.0.1:'+Number(process.env.HEMINI_ST_PORT);
const settings = read(path.join(tmp,'default/content/settings.json'));
settings.firstRun = false;
settings.main_api = 'openai';
settings.oai_settings = {...settings.oai_settings,chat_completion_source:'openai'};
fs.writeFileSync(path.join(data,'settings.json'),JSON.stringify(settings));
assert(!fs.existsSync(dest));
const { chromium,webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const mobile = process.env.HEMINI_IMPORT_PHONE==='1';
const browser = process.env.HEMINI_WEBKIT==='1' ? await webkit.launch({headless:true}) :
  await chromium.launch({headless:true,channel:process.env.CHROME_CHANNEL || 'chrome'});
try {
  const page = await browser.newPage({serviceWorkers:'block',locale:'zh-CN',
    ...mobile ? {viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2} :
      {viewport:{width:1440,height:900}}});
  page.setDefaultTimeout(12000);
  const errors = [], calls = [];
  page.on('pageerror', e=>errors.push(e.message));
  await page.route('**/*', route=>{
    const u = new URL(route.request().url());
    if (u.origin!==origin) return route.abort();
    if (/\/generate\b/.test(u.pathname)) {
      calls.push(u.pathname);
      return route.abort();
    }
    return route.continue();
  });
  const click = loc=>mobile ? loc.tap() : loc.click();
  const shot = async tag=>{
    if (!dir) return;
    await page.waitForTimeout(350);
    await page.screenshot({path:path.join(dir,tag+'.png')});
  };
  const g = key=>page.locator('#hemini-guide-host [data-g="'+key+'"]');
  const tab = id=>page.locator('#hemini-settings-host [data-act="tab|'+id+'"]');
  await page.addInitScript(()=>localStorage.setItem('hemini-auto-update-v1','0'));
  await page.goto(origin,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.TavernHelper && window.SillyTavern?.getContext?.()?.characters?.length>0 &&
    document.querySelector('#loader')?.offsetParent==null);
  assert(!await page.evaluate(()=>!!window.__heminiPanelRuntime));
  await page.locator('#openai_preset_import_file').setInputFiles(source);
  // 只点这份测试预设的内置正则和酒馆助手提示。
  const regex = page.locator('dialog[open]').filter({hasText:/正则|regex/i}).locator('.popup-button-ok');
  await regex.waitFor();
  await shot('regex');
  await click(regex);
  await page.getByText(/酒馆助手.*嵌入式脚本/).filter({visible:true}).first().waitFor();
  assert((await page.locator('body').innerText()).includes(name));
  const confirm = page.getByText('确认',{exact:true}).filter({visible:true});
  await shot('helper');
  await click(confirm);
  await g('tone|light').waitFor();
  await shot('first');
  assert.equal(await g('look|off').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#hemini-tavern-appearance').count(),0);
  await click(g('tone|light'));
  await click(g('look|tide'));
  await click(g('apply'));
  await g('door|float').waitFor();
  await shot('doors');
  await click(g('door|float'));
  await click(g('next'));
  await page.locator('#hemini-guide-host [data-step="intro"]').waitFor();
  await shot('intro');
  await click(page.locator('#hemini-entry-float button'));
  const step = id=>page.locator('#hemini-guide-host [data-step="'+id+'"]').waitFor();
  await step('preference');
  await shot('opened');
  await click(g('next'));
  await step('enter-style');
  await shot('style');
  assert.equal(await g('next').count(),0);
  await click(tab('style'));
  await step('words');
  await shot('words');
  await click(g('next'));
  await step('quick');
  await shot('quick');
  await click(g('next'));
  await step('finish');
  await shot('finish');
  await click(g('next'));
  assert.equal(await page.locator('#hemini-guide-host').count(),0);
  const help=page.locator('#hemini-settings-host [data-act="pageHelp"]');
  await click(help);
  await step('writing');
  await shot('page-help');
  await click(g('skip'));
  assert(await help.isVisible());
  const state = await page.evaluate(()=>{
    const style = document.getElementById('hemini-tavern-appearance');
    return {preset:SillyTavern.getContext().chatCompletionSettings.preset_settings_openai,
      theme:style?.dataset.tone,look:style?.dataset.look,guide:!!window.__heminiPanelRuntime};
  });
  assert.deepEqual(state,{preset:name,theme:'light',look:'tide',guide:true});
  const script = file=>read(file).extensions.tavern_helper.scripts[0].content;
  assert(script(dest)===script(source),'酒馆保存的脚本与导入文件不同');
  assert.deepEqual(errors,[]);
  assert.deepEqual(calls,[]);
  const report = {...state,originalScript:true,mobile,calls,errors};
  if (dir) fs.writeFileSync(path.join(dir,'import.json'),JSON.stringify(report,null,2));
  console.log('出厂酒馆通过预设导入、两次启用提示、主题选择与首分区操作。',report);
} finally {
  await browser.close();
}
