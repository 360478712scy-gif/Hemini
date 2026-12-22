// tests/host-fixture.mjs 创建的出厂配置副本。只操作合成数据，所有模型请求由本地夹具应答。
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';

export async function testGuide({page,guideTest,calls,errors,inspect,preset}) {
  const mobile = guideTest === 'mobile';
  const dest = process.env.HEMINI_SHOTS;
  assert(dest); fs.mkdirSync(dest,{recursive:true});
  const old = !mobile;
  const g = s=>page.locator('#hemini-guide-host '+s);
  const panel = s=>page.locator('#hemini-settings-host '+s);
  const command = key=>g('[data-g="'+key+'"]').first();
  const button = key=>panel('[data-act="'+key+'"]');
  const tap = async locator=>mobile ? locator.tap() : locator.click();
  const act = key=>tap(button(key));
  const item = key=>tap(command(key));
  const initial = await inspect(), before = calls.length;
  const boot = () => page.evaluate(()=>({
    summary:window.__heminiPanelRuntime.getSummaryConfig(),
    params:JSON.stringify(SillyTavern.getContext().chatCompletionSettings.prompts),
    order:JSON.stringify(SillyTavern.getContext().chatCompletionSettings.prompt_order),
    entries:JSON.parse(localStorage.getItem('hemini-panel-entries-v1') || 'null')
  }));
  const initialCfg = await boot();
  let count = 0;
  const summary = () => page.evaluate(()=>window.__heminiPanelRuntime.getSummaryConfig());
  const wait = () => g('.g-title').waitFor({state:'visible',timeout:15000});
  const step = async name => {
    await g('dialog[data-step="'+name+'"]').waitFor({timeout:6000});
    assert.equal(await g('button.g-no,[data-g="topics"],.g-outline,.g-list').count(),0);
  };
  const leave = async () => {
    if (await g('dialog').count()) await item('skip');
    assert.equal(await g('dialog').count(),0);
  };
  const fromPanel = async id => {
    await leave();
    await act('tab|wake');
    await act('openGuide'); await step('appearance');
    if (id==='appearance') return;
    await item('apply'); await step('doors');
    if(id==='doors')return;
    await item('next'); await step('preference');
    if(id==='preference')return;
    await item('next'); await step('enter-style');
    if(id==='enter-style')return;
    await act('tab|style'); await step('words');
    if(id==='words')return;
    await item('next'); await step('quick');
    if(id==='quick')return;
    await item('next'); await step('finish');
    assert.equal(id,'finish');
  };
  const pages = {
    narrative:['schemes','preference','pace','person'],
    style:['writing','words','craft'],
    intimate:['intimateChoice','intimatePrefs'],
    reader:['readTheme','nativeBox','visual','mind','readParts'],
    memory:['archiveAuto','size','memorySend','search','summary'],
    album:['book','people','rule'],
    engine:['generate','retryHelp','reasoning','limit','sampling'],
    wake:['replay','entry'],
    tools:['mode','tools','world','card','updates']
  };
  const details = async (key,id) => {
    await leave();
    await act('tab|'+key); await act('pageHelp');
    for(const n of pages[key]) {
      await step(n);
      if(n===id)return;
      await item('next');
    }
    assert.fail('未找到本页说明 '+id);
  };
  const appearance = () => page.evaluate(()=>{
    const d = document.documentElement, css = getComputedStyle(d);
    const a = document.querySelectorAll('#hemini-tavern-appearance');
    const vars = ['--SmartThemeBodyColor','--SmartThemeChatTintColor','--SmartThemeBlurTintColor'];
    const snapshot = e => {
      const s=getComputedStyle(e);
      return [s.color,s.backgroundColor,s.borderColor,s.width,s.height];
    };
    return { original:[document.querySelector('#themes')?.value,document.querySelector('#custom-style')?.textContent,
        ...vars.map(k=>d.style.getPropertyValue(k))],
      color:css.getPropertyValue('--tide-scheme').trim(),ink:css.getPropertyValue('--SmartThemeBodyColor').trim(),
      chat:snapshot(document.querySelector('#chat')), top:snapshot(document.querySelector('#top-bar')),
      count:a.length,mode:a[0]?.dataset.look,cssSize:a[0]?.textContent.length,
      choice:localStorage.getItem('hemini-panel-theme-v3'), saved:localStorage.getItem('hemini-tavern-appearance-v1')};
  });
  const isLook = async(mode,color,baseline)=>{
    await page.waitForTimeout(300);
    const a=await appearance();
    assert.equal(a.count,mode==='off'?0:1,'只保留一层配色');
    assert.equal(a.mode,mode==='off'?undefined:mode);
    if (mode!=='off') {
      assert.equal(a.color,color);
      assert.notEqual(a.ink,baseline.ink);
      assert.equal(a.cssSize>80000,mode==='tide');
    }
    assert.deepEqual(a.original,baseline.original,'原生主题与 CSS 原样保留');
    return a;
  };
  const picture = async (name, delay=460) => {
    await page.waitForTimeout(delay);
    const guide = g('dialog.g[open]');
    const state = !await guide.isVisible() ? null : await guide.evaluate(el=>{
      const rect = s=>el.querySelector(s)?.getBoundingClientRect();
      const card = rect('.g-card'), hole = rect('.g-hair');
      const view = window.visualViewport, body = el.querySelector('.g-body');
      const xy = r=>r && [r.x,r.y,r.width,r.height].map(Math.round);
      const line = rect('.g-line');
      return {id:el.dataset.step, card:xy(card),hole:xy(hole),arrow:!!(line?.width || line?.height),
        overlap: hole && card.left<hole.right-1 && card.right>hole.left+1 && card.bottom>hole.top+1 && card.top<hole.bottom-1,
        fit:card.x>=-1&&card.y>=-1&&card.bottom<=view.height+1&&card.right<=view.width+1,
        excess:body.scrollWidth-body.clientWidth,scroll:body.scrollHeight-body.clientHeight,
        menu:el.classList.contains('is-menu'),text:el.querySelector('#guide-title').textContent};
    });
    await page.screenshot({path:path.join(dest,name+'.png')});
    if (state) {
      assert(state.fit && state.excess<=1 && !state.overlap, name + ' ' + JSON.stringify(state));
      assert(!state.menu); {
        if (!['appearance','invitation','doors','quick'].includes(state.id)) assert(state.hole, name + ' 无定位框 ' + JSON.stringify(state));
        else assert(!state.hole, '独立开关页不应在背景暴露目标');
        if (!['appearance','invitation','doors','quick'].includes(state.id))
          assert(state.scroll<=1, name + ' 说明被截断 ' + JSON.stringify(state));
        if (state.id === 'preference') assert(state.hole[3] >= 42, '应高亮代笔选项，不能只圈刻度');
        if (state.id.startsWith('enter-')) assert(state.arrow, name + ' 分区指引线未显示');
      }
    }
    console.log(name,JSON.stringify(state));
    count++;
  };
  try {
    await wait();
    await picture('00-invite',510);
    const seen=()=>page.evaluate(()=>localStorage.getItem('hemini-guide-seen-v4'));
    assert.equal(await seen(),null);
    if (old) {
      await step('invitation');
      assert.match(await g('.g-body').innerText(),/建议|推荐/);
      await item('skip');
      assert.equal(await seen(),'1');
      assert.deepEqual(await boot(),initialCfg);
      await page.reload({waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>window.__heminiPanelRuntime?.getProtocol?.());
      await page.waitForTimeout(3250);
      assert.equal(await g('dialog').count(),0);
      await page.evaluate(()=>localStorage.removeItem('hemini-guide-seen-v4'));
      await page.reload({waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>window.__heminiPanelRuntime?.getProtocol?.());
      await wait();
      await step('invitation');
      await item('accept');
    }
    await step('appearance');
    assert.equal(await g('.g-tone').count(),2);
    assert.equal(await g('.g-look').count(),3);
    const start = await appearance();
    assert.equal(start.count,0);
    await item('tone|light');await item('look|colors');
    const light = await isLook('colors','light',start);
    assert.deepEqual(light.chat.slice(3),start.chat.slice(3),'同步配色不移动聊天位置');
    assert.equal(light.saved,start.saved);
    assert.equal(light.choice,start.choice);
    await picture('01-light');
    await item('preview');await picture('01-preview');
    await item('unpreview');await item('tone|dark');await item('look|tide');
    const dark = await isLook('tide','dark',start);
    assert.notEqual(dark.chat[0],light.chat[0],'同步切换真实聊天区的文字颜色');
    await picture('01-dark');
    await item('preview');await picture('01-tide');
    await page.keyboard.press('Escape');
    await item('skip');
    assert.equal(await page.evaluate(()=>localStorage.getItem('hemini-guide-seen-v4')),'1');
    assert.deepEqual(await isLook('off','',start),start,'关闭试色完整恢复');
    assert.deepEqual(await boot(),initialCfg);
    await page.evaluate(()=>window.__heminiPanelRuntime.openGuide());
    await wait();
    const landing = await boot();
    await item('tone|light');await item('look|tide');await picture('01-setup');
    await item('apply');
    const applied = await isLook('tide','light',start);
    assert.equal(applied.saved,'tide');
    assert.equal(applied.choice,'light');
    await step('doors'); await picture('02-doors');
    const sw = async id=>(await command('door|'+id).getAttribute('aria-checked'))==='true';
    assert(await sw('bar') && await sw('wand') && !await sw('top') && !await sw('float'));
    assert.equal(await g('.g-doormap').count(),4);
    await item('door|top'); await item('door|float');
    assert.deepEqual((await boot()).params,landing.params);
    for (const key of ['wand','bar','top','float']) assert(await sw(key));
    const entries=(await boot()).entries;
    for (const key of ['wand','bar','top','float']) assert(entries[key]);
    await item('next'); await step('intro'); await picture('02-intro');
    assert.equal(await command('next').count(),0);
    await tap(page.locator('#hemini-entry-float button'));
    await step('preference');
    await picture('03-preference');
    const baseline=await boot();
    const agency=panel('[data-setting="agency"] [aria-checked="true"]');
    const previous=await agency.getAttribute('data-act');
    const changed=previous.endsWith('_strict') ? 'agency|hemini_agency_semi' : 'agency|hemini_agency_strict';
    await act(changed);
    assert.equal(await agency.getAttribute('data-act'),changed);
    await item('next'); await step('enter-style');
    assert.equal(await command('next').count(),0);
    assert.equal(await g('h2').textContent(),'文风');
    assert.equal(await g('.g-ft').count(),0);
    assert.equal(await button('tab|style').getAttribute('data-guide-target'),'');
    await picture('04-style');
    if (!mobile) {
      await page.keyboard.press('ArrowRight');
      await step('enter-style');
    }
    await act('tab|style'); await step('words'); await picture('05-words');
    await item('prev'); await step('preference');
    assert.equal(await agency.getAttribute('data-act'),changed);
    // 提前点对下一分区时直接进入字数设置，重复点击当前分区也能继续。
    await act('tab|narrative'); await step('preference');
    await act('tab|style'); await step('words');
    await act('tab|style'); await step('words');
    await item('prev'); await step('preference');
    assert.equal(await agency.getAttribute('data-act'),changed);
    await act(previous);
    assert.deepEqual(await boot(),baseline);
    await item('next');await act('tab|style');
    await step('words');
    const countToggle='prompt|hemini_word_count_2000';
    await act(countToggle);
    await g('.g-body p').filter({hasText:'打开「回复篇幅」'}).waitFor();
    assert.equal(await panel('[data-word="min"]').count(),0);
    await act(countToggle);
    await panel('[data-word="min"]').waitFor();
    const linked = await button('wordLink').getAttribute('aria-pressed');
    const minField=panel('[data-word="min"]'), maxField=panel('[data-word="max"]');
    const originalRange=[await minField.inputValue(),await maxField.inputValue()];
    await act('wordLink'); await picture('05-words-toggle');
    assert.notEqual(await button('wordLink').getAttribute('aria-pressed'),linked);
    await act('wordLink');
    await minField.fill('0');await item('next');await step('words');
    assert(await panel('#word-hint.word-error').isVisible());
    await minField.fill('1200');
    if (linked!=='true') await maxField.fill('1900');
    assert.equal(await maxField.inputValue(),'1900');
    const checkStyle=async expected=>{
      await item('prev');await item('next');await step('enter-style');
      assert.match(await g('.g-selection').innerText(),expected);
      assert.equal(await g('.g-selection b').textContent(),'待保存');
      await act('tab|style');await step('words');
    };
    await checkStyle(/1200～1900 字/);
    await act('prompt|hemini_word_count_2000');await checkStyle(/未指定字数/);
    await act('prompt|hemini_word_count_2000');
    await minField.fill(originalRange[0]);
    if(linked!=='true')await maxField.fill(originalRange[1]);
    assert.equal(await maxField.inputValue(),originalRange[1]);
    await item('next');await step('quick');await picture('06-quick');
    assert.equal(await g('.g-option [role=switch]').count(),5);
    await item('next');await step('finish');await picture('07-finish');
    await item('next');
    assert(!await g('dialog').count());
    assert.deepEqual(await boot(),baseline,'仅浏览引导不改其他设置');
    assert.deepEqual(await panel('[data-act^="tab|"]').evaluateAll(ns=>ns.map(n=>n.dataset.act.slice(4))), Object.keys(pages));
    for (const [key,items] of Object.entries(pages)) {
      await act('tab|'+key);
      const scroll=await panel('#hm-detail').evaluate(n=>n.scrollTop);
      await act('pageHelp');
      for (const id of items) {
        await step(id);
        assert.equal(await panel('dialog.hub').getAttribute('data-page'),key);
        assert((await g('.g-title').innerText()).trim().length>1);
        assert((await g('.g-body p').innerText()).trim().length>4);
        await picture('08-'+key+'-'+id,360);
        if (id==='writing') {
          const covered = await panel('.style-row').evaluateAll(ns=>{
            const root=ns[0].getRootNode();
            const guide=root.getElementById('hemini-guide-host').shadowRoot;
            const hole=guide.querySelector('.g-hair').getBoundingClientRect();
            return ns.filter(el=>{
              const {x,y,width,height}=el.querySelector('.style-mark').getBoundingClientRect();
              return y<hole.top-1 || y+height>hole.bottom+1 || !el.contains(root.elementFromPoint(x+width/2,y+height/2));
            }).map(el=>el.dataset.setting);
          });
          assert.deepEqual(covered,[],'常用屏幕的五个文风选择框均需露出且可点击');
          const active=await panel('.style-row[aria-checked=true]').getAttribute('data-setting');
          await tap(panel('[data-setting="style5"]'));await step('writing');
          assert.equal(await panel('[data-setting="style5"]').getAttribute('aria-checked'),'true');
          await tap(panel('[data-setting="'+active+'"]'));await step('writing');
        }
        await item('next');
      }
      assert(!await g('dialog').count());
      assert(await button('pageHelp').isVisible());
      assert.equal(await panel('#hm-detail').evaluate(n=>n.scrollTop),scroll);
    }
    assert.deepEqual(await boot(),baseline,'查看全部分区不改任何选择');
    await act('find'); await act('pageHelp');await step('mode');
    await page.keyboard.press('Escape');assert(await button('pageHelp').isVisible());
    await details('wake','entry');
    const has = async id=>(await button('entry|'+id).getAttribute('aria-checked'))==='true';
    const repeat=Number(process.env.HEMINI_GUIDE_RAPID || 4);
    for (let i=0; i<repeat; i++) {
      await details('wake','entry');
      for (const k of ['float','top']) {
        await act('entry|'+k);
        assert.equal(await has(k), i%2===1,'本页帮助后漏点 '+k+' 第 '+(i+1)+' 轮');
      }
    }
    if (repeat%2) for (const k of ['float','top']) await act('entry|'+k);
    await picture('13-entries');
    await fromPanel('quick');
    const checked = async id => (await command('pref|'+id).getAttribute('aria-checked')) === 'true';
    const hidden = await checked('native');
    await item('pref|native');
    assert.equal(await checked('native'),!hidden);
    await item('pref|native');
    assert.equal(await checked('native'),hidden);
    for(const [id,key] of [['retry','apologyRetry'],['deepWorld','deepWorld'],['keepState','keepState']]) {
      assert.equal(await checked(id),initial.config[key]);
      await item('pref|'+id);
      assert.equal(await checked(id),!initial.config[key]);
      assert.equal((await inspect()).config[key],!initial.config[key]);
      await item('pref|'+id);
      assert.equal((await inspect()).config[key],initial.config[key]);
    }
    await item('pref|auto');
    assert((await summary()).autoEnabled);
    assert(await checked('auto'));
    await picture('14-quick-active');
    await details('memory','search');
    await panel('#hm-detail').evaluate(el => el.scrollTop=0);
    await command('locate').waitFor({state:'visible'});
    await item('locate');
    await command('locate').waitFor({state:'hidden'});
    await picture('14-active');
    await details('memory','size');
    assert.equal(await button('archive|auto').getAttribute('aria-checked'),'true');
    const size = (await summary()).batchSize;
    await act('archive|batchSize|2');
    assert.equal((await summary()).batchSize,size+2);
    await act('archive|batchSize|-2');
    await details('album','book'); await act('openSummary');
    await page.locator('#hemini-summary-host dialog[open]').first().waitFor();
    await page.keyboard.press('Escape');
    await wait();
    await details('memory','search');
    await act('protocol|models');
    const m=selector=>page.locator('#hemini-models-host '+selector);
    const mbtn=key=>m('[data-model="'+key+'"]');
    const field=(kind,k)=>m('[data-connection="'+kind+'-'+k+'"]');
    assert(await m('dialog').isVisible());
    const beforeModel = await page.evaluate(()=>localStorage.getItem('hemini-retrieval-v1'));
    await tap(mbtn('cloud'));
    assert.equal(await field('rank','url').inputValue(),'https://api.siliconflow.cn/v1/rerank');
    assert.equal(await field('embed','model').inputValue(),'BAAI/bge-m3');
    assert.equal(await m('[data-model-toggle="rank"]').getAttribute('aria-checked'),'false');
    await picture('17-cloud');
    for(const key of ['cloud','local']) {
      const guide=m('[data-manual="'+key+'"]');
      await tap(guide.locator('summary'));
      assert.equal(await guide.locator('li').count(),3);
      assert.match(await guide.innerText(),key==='cloud' ? /密钥/ : /127\.0\.0\.1/);
      await guide.evaluate(el=>el.scrollIntoView({block:'start'}));
      await picture('17-step-'+key);
      assert(await m('main').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await tap(guide.locator('summary'));
    }
    const silicon = 'https://api.siliconflow.cn/**', tests = [];
    // 两条云端测试都由浏览器就地应答，密钥为临时占位值。
    await page.route(silicon, async route=>{
      const req = route.request(), data=req.postDataJSON();
      assert.equal(req.method(),'POST');
      assert.equal(req.headers().authorization,'Bearer synthetic-test-do-not-copy');
      assert(!req.headers().cookie && !req.headers().referer);
      const path = new URL(req.url()).pathname;
      tests.push(path);
      if (path==='/v1/embeddings') {
        assert.equal(data.model,'BAAI/bge-m3'); assert.deepEqual(data.input,['旧渡口']);
        await route.fulfill({json:{data:[{index:0,embedding:[0,1]}]}});
      } else {
        assert.equal(path,'/v1/rerank');
        assert.equal(data.model,'BAAI/bge-reranker-v2-m3'); assert.equal(data.query,'旧渡口');
        await route.fulfill({json:{results:[{index:0,relevance_score:.84}]}});
      }
    });
    await tap(mbtn('save'));
    assert.match(await m('#models-msg').innerText(),/密钥/);
    await tap(m('[data-test="embed"]'));
    assert.equal(tests.length,0);
    assert.equal(await page.evaluate(()=>localStorage.getItem('hemini-retrieval-v1')),beforeModel);
    await field('embed','key').fill('synthetic-test-do-not-copy');
    await tap(m('[data-model-toggle="rank"]'));
    await field('rank','key').fill('synthetic-test-do-not-copy');
    for(const kind of ['embed','rank']) {
      await tap(m('[data-test="'+kind+'"]'));
      await m('[data-response="'+kind+'"]').filter({hasText:'已连接'}).waitFor({timeout:3000});
    }
    assert.deepEqual(tests,['/v1/embeddings','/v1/rerank']);
    await page.unroute(silicon);
    await tap(mbtn('bge'));
    assert.equal(await field('rank','key').inputValue(),'');
    assert.equal(await field('embed','key').inputValue(),'');
    assert.equal(await field('rank','url').inputValue(),'http://127.0.0.1:17331/v1/rerank');
    assert.equal(await field('rank','model').inputValue(),'BAAI/bge-reranker-v2-m3');
    assert.equal(await page.evaluate(()=>localStorage.getItem('hemini-retrieval-v1')),beforeModel);
    await m('.detail').evaluate(el=>el.scrollTop=0);
    await picture('18-bge');
    const links=await m('a').evaluateAll(links=>links.map(el=>[el.href,el.target,el.rel]));
    assert(links.length===4 && links.every(([url,target,rel])=>url.startsWith('https://') && target==='_blank' && rel.includes('noreferrer')));
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText:async s=>{window.__testCopy=s;}
    }}));
    await tap(m('[data-agent="copy"]'));
    const clip=await page.evaluate(()=>window.__testCopy);
    assert(clip.includes('bge-m3')&&clip.includes('17331')&&!clip.includes('synthetic-test'));
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:null}));
    await tap(m('[data-agent="copy"]'));
    assert(await m('textarea').isVisible());
    assert.equal(await m('textarea').inputValue(),clip);
    await tap(mbtn('close'));
    await wait();
    assert.equal(await g('dialog').getAttribute('data-step'),'search');
    await details('engine','generate'); await act('protocol|open|health');
    await page.locator('#hemini-protocol-host dialog[open]').first().waitFor();
    await page.keyboard.press('Escape');
    await wait();
    await details('tools','world');
    await picture('18-world');
    await act('protocol|flag|deepWorld');
    assert.equal((await inspect()).config.deepWorld,!initial.config.deepWorld);
    await act('protocol|flag|deepWorld');
    await item('next'); await step('card');
    const rule = button('regex|8c14a9f0-31b2-4e7a-9c11-01a5b7d2e004');
    assert.equal(await rule.getAttribute('aria-label'),'反代文本兼容');
    assert.equal(await rule.getAttribute('aria-checked'),'false');
    await picture('18-compat-off');
    await leave();
    assert(!await g('dialog').count());
    assert.equal(await page.evaluate(()=>localStorage.getItem('hemini-guide-seen-v4')),'1');
    await act('close');
    assert.deepEqual((await inspect()).config,initial.config,'关闭引导保留实际选过的值');
    await picture('19-doors');
    await testDoors({page,panel,act,button,item,g,picture,tap,summary,mobile,details,fromPanel,step});
    assert.equal(calls.length,before);
    assert(!errors.length,JSON.stringify(errors));
    console.log('引导与入口通过',guideTest,count,'张图，实际触控模式',await page.evaluate(()=>navigator.maxTouchPoints),'未触发生成');
  } catch(err) {
    await page.screenshot({path:path.join(dest,'debug.png')});
    console.log('引导检查中断',JSON.stringify({count,errors}));
    throw err;
  }
}
async function testDoors({page,panel,act,button,item,g,picture,tap,summary,mobile,details,fromPanel,step}) {
  const state=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('hemini-panel-entries-v1')));
  const float=page.locator('#hemini-entry-float button'), top=page.locator('#hemini-entry-top button');
  const bar=page.locator('#hemini-quickbar-host [data-qb="panel"]');
  const checkMain=async()=>{
    await panel('dialog.hub[open]').waitFor({state:'visible'});
    assert.equal(await panel('dialog.hub[open]').count(),1);
    await button('tab|wake').waitFor();
  };
  for (const k of [float,top,bar]){
    await tap(k);await checkMain();await act('close');
  }
  await tap(page.locator('#extensionsMenuButton'));
  await tap(page.locator('#hemini_ext_menu_item'));
  await checkMain();
  await act('tab|wake');
  await act('entry|bar');
  assert(!await bar.count());
  assert(await page.locator('#hemini-quickbar-host [data-qb="summary"]').count());
  await act('entry|wand'); await act('entry|float'); await act('entry|top');
  assert.equal(await top.count(),0);
  assert.equal(await float.count(),0);
  assert((await page.locator('#hemini_ext_menu_item').evaluate(el=>el.hidden)));
  if (!(await state()).top) {
    await act('close');
    await page.evaluate(async()=>await window.SillyTavern.getContext().executeSlashCommandsWithOptions('/hemini'));
    await checkMain(); await act('tab|wake');
    await act('entry|top');
  }
  for (const k of ['bar','float','wand']) await act('entry|'+k);
  assert(await bar.count()===1 && await float.count()===1 && await top.count()===1);
  await act('close');
  const r=await float.boundingBox();
  assert(r.width>=44 && r.height>=44);
  if(!mobile || page.context().browser()?.browserType().name() === 'webkit') {
    await page.mouse.move(r.x+12,r.y+14);await page.mouse.down();
    await page.mouse.move(5,214,{steps:16});await page.mouse.up();
  } else {
    const cdp=await page.context().newCDPSession(page);
    const send=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y,id:1}]});
    await send('touchStart',Math.round(r.x+28),Math.round(r.y+20));
    await send('touchMove',110,284);await send('touchMove',24,210);await send('touchEnd');
    await cdp.detach();
  }
  assert.equal((await state()).side,'left');
  assert(!await panel('dialog').count(),'拖动不会误打开');
  await float.press('ArrowRight');assert.equal((await state()).side,'right');
  await tap(top);
  await checkMain();await act('tab|reader');await act('prompt|addon_guided_options');
  assert(await button('save').isEnabled());
  await details('memory','search');
  await act('protocol|models');await page.keyboard.press('Escape');
  await g('[data-step="search"]').waitFor();
  await page.keyboard.press('Escape');
  await checkMain(); assert(await button('save').isEnabled() && await button('pageHelp').isVisible());
  await fromPanel('enter-style'); await item('skip');
  assert(!await g('dialog').count());
  assert(!await panel('.hub[data-guide-section],[data-guide-target]').count());
  await checkMain(); assert(await button('save').isEnabled() && await button('openGuide').isVisible(),
    '退出引导应保留原面板和未保存的改动');
  await fromPanel('finish');
  await picture('20-save');
  assert.match(await g('.g-body').innerText(),/保存并应用/);
  await page.keyboard.press('Escape');
  assert(await button('save').isEnabled());
  await act('tab|memory');
  assert.equal(await button('archive|auto').getAttribute('aria-checked'),'true');
  await act('archive|auto');assert(!(await summary()).autoEnabled);
  await act('openSummary');
  await tap(page.locator('#hemini-summary-host [data-sa="close"]'));
  assert(await button('save').isEnabled());
  await act('protocol|models');
  await page.keyboard.press('Escape');assert(await button('save').isEnabled());
  await act('tab|engine');
  await act('protocol|open|health');
  await tap(page.locator('#hemini-protocol-host [data-p="close"]'));
  assert(await button('save').isEnabled());
  await act('discard');
  assert(!await button('save').isEnabled());
  await page.evaluate(()=>{
    const ctx=window.SillyTavern.getContext();
    window.__guideTest={chat:ctx.chat.slice(),store:ctx.chatMetadata.hemini_summary};
    for(let i=0;i<10;++i) ctx.chat.push({is_user:false,is_system:false,mes:'模拟楼层'+i,name:'示例'});
    ctx.chatMetadata.hemini_summary={
      volumes:Array.from({length:8},(_,i)=>({from:i+1,to:i+1,summary:i===7?'第八卷摘要示例。':'纪要第'+(i+1)+'卷',pinned:i===0})),
      ledger:{timePlace:'周四下午 · 会议室',relations:'陈明 · 同事，负责会务',promises:'明早一起核对会议记录。',inventory:'会议记录一份。',blindspots:'<img src=x onerror=alert(1)>未公开的内容。'}
    };
  });
  await act('tab|album');
  const text=await panel('#hm-detail').innerText();
  for(const detail of ['第八卷摘要','陈明 ·','明早一起','会议记录','纪要第7卷']) assert(text.includes(detail),detail);
  assert(!text.includes('未公开的内容'));
  assert(!await panel('#hm-detail img').count());
  await picture('20-album',3050);
  await tap(panel('details[data-fold="mainRule"] summary'));
  assert((await panel('details[data-fold="mainRule"] .album-text').innerText()).length>50);
  await act('albumPage|1');
  assert((await panel('#hm-detail').innerText()).includes('纪要第1卷'));
  await page.evaluate(()=>{
    const ctx=window.SillyTavern.getContext();
    ctx.chat.splice(0,ctx.chat.length,...window.__guideTest.chat);ctx.chatMetadata.hemini_summary=window.__guideTest.store;
    delete window.__guideTest;
  });
  const checkAlignment = async () => {
    const rows = await panel('.door-row').evaluateAll(rows=>rows.map(row=>{
      const [a,b,c] = [...row.children].map(el=>el.getBoundingClientRect());
      const r = row.getBoundingClientRect();
      return { clear:a.right<=b.left && b.right<=c.left && c.right<=r.right+1 &&
        Math.abs((a.top+a.bottom)-(c.top+c.bottom))<3, width:row.clientWidth, key:row.dataset.setting };
    }));
    assert(rows.length===4 && rows.every(x=>x.clear),JSON.stringify(rows));
  };
  await act('tab|wake'); await checkAlignment(); await picture('21-wake');
  await act('tab|reader'); await act('theme|light'); await act('tab|wake');
  await fromPanel('quick'); await picture('21-light'); await item('skip');
  await act('tab|reader'); await act('theme|dark'); await act('tab|wake');
  for(const [width,height] of (mobile ? [[320,568],[430,932],[844,390]] : [[768,650],[1024,610]])) {
    await page.setViewportSize({width,height});
    await fromPanel('quick');
    await picture('22-'+width+'-quick');
    for (let n=0;n<6 && await g('.g-more').isVisible();n++) {
      await item('scroll'); await page.waitForTimeout(440);
    }
    assert(!await g('.g-more').isVisible(),'滚动需能查看末行');
    await item('skip'); await checkMain(); await checkAlignment();
  }
  await page.setViewportSize(mobile ? {width:390,height:844} : {width:1440,height:900});
  await fromPanel('words');
  const min=panel('[data-word="min"]');
  const original=await min.inputValue(), before=await panel('[data-word="max"]').inputValue();
  await min.fill('1500');
  await item('next'); await item('next');
  await tap(button('save'));
  await g('.g-title').filter({hasText:'设置完成'}).waitFor({timeout:5000});
  await step('finish');
  assert.match(await g('.g-body').innerText(),mobile ? /问号/ : /了解本页/);
  assert.match(await g('.g-body').innerText(),/入口/);
  await picture('23-saved');
  await item('next');
  await g('dialog').waitFor({state:'detached'});
  assert(!await button('save').isEnabled());
  await act('tab|style');
  assert.equal(await min.inputValue(),'1500');
  await min.fill(original);
  await panel('[data-word="max"]').fill(before);await act('save');
  assert(!await button('save').isEnabled());
  await act('close');
}
