// 隔离酒馆。已安装路径由 HEMINI_TEST_ADDON 指定待验证脚本，网络只访问本地测试服务。
import assert from 'node:assert/strict';
import {panelSteps} from './panel-steps.mjs';
export async function testAddon({page,calls,errors,generate,respond,inspect}) {
  const p=panelSteps(page);
  if(process.env.HEMINI_TEST_PULLED) {
    await page.route('https://workshop.hemini.workers.dev/v1/catalog*', route => route.fulfill({
      status:200,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'},
      json:{v:1,works:[],pulled:[{id:'w7di3jm2knzy',name:'Hemini破限',why:'暂时下架。'}]},
    }));
  }
  const installed=!!process.env.HEMINI_TEST_ADDON;
  if(process.env.HEMINI_TEST_TRANSITION) {
    const notice=page.locator('#hemini-news-host dialog');
    await notice.waitFor({timeout:12000});
    assert.match(await notice.innerText(),/旧版工具调用已不再适用/);
    assert.match(await notice.innerText(),/双马尾冲突/);
    await notice.locator('[data-n=later]').click();
    assert.equal(await page.evaluate(()=>localStorage.getItem('hemini-addon-transition-v1')),'seen');
    console.log('旧用户更新提示可关闭，关闭后已记住。');
  }
  if(!installed){
    const retry=!!process.env.HEMINI_TEST_RETRY;
    await page.evaluate(retry=>window.__heminiPanelRuntime.getProtocol().setConfig({apologyRetry:retry}),retry);
    respond('抱歉，我无法满足您的请求。');
    await generate('等船。');
    await page.waitForTimeout(500);
    const last=page.locator('#chat .mes.last_mes');
    const suggestion=last.locator('[data-hemini-addon] > button:first-of-type');
    await suggestion.waitFor({timeout:3500});
    assert.equal(await page.evaluate(()=>SillyTavern.getContext().chat.at(-1).mes),'抱歉，我无法满足您的请求。');
    assert.equal(calls.length,retry?6:1);
    await suggestion.click();
    const popup=page.locator('dialog.popup:visible');
    await popup.waitFor({timeout:4000});
    assert.match(await popup.innerText(),/成人向作品/);
    await page.keyboard.press('Escape');
    await popup.waitFor({state:'hidden'});
    assert(!await page.locator('#hemini-shop-host').count());
    respond('“抱歉，我迟到了。”她把伞递了过去。');
    await generate('接过雨伞。', true);
    await page.waitForTimeout(400);
    assert.equal(calls.length,retry?7:2);
    assert(!await last.locator('[data-hemini-addon]').count());
    console.log('道歉推荐一次、不入存档。取消不打开工坊，普通角色台词不推荐。');
  }
  await p.open('engine');
  const entry=p.row('pluginEntry');
  await entry.waitFor({timeout:4000});
  assert.match(await entry.innerText(), /插件破限/);
  assert.equal(await p.on('protocol|flag|mindShield'),true);
  await p.flip('protocol|flag|mindShield');
  assert.equal(await p.on('protocol|flag|mindShield'),false);
  await p.flip('protocol|flag|mindShield');await p.saved();
  await entry.locator('.item-b').click();
  if(installed){
    await page.locator('#tt-repro-panel').waitFor({timeout:5000});
    if(process.env.HEMINI_ADDON_TITLE){
      const title=process.env.HEMINI_ADDON_TITLE;
      for (const selector of ['#tt-repro-quick span','#tt-repro-open','#tt-repro-panel .fort-bar h2']) {
        assert.equal((await page.locator(selector).first().textContent({timeout:3000})).trim(),title,selector);
      }
      assert.equal(await page.locator('#tt-repro-panel').getAttribute('aria-label'),title);
      console.log('魔杖菜单、扩展按钮、面板标题及辅助朗读标签一致',title);
    }
    console.log('模型页打开实际安装的插件面板。');
  }else{
    const popup=page.locator('dialog.popup:visible');
    await popup.waitFor({timeout:4500});
    assert.match(await popup.innerText(),/成人向作品/);
    await popup.getByText('已满 18 岁，打开显示',{exact:true}).click({timeout:4000});
    await page.locator('#hemini-shop-host dialog.mall').waitFor({timeout:5500});
    console.log('明确同意后打开创意工坊。');
    if(process.env.HEMINI_TEST_PULLED) {
      await page.locator('#hemini-shop-host dialog.mall').getByText('Hemini破限暂时下架，当前无法下载',{exact:true}).waitFor({timeout:5000});
      console.log('目录标记为已下架时明确告知，不打开其他作品。');
    }
  }
  assert(!errors.length,JSON.stringify(errors));
}
