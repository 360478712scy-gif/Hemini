// 只跑工坊入口的实际代码。无需登录，使用假清单，不访问网络或玩家的脚本。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../src/workshop.js', import.meta.url), 'utf8');
const section = (a, b) => {
  const i = source.indexOf(a), j = source.indexOf(b, i);
  assert.ok(i >= 0 && j > i);
  return source.slice(i, j);
};
const prefs = { visibility: { guest: false } };
let answer = null, confirmations = 0, saves = 0, opened = 0, notices = 0, panel = 0;
let scriptEntry, native, selected;
const scripts = [], ctx = {
  extensionSettings: { tavern_helper: { script: { scripts } } },
  POPUP_RESULT:{ AFFIRMATIVE:1 },
  Popup:{ show:{ confirm: async title => {
    confirmations++;
    assert.equal(title, '该插件是成人向作品，是否打开成人向作品显示？');
    return answer;
  } } },
  getExtensionManifest: () => native,
};
const me = {}, items = [], ui = {v:'browse',cat:5,addon:true};
const env = {
  runtimeDisposed:false, heminiWorks:{get:()=>null}, adapter:{ getST:()=>ctx }, heminiCloud:{me},
  W:{toastr:{info:()=>notices++}}, D:{getElementById:id=>id===scriptEntry?{click:()=>panel++}:null},
  restore:()=>prefs, persist:()=>saves++, show:t=>{assert.equal(t.v,'browse');assert(t.addon);opened++;},
  shown:()=>items, open:id=>{selected=id;}, ui, heminiAssets:{category:()=>5}
};
const addon = runInNewContext([
  'let data;', section('  const viewerId =', '  function show(to'),
  'const heminiShop={showAddon};',source.slice(source.indexOf('const heminiAddon =')),
  section('    function locateAddon()', '    ui.tell ='),
  '({ ...heminiAddon, locateAddon, setId(id) { heminiAddon.workId=id; } })'
].join('\n'), env);
assert(!addon.installed());
await addon.open(); // 取消
assert.deepEqual([confirmations,saves,opened,prefs.visibility.guest],[1,0,0,false]);
answer = 1;
await addon.open(); await addon.open();
assert.deepEqual([confirmations,saves,opened,prefs.visibility.guest],[2,1,2,true]);
Object.assign(me,{login:true,id:'abc'});
answer = 0;
await addon.open();
assert.deepEqual([confirmations,saves,opened,prefs.visibility['u-abc']],[3,1,2,undefined]);
answer = 1;
await addon.open();
assert.equal(prefs.visibility['u-abc'],true);
scripts.push({type:'folder',enabled:false,scripts:[{type:'script',id:'5a29ecf0-bd74-4181-bda6-2a8f537c11bc',enabled:false}]});
assert(addon.installed());
await addon.open();
assert.equal(notices,1);
assert(!scripts[0].scripts[0].enabled);
scripts[0].scripts[0]={type:'script',id:'changed',content:'tt-repro.instance tt-repro-panel'};
assert(addon.installed());
scripts.pop();
ctx.extensionSettings['tt-repro']={pluginEnabled:true};
assert(!addon.installed()); // 卸载后旧配置不算安装
native={display_name:'Hemini破限'};
assert(addon.installed());
native=null;
for (scriptEntry of ['tt-repro-open','tt-repro-quick']) {
  assert(addon.installed());
  await addon.open();
}
assert.deepEqual([panel,notices,confirmations,opened],[2,1,4,3]);
assert.equal(addon.workId,'w7di3jm2knzy');
items.push({id:'w00000000001',name:'Hemini破限'});
assert(!addon.locateAddon());
addon.setId('w00000000002');
assert(!addon.locateAddon());
items.push({id:'w00000000002',name:'Hemini破限'});
ui.v='settings'; assert(!addon.locateAddon());
ui.v='browse'; assert(addon.locateAddon());
assert.equal(selected,items[1].id);
assert(!addon.locateAddon());
console.log('专用插件入口通过，覆盖成人向选择、账号隔离、已装停用与卸载、面板入口、正式编号定位。');
