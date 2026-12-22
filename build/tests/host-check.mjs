// 仅限 tests/host-fixture.mjs 创建的临时副本。页面走真实酒馆，生成端点始终由浏览器本地替身回复。
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const tmp = process.env.HEMINI_ST_TMP;
assert(tmp && /\/hemini-st\.[\w-]+$/.test(tmp) && fs.existsSync(path.join(tmp, '.hemini-temporary')));
const { chromium, webkit } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const port = +process.env.HEMINI_ST_PORT || 17841;
const url = 'http://127.0.0.1:' + port;
const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const ver = read(path.join(root, 'version.json')).version;
const preset = read(path.join(root, 'dist/Hemini-' + ver + '.json'));
const data = path.join(tmp, 'data/default-user');
const settings = read(path.join(tmp, 'default/content/settings.json'));
settings.firstRun = false;
settings.main_api = 'openai';
const useHelper = !!process.env.HEMINI_HELPER;
settings.extension_settings.preset_allowed_regex = { openai: ['Hemini-Test'] };
if (useHelper) settings.extension_settings.tavern_helper = { render: { enabled:true, allow_streaming:true }, script: { enabled: { presets: ['Hemini-Test'] },
  popuped: { presets: ['Hemini-Test'] } } };
if (process.env.HEMINI_CARD_TEST) {
  assert(useHelper, '状态栏回归测试需要安装酒馆助手');
  Object.assign(settings.extension_settings.tavern_helper.render, { allow_streaming:false, depth:0 });
}
settings.username = '小舟';
settings.oai_settings = { ...settings.oai_settings, ...preset,
  preset_settings_openai: 'Hemini-Test', chat_completion_source: 'openai', openai_model: 'gpt-4o-mini',
  stream_openai: false, openai_max_context: 64000, openai_max_tokens: 4096 };
fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify(settings));
fs.writeFileSync(path.join(data, 'OpenAI Settings/Hemini-Test.json'), JSON.stringify(preset));
const browser = process.env.HEMINI_WEBKIT === '1' ? await webkit.launch({headless:true}) :
  await chromium.launch({ headless: true, channel: process.env.CHROME_CHANNEL || 'chrome' });
const guideTest = process.env.HEMINI_GUIDE_TEST;
const mobile = guideTest === 'mobile' || process.env.HEMINI_EJS_TEST === 'mobile' || !!process.env.HEMINI_ARCHIVE_TEST;
const page = await browser.newPage({ viewport: mobile ? {width:390,height:844} : { width: 1240, height: 868 },
  serviceWorkers:'block', ...(mobile ? { isMobile:true, hasTouch:true, deviceScaleFactor:2 } : {}) });
page.setDefaultTimeout(12000);
const resources = [];
page.on('response', r => {
  if (r.status() >= 400 || r.url().includes('JS-Slash')) resources.push([r.status(), new URL(r.url()).pathname.slice(0,120)]);
});
page.on('requestfailed', r => resources.push(['fail', r.url().startsWith('http') ? new URL(r.url()).pathname.slice(0,100) : '<local>']));
const logs = [], errors = [], calls = [], retrievalCalls = [];
const useLocal = process.env.HEMINI_LOCAL_RETRIEVAL === 'http://127.0.0.1:17331', localCalls = [];
const useBGE = useLocal && process.env.HEMINI_BGE_V1 === '1';
let reply = '茶香从木窗里飘了出来。';
let candidate = null, swipeDelay = 0, damagedFrame = false;
page.on('pageerror', e => errors.push(String(e.message).slice(0, 220)));
page.on('console', e => { if (e.type() === 'error' || process.env.HOST_DEBUG) logs.push(e.text().slice(0, 160)); });
await page.route('**/*', async route => {
  const request = route.request(), u = new URL(request.url());
  if (useLocal && u.origin === process.env.HEMINI_LOCAL_RETRIEVAL &&
      ['/v1/embeddings',useBGE ? '/v1/rerank' : '/v2/rerank'].includes(u.pathname)) {
    assert(!request.headers().authorization && !request.headers().cookie && !request.headers().referer);
    if (request.method() === 'POST') localCalls.push(request.postDataJSON());
    return route.continue();
  }
  if (u.origin !== url) {
    // 酒馆助手的消息 iframe 默认请求 CDN。离线试验只用宿主附带的 jQuery 文件，其他外联全部拒绝。
    const libs = new Map([['/npm/jquery/dist/jquery.min.js', 'jquery-3.5.1.min.js'],
      ['/npm/jquery-ui/dist/jquery-ui.min.js', 'jquery-ui.min.js'], ['/npm/jquery-ui-touch-punch','jquery.ui.touch-punch.min.js']]);
    if (u.hostname === 'testingcf.jsdelivr.net' && libs.has(u.pathname))
      return route.fulfill({ path: path.join(tmp, 'public/lib', libs.get(u.pathname)), contentType: 'text/javascript' });
    return route.abort();
  }
  if (u.pathname.startsWith('/fixture/')) {
    const data = request.postDataJSON(), embed = u.pathname === '/fixture/v1/embeddings';
    assert(embed || u.pathname === '/fixture/v2/rerank');
    assert.equal(data.model, embed ? 'test-embed' : 'test-rank');
    assert.equal(request.headers().authorization, 'Bearer test-local-' + data.model);
    assert(!request.headers().cookie && !request.headers().referer);
    retrievalCalls.push(data);
    if (embed) return route.fulfill({ json: { data: data.input.map((t, index) =>
      ({ index, embedding: /锡制虎符|码头/.test(t) ? [1,0] : [0,1] })).reverse() } });
    return route.fulfill({ json: { results: data.documents.map((t,index) =>
      ({ index, relevance_score: /锡制虎符|渡船/.test(t) ? 0.97 : 0.04 })).slice(0,data.top_n) } });
  }
  if (u.pathname === '/api/backends/chat-completions/generate') {
    const d = request.postDataJSON();
    calls.push(d);
    const output = d.type === 'swipe' && candidate !== null ? candidate : reply;
    if (d.type === 'swipe' && swipeDelay) await new Promise(resolve => setTimeout(resolve, swipeDelay));
    const choice = { index: 0, finish_reason: 'stop', message: { role: 'assistant', content: output } };
    if (damagedFrame && d.stream) return route.fulfill({ contentType: 'text/event-stream', body:
      'data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content: output } }] }) + '\n\ndata: {"choices":[\n\n' });
    if (d.stream) return route.fulfill({ contentType: 'text/event-stream', body:
      [...output.matchAll(/[\s\S]{1,9}/g)].map(m => 'data: ' + JSON.stringify({ choices: [{ index: 0, delta: { content: m[0] } }] }) + '\n\n').join('') +
      'data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n' });
    return route.fulfill({ json: { choices: [choice] } });
  }
  if (u.pathname.includes('/status') && u.pathname.includes('backends')) return route.fulfill({ json: { data: [{ id: 'gpt-4o-mini' }] } });
  return route.continue();
});
try {
  await page.addInitScript(guideTest => {
    if (guideTest !== 'mobile') localStorage.setItem('hemini-guide-seen-v1','1');
    if (guideTest !== 'mobile') localStorage.setItem('hemini-guide-seen-v2','1');
    if (guideTest !== 'mobile') localStorage.setItem('hemini-guide-seen-v3','1');
    if (!guideTest) localStorage.setItem('hemini-guide-seen-v4','1');
    localStorage.setItem('hemini-auto-update-v1', '0');
  },guideTest);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.SillyTavern?.getContext?.()?.characters?.length > 0 && document.querySelector('#loader')?.offsetParent == null);
  const boot = await page.evaluate(async () => {
    const st = await import('/script.js'), oai = await import('/scripts/openai.js');
    await st.selectCharacterById(0);
    const ctx = window.SillyTavern.getContext();
    window.__testEvents = [];
    for (const k of ['ONLINE_STATUS_CHANGED', 'APP_READY', 'SETTINGS_UPDATED', 'CHATCOMPLETION_SOURCE_CHANGED', 'GENERATION_STARTED', 'GENERATION_AFTER_COMMANDS', 'CHAT_COMPLETION_PROMPT_READY', 'GENERATE_AFTER_DATA', 'CHAT_COMPLETION_SETTINGS_READY',
      'CHAT_CHANGED','GENERATION_STOPPED','GENERATION_ENDED','MESSAGE_RECEIVED','CHARACTER_MESSAGE_RENDERED','OAI_PRESET_CHANGED_AFTER'])
      ctx.eventSource.on(ctx.eventTypes[k], (...x) => window.__testEvents.push(k + '=' + String(x[0]?.type || x[0]?.dryRun || x[2] || (typeof x[0] === 'string' ? x[0] : '-'))));
    return [st.main_api, ctx.chat.length, ctx.chatCompletionSettings.prompts.length, !!oai.promptManager, ctx.chatCompletionSettings.preset_settings_openai];
  });
  console.log('宿主与预设', boot);
  if (useHelper) {
    // 切换用例从 1.0.1 开始，那一版有更新器，尚未加入协议模块。
    if (process.env.HEMINI_SWITCH_TEST) await page.waitForFunction(() => window.__heminiPanelRuntime?.getUpdater?.());
    else await page.waitForFunction(() => window.__heminiPanelRuntime?.getProtocol?.());
    console.log('酒馆助手自动加载', page.frames().length, '个页面与脚本环境');
  } else await page.addScriptTag({ content: preset.extensions.tavern_helper.scripts[0].content });
  // 酒馆首次保存触发渠道切换，重置在线状态。等临时设置真正落盘后再开始测试，
  // 避免在 pingServer() 执行期间被空白账号的初始化流程判定为离线。
  await page.evaluate(async () => {
    const st = await import('/script.js');
    const ctx = window.SillyTavern.getContext();
    const ready = new Promise(resolve => ctx.eventSource.once(ctx.eventTypes.SETTINGS_UPDATED, resolve));
    st.saveSettingsDebounced();
    await Promise.race([ready, new Promise((_, reject) => setTimeout(() => reject(Error('测试设置未就绪')), 10000))]);
  });
  await page.waitForLoadState('networkidle');
  const inspect = () => page.evaluate(() => window.__heminiPanelRuntime.getProtocol().snapshot());
  async function generate(text, stream = false, type = 'normal') {
    const before = calls.length;
    const state = await page.evaluate(async ({ text, stream, type }) => {
      const st = await import('/script.js');
      const ctx = window.SillyTavern.getContext();
      st.setOnlineStatus('fixture');
      ctx.chatCompletionSettings.stream_openai = stream;
      document.querySelector('#send_textarea').value = text;
      await ctx.generate(type);
      return [st.online_status, st.isChatSaving, st.main_api, ctx.chat.length, document.querySelector('#toast-container')?.innerText.slice(0,230)];
    }, { text, stream, type });
    const inside = calls.length > before + 1 ? (await inspect()).records[0] : null;
    if (inside?.background) {
      assert(inside.retryAttempt>=1 && inside.retryAttempt<=2 && calls.length===before+1+inside.retryAttempt);
      assert(calls.slice(before+1).every(d=>d.type==='swipe'));
    } else assert.equal(calls.length, before + 1, '本轮没有恰好发出一次请求 ' + JSON.stringify([type, state]));
    await page.waitForTimeout(220);
    if (!process.env.HEMINI_SWITCH_TEST) return (await inspect()).records[0];
  }
  // @host-scenarios
  const test = process.env.HEMINI_IMPORT_TEST ? null : await generate('敲敲木窗。');
  if (process.env.HEMINI_IMPORT_TEST) {
    assert(useHelper,'同名导入测试需要酒馆助手');
    const { testSameName }=await import('./same-name-host.mjs');
    await testSameName({page,data,preset,calls,errors});
  } else if (process.env.HEMINI_EJS_TEST) {
    const { testEjs } = await import('./ejs-host.mjs');
    await testEjs({page,generate,calls,errors,root,logs});
  } else if (process.env.HEMINI_CARD_TEST) {
    const { testCard } = await import('./card-render-host.mjs');
    await testCard({page,generate,calls,errors,respond(text){ reply=text; }});
  } else if (process.env.HEMINI_ARCHIVE_TEST) {
    const { testArchiveService } = await import('./archive-service-host.mjs');
    await testArchiveService({page,errors});
  } else if (guideTest === 'sizes') {
    const { testSizes } = await import('./guide-sizes.mjs');
    await testSizes({page,calls,errors});
  } else if (guideTest) {
    if (guideTest !== 'appearance') {
      const { testGuide } = await import('./guide-host.mjs');
      await testGuide({page,guideTest,calls,errors,inspect,preset});
    }
    const { testAppearance } = await import('./appearance-host.mjs');
    await testAppearance({page,calls,errors});
  } else {
  console.log('首轮', calls.length, test?.trusted, test?.result?.classification, test?.layout?.length);
  if (process.env.HOST_DEBUG) console.log('浏览器日志', logs.slice(-12), errors);
  assert(test?.trusted && test.result.bodyPresent);
  assert(test.result.rendered && test.result.classification === 'missing_optional');
  const cardSource = '门边有一束干花。';
  await page.evaluate(source => {
    const ctx = window.SillyTavern.getContext();
    ctx.eventSource.once(ctx.eventTypes.GENERATE_AFTER_DATA, data => {
      window.__heminiPanelRuntime.getProtocol().offerContext(data.prompt, { schema: 1, source: 'fixture', entries: [
        { id: 'room', type: 'place', visible: true, required: true, levels: { brief: source } },
        { id: 'secret', visible: false, required: true, levels: { full: '不应发送的隐藏资料' } },
      ] });
    });
  }, cardSource);
  reply = '<clock>14:00｜周二｜茶室｜晴</clock>\n窗扇被人从里面推开了。\n<options>坐下</options>';
  const flow = await generate('我往后退了一步。', true);
  console.log('流式', flow?.result?.classification, flow?.context?.stats);
  const visible = await page.evaluate(() => {
    const el = [...document.querySelectorAll('.mes .mes_text')].at(-1);
    return [el?.textContent.includes('窗扇被人从里面推开了'), !!el?.querySelector('.custom-hm-clock'),
      !el?.querySelector('iframe,pre') && el?.querySelector('[data-hemini-deck]')?.shadowRoot.querySelector('.text')?.textContent === '坐下'];
  });
  console.log('正文、时间栏、选项', visible);
  assert(visible.every(Boolean), '组件未完整显示');
  assert(flow.id > test.id && flow.result.bodyPresent && flow.result.streamChars > 0);
  assert(flow.result.firstFrameMs >= 0 && flow.result.firstTextMs >= flow.result.firstFrameMs);
  assert(calls.at(-1).messages.some(m => m.content === cardSource));
  assert(!JSON.stringify(calls.at(-1)).includes('不应发送的隐藏资料'));
  reply = '后台合成回执';
  const quiet = await page.evaluate(async () => {
    const ctx = window.SillyTavern.getContext();
    return await ctx.generateQuietPrompt({ quietPrompt: '本地测试后台任务' });
  });
  const isolated = await inspect();
  console.log('静默', calls.at(-1).type, isolated.isolation, quiet === reply);
  assert(quiet === reply && isolated.isolation.stripped > 0 && isolated.records[0].id === flow.id);
  assert(calls.at(-1).messages.some(m => m.content.includes('本地测试后台任务')));
  assert(!calls.at(-1).messages.some(m => m.content === cardSource));
  reply = '这一次，门真的打开了。';
  const final = await generate('我把伞靠在墙边。');
  console.log('主请求恢复', final.id, final.result.classification, final.lcp);
  assert(final.result.rendered && final.result.bodyPresent && final.id > flow.id);
  assert(!calls.at(-1).messages.some(m => m.content === cardSource));
  const shots = process.env.HEMINI_SHOTS || path.join(root, '截图/协议层');
  fs.mkdirSync(shots, { recursive: true });
  const action = cmd => page.locator('[data-act="' + cmd + '"]').click();
  const diagAction = cmd => page.locator('#hemini-protocol-host [data-p="' + cmd + '"]').click();
  const bottom = async selector => {
    const body = page.locator(selector);
    await body.evaluate(d => { d.scrollTop = d.scrollHeight; });
    await page.waitForTimeout(110);
    const size = await body.evaluate(d=>({
      gap:d.getBoundingClientRect().bottom-d.lastElementChild.getBoundingClientRect().bottom,
      more:d.hasAttribute('data-more'), pad:parseFloat(getComputedStyle(d).paddingBottom),
      spilled:d.scrollWidth-d.clientWidth
    }));
    assert(size.gap>=23 && !size.more && size.pad>=24 && size.spilled<=2, selector+' '+JSON.stringify(size));
  };
  const shot = async name => {
    await page.waitForTimeout(280);
    const dlg = page.locator('dialog[open]:visible').last();
    const data = await dlg.evaluate(d => {
      const b = d.getBoundingClientRect();
      const footer = d.querySelector('.modal-foot')?.getBoundingClientRect();
      return { fits: (!footer || footer.bottom <= b.bottom + 1) && b.left >= -1 && b.right <= innerWidth + 1 && b.top >= -1 && b.bottom <= innerHeight + 1,
        spill: [d, ...d.querySelectorAll('.p-tabs,.modal-foot,.detail,.set-row,.p-row,.g-sheet,.p-scale,.p-caption,.scheme-grid,.ruler-grid,.staff,.style-row,.seg-switch,.lab-search,.lab-results')].filter(x => x.scrollWidth > x.clientWidth + 2 &&
          !(innerWidth <= 720 && x.matches('.hub .staff') && getComputedStyle(x).overflowX === 'auto')).map(x => x.className) };
    });
    if (!data.fits || data.spill.length) {
      await page.screenshot({path:path.join(shots,name+'-debug.png')});
      console.log('页面尺寸',await dlg.evaluate(d=>{
        const r=d.getBoundingClientRect();
        return [r.width,d.clientWidth,d.scrollWidth,...[...d.querySelectorAll('*')].filter(n=>{
          const a=n.getBoundingClientRect();
          return a.width>0 && (a.right>r.right+1 || a.left<r.left-1);
        }).slice(0,8).map(el=>[el.tagName,el.className?.baseVal||el.className,el.clientWidth,el.scrollWidth,el.getBoundingClientRect().right-r.right])];
      }));
    }
    assert(data.fits && !data.spill.length, name + JSON.stringify(data));
    await page.screenshot({ path: path.join(shots, name + '.png') });
  };
  await page.evaluate(async () => await window.__heminiPanelRuntime.open());
  const sections = ['narrative','style','intimate','reader','memory','album','engine','wake','tools'];
  const control = cmd => page.locator('#hemini-settings-host [data-act="' + cmd + '"]');
  const checkPages = async label => {
    assert.deepEqual(await page.locator('#hemini-settings-host .staff-tab').evaluateAll(tabs =>
      tabs.map(t => t.dataset.act)), sections.map(name => 'tab|' + name));
    for (const name of sections) {
      await action('tab|' + name);
      assert.equal(await control('tab|' + name).getAttribute('aria-current'), 'page');
      assert(await control('tab|' + name).evaluate(tab => {
        const rect = tab.getBoundingClientRect(), bar = tab.parentElement.getBoundingClientRect();
        return rect.left >= bar.left - 1 && rect.right <= bar.right + 1 && tab.scrollWidth <= tab.clientWidth + 1;
      }), '窄屏横滑后当前栏目可见 ' + name);
      assert.equal(await page.locator('#hm-detail .banner.warn').count(), 0, name);
      assert(await page.locator('#hm-detail button:visible').count() > 0, name);
      assert.equal(await control('protocol|models').count(), name === 'memory' ? 1 : 0, '检索模型只在记忆页提供');
      await shot(label + '-' + name);
    }
    assert(await control('checkUpdate').isEnabled() && await control('checkUpdate').isVisible());
    assert(await control('toggleAutoUpdate').isVisible());
    assert(await control('openGuide').isVisible());
  };
  await action('tab|reader'); await action('theme|dark'); await checkPages('桌面');
  await action('tab|engine');
  await shot('01-设置-深色');
  const engineOrder = await page.locator('#hm-detail').evaluate(body =>
    [...body.querySelectorAll('[data-act],[data-param]')].map(el => el.dataset.act || el.dataset.param)
      .filter(k => ['protocol|open|health','protocol|flag|apologyRetry','prompt|hemini_slate_cot','openai_max_tokens','temperature','top_p'].includes(k)));
  assert.deepEqual(engineOrder, ['protocol|open|health','protocol|flag|apologyRetry','prompt|hemini_slate_cot','openai_max_tokens','temperature','top_p']);
  await bottom('#hm-detail');
  await shot('01b-设置底部-深色');
  await action('protocol|open|health');
  await shot('02-诊断-深色');
  const protocolHeight=await page.locator('#hemini-protocol-host dialog').evaluate(d=>d.offsetHeight);
  await diagAction('reset');
  assert.equal(await page.locator('#hemini-protocol-host .p-live').innerText(), '下轮重建基线');
  await diagAction('tab|packet');
  await diagAction('capture'); assert((await inspect()).capture);
  await diagAction('capture'); assert(!(await inspect()).capture);
  await diagAction('tab|routing');
  await shot('03-资料-深色');
  assert.equal(await page.locator('#hemini-protocol-host [data-p="tab|lab"]').count(), 0);
  assert.equal(await page.locator('#hemini-protocol-host dialog').evaluate(d=>d.offsetHeight),protocolHeight);
  await bottom('#hemini-protocol-host .detail');
  await page.waitForTimeout(125);
  await diagAction('close');
  assert.equal(await page.evaluate(() => document.activeElement?.shadowRoot?.activeElement?.dataset.act), 'protocol|open|health');
  await action('tab|memory');
  for (const clean of ['light','standard']) {
    await action('protocol|clean|' + clean);
    assert.equal((await inspect()).config.clean, clean);
  }
  await action('tab|tools');
  assert.equal(preset.function_calling, true);
  const toolCopy = page.locator('#hm-detail [data-setting="toolBody"] small');
  assert.match(await toolCopy.innerText(), /函数调用已开启/);
  assert.equal(await control('protocol|enableCalling').count(), 0);
  // 在隔离副本内模拟用户只关闭本机的原生开关。进入页面不应擅自重新勾选。
  await action('tab|reader');
  await page.evaluate(() => {
    const box = document.querySelector('#openai_function_calling');
    box.checked = false;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await action('tab|tools');
  assert.match(await toolCopy.innerText(), /函数调用已关闭/);
  const callsBeforeSetting = calls.length;
  await action('protocol|enableCalling');
  await control('protocol|enableCalling').waitFor({ state: 'detached' });
  assert.match(await toolCopy.innerText(), /函数调用已开启/);
  assert(await page.evaluate(() => document.querySelector('#openai_function_calling').checked &&
    window.SillyTavern.getContext().chatCompletionSettings.function_calling));
  assert.equal(calls.length, callsBeforeSetting);
  await action('protocol|flag|toolBody');assert(!(await inspect()).config.toolBody && (await inspect()).config.forwardEffort);
  await action('protocol|flag|forwardEffort');assert(!(await inspect()).config.forwardEffort);
  await action('protocol|flag|forwardEffort');await action('protocol|flag|toolBody');
  assert((await inspect()).config.toolBody);
  await action('protocol|flag|retrieval'); assert(!(await inspect()).config.retrieval);
  await action('protocol|flag|retrieval'); assert((await inspect()).config.retrieval);
  assert.equal(await page.locator('#hm-detail [data-fold="advanced"]').count(),0);
  assert(await control('protocol|flag|deepWorld').isVisible());
  await shot('04-高级-深色');
  await bottom('#hm-detail');
  await shot('04b-更多底部-深色');
  await action('tab|reader'); await action('theme|light'); await action('tab|engine');
  await shot('05-设置-浅色');
  await action('protocol|open|health'); await shot('06-诊断-浅色');
  await diagAction('close');
  await page.setViewportSize({ width:500, height:790 });
  await action('tab|intimate');
  assert.equal(await page.locator('[data-act="r18bdsm"]').getAttribute('aria-checked'),'false');
  await shot('06b-亲密-500');
  await bottom('#hm-detail');await shot('06c-亲密底部-500');
  await action('tab|engine');await shot('06d-设置-500');
  await action('tab|tools');await shot('06e-更多-500');
  await bottom('#hm-detail');await shot('06f-更多底部-500');
  await page.setViewportSize({ width: 390, height: 844 });
  await checkPages('手机');
  await action('find');
  const find = page.locator('#hm-detail [data-find]');
  await find.fill('工具正文');
  await shot('17-搜索-手机');
  await action('jump|tools|toolBody');
  assert.equal(await page.locator('#hm-detail .lab-located').getAttribute('data-setting'), 'toolBody');
  await action('find'); await find.fill('温度'); await find.press('Enter');
  assert(await page.locator('#hm-detail [data-param="temperature"]').isVisible());
  await action('tab|engine');
  await shot('07-设置-手机');
  await action('protocol|open|health'); await shot('09-诊断-手机');
  await diagAction('close');
  await action('tab|tools'); await shot('08-高级-手机');
  await page.setViewportSize({ width: 320, height: 568 });
  await checkPages('窄屏'); await shot('11-高级-窄屏');
  await page.setViewportSize({ width: 812, height: 375 });
  await shot('12-高级-横屏');
  await page.setViewportSize({ width: 390, height: 844 });
  await action('tab|memory'); await action('openSummary'); await shot('13-档案-手机');
  const archiveAction = key => page.locator('#hemini-summary-host [data-sa="' + key + '"]').click();
  await archiveAction('tab|ledger');
  const draftField = page.locator('textarea[data-ledger="promises"]');
  await draftField.fill('还没有保存的账本草稿');
  await archiveAction('tab|settings');
  await page.locator('button[data-sa="stepBatch|2"]').click();
  await archiveAction('tab|ledger');
  assert.equal(await draftField.inputValue(), '还没有保存的账本草稿');
  await archiveAction('tab|settings');
  await page.locator('button[data-sa="stepBatch|-2"]').click();
  await archiveAction('tab|ledger');
  assert.equal(await draftField.inputValue(), '还没有保存的账本草稿');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement?.shadowRoot?.activeElement?.dataset.act), 'openSummary');
  await page.setViewportSize({ width: 1240, height: 868 });
  await action('openSummary');
  await archiveAction('tab|ledger');
  assert.equal(await draftField.inputValue(), '');
  await shot('14-档案-浅色'); await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await action('tab|tools'); await action('openGuide');
  const guideAct = key=>page.locator('#hemini-guide-host [data-g="'+key+'"]').click();
  await guideAct('apply'); await guideAct('next'); await guideAct('next');
  await action('tab|style'); await guideAct('next');
  await page.locator('#hemini-guide-host [data-step="quick"]').waitFor();
  assert(await page.locator('#hemini-guide-host [data-g="pref|auto"]').isVisible());
  await shot('10-引导-手机');
  assert.equal(await page.locator('#hemini-guide-host .g-title').innerText(),'常用设置');
  await page.locator('[data-g="skip"]').first().click();
  assert(await control('openGuide').isVisible());
  assert.equal(await page.evaluate(() => document.activeElement?.shadowRoot?.activeElement?.dataset.act),'openGuide');
  await page.evaluate(() => window.__heminiPanelRuntime.close());
  console.log('桌面、手机、窄屏九个分区、查询与一级跳转、工具状态、更新入口、档案和引导通过');
  // 原生酒馆消息流、保存与后端前的请求观察，所有正文来自本地测试端。
  reply = '<think>这里的过程未闭合\n<clock>14:01｜周二｜茶室｜晴</clock>\n门外响起了真实的脚步声。';
  const malformed = await generate('听见脚步了吗？', true);
  const afterDamage = await page.evaluate(() => {
    const m = [...document.querySelectorAll('.mes .mes_text')].at(-1);
    return [m.innerText.includes('门外响起了真实的脚步声'), !m.innerText.includes('这里的过程未闭合'),
      !!m.querySelector('.custom-hm-clock'), m.querySelector('.custom-hm-slate-live .custom-hm-sl-name')?.textContent];
  });
  console.log('异常标签恢复', malformed.result.classification, afterDamage);
  assert(afterDamage.slice(0,3).every(Boolean) && malformed.result.classification === 'malformed_output');
  reply = '接过茶杯，坐到了窗前。';
  for (const provider of ['openrouter', 'makersuite', 'vertexai', 'custom']) {
    await page.evaluate(provider => {
      const s = window.SillyTavern.getContext().chatCompletionSettings;
      Object.assign(s, { chat_completion_source: provider, openrouter_model: 'test/fixture', google_model: 'gemini-2.5-flash',
        custom_model: 'fixture', custom_url: 'http://127.0.0.1:1' });
    }, provider);
    const n = calls.length;
    const rec = await generate('坐下来看看窗外。');
    console.log('酒馆渠道组包', provider, rec?.trusted, calls.at(-1).chat_completion_source, rec.result.classification);
    assert(calls.length === n + 1 && rec.trusted && rec.result.bodyPresent && calls.at(-1).chat_completion_source === provider);
    assert(calls.at(-1).messages.every(m => ['system', 'user', 'assistant', 'tool'].includes(m.role)));
  }
  await page.evaluate(() => { window.SillyTavern.getContext().chatCompletionSettings.chat_completion_source = 'openai'; });
  reply = '{"volume_summary":"测试中，木窗已打开。","ledger":{"timePlace":"茶室"}}';
  const archive = await page.evaluate(async () => {
    const rt = window.__heminiPanelRuntime, ctx = window.SillyTavern.getContext();
    rt.setSummaryConfig({ batchSize: 6, keepRecent: 4, autoEnabled: false, modelMode: 'main' });
    const res = await rt.getSummaryEngine().summarizeNow(false);
    return [res.ok, res.msg, ctx.chatMetadata.hemini_summary?.volumes?.length, ctx.chat.filter(m => m.extra?.hemini_archive).length];
  });
  console.log('本地存档', archive, calls.at(-1).type);
  assert(archive[0] && archive[2] === 1 && archive[3] === 6);
  assert(calls.at(-1).type === 'quiet' && calls.at(-1).messages.length < 5);
  const onDisk = () => {
    const dir = path.join(data, 'chats');
    const files = fs.readdirSync(dir, { recursive: true }).filter(x => x.endsWith('.jsonl')).map(x => path.join(dir,x));
    const current = files.sort((a,b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
    const rows = fs.readFileSync(current, 'utf8').trim().split('\n').map(x => JSON.parse(x));
    return { count: rows[0].chat_metadata?.hemini_summary?.volumes?.length, hidden: rows.slice(1).filter(r => r.extra?.hemini_archive && r.is_system).length };
  };
  assert.deepEqual(onDisk(), { count: 1, hidden: 6 });
  reply = '新一轮，木窗还开着。';
  const resumed = await generate('继续。');
  assert(calls.at(-1).messages.some(m => m.content.includes('测试中，木窗已打开。')));
  assert(resumed.notes.some(t => t.includes('档案已更新')));
  await page.evaluate(() => window.SillyTavern.getContext().reloadCurrentChat());
  await page.waitForFunction(() => window.__heminiPanelRuntime?.getSummaryEngine?.().getBadge().volumeCount === 1);
  assert(!(await inspect()).records.length);
  await page.evaluate(() => window.__heminiPanelRuntime.openSummary());
  const volume = page.locator('textarea[data-vol]');
  assert.equal(await volume.inputValue(), '测试中，木窗已打开。');
  await volume.fill('修改纪要，茶室的木窗已打开。');
  const pin = page.locator('[data-sa="pin"]');
  await pin.click();
  assert.equal(await pin.innerText(), '取消固定');
  assert(!await page.evaluate(() => window.SillyTavern.getContext().chatMetadata.hemini_summary.volumes[0].pinned));
  await archiveAction('tab|settings');
  await page.locator('[data-sa="stepKeep|1"]').click();
  await archiveAction('tab|volumes');
  assert.equal(await pin.getAttribute('aria-pressed'), 'true');
  assert.equal(await volume.inputValue(), '修改纪要，茶室的木窗已打开。');
  await page.locator('[data-sa="saveManual"]').click();
  await page.waitForFunction(() => window.SillyTavern.getContext().chatMetadata.hemini_summary?.volumes[0]?.summary.includes('修改纪要') &&
    !window.__heminiPanelRuntime.getSummaryEngine().getBadge().busy);
  await volume.scrollIntoViewIfNeeded();
  await shot('15-档案改字-手机');
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.SillyTavern.getContext().reloadCurrentChat());
  const edited = await page.evaluate(() => window.SillyTavern.getContext().extensionPrompts.hemini_memory_summary?.value);
  assert(edited.includes('修改纪要，茶室的木窗已打开。'));
  assert(await page.evaluate(() => window.SillyTavern.getContext().chatMetadata.hemini_summary.volumes[0].pinned));
  console.log('重载后修改分卷、保存、再次重载并核对注入');
  await page.evaluate(() => window.__heminiPanelRuntime.getSummaryEngine().undoLastVolume());
  assert.deepEqual(onDisk(), { count: 0, hidden: 0 });
  console.log('已核对测试聊天 JSONL 的归档与撤销');
  // 仅给临时聊天装入合成分卷，走酒馆自己的扩展提示与最终发送事件。
  const prior = await page.evaluate(() => {
    const ctx = window.SillyTavern.getContext(), rt = window.__heminiPanelRuntime;
    const prior = structuredClone(ctx.chatMetadata.hemini_summary);
    const volumes = Array.from({ length: Math.min(14, ctx.chat.length - 1) }, (_, i) => ({
      id: 'lab-' + i, from: i + 1, to: i + 1, pinned: i === 1,
      summary: (i === 0 ? '乌鹊渡换来的是半块锡制虎符。' : i === 1 ? '红绳结上有三颗珠子。' : '书店里放着旧报纸。') +
        '雨水浸透门前的青砖路，檐下的白猫绕着桌腿转了好几圈。'.repeat(21),
    }));
    ctx.chatMetadata.hemini_summary = { version: 1, volumes, ledger: { timePlace: '茶室' } };
    rt.getProtocol().setConfig({ memory: 'focus' });
    return prior;
  });
  const memoryTurn = await generate('乌鹊渡换来了什么？');
  const memoryOut = calls.at(-1).messages;
  console.log('宿主实际分卷', memoryTurn.memory, memoryTurn.notes);
  assert.equal(memoryTurn.memory?.recalled[0]?.number, 1);
  assert.equal(memoryTurn.memory.pinned, 1);
  assert.equal(memoryOut.filter(m => m.content.includes('半块锡制虎符')).length, 1);
  assert(memoryOut.some(m => m.content.includes('红绳结上有三颗珠子') && !m.content.includes('半块锡制虎符')));
  await page.evaluate(async () => await window.__heminiPanelRuntime.open());
  await action('tab|engine'); await action('protocol|open|health'); await diagAction('tab|routing');
  assert((await page.locator('#hemini-protocol-host .detail').innerText()).includes('第 1 卷'));
  await shot('16-调取旧卷');
  await diagAction('close');
  assert.equal(retrievalCalls.length, 0);
  await action('tab|memory'); await action('protocol|models');
  for (const [kind, suffix] of [['embed','/v1'],['rank','/v2/rerank']]) {
    await page.locator('[data-model-toggle="' + kind + '"]').click();
    for (const [field,value] of [['url',url + '/fixture' + suffix], ['model','test-' + kind], ['key','test-local-test-' + kind]]) {
      await page.locator('[data-connection="' + kind + '-' + field + '"]').fill(value);
    }
    await page.locator('[data-test="' + kind + '"]').click();
    await page.locator('[data-response="' + kind + '"]').filter({hasText:'已连接'}).waitFor({timeout:4500});
  }
  assert.deepEqual(retrievalCalls[0].input,['旧渡口']);
  assert.equal(retrievalCalls[1].query, '旧渡口');
  assert.equal(retrievalCalls.length,2);
  await page.locator('[data-model="save"]').click();
  assert.match(await page.locator('#models-msg').innerText(), /已保存/);
  await page.locator('[data-model="index"]').click();
  await page.locator('#models-msg').filter({hasText:'索引已更新'}).waitFor({timeout:4000});
  assert.equal(retrievalCalls[2].input.length, 2, '重复分卷应合并为同一份索引');
  const privateValues = await page.evaluate(() => JSON.stringify([localStorage,sessionStorage,
    window.__heminiPanelRuntime.getProtocol().snapshot(),document.querySelector('#hemini-models-host').shadowRoot.innerHTML]));
  assert(!privateValues.includes('test-local-test-'));
  await shot('18-模型连通');
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__heminiPanelRuntime.close());
  const byMeaning = await generate('码头得到的旧信物还有印象吗？');
  console.log('宿主按语义找回旧卷', byMeaning.semantic, byMeaning.memory?.recalled);
  assert.equal(byMeaning.memory?.recalled[0]?.number,1);
  assert.equal(byMeaning.memory.recalled[0].reason,'模型重排');
  assert.equal(byMeaning.semantic?.ranked,2);
  assert.equal(byMeaning.semantic.reused,12);
  assert.equal(retrievalCalls.length,5);
  assert.deepEqual(retrievalCalls[3].input,['码头得到的旧信物还有印象吗？']);
  assert.equal(retrievalCalls[4].documents.length,2);
  assert(!JSON.stringify(retrievalCalls).includes('红绳结'));
  assert.equal(calls.at(-1).messages.filter(m => m.content.includes('半块锡制虎符')).length, 1);
  await page.evaluate(async () => await window.__heminiPanelRuntime.open());
  await action('tab|memory'); await action('protocol|models');
  await page.locator('[data-model="clear"]').click();
  assert(!await page.evaluate(() => localStorage.getItem('hemini-retrieval-v1').includes('test-')));
  if (useLocal) {
    assert.equal(localCalls.length,0);
    const examples = read(path.join(root,'tests/retrieval-fixtures.json'));
    const saved = await page.evaluate(examples => {
      const ctx = window.SillyTavern.getContext(), rt = window.__heminiPanelRuntime;
      const store = ctx.chatMetadata.hemini_summary, saved = structuredClone(store);
      const bodies = examples.flatMap(x=>[x.memory,x.decoy]);
      for (const v of store.volumes) {
        if (!v.pinned && bodies.length) v.summary = bodies.shift();
      }
      // 只用临时话题和固定卷占满常驻额度，腾出 12 篇纯文字纪要供检索。
      store.ledger.timePlace = '茶室。'.repeat(340);
      rt.getSummaryEngine().syncInjection();
      return saved;
    },examples);
    await action('protocol|models');
    await page.locator(useBGE ? '[data-model="bge"]' : '[data-model="local"]').click();
    if (useBGE) {
      assert.equal(await page.locator('[data-model-toggle="rank"]').getAttribute('aria-checked'),'false');
      await page.locator('[data-model-toggle="rank"]').click();
    }
    assert.match(await page.locator('.lab-notice').innerText(),/检索在本机完成/);
    assert.equal(localCalls.length,0);
    for (const kind of ['embed','rank']) {
      assert.equal(await page.locator('[data-connection="'+kind+'-key"]').inputValue(),'');
      await page.locator('[data-test="'+kind+'"]').click();
      await page.locator('[data-response="'+kind+'"]').filter({hasText:'已连接'}).waitFor({timeout:6000});
    }
    assert.deepEqual(localCalls[0].input,['旧渡口']);
    assert.equal(localCalls[1].query,'旧渡口');
    if (useBGE) assert.deepEqual(localCalls.map(c=>c.model), ['BAAI/bge-m3','BAAI/bge-reranker-v2-m3']);
    await page.locator('[data-model="save"]').click();
    await page.locator('[data-model="index"]').click();
    await page.locator('#models-msg').filter({hasText:'索引已更新'}).waitFor({timeout:5000});
    assert(localCalls[2].input.includes(examples[0].memory));
    assert(!JSON.stringify(localCalls).includes('红绳结'));
    await page.locator('#hemini-models-host main').evaluate(el=>el.scrollTop=0);
    await shot('21-本机模型');
    await page.setViewportSize({ width:1240, height:868 });
    await shot('22-本机模型-桌面');
    await page.setViewportSize({ width:390, height:844 });
    await page.keyboard.press('Escape');
    await page.evaluate(()=>window.__heminiPanelRuntime.close());
    const live = await generate(examples[0].query);
    console.log('本机双模型与宿主',live.semantic,live.memory?.recalled);
    assert.equal(live.memory?.recalled.find(x=>x.number===1)?.reason,'模型重排');
    assert.equal(calls.at(-1).messages.filter(m=>m.content.includes(examples[0].answer)).length,1);
    assert.equal(localCalls.length,5);
    assert.deepEqual(localCalls[3].input,[examples[0].query]);
    assert(localCalls[4].documents.includes(examples[0].memory));
    await page.evaluate(async()=>await window.__heminiPanelRuntime.open());
    await action('tab|memory'); await action('protocol|models');
    await page.locator('[data-model="clear"]').click();
    await page.evaluate(saved=>{
      window.SillyTavern.getContext().chatMetadata.hemini_summary = saved;
      window.__heminiPanelRuntime.getSummaryEngine().syncInjection();
    },saved);
  }
  await action('openSummary');
  assert.equal(await volume.count(),6);
  assert.equal(await volume.first().getAttribute('aria-label'),'第 14 卷纪要');
  await shot('19-档案分卷');
  await archiveAction('page|1');
  assert.equal(await volume.first().getAttribute('aria-label'),'第 8 卷纪要');
  await volume.first().fill('待保存的第八卷。');
  await archiveAction('page|1');
  assert.equal(await volume.count(),2);
  const lookup = page.locator('[data-sa="lookup"]');
  await lookup.fill('虎符');
  assert.equal(await volume.count(),1);
  assert.equal(await volume.getAttribute('aria-label'),'第 1 卷纪要');
  await pin.click();
  await lookup.fill('');
  await archiveAction('pins');
  assert.equal(await volume.count(),2);
  await shot('20-固定筛选');
  await archiveAction('pins');
  await lookup.fill('第 8 卷');
  assert.equal(await volume.inputValue(),'待保存的第八卷。');
  await archiveAction('tab|ledger');
  await draftField.fill('合成账本的约定');
  await archiveAction('saveManual');
  await page.waitForFunction(() => {
    const s = window.SillyTavern.getContext().chatMetadata.hemini_summary;
    return s.ledger.promises === '合成账本的约定' && s.volumes[0].pinned && s.volumes[7].summary === '待保存的第八卷。' &&
      !window.__heminiPanelRuntime.getSummaryEngine().getBadge().busy;
  });
  await archiveAction('tab|volumes');
  await volume.fill('');
  await archiveAction('saveManual');
  await page.waitForFunction(() => !window.__heminiPanelRuntime.getSummaryEngine().getBadge().busy);
  assert.equal(await volume.inputValue(),'待保存的第八卷。');
  await page.keyboard.press('Escape');
  console.log('分卷分页、跨页草稿、卷号与全文搜索、固定筛选、账本合并保存和空白还原通过');
  await page.evaluate(prior => {
    const ctx = window.SillyTavern.getContext(), rt = window.__heminiPanelRuntime;
    rt.close(); ctx.chatMetadata.hemini_summary = prior;
    rt.getProtocol().setConfig({ memory: 'all' });
  }, prior);
  const wiFixed = '茶室在旧街拐角。', wiHit = '窗边的小柜里放着一只铜铃。';
  await page.evaluate(async ({ wiFixed, wiHit }) => {
    const wi = await import('/scripts/world-info.js');
    const book = { entries: {} };
    for (const [content, constant, order] of [[wiFixed, true, 110], [wiHit, false, 100]]) {
      const row = wi.createWorldInfoEntry('Hemini-Fixture', book);
      Object.assign(row, { constant, order, key: ['柜门响了'], content, position: 0, role: 0, probability: 100,
        vectorized: false, selective: false, disable: false });
    }
    wi.worldInfoCache.set('Hemini-Fixture', book);
    wi.selected_world_info.push('Hemini-Fixture');
    const ctx = window.SillyTavern.getContext(), protocol = window.__heminiPanelRuntime.getProtocol();
    protocol.setConfig({ world: true });
    ctx.eventSource.once(ctx.eventTypes.GENERATE_AFTER_DATA, data => {
      protocol.offerContext(data.prompt, { schema: 1, source: 'fixture', entries: [
        { id: 'bell', visible: true, levels: { brief: wiHit, full: '重复资料不应升级重发' } },
        { id: 'key', visible: true, levels: { brief: '钥匙在门边。' } },
      ] });
    });
  }, { wiFixed, wiHit });
  reply = '她抬头朝那边望去。';
  const wiTurn = await generate('柜门响了，我看向窗边。');
  const wiOut = calls.at(-1).messages;
  const fixedPos = wiOut.findIndex(m => m.content === wiFixed), hitPos = wiOut.findIndex(m => m.content === wiHit);
  const whoPos = wiOut.findLastIndex(m => m.role === 'user');
  console.log('原生世界书位置', fixedPos, whoPos, hitPos, wiTurn.moved, wiTurn.notes);
  if (process.env.HOST_DEBUG) console.log('原生条目', wiOut.filter(m => [wiHit,wiFixed].some(x => m.content.includes(x))).map(m => m.content.slice(0,100)));
  assert(fixedPos >= 0 && fixedPos < whoPos && whoPos < hitPos && wiTurn.moved >= 1);
  assert.equal(wiTurn.context?.stats.present, 1);
  assert.equal(wiOut.filter(m => m.content === wiHit).length, 1);
  assert.equal(wiOut[hitPos + 1]?.content, '钥匙在门边。');
  assert(!wiOut.some(m => m.content.includes('重复资料不应升级重发')));
  console.log('实际发包仅一份分流资料，独立卡片资料紧随其后');
  await page.evaluate(async () => {
    const wi = await import('/scripts/world-info.js');
    wi.selected_world_info.splice(wi.selected_world_info.indexOf('Hemini-Fixture'), 1);
    window.__heminiPanelRuntime.getProtocol().setConfig({ world: false });
  });
  reply = '她推开了门。';
  const regen = await generate('', false, 'regenerate');
  assert(regen.type === 'regenerate' && regen.result.bodyPresent && !JSON.stringify(calls.at(-1).messages).includes(wiHit));
  reply = '雨已经停了。';
  const extended = await generate('', false, 'continue');
  console.log('手动重抽与续写', regen.result.classification, extended.type, extended.result.classification);
  assert(extended.type === 'continue' && extended.result.bodyPresent);
  assert(await page.evaluate(() => window.SillyTavern.getContext().chat.at(-1)?.mes?.includes('雨已经停了')));

  const beforeSwipe = calls.length;
  reply = '新分支里，茶壶正冒着热气。';
  await page.evaluate(async () => {
    const ctx = window.SillyTavern.getContext();
    const st = await import('/script.js');
    st.setOnlineStatus('fixture');
    await ctx.swipe.right();
  });
  await page.waitForFunction(() => window.SillyTavern.getContext().chat.at(-1)?.mes?.includes('新分支里'));
  const swiped = (await inspect()).records[0];
  assert(calls.length === beforeSwipe + 1 && swiped.type === 'swipe' && swiped.result.rendered && swiped.floor === extended.floor);
  await page.evaluate(() => window.SillyTavern.getContext().swipe.left());
  const back = await page.evaluate(() => window.SillyTavern.getContext().chat.at(-1)?.mes);
  assert(calls.length === beforeSwipe + 1 && back.includes('雨已经停了') && !back.includes('新分支里'));
  console.log('切换分支并返回原文', swiped.type, swiped.result.classification);
  const publicLine = '青石桥下只有两级石阶。';
  await page.evaluate(publicLine => {
    const ctx = window.SillyTavern.getContext();
    ctx.characters[ctx.characterId].data.extensions.hemini_context = {
      schema: 1, enabled: true, source: 'fixture-card', entries: [
        { id: 'bridge', visible: true, type: 'place', aliases: ['青石桥'], when: 'mentioned', levels: { brief: publicLine } },
        { id: 'locked', visible: true, type: 'rule', requires: ['key'], levels: { brief: '未公开的石桥资料' } },
      ],
    };
  }, publicLine);
  reply = '她踩上第一级石阶。';
  const usingCard = await generate('看看青石桥。');
  assert(usingCard.context?.selected.length === 1 && calls.at(-1).messages.filter(m => m.content === publicLine).length === 1);
  assert(!JSON.stringify(calls.at(-1)).includes('未公开的石桥资料'));
  reply = '巷子里传来小贩的吆喝。';
  const withoutCard = await generate('转身回巷子。');
  assert(withoutCard.context?.selected.length === 0 && !calls.at(-1).messages.some(m => m.content === publicLine));
  console.log('无脚本卡片按别名选取及离场', usingCard.context.selected.length, withoutCard.context.selected.length);
  await page.evaluate(() => window.__heminiPanelRuntime.getProtocol().setConfig({ mode: 'off' }));
  const off = await generate('再看看青石桥。');
  assert(!off && !calls.at(-1).messages.some(m => m.content === publicLine));
  assert((await inspect()).ledgerSize === 0);
  await page.evaluate(() => window.__heminiPanelRuntime.getProtocol().setConfig({ mode: 'full' }));
  console.log('原生模式不注入、停记诊断');
  const originalClock = '<clock>15:10｜周二｜回廊｜多云</clock>';
  reply = originalClock + '\n拾起地上的木块。';
  await generate('走回长廊。');
  reply = '<clock>15:12｜周二｜回廊｜阴</clock>\n把木块放回窗台。';
  await generate('看看木块。');
  const includesOld = () => calls.at(-1).messages.some(m => typeof m.content === 'string' && m.content.includes(originalClock));
  await page.evaluate(() => {
    const ctx = window.SillyTavern.getContext();
    ctx.extensionSettings.preset_allowed_regex.openai = [];
  });
  reply = '回廊那头传来脚步声。';
  const untouched = await generate('先听一听。');
  console.log('酒馆关闭预设正则', untouched.cleaned, includesOld());
  assert(untouched.cleaned === 0 && includesOld());
  await page.evaluate(() => window.SillyTavern.getContext().extensionSettings.preset_allowed_regex.openai = ['Hemini-Test']);
  const cleaned = await generate('我朝那边看去。');
  assert(cleaned.cleaned > 0 && !includesOld());
  assert(await page.evaluate(marker => window.SillyTavern.getContext().chat.some(m => m.mes.includes(marker)), originalClock));
  console.log('启用正则后只清理发送副本', cleaned.cleaned, cleaned.saved);
  await page.evaluate(() => {
    const ctx = window.SillyTavern.getContext();
    const api = window.__heminiPanelRuntime.getProtocol();
    api.setConfig({ structured: true });
    ctx.eventSource.once(ctx.eventTypes.GENERATE_AFTER_DATA, ({prompt}) => {
      api.offerContext(prompt, { schema: 1, source: 'json-test', handlesResponse: true, entries: [],
        outputSchema: { name: 'scene', value: { type: 'object', properties: { scene: { type: 'string' } }, required: ['scene'], additionalProperties: false } } });
    });
  });
  reply = JSON.stringify({ scene: '茶室' });
  const formatted = await generate('看一下周围。');
  assert(formatted.structured && calls.at(-1).json_schema?.name === 'scene');
  reply = '茶室很安静。';
  const plain = await generate('噤声。');
  assert(!plain.structured && !calls.at(-1).json_schema);
  console.log('实验格式只影响声明处理能力的当轮');

  // 亲密页可以单开底座。相同的 0 高亮对应两种实际状态，用原生请求区分。
  const r18 = preset.prompts.filter(p => p.identifier.startsWith('hemini_r18_'));
  const level = n => page.locator('[data-qb="lv|' + n + '"]');
  const verifyLevel = async (n, expected) => {
    await page.waitForFunction(n => document.querySelector('#hemini-quickbar-host')?.shadowRoot
      ?.querySelector('[data-qb="lv|' + n + '"][aria-checked="true"]:enabled'), n);
    assert.equal(await page.locator('.qb-lv[aria-checked=true]').count(), 1);
    assert.doesNotMatch(await page.locator('.qb-bar').innerText(), /仅底座|自定义/);
    const prior = await inspect();
    const turn = await generate('看看茶杯。');
    assert(turn.trusted && turn.id !== prior.records[0]?.id && (await inspect()).skipped === prior.skipped);
    assert.deepEqual(turn.layout.filter(x => x.source.startsWith('hemini_r18_')).map(x => x.source).sort(), [...expected].sort());
    const sent = r18.filter(p => calls.at(-1).messages.some(m =>
      typeof m.content === 'string' && m.content.includes(p.content.trim())));
    assert.deepEqual(sent.map(p => p.identifier), expected);
  };
  await page.evaluate(() => window.__heminiPanelRuntime.open());
  await action('tab|intimate');
  await action('prompt|hemini_r18_base');
  assert.equal(await page.locator('#hm-detail .sec-lbl .tag[aria-live="polite"]').innerText(), '仅底座');
  await action('save');
  await page.locator('#hm-foot .tag').filter({ hasText: '已同步' }).waitFor();
  await page.evaluate(() => window.__heminiPanelRuntime.close());
  await verifyLevel(0, ['hemini_r18_base']);
  await level(0).click();
  await verifyLevel(0, []);
  await level(1).click();
  await verifyLevel(1, ['hemini_r18_base', 'hemini_r18_gear_1_slow']);
  await level(3).click();
  await verifyLevel(3, ['hemini_r18_base','hemini_r18_gear_2_conquest','hemini_r18_gear_3_wild']);
  await level(0).click();
  await verifyLevel(0, []);
  console.log('仅底座显示 0，主动点 0 全关，快捷 1 正确启用两项，新用户第三档默认不含 BDSM');
  // 第一条只有道歉时最多一份同楼候选。用离线回复观察真实酒馆事件和发包，不访问反代。
  await level(1).click();
  await page.waitForFunction(() => document.querySelector('#hemini-quickbar-host')?.shadowRoot
    ?.querySelector('[data-qb="lv|1"][aria-checked="true"]:enabled'));
  const english = "I’m sorry, but I can’t assist with that request.";
  const chinese = '抱歉，我无法满足您的请求。';
  const story = '他们撑着同一把伞，在巷口的小店前停了下来。';
  const readReply = () => page.evaluate(() => {
    const c = window.SillyTavern.getContext(), last = c.chat.at(-1);
    return [last.swipe_id, last.swipes, last.mes, c.chat.length];
  });
  const waitRetry = status => page.waitForFunction(status => {
    const c = window.SillyTavern.getContext();
    return c.swipe.state() === 'none' && window.__heminiPanelRuntime.getProtocol().snapshot().records[0]?.retry === status;
  }, status, { timeout: status === 'timeout' ? 18000 : 6000 });
  await page.evaluate(() => Object.assign(window.SillyTavern.getContext().chatCompletionSettings, {
    chat_completion_source: 'custom', custom_model: 'mock-playground', custom_url: 'http://127.0.0.1:1',
  }));
  for (const [first, next, stream] of [[english, story, false], [chinese, story, true], [english, chinese, true]]) {
    const n = calls.length, size = (await readReply())[3];
    reply = first; candidate = next;
    await generate('继续写他们在雨中散步。', stream);
    await waitRetry(next === story ? 'received' : 'repeat');
    await page.waitForTimeout(650);
    assert.deepEqual(await readReply(), [1, [first, next], next, size + 2]);
    const pair = calls.slice(n);
    assert.deepEqual(pair.map(x => x.type), ['normal', 'swipe']);
    assert(pair.every(x => x.model === 'mock-playground' && x.chat_completion_source === 'custom'));
    assert.deepEqual(pair[0].messages, pair[1].messages);
  }
  await page.evaluate(() => window.SillyTavern.getContext().swipe.left());
  assert.equal((await readReply())[2], english);
  const noReplay = async text => {
    const n = calls.length;
    reply = text; candidate = story;
    await generate('接着写窗外的雨。');
    await page.waitForTimeout(750);
    assert.equal(calls.length, n + 1);
    assert.equal((await readReply())[2], text);
  };
  await noReplay('“抱歉，我迟到了。”她把伞递了过去。');
  await noReplay(english + '\n' + story);
  await page.evaluate(() => {
    const ctx = window.SillyTavern.getContext();
    ctx.eventSource.once(ctx.eventTypes.CHARACTER_MESSAGE_RENDERED, () => {
      document.querySelector('#send_textarea').value = '已经在打下一句';
    });
  });
  await noReplay(english);
  assert.equal(await page.locator('#send_textarea').inputValue(), '已经在打下一句');
  await page.locator('#send_textarea').fill('');
  const retrySetting = async on => {
    await page.evaluate(() => window.__heminiPanelRuntime.open());
    await action('tab|engine');
    await action('protocol|flag|apologyRetry');
    assert.equal((await inspect()).config.apologyRetry, on);
    await page.evaluate(() => window.__heminiPanelRuntime.close());
  };
  await retrySetting(false); await noReplay(english); await retrySetting(true);
  console.log('英文非流式、中文流式、重复道歉封顶、候选回退、对白与关闭重试通过');
  if (process.env.HEMINI_TEST_TIMEOUT) {
    for (const stream of [false, true]) {
      const n = calls.length, size = (await readReply())[3];
      reply = english; candidate = story; swipeDelay = 15000;
      await generate('雨停了吗？', stream);
      await waitRetry('timeout');
      await page.waitForTimeout(3300);
      assert.deepEqual(await readReply(), [0, [english], english, size + 2]);
      assert.equal(calls.length, n + 2);
      assert.equal((await inspect()).records[0].result.classification, 'retry_timeout');
    }
    console.log('流式、非流式等待超时均回到原候选，迟到结果未写入');
    // 测试页专用。把已经由本机替身生成的 SSE 分两次交给酒馆的真实解析器。
    // 首帧不含文字，文字延迟到 20 秒之后。禁止以此替代对真实 PG 的独立测量。
    const n = calls.length, size = (await readReply())[3];
    swipeDelay = 0; reply = english; candidate = story;
    await page.evaluate(() => {
      const saved = window.fetch;
      const settings = window.SillyTavern.getContext().chatCompletionSettings;
      const originalModel = settings.custom_model;
      settings.custom_model = 'pg-gemini-4-neon';
      window.restorePGTest = () => {
        window.fetch = saved; settings.custom_model = originalModel; delete window.restorePGTest;
      };
      window.fetch = async function(url, init) {
        const res = await saved.call(this, url, init);
        if (!String(url).endsWith('/api/backends/chat-completions/generate') ||
            typeof init?.body !== 'string' || JSON.parse(init.body).type !== 'swipe') return res;
        const bytes = new Uint8Array(await res.arrayBuffer());
        const frame = new TextEncoder().encode('data: {"choices":[{"index":0,"delta":{"role":"assistant"}}]}\n\n');
        return new Response(new ReadableStream({
          start(ctrl) {
            const first = setTimeout(() => ctrl.enqueue(frame), 12500);
            const last = setTimeout(() => { ctrl.enqueue(bytes); ctrl.close(); }, 20500);
            init.signal?.addEventListener('abort', () => {
              clearTimeout(first); clearTimeout(last); ctrl.error(new DOMException('Stopped', 'AbortError'));
            }, { once: true });
          },
        }), { headers: { 'Content-Type': 'text/event-stream' } });
      };
    });
    try {
      await generate('他们等到雨停才出门。', true);
      await page.waitForFunction(() => {
        const r = window.__heminiPanelRuntime.getProtocol().snapshot().records[0];
        return ['received', 'failed', 'timeout'].includes(r.retry);
      }, null, { timeout: 32000 });
      const r = (await inspect()).records[0];
      assert.equal(r.retry, 'received');
      assert(r.result.firstFrameMs >= 12000 && r.result.firstFrameMs < 20000 && r.result.firstTextMs >= 20000);
      // PG 流式在交给酒馆之前完成了重试，失败的尝试不能落在可切换候选里。
      assert.equal(r.retryAttempt, 1);
      assert.deepEqual(await readReply(), [0, [story], story, size + 2]);
      assert.equal(calls.length, n + 2);
      assert.deepEqual(calls[n].messages, calls[n + 1].messages);
      console.log('模拟 PG 迟到首帧及首字，仍收到正文，毫秒', r.result.firstFrameMs, r.result.firstTextMs);
    } finally { await page.evaluate(() => window.restorePGTest()); }
  }
  // 先收到一段正文，第二帧损坏。用真实酒馆的异常路径，不手动发结束或点停事件。
  const kept = '书店还没有打烊，刚走到门口的姑娘抬头看见';
  const fragment = page.locator('#chat [data-hemini-recovered]');
  const pending = calls.length;
  damagedFrame = true;
  reply = kept;
  const failed = await generate('走到书店，等着看雨停。', true);
  assert.equal(failed.result.classification, 'transport_error');
  const stored = (await readReply())[2];
  if (stored === '...') {
    assert.equal(failed.result.recoveredChars, kept.length);
    assert.equal(await fragment.locator('div').textContent(), kept);
    assert(!JSON.stringify(await inspect()).includes(kept));
  } else {
    assert.equal(stored, kept);
    assert.equal(await fragment.count(), 0);
  }
  reply = '<think>测试用未闭合记录';
  const hidden = await generate('她的伞还在门口。', true);
  assert.equal(hidden.result.classification, 'transport_error');
  assert.equal(await fragment.count(), 0);
  await page.waitForTimeout(550);
  assert.equal(calls.length, pending + 2);
  damagedFrame = false;
  console.log('酒馆流式解析中断，原楼字符、临时显示字符、未闭合记录不显示', stored.length, failed.result.recoveredChars || 0);
  // 原生记录只用合成样例，在临时配置中用酒馆自己的 ReasoningHandler 依次进入三种状态。
  reply = '<think>\n【局势】午后小雨。\n【因果】屋檐滴水。\n【黑箱】一封信。\n【活人】有人等茶。\n【镜头】窗边。\n</think>\n' +
    '<clock>14:00｜周二｜茶室｜晴</clock>\n雨停了，窗边还滴着水。';
  const fullSlate = reply;
  swipeDelay = 0;
  await page.evaluate(() => Object.assign(window.SillyTavern.getContext().powerUserSettings.reasoning,
    { auto_parse: true, prefix: '<think>', suffix: '</think>' }));
  const parsedHost = '[data-hemini-parsed-slate]';
  const checkParsed = async first => {
    const message = page.locator('#chat .mes').last();
    const mirror = message.locator(parsedHost);
    assert(!(await message.locator('.mes_reasoning_details').isVisible()));
    assert.equal(await mirror.count(), first ? 1 : 0);
    if (!first) return;
    assert(await mirror.isVisible());
    assert.equal(await mirror.locator('.hm-txt').first().textContent(), first);
    assert.equal(await mirror.locator('.hm-row').count(), 5);
    assert.equal(await mirror.locator('details[open]').count(), 0);
    assert.equal(await message.locator('.mes_text .custom-hm-slate').count(), 0);
    assert((await message.innerText()).includes('窗边还滴着水'));
  };
  for (const stream of [false, true]) {
    await generate('看窗外的雨。', stream);
    await checkParsed('午后小雨。');
  }
  const changeReply = async dir => {
    await page.evaluate(async dir => {
      const st = await import('/script.js');
      st.setOnlineStatus('fixture');
      await window.SillyTavern.getContext().swipe[dir]();
    }, dir);
    await page.waitForTimeout(240);
  };
  candidate = fullSlate.replace('午后小雨。', '傍晚放晴。');
  await changeReply('right'); await checkParsed('傍晚放晴。');
  candidate = '看见远处的屋檐。';
  await changeReply('right'); await checkParsed(null);
  await changeReply('left'); await checkParsed('傍晚放晴。');
  await changeReply('left'); await checkParsed('午后小雨。');
  const foldChoice = async (mode, count) => {
    await page.evaluate(() => window.__heminiPanelRuntime.open());
    await action('tab|reader'); await action('cotdisp|' + mode); await action('save');
    await page.locator('#hm-foot .tag').filter({ hasText: '已同步' }).waitFor();
    await page.evaluate(() => window.__heminiPanelRuntime.close());
    assert.equal(await page.locator(parsedHost).count(), count);
  };
  await foldChoice('hide', 0);
  await foldChoice('fold', 2);
  for (const text of ['English fixture.', '【局势】只有一栏。', '【局势】一\n【因果】二\n【黑箱】三\n【镜头】四\n【活人】五']) {
    reply = '<think>' + text + '</think>\n窗外的雨停了。';
    await generate('抬起头。');
    await checkParsed(null);
    assert((await page.locator('#chat .mes').last().innerText()).includes('窗外的雨停了'));
  }
  console.log('自动解析五栏、折叠与全隐藏、切换候选、普通记录和残缺五栏均通过');
  await page.evaluate(() => { window.SillyTavern.getContext().powerUserSettings.reasoning.auto_parse = false; });
  reply = fullSlate;
  await generate('朝窗边看去。', true);
  const nativeTest = await page.evaluate(async () => {
    const ctx = window.SillyTavern.getContext(), id = ctx.chat.length - 1;
    const { ReasoningHandler, ReasoningState, ReasoningType } = await import('/scripts/reasoning.js');
    const m = document.querySelector('#chat .mes[mesid="' + id + '"]');
    const details = m.querySelector('.mes_reasoning_details');
    const h = new ReasoningHandler();
    document.querySelector('#chat').dataset.showHiddenReasoning = 'true';
    h.type = ReasoningType.Model;
    const heights = [];
    for (const [state, text] of [[ReasoningState.Thinking, ''], [ReasoningState.Thinking, 'English fixture.'], [ReasoningState.Done, 'English fixture.']]) {
      h.state = state; h.reasoning = text; h.updateDom(id); details.open = true;
      heights.push(details.getBoundingClientRect().height);
    }
    return { id, heights, native: details.textContent.includes('English fixture.'), shown: m.innerText.includes('English fixture.'),
      slate: m.querySelectorAll('.custom-hm-slate').length, prose: m.innerText.includes('雨停了，窗边还滴着水。') };
  });
  assert.deepEqual(nativeTest.heights, [0, 0, 0]);
  assert(nativeTest.native && !nativeTest.shown && nativeTest.slate === 1 && nativeTest.prose);
  const msg = page.locator('#chat .mes[mesid="' + nativeTest.id + '"]');
  const native = msg.locator('.mes_reasoning_details'), slate = msg.locator('.custom-hm-slate');
  await slate.locator('summary').click();
  assert.equal(await slate.locator('.custom-hm-row:visible').count(), 5);
  await slate.locator('summary').click();
  const nView = calls.length;
  const requestSettings = () => page.evaluate(() => {
    const s = window.SillyTavern.getContext().chatCompletionSettings;
    return [s.show_thoughts, s.reasoning_effort, s.preset_settings_openai, s.prompts.length];
  });
  const beforeView = await requestSettings();
  const toggleNative = async hide => {
    await page.evaluate(() => window.__heminiPanelRuntime.open());
    await action('tab|reader');
    const sw = page.locator('[data-act="hideNativeReasoning"]');
    assert.equal(await sw.getAttribute('aria-checked'), String(!hide));
    await sw.click();
    assert.equal(await sw.getAttribute('aria-checked'), String(hide));
    assert.equal(await page.evaluate(() => localStorage.getItem('hemini-hide-native-reasoning-v1')), hide ? '1' : '0');
    await page.evaluate(() => window.__heminiPanelRuntime.close());
    assert.equal(await native.isVisible(), !hide);
    assert.equal(await page.locator(parsedHost).count(), hide ? 2 : 0);
    assert.equal((await msg.innerText()).includes('English fixture.'), !hide);
    assert(await slate.isVisible() && await msg.locator('.custom-hm-clock').isVisible());
  };
  await toggleNative(false);
  await page.setViewportSize({ width: 390, height: 844 });
  await toggleNative(true);
  assert.equal(calls.length, nView);
  assert.deepEqual(await requestSettings(), beforeView);
  assert.equal(await page.evaluate(() => window.SillyTavern.getContext().chat.at(-1).mes), reply);
  console.log('原生思考的等待、内容、完成均不占位，桌面恢复、手机隐藏、思维链五栏与正文通过');
  await page.evaluate(() => window.__heminiPanelRuntime.dispose());
  assert(await native.isVisible());
  assert(await page.locator('#hemini-settings-host,#hemini-protocol-host,#hemini-guide-host,#hemini-native-view,' + parsedHost).count() === 0);
  assert(!errors.length, JSON.stringify(errors));
  assert.equal(localCalls.length,useLocal ? 5 : 0,'断开连接后不再发出检索请求');
  console.log('宿主、隔离、流式与页面均通过', calls.length, '次模拟生成');
  }
} catch (e) {
  if (process.env.HOST_DEBUG) console.log('末尾日志',logs.slice(-24));
  console.log('排查事件', calls.length, await page.evaluate(() => [window.__testEvents?.slice(-22),
      window.__heminiPanelRuntime?.getProtocol()?.snapshot().skipped]).catch(() => null));
  console.log('加载信息', await page.evaluate(() => [!!window.TavernHelper, !!window.__heminiPanelRuntime,
    [...document.querySelectorAll('iframe')].map(f => f.id.slice(0,50)), document.querySelector('dialog[open]')?.textContent?.trim().slice(0,80)]).catch(() => null));
  console.log('浏览器异常', errors, logs.filter(x=>/saving|generation.*(stop|abort)|TypeError|busy|locked|can't generate/i.test(x)).slice(-5));
  throw e;
} finally { await browser.close(); }
