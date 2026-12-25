// 真机用例操作设置面板的公用步骤：打开、换分类、选一行、拨开关、几选一、等保存、关闭。
// 各份用例都从这里走，界面以后再改，只需要改这一份。
import assert from 'node:assert/strict';
const HOST = '#hemini-settings-host';

export function panelSteps(page) {
  const all = act => page.locator(HOST + ' [data-act="' + act + '"]');
  const inList = act => page.locator(HOST + ' #hm-list [data-act="' + act + '"]');
  const inCard = act => page.locator(HOST + ' #hm-detail [data-act="' + act + '"]');
  const row = key => page.locator(HOST + ' #hm-list .item[data-setting="' + key + '"]');
  const card = page.locator(HOST + ' #hm-detail');
  const inside = (f, arg) => page.evaluate(([code, arg]) => new Function('root', 'arg', 'return (' + code + ')(root, arg)')(document.getElementById('hemini-settings-host')?.shadowRoot, arg), [f.toString(), arg]);
  const narrow = () => (page.viewportSize()?.width || 1240) <= 760;
  // 手机上说明页盖在清单上面，先收起来
  async function back() {
    if (!await inside(root => !!root?.querySelector('.hub')?.hasAttribute('data-side')) || !await page.locator(HOST + ' .sheet-x').isVisible()) return;
    await page.locator(HOST + ' .sheet-x').click(); await page.waitForTimeout(320);
  }
  async function room(name) {
    await back(); await all('tab|' + name).click();
    assert.equal(await all('tab|' + name).getAttribute('aria-current'), 'page', '没有切到 ' + name);
    const folds = page.locator(HOST + ' #hm-list .cut.fold[aria-expanded=false]');
    for (let i = 0; i < 9 && await folds.count(); i++) await folds.first().click();
    await page.waitForTimeout(260);
  }
  async function open(name) {
    await page.evaluate(async () => { const r = window.__heminiPanelRuntime; await (r.openPanel || r.open)(); });
    await page.locator(HOST + ' #hm-list .item[data-at]').waitFor({ timeout: 8000 });
    // 开场动画放完再点，位置才是准的
    for (let i = 0; i < 40 && await inside(root => !!root.querySelector('.hub[data-opening]')); i++) await page.waitForTimeout(50);
    if (name) await room(name);
  }
  // 已经选中的行再点一次等于拨它的开关，所以电脑上选中了就不再点
  async function look(key) {
    await back(); if (!narrow() && await row(key).getAttribute('data-at') !== null) return;
    await row(key).locator('.item-b').click(); await page.waitForTimeout(narrow() ? 380 : 60);
  }
  const on = async act => await inList(act).first().getAttribute('aria-checked') === 'true';
  async function flip(act) { await back(); await inList(act).first().click(); }
  async function choose(key, act) { await look(key); await inCard(act).click(); }
  // 「打开」类的行：先出说明，再点说明里的按钮；手机上这一行已经选中时，点一下就直接开
  async function enter(key, act) { await look(key); if (await inCard(act).isVisible()) await inCard(act).click(); await page.waitForTimeout(500); }
  async function find(text, key) {
    await back(); if (!await page.locator(HOST + ' input[data-find]').count()) await all('find').click();
    await page.locator(HOST + ' input[data-find]').fill(text); if (!key) return;
    await page.locator(HOST + ' #hm-list .book-item[data-act$="|' + key + '"]').first().click(); await page.waitForTimeout(220);
  }
  // 改动过一会儿自动写进预设，写完状态会从「正在保存」变回来
  async function saved() {
    await page.waitForTimeout(90);
    await page.waitForFunction(() => { const t = document.getElementById('hemini-settings-host')?.shadowRoot?.getElementById('hm-state')?.textContent; return t && !t.includes('正在保存'); }, null, { timeout: 7000 });
    assert.doesNotMatch(await page.locator(HOST + ' #hm-state').innerText(), /失败/);
  }
  async function close() {
    await back(); await all('close').click(); await page.locator(HOST).waitFor({ state: 'detached', timeout: 5000 });
  }
  return { HOST, all, inList, inCard, row, card, inside, back, room, open, look, on, flip, choose, enter, find, saved, close };
}
