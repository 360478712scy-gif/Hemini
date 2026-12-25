// ── 正文的字体和行距 ── 字体是这台设备上装着的，所以只记在这个浏览器里。样式表里用 var(--hemini-body-…) 取
const heminiType = (() => {
  const KEY = 'hemini-body-type-v1', el = D.createElement('style'); el.id = 'hemini-body-type'; let now = { font: 'auto', line: 'mid' };
  const FONT = { sans: '"PingFang SC","HarmonyOS Sans SC","MiSans","Source Han Sans SC","Noto Sans SC","Microsoft YaHei UI","Microsoft YaHei",sans-serif', serif: '"Songti SC","Source Han Serif SC","Noto Serif SC","Noto Serif CJK SC","STSong","SimSun",serif', kai: '"Kaiti SC","STKaiti","KaiTi","BiauKai","AR PL UKai CN",serif' }, LINE = { tight: '1.68', loose: '2.05' };
  const items = { font: [option('auto', 'fontAuto'), option('sans', 'fontSans'), option('serif', 'fontSerif'), option('kai', 'fontKai')], line: [option('tight', 'lineTight'), option('mid', 'lineMid'), option('loose', 'lineLoose')] };
  try { const v = JSON.parse(W.localStorage.getItem(KEY)); for (const k of ['font', 'line']) if (items[k].some(x => x.id === v?.[k])) now[k] = v[k]; } catch { }
  function lay() { const css = (FONT[now.font] ? '--hemini-body-font:' + FONT[now.font] + ';' : '') + (LINE[now.line] ? '--hemini-body-line:' + LINE[now.line] + ';' : ''); el.textContent = css ? ':root{' + css + '}' : ''; if (css && !el.isConnected) D.head.append(el); }
  cleanupFns.push(() => el.remove()); lay();
  return { items, get: k => now[k], all: () => ({ ...now }), set(k, v) { if (!items[k]?.some(x => x.id === v) || now[k] === v) return; now = { ...now, [k]: v }; try { W.localStorage.setItem(KEY, JSON.stringify(now)); } catch { } lay(); } };
})();
