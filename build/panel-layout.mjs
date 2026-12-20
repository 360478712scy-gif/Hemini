// 布局只负责替换设置分区、控件和交互。复用正式预设的参数、适配器、底栏、档案、更新器和主题。
import fs from 'node:fs';
import assert from 'node:assert/strict';

const read = file => fs.readFileSync(new URL('./src/' + file, import.meta.url), 'utf8').trimEnd();

export function applyLayout(pc) {
  const labels = JSON.parse(read('interface.json'));
  for (const [name, pair] of Object.entries(labels)) {
    assert(Array.isArray(pair) && pair.length === 2 && pair.every(s => typeof s === 'string' &&
      s.length <= 110 && !/[<>{}]/.test(s)), '设置文案内容异常 ' + name);
  }
  const model = read('panel-model.js').replace('/* @interface */{}', () => JSON.stringify(labels));
  const view = read('panel-ui.js');
  const events = read('panel-events.js');
  for (const m of [model, view, events, read('protocol-ui.js')].join('\n').matchAll(/(?:titleOf|hintOf)\('([A-Za-z0-9]+)'\)/g))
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
  replace("dirtyTabs.add(def.group === 'cot' ? 'engine' : 'tools');",
    "dirtyTabs.add(['001','002','012'].includes(def.id.slice(-3)) ? 'memory' : def.id.endsWith('004') ? 'tools' : 'reader');");
  replace('styleEl.textContent = WINDOW_CSS;', 'styleEl.textContent = WINDOW_CSS + ' + JSON.stringify('\n' + read('lab.css')) + ';');
  replace('foldRx: false, lastEffort:', 'folds: new Set(), find: false, lastEffort:');
  const close = '      \'<button type="button" class="close-btn" data-act="close"';
  replace(close, '      \'<button type="button" class="lab-find" data-act="find" aria-label="查找设置">\' + svgIcon(\'find\') + \'<span>查找设置</span></button>\' +\n' + close);
  section('function renderBanner()', 'async function commitSave()', view);
  section('function handleAction(act)', '// ── 加载状态并打开', events);
  return pc;
}
