// 酒馆换了深浅，聊天里挂着的选项、底栏跟着换
const heminiTone = (() => {
  const ears = new Set(); let light = detectHostLight(), timer = 0, again = 0;
  const look = () => { const now = detectHostLight(); if (runtimeDisposed || now === light) return; light = now; for (const f of [...ears]) f(now); }, soon = () => { W.clearTimeout(timer); W.clearTimeout(again); timer = W.setTimeout(look, 150); again = W.setTimeout(look, 900); };      // 文字颜色有的主题是渐变过去的，过一会儿再看一眼
  try { const c = adapter.getST(), es = c?.eventSource, ev = c?.eventTypes; for (const n of ['SETTINGS_UPDATED', 'CHAT_CHANGED', 'APP_READY']) if (ev?.[n]) { es.on(ev[n], soon); cleanupFns.push(() => (es.removeListener || es.off)?.call(es, ev[n], soon)); } D.addEventListener('fort-theme-change', soon); cleanupFns.push(() => { W.clearTimeout(timer); W.clearTimeout(again); D.removeEventListener('fort-theme-change', soon); ears.clear(); }); } catch { }
  return { get light() { return detectHostLight(); }, watch(f) { ears.add(f); return () => ears.delete(f); } };
})();
const QUICKBAR_CSS = /* @quick-bar-css */"";
// 底栏与新手引导共用的线描小图标（描边跟随文字颜色）
const QB_ICON_GEAR = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.5" stroke-width="2.1" stroke-dasharray="2.16 2.16" stroke-linecap="butt"/><circle cx="8" cy="8" r="4.15"/><circle cx="8" cy="8" r="1.55"/></svg>';
const QB_ICON_EYE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.6 8C3.5 4.9 5.7 3.5 8 3.5S12.5 4.9 14.4 8C12.5 11.1 10.3 12.5 8 12.5S3.5 11.1 1.6 8Z"/><circle cx="8" cy="8" r="1.9"/></svg>';
const QB_ICON_EYE_SHUT = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.6 7.2C3.5 9.9 5.7 11 8 11S12.5 9.9 14.4 7.2"/><path d="M3.7 9.4 2.7 10.9M6 10.7l-.5 1.7M10 10.7l.5 1.7M12.3 9.4l1 1.5"/></svg>';
const QB_GEAR_BTN = '<button type="button" class="qb-act" data-qb="panel" title="打开 Hemini 设置" aria-label="打开 Hemini 设置">' + QB_ICON_GEAR + '</button>';

// 底栏的样子只有这一份：聊天里的底栏和面板样稿里的底栏都用它。
function quickBarMarkup(st, sb, still, { folded = false, off = false, msg = '', say = null, kit = null, line = null } = {}) {
  const lv = st.level, bdsm = st.bdsm, gear = heminiEntrances.has('bar') ? QB_GEAR_BTN : '';
  if (folded) {
    const tag = (sb.issue ? '自动总结受阻，请展开底栏查看 · ' : '') + '亲密 · ' + r18Label(lv) + (lv === 3 ? (bdsm ? ' · BDSM' : ' · 无 BDSM') : '') + (sb.volumeCount > 0 ? ' · ' + sb.volumeCount + ' 卷' : '');
    return '<div class="qb-fold-row"><button type="button" class="qb-act bare' + (sb.issue ? ' hot' : '') + '" data-qb="unfold" title="展开底栏（' + esc(tag) + '）" aria-label="展开底栏，' + esc(tag) + '">' + QB_ICON_EYE_SHUT + '</button></div>';
  }
  const titles = ['0 档：关闭亲密描写', '1 档：慢火温存', '2 档：强势征服', '3 档：狂野极限（带不带 BDSM 看右边）'], dis = off ? ' disabled' : '';
  const levels = titles.map((t, n) => '<button type="button" class="qb-lv' + (n > 0 ? ' rose' : '') + (n > 0 && n <= lv ? ' lit' : '') + '" role="radio" aria-checked="' + (lv === n) + '" data-qb="lv|' + n + '" data-n="' + n + '" style="--i:' + n + '" title="' + t + '"' + dis + '>' + n + '</button>').join('');
  const names = '<span>亲密档位</span>' + ['关闭亲密', '慢火温存', '强势征服', '狂野极限'].map((t, n) => '<em class="n' + n + '" aria-hidden="true">' + t + '</em>').join('');
  const bdsmTitle = (lv === 3 ? '现在这 3 档的 BDSM' : '以后点 3 档时带上 BDSM') + (bdsm ? '，点一下关掉' : '，点一下打开');
  const sumLabel = sb.busy ? '总结中…' : sb.leakCount > 0 ? '总结 · 待修 ' + sb.leakCount : sb.issue ? '总结 · 受阻' : sb.pendingCount > 0 ? '总结 ' + sb.pendingCount + '/' + sb.batchSize : sb.volumeCount > 0 ? '总结 · ' + sb.volumeCount + ' 卷' : '总结';
  const sumCls = 'qb-sum' + (sb.busy ? ' busy' : '') + (sb.leakCount > 0 || sb.issue ? ' warn' : sb.autoEnabled || sb.pendingCount >= sb.batchSize || sb.busy ? ' active' : '');
  const sumTitle = '翻看剧情档案（已整理 ' + sb.volumeCount + ' 卷，已收起 ' + sb.hiddenCount + ' 楼，等着整理 ' + sb.pendingCount + '/' + sb.batchSize + ' 楼）';
  return '<div class="qb-bar"' + (msg ? ' data-msg' : '') + ' role="region" aria-label="Hemini 底栏"><div class="qb-left"' + (say === null ? '' : ' data-say="' + say + '"') + '><div class="qb-pane"><span class="qb-lbl">' + names + '</span>' +
    '<div class="qb-seg" role="radiogroup" aria-label="亲密档位 0 到 3" data-lv="' + lv + '" style="--at:' + lv + '">' + levels + '<i class="qb-cur"></i></div>' +
    '<button type="button" class="qb-bdsm' + (bdsm ? '' : ' off-strike') + (lv !== 3 ? ' standby' : '') + '" aria-pressed="' + bdsm + '" data-qb="bdsm" title="' + bdsmTitle + '"' + dis + '><i></i>BDSM</button></div>' +
    '<button type="button" class="' + sumCls + '" data-qb="summary" style="--v:' + Math.min(1, sb.batchSize ? sb.pendingCount / sb.batchSize : 0).toFixed(3) + '" title="' + esc(sumTitle) + '"><u></u>' + esc(sumLabel) + '</button>' + (kit ? '<button type="button" class="qb-kit' + (kit.on ? ' active' : '') + '" data-qb="kit" aria-haspopup="listbox" title="切换预设方案"' + dis + '><i></i><b>' + esc(kit.name) + '</b></button>' : '') + (line ? '<button type="button" class="qb-kit qb-line" data-qb="line" aria-haspopup="listbox" title="' + esc(CARE_TEXT.line.tip) + '"><b>' + esc(line.name) + '</b></button>' : '') + (msg ? '<span class="qb-msg" data-key="' + esc(msg) + '" role="status">' + esc(msg) + '</span>' : '') + '</div>' +
    '<div class="qb-right">' + gear + '<button type="button" class="qb-act" data-qb="fold" title="收起底栏" aria-label="收起底栏">' + QB_ICON_EYE + '</button></div></div>';
}

const quickBar = (() => {
  let qbHost = null;
  let qbRoot = null;
  let qbBusy = false;
  let qbMsg = '', qbSay = null;   // 正在说的那句话；刚切到第几档，名字那一格就写它叫什么
  let qbMsgTimer = null;
  let qbState = { level: 0, bdsm: readBdsmPref(), canWrite: false, isHemini: false };
  let line = null;  // 有两条以上连接配置，底栏才多出这一格
  let kit = null;   // 存过自己的方案，底栏才多出这一格
  let syncQueued = false, fresh = false, seenAt = null;   // fresh：刚写完一条，这一次画出来要依次浮上来

  let chatObs = null;

  function findLatestAiContainer() {
    const chat = D.getElementById('chat');
    if (!chat) return null;
    const allMes = Array.from(chat.querySelectorAll('.mes'));
    let target = null;
    for (let i = allMes.length - 1; i >= 0; i--) {
      const m = allMes[i];
      if (m.getAttribute('is_user') === 'true' || m.getAttribute('is_system') === 'true') continue;
      target = m;
      break;
    }
    if (!target) return null;
    const block = target.querySelector('.mes_block');
    const text = target.querySelector('.mes_text');
    return { mes: target, block, text };
  }

  function unmount() {
    if (qbHost) {
      try { qbHost.remove(); } catch { }
      qbHost = null;
      qbRoot = null;
    }
    try {
      const stale = D.getElementById(QUICKBAR_HOST_ID);
      if (stale) stale.remove();
    } catch { }
  }

  const calm = () => W.matchMedia?.('(prefers-reduced-motion: reduce)').matches || D.body?.classList.contains('reduced-motion');
  // 点下去的效果画在单独一层里，和底栏本身的重画互不相干，不会被冲掉。from 是原来那一档，power 越大越热闹，back 是反着收掉
  function spark(el, { from = null, power = 0, back = false, rose = false, pad = 0 } = {}) {
    if (!qbHost?.isConnected || !el || calm()) return; const fx = qbRoot.getElementById('qb-fx'), o = qbHost.getBoundingClientRect(), r = el.getBoundingClientRect(), k = o.width / (qbHost.offsetWidth || 1) || 1, tone = rose ? ' rose' : '', cx = (r.left + r.width / 2 - o.left) / k, cy = (r.top + r.height / 2 - o.top) / k, w = Math.max(30, r.width / k + pad), h = 30, EASE = 'cubic-bezier(.22,1,.36,1)';
    const put = (cls, css, frames, opt) => { const e = D.createElement('i'); e.className = cls + tone; Object.assign(e.style, css); fx.append(e); const a = e.animate(frames, { easing: EASE, fill: 'both', ...opt }); a.onfinish = a.oncancel = () => e.remove(); };
    const box = { width: w + 'px', height: h + 'px' }, at = `translate(${cx - w / 2}px,${cy - h / 2}px)`;
    if (back) put('fx-lock', box, [{ transform: at, opacity: 1 }, { transform: at + ' scale(1.7)', opacity: 0 }], { duration: 460 });
    else put('fx-lock', box, [{ transform: at + ` scale(${power ? 2.1 : 1.35})`, opacity: 0 }, { transform: at, opacity: 1, offset: .42 }, { transform: at, opacity: 1, offset: .66 }, { transform: at + ' scale(.92)', opacity: 0 }], { duration: power ? 640 : 380 });
    if (!power && !back) return; const y = cy + 12, full = { width: qbHost.offsetWidth + 'px', transformOrigin: cx + 'px 50%' };
    put('fx-line', full, back ? [{ transform: `translateY(${y}px)`, opacity: .8 }, { transform: `translateY(${y}px) scaleX(0)`, opacity: .8 }] : [{ transform: `translateY(${y}px) scaleX(0)`, opacity: 1 }, { transform: `translateY(${y}px)`, opacity: .9, offset: .5 }, { transform: `translateY(${y}px)`, opacity: 0 }], { duration: back ? 420 : 760 }); fx.lastElementChild.style.setProperty('--x', cx);
    if (from) { const a = from.getBoundingClientRect(), x0 = (a.left + a.width / 2 - o.left) / k, d = Math.abs(cx - x0), left = cx < x0; if (d > 2) put('fx-dash' + (left ? ' back' : ''), { width: d + 'px', transformOrigin: left ? '100% 50%' : '0 50%' }, [{ transform: `translate(${Math.min(cx, x0)}px,${y - 1}px) scaleX(0)`, opacity: 1 }, { transform: `translate(${Math.min(cx, x0)}px,${y - 1}px)`, opacity: 1, offset: .45 }, { transform: `translate(${Math.min(cx, x0)}px,${y - 1}px)`, opacity: 0 }], { duration: 520 }); }
    if (power > 2) put('fx-lock', { width: '34px', height: '34px' }, [{ transform: `translate(${cx - 17}px,${cy - 17}px) rotate(135deg) scale(2.6)`, opacity: 0 }, { transform: `translate(${cx - 17}px,${cy - 17}px) rotate(45deg) scale(1.25)`, opacity: 1, offset: .5 }, { transform: `translate(${cx - 17}px,${cy - 17}px) rotate(45deg) scale(1.9)`, opacity: 0 }], { duration: 820 });
    for (let i = 0, n = back ? 0 : 3 + power * 4; i < n; i++) { const a = Math.PI * (1 + (i + Math.random()) / n), far = 16 + Math.random() * (12 + power * 9), s = .5 + Math.random() * .7; put('fx-bit', {}, [{ transform: `translate(${cx - 2}px,${cy + 8}px) scale(${s})`, opacity: 1 }, { transform: `translate(${cx - 2 + Math.cos(a) * far * 1.7}px,${cy + 8 + Math.sin(a) * far}px) rotate(${180 * (i % 2 ? 1 : -1)}deg) scale(0)`, opacity: .9 }], { duration: 480 + Math.random() * 420, delay: 90 + Math.random() * 90, easing: 'cubic-bezier(.15,.7,.3,1)' }); }
  }

  function setFlash(msg, say = null) {
    qbMsg = msg || ''; qbSay = say;
    if (qbMsgTimer) { try { clearTimeout(qbMsgTimer); } catch { } qbMsgTimer = null; }
    render();
    if (qbMsg) {
      qbMsgTimer = setTimeout(() => {
        qbMsg = ''; qbSay = null;
        qbMsgTimer = null;
        render();
      }, 2200);
    }
  }

  function render() {
    if (!qbHost || !qbRoot) return;
    qbHost.classList.toggle('light-ink', detectHostLight()); qbHost.classList.toggle('bare', !D.documentElement.dataset.fortTheme);
    const body = qbRoot.getElementById('qb-wrap');
    if (!body) return; heminiMorph(body, quickBarMarkup(qbState, summaryEngine.getBadge(), false, { folded: readQuickBarFold(), off: !qbState.canWrite, msg: qbMsg, say: qbSay, kit, line }));      // 只改变了的地方，光才滑得过去
    if (fresh && !calm()) body.querySelectorAll('.qb-pane,.qb-sum,.qb-kit,.qb-right').forEach((e, i) => e.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 460, delay: i * 60, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' })); fresh = false;
  }

  async function applyQuickChange(nextLevel, nextBdsm, flashText) {
    if (qbBusy) return false; let liveEnv = null; const diff = {};
    const was = qbState; qbBusy = true; qbState = { ...qbState, level: nextLevel, bdsm: nextBdsm }; setFlash('', nextLevel === was.level ? null : nextLevel);      // 先变过去，存不上再退回来
    try {
      liveEnv = await adapter.load();
      if (!liveEnv || !liveEnv.isHemini || !liveEnv.canWritePrompts) {
        qbState = was; setFlash('当前非 Hemini 预设');
        return false;
      }
      const nextP = { ...liveEnv.prompts };
      applyR18Level(nextP, nextLevel, nextBdsm);
      for (const id of ['hemini_r18_base', 'hemini_r18_gear_1_slow', 'hemini_r18_gear_2_conquest', 'hemini_r18_gear_3_wild', 'hemini_r18_bdsm']) {
        if (!!nextP[id] !== !!liveEnv.prompts[id]) diff[id] = !!nextP[id];
      }
      if (Object.keys(diff).length) {
        await adapter.save(liveEnv, diff, {}, {});
      }
      qbState = { level: nextLevel, bdsm: nextBdsm, canWrite: true, isHemini: true };
      setFlash(flashText, nextLevel === was.level ? null : nextLevel); return true;
    } catch (err) {
      // 开关先改在内存里、再写进文件。文件没写成，内存里的也要退回去，不然底栏写着旧的，下一条回复用的却是新的
      if (Object.keys(diff).length) await adapter.save(liveEnv, Object.fromEntries(Object.keys(diff).map(id => [id, !!liveEnv.prompts[id]])), {}, {}).catch(() => { });
      qbState = was; setFlash('保存失败'); return false;
    } finally {
      qbBusy = false;
      render();
    }
  }

  function ensureHostAttached(slot) {
    if (!qbHost) {
      const stale = D.getElementById(QUICKBAR_HOST_ID);
      if (stale) stale.remove();
      qbHost = D.createElement('div');
      qbHost.id = QUICKBAR_HOST_ID;
      qbRoot = qbHost.attachShadow({ mode: 'open' });
      const st = D.createElement('style');
      st.textContent = QUICKBAR_CSS;
      const wrap = D.createElement('div');
      wrap.id = 'qb-wrap';
      const fx = D.createElement('div'); fx.id = 'qb-fx'; fx.setAttribute('aria-hidden', 'true');
      qbRoot.append(st, wrap, fx);
      qbRoot.addEventListener('click', e => {
        const btn = e.target && e.target.closest ? e.target.closest('[data-qb]') : null;
        if (!btn || btn.disabled) return;
        const act = btn.getAttribute('data-qb') || ''; if (qbBusy && /^(lv\||bdsm|kit)/.test(act)) return;
        if (!act.startsWith('lv|') && !/fold/.test(act)) spark(btn, { rose: act === 'bdsm' && !qbState.bdsm, power: act === 'bdsm' && !qbState.bdsm ? 1 : 0 });
        if (act === 'fold') { writeQuickBarFold(true); render(); return; }
        if (act === 'unfold') { writeQuickBarFold(false); render(); return; }
        if (act === 'panel') { togglePanel(); return; }
        if (act === 'summary') { summaryEngine.openModal(); return; }
        if (act === 'kit') { kitMenu(btn); return; }
        if (act === 'line') { heminiLines.menu(btn); return; }
        if (act.startsWith('lv|')) {
          const n = Number(act.slice(3));
          const b = readBdsmPref();
          spark(btn, { from: qbRoot.querySelector('.qb-lv[aria-checked=true]'), power: n, back: !n, rose: n > 0 });
          const msg = n === 0 ? '下条回复起关闭亲密描写' : n === 3 ? '切至 3 档，' + (b ? '含' : '不含') + ' BDSM' : '切至 ' + n + ' 档，下条回复生效';
          applyQuickChange(n, b, msg);
          return;
        }
        if (act === 'bdsm') {
          const nextB = !qbState.bdsm;
          if (qbState.level === 3) {
            applyQuickChange(3, nextB, nextB ? '已开启 BDSM' : '已关闭 BDSM').then(ok => { if (ok) writeBdsmPref(nextB); });
          } else {
            writeBdsmPref(nextB); qbState.bdsm = nextB;
            setFlash(nextB ? '切至 3 档时含 BDSM' : '切至 3 档时不含 BDSM');
          }
        }
      });
    }
    if (slot.text && slot.block && slot.text.parentNode === slot.block) {
      if (qbHost.parentNode !== slot.block || qbHost.previousElementSibling !== slot.text) {
        slot.text.insertAdjacentElement('afterend', qbHost);
      }
    } else if (slot.block) {
      if (qbHost.parentNode !== slot.block) slot.block.appendChild(qbHost);
    } else if (slot.mes) {
      if (qbHost.parentNode !== slot.mes) slot.mes.appendChild(qbHost);
    }
  }

  async function sync() {
    if (runtimeDisposed) return;
    const slot = findLatestAiContainer();
    if (!slot) { unmount(); return; }
    try {
      const liveEnv = await adapter.load();
      if (runtimeDisposed) return;
      if (!liveEnv || !liveEnv.isHemini) { unmount(); return; }
      const lv = quickR18Level(liveEnv.prompts);
      const bdsm = lv === 3 ? !!liveEnv.prompts.hemini_r18_bdsm : readBdsmPref();
      qbState = { level: lv, bdsm, canWrite: !!liveEnv.canWritePrompts, isHemini: true };
      const s = await heminiKits.status(); if (runtimeDisposed) return; kit = s?.any ? { on: s.on?.id || '', name: s.on?.name || (s.from ? s.from.name + '*' : '方案') } : null; line = heminiLines.status();
      ensureHostAttached(slot);
      const at = (W.SillyTavern?.getContext?.()?.chatId ?? '') + '|' + (slot.mes?.getAttribute('mesid') ?? ''); if (seenAt !== null && at !== seenAt) fresh = true; seenAt = at;
      render();
    } catch { }
  }

  // 点开就是一张清单，点哪份换哪份
  function kitMenu(btn) {
    if (heminiPick.open) return heminiPick.shut(); const l = heminiKits.list().map(k => ({ v: k.id, t: k.name })), b = heminiKits.before && !kit?.on ? [{ v: 'before', t: '切换前的设置' }] : [];
    heminiPick.show(btn, [{ head: '我的方案' }, ...l, ...b, { v: 'manage', t: '管理方案…' }], kit?.on || '', async v => {
      if (v === 'manage') { void openPanel({ tab: 'write', at: 'schemes' }); return; } if (v === kit?.on) return; qbBusy = true; render(); try { const k = await heminiKits.use(v); qbBusy = false; setFlash('已切换为「' + (k?.name || '') + '」，下条回复生效'); } catch (err) { qbBusy = false; setFlash(err?.message || '切换失败'); } sync();
    }, heminiPick.tint());
  }
  function scheduleSync() {
    if (syncQueued || runtimeDisposed) return;
    syncQueued = true;
    setTimeout(() => {
      syncQueued = false;
      sync();
    }, 80);
  }

  function start() {
    const bindChat = () => {
      const chat = D.getElementById('chat');
      if (!chat || typeof W.MutationObserver !== 'function') return false;
      if (chatObs) chatObs.disconnect();
      chatObs = new W.MutationObserver(() => scheduleSync());
      chatObs.observe(chat, { childList: true });
      cleanupFns.push(() => { if (chatObs) { chatObs.disconnect(); chatObs = null; } });
      scheduleSync();
      return true;
    };
    if (!bindChat() && D.body && typeof W.MutationObserver === 'function') {
      const bodyObs = new W.MutationObserver(() => {
        if (runtimeDisposed || bindChat()) bodyObs.disconnect();
      });
      bodyObs.observe(D.body, { childList: true, subtree: true });
      cleanupFns.push(() => bodyObs.disconnect());
    }
    try {
      const ctx = W.SillyTavern && typeof W.SillyTavern.getContext === 'function' ? W.SillyTavern.getContext() : null;
      const es = ctx && ctx.eventSource;
      const et = ctx && ctx.eventTypes;
      if (es && typeof es.on === 'function' && et) {
        const evs = [et.CHARACTER_MESSAGE_RENDERED, et.CHAT_CHANGED, et.MESSAGE_SWIPED, et.MESSAGE_DELETED, et.OAI_PRESET_CHANGED_AFTER, et.CONNECTION_PROFILE_LOADED, et.CONNECTION_PROFILE_CREATED, et.CONNECTION_PROFILE_DELETED, et.CONNECTION_PROFILE_UPDATED].filter(Boolean);
        for (const ev of evs) {
          es.on(ev, scheduleSync);
          cleanupFns.push(() => { try { es.removeListener && es.removeListener(ev, scheduleSync); } catch { } });
        }
      }
    } catch { }
    cleanupFns.push(heminiKits.onChange(scheduleSync), heminiTone.watch(light => qbHost?.classList.toggle('light-ink', light)));      // 换昼夜时当场跟着换
    cleanupFns.push(() => {
      if (qbMsgTimer) { try { clearTimeout(qbMsgTimer); } catch { } qbMsgTimer = null; }
      unmount();
    });
  }

  return { start, sync, unmount, renderOnly: render, flash: setFlash };
})();
