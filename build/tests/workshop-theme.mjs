// 直接跑打包器所用的预览和安装源码，不读用户资料，也不需要浏览器。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { heminiAssets as A } from '../src/work-assets.js';
import { heminiInput as I } from '../src/work-input.js';
import { heminiSplit as S } from '../src/works-split.js';

const source = f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');
let style;
const host = vm.createContext({
  heminiAssets:A, heminiEntries:{}, TABS:[], cleanupFns:[], runtimeDisposed:false,
  esc:String, num:String,
  D:{ createElement:()=>({}), head:{append(node){style=node;}} },
  // 浏览器会接受 var() 作为延迟解析的颜色。即使 supports 全收，工坊也要过滤。
  W:{CSS:{supports:name=>name==='color'}},
});
const look = vm.runInContext(source('workshop-look.js') + '\nlook',host);
const layer = vm.runInContext(source('work-layer.js').replace('/* @workshop-base */{}','{prompts:[]}') + '\nheminiWorkLayer',host);
const preview = v => look.one({kind:'theme',content:JSON.stringify(v)}, 'color', 0);
async function install(v) {
  await layer.apply([{it:{id:'sample'}, kind:'theme', i:0, v}]);
  return style.textContent;
}
const valid = ['#fff','#1D3B','#00abff','#12345678','transparent','currentColor','rebeccapurple','  Azure  ',
  'rgb(1, 2, 3)','rgba(0, 35, 99, 0.3)','RGB(10% 30% 50% / .4)','hsl(220, 20%, 45%)','hsla(132deg,90%,70%,.5)',
  'hwb(.3turn 30% 10%)','lab(52.2% 40 45)','lch(50 27 35deg / 20%)','oklab(.5 -.02 .08)','oklch(72% 0.1 180)',
  'color(display-p3 .5 .4 .1 / .6)','color(srgb-linear 0 0 .2)'];
const invalid = [null,42,{},['#333'],'', 'inherit','unset','unknown','###','#12345','#aabbccddff','red!important',
  'var(--n)','vAr(--t,blue)','url(https://invalid.test/p)','var(--x, url(https://invalid.test/x.png))',
  'rgb(1 2 3 / var(--a))','rgb(0 0 0 / .5 / .4)','rgb(0 1)','hsl(0 90% 20% 1)','color(other 1 2 3)',
  'rgb(1, 2, bad)','rgb(1 2 3) url(x)','color-mix(in srgb,red,var(--x))','env(foo)','image-set(url(x) 2x)',
  'v\\61r(--x)','red;--x:url(x)','red}body{color:black','red/*','blue" onload="test'];
for (const v of valid) {
  const theme=Object.freeze({name:'例',main_text_color:v});
  assert.equal(A.themeColor(v), v);
  assert.deepEqual(A.inspect('theme',theme),theme);
  assert.ok(preview(theme).includes('--t:'+v+'"'), v);
  assert.ok((await install(theme)).includes('--SmartThemeBodyColor:'+v+' !important'),v);
}
for (const v of invalid) {
  const theme=Object.freeze({name:'例',main_text_color:v,chat_tint_color:'#021'});
  assert.equal(A.themeColor(v),'');
  assert.equal(A.inspect('theme',theme).main_text_color,'');
  const ui=preview(theme), css=await install(theme);
  assert.ok(ui.includes('--g:#021') && !ui.includes('--t:'), String(v));
  assert.equal(css, ':root{--SmartThemeChatTintColor:#021 !important}\n');
}
const custom_css='.demo{color:var(--author-defined)}';
const old = Object.freeze({name:'旧主题',main_text_color:'var(--danger)',border_color:'#666',font_scale:1.25,custom_css});
const cleaned = A.inspect('theme', old);
assert.equal(old.main_text_color,'var(--danger)');
assert.deepEqual(cleaned,{...old,main_text_color:''});
assert.equal((await install(old)),':root{--SmartThemeBorderColor:#666 !important;--fontScale:1.25 !important}\n'+custom_css);
const exported = I.convert('old.json',JSON.stringify(old),old);
assert.equal(exported.kind,'theme');
assert.deepEqual(JSON.parse(exported.content),cleaned);
assert.ok(S.fits('theme',exported.content));
assert.deepEqual(A.inspect('theme',{name:'纯样式',custom_css}),{name:'纯样式',custom_css});
assert.equal(A.inspect('theme',{name:'错',custom_css:42}),null);
const bundled=S.pieces('pack',JSON.stringify({items:[{kind:'theme',content:JSON.stringify(old)}]}));
assert.equal(A.inspect('theme',JSON.parse(bundled[0].content)).main_text_color,'');
host.W.CSS.supports=()=>false;
assert.ok(!preview({name:'例',main_text_color:'#abc'}).includes('--t:'));
assert.equal(await install({name:'例',main_text_color:'#abc'}),':root{}\n');
console.log('工坊配色校验通过，'+valid.length+' 种普通值、'+invalid.length+' 种异常值，包含真实预览和安装函数、旧主题、独立样式与组合包。');
