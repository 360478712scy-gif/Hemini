// HEMINI_GUIDE_TEST=sizes。检查触控/鼠标用例以外的窄窗口、横屏、分屏和布局分界点。
// 窗口尺寸按 CSS 像素计。只测布局时关闭过渡，完整的点击与动画另见 guide-host.mjs。
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const sizes = [
  [320,568], [360,640], [375,667], [390,844], [430,932], [568,320], [720,360], [844,390],
  [720,720], [721,680], [768,1024], [1024,600], [1139,680], [1140,700], [1240,868],
  [1280,720], [1366,768], [1440,900], [1920,1080],
];

export async function testSizes({page,calls,errors}) {
  const dir = process.env.HEMINI_SHOTS, before = calls.length, results = [];
  const g = selector => page.locator('#hemini-guide-host '+selector);
  await g('.g-title').waitFor();
  await page.emulateMedia({reducedMotion:'reduce'});
  await g('[data-g="accept"]').click();
  await g('[data-g="tone|dark"]').click();
  await g('[data-g="apply"]').click();
  await g('[data-g="door|float"]').click();
  await g('[data-g="next"]').click();
  await page.locator('#hemini-entry-float button').click();
  await g('[data-step="preference"]').waitFor();
  await g('[data-g="skip"]').click();
  if (dir) fs.mkdirSync(dir,{recursive:true});
  for (const [width,height] of sizes) {
    await page.setViewportSize({width,height});
    await page.waitForTimeout(130);
    const data = await page.evaluate(async ({width,height}) => {
      const panel = document.getElementById('hemini-settings-host').shadowRoot;
      let root;
      const one = s=>root.querySelector(s), btn = k=>one('[data-g="'+k+'"]');
      const rect = n=>n?.getBoundingClientRect();
      const xy = r=>r && [r.x,r.y,r.width,r.height].map(Math.round);
      const initialAlignment = () => {
        const button=panel.querySelector('[data-guide-target]'), b=rect(button), h=rect(one('.g-hair'));
        if (!b || !h || Math.abs(h.x-b.x)>5.5 || Math.abs(h.y-b.y)>5.5 ||
            !button.contains(panel.elementFromPoint(b.x+b.width/2,b.y+b.height/2))) {
          throw Error('分区高亮在进入时未对齐 '+JSON.stringify({width,height,target:xy(b),hole:xy(h)}));
        }
      };
      const click = async n=>{
        const begin = one('dialog:not(.is-section)')?.dataset.step==='preference' && n.dataset.g==='next';
        n.click();
        if (begin) initialAlignment();
        await new Promise(r=>requestAnimationFrame(r));
        if (begin) initialAlignment();
        await new Promise(r=>requestAnimationFrame(r));
        if (begin) initialAlignment();
      };
      const rows = [];
      for (const key of ['', 'narrative','style','intimate','reader','memory','album','engine','wake','tools']) {
        const real = act=>panel.querySelector('[data-act="'+act+'"]');
        real('tab|'+(key||'wake')).click();
        real(key?'pageHelp':'openGuide').click();
        root=panel.getElementById('hemini-guide-host').shadowRoot;
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        for (let n=0;n<12 && root.host.isConnected;n++) {
        const id = one('dialog').dataset.step, card = rect(one('.g-card')), hole = rect(one('.g-hair'));
        const el = one('.g-body'), sheet = one('.g-sheet'), issue = [];
        if (card.x < -.6 || card.y < -.6 || card.right > width+.6 || card.bottom > height+.6) issue.push('弹窗出界');
        if (hole && card.x < hole.right-1 && card.right > hole.x+1 && card.y < hole.bottom-1 && card.bottom > hole.y+1)
          issue.push('遮挡目标');
        if (el.scrollWidth-el.clientWidth > 2 || sheet.scrollWidth-sheet.clientWidth > 2) issue.push('横向溢出');
        if (!['appearance','doors','quick'].includes(id)) {
          if (!hole) issue.push('缺失标注');
          if (el.scrollHeight-el.clientHeight > 1) issue.push('气泡需滚动');
        }
        const gate = id.startsWith('enter-');
        if (one('button.g-no,[data-g="topics"],.g-list,.g-outline')) issue.push('出现多余的导航');
        if (key && panel.querySelector('dialog.hub').dataset.page!==key) issue.push('本页帮助切换了分区');
        // 组合或人物信息排不下时，框内仍要有文案提到的实际控件。
        const subject = id==='people' ? '[data-ledger="relations"] h4' :
          id==='schemes' ? '[data-act="scheme|hardcore"]' : '';
        if (subject) {
          const t = rect(panel.querySelector(subject));
          if (!t || !hole || t.left<hole.left-1 || t.right>hole.right+1 ||
              t.top<hole.top-1 || t.bottom>hole.bottom+1) issue.push('功能标注没有覆盖对应内容');
        }
        if (gate) {
          if (one('.g-hd,.g-ft,[data-g="topics"]')) issue.push('出现多余的页头或导航');
          const target = panel.querySelector('[data-guide-target]');
          if (!target || target.innerText.trim() !== one('h2.g-title')?.textContent) issue.push('分区名与高亮目标不符');
          if (!one('.g-selection:not([hidden]) span')?.textContent) issue.push('未显示当前选择');
          if (!one('[data-g="skip"][aria-label]')) issue.push('缺少退出入口');
          if (card.height>215) issue.push('分区标注过高');
          const line = rect(one('.g-line'));
          if (!line?.width && !line?.height) issue.push('缺少指向线');
          const staff = rect(panel.querySelector('.staff'));
          if (width<=720 ? card.bottom>staff.top+1 : card.left<staff.right-1) issue.push('遮挡其他分区');
        }
        if (id==='writing') {
          const last=panel.querySelector('[data-setting="style5"]');
          const detail=panel.querySelector('#hm-detail'), mark=last.querySelector('.style-mark');
          const first=panel.querySelector('[data-setting="style1"]');
          if (!last || !first || !hole) throw Error('文风列表缺少目标');
          if (rect(mark).bottom>hole.bottom+1) {
            detail.scrollTop+=rect(mark).y+rect(mark).height/2-hole.y-hole.height/2;
            await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))));
          }
          const box=rect(mark), active=rect(one('.g-hair'));
          if (box.y<active.y-1 || box.bottom>active.bottom+1 ||
              !last.contains(panel.elementFromPoint(box.x+box.width/2,box.y+box.height/2))) {
            issue.push('滚动到第五种文风时按钮不可见 '+JSON.stringify([xy(box),xy(active),xy(rect(one('.g-card')))]));
          }
        }
        const act = gate ? panel.querySelector('[data-act="tab|'+id.slice(6)+'"]') : btn('next') || btn('apply');
        if (!act) throw Error(id+' 缺少目标按钮');
        if (gate && btn('next')) issue.push('分区引导出现下一步');
        const b = rect(act);
        if (!b.width || b.left < 0 || b.right > width+1 || b.y < 0 || b.bottom > height+.5) issue.push('按钮出界');
        const e = (gate ? panel : root).elementFromPoint(b.x+b.width/2,b.y+b.height/2);
        if (!act.contains(e)) issue.push('按钮被挡');
        if (gate && (!hole || Math.abs(hole.left-b.left)>5.5 || Math.abs(hole.top-b.top)>5.5 ||
            hole.height < b.height-1 || hole.width < b.width-1)) issue.push('分区框错位');
        if (!gate && width >= 1140 && height >= 520 && hole && card.left < rect(panel.querySelector('dialog.hub')).right)
          issue.push('右栏重叠');
        rows.push({id,issue,card:xy(card),hole:xy(hole),target:xy(b),scroll:el.scrollHeight-el.clientHeight});
        await click(act);
        }
        if (root.host.isConnected) throw Error('引导没有结束 '+key);
      }
      return rows;
    },{width,height});
    results.push({width,height,data});
    if (dir) fs.writeFileSync(path.join(dir,'sweep.json'),JSON.stringify(results,null,1));
    console.log(width,height,data.length,data.filter(r=>r.issue.length).map(r=>r.id+' '+r.issue.join('/')).join(' '));
    assert.deepEqual(data.slice(0,7).map(r=>r.id),['appearance','doors','preference','enter-style','words','quick','finish']);
    assert.equal(data.filter(r=>r.id.startsWith('enter-')).length,1);
    assert.equal(new Set(data.map(r=>r.id)).size,39);
    assert.equal(data.length,41);
  }
  const issues = results.flatMap(({width,height,data})=>
    data.filter(r=>r.issue.length).map(r=>({width,height,...r})));
  assert.deepEqual(issues,[]);
  assert.equal(calls.length,before);
  assert.deepEqual(errors,[]);
  console.log('已检查',results.length,'种窗口尺寸，',results.reduce((n,r)=>n+r.data.length,0),'处布局，引导期间无生成请求。');
}
