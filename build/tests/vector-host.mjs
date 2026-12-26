// 仅使用 host-fixture 的一次性账号和本地接口替身。
import assert from 'node:assert/strict';
import path from 'node:path';

export async function testVectorOffer({page,errors,mobile,preset,retrievalCalls,panel}) {
  const offer = page.locator('#hemini-ask-host dialog[open]');
  const archive = page.locator('#hemini-summary-host dialog[open]');
  const models = page.locator('#hemini-models-host dialog[open]');
  const sa = key => archive.locator('[data-sa="'+key+'"]:visible').first();
  const marker = 'hemini-vector-offer';
  const present = () => page.evaluate(k=>SillyTavern.getContext().accountStorage.getItem(k),marker);
  const shot = async name => {
    await page.waitForTimeout(770);
    if (process.env.HEMINI_SHOTS) await page.screenshot({path:path.join(process.env.HEMINI_SHOTS,name+'.png')});
  };
  const visible = async node => {
    const rect = await node.boundingBox(), win = page.viewportSize();
    assert(rect && rect.width && rect.height && rect.x>=-1 && rect.y>=-1 &&
      rect.x+rect.width<=win.width+1 && rect.y+rect.height<=win.height+1, JSON.stringify(rect));
  };
  await offer.waitFor({timeout:24000});
  assert.match(await offer.innerText(), /推荐开启向量化召回/);
  await shot('vector-suggest');
  for (const css of ['.verdict.yes','.verdict.no']) {
    const action = offer.locator(css);
    await visible(action);
    assert.equal((await action.innerText()).trim(), css.endsWith('yes')?'去配置':'暂不开启');
  }
  assert.equal(await offer.getAttribute('aria-describedby'),'hm-ask-lead');
  await visible(offer.locator('.cp-n'));
  const hint=await offer.locator('.cp-n').boundingBox(), action=await offer.locator('.verdict.no').boundingBox();
  assert(hint.y>=action.y+action.height-1);
  if (mobile) {
    const orig=page.viewportSize();
    for (const viewport of [{width:320,height:568},{width:568,height:320}]) {
      await page.setViewportSize(viewport);
      await visible(offer.locator('h2')); await visible(offer.locator('.verdict.no'));
    }
    await page.setViewportSize(orig);
  }
  assert.equal(await present(),'1');
  assert.equal(retrievalCalls.length,0);
  await offer.locator(mobile?'.verdict.no':'.verdict.yes').click();
  await offer.waitFor({state:'detached'});
  if (!mobile) {
    await models.waitFor(); await shot('vector-setup');
    assert.equal(await models.locator('.mw-way').count(),3);
    await page.keyboard.press('Escape');
  }
  await models.waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>localStorage.getItem('hemini-retrieval-v1')),null);
  assert.equal(retrievalCalls.length,0);
  await panel.open('memory');
  const items = await page.locator('#hemini-settings-host #hm-list .item[data-setting]').evaluateAll(l=>l.map(e=>e.dataset.setting));
  assert.equal(items.filter(k=>k==='semantic').length,1);
  assert.equal(items[items.indexOf('auto')+1],'semantic');
  await shot('vector-row');
  await panel.enter('manual','openSummary');
  await sa('tab|settings').click();
  await shot('vector-archive');
  const titles = await archive.locator('.sum-cfg .set-title b').allTextContents();
  assert.deepEqual(titles.slice(0,3),['自动归档','向量化召回','归档模型']);
  await visible(sa('models'));
  await sa('models').click(); await models.waitFor();
  assert.equal(await archive.count(),1);
  await shot('vector-from-archive');
  await models.locator('[data-model=close]').click();
  await models.waitFor({state:'detached'});
  assert.equal(await archive.getAttribute('data-tab'),'settings');
  await visible(sa('models'));
  await sa('models').click(); await models.waitFor();
  await page.keyboard.press('Escape');
  await models.waitFor({state:'detached'});
  assert.equal(await archive.getAttribute('data-tab'),'settings');
  await page.keyboard.press('Escape');
  await archive.waitFor({state:'detached'});
  assert.equal(await page.locator('#hemini-settings-host').count(),1);
  await panel.close();
  assert.equal(retrievalCalls.length,0);
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.SillyTavern?.getContext?.()?.characters?.length>0 && !document.querySelector('#loader')?.offsetParent,null,{timeout:60000});
  assert.equal(await present(),'1');
  const inject = async () => {
    await page.addScriptTag({content:preset.extensions.tavern_helper.scripts[0].content});
    await page.waitForFunction(()=>window.__heminiPanelRuntime?.getProtocol?.()?.retrievalState);
  };
  if (!await page.evaluate(()=>!!window.__heminiPanelRuntime?.getProtocol?.())) await inject();
  await page.waitForTimeout(3500);
  assert.equal(await offer.count(),0);
  await page.evaluate(({marker,mobile})=>{
    window.__heminiPanelRuntime.dispose();
    SillyTavern.getContext().accountStorage.removeItem(marker);
    localStorage.removeItem(marker);
    localStorage.setItem('hemini-retrieval-v1',JSON.stringify({embed:{on:mobile,url:mobile?'http://127.0.0.1:17331/v1':'https://example.invalid/v1',model:'saved-vector'}}));
  },{marker,mobile});
  await inject();
  await page.waitForFunction(k=>SillyTavern.getContext().accountStorage.getItem(k)==='1',marker);
  assert.equal(await page.evaluate(()=>window.__heminiPanelRuntime.getProtocol().retrievalState().embed),mobile);
  assert.equal(await offer.count(),0);
  assert.equal(retrievalCalls.length,0);
  assert.deepEqual(errors,[]);
  console.log('向量入口、推荐、取消与返回、整页重载、已有连接免提示均通过',mobile?'手机':'电脑');
}
