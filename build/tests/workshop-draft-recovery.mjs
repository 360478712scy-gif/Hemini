// 合成工坊作品与延迟回包。只加载正式源文件的编辑、发布与存储逻辑。
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';

const read = f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8');
const main = read('workshop.js');
const section = (a, b) => {
  const p = main.indexOf(a), end = main.indexOf(b, p + 1);
  assert.ok(p >= 0 && end > p, '找不到工坊逻辑 ' + a);
  return main.slice(p, end);
};
const source = [
  section('  const ico =', '/* @data */'),
  read('workshop-data.js'), read('work-gallery.js'),
  read('work-studio.js').split('  const studio =')[0],
  section('    const blank =', '    async function sendPicture('),
  section('    const asData =', '    // 文件一个接一个'),
  section('    function cardTitle(', '    async function apply('),
  'let gone = false, turn;',
  `
  ui = {v:'own',folds:new Set()};data={author:'demo'};
  const visit = o=>Object.assign(ui,o);
  const me = row=>{myWorks = [fromCloud(row)];myIds.add(row.id);};
  ({ui,accept,send,localSave,drafts,write,keepDraft,find,me,lay,fromCloud,info,forEdit,open_,clip,
    originalImage,cardTitle,resetContent,fresher,dressCover,currentParts,shelve,out,make:blank,leave(){gone=true;}});
  `
].join('\n');

const row = { id:'w1234567', by:'u123', name:'原作', author:'作者', summary:'说明', cat:1, kind:'text', keywords:'', version:'1.0.0', hash:'a', state:'live', body:{ content:'公开稿' } };
let uploads = 0, sent, handler, policy, downloads = 0;
const noop = () => {};
const env = {
  cleanupFns:[], TextEncoder, TextDecoder, Blob, clearTimeout, setTimeout:noop, draftStore:{read:async()=>null,write:async()=>true},
  CATS:['','文风'], KINDS:{text:'文本',pack:'整包'}, heminiAssets:{category:()=>1},
  heminiWorks:{items:()=>({})}, heminiCloud:{ask:(...args)=>handler(...args),call:(...args)=>handler(...args),cover:k=>'/cover/'+k},
  W:{
    Blob,fetch:async()=>({ok:true,headers:{get:()=>policy},blob:async()=>({})}),
    FileReader:class {readAsDataURL(){this.result='data:image/png;base64,AAAA';this.onload();}},
    URL:{createObjectURL:()=>'/blob'}, Image:class {async decode(){}},
  },
  D:{createElement:()=>({getContext:()=>({drawImage(){}}),toDataURL:()=> 'data:image/webp;base64,BBBB',click(){downloads++;}})},
  studio:{clear:noop},body:{querySelector:()=>null}, draw:noop, toast:noop, fill:noop,
  sendPicture:async()=> (++uploads).toString(16).padStart(40,'0'),
  look:{parse:JSON.parse,portrait:v=>v.pic},url:v=>v
};
const app = runInNewContext(source, env), {ui, drafts} = app;
const draft = props => ui.draft = {...app.make(),name:'作品',desc:'介绍',sample:'草稿',...props};
let checks = 0;
const eq = (a,b) => {assert.deepEqual(JSON.parse(JSON.stringify(a)),b);checks++;};
eq(app.clip('文😀',2),'文');
eq(app.clip('文😀',3),'文😀');
eq(app.clip('x\uD800y',4),'x�y');
app.lay({works:[row]});
app.me({...row,report:{next:{state:'hold'}}});
const owner = app.find(row.id);
eq(owner.report.next.state,'hold');
handler = async(_,path)=>path.endsWith('?next=1')?{...row,name:'新版',version:'1.0.1',hash:'b',body:{content:'未公开',change:'改动'}}:row;
await app.open_(owner);
await app.write(owner);
eq([ui.draft.name,ui.draft.sample,ui.draft.change],['新版','未公开','改动']);
eq([owner.version,app.info.get(row.id).content],['1.0.0','公开稿']);
eq((await app.open_(owner)).content,'公开稿');
eq(app.fromCloud({...row,kind:'packs'}).kind,'pack');
let release;
handler = async(_,path,{body})=>{sent=body;return await new Promise(r=>release=r);};
const a = draft({id:row.id}), first = app.send(a);
const b = draft({sample:'另一份'});drafts.new={...b};
release(row);await first;
eq([ui.draft===b, drafts.new.sample],[true,'另一份']);
const same = draft(), second = app.send(same);same.sample='新增编辑';
release(row);await second;
eq([sent.content,ui.draft.sample,drafts[row.id].sample,ui.draft.id],['草稿','新增编辑','新增编辑',row.id]);
delete drafts.new;
const upload = 'data:image/png;base64,AAAA';
const retry = draft({upload,shots:[{upload,caption:'第一张'}]});
handler=async()=>{throw Error('失败')};
await app.send(retry);
eq(uploads,2);
eq(drafts.new.upload,upload);
ui.draft=null;await app.write(null);
handler=async(_,path,{body})=>{sent=body;return row;};
await app.send(ui.draft);
eq(uploads,2);
eq([sent.cover,sent.shots[0].key],['1'.padStart(40,'0'),'2'.padStart(40,'0')]);
eq(ui.draft,null);
eq('new' in drafts,false);
const cap = sum => [{id:'net',hosts:['a'],more:1,sum}];
eq(app.fresher(cap('b'),cap('a')).length,1);
eq(app.fresher(cap('b'),cap()).length,0);
eq(app.fresher(cap('a'),cap('a')).length,0);
const d=draft({kind:'card',sample:'{"pic":"picture"}'});
await app.dressCover(d,()=>true);
eq(d.autoCover,true);
d.sample='{}';await app.dressCover(d,()=>true);
eq(d.upload,null);
d.upload=upload;d.sample='{"pic":"picture"}';await app.dressCover(d,()=>true);
eq(d.upload,upload);
const title = draft({name:''});
app.cardTitle(title,{kind:'card',name:'甲'},'');
title.name = '甲';
const card2 = {kind:'card',sample:JSON.stringify({character:{data:{name:'乙'}}})};
app.cardTitle(title,card2,'甲');eq(card2.name,'乙');
title.name = '乙'; title.autoCover = true; title.upload = upload;
app.resetContent(title);eq([title.name,title.upload],['',null]);
title.name='手填';title.upload=upload;
app.resetContent(title);eq([title.name,title.upload],['手填',upload]);
const reading = {kind:'card',name:'甲'};
app.cardTitle(title,reading,'');eq('name' in reading,false);
const pack = draft({kind:'pack',parts:['旧'],sample:JSON.stringify({items:[{kind:'text',name:'新',content:'文字'}]})});
await app.send(pack);eq(sent.parts,['新']);
const key='f'.repeat(40);
handler=async()=>({...row,cover:key});
policy='public, max-age=120';
await assert.rejects(app.originalImage({key}),/图片读取失败/);checks++;
await assert.rejects(app.shelve(draft({face:key})),/图片读取失败/);checks++;
await app.out({...row,face:key});eq(downloads,0);
policy='public, max-age=31536000, immutable';
eq(await app.originalImage({key}),upload);
await app.out({...row,face:key});eq(downloads,1);
{
 const saveV=(version,content,cover='')=>JSON.stringify({format:'hemini-workshop-shelf-1',works:[
   {name:'A',id:'my-abc',kind:'text',cat:1,author:'demo',desc:'demo',version,content,cover}]});
 let shelf=saveV('1.0.0','初稿'); const dropped=[];
 env.W.SillyTavern={getContext:()=>({getRequestHeaders:()=>({})})};env.W.btoa=btoa;
 env.W.fetch=async(url,opts)=>{
   if(url==='/user/files/hemini-workshop.json')return new Response(shelf);
   if(url==='/api/files/upload'&& JSON.parse(opts.body).name==='hemini-workshop.json')
     shelf=Buffer.from(JSON.parse(opts.body).data,'base64').toString();
   if(url==='/api/files/delete')dropped.push(JSON.parse(opts.body).path);
   return Response.json({});
 };
 app.accept(shelf); await app.write(app.find('my-abc'));
 ui.draft.sample='旧草稿';app.keepDraft();ui.draft=null;
 shelf=saveV('1.0.1','新版','hemini-workshop-my-abc-new.png');app.accept(shelf);
 await app.write(app.find('my-abc'));await app.localSave(ui.draft);
 eq(app.find('my-abc').content,'新版');eq(dropped,[]);
 eq(JSON.parse(shelf).works.map(x=>x.content),['旧草稿','新版']);
 await app.write(app.find('my-abc'));ui.draft.sample='继续更新';await app.localSave(ui.draft);
 eq(JSON.parse(shelf).works.length,2);eq(app.find('my-abc').version,'1.0.2');
 await app.write(app.find('my-abc')); ui.draft.cover='';ui.draft.sample='提交版本';
 handler=async()=>new Promise(r=>release=r);
 const submit=app.send(ui.draft);shelf=saveV('1.0.3','另一窗口已保存','hemini-workshop-my-abc-new.png');
 release(row);await submit;await new Promise(r=>setImmediate(r));
 eq(app.find('my-abc')?.content,'另一窗口已保存');eq(dropped,[]);
}
{
 const requests=[];
 handler=async(method,path,{body})=>{requests.push([method,path,body.content]);return new Promise(r=>release=r);};
 for (const reopened of [false,true]) {
   const d=draft(), first=app.send(d);
   d.sample='提交后继续编辑';app.keepDraft();ui.draft=null;
   if (reopened) await app.write(null);
   release(row);await first;
   if (!reopened) await app.write(app.find(row.id));
   eq([ui.draft.sample,ui.draft.id],['提交后继续编辑',row.id]);
   const second=app.send(ui.draft);release(row);await second;
   eq(requests.at(-1),['PUT','works/'+row.id,'提交后继续编辑']);
 }
 const d=draft(), pending=app.send(d);d.sample='待保存';app.keepDraft();ui.draft=null;
 ui.v='write';const next=draft({sample:'另一件作品'});app.keepDraft();release(row);await pending;
 eq([ui.draft===next,drafts.new.sample,!!drafts.new.id],[true,'另一件作品',false]);
 await app.write(null);eq(ui.draft===next,true);
}
console.log('工坊草稿、更新及图片保存通过 '+checks+' 项');
