// 只使用合成文件。加载工坊的实际实现，定时任务和网络保持关闭。
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import { Blob } from 'node:buffer';

const read = f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');
const util=['work-assets','work-entries','work-images','work-charx','work-input','works-split'].map(n=>read(n+'.js').replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n');
const source = util + '\n const workFactory={prompts:[]};\n'+Object.entries({data:'workshop-data',drafts:'work-drafts',box:'workshop-box',pages:'workshop-pages',look:'workshop-look',gallery:'work-gallery',studio:'work-studio'}).reduce((t,[k,f])=>t.replace('/* @'+k+' */',()=>read(f+'.js')),read('workshop.js'))
  .replace(/\/\* @shop-works \*\/\{[^;]+;/, () => read('workshop-rules.json') + ';')
  .replace('  return { show, get open()', '  ui = { open: new Map(), folds: new Set() }; return { ui, fromCloud, known, checkContent, readFiles, asWork, look, studio, show, get open()');
const shop = runInNewContext(source + '\nheminiShop', {
  TextDecoder, TextEncoder, cleanupFns: [], runtimeHandle: {}, heminiCloud: { share() {} }, heminiKits: { onChange() {} },
  setTimeout() {}, esc: s => String(s).replaceAll('<', '&lt;'),
});
for (const kind of ['pack','packs']) {
  const record = { id:'w12345678901', kind, name:'组合包', author:'作者', summary:'测试', keywords:'', version:'1.0.0' };
  const item = shop.fromCloud(Object.freeze(record));
  assert.ok(shop.known(item));
  assert.equal(item.kind, 'pack');
  assert.equal(item.cat, 6);
  assert.equal(record.kind,kind);
}
const limit = 20 * 1024 * 1024;
const file = (s, name = '正文.txt') => Object.assign(new Blob([s]), { name });
const utf = (bytes, unit) => unit.repeat(Math.floor(bytes / Buffer.byteLength(unit))) + 'a'.repeat(bytes % Buffer.byteLength(unit));
const draft = { name: '原稿', kind: 'text', sample: '原稿\r\n保留。' };
const start = JSON.stringify(draft);
const large = /20 MiB/;
for (const unit of ['x', '中', '😀']) {
  const s = utf(limit - 5, unit) + '\r\n尾';
  assert.equal(Buffer.byteLength(s), limit);
  assert.equal((await shop.readFiles(draft, [file(s)])).sample, s);
  assert.throws(() => shop.checkContent(s + 'x'), large);
  await assert.rejects(shop.readFiles(draft, [file(s + 'x')]), large);
  assert.equal(shop.asWork({ id:'my-demo', kind:'text', cat:1, name:'示例', content:s }).content, s);
}
const part = (name, content) => ({ name, kind: 'text', content });
const pack = (items) => JSON.stringify({ format: 'hemini-pack-1', items });
const first = '正文😀"\\\r\n';
const overhead = Buffer.byteLength(pack([part('甲', first), part('乙', '')]));
const second = utf(limit - overhead, '中');
const got = await shop.readFiles(draft, [file(first, '甲.txt'), file(second, '乙.txt')]);
assert.equal(got.kind, 'pack');
assert.equal(Buffer.byteLength(got.sample), limit);
assert.equal(JSON.parse(got.sample).items[1].content, second);
await assert.rejects(shop.readFiles(draft, [file(first, '甲.txt'), file(second + 'x', '乙.txt')]), large);
const local = file(JSON.stringify({ format: 'hemini-local-work-1', work: got }), '作品.json');
assert.ok(local.size > limit);
assert.equal((await shop.readFiles(draft, [local])).sample, got.sample);
const many = Array.from({ length: 12 }, () => part('单件', '正文'));
await assert.rejects(shop.readFiles(draft, [file(pack([...many, many[0]]), '组合.json')]), /12/);
await assert.rejects(shop.readFiles({ kind: 'pack', sample: pack(many) }, [file('新增')]), /12/);
await assert.rejects(shop.readFiles(draft, [file(pack(many), '组合.json'), file('其他')]), /单独/);
await assert.rejects(shop.readFiles(draft, [file('甲'), file('坏数据', '错误.json')]), /JSON/);
await assert.rejects(shop.readFiles(draft, [file(Uint8Array.of(255))]), /UTF-8/);
assert.equal(JSON.stringify(draft), start);
const big = { content: 'a'.repeat(32767) + '😀' + 'b'.repeat(32766) + '\r\n' + 'c'.repeat(90000) + '尾' };
const x = { kind: 'script' };
assert.ok(shop.look.show(x, big).includes('分页阅读全文'));
shop.ui.draft = { name: '', desc: '', about: '', keywords: '', trial: '', art: 0, cat: 5, shots: [], began: true, kind: 'script', sample: big.content };
assert.equal(shop.studio.form().includes(big.content.slice(0, 200)), false);
let joined = '';
for (let i = 0; i < Math.ceil(big.content.length / 32768); i++) {
  shop.ui.open.set('c0', i);
  const html = shop.look.show(x, big);
  const part = /<pre[^>]*>([\s\S]*?)<\/pre>/.exec(html)[1];
  assert.ok(!/[\r\ud800-\udbff]$/.test(part));
  joined += part;
}
assert.equal(joined, big.content);
console.log('工坊 20 MiB 边界、单字节超限、中文、表情、组合包、导出再导入、货架与分页检查通过。');
