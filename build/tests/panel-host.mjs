// 设置面板的真机自测：在一份测试酒馆里真的打开面板，点选、保存、重开、撤销、走引导、接检索服务。
// 用法：HEMINI_PANEL_URL=http://127.0.0.1:端口/ PLAYWRIGHT_PATH=…/playwright-core node tests/panel-host.mjs [组]
// 测试酒馆里要先装好 Hemini 预设和酒馆助手。写预设的请求会被拦下来核对，不落盘。不要指向玩家自己的酒馆。
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url)), url = process.env.HEMINI_PANEL_URL;
if (!url) { console.log('没给 HEMINI_PANEL_URL，跳过面板真机自测'); process.exit(0); }
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core'), code = fs.readFileSync(path.join(root, 'dist/设置面板.js'), 'utf8'), only = process.argv[2] || process.env.HEMINI_PANEL_ONLY;
const R = "document.getElementById('hemini-settings-host').shadowRoot", browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome', headless: true });
let pass = 0; const bad = [], check = (ok, msg) => { ok ? pass++ : bad.push(msg); };
async function fresh(store = {}, view = { width: 1470, height: 860 }, panelCode = code) {
  const ctx = await browser.newContext({ viewport: view, locale: 'zh-CN' }), p = await ctx.newPage(), wait = ms => p.waitForTimeout(ms), ev = s => p.evaluate(s); p.setDefaultTimeout(9000); const s = { p, ctx, wait, ev, last: null, writes: 0 };
  p.on('pageerror', e => bad.push('页面报错 ' + e.message.slice(0, 200)));
  await p.route('**/api/settings/save', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"result":"ok"}' }));
  await p.route('**/api/presets/save', r => { s.last = r.request().postDataJSON(); s.writes++; return r.fulfill({ status: 200, contentType: 'application/json', body: '{"name":"Hemini"}' }); });
  await p.route('**/api/settings/get', async r => { const res = await r.fetch(), j = await res.json(), all = JSON.parse(j.settings), swap = o => { const x = o?.extensions?.tavern_helper?.scripts?.find(x => x.name === 'Hemini 设置面板'); if (x) x.content = panelCode; return !!x; }; swap(all.oai_settings); j.openai_settings = j.openai_settings.map(t => { if (!t.includes('Hemini 设置面板')) return t; const o = JSON.parse(t); swap(o); return JSON.stringify(o); }); j.settings = JSON.stringify(all); await r.fulfill({ response: res, json: j }); });
  await p.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, r => r.abort());
  await p.addInitScript(store => { try { if (window.top !== window || sessionStorage.getItem('panel-host')) return; sessionStorage.setItem('panel-host', '1'); localStorage.setItem('hemini-auto-update-v1', '0'); localStorage.setItem('hemini-guide-seen-v5', '1'); localStorage.setItem('hemini-guide-bar-v1', '1'); localStorage.setItem('hemini-vector-offer', '1'); localStorage.setItem('hemini-guide-shop-v1', '1'); localStorage.setItem('hemini-theme-offer-v1', '1'); for (const [k, v] of Object.entries(store)) localStorage.setItem(k, v); } catch { } }, store);
  await p.goto(url, { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.__heminiPanelRuntime && !document.querySelector('#preloader, #loader, #tide-curtain'), null, { timeout: 40000 });
  s.open = async () => { await ev('(window.__heminiPanelRuntime.openPanel || window.__heminiPanelRuntime.open)()'); await p.waitForFunction(() => document.getElementById('hemini-settings-host')?.shadowRoot?.querySelector('.item[data-at]')); await wait(300); };
  s.close = async () => { await ev(`${R}.querySelector('[data-act=close]').click()`); await wait(400); }; s.reopen = async () => { await s.close(); await s.open(); };
  s.click = sel => ev(`(() => { const x = ${R}.querySelector(${JSON.stringify(sel)}); if (!x || x.disabled) return false; x.click(); return true; })()`); s.val = k => ev(`${R}.querySelector('.item[data-setting="${k}"] .item-v')?.textContent`);
  s.room = async k => { await s.click(`[data-act="tab|${k}"]`); await wait(180); for (let i = 0; i < 9 && await s.click('.cut.fold[aria-expanded=false]'); i++) await wait(50); }; s.look = async k => { await s.click(`.item[data-setting="${k}"] .item-b`); await wait(130); };
  s.saved = async () => { const n = s.writes, t = Date.now(); while (s.writes === n && Date.now() - t < 2600) await wait(50); return s.writes > n; }; s.undoAll = async () => { for (let i = 0; i < 70 && await s.click('[data-act=undo]'); i++) await wait(15); };
  s.on = () => { const P = s.last?.preset || s.last || {}, o = (P.prompt_order || []).find(k => String(k.character_id) === '100001') || P.prompt_order?.[0]; return Object.fromEntries((o?.order || []).map(k => [k.identifier, k.enabled])); }; s.rx = () => Object.fromEntries(((s.last?.preset || s.last)?.extensions?.regex_scripts || []).map(k => [k.id, !k.disabled])); s.raw = () => s.last?.preset || s.last || {};
  return s;
}
const groups = {
  async closeWhileLoading() {
    // 仅替换测试页内的读入操作。先确认目标条件，再用实际鼠标点关闭。
    for (const fail of [false,true]) {
      const fake = fail ? 'throw Error("panel-load-fixture");' : 'await new Promise(resolve=>W.__releasePanelLoad=resolve);';
      const testCode = code.replace(/(async function openPanel[\s\S]*?)(env = await adapter.load\(\);)/,'$1'+fake+'$2');
      const s = await fresh({}, undefined, testCode);
      try {
        const panel = s.p.locator('#hemini-settings-host');
        await s.p.evaluate(()=>{ window.__openPromise=window.__heminiPanelRuntime.open(); });
        if (fail) await panel.locator('.banner.warn').filter({hasText:'panel-load-fixture'}).waitFor();
        else await s.p.waitForFunction(()=>!!window.__releasePanelLoad);
        await panel.locator('.hub:not([data-opening]) .close-btn').click({noWaitAfter:true});
        await panel.waitFor({state:'detached'});
        await s.p.evaluate(async()=>{ window.__releasePanelLoad?.(); await window.__openPromise; });
        check(await panel.count()===0,fail?'读取失败后关闭':'读取中关闭后不弹回');
      } finally { await s.ctx.close(); }
    }
  },

  // 酒馆主题「浮城」：第一次打开问一次；装不上说清楚；关掉后不再问，设置里随时能装；装好、换上、换下，那一行跟着变。
  // 这里用假的接口，不真的下载。真的从 Git 仓库装、升级、重装，在 浮城酒馆主题/tests/ 里验
  async theme() {
    const s = await fresh({ 'hemini-theme-offer-v1': '' }); let asked = null, here = false, up = 0; const dlg = `${R}.querySelector('dialog.confirm-dlg.offer[open]')`, text = q => s.ev(`${q}?.innerText.replace(/\\s+/g, ' ') ?? null`), ID = 'third-party/SillyTavern-TideTheme';
    await s.p.route('**/api/extensions/discover', r => r.fulfill({ json: here ? [{ type: 'local', name: ID }] : [] })); await s.p.route('**/api/extensions/install', async r => { asked = r.request().postDataJSON(); await s.wait(500); return r.fulfill({ status: 500, contentType: 'text/plain', body: 'x' }); }); await s.p.route('**/api/extensions/update', r => { up++; return r.fulfill({ json: {} }); });
    await s.ev(`(() => { delete window.fortTheme; delete document.documentElement.dataset.tideExt; })()`);   // 测试酒馆里可能已经装着，当它没装
    await s.open(); await s.wait(2300); check(/是否一并安装酒馆主题.*推荐.*安装并启用.*暂不安装/.test(await text(dlg)), '第一次打开面板没有问要不要装主题：' + await text(dlg));
    await s.click('.offer .skin-b[data-act="skin|paper"]'); await s.wait(120); check(await s.ev(`${dlg}.querySelector('[data-act="skin|paper"]').getAttribute('aria-checked')`) === 'true', '询问窗里换不了深浅'); await s.click('.offer [data-cact=ok]'); await s.wait(160); check(/正在从 GitHub 下载/.test(await text(dlg)) && await s.ev('window.__heminiPanelRuntime.theme.status()') === 'busy', '下载中没有说明');
    await s.wait(900); check(asked?.url === 'https://github.com/360478712scy-gif/SillyTavern-TideTheme' && asked.global === false, '安装的地址不对 ' + JSON.stringify(asked)); check(/下载失败.*重试.*关闭/.test(await text(dlg)), '装不上没说清楚：' + await text(dlg)); check(await s.ev(`sessionStorage.getItem('fort-theme-want')`) === null, '没装成，还留着“装好就换上”的记号');
    await s.click('.offer [data-cact=cancel]'); await s.wait(500); await s.reopen(); await s.wait(2300); check(await s.ev(`!${dlg}`), '问过一次还在问'); await s.room('wake'); await s.look('tavernLook'); check(/重试/.test(await text(`${R}.querySelector('.skin')`)), '设置里没有安装入口'); check(await s.val('tavernLook') === '保持原样' && !(await s.ev(`${R}.querySelector('.opts [data-act="tavernLook|tide"]')`)), '新玩家不该看到旧的潮痕美化');
    await s.click('.opt-b[data-act="tavernLook|fort"]'); await s.wait(300); check(await s.ev(`!!${dlg}`), '还没装时点「浮城主题」，应先打开询问窗'); await s.click('.offer [data-cact=cancel]'); await s.wait(400);
    // 主题装好以后自己会给出 window.fortTheme
    await s.ev(`(() => { const say = () => document.dispatchEvent(new CustomEvent('fort-theme-change')), k = window.fortTheme = { active: 'night', use: async v => { k.active = v; say(); return true; }, off: async () => { k.active = null; say(); return true; } }; say(); })()`); await s.wait(300);
    check(await s.val('tavernLook') === '浮城主题' && /已启用.*恢复原界面/.test(await text(`${R}.querySelector('.skin')`)), '换上以后那一行没跟着变：' + await s.val('tavernLook')); await s.click('.skin [data-act="skin|paper"]'); await s.wait(200); check(await s.ev('window.fortTheme.active') === 'paper', '点另一张图没换深浅');
    await s.click('.skin [data-act="skin|go"]'); await s.wait(250); check(await s.ev('window.fortTheme.active') === null && await s.val('tavernLook') === '保持原样', '恢复原界面没生效'); await s.click('[data-act=undo]'); await s.wait(250); check(await s.ev('window.fortTheme.active') !== null, '撤销后没有换回浮城'); await s.click('.opt-b[data-act="tavernLook|colors"]'); await s.wait(250); check(await s.ev('window.fortTheme.active') === null && await s.val('tavernLook') === '同步配色', '改选同步配色时，浮城没有让开');
    // 装着旧版潮痕的：给的是更新，更新完提示刷新
    await s.ev(`(() => { delete window.fortTheme; document.documentElement.dataset.tideExt = '1.0.1'; })()`); here = true; await s.reopen(); await s.room('wake'); await s.look('tavernLook'); await s.wait(500); check(/更新后将升级为浮城主题/.test(await text(`${R}.querySelector('.skin')`)), '没认出旧版潮痕：' + await text(`${R}.querySelector('.skin')`)); await s.click('.skin [data-act="skin|go"]'); await s.wait(500); check(up === 1 && /下次打开酒馆时启用/.test(await text(`${R}.querySelector('.skin')`)), '旧版没有走更新：' + up + ' 次，' + await text(`${R}.querySelector('.skin')`)); await s.ctx.close();
  },
  // 双击打开的窗口：第二下落在窗口外面，不能把刚打开的窗口关掉；过一会儿再点外面才关
  async window() {
    const s = await fresh(); await s.open(); await s.room('memory'); await s.wait(500); const up = () => s.ev(`[...document.querySelectorAll('*')].filter(x => x.id !== 'hemini-settings-host' && x.shadowRoot?.querySelector('dialog[open]')).length`);
    const [x, y] = await s.ev(`(() => { const r = ${R}.querySelector('.list-in .item[data-at]').getBoundingClientRect(); return [r.left + 60, r.top + r.height / 2]; })()`); await s.p.mouse.dblclick(x, y, { delay: 40 }); await s.wait(600); check(await up() === 1, '双击打开档案：窗口没有留住');
    await s.p.mouse.click(20, 430); await s.wait(400); check(await up() === 0, '点窗口外面：窗口没有关掉'); await s.ctx.close();
  },
  // 几选一：写出去的只有选中的那一个；全部撤回和最初一模一样
  async pick() {
    const s = await fresh(); await s.open(); await s.look('pace'); await s.click('.opts [aria-checked=false]'); await s.saved(); await s.click('[data-act=undo]'); await s.saved(); const base = JSON.stringify(s.on());
    for (const k of ['agency', 'pace', 'style']) { await s.look(k); const ids = await s.ev(`[...${R}.querySelectorAll('.opts .opt-b')].map(x => x.dataset.act.split('|')[1])`); for (const id of ids) { if (await s.ev(`${R}.querySelector('.opt-b[data-act="${k}|${id}"]').getAttribute('aria-checked')`) === 'true') continue; await s.click(`.opt-b[data-act="${k}|${id}"]`); check(await s.saved() && ids.filter(x => s.on()[x]).join() === id, `${k} 选 ${id}，写出去的是 ${ids.filter(x => s.on()[x])}`); } }
    await s.undoAll(); await s.saved(); check(JSON.stringify(s.on()) === base, '几选一：全部撤销后和最初不一样'); await s.ctx.close();
  },
  // 开关：条目和正则都写对
  async toggle() {
    const s = await fresh(); await s.open(); for (const r of ['write', 'reader', 'engine']) { await s.room(r); for (const a of await s.ev(`[...${R}.querySelectorAll('.item [role=switch]')].map(x => x.dataset.act).filter(x => /^(prompt|regex)\\|/.test(x) && !/r18/.test(x))`)) { const [cmd, id] = a.split('|'), was = await s.ev(`${R}.querySelector('.item [data-act="${a}"]')?.getAttribute('aria-checked')`); if (was == null) continue; await s.click(`.item [data-act="${a}"]`); check(await s.saved() && (cmd === 'prompt' ? s.on() : s.rx())[id] === (was !== 'true'), `${a} 从 ${was} 点了以后没写对`); } } await s.ctx.close();
  },
  // 数值、思考强度、纯思维链、快捷方案、篇幅；改完篇幅以后别的设置还存得进去
  async value() {
    const s = await fresh(); await s.open(); await s.room('engine'); for (const [k, f] of [['limit', 'openai_max_tokens'], ['temp', 'temperature']]) { await s.look(k); await s.click(`.item[data-setting="${k}"] .nudge.l`); check(await s.saved() && s.raw()[f] < (f === 'temperature' ? 1 : 65535), k + ' 往小拨没写对'); }
    await s.look('effort'); for (const x of ['high', 'low']) { await s.click(`.opt-b[data-act="re|${x}"]`); check(await s.saved() && s.raw().reasoning_effort === x && s.raw().show_thoughts === false, '思考强度 ' + x + ' 没写对'); }
    await s.click('.item [data-act="cotonly"]'); check(await s.saved() && s.raw().reasoning_effort === 'min' && s.on().hemini_cot_full_mode && s.on().hemini_slate_cot, '仅使用思维链：应压到最低并打开两个思维链条目'); await s.look('effort'); await s.click('.opt-b[data-act="re|high"]'); check(await s.saved() && s.raw().reasoning_effort === 'high' && !s.on().hemini_cot_full_mode, '选回思考强度应退出仅使用思维链');
    await s.room('write'); await s.look('schemes'); for (const a of ['hardcore', 'fast', 'intimate']) { await s.click(`.scheme[data-act="scheme|${a}"]`); check(await s.saved() && await s.ev(`${R}.querySelector('.scheme[data-act="scheme|${a}"]').getAttribute('aria-pressed')`) === 'true', '方案 ' + a + ' 没选上'); }
    await s.look('words'); await s.click('.seg-chip[data-act^="wordSize|"][aria-checked=false]'); await s.wait(1400); check((await s.ev(`${R}.getElementById('hm-state').textContent`)).startsWith('已保存'), '回复篇幅改完停在“正在保存”'); await s.look('pace'); await s.click('.opts [aria-checked=false]'); check(await s.saved(), '改完篇幅以后别的设置存不进去'); await s.ctx.close();
  },
  // 亲密档位：新玩家 3 档不带 BDSM；偏好打开以后再选 3 档才带；单独改条目显示成自定义
  async intimate() {
    const s = await fresh(); await s.open(); await s.room('write'); await s.look('intimate'); await s.click('.opt-b[data-act="r18lv|3"]'); check(await s.saved() && s.on().hemini_r18_gear_3_wild && s.on().hemini_r18_base && !s.on().hemini_r18_bdsm, '新玩家选 3 档不该带 BDSM：' + JSON.stringify(Object.keys(s.on()).filter(k => /r18/.test(k))));
    await s.click('.opt-b[data-act="r18lv|0"]'); await s.saved(); check(!Object.entries(s.on()).some(([k, v]) => /^hemini_r18_/.test(k) && v), '关闭后还有亲密条目开着'); await s.click('.item [data-act="r18bdsm"]'); await s.wait(900); check(await s.ev(`localStorage.getItem('hemini-bdsm-pref-v1')`) === '1', 'BDSM 偏好没记住'); await s.click('.opt-b[data-act="r18lv|3"]'); check(await s.saved() && s.on().hemini_r18_bdsm, '偏好打开后 3 档应带上 BDSM');
    await s.look('intChoices'); check(await s.click('.detail [data-act="prompt|hemini_r18_gear_1_slow"]'), '自定义组合里找不到单项开关'); await s.wait(300); check(await s.val('intimate') === '自定义', '混搭应显示自定义，现在是 ' + await s.val('intimate')); await s.ctx.close();
  },
  // 不写进预设的设置：重开面板还在，撤销能退回
  async keep() {
    const s = await fresh(); await s.open(); for (const g of ['memory', 'engine', 'wake', 'reader']) { await s.room(g); const list = await s.ev(`[...${R}.querySelectorAll('.item [role=switch]')].map(x => [x.closest('.item').dataset.setting, x.dataset.act, x.disabled]).filter(x => !/^(prompt|regex)\\|/.test(x[1]) && !x[2])`), before = await Promise.all(list.map(x => s.val(x[0]))), after = []; for (const [k, a] of list) { if (await s.ev(`${R}.querySelector('.item [data-act="${a}"]')?.disabled !== false`)) { after.push(null); continue; } await s.click(`.item [data-act="${a}"]`); await s.wait(90); after.push(await s.val(k)); } const shown = await Promise.all(list.map(x => s.val(x[0]))); await s.wait(800); await s.reopen(); await s.room(g); const again = await Promise.all(list.map(x => s.val(x[0]))); check(JSON.stringify(shown) === JSON.stringify(again), g + ' 页重开后和关掉前不一样'); check(after.some((v, i) => v && v !== before[i]), g + ' 页的开关点了没变'); } await s.ctx.close();
  },
  // 引导：做到才打勾，做完有反馈；暂停后从同一步接着来；走完只记一次
  async guide() {
    const s = await fresh(), at = () => s.ev(`${R}.querySelector('.b-hd b')?.textContent || ''`), won = () => s.ev(`${R}.getElementById('hm-foot').hasAttribute('data-won')`), next = async () => { await s.click('[data-act="tour|next"]'); await s.wait(700); }; await s.open(); await s.click('[data-act=openGuide]'); await s.wait(500); await next(); check(await at() === '01' && !await won(), '引导第一步没出来'); await s.click('[data-act="tab|reader"]'); await s.wait(500); check(await won(), '切到「显示」后没有完成反馈'); await next(); check(await at() === '02', '没走到第 2 步');
    await s.click('[data-act="tour|stop"]'); await s.wait(300); check(await s.ev(`${R}.getElementById('hm-foot').hidden`) && (await s.ev(`${R}.getElementById('hm-tools').textContent`)).includes('继续引导'), '暂停后右上角应能继续'); await s.reopen(); await s.click('[data-act=openGuide]'); await s.wait(600); check(await at() === '02', '继续引导没回到第 2 步'); await s.click('.item[data-setting=mind] [data-act$="|1"]'); await s.wait(500); check(await won(), '切换角色心声后没有完成反馈'); for (let i = 0; i < 9; i++) await next(); check(Number(await at()) >= 10, '引导走不动，停在 ' + await at()); await s.ctx.close();
  },
  // 向量化召回：复制提示词、连不上有说明、测通自动接入、本机服务刷新后还在
  async recall() {
    const s = await fresh(); let up = false; const head = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }; await s.p.route('http://127.0.0.1:17331/**', r => !up ? r.abort() : r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: head }) : r.fulfill({ status: 200, headers: head, contentType: 'application/json', body: JSON.stringify({ data: (r.request().postDataJSON().input || []).map((_, i) => ({ index: i, embedding: Array.from({ length: 64 }, (_, k) => Math.sin(k + i) + 1.1) })) }) }));
    await s.open(); await s.room('memory'); await s.look('semantic'); await s.click('.item[data-setting=semantic] .item-b'); await s.wait(500); const M = s.p.locator('#hemini-models-host'); await M.locator('[data-model=bge]').click(); await M.locator('[data-join]').click(); await s.wait(700); check(/连接失败/.test(await M.locator('[data-response=embed]').textContent()), '连不上时没有说明'); check(!await s.ev(`localStorage.getItem('hemini-retrieval-v1')?.includes('"on":true')`), '没连上却存成了已开启');
    up = true; await M.locator('[data-join]').click(); await s.wait(900); check(await M.locator('.mw-done').isVisible() && await s.ev(`localStorage.getItem('hemini-retrieval-v1').includes('"on":true')`), '测通后没有自动接入'); await M.locator('[data-model=done]').click(); await s.wait(300); check(await s.val('semantic') === '管理', '接入后清单应显示管理'); await s.p.reload({ waitUntil: 'domcontentloaded' }); await s.p.waitForFunction(() => window.__heminiPanelRuntime && !document.querySelector('#preloader, #loader'), null, { timeout: 40000 }); await s.open(); await s.room('memory'); check(await s.val('semantic') === '管理', '本机检索刷新后应保持接入'); await s.ctx.close();
  },
  // 面板开着时，后台更新要延后
  async update() {
    const s = await fresh(); await s.open(); const r = await s.ev(`(async () => { const u = window.__heminiPanelRuntime.getUpdater(), v = u.getState().version.split('.').map(Number); u.setAutoUpdate(true); localStorage.setItem('hemini-update-meta-v1', '{"lastCheckAt":0}'); const f = window.fetch, m = { schema: 1, name: 'Hemini', version: v[0] + '.' + v[1] + '.' + (v[2] + 1), panelVersion: '9', releasedAt: '2026-12-20T00:00:00Z', file: 'Hemini-' + v[0] + '.' + v[1] + '.' + (v[2] + 1) + '.json', sha256: 'a'.repeat(64), size: 900000, changelog: ['x'] }; window.fetch = async (q, o) => String(q).includes('manifest') ? new Response(JSON.stringify(m)) : f(q, o); try { return await u.checkSilent(); } finally { window.fetch = f; u.setAutoUpdate(false); } })()`); check(r?.ok && r.deferred === true, '面板开着时后台更新应延后，实际 ' + JSON.stringify(r).slice(0, 160)); await s.ctx.close();
  },
};
const names = only ? [only] : Object.keys(groups), run = async k => { try { await groups[k](); } catch (e) { bad.push(k + ' 中断：' + e.message.slice(0, 240)); } }; for (let i = 0; i < names.length; i += 4) await Promise.all(names.slice(i, i + 4).map(run));
await browser.close(); console.log(`面板真机自测：通过 ${pass} 项` + (bad.length ? `，失败 ${bad.length} 项：\n- ` + bad.join('\n- ') : '，全部通过')); process.exit(bad.length ? 1 : 0);
