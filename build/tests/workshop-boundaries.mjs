// 只使用合成文件。加载工坊的实际实现，定时任务和网络保持关闭。
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import { Blob } from 'node:buffer';

const read = f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');
const util=['work-assets','work-entries','work-images','work-charx','work-input','works-split'].map(n=>read(n+'.js').replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n');
const source = util + '\n const workFactory={prompts:[]};\n'+Object.entries({data:'workshop-data',drafts:'work-drafts',box:'workshop-box',pages:'workshop-pages',look:'workshop-look',gallery:'work-gallery',studio:'work-studio'}).reduce((t,[k,f])=>t.replace('/* @'+k+' */',()=>read(f+'.js')),read('workshop.js'))
  .replace(/\/\* @shop-works \*\/\{[^;]+;/, () => read('workshop-rules.json') + ';')
  .replace('  return { show, get open()', '  return { clip, autoCover, readFiles, gallery, show, get open()');

let observer, fetchImage, decode;
class Observer {
  constructor(cb) { this.cb = cb; this.watched = new Set(); observer = this; }
  observe(el) { this.watched.add(el); }
  unobserve(el) { this.watched.delete(el); }
  disconnect() { this.watched.clear(); }
  fire(target) { this.cb([{ target, isIntersecting: true }]); }
}
const ready = { ok: true, blob: async () => ({ size: 1 }) };
const cleanupFns = [];
const { clip, autoCover, readFiles, gallery } = runInNewContext(source + '\nheminiShop', {
  TextDecoder, TextEncoder, cleanupFns, runtimeHandle: {}, heminiCloud: { share() {}, cover: k => 'synthetic/' + k }, heminiKits: { onChange() {} },
  setTimeout() {}, esc: s => String(s).replaceAll('<', '&lt;'), heminiFx: { calm: () => true },
  W: { IntersectionObserver: Observer, fetch: url => fetchImage(url), createImageBitmap: async () => ({width:40, height:20, close(){}}) },
  D: { createElement(tag) { assert.equal(tag, 'img'); return { decode: () => decode() }; } }
});

const half = '字'.repeat(29), face = '😄', text = half + face;
assert.equal(clip(text, 30), half);
assert.equal(clip(text, 31), text);
assert.doesNotMatch(clip('a\udc00b\ud800c', 10), /[\ud800-\udfff]/u);
const file = (name, body) => Object.assign(new Blob([body]), { name });
const ordinary = await readFiles({}, [file(text + '.txt', '测试')]);
assert.equal(ordinary.name, half);
const json = JSON.stringify({ format:'hemini-local-work-1', work: {name:text, kind:ordinary.kind, sample:'测试'} });
assert.equal((await readFiles({}, [file('作品.json', json)])).name, half);
assert.equal(gallery.parse([{ key:'a'.repeat(40), caption:'字'.repeat(47) + face }])[0].caption, '字'.repeat(47));
for (let style = 0; style < 6; style++) {
  for (const name of [half + '\ud800', '旧\udfff名', face.repeat(15), 'AB' + face.repeat(14)]) {
    const svg = decodeURIComponent(autoCover(name, '字'.repeat(11) + face, 1, style));
    assert.ok(svg.startsWith('data:image/svg+xml,<svg'));
    assert.doesNotMatch(svg, /[\ud800-\udfff]/u);
    if (name.includes(face)) assert.ok(svg.includes(face));
  }
}

const tick = () => new Promise(resolve => setImmediate(resolve));
const shot = n => ({ key: n.repeat(40), caption: n });
for (const [phase, a, b] of [['fetch','a','b'], ['error','c','d'], ['decode','e','f']]) {
  const old = shot(a), next = shot(b);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  fetchImage = url => phase !== 'decode' && url.endsWith(old.key) ? gate : ready;
  decode = () => phase === 'decode' ? gate : Promise.resolve();
  const el = {
    dataset: {shot:'0'}, isConnected: true, style:{setProperty(key, val){ this[key] = val; }},
    querySelector(){return this.img;}, replaceChildren(img){this.img = img;}, closest(){return null;}
  };
  const root = { querySelectorAll(){ return [el]; } };
  gallery.hydrate(root, [old, next]);
  const stale = observer;
  stale.fire(el);
  await tick();
  gallery.hydrate(root, [next]);
  stale.fire(el);
  assert.ok(observer.watched.has(el), phase);
  release(phase === 'error' ? {ok:false, status:404} : ready);
  await tick();
  assert.equal(el.img, undefined, phase);
  assert.equal(el.innerHTML, undefined, phase);
  assert.equal(el.style['--r'], undefined, phase);
  observer.fire(el);
  await tick();
  assert.equal(el.img?.src, 'synthetic/' + next.key, phase);
  assert.equal(el.style['--r'], '2.0000', phase);
}
console.log('工坊字符边界与异步缩略图切换检查通过');
