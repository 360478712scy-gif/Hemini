// ── 酒馆主题「浮城」── 和 Hemini 配套的整套酒馆界面，是一个单独的酒馆扩展。这里只管三件事：看它装没装、替玩家装上、换上和换下。
// 主题以后搬了家、改了名，只改 SOURCE。别的脚本也能用：window.__heminiPanelRuntime.theme
const SKIN_ART = /* @skin-art */{};      // 夜、昼两张预览图，设置面板和询问窗共用
const PACK_TEXT = { hint: '当前版本 {v}。酒馆拓展包与预设分开更新。', latest: '当前已是最新版本（{v}）。', busy: '正在获取更新，请稍候…', ready: '新版本（{v}）已下载，刷新页面后生效。', leaving: '正在刷新页面…', wait: '正在生成回复，请在完成后刷新页面。',
  failed: '连接失败。请确认运行酒馆的设备可访问 GitHub。', denied: '酒馆拓展包由管理员为所有用户安装，仅管理员可更新。', manual: '未通过链接安装（无 Git 记录），无法在线更新，请重新安装。' };
const heminiTheme = (() => {
  const SOURCE = { repo: 'https://github.com/360478712scy-gif/SillyTavern-TideTheme', folder: 'SillyTavern-TideTheme' };
  const id = 'third-party/' + SOURCE.folder, WANT = 'fort-theme-want', ASKED = 'hemini-theme-offer-v1';
  const names = { night: '浮城·夜', paper: '浮城·昼' };
  const watchers = new Set();
  let here = null;                 // 扩展文件夹在不在；null 是还没查过
  let job = null, trouble = '', fresh = false;      // 正在装 / 没装成的原因 / 装好了但要刷新页面
  const ctx = () => adapter.getST(), kit = () => W.fortTheme;       // 主题装好以后自己给的接口
  const tell = () => { for (const fn of [...watchers]) try { fn(status()); } catch (err) { console.warn('Hemini', err); } };
  const post = (path, body) => W.fetch('/api/extensions/' + path, { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ global: false, ...body }) });
  const until = async (ok, ms) => { for (const end = Date.now() + ms; Date.now() < end && !runtimeDisposed;) { if (ok()) return true; await new Promise(r => setTimeout(r, 120)); } return !!ok(); };
  const stopped = () => !!ctx()?.extensionSettings?.disabledExtensions?.includes(id);
  const toneNow = () => themeMode === 'light' || (themeMode === 'auto' && detectHostLight()) ? 'paper' : 'night';

  // na 这里装不了（不是酒馆，或者还没查出来）· none 没装 · busy 正在装 · failed 没装成 · stopped 在扩展管理里被停用
  // old 装的还是旧版潮痕 · reload 装好了，要刷新页面 · off 装了没启用 · on 正在用
  // 主题要酒馆 1.13.2 以上，generateRaw 正是那一版才有的：更老的酒馆当作装不了，不问也不列出来
  const able = () => typeof ctx()?.getRequestHeaders === 'function' && typeof ctx().generateRaw === 'function' && kit()?.supported !== false;
  function status() {
    if (!able()) return 'na';
    if (job) return 'busy';
    if (kit()) return kit().active ? 'on' : 'off';
    if (trouble) return 'failed';
    if (fresh) return 'reload';
    if (here === null) return 'na';
    return !here ? 'none' : stopped() ? 'stopped' : D.documentElement.dataset.tideExt ? 'old' : 'reload';
  }
  async function look() {
    if (!able()) return status();
    try {
      const r = await W.fetch('/api/extensions/discover'), list = r.ok ? await r.json() : null;
      here = Array.isArray(list) ? list.some(x => (typeof x === 'string' ? x : x?.name) === id) : null;
    } catch { here = null; }
    tell(); pack.peek();
    return status();
  }

  // 让酒馆马上把新装的扩展加载起来，不用刷新页面：酒馆自己装完扩展，也是调这个函数。
  // 必须是酒馆已经加载过的那一份模块；网址对不上的话，会把整个酒馆又跑一遍。所以先确认，拿不准就改成提示刷新
  async function wake() {
    const url = new URL('/scripts/extensions.js', W.location.href).href;
    try {
      if (!W.performance.getEntriesByName(url).length) return false;
      const m = await W.eval('import(' + JSON.stringify(url) + ')');
      if (typeof m?.loadExtensionSettings !== 'function') return false;
      // 不等它把所有扩展都清点完：主题一露面就算加载好了，机器忙的时候后面那一段可能要拖很久
      const all = m.loadExtensionSettings({}, false, false);
      return await Promise.race([until(() => kit(), 30000), all.then(() => until(() => kit(), 8000))]);
    } catch (err) { console.warn('Hemini 主题没能直接加载', err); return false; }
  }
  async function run(tone) {
    // 先留一句“装好就换上哪一套”，主题启动时会照办，不再弹窗问一遍
    try { W.sessionStorage.setItem(WANT, tone); } catch { }
    if (here === null) await look();
    if (stopped()) { const s = ctx().extensionSettings; s.disabledExtensions = s.disabledExtensions.filter(x => x !== id); ctx().saveSettingsDebounced?.(); }
    if (here && D.documentElement.dataset.tideExt) {               // 旧版潮痕：就地更新成浮城
      const r = await post('update', { extensionName: SOURCE.folder });
      if (!r.ok) throw new Error('update ' + r.status);
      fresh = true;
      return;
    }
    if (!here) {
      let r = await post('install', { url: SOURCE.repo });
      if (r.status === 409) {                                     // 文件夹在，里面却不是能用的扩展：上次没下完留下的空壳，清掉重来
        await post('delete', { extensionName: SOURCE.folder });
        r = await post('install', { url: SOURCE.repo });
      }
      if (!r.ok) throw new Error('install ' + r.status);
      here = true;
    }
    if (!(await wake())) { fresh = true; return; }
    await until(() => kit()?.active && kit().settled !== false, 20000);
  }
  // 装上并启用。已经在装的，跟着原来那一次走
  function install(tone) {
    if (job) return job;
    trouble = '';
    const want = names[tone] ? tone : toneNow();
    const mine = run(want).then(() => true, err => {
      console.warn('Hemini 主题没装成', err);
      trouble = GUIDE_TEXT.skinFail;
      try { W.sessionStorage.removeItem(WANT); } catch { }
      return false;
    }).then(ok => {
      job = null;
      answer();
      tell();
      // 面板已经关掉的，用酒馆自己的提示说一声
      if (!activeTeardown) try { ok ? W.toastr?.success(fresh ? GUIDE_TEXT.skinReload : '已启用「' + names[kit()?.active || want] + '」', 'Hemini') : W.toastr?.warning(trouble, 'Hemini', { timeOut: 9000 }); } catch { }
      return status();
    });
    job = mine;
    tell();
    return mine;
  }
  async function use(tone) {
    if (!kit()) return install(tone);
    trouble = '';
    try { await kit().use(names[tone] ? tone : toneNow()); } catch (err) { console.warn('Hemini', err); }
    tell();
    return status();
  }
  async function off() {
    try { await kit()?.off(); } catch (err) { console.warn('Hemini', err); }
    tell();
    return status();
  }
  // ── 拓展包的更新 ── 它和预设是分开更新的。点一次就查，有新版直接下好；页面里跑的还是旧的，刷新以后才换上
  const pack = (() => {
    const DISK = '/scripts/extensions/third-party/' + SOURCE.folder + '/manifest.json', BUSY = 'busy';
    let phase = '', ready = '', seen = 0;                          // '' 还没查 · busy · latest · ready 下好了等刷新 · failed · denied · manual · leaving
    const running = () => String(kit()?.version || ''), newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
    const onDisk = async () => { try { const r = await W.fetch(DISK + '?t=' + Date.now(), { cache: 'no-store' }); return r.ok ? String((await r.json())?.version || '') : ''; } catch { return ''; } };
    // 拓展包自己在后台下好了、页面还没刷新：打开面板就能看到
    async function peek() { if (!running() || phase === BUSY || Date.now() - seen < 20000) return; seen = Date.now(); const v = await onDisk(); if (v && newer(v, running()) && phase !== BUSY) { ready = v; phase = 'ready'; tell(); } }
    const ask = (path, global) => Promise.race([post(path, { extensionName: SOURCE.folder, global }), new Promise((_, no) => setTimeout(() => no(Object.assign(new Error('timeout'), { status: 0 })), 60000))]).then(async r => { if (!r.ok) throw Object.assign(new Error(path + ' ' + r.status), { status: r.status }); return r.json().catch(() => ({})); });
    async function find() { try { return [await ask('version', false), false]; } catch (err) { if (err.status !== 404) throw err; return [await ask('version', true), true]; } }
    async function check() {
      if (phase === BUSY || phase === 'leaving' || !running()) return;
      phase = BUSY; tell();
      try {
        // 拓展包自己也可能正在查，两边撞上会失败一次，隔几秒再试
        const [info, all] = await find().catch(async err => { if (err.status !== 500) throw err; await new Promise(r => setTimeout(r, 3000)); return find(); });
        if (!info.currentCommitHash) phase = 'manual';
        else { if (!info.isUpToDate) await ask('update', all); const v = await onDisk(); ready = v && newer(v, running()) ? v : ''; phase = ready ? 'ready' : 'latest'; }
      } catch (err) { console.warn('Hemini 酒馆拓展包更新', err); phase = err.status === 403 ? 'denied' : 'failed'; }
      tell();
    }
    // 正在回复时刷新会断掉这一条；刚改过的设置也要等酒馆存好
    function reload() {
      if (D.body?.dataset.generating === 'true') return notifyPanelToast(PACK_TEXT.wait, true);
      phase = 'leaving'; tell(); try { ctx().saveSettingsDebounced?.(); } catch { } setTimeout(() => W.location.reload(), 1500);
    }
    const note = () => PACK_TEXT[phase || 'hint'].replace('{v}', phase === 'ready' ? ready : running());
    return { check, reload, peek, note, get phase() { return phase; }, get shown() { return able() && !!running(); } };
  })();
  // 问过一次就不再自己弹出来；设置里那一项一直都在
  const asked = () => { try { return W.localStorage.getItem(ASKED) === '1'; } catch { return true; } };
  const answer = () => { try { W.localStorage.setItem(ASKED, '1'); } catch { } heminiPack.answered(); };      // 在哪儿答过都算：面板里装了、说了不装，询问窗就不再来一遍
  D.addEventListener?.('fort-theme-change', tell);
  cleanupFns.push(() => { watchers.clear(); D.removeEventListener?.('fort-theme-change', tell); });
  return { SOURCE, names, pack, status, look, install, use, off, asked, answer, toneNow, get trouble() { return trouble; }, get active() { return kit()?.active || null; },
    offer: () => openPanel({ tab: 'wake', offer: true }), watch: fn => { watchers.add(fn); return () => watchers.delete(fn); } };
})();
// 接口：status() 看现状，install()/use('night'|'paper') 装上或换上，off() 换回，offer() 打开面板问一次
runtimeHandle.theme = { repo: heminiTheme.SOURCE.repo, status: heminiTheme.status, check: heminiTheme.look, install: heminiTheme.install, use: heminiTheme.use, off: heminiTheme.off, offer: heminiTheme.offer };
