// 布局只负责替换设置分区、控件和交互。复用正式预设的参数、适配器、底栏、档案、更新器和主题。
import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = file => fs.readFileSync(new URL('./src/' + file, import.meta.url), 'utf8').trimEnd();

export function applyLayout(pc) {
  const labels = JSON.parse(read('interface.json'));
  const copy = JSON.parse(read('guide-copy.json'));
  for (const [key, value] of Object.entries(copy)) {
    assert(/^[A-Za-z][A-Za-z0-9]*$/.test(key) && typeof value === 'string' && value.trim() && !/[<>]/.test(value), '引导文案内容异常 ' + key);
  }
  const entries = read('entrances.js').replace('/* @entry-css */""', () => JSON.stringify(read('entrances.css')));
  const skin = Object.fromEntries(['dark','light','common','palette','native'].map(k=>[k,read('tide/'+k+'.css')]));
  for (const css of Object.values(skin))
    assert(!/@import|url\((?!["']?data:)/i.test(css),'内置主题不能依赖外部资源');
  const appearance = read('tavern-theme.js').replace('/* @tide-css */{}',()=>JSON.stringify(skin))
    .replace('/* @tide-tips */',()=>read('tide/tooltip.js'));
  const route = read('guide-route.js');
  const uses = [read('guide.js'), route, read('guide-setup.js'), read('guide-figures.js'), read('models-ui.js'), read('panel-ui.js'), read('summary-controls.js'), entries, appearance].join('\n');
  for (const [,name] of uses.matchAll(/(?:GUIDE_TEXT|tourCopy)\.([A-Za-z0-9]+)/g)) assert(Object.hasOwn(copy,name),'引导缺文案 ' + name);
  for (const key of ['wand','bar','top','float']) labels[key] = [copy[key+'Title'],copy[key+'Text']];
  labels.album = [copy.album,copy.journal];
  labels.wake = [copy.wake,copy.wakeHint];
  labels.mainRule = [copy.main,copy.mainHelp];
  labels.people = [copy.people,labels.album[1]];
  labels.tavernLook = [copy.hostTitle,copy.colorsHelp];
  for (const [name, pair] of Object.entries(labels)) {
    assert(Array.isArray(pair) && pair.length === 2 && pair.every(s => typeof s === 'string' &&
      s.length <= 110 && !/[<>{}]/.test(s)), '设置文案内容异常 ' + name);
  }
  const model = read('panel-model.js').replace('/* @interface */{}', () => JSON.stringify(labels))
    .replace('/* @guide-copy */{}', () => JSON.stringify(copy));
  const view = read('panel-ui.js');
  const events = read('panel-events.js');
  for (const m of [model, view, events, route, read('protocol-ui.js')].join('\n').matchAll(/(?:titleOf|hintOf)\('([A-Za-z0-9]+)'\)/g))
    assert(Object.hasOwn(labels, m[1]), '缺少设置文案 ' + m[1]);

  const find = mark => {
    const i = pc.indexOf(mark);
    assert(i >= 0 && pc.lastIndexOf(mark) === i, '设置面板接入点已变化 ' + mark);
    return i;
  };
  function replace(from, to) {
    const i = find(from);
    pc = pc.slice(0, i) + to + pc.slice(i + from.length);
  }
  function section(start, end, text) {
    const from = find(start), to = find(end);
    assert(from < to, '设置面板接入顺序已变化');
    pc = pc.slice(0, from) + text + '\n\n' + pc.slice(to);
  }

  section('const MIND_MODES = [', 'const esc = v =>', model);
  replace('quickBar.start();', [entries,appearance,read('summary-controls.js'),'quickBar.start();'].join('\n\n'));
  replace('    item.id = MENU_ITEM_ID;', '    item.id = MENU_ITEM_ID;\n    heminiEntrances.applyWand(item);');
  replace('    Parser.addCommandObject(cmdObj);', '    Parser.addCommandObject(cmdObj);\n    heminiEntrances.registerSlash();');
  replace('// 生命周期回收：', 'try { heminiEntrances.start(); } catch {}\ntry { tavernLook.start(); } catch {}\n\n// 生命周期回收：');
  assert.equal(pc.split('QB_GEAR_BTN +').length,3,'底栏入口数量变化');
  pc = pc.replaceAll('QB_GEAR_BTN +', "(heminiEntrances.has('bar') ? QB_GEAR_BTN : '') +");
  replace("dirtyTabs.add(def.group === 'cot' ? 'engine' : 'tools');",
    "dirtyTabs.add(['001','002','012'].includes(def.id.slice(-3)) ? 'memory' : def.id.endsWith('004') ? 'tools' : 'reader');");
  replace('styleEl.textContent = WINDOW_CSS;', 'styleEl.textContent = WINDOW_CSS + ' + JSON.stringify('\n' + read('lab.css')) + ';');
  replace('foldRx: false, lastEffort:', 'folds: new Set(), find: false, lastEffort:');
  replace('activePanelRefresh = () => { if (!disposed && env && saved && draft) renderAll({ keepScroll: true }); };',
    "activePanelRefresh = scope => { if (disposed || !env || !saved || !draft) return;\n" +
    "  if (scope === 'archive' && !['memory','album'].includes(ui.tab)) return;\n" +
    "  if (root.activeElement?.dataset?.summary === 'customModel') return;\n" +
    "  renderAll({ keepScroll:true }); };");
  const close = '      \'<button type="button" class="close-btn" data-act="close"';
  replace(close, '      \'<button type="button" class="lab-find lab-help" data-act="pageHelp" aria-label="了解本页" title="了解本页">\' + svgIcon(\'help\') + \'<span>了解本页</span></button>\' +\n' +
    '      \'<button type="button" class="lab-find" data-act="find" aria-label="查找设置">\' + svgIcon(\'find\') + \'<span>查找设置</span></button>\' +\n' + close);
  section('function renderBanner()', 'async function commitSave()', view);
  section('function handleAction(act)', '// ── 加载状态并打开', events);
  // 与其他非即时设置共用保存、丢弃、关窗确认。只有字数变动时无需重写酒馆预设。
  replace('  const extraBdsm = bdsmPrefChanged ? 1 : 0;',
    "  const wordsChanged = HeminiWords.changed(saved.words, draft.words);\n" +
    "  if (wordsChanged) dirtyTabs.add('style');\n" +
    "  const extraBdsm = bdsmPrefChanged ? 1 : 0;");
  replace(' + extraBdsm;', ' + extraBdsm + Number(wordsChanged);');
  replace('regexes, bdsmPrefChanged, count, dirtyTabs', 'regexes, bdsmPrefChanged, wordsChanged, count, dirtyTabs');
  replace('  renderAll({ keepScroll: false });\n} catch (err)',
    '  saved.words = HeminiWords.fields(externalProtocol?.getConfig());\n' +
    '  draft.words = { ...saved.words };\n  renderAll({ keepScroll: false });\n} catch (err)');
  replace('  if (diff.count === 0) return true;',
    '  if (diff.count === 0) return true;\n  if (diff.wordsChanged && !validateWords()) return false;');
  replace('    if (diff.bdsmPrefChanged) {',
    '    if (diff.wordsChanged) {\n' +
    '      const updated = externalProtocol.setConfig(wordStatus().patch);\n' +
    '      draft.words = HeminiWords.fields(updated);\n    }\n    if (diff.bdsmPrefChanged) {');
  replace('      bdsmPref: draft.bdsmPref,', '      bdsmPref: draft.bdsmPref,\n      words: { ...draft.words },');
  return pc;
}
