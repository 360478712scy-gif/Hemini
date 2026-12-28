// ── 升级以后第一次打开 ── 老玩家的开关和参数都还在，可界面换了样：说清楚换了什么，推荐再看一遍引导。
// 只给用过旧版、还没看过这一版引导的人，只出现一次；以后在「系统」页随时能重看。界面再有大改时，把 MARK 往上加
const heminiNews = (() => {
  const KEY = 'hemini-news-v1', MARK = '1.2', T = /* @news-text */{}, ICON = ['sText', 'vThird', 'sPick', 'shop']; let host = null, dlg = null, watch = 0;
  const get = k => { try { return W.localStorage.getItem(k); } catch { return MARK; } }, put = (k, v) => { try { W.localStorage.setItem(k, v); } catch { } };
  // 进入这一版前判断一次。新用户即使随后完成引导，下次登录也不补弹升级通知。
  const noticeKey = 'hemini-addon-transition-v1';
  const returning = !!CAME_FROM || usedBefore() || guideSeen(GUIDE_REVISION) || !!get(KEY);
  if (!returning && !get(noticeKey)) put(noticeKey, 'new');
  const due = () => returning && !get(noticeKey);
  function transition(name) {
    const installed = heminiAddon.installed();
    const text = installed ? '旧版工具调用已不再适用。蜀山专用插件已安装，可在「模型」页的「插件破限」打开。'
      : '旧版工具调用已不再适用。若想游玩蜀山，请下载专用插件。';
    return '<div class="dialogue"><header><div class="hd-title"><h2 id="hm-news">Hemini 已更新至 ' + esc(PRESET_VER) + '</h2></div></header>' +
      '<div class="detail"><p class="confirm-copy"><span>' + text + '</span><span>该插件与双马尾冲突，请勿同时启用。</span></p>' +
      '<p class="nw-k">入口在「模型」→「插件破限」。' + (name ? '<br>' + esc(T.renamed.replace('{name}',name)) : '') + '</p></div>' +
      '<footer class="modal-foot"><button type="button" class="verdict yes" data-n="addon"><i></i>' + (installed ? '打开插件面板' : '前往创意工坊') +
      '</button><button type="button" class="verdict no" data-n="later"><i></i>知道了</button></footer></div>';
  }
  // 预设刚改了名字的，顺带说一声，免得在下拉框里找不到原来那个
  const renamed = () => { try { const c = adapter.getST(), r = c.extensionSettings.hemini_renamed; return r?.to && r.to === c.chatCompletionSettings.preset_settings_openai ? r.to : ''; } catch { return ''; } };
  function open() {
    if (host || runtimeDisposed) return false; const name = renamed(); host = D.createElement('div'); host.id = 'hemini-news-host'; const root = host.attachShadow({ mode: 'open' }), st = D.createElement('style'); st.textContent = WINDOW_CSS + '\n' + /* @news-css */""; applyTheme(host);
    dlg = D.createElement('dialog'); dlg.className = 'confirm-dlg news'; dlg.setAttribute('aria-labelledby', 'hm-news');
    const notify = due();
    dlg.innerHTML = notify ? transition(name) : '<div class="dialogue"><header><div class="hd-title"><h2 id="hm-news">Hemini ' + esc(T.title.replace('{v}', PRESET_VER)) + '</h2></div></header><div class="detail"><p class="confirm-copy">' + T.lead.split(/(?<=。)/).map(x => '<span>' + esc(x) + '</span>').join('') + '</p><ul class="nw">' + T.items.map((x, i) => '<li>' + svgIcon(ICON[i] || 'emblem') + '<b>' + esc(x.t) + '</b><span>' + esc(x.d) + '</span></li>').join('') + '</ul><p class="nw-k">' + esc(T.kept) + (name ? '<br>' + esc(T.renamed.replace(/\s*\{name\}\s*/, '「' + name + '」')) : '') + '</p></div>' +
      '<footer class="modal-foot"><button type="button" class="verdict yes" data-n="go"><i></i>' + esc(T.go) + '</button><button type="button" class="verdict no" data-n="later"><i></i>' + esc(T.later) + '</button></footer><p class="nw-a">' + esc(T.again) + '</p></div>';
    root.append(st, dlg); heminiLayer().append(host); dlg.addEventListener('cancel', e => { e.preventDefault(); done(false); }); dlg.addEventListener('click', e => { const b = e.target.closest('[data-n]'); if (b) { done(b.dataset.n === 'go'); if (b.dataset.n === 'addon' && !runtimeDisposed) heminiAddon.open(); } });
    put(KEY, MARK); heminiSound.play('window'); heminiForm.sheet(dlg);
    if (notify) put(noticeKey, 'seen');
    dlg.querySelector(notify ? '.no' : '.yes').focus({ preventScroll: true }); return true;
  }
  function done(go) { if (!dlg) return; const h = host, d = dlg; host = dlg = null; if (d.open) { heminiForm.unsheet(d); d.close(); } h.remove(); if (go && !runtimeDisposed) guide.open(); }
  // 等酒馆安静下来再出现：没在加载、没在生成、没有别的窗。预设正在改名的，等它改完
  async function schedule() {
    if (!due() || watch) return; try { await Promise.race([updaterEngine.nameSettled, new Promise(r => W.setTimeout(r, 20000))]); } catch { } if (runtimeDisposed || watch || !due()) return; let calm = 0, tries = 0;
    watch = W.setInterval(() => { if (runtimeDisposed || !due() || ++tries > 900) return halt(); if (heminiPack.waiting || guide.busy() || activeTeardown || D.getElementById('hemini-shop-host')) { calm = 0; return; } if (++calm >= 2) { halt(); open(); } }, 800);
  }
  const halt = () => { W.clearInterval(watch); watch = 0; }; cleanupFns.push(() => { halt(); const h = host; host = dlg = null; h?.remove(); });
  return { due, open, schedule, get live() { return !!host; } };
})();
heminiNews.schedule();
