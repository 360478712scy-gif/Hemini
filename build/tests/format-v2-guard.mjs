// 掉格式修补（显示部分）的定向测试，离线
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { render, runDisplayRegex } from './pipeline.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function testFormatV2({ preset, check }) {
  const scripts = preset.extensions.regex_scripts;
  const rxId = (n) => `8c14a9f0-31b2-4e7a-9c11-01a5b7d2e${String(n).padStart(3, '0')}`;

  // 1 & 2. 013/014 保持原位和原正则，不破坏结尾 $ 卡片正则与 1.19 chat-css cook()
  {
    const rx14 = scripts.find(s => s.id === rxId(14));
    const rx13 = scripts.find(s => s.id === rxId(13));
    check(rx14.findRegex === '/^/' && rx13.findRegex.startsWith('/^(?='),
      '意见#1/#2：013/014 保持原位和原写法，不破坏 1.19 cook() 也不破坏结尾 $ 卡片正则');
    const tailCard = '正文结束。\n[好感:80]';
    const afterPreset = runDisplayRegex(scripts, tailCard, 0);
    check(/\[好感:(\d+)\]\s*$/.test(afterPreset), '意见#2：结尾锚定正则 /[好感:(\\d+)]\\s*$/ 在预设正则后依然匹配');
  }

  // 让位给卡片自己的标签时，要从 019 里原样抽掉几段；两边写法对不上，卡片的时间栏和心声就会被吃掉
  {
    const line = /const LOOSE = (\{.*\});/.exec(fs.readFileSync(path.join(ROOT, 'src/chat-css.js'), 'utf8'));
    const loose = line && vm.runInNewContext('(' + line[1] + ')'), find = scripts.find(s => s.id === rxId(19)).findRegex;
    check(!!loose && Object.values(loose).flat().length >= 3 && Object.values(loose).flat().every(x => find.includes(x)), '019 与 chat-css.js 里让位用的写法要一致');
  }

  // 12. 显示层 4 处细节（019 保留带属性 mind_veil 隐藏、tidy 开头网页后继续整理、repair 中间小界面不提前闭合 now_plot）
  {
    const badMind = '<mind_veil name="林知夏">秘密内容不应露出</mind_veil>\n正常正文。';
    const outMind = runDisplayRegex(scripts, badMind, 0);
    check(outMind.includes('正常正文。') && !outMind.includes('秘密内容不应露出'),
      '意见#12a：019 只对 clock 放宽，写歪的带属性 <mind_veil> 仍被隐藏不泄密');

    const attrClock = '<clock mode="24h">20:15｜2026年12月25日｜城南茶室｜细雨</clock>\n正文。';
    const rClock = await render(scripts, attrClock, { depth: 0 });
    check(rClock.html.includes('custom-hm-clock') && rClock.html.includes('城南茶室'),
      '意见#12b：016 仍正常渲染带属性 <clock mode="24h">');

    const dispSrc = fs.readFileSync(path.join(ROOT, 'src/display-repair.js'), 'utf8');
    const disp = vm.runInNewContext(dispSrc + '\nHeminiDisplay', { WeakSet, runtimeDisposed: false, W: {}, D: {}, adapter: { getST: () => null }, cleanupFns: [], CORE_SIGNATURE_IDS: [], console });

    const htmlAtHead = '<!DOCTYPE html><html><body>顶部卡片</body></html>\n\n<say name="温岚" gender="女"/>“你好。”';
    const tidiedHead = disp.tidy(htmlAtHead);
    check(tidiedHead.startsWith('<!DOCTYPE html><html><body>顶部卡片</body></html>') && tidiedHead.includes('<say 温岚 女/>“你好。”'),
      '意见#12c：tidy() 遇到开头裸网页时不放弃整理后面的 <say> 标签');

    const fencedHtml = '```html\n<!DOCTYPE html><html><body>示例</body></html>\n```\n<clock mode="24h">20:15｜周五｜港口｜晴</clock>';
    const tidiedFenced = disp.tidy(fencedHtml);
    check(tidiedFenced.includes('<clock>20:15｜周五｜港口｜晴</clock>') && tidiedFenced.includes('```html'),
      '意见#12d：tidy() 先避开代码围栏再处理裸网页');

    const midWidget = '<now_plot>\n前半段正文。\n<StatusBar>状态小卡片</StatusBar>\n后半段正文仍然在剧情里。';
    const repairedMid = disp.repair(midWidget, true);
    check(repairedMid.endsWith('</now_plot>') && !repairedMid.includes('</now_plot>\n<StatusBar>'),
      '意见#12e：repair() 正文中间夹 <StatusBar> 且后方仍有正文时，绝不提前闭合 </now_plot>');

    const cut = disp.repair('<now_plot>\n正文。\n<UpdateVariable>_.set(\'a\',1);', true);
    check(cut === '<now_plot>\n正文。\n</now_plot>\n<UpdateVariable>_.set(\'a\',1);', '回复被截断时，没写完的变量块留在正文框外面，收尾前的换行不丢');
    const bar = disp.repair('<now_plot>\n正文。\n<StatusBar>体力 80</StatusBar>', true);
    check(bar === '<now_plot>\n正文。\n</now_plot>\n<StatusBar>体力 80</StatusBar>', '末尾的状态栏放在正文框外面');
    const many = '<now_plot>\n' + '<status>体力 80</status>\n'.repeat(300) + '她转过身。', t0 = performance.now();
    disp.repair(many, true);
    check(performance.now() - t0 < 200, '很多小块后面接正文时不能卡住页面');
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ver = JSON.parse(fs.readFileSync(path.join(ROOT, 'version.json'), 'utf8'));
  const preset = JSON.parse(fs.readFileSync(path.join(ROOT, 'dist', `${ver.name}-${ver.version}.json`), 'utf8'));
  let pass = 0;
  const fails = [];
  await testFormatV2({ preset, check: (ok, msg) => { if (ok) pass++; else fails.push(msg); } });
  console.log(`V2 十二条意见回归测试：通过 ${pass} 项${fails.length ? '，失败：\n- ' + fails.join('\n- ') : '，全部通过'}`);
  process.exit(fails.length ? 1 : 0);
}
