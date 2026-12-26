// 只读取随构建生成的干净预设以及测试文件。校验的是输出条目与排列本身，不依赖 UI 文案。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { heminiEntries as E } from '../src/work-entries.js';
import { heminiImages as IM } from '../src/work-images.js';
import { heminiAssets as A } from '../src/work-assets.js';
import { heminiInput as I } from '../src/work-input.js';
import { heminiSplit as S } from '../src/works-split.js';
import { heminiCharX as X } from '../src/work-charx.js';
import { base, assetCard, charx, revised, delta, testID, cardPNG, card, people, panel, theme, quick, template, sampler } from './workshop-examples.mjs';
const parse=(v,who)=>I.convert('演示.json',JSON.stringify(v),v,base,who);
const extract=(v,who)=>JSON.parse(parse(v,who).content);
const rules=JSON.parse(readFileSync(new URL('../src/workshop-rules.json',import.meta.url),'utf8'));
assert.equal(rules.cats.length,7);
assert.deepEqual([...new Set(Object.keys(rules.kinds).map(A.category))].sort((a,b)=>a-b),Array.from({length:6},(_,i)=>i+1));
const stable=JSON.stringify(base);
assert.deepEqual(E.diff(base,base).rows,[]);
assert.throws(()=>parse(base),/没有发现/);
const q=parse(revised);
assert.equal(q.kind,'patch');
assert.deepEqual(JSON.parse(q.content).entries.map(e=>e.id),[testID,'ws-sample-note']);
assert.doesNotMatch(q.content,/VERIFY_NO_TRANSFER|must-not-be-submitted|custom_url|addon_mvu_force.*prompt/);
assert.ok(q.diff.rows.some(r=>!r.selected && r.entry.id==='addon_mvu_force'));
assert.equal(E.pack({rows:[]}), '');
assert.throws(()=>E.source({prompts:[base.prompts[0],base.prompts[0]]}),/重复/);
assert.throws(()=>parse({custom_url:'never-submit.invalid'}),/未识别/);
assert.equal(A.patch({...delta,entries:[...delta.entries,delta.entries[0]]}),null);
assert.equal(A.patch({...delta,entries:[{op:'remove',id:'main'}]}),null);
assert.ok(!A.patch({...delta,entries:[{op:'remove',id:'__proto__'}]}));
const prompt=(identifier,content='段落 '+identifier)=>({identifier,content,name:'标题 '+identifier,role:'system'});
const row=(identifier,enabled=true)=>({identifier,enabled});
const make=(a,off=new Set())=>({prompts:a.map(k=>prompt(k)),prompt_order:[{character_id:100001,order:a.map(k=>row(k,!off.has(k)))}]});
const before=make(['main','a','b','c']);
const patch=E.diff(before,make(['main','d','a','b','c']));
assert.deepEqual(patch.rows.map(r=>r.fields),[['新增']]);
const shaped=structuredClone(before);
Object.assign(shaped.prompts[1],{name:'改名',role:'user',injection_position:1,injection_depth:2,injection_order:7,injection_trigger:['normal'],forbid_overrides:true});
assert.deepEqual(E.diff(before,shaped).rows[0].fields,['名称','角色','插入设置']);
const removed=E.diff(before,make(['main','a','c']));
assert.deepEqual(removed.rows.map(r=>[r.entry.id,r.selected]),[['b',false]]);
for (const type of ['full','character']) {
  const subset={version:1,type,data:{prompts:[prompt('a','改动')],prompt_order:[row('main'),row('a')]}};
  assert.deepEqual(E.diff(before,subset).rows.map(r=>r.entry.id),['a']);
}
const alternate=structuredClone(before);alternate.prompt_order.push({character_id:100000,order:[row('main'),row('a',false),row('b'),row('c')]});
assert.equal(E.diff(before,alternate).variant,'100000');
assert.equal(E.diff(before,alternate).rows[0].entry.enabled,false);
const off=make(['main','a','b'],new Set(['a']));
const simple=E.diff(off,{prompts:[prompt('a','改动')]});
assert.equal(simple.rows[0].entry.fallback,false);
assert.equal(simple.rows[0].entry.enabled,undefined);
const layer={owner:'test',entries:JSON.parse(E.pack(patch)).entries};
assert.deepEqual(E.merge(before,before.prompt_order[0].order,[layer]).order.map(v=>v.identifier),['main','d','a','b','c']);
assert.equal(JSON.stringify(base),stable);
for (const archive of [charx, X.write(assetCard),Buffer.concat([Buffer.from('preview'),charx])]) {
  const packed=await X.read(archive);
  assert.equal(packed.kind,'card');
  assert.deepEqual(JSON.parse(packed.content),assetCard);
  assert.equal(A.portraitOf(JSON.parse(packed.content)).path,'assets/icon.png');
}
assert.throws(()=>X.read(charx.subarray(0,-17)));
const incomplete=structuredClone(assetCard);incomplete.files.pop();
assert.equal(A.card(incomplete),null);
assert.throws(()=>X.read(X.write(incomplete)),/缺少/);
const corrupted=Uint8Array.from(X.write(assetCard));corrupted[50]^=0x40;
assert.throws(()=>X.read(corrupted),/校验/);
const damaged=Buffer.from(cardPNG);
damaged[damaged.length-8]^=64;
assert.throws(()=>I.visual(damaged,'断图.png'));
assert.throws(()=>I.visual(cardPNG.slice(0,-5),'残缺.png'));
const visual=I.visual(cardPNG,'文件.PNG');
assert.equal(visual.kind,'card');
const ready=JSON.parse(visual.content);
assert.deepEqual(ready.character,card);
assert.equal(I.visual(IM.bytes(ready.portrait.data),'背景.png').kind,'background');
for (const character of [card, {...card,spec:'chara_card_v3',spec_version:'3.0'},card.data]) {
  assert.deepEqual(extract(character).character,character);
  const again=IM.cardPng({...ready,character});
  assert.deepEqual(IM.fromImage(again,'image/png').character,character);
}
assert.throws(()=>parse(people),/选择一个/);
assert.doesNotMatch(JSON.stringify(extract(people,'b.png')),/来访者|另一位人设/);
for(const [kind,value] of Object.entries({panel,theme,quick,template,sampler,patch:delta,card,persona:people})) {
  const x=parse(value,'b.png');
  assert.equal(x.kind,kind);assert.ok(S.fits(x.kind,x.content),kind);
}
assert.equal(A.panel({...panel,controls:[...panel.controls,panel.controls[0]]}),null);
assert.equal(A.panel({...panel,controls:[{id:'x',label:'空开关'}]}),null);
// 以固定种子生成移位、插入、移除、改正文与开关的组合，依次对照修改前后的完整顺序。
let seed=0x2c845dda;
const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
function mix(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[a[j],a[i]]=[a[i],a[j]];}return a;}
for(let t=0;t<5000;t++){
  const ids=Array.from({length:2+Math.floor(rand()*16)},(_,i)=>'p'+i);
  const a=make(mix(ids.slice()),new Set(ids.filter(()=>rand()<.2)));
  const seq=mix(ids.filter(()=>rand()>.25).concat(['new1','new2'].filter(()=>rand()>.5)));
  if(!seq.length)seq.push('z');
  const b=make(seq,new Set(seq.filter(()=>rand()<.2)));
  b.prompts[Math.floor(rand()*b.prompts.length)].content='修改 '+t;
  const d=E.diff(a,b);
  for(const r of d.rows)r.selected=true;
  const x=E.merge(a,a.prompt_order[0].order,[{owner:'seed',entries:JSON.parse(E.pack(d)).entries}]);
  assert.deepEqual(x.order,b.prompt_order[0].order,'排列 '+t);
  const byID=o=>Object.fromEntries(o.map(p=>[p.identifier,p.content]));
  assert.deepEqual(byID(x.prompts),byID(b.prompts),'快照 '+t);
}
console.log('工坊 / 文件识别、角色卡、局部导出、隐私字段、条目差异、5000 组组合排列通过');
