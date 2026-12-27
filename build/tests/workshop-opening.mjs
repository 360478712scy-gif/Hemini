// 隔离酒馆打开工坊的逐帧检查。测试页启用常规动画，已同意工坊条款，清单至少含一件公开作品。
// 由宿主测试在 boot() 后调用 await checkOpening(page)，选完显示偏好、关闭工坊后再调一次。
// 两次分别覆盖清单到达前的加载页，以及已有作品、开门时直接展示货架的路径。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 只看标题和货架的透明度，无法发现整个窗口被裁掉、同色底层缺失。
export function verifyCover(samples) {
  let last = 0;
  for (const {ms, clip, panel, background} of samples) {
    assert.equal(clip, 'none', ms + 'ms 出现整窗裁切');
    assert(background && !['transparent','rgba(0, 0, 0, 0)'].includes(background), ms + 'ms 工坊底层透明');
    assert(panel >= last - .01, ms + 'ms 窗口淡入中途反向');
    last = panel;
  }
  assert(last >= .99 && samples.at(-1).floor >= .99, '工坊及其底层未完全显示');
}

export function verifyOpening(samples) {
  verifyCover(samples);
  for (const [key, label] of [['title','作品标题'],['all','分类栏'],['card','作品封面'],['lamp','货架灯']]) {
    let peak = 0;
    for (const row of samples) {
      const opacity = row[key]?.[1];
      if (opacity == null) continue;
      assert(peak - opacity < 10, label + '在 ' + row.ms + 'ms 从 ' + peak + '% 回落到 ' + opacity + '%');
      peak = Math.max(peak, opacity);
    }
    assert(peak >= 99, label + '未显示完成，请检查清单是否就绪');
  }
  return samples.length;
}

export async function checkOpening(page) {
  const samples = await page.evaluate(async () => {
    const start = performance.now(), frames = [];
    document.querySelector('#hemini-nav-shop').click();
    const root = document.querySelector('#hemini-shop-host').shadowRoot;
    const dialog = root.querySelector('dialog.mall');
    const opacity = selector => {
      const el = root.querySelector(selector);
      return el && [selector, Math.round(100 * Number(getComputedStyle(el).opacity))];
    };
    return new Promise(resolve => {
      function frame() {
        const ms = Math.round(performance.now() - start);
        const panel = getComputedStyle(dialog), floor = getComputedStyle(dialog, '::backdrop');
        frames.push({ ms, clip: panel.clipPath, panel: Number(panel.opacity),
          floor: Number(floor.opacity), background: floor.backgroundColor,
          title: opacity('.h-say h2'), all: opacity('.aisle'), card: opacity('.g-box'), lamp: opacity('.case .c-b') });
        if (ms < 2000) requestAnimationFrame(frame);
        else resolve(frames);
      }
      requestAnimationFrame(frame);
    });
  });
  return verifyOpening(samples);
}

// 也可回放隔离宿主记录。node tests/workshop-opening.mjs 路径/*.json
if (process.argv[1]?.endsWith('/workshop-opening.mjs')) {
  assert(process.argv.length > 2, '请传入逐帧记录或从隔离宿主调用 checkOpening(page)');
  for (const path of process.argv.slice(2)) console.log(path, verifyOpening(JSON.parse(readFileSync(path, 'utf8'))), '帧通过');
}
