// 所有演示材料均为合成内容，没有读取酒馆个人目录。
import fs from 'node:fs';
import zlib from 'node:zlib';
import { heminiCharX as X } from '../src/work-charx.js';
import { heminiImages as I } from '../src/work-images.js';
import { heminiEntries as E } from '../src/work-entries.js';
const {file}=JSON.parse(fs.readFileSync(new URL('../dist/manifest.json',import.meta.url),'utf8'));
const preset=JSON.parse(fs.readFileSync(new URL('../dist/'+file,import.meta.url),'utf8'));
export const base={prompts:preset.prompts,prompt_order:preset.prompt_order};
export const testID='craft_character_stance_speech';
export const revised=structuredClone(base);
revised.prompts.find(p=>p.identifier===testID).content='工坊演示 A · 每次交谈都标出说话人的名字。';
revised.prompts.push({identifier:'ws-sample-note',name:'演示 · 场景标题',content:'工坊演示 B · 每次开场给出一句场景标题。',role:'system',system_prompt:false});
for (const r of revised.prompt_order) {
  r.order.splice(r.order.findIndex(o=>o.identifier==='chatHistory'),0,{identifier:'ws-sample-note',enabled:true});
  r.order.find(o=>o.identifier==='addon_mvu_force').enabled=true;
}
revised.custom_url='https://must-not-be-submitted.invalid';
revised.extensions={private:'VERIFY_NO_TRANSFER'};
export const delta=JSON.parse(E.pack(E.diff(base,revised,'Hemini 1.2.5')));
export const panel={format:'hemini-panel-1',title:'场景设置',tab:'new',controls:[
 {id:'scene',label:'显示场景时间',hint:'每次切换场景时，在回复开头显示时间。',default:true,prompt:'示例开关 · 场景切换时标出时间。'},
 {id:'read',label:'放大分区标题',hint:'把设置页标题调大一档。',default:false,css:'.hub #hm-heading {font-size:24px!important;--wk-case:1;}'},
 {id:'focus',label:'标记输入框',hint:'给酒馆输入框加一道细线。',default:false,chatCss:'#send_textarea{outline:2px solid #af8b59;}'}
]};
export const card={spec:'chara_card_v2',spec_version:'2.0',data:{
 name:'工坊测试馆员',description:'照管资料室的馆员。',personality:'耐心',scenario:'书架旁',first_mes:'想看哪一类书？',mes_example:'',creator_notes:'合成测试',system_prompt:'',post_history_instructions:'',alternate_greetings:['这里有几本新书。'],tags:['测试'],creator:'示例',character_version:'1',extensions:{},character_book:{name:'资料室',entries:[{id:0,keys:['书架'],content:'书架在窗边。',enabled:true,insertion_order:1,extensions:{}}]}}};
export const quick={version:2,name:'工坊常用语',qrList:[{id:1,label:'问好',message:'上午好。'}]};
export function pic(w=136,h=196) {
  function chunk(t,b) {
    const n=Buffer.alloc(4), c=Buffer.alloc(4),x=Buffer.concat([Buffer.from(t),b]);
    n.writeUInt32BE(b.length); c.writeUInt32BE(zlib.crc32(x));
    return Buffer.concat([n,x,c]);
  }
  const hdr=Buffer.alloc(13);hdr.writeUInt32BE(w);hdr.writeUInt32BE(h,4);hdr[8]=8;hdr[9]=2;
  const data=Buffer.alloc(h*(3*w+1));
  for(let y=0;y<h;y++)for(let x=0;x<w;x++) {
    const i=y*(3*w+1)+x*3+1;
    const c=(x-w*.52)**2+(y-h*.39)**2<(w*.15)**2?[240,205,151]:y>h*.74-x*.3?[24,68,68]:[62,122,125];
    data.set(c,i);
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',hdr),chunk('IDAT',zlib.deflateSync(data)),chunk('IEND',Buffer.alloc(0))]);
}
export const cardPNG=Buffer.from(I.cardPng({character:card,portrait:{mime:'image/png',data:pic().toString('base64')}}));
export const assetCard={format:'hemini-card-1',character:{...card,spec:'chara_card_v3',spec_version:'3.0',data:{
 ...card.data,name:'工坊值班员',assets:['icon','expression','background'].map((type,i)=>({type,name:['main','smile','office'][i],ext:'png',uri:['embeded://','embedded://','__asset:'][i]+'assets/'+type+'.png'}))
}},files:['icon','expression','background'].map(x=>({path:'assets/'+x+'.png',mime:'image/png',data:pic().toString('base64')}))};
export const charx=Buffer.from(X.write(assetCard,v=>zlib.deflateRawSync(v)));
export const theme={name:'青绿墨色',main_text_color:'#e3f0ef',chat_tint_color:'rgba(18,52,52,0.84)',custom_css:':root {--ws-theme-test:1;}'};
export const people={personas:{'a.png':'来访者','b.png':'工坊测试玩家'},persona_descriptions:{'a.png':{description:'另一位人设的私有设定'},'b.png':{description:'在资料室查找书籍。',title:'读者',position:0,role:0,depth:4}}};
export const template={name:'标明视角',content:'按玩家指定的视角写作。',post_history:''};
export const sampler={temp:0.86,top_k:25,top_p:0.96,rep_pen:1.07};
export function examples(dir) {
 fs.mkdirSync(dir,{recursive:true});
 fs.mkdirSync(dir+'/条目对照',{recursive:true});
 for(const [title,source] of [['原版对照',base],['改版预设',revised]]) {
   const {prompts,prompt_order}=source;
   fs.writeFileSync(dir+'/条目对照/'+title+'.json',JSON.stringify({prompts,prompt_order},null,2));
 }
 for(const [name,obj] of Object.entries({'修改后的条目':delta,'场景设置':panel,'角色卡':card,'快速回复':quick,'配色主题':theme,'人设选择':people,'系统提示模板':template,'采样演示':sampler}))fs.writeFileSync(dir+'/'+name+'.json',JSON.stringify(obj,null,2));
 fs.writeFileSync(dir+'/角色卡.charx',charx);fs.writeFileSync(dir+'/角色卡.png',cardPNG);fs.writeFileSync(dir+'/聊天背景.png',pic());
}
if (process.argv.includes('--examples')) examples(new URL('../../示例作品/',import.meta.url).pathname.split('/').map(decodeURIComponent).join('/'));
