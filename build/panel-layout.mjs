// 把底稿里的旧面板换成新面板。底稿的参数、存取、亲密档计算、归档与协议引擎照旧复用，这里只换外壳、页面、引导和底栏。
import fs from 'node:fs';
import assert from 'node:assert/strict';

// 颜色只有一份 language.json，和酒馆主题共用；样式里的 /*@LANG night*/ 会换成整套变量（见 浮城酒馆主题/UI语言.md）
const LANG = JSON.parse(fs.readFileSync(new URL('./src/language.json', import.meta.url), 'utf8'));
const lang = css => css.replace(/\/\*@LANG (\w+)\*\//g, (_, m) => { assert(LANG[m], '没有这套颜色 ' + m); return Object.entries(LANG[m]).map(([k, v]) => '--' + k + ':' + v + ';').join(''); });
// 装了浮城主题时，面板里的光标跟着换；没装就是系统光标
const CUR = { default: 'default', pointer: 'pointer', grab: 'grab', grabbing: 'grabbing', crosshair: 'cross', 'ew-resize': 'ew', 'not-allowed': 'no', text: 'text' }, cursors = css => css.replace(/cursor:\s*([a-z-]+)(?=\s*[;}])/g, (m, k) => CUR[k] ? `cursor:var(--cur-${CUR[k]},${k})` : m);
const read = file => { const s = fs.readFileSync(new URL('./src/' + file, import.meta.url), 'utf8').trimEnd(); return file.endsWith('.css') ? cursors(lang(s)) : s; };

export function applyLayout(pc, sample) {
  const labels = JSON.parse(read('interface.json'));
  const copy = JSON.parse(read('guide-copy.json'));
  for (const [key, value] of Object.entries(copy)) {
    assert(/^[A-Za-z][A-Za-z0-9]*$/.test(key) && typeof value === 'string' && value.trim() && !/[<>]/.test(value), '引导文案内容异常 ' + key);
  }
  for (const key of ['nav','wand','bar','top','float']) labels[key] = [copy[key+'Title'],copy[key+'Text']];
  labels.tavernLook = [copy.hostTitle,copy.lookSay];
  // 酒馆主题的两张预览图
  const skinArt = Object.fromEntries(['night','paper'].map(k => [k, 'data:image/avif;base64,' + fs.readFileSync(new URL('./src/theme-art/' + k + '.avif', import.meta.url)).toString('base64')]));
  for (const [name, item] of Object.entries(labels)) {
    assert(Array.isArray(item) && (item.length === 2 || item.length === 3) && item.every(s => typeof s === 'string' &&
      s.length <= 110 && !/[<>{}]/.test(s)), '设置文案内容异常 ' + name);
  }

  const entries = read('entrances.js').replace('/* @entry-css */""', () => JSON.stringify(read('entrances.css'))).replace('/* @nav-css */""', () => JSON.stringify(read('nav.css')));
  const skin = Object.fromEntries(['dark','light','common','palette','native'].map(k=>[k,read('tide/'+k+'.css')]));
  for (const css of Object.values(skin))
    assert(!/@import|url\((?!["']?data:)/i.test(css),'内置主题不能依赖外部资源');
  const appearance = read('tavern-theme.js').replace('/* @tide-css */{}',()=>JSON.stringify(skin))
    .replace('/* @tide-tips */',()=>read('tide/tooltip.js'));

  const pieces = Object.fromEntries(['room','pages','sides','guide','events'].map(k => [k, read('panel-' + k + '.js')]));
  const tour = JSON.parse(read('tour-copy.json'));
  for (const [id, step] of Object.entries(tour)) for (const s of Object.values(step).flatMap(v => typeof v === 'object' && !Array.isArray(v) ? Object.values(v) : v)) assert(typeof s === 'string' && s.trim() && s.length <= 150 && !/[<>{}]/.test(s), '引导气泡文案异常 ' + id);
  pieces.guide = pieces.guide.replace('/* @tour-copy */{}', () => JSON.stringify(tour));
  const panel = Object.entries(pieces).reduce((out, [k, code]) => {
    assert.equal(out.split('/* @panel-' + k + ' */').length, 2, '面板外壳缺少接入点 ' + k);
    return out.replace('/* @panel-' + k + ' */', () => code);
  }, read('panel-shell.js'));
  const sampleCode = read('sample.js').replace('/* @sample-text */{}', () => JSON.stringify(JSON.parse(read('sample-text.json'))))
    .replace('/* @sample-parts */{}', () => JSON.stringify(sample.parts))
    .replace('/* @sample-css */""', () => JSON.stringify(sample.css + '\n' + read('sample.css')));
  const model = read('panel-model.js').replace('/* @interface */{}', () => JSON.stringify(labels))
    .replace('/* @guide-copy */{}', () => JSON.stringify(copy));

  // 用到的文案必须真的有，拼错键名时在构建里就停下。
  assert(read('theme-install.js').includes('/* @skin-art */{}'), '拓展包预览图没有接入点');
  const install = read('theme-install.js').replace('/* @skin-art */{}', () => JSON.stringify(skinArt)) + '\n\n' + read('pack-ask.js').replace('/* @pack-text */{}', () => JSON.stringify(JSON.parse(read('pack-text.json')))).replace('/* @pack-css */""', () => JSON.stringify(read('news.css') + '\n' + read('pack-ask.css')));
  const uses = [panel, model, sampleCode, entries, appearance, install, read('models-ui.js'), read('protocol-ui.js'), read('summary-controls.js')].join('\n');
  for (const [,name] of uses.matchAll(/(?:GUIDE_TEXT|tourCopy)\.([A-Za-z0-9]+)/g)) assert(Object.hasOwn(copy,name),'引导缺文案 ' + name);
  for (const [,key] of uses.matchAll(/(?:titleOf|hintOf|moreOf)\('([A-Za-z0-9]+)'\)/g)) assert(Object.hasOwn(labels,key),'缺少设置文案 ' + key);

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
  section('const CSS = `', '// ── 生成无缝织纹纸底', 'const WINDOW_CSS = ' + JSON.stringify(read('shell.css') + '\n' + read('windows.css') + '\n' + read('win-skin.css') + '\n' + read('float-win.css') + '\n' + read('float-phone.css')) + ';\n' +
    'const PANEL_CSS = ' + JSON.stringify(read('system.css').replace('/* @coach */', () => read('coach.css')) + '\n' + read('phone.css')) + ';\n// 数字字体是 Outfit 的子集，Copyright 2021 The Outfit Project Authors，SIL Open Font License 1.1（https://openfontlicense.org）\nconst NUM_FONT = ' + JSON.stringify('data:font/woff2;base64,' + fs.readFileSync(new URL('./src/num.woff2', import.meta.url)).toString('base64')) + ';');
  section('// ── 生成无缝织纹纸底', 'function togglePanel() {', [read('morph.js'), read('panel-stage.js'), read('panel-fx.js'), read('panel-form.js'), read('panel-holo.js'), read('panel-sound.js'), '// 动静大的四种声音是录好的（src/sounds/，由浮城主题的“录音效.cjs”录出），不用在打开面板的那一下现场合成\nconst HEMINI_TAPES = ' + JSON.stringify(Object.fromEntries(['open', 'close', 'window', 'shut'].map(n => [n, 'data:audio/ogg;base64,' + fs.readFileSync(new URL('./src/sounds/' + n + '.ogg', import.meta.url)).toString('base64')]))) + ';\nheminiSound.tapes(n => HEMINI_TAPES[n] || \'\');', read('panel-pick.js'), read('kits.js'), sampleCode, panel].join('\n\n'));
  section('const QUICKBAR_CSS = `', 'quickBar.start();', read('quick-bar.js').replace('/* @quick-bar-css */""', () => JSON.stringify(read('quick-bar.css'))));
  // 创意工坊：两张街景（黑色版、白色版）。作品都在线上，这里只有分类、类型和条例；条例和后台用同一份（workshop-server/src/terms.js）
  const [night, dayPic] = ['street-night', 'street-day'].map(f => 'data:image/avif;base64,' + fs.readFileSync(new URL('./src/workshop-art/' + f + '.avif', import.meta.url)).toString('base64')), rules = JSON.parse(read('workshop-rules.json')); assert(rules.cats.length === rules.hues.length && rules.cats.length === rules.inside.length, '工坊的分类对不上');
  const put = (t, a, b) => { assert(t.includes(a), '工坊脚本里找不到 ' + a.slice(0, 40)); return t.replace(a, () => b); };
  // 面板里直接用原名；工坊的书盒、转台也有 .ring、.b-t 这些名字，所以放到面板外面用时一律加上 co- 前缀
  const coachCss = read('coach.css').replace(/\.(spot|ring|tap|bub)\b/g, '.co-$1').replace(/\.b-(?=[a-z])/g, '.co-b-');
  const coach = read('panel-coach.js') + '\n' + put(put(read('coach.js'), '/* @coach-text */{}', JSON.stringify(JSON.parse(read('coach-text.json')))), '/* @coach-css */""', JSON.stringify(coachCss + '\n.coach { --num: "Hemini Num", "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei UI", system-ui, sans-serif; --serif: "Hemini Num", "PingFang SC", "HarmonyOS Sans SC", "MiSans", "Microsoft YaHei UI", "Microsoft YaHei", system-ui, sans-serif; position: fixed; inset: 0; width: 100vw; height: 100dvh; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; overflow: hidden; background: none; color: var(--ink); pointer-events: none; font-family: var(--sans); } .coach > .co-spot, .coach > .co-bub { pointer-events: auto; }'));
  // 工坊界面分成几份写，拼进 workshop.js 里标好的位置
  const shopCode = Object.entries({ data: 'workshop-data', drafts: 'work-drafts', box: 'workshop-box', pages: 'workshop-pages', look: 'workshop-look', gallery: 'work-gallery', studio: 'work-studio' }).reduce((t, [k, f]) => put(t, '/* @' + k + ' */', read(f + '.js')), read('workshop.js'));
  const shop = [coach, read('cloud.js'), ...['work-assets','work-images','work-charx','work-entries','work-input','works-split'].map(n => read(n+'.js').replace(/^import .*$/gm, '').replace(/^export /gm, '')), read('work-layer.js'), read('work-native.js'), read('works.js'), read('workshop-street.js')].join('\n\n') + '\n\n' + put(put(put(put(shopCode, '/* @shop-terms */{}', JSON.stringify(JSON.parse(read('workshop-terms.json')))), '/* @shop-street */{}', JSON.stringify({ night, day: dayPic })), '/* @shop-works */{ cats: [], hues: [], kinds: {}, inside: [], caps: {} }', JSON.stringify(rules)), '/* @shop-css */""', JSON.stringify(['workshop.css', 'work-studio.css', 'workshop-phone.css'].map(read).join('\n') + '\n' + coachCss));
  replace('quickBar.start();', [entries,shop,install,appearance,read('summary-controls.js'),'quickBar.start();\nheminiBarGuide.schedule();'].join('\n\n'));
  replace('    item.id = MENU_ITEM_ID;', '    item.id = MENU_ITEM_ID;\n    heminiEntrances.applyWand(item);');
  replace("      e.preventDefault();\n      e.stopPropagation();\n      try { menu.style.display = 'none'; } catch { }\n      togglePanel();", "      // 点击让它冒上去，酒馆才会自己收起菜单、并记得已经收了；不然下次要点两下\n      if (e.type === 'keydown') { e.preventDefault(); D.documentElement.click(); }\n      togglePanel();");
  // /hemini 打开面板；后面跟着方案的名字，就直接换成那一份（快速回复里也能用）
  replace("      callback: () => {\n        togglePanel();\n        return '';\n      },\n      helpString: '打开或关闭 Hemini 预设设置面板',", "      callback: async (_, value) => {\n        const name = String(value ?? '').trim();\n        if (!name) { togglePanel(); return ''; }\n        const kit = heminiKits.find(name);\n        if (!kit) { W.toastr?.warning('没有名为「' + name + '」的方案', 'Hemini'); return ''; }\n        try { await heminiKits.use(kit.id); quickBar.flash('已切换为「' + kit.name + '」，下条回复生效'); return kit.name; } catch (err) { W.toastr?.warning(err?.message || '切换失败', 'Hemini'); return ''; }\n      },\n      helpString: '打开或关闭 Hemini 设置面板。后面写上方案名称，则直接切换到该预设方案，例如 /hemini 夜谈',");
  replace('    Parser.addCommandObject(cmdObj);', '    Parser.addCommandObject(cmdObj);\n    heminiEntrances.registerSlash();');
  replace('// 生命周期回收：', 'try { heminiEntrances.start(); } catch {}\ntry { cleanupFns.push(heminiForm.start({ ready: () => heminiHolo.prime(\'hub\') })); cleanupFns.push(() => heminiSound.end()); } catch {}\ntry { tavernLook.start(); } catch {}\n\n// 生命周期回收：');
  replace("dirtyTabs.add(def.group === 'cot' ? 'engine' : 'tools');",
    "dirtyTabs.add(['001','002','012'].includes(def.id.slice(-3)) ? 'memory' : def.id.endsWith('004') ? 'engine' : ['020','021','022','023','024'].includes(def.id.slice(-3)) ? 'write' : 'reader');");
  replace('  const extraBdsm = bdsmPrefChanged ? 1 : 0;',
    "  const wordsChanged = HeminiWords.changed(saved.words, draft.words);\n  if (wordsChanged) dirtyTabs.add('style');\n  const extraBdsm = bdsmPrefChanged ? 1 : 0;");
  replace(' + extraBdsm;', ' + extraBdsm + Number(wordsChanged);');
  replace('regexes, bdsmPrefChanged, count, dirtyTabs', 'regexes, bdsmPrefChanged, wordsChanged, count, dirtyTabs');
  replace("if (bdsmPrefChanged) dirtyTabs.add('intimate');", "if (bdsmPrefChanged) dirtyTabs.add('style');");
  return pc;
}
