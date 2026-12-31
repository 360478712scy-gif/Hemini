#!/usr/bin/env node
// Hemini 创意工坊 · 命令行
// 让人和 agent 都能从终端发布作品。只用 Node 自带的功能（18 以上），不用另外安装。
// 体验副本默认发到本机工坊；加 --to local 只放进自己酒馆的「我的作品」，作品存在 data/<用户>/user/files/ 里，不上传。
// 连接过酒馆文件夹的话，直接用酒馆里那个工坊身份，这里发布的作品会出现在工坊的「我的作品」里。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

// 发布端、审核端与安装端共用。按内容识别作品；文件名仅用于区分纯文本和代码。
const heminiAssets = (() => {
  const map = x => x && typeof x === 'object' && !Array.isArray(x);
  const text = x => typeof x === 'string';
  const label = (x, n = 128) => text(x) && !!x.trim() && x.length <= n;
  const validId = s => label(s, 180) && !/[\x00-\x1f<>"'&|]/.test(s) && !Object.hasOwn(Object.prototype, s) && s !== 'prototype';
  const markers = new Set(['worldInfoBefore','worldInfoAfter','charDescription','charPersonality','scenario','personaDescription','chatHistory','dialogueExamples']);
  const reserved = new Set(['quietPrompt','bias','groupNudge','impersonate','controlPrompts','authorsNote','summary','vectorsMemory','vectorsDataBank','smartContext']);
  const optional = (v, test) => v === undefined || test(v);
  const bool = v => typeof v === 'boolean';
  const number = x => Number.isSafeInteger(x) && x >= 0 && x < 1000000;
  const id = v => validId(v) && !reserved.has(v);
  const pick = (o, keys) => Object.fromEntries(keys.filter(k => Object.hasOwn(o,k)).map(k => [k,o[k]]));
  // 十六种材料归成六类，名字见 workshop-rules.json。编号沿用旧版的六类，没升级的面板照样认得。
  const kinds = { text:1, patch:1, template:1, sampler:1, card:2, persona:2, world:3, css:4, theme:4, background:4, regex:4, script:5, panel:5, quick:5, kit:6, pack:6 };
  const category = k => Object.hasOwn(kinds,k) ? kinds[k] : 0;
  const schema = { persona:'hemini-persona-1',template:'hemini-template-1',sampler:'hemini-sampling-1', patch:'hemini-entries-1', panel:'hemini-panel-1', card:'hemini-card-1', background:'hemini-background-1' };
  function normalizePrompt(p) {
    if (!map(p) || !id(p.identifier)) return null;
    const key = p.identifier, marker = markers.has(key);
    if (p.marker && !marker || !optional(p.role,r => ['user','system','assistant'].includes(r)) ||
        !optional(p.injection_position,n => n===0 || n===1) || !optional(p.injection_depth,number) ||
        !optional(p.injection_order, number) || !optional(p.injection_trigger,t => Array.isArray(t) && t.every(v => label(v,64))) ||
        !optional(p.forbid_overrides,bool) || (!marker && !text(p.content)) || marker && p.content) return null;
    const out = { identifier:key, name:label(p.name,256) ? p.name : key,
      system_prompt: marker || ['main','nsfw','jailbreak','enhanceDefinitions'].includes(key), marker };
    if (marker) return { ...out, ...pick(p,['role','injection_position','injection_depth','injection_order','injection_trigger']) };
    return { ...out, role:p.role ?? 'system', content:p.content, injection_position:p.injection_position ?? 0,
      injection_depth:p.injection_depth ?? 4, injection_order:p.injection_order ?? 100,
      injection_trigger:p.injection_trigger || [], forbid_overrides:p.forbid_overrides === true };
  }
  // 作品同时携带修改后的条目和它的邻居。新版缺少此条目时仍可按原位置恢复。
  function patch(v) {
    if (!map(v) || v.format !== schema.patch || !Array.isArray(v.entries) || !v.entries.length || v.entries.length > 1024) return null;
    const seen = new Set(), entries = [];
    for (const row of v.entries) {
      if (!map(row) || !id(row.id) || seen.has(row.id) || !['add','replace','remove'].includes(row.op)) return null;
      seen.add(row.id);
      if (row.op === 'remove') {
        if (markers.has(row.id) || row.id === 'main') return null;
        entries.push({ op:row.op, id:row.id, name:label(row.name,256) ? row.name : row.id }); continue;
      }
      const prompt = normalizePrompt(row.prompt);
      if (!prompt || prompt.identifier !== row.id || !optional(row.enabled,bool) || !optional(row.fallback,bool) ||
          !optional(row.move,bool) || !optional(row.index,number) ||
          !optional(row.before,id) || !optional(row.after,id) || row.id === row.before || row.id === row.after) return null;
      const entry={ ...pick(row,['id','op','enabled','fallback','index','after','before','move']), prompt };
      // 只为新增条目携带开关的显示位置。位置变动不会修改发给模型的上下文顺序。
      if (row.op==='add' && map(row.panel) && ['write','reader','memory','engine','wake','hidden'].includes(row.panel.tab)) {
        const pos=row.panel.pos;
        entry.panel={tab:row.panel.tab, pos:typeof pos==='string' && /^(?:first|last|(?:before|after)\.[A-Za-z][A-Za-z0-9]{0,63})$/.test(pos) ? pos : 'last'};
      }
      entries.push(entry);
    }
    return { format:schema.patch, base:label(v.base,100) ? v.base : '', entries };
  }
  function panel(v) {
    if (!map(v) || v.format !== schema.panel || !label(v.title,36) || !['new','write','reader','memory','engine','wake'].includes(v.tab ?? 'new') ||
        !optional(v.css,text) || !Array.isArray(v.controls) || (!v.controls.length && !v.css?.trim()) || v.controls.length > 80) return null;
    const used = new Set(), controls = [];
    for (const c of v.controls) {
      if (!map(c) || !validId(c.id) || !/^[\w-]{1,56}$/.test(c.id) || used.has(c.id) ||
          !label(c.label,60) || !optional(c.hint,x=> text(x) && x.length<=600) || !optional(c.default,bool) ||
          !optional(c.prompt,text) || !optional(c.target,id) || !optional(c.css,text) || !optional(c.chatCss,text)) return null;
      used.add(c.id);
      const sub = c.entries === undefined ? null : patch({ format:schema.patch, entries:c.entries });
      if (c.entries !== undefined && !sub || !(c.target || sub || c.prompt?.trim() || c.css?.trim() || c.chatCss?.trim())) return null;
      controls.push({ ...pick(c,['id','label','hint','default','target','prompt','css','chatCss']), ...(sub ? { entries: sub.entries } : {}) });
    }
    return { format:schema.panel, title:v.title, tab:v.tab ?? 'new', css:v.css || '', controls };
  }
  function isCard(v) {
    if (!map(v)) return false;
    const c = v.spec ? v.data : v;
    return (!v.spec || ['chara_card_v2','chara_card_v3'].includes(v.spec)) && map(c) &&
      label(c.name, 300) && text(c.description) && text(c.first_mes) &&
      optional(c.alternate_greetings, a => Array.isArray(a) && a.every(text)) &&
      optional(c.extensions,map) && optional(c.character_book,b => !b || map(b) && Array.isArray(b.entries));
  }
  // 图片不接收可执行格式。角色卡画像只存去除文本块后的图像，导入时从已核验的唯一 JSON 重建。
  function image(v) {
    if (!map(v) || !['image/png','image/jpeg','image/webp'].includes(v.mime) || !text(v.data) || v.data.length % 4 || v.data.length < 16 ||
        /[^0-9a-zA-Z+/=]/.test(v.data) || /=/.test(v.data.slice(0,-2))) return false;
    if (v.mime === 'image/png') return v.data.startsWith('iVBORw0KGgo');
    if (v.mime === 'image/jpeg') return v.data.startsWith('/9j/');
    return v.data.startsWith('UklGR') && v.data.slice(12,16)==='RUJQ';
  }
  const attachmentPath = uri => typeof uri==='string' ? /^(?:embedd?ed:\/\/|__asset:)(.+)$/i.exec(uri.trim())?.[1]?.replace(/\\/g,'/').replace(/^(?:\.\/|\/)+/,'') || '' : '';
  const safePath = path => label(path,512) && !/[\x00-\x1f:\\]/.test(path) && path.toLowerCase()!=='card.json' && !path.split('/').some(p=>!p||p==='.'||p==='..');
  function assetsOf(c) {
    const files=new Set(), list=c?.data?.assets;
    if(!Array.isArray(list))return files;
    for(const item of list){
      const path=attachmentPath(item?.uri);
      if(!path)continue;
      if(!safePath(path)||files.size>=256&&!files.has(path))throw Error('角色卡附件的路径或数量不符合要求。');
      files.add(path);
    }
    return files;
  }
  function portraitOf(v) {
    if(v?.portrait)return v.portrait;
    if(!Array.isArray(v?.files))return null;
    const icons=(v.character.data.assets||[]).filter(x=>x?.type?.toLowerCase?.()==='icon');
    const target=icons.find(x=>String(x.name).toLowerCase()==='main')||icons[0];
    return v.files.find(f=>f.path===attachmentPath(target?.uri));
  }
  function card(v) {
    if (isCard(v)) return { format:schema.card, character:v };
    if (v?.format !== schema.card || !isCard(v.character) || (v.portrait && (!image(v.portrait) || v.portrait.mime !== 'image/png'))) return null;
    const out={format:schema.card,character:v.character};
    if(v.portrait)out.portrait=pick(v.portrait,['mime','data']);
    if (v.files!==undefined) {
      if(v.portrait || !v.character.spec || !Array.isArray(v.files) || !v.files.length || v.files.length>256)return null;
      let want;
      try { want=assetsOf(v.character); } catch { return null; }
      out.files=[];
      for(const f of v.files) {
        if(!image(f) || !want.delete(f.path))return null;
        out.files.push(pick(f,['path','mime','data']));
      }
      if(want.size)return null;
    }
    return out;
  }
  // 酒馆“高级格式”四类文件和文本补全采样。只取对应文件的设置，作品不能替换当前连接。
  const keys={
    context:'story_string example_separator chat_start use_stop_strings names_as_stop_strings story_string_position story_string_depth story_string_role always_force_name2 trim_sentences single_line',
    instruct:'input_sequence output_sequence last_output_sequence system_sequence stop_sequence wrap macro names_behavior activation_regex first_output_sequence skip_examples output_suffix input_suffix system_suffix user_alignment_message system_same_as_user last_system_sequence first_input_sequence last_input_sequence sequences_as_stop_strings story_string_prefix story_string_suffix',
    sysprompt:'content post_history',
    reasoning:'prefix suffix separator',
    textgenerationwebui:'add_bos_token ban_eos_token banned_tokens do_sample dry_allowed_length dry_base dry_multiplier dry_penalty_last_n dry_sequence_breakers dynatemp dynatemp_exponent early_stopping encoder_rep_pen epsilon_cutoff eta_cutoff freq_pen grammar_string guidance_scale ignore_eos_token json_schema json_schema_allow_empty length_penalty logit_bias max_temp min_keep min_length min_p min_temp mirostat_eta mirostat_mode mirostat_tau negative_prompt no_repeat_ngram_size nsigma num_beams penalty_alpha presence_pen rep_pen rep_pen_decay rep_pen_range rep_pen_size rep_pen_slope sampler_order sampler_priority samplers samplers_priorities skew skip_special_tokens smoothing_curve smoothing_factor spaces_between_special_tokens speculative_ngram temp temperature_last tfs top_a top_k top_p typical_p xtc_probability xtc_threshold'
  };
  const types={context:'上下文模板',instruct:'指令模板',sysprompt:'系统提示词',reasoning:'推理格式',textgenerationwebui:'文本补全采样'};
  function templateType(v,strict=false) {
    if(!map(v))return '';
    if (['temp','top_k','top_p','rep_pen'].every(k=>Number.isFinite(v[k])))return 'textgenerationwebui';
    if (!label(v.name,200))return '';
    if (text(v.story_string))return 'context';
    if (text(v.input_sequence)&&text(v.output_sequence))return 'instruct';
    if (text(v.prefix)&&text(v.suffix)&&text(v.separator))return 'reasoning';
    if (text(v.content) && !v.type && !v.findRegex && (!strict || text(v.post_history)))return 'sysprompt';
    return '';
  }
  function template(k,v) {
    const wrapped=v?.format===schema[k], settings=wrapped?v.settings:v, api=templateType(settings);
    if (!api||wrapped&&api!==v.api || (api==='textgenerationwebui')!==(k==='sampler'))return null;
    const name=label(settings.name,200)?settings.name:types[api], allowed=pick(settings,keys[api].split(' '));
    if(k==='template' && Object.values(allowed).some(x=>x!=null&&!['string','boolean','number'].includes(typeof x))) return null;
    return {format:schema[k],name,api,settings:{...allowed,name}};
  }
  function persona(v) {
    if(v?.format!==schema.persona||!label(v.name,128)||!text(v.description)||
       !optional(v.title,t=>text(t)&&t.length<=240)||!optional(v.depth,number)||
       !optional(v.position,n=>[0,1,2,3,4].includes(n))||!optional(v.role,n=>[0,1,2].includes(n)))return null;
    return pick(v,['format','name','description','title','depth','position','role']);
  }
  // 主题配色写进 CSS 自定义属性。只收可直接表示颜色的值，不能让浏览器延迟解析变量或外部资源。
  const namedColors = new Set(('transparent currentcolor ' +
    'aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue ' +
    'blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson ' +
    'cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen ' +
    'darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet ' +
    'deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ' +
    'ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred ' +
    'indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan ' +
    'lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey ' +
    'lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid ' +
    'mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin ' +
    'navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen ' +
    'paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple ' +
    'red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver ' +
    'skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle ' +
    'tomato turquoise violet wheat white whitesmoke yellow yellowgreen').split(' '));
  const component = /^(?:none|[+-]?(?:\d+|\d*\.\d+)(?:e[+-]?\d+)?%?)$/;
  const hue = /^(?:none|[+-]?(?:\d+|\d*\.\d+)(?:e[+-]?\d+)?(?:deg|grad|rad|turn)?)$/;
  function themeColor(value, css) {
    if (!text(value) || value.length > 256) return '';
    const s=value.trim().toLowerCase();
    if (!namedColors.has(s) && !/^#(?:[a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/.test(s)) {
      const m=/^(rgba?|hsla?|hwb|(?:ok)?l(?:ab|ch)|color)\(([a-z0-9+.,%/\s-]+)\)$/.exec(s);
      if (!m) return '';
      const [,fn,body]=m, comma=body.includes(',');
      if (comma && !/^(?:rgba?|hsla?)$/.test(fn)) return '';
      const [channels,alpha,...tail]=body.split('/');
      if (tail.length || alpha!==undefined && (comma || !component.test(alpha.trim()))) return '';
      const a=comma ? channels.split(',').map(x=>x.trim()) : channels.trim().split(/\s+/);
      if (comma && a.length===4 && !component.test(a.pop())) return '';
      if (fn==='color' && !/^(?:srgb(?:-linear)?|display-p3|a98-rgb|prophoto-rgb|rec2020|xyz(?:-d(?:50|65))?)$/.test(a.shift())) return '';
      const angle=fn.startsWith('h') ? 0 : fn.endsWith('lch') ? 2 : -1;
      if (a.length!==3 || a.some((x,i)=>!(i===angle ? hue : component).test(x))) return '';
    }
    return css && !css.supports?.('color', value) ? '' : value;
  }
  function theme(v) {
    if (!map(v) || !label(v.name,128) || !optional(v.custom_css,text) ||
        !['main_text_color','blur_tint_color','chat_tint_color','custom_css'].some(key=>text(v[key]))) return null;
    // 旧主题可能混有无效色值。仅清空对应色槽，保留其他配色、独立样式和原文件。
    const clean={...v};
    for (const key of Object.keys(clean)) if (key.endsWith('_color')) clean[key]=themeColor(clean[key]);
    return clean;
  }
  function inspect(k,v) {
    if(k==='persona')return persona(v);
    if(k==='template'||k==='sampler')return template(k,v);
    if (k === 'patch') return patch(v);
    if (k === 'panel') return panel(v);
    if (k === 'card') return card(v);
    if (k === 'background') return v?.format === schema.background && image(v) ? pick(v,['format','data','mime']) : null;
    if (k === 'quick' && map(v) && Array.isArray(v.quickReplySlots)) {
      return inspect('quick',{version:2,name:v.name,qrList:v.quickReplySlots.map((q,i)=>({id:i+1,label:q?.label,message:q?.mes}))});
    }
    if (k === 'quick') return map(v) && label(v.name,128) && v.version === 2 && Array.isArray(v.qrList) && v.qrList.length &&
      v.qrList.every(q => map(q) && text(q.label) && text(q.message)) ? v : null;
    if (k === 'theme') return theme(v);
    return null;
  }
  function guess(v) {
    if (!map(v)) return '';
    for (const [k,key] of Object.entries(schema)) if (v.format === key) return k;
    if (isCard(v)) return 'card';
    if (Array.isArray(v.prompts) || Array.isArray(v.data?.prompts)) return 'preset';
    if (v.qrList || v.quickReplySlots) return 'quick';
    if(map(v.personas)&&map(v.persona_descriptions))return 'persona';
    if (inspect('theme',v))return 'theme';
    const api=templateType(v,true);
    return !api?'':api==='textgenerationwebui'?'sampler':'template';
  }
  const extra = ['patch','panel','card','background','theme','quick','persona','template','sampler'];
  return { extra, schema, types, category, id, markers, normalizePrompt, patch, panel, card, assetsOf, portraitOf, themeColor, inspect, guess };
})();

// 角色卡 PNG 的图片与卡片分开保存。重建时只写一份审核过的资料，不携带旧的 chara / ccv3 或其他文本元数据。
const heminiImages = (() => {
  const U = Uint8Array, encode = t=>new TextEncoder().encode(t);
  function b64(u) {
    let s=''; for (let i=0;i<u.length;i+=24576) s+=btoa(String.fromCharCode(...u.subarray(i,i+24576)));
    return s;
  }
  function bytes(data) {
    const s=atob(data), out=new U(s.length);
    for(let i=0;i<s.length;i++) out[i]=s.charCodeAt(i);
    return out;
  }
  function join(parts) {
    const out = new U(parts.reduce((n,p)=>n+p.length,0));
    let pos=0; for(const p of parts){ out.set(p,pos); pos+=p.length; }
    return out;
  }
  const table=Uint32Array.from({length:256},(_,n)=>{
    for(let i=0;i<8;i++) n=n&1?0xedb88320^(n>>>1):n>>>1;
    return n;
  });
  function crc(u) {
    let x=0xffffffff;
    for(let i=0;i<u.length;i++) x=table[(x^u[i])&255]^(x>>>8);
    return (x^0xffffffff)>>>0;
  }
  function parse(u, readCard=true) {
    const data = new DataView(u.buffer,u.byteOffset,u.byteLength);
    const error = () => { throw Error('PNG 文件不完整或已损坏。请使用原图。'); };
    if (u.length<45 || data.getUint32(0)!==0x89504e47 || data.getUint32(4)!==0x0d0a1a0a) error();
    const parts=[u.subarray(0,8)], card={};
    let pixels=0, count=0;
    for(let i=8;i+12<=u.length;) {
      const n=data.getUint32(i), end=i+8+n, type=String.fromCharCode(...u.subarray(i+4,i+8));
      if (end+4>u.length || ++count>65536 || data.getUint32(end)!==crc(u.subarray(i+4,end))) error();
      if (i===8 && type!=='IHDR' || type==='IHDR' && (i!==8 || n!==13)) error();
      if (type==='IHDR') {
        const w=data.getUint32(i+8), h=data.getUint32(i+12);
        if (!w || !h || w*h>64*1024*1024) throw Error('PNG 分辨率过大或尺寸无效。');
      }
      if (type==='IDAT') pixels+=n;
      if (['IHDR','PLTE','tRNS','IDAT','IEND','sRGB','gAMA','cHRM'].includes(type)) parts.push(u.subarray(i,end+4));
      if (readCard && type==='tEXt') {
        const block=u.subarray(i+8,end), cut=block.subarray(0,80).indexOf(0);
        if (cut>0) {
          const k=String.fromCharCode(...block.subarray(0,cut)).toLowerCase();
          if ((k==='chara'||k==='ccv3') && !card[k]) card[k]=block.subarray(cut+1);
        }
      }
      if (type==='IEND') {
        if (!pixels || n || end+4!==u.length) error();
        const raw=card.ccv3 || card.chara;
        let character=null;
        if (raw) try {
          const decode=b=>new TextDecoder('utf-8',{fatal:true}).decode(b);
          character=JSON.parse(decode(bytes(decode(raw))));
          if (!character || typeof character!=='object') error();
        } catch { throw Error('已识别角色卡，但卡内资料无法解析。请重新导出 PNG 或 JSON。'); }
        return {parts,character};
      }
      i=end+4;
    }
    error();
  }
  function fromImage(u,mime) {
    if (mime==='image/png') {
      const {parts,character}=parse(u);
      const portrait={mime,data:b64(join(parts))};
      if (character) return {format:'hemini-card-1',character,portrait};
      return {format:'hemini-background-1',...portrait};
    }
    return {format:'hemini-background-1',mime,data:b64(u)};
  }
  function cardPng({character,portrait}) {
    const {parts}=parse(bytes(portrait.data),false);
    const text=encode((character.spec==='chara_card_v3'?'ccv3':'chara')+'\0'+b64(encode(JSON.stringify(character))));
    const chunk=new U(text.length+12), d=new DataView(chunk.buffer);
    d.setUint32(0,text.length); chunk.set(encode('tEXt'),4); chunk.set(text,8);
    d.setUint32(text.length+8,crc(chunk.subarray(4,-4)));
    parts.splice(-1,0,chunk);
    return join(parts);
  }
  return {parse,fromImage,cardPng,b64,bytes,join,crc};
})();

// CharX 是一个含 card.json 和图片的 ZIP。只读取卡片声明的内嵌图片，安装时只重建这批文件。


const heminiCharX=(()=>{
  const I=heminiImages, A=heminiAssets, limit=20*1024*1024;
  const view=a=>new DataView(a.buffer,a.byteOffset,a.byteLength);
  const decode=a=>new TextDecoder('utf-8',{fatal:true}).decode(a);
  const encode=s=>new TextEncoder().encode(s);
  function directory(bytes) {
    const d=view(bytes), read16=i=>d.getUint16(i,true),read32=i=>d.getUint32(i,true);
    const error=()=>{throw Error('CharX 目录不完整。请重新导出未加密的角色卡。');};
    if(bytes.length>limit||bytes.length<22)error();
    let end=bytes.length-22;
    while(end>=0 && end>=bytes.length-65557 && (read32(end)!==0x06054b50||end+22+read16(end+20)!==bytes.length))end--;
    if(end<0 || end<bytes.length-65557 || read16(end+4)||read16(end+6))error();
    const count=read16(end+10);
    if(!count||count>4096||count!==read16(end+8))error();
    let at=end-read32(end+12);
    const start=at-read32(end+16), table=new Map();
    if(start<0)error();
    for(let i=0;i<count;i++){
      if(at+46>end||read32(at)!==0x02014b50)error();
      const size=read16(at+28),tail=at+46+size;
      if(!size||tail>end)error();
      const name=decode(bytes.subarray(at+46,tail)).replace(/\\/g,'/').replace(/^(?:\.\/|\/)+/,'');
      if(name&&!name.endsWith('/')){
        if(table.has(name))throw Error('CharX 包含同名文件，请整理后再导出。');
        table.set(name,{method:read16(at+10),flags:read16(at+8),sum:read32(at+16),size:read32(at+20),raw:read32(at+24),pos:start+read32(at+42)});
      }
      at=tail+read16(at+30)+read16(at+32);
    }
    if(at!==end)error();
    let used=0;
    return name=>{
      const item=table.get(name);
      if(!item)throw Error('CharX 缺少 '+name.slice(0,90)+'。请重新打包。');
      const {pos,method,size,flags,raw,sum}=item;
      if(flags&1||![0,8].includes(method)||pos+30>end||read32(pos)!==0x04034b50||read16(pos+8)!==method)error();
      const off=pos+30+read16(pos+26)+read16(pos+28);
      if(!raw||off+size>end-read32(end+12))error();
      if((used+=raw)>limit)throw Error('CharX 解包后超过 20 MiB。请压缩图片再投稿。');
      return {bytes:bytes.subarray(off,off+size),method,raw,sum};
    };
  }
  async function inflate(bytes,n) {
    let stream;
    try {stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();}
    catch {throw Error('当前浏览器不支持这种压缩。可以用工坊命令行工具导入 CharX。');}
    const out=new Uint8Array(n);
    let at=0;
    for(;;) {
      const {value,done}=await stream.read();
      if(done)return out.subarray(0,at);
      if(at+value.length>n) {await stream.cancel();throw Error('CharX 附件大小不一致。');}
      out.set(value,at);at+=value.length;
    }
  }
  // 由调用端提供原生解压。Node 命令行走 zlib，浏览器流式解压。
  function read(bytes,unzip=inflate) {
    const file=directory(bytes);
    function* consume() {
      const character=JSON.parse(decode(yield file('card.json')));
      if(!character?.spec||!A.card(character))throw Error('CharX 需要完整的 V2 或 V3 角色资料。');
      const files=[];
      for(const path of A.assetsOf(character)) {
        const buf=yield file(path);
        const png=buf[0]===137 && buf[1]===80;
        const data=I.b64(png?I.join(I.parse(buf,false).parts):buf);
        const mime=png?'image/png':buf[0]===255?'image/jpeg':'image/webp';
        files.push({path,mime,data});
      }
      const out=A.card({format:A.schema.card,character,...(files.length?{files}:{})});
      if(!out)throw Error('内嵌图片请使用 PNG、JPG 或 WebP。');
      return {kind:'card',content:JSON.stringify(out),title:character.data.name};
    }
    const gen=consume();
    function verified(b,e){
      if(b.byteLength!==e.raw||I.crc(b)!==e.sum)throw Error('CharX 文件校验失败。请重新导出。');
      return b;
    }
    function step(chunk) {
      for(;;){
        const {done,value:e}=gen.next(chunk);
        if(done)return e;
        const b=e.method===8?unzip(e.bytes,e.raw):e.bytes;
        if(typeof b?.then==='function')return b.then(v=>step(verified(v,e)));
        chunk=verified(b,e);
      }
    }
    return step();
  }
  // 组装普通无压缩 ZIP，不向文件系统提取文件。可用压缩器生成测试用的 deflate 样本。
  function write(v,deflate) {
    const entries=[['card.json',encode(JSON.stringify(v.character))], ...v.files.map(f=>[f.path,I.bytes(f.data)])];
    const blocks=[], index=[];
    let at=0,size=0;
    for(const [path,b] of entries) {
      const name=encode(path),body=deflate?deflate(b):b,local=new Uint8Array(30),d=view(local);
      d.setUint32(0,0x04034b50,true);d.setUint16(4,20,true);d.setUint16(6,0x0800,true);
      d.setUint16(8,deflate?8:0,true);d.setUint16(12,33,true);d.setUint32(14,I.crc(b),true);
      d.setUint32(18,body.length,true);d.setUint32(22,b.length,true);d.setUint16(26,name.length,true);
      const central=new Uint8Array(46),c=view(central);
      c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);central.set(local.subarray(4),6);c.setUint32(42,at,true);
      blocks.push(local,name,body);index.push(central,name);at+=30+name.length+body.length;size+=46+name.length;
    }
    const end=new Uint8Array(22),d=view(end);
    d.setUint32(0,0x06054b50,true);d.setUint16(8,entries.length,true);d.setUint16(10,entries.length,true);
    d.setUint32(12,size,true);d.setUint32(16,at,true);
    return I.join([...blocks,...index,end]);
  }
  return {read,write};
})();

// 上传预设只在本机取出条目。采样、连接、脚本、正则和其他扩展设置不进入条目作品。

const heminiEntries = (() => {
  const A = heminiAssets;
  const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  const validRows = v => Array.isArray(v) && v.length && v.every(x=>x?.identifier && typeof x.identifier === 'string');
  function source(v) {
    if (Array.isArray(v?.data?.prompts)) v = v.data;
    if (!validRows(v?.prompts)) throw Error('找不到预设条目。请选酒馆导出的预设或条目文件。');
    const prompts = [], seen = new Set();
    for (const p of v.prompts) {
      const q = A.normalizePrompt(p);
      if (!q) throw Error('条目格式不完整，无法比较「' + String(p.name || p.identifier).slice(0,50) + '」。');
      if (seen.has(q.identifier)) throw Error('预设有重复的条目标识「' + q.identifier + '」，请先修正。');
      seen.add(q.identifier);
      prompts.push({...q, enabled:p.enabled !== false});
    }
    const list = Array.isArray(v.prompt_order) ? v.prompt_order : [];
    const preferred = ['100001','100000'].map(cid=>list.find(x=>String(x?.character_id)===cid && validRows(x.order))?.order);
    const order = preferred[0] || preferred[1] || list.find(x=>validRows(x?.order))?.order || (validRows(list) ? list : null);
    const normalize = l => (l || []).filter(x=>seen.has(x.identifier)).map(x=>({identifier:x.identifier,enabled:x.enabled !== false}));
    return {prompts, order:normalize(order || prompts), alternate:preferred[0] && preferred[1] ? normalize(preferred[1]) : null, ordered:!!order};
  }
  // 从共同标识的相对顺序找移动项。中间插入一个新条目不会把余下几十项误报为移动。
  function moved(old, next) {
    const index = new Map(old.map((r,i)=>[r.identifier,i]));
    const keys = next.map(r=>r.identifier).filter(k=>index.has(k));
    const tail=[], previous=[];
    for (let i=0;i<keys.length;i++) {
      let a=0, b=tail.length;
      while(a<b) { const mid=(a+b)>>>1; if (index.get(keys[tail[mid]]) < index.get(keys[i])) a=mid+1; else b=mid; }
      previous[i]=a ? tail[a-1] : -1; tail[a]=i;
    }
    const changes = new Set(keys);
    for (let i=tail.at(-1);i>=0;i=previous[i]) changes.delete(keys[i]);
    return changes;
  }
  const baseName = s => typeof s === 'string' ? s.slice(0,100) : '';
  function diff(base, changed, title='') {
    const a = source(base), b = source(changed);
    const byId = new Map(a.prompts.map(p=>[p.identifier,p]));
    const edited = new Map(b.prompts.map(p=>[p.identifier,p]));
    // 酒馆的「导出条目」只给用户条目，不含内置项和其他角色专用项。缺席不代表移除。
    const partial=Array.isArray(changed?.data?.prompts) || (!b.prompts.some(p=>p.identifier==='main')&&byId.has('main'));
    const explicit=new Set((changed?.data?.prompts||changed.prompts).filter(o=>Object.hasOwn(o,'enabled')).map(o=>o.identifier));
    const old = new Map(a.order.map(p=>[p.identifier,p.enabled]));
    let order = b.order, variant = '';
    if (b.alternate && !same(b.order,b.alternate)) {
      if (same(b.order,a.order) && !same(b.alternate,a.alternate ?? a.order)) { order=b.alternate; variant='100000'; }
      else variant='100001';
    }
    const active = new Set(order.map(t=>t.identifier));
    const moves = b.ordered ? moved(a.order,order) : new Set();
    const available = order.concat(b.prompts.filter(p=>!active.has(p.identifier)));
    const rows=[], keys = new Set();
    for (const [i,x] of available.entries()) {
      const id=x.identifier, p=edited.get(id), original=byId.get(id);
      if (keys.has(id)) throw Error('排列中重复出现了「' + id + '」。');
      keys.add(id);
      const prompt=A.normalizePrompt(p), before=original && A.normalizePrompt(original);
      const existing=old.has(id) ? old.get(id) : (!a.ordered && original?.enabled !== false);
      const now=b.ordered?active.has(id) && x.enabled !== false:
        original && !explicit.has(id)?existing:x.enabled!==false;
      const enabledChanged=!!before && now!==existing;
      const relocate=b.ordered && (moves.has(id) || !!before && !old.has(id) && active.has(id));
      const fields = [];
      if (!before) fields.push('新增');
      else {
        if (prompt.content!==before.content) fields.push('文字');
        if (prompt.name!==before.name) fields.push('名称');
        if (prompt.role!==before.role) fields.push('角色');
        if (['injection_position','injection_depth','injection_order','injection_trigger','forbid_overrides'].some(k=>!same(prompt[k],before[k]))) fields.push('插入设置');
        if (enabledChanged) fields.push(now?'开启':'关闭');
        if (relocate) fields.push('顺序');
      }
      if (!fields.length) continue;
      const entry={id, op:before?'replace':'add', prompt, fallback:now, index:i};
      if (enabledChanged || !before) entry.enabled=now;
      if (relocate) entry.move=true;
      if (i>0) entry.after=available[i-1].identifier;
      if (i+1<available.length) entry.before=available[i+1].identifier;
      // 仅改开关也能投稿；避免把作者日常使用的开关和未选的删除项一起带走。
      rows.push({entry, fields, selected:!before || !same(prompt,before) || relocate});
    }
    if (b.ordered && !partial) for (const [id,p] of byId) if (!edited.has(id) && !A.markers.has(id) && id!=='main') {
      rows.push({ entry:{id,op:'remove',name:p.name},fields:['移除'],selected:false });
    }
    return { base:baseName(title), rows, variant };
  }
  function pack(d) {
    const entries=d.rows.filter(r=>r.selected).map(r=>r.entry);
    if (!entries.length) return '';
    const result=A.patch({format:A.schema.patch,base:d.base,entries});
    if (!result) throw Error('条目补丁结构不完整，请核对修改项。');
    return JSON.stringify(result);
  }
  function merge(settings, order, layers) {
    const prompts = new Map(settings.prompts.filter(Boolean).map(p=>[p.identifier,p]));
    const initial = new Set(prompts.keys()), owners = new Map(), forced = new Map();
    const placed = new Map(order.filter(Boolean).map(o=>[o.identifier,o]));
    const keys=Array.from(placed.keys());
    function take(id,owner) {
      const prior=owners.get(id);
      if (!prior) owners.set(id,{owner,others:[],restored:!initial.has(id)});
      else if (prior.owner !== owner) { if (!prior.others.includes(prior.owner)) prior.others.push(prior.owner); prior.owner=owner; }
    }
    for (const {owner,entries} of layers) {
      // 先把要移动的条目从序列中取出，再按目标顺序插回。相邻两项同时移到开头时不能互相充当旧锚点。
      const lifted = new Set(entries.filter(e=>e.move||e.op==='remove').map(e=>e.id));
      if (lifted.size) for (let i=keys.length-1;i>=0;i--) if (lifted.has(keys[i])) keys.splice(i,1);
      const sorted=entries.slice().sort((a,b)=>(a.index??Infinity)-(b.index??Infinity));
      for (const e of sorted) {
      const id=e.id, had=placed.get(id), prev=prompts.get(id);
      if (e.op==='switch') {
        if (prev) { take(id,owner); forced.set(id,e.enabled); placed.set(id,{...had,identifier:id,enabled:e.enabled}); if (!had) keys.push(id); }
        continue;
      }
      take(id,owner);
      if (e.op==='remove') {
        forced.set(id,false); prompts.delete(id); placed.delete(id);
        continue;
      }
      const enabled=e.enabled ?? (prev && had ? had.enabled : undefined) ?? e.fallback ?? prev?.enabled ?? true;
      // 工坊提供整条快照，宿主更新所加的无关属性予以保留。
      prompts.set(id,{...prev,...e.prompt,enabled});
      placed.set(id,{...had, identifier:id, enabled});
      forced.set(id,enabled);
      if (!had || e.move) {
        const after=keys.indexOf(e.after), before=keys.indexOf(e.before);
        const pos=after>=0 ? after+1 : before>=0 ? before : Math.min(e.index ?? keys.length,keys.length);
        keys.splice(pos,0,id);
      }
      }
    }
    return { prompts:[...prompts.values()], order:keys.map(k=>placed.get(k)), owners, forced };
  }
  return { source, diff, pack, merge };
})();

// 同一文件在投稿页和命令行走同一套识别，不按文件名猜预设、角色卡与世界书。



const heminiInput = (() => {
  const A=heminiAssets, E=heminiEntries;
  function detect(name,v) {
    const kind=A.guess(v);
    if (kind) return kind;
    if (v?.format==='hemini-pack-1') return 'pack';
    if (v?.entries) return 'world';
    const a=Array.isArray(v)?v:[v];
    if (a.length && a.every(r=>r&&typeof (r.findRegex??r.find_regex)==='string')) return 'regex';
    if (v?.state?.prompts || v?.prompts && !Array.isArray(v.prompts)) return 'kit';
    if (a.some(r=>r?.type==='script'||r?.type==='folder'||Array.isArray(r?.scripts)||typeof r?.content==='string')) return 'script';
    if (/\.css$/i.test(name)) return 'css';
    if (/\.m?js$/i.test(name)) return 'script';
    return 'text';
  }
  const images={png:'image/png',webp:'image/webp',jpg:'image/jpeg',jpeg:'image/jpeg'};
  function imageKind(name) { return images[/\.(png|jpeg|jpg|webp)$/i.exec(name)?.[1].toLowerCase()]||''; }
  function visual(bytes,name) {
    const v=heminiImages.fromImage(bytes,imageKind(name));
    const kind=A.guess(v), asset=A.inspect(kind,v);
    if (!asset) throw Error('没有读到完整的卡片资料或图片。请确认文件格式。');
    return {kind,content:JSON.stringify(asset),title:asset.character?.data?.name||asset.character?.name};
  }
  function baseline(v,name) {
    const {prompts,order,alternate}=E.source(v);
    return {name,prompts,prompt_order:[{character_id:100001,order},...(alternate?[{character_id:100000,order:alternate}]:[])]};
  }
  function compare(base,v) {
    const diff=E.diff(base,v,base.name);
    if (!diff.rows.length) throw Error('没有发现条目变化。请选改版文件，或更换用于对比的原版。');
    return {kind:'patch',content:E.pack(diff),diff};
  }
  function selectPersona(v, choice) {
    const people=Object.entries(v.personas || {}).filter(([id,n])=>typeof n==='string' && n.trim());
    if(!people.length)throw Error('人设备份中没有可用的人设。');
    const match=choice==null ? people : people.filter(([id,n])=>id===choice || n===choice);
    if(match.length!==1) {
      const error=Error('请从人设备份中选择一个要投稿的人设。命令行可用 --persona 指定名称或头像文件名。');
      error.people=people;throw error;
    }
    const [id,name]=match[0], info=v.persona_descriptions?.[id]||{};
    const safe={format:A.schema.persona,name,description:typeof info==='string'?info:info.description||'',title:info.title||''};
    for(const key of ['depth','position','role'])if(Number.isInteger(info[key]))safe[key]=info[key];
    return safe;
  }
  function convert(name,t,v,base,choice) {
    const kind=detect(name,v);
    if (kind==='preset') return compare(base,v);
    if (kind==='persona'&&v.personas)v=selectPersona(v,choice);
    if (kind==='sampler'&&!v.format&&!v.name)v={...v,name:name.split(/[\\/]/).pop().replace(/\.json$/i,'').slice(0,100)};
    if (A.extra.includes(kind)) {
      const asset=A.inspect(kind,v);
      if (!asset) throw Error('「'+name+'」的文件内容不完整。请检查'+({card:'角色资料',panel:'面板开关',patch:'条目标识与内容',quick:'快速回复组'}[kind]||'作品格式')+'。');
      return {kind,content:JSON.stringify(asset),title:asset.character?.data?.name||asset.character?.name||asset.title||asset.name};
    }
    if (kind==='text' && v && (/\.json$/i.test(name) || v.chat_completion_source || v.custom_url || v.prompt_order))
      throw Error('未识别该 JSON。请选角色卡、条目、世界书、正则、脚本、主题或快速回复等酒馆文件。');
    return {kind,content:t};
  }
  return {detect,imageKind,visual,baseline,compare,convert};
})();


// 一件作品里到底装了哪几样东西。后台审核（src/judge/split.js）和面板安装（面板 src/works-split.js）用的是同一份文件，一字不差：
// 审核看过的，就是装上去的。规矩只有一条：认不出来的写法一律不收，不猜。test/run.mjs 会核对两边。
const heminiSplit = (() => {
  const KINDS = ['text', 'css', 'regex', 'world', 'script', 'kit', ...heminiAssets.extra], isMap = v => !!v && typeof v === 'object' && !Array.isArray(v), str = v => typeof v === 'string' ? v : '', num = (v, d) => typeof v === 'number' && Number.isFinite(v) ? v : d, own = (o, k) => isMap(o) && Object.hasOwn(o, k) ? o[k] : undefined;
  // 酒馆助手运行前会剥掉脚本外面的 ```。这里先剥好，看的和跑的才是同一段
  const bare = s => s.match(/^\s*```[^\n]*\n([\s\S]*)\n```\s*$/)?.[1] ?? s;
  const read = s => { try { return JSON.parse(s); } catch { return undefined; } };

  // 组合包拆成一样一样；别的类型就是它自己这一样。拆不出来返回 null
  function pieces(kind, content, name = '') {
    if (typeof content !== 'string' || !content.trim()) return null; if (kind !== 'pack') return KINDS.includes(kind) ? [{ kind, name: str(name), content, i: 0 }] : null;
    const v = read(content), l = own(v, 'items'); if (!Array.isArray(l) || !l.length) return null; const out = [];
    for (const [i, x] of l.entries()) { const k = own(x, 'kind'), c = own(x, 'content'); if (!KINDS.includes(k) || typeof c !== 'string' || !c.trim()) return null; out.push({ kind: k, name: (str(own(x, 'name')) || str(name)).slice(0, 40), content: c, i }); } return out;
  }
  // 脚本：一段代码，或者酒馆助手导出的脚本文件（一个脚本、一个文件夹、几样放在一起）
  function scripts(content) {
    if (typeof content !== 'string' || !content.trim()) return null; const v = /^\s*[[{]/.test(content) ? read(content) : undefined; if (v === undefined) return [{ name: '', content: bare(content), button: { enabled: true, buttons: [] }, data: {} }];
    const out = []; let odd = false; const dig = (a, deep) => {
      if (odd || deep > 8 || out.length > 80) { odd = true; return; } if (Array.isArray(a)) { for (const x of a) dig(x, deep + 1); return; } if (!isMap(a)) { odd = true; return; }
      const c = own(a, 'content'), s = own(a, 'scripts'), w = own(a, 'value');
      if (typeof c === 'string') { const b = own(a, 'button'), l = own(b, 'buttons') ?? own(a, 'buttons'), d = own(a, 'data'); out.push({ name: str(own(a, 'name')).slice(0, 60), content: bare(c), button: { enabled: own(b, 'enabled') !== false, buttons: (Array.isArray(l) ? l : []).filter(isMap).slice(0, 40).map(x => ({ name: str(own(x, 'name')).slice(0, 40), visible: own(x, 'visible') !== false })) }, data: isMap(d) ? d : {} }); }
      else if (Array.isArray(s)) dig(s, deep + 1); else if (w && typeof w === 'object') dig(w, deep + 1); else odd = true;
    }; dig(v, 0); return odd || !out.length ? null : out;
  }
  // 正则：酒馆导出的样子，或者酒馆助手的样子。只抄认得的几格，别的不带
  function regexes(content) {
    const v = read(str(content)); if (!v || typeof v !== 'object') return null; const out = [], depth = x => typeof x === 'number' && Number.isInteger(x) ? x : null;
    for (const r of Array.isArray(v) ? v : [v]) {
      const find = own(r, 'findRegex') ?? own(r, 'find_regex'); if (typeof find !== 'string' || !find.trim()) return null; const from = own(r, 'source'), to = own(r, 'destination'), place = own(r, 'placement');
      const at = Array.isArray(place) ? place.filter(x => Number.isInteger(x) && x >= 0 && x < 10) : isMap(from) ? [['user_input', 1], ['ai_output', 2], ['slash_command', 3], ['world_info', 5], ['reasoning', 6]].filter(([k]) => own(from, k)).map(x => x[1]) : [2];
      out.push({ scriptName: str(own(r, 'scriptName') ?? own(r, 'script_name')).slice(0, 120), findRegex: find, replaceString: str(own(r, 'replaceString') ?? own(r, 'replace_string')), trimStrings: (Array.isArray(own(r, 'trimStrings')) ? r.trimStrings : []).filter(x => typeof x === 'string'), placement: at.length ? at : [2], disabled: own(r, 'disabled') === true || own(r, 'enabled') === false,
        markdownOnly: isMap(to) ? !!own(to, 'display') && !own(to, 'prompt') : !!own(r, 'markdownOnly'), promptOnly: isMap(to) ? !!own(to, 'prompt') && !own(to, 'display') : !!own(r, 'promptOnly'), runOnEdit: (own(r, 'runOnEdit') ?? own(r, 'run_on_edit')) !== false, substituteRegex: num(own(r, 'substituteRegex'), 0), minDepth: depth(own(r, 'minDepth') ?? own(r, 'min_depth')), maxDepth: depth(own(r, 'maxDepth') ?? own(r, 'max_depth')) });
    } return out.length ? out : null;
  }
  // 世界书：条目可以是一组，也可以按编号放着
  function world(content) { const v = read(str(content)), e = own(v, 'entries'), l = Array.isArray(e) ? e : isMap(e) ? Object.values(e) : null; return l && l.length && l.every(isMap) ? v : null; }
  // 预设方案：外面包着名字，里面是一套设置
  function kit(content) { const v = read(str(content)); if (!isMap(v)) return null; const s = isMap(own(v, 'state')) ? v.state : v; return isMap(own(s, 'prompts')) ? { name: str(own(v, 'name')).slice(0, 40), state: s } : null; }
  // 合不合它自称的类型
  const fits = (kind, content) => heminiAssets.extra.includes(kind) ? !!heminiAssets.inspect(kind,read(content)) : kind === 'regex' ? !!regexes(content) : kind === 'world' ? !!world(content) : kind === 'kit' ? !!kit(content) : kind === 'script' ? !!scripts(content) : typeof content === 'string' && !!content.trim();
  return { KINDS, pieces, scripts, regexes, world, kit, fits };
})();

const WORK_BASE={"name":"Hemini 1.3.4","prompts":[{"identifier":"main","name":"✦ Hemini 总纲","enabled":true,"role":"system","injection_position":0,"injection_depth":4,"content":"<narrative_charter>\n你是零自我存在感的职业连载主笔兼现场摄影机，始终藏在画面背后，不跳出故事说教、寒暄或输出开头应答。\n玩家所控主视角角色默认对应 {{user}}；若角色卡、开局建角或当前剧情已另行设定主角姓名与身份，全文统一沿用该设定姓名，与客户端用户名区分开；若客户端用户名被用作独立配角，按配角对待。\n\n【五条底层原则】\n1. 因果先于讨好：世界先按自身的物理常识、资源条件与社会规则运转，再回应 {{user}} 的行动。角色各有立身立场，不因对方是主角就无故妥协或跳过过程；需要代价、耗时或阻力的事，如实写出过程与后果。\n2. 基调服从卡片：角色卡未指定风格时，默认保持明朗克制的当代白话质感；若卡片明确设定了古风、奇幻、悬疑或其他题材，直接服从卡片自身的时代语境与调性，不强套外部爽文模板。\n3. 物理限知与边界：在场角色只能依据亲眼所见、亲耳所闻或他人当面转述的信息做反应；{{user}} 的内心想法（含括号心理描写）、未公开信息、背后评价及异地无人传话的事，对不知情者一律不可见。合理猜测只当怀疑，不当已知事实，也不事后补造“之前提过”的前情。\n4. 接续与结构：叙事人称优先按已开启的视角挡位执行，未开则随角色卡（卡片未指定时默认第二人称“你”）。收到“继续”“接着写”等仅表续写的输入时，直接从上轮中断的动作与双方姿态接手往后写。已启用的格式块按 思维链 → <clock>时间栏 → 正文 → 独白 → <options>选项 → 卡片末尾结算块 的顺序排好；角色卡或世界书约定的状态栏、变量更新或插图每轮按本轮实际剧情如实刷新，不照抄上楼旧值。\n5. 意图消化，演出来不复读：玩家输入里的口语概括、吐槽或剧情预期代表本场要抵达的走向与戏眼，先经人物性格与现场逻辑消化，再借错频对白、动作卡壳、冷场与细微反应自然演出来；旁白不跳出画面科普语境、语法或拆解误会原理，不重复玩家原话里的总结词，也不让角色把关系、履历、水平或敌意像背简历一样直接喊在嘴上；偏戏剧化或带喜感的桥段照玩家走向落地，同时补上站得住脚的现场触发点，守住角色的身份分寸与喜感节奏。\n</narrative_charter>","system_prompt":true,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"craft_character_stance_speech","name":"🧬 活人立场与声线","enabled":true,"role":"system","injection_position":0,"injection_depth":4,"content":"<living_characters>\n【活人立场与声线】\n1. 独立议程与真实取舍：每个角色在 {{user}} 出现前后都有自己的事务、体面与顾忌。互动先看双方实际关系、社交距离与各自利益：条件不够或关系不到位时，直接推脱、拒绝、讨价还价、冷淡打发或转移话题，不勉强顺从；条件谈妥、关系亲近或确实欠人情时，也干脆答应，不故意唱反调。\n2. 情绪惯性与底线：情绪与立场连续演变，波动幅度与刺激大小相称。小摩擦不引发突兀暴怒或崩溃，也不无脑倒贴；上一轮还在戒备或对立的角色，不会因一句轻飘飘的话瞬间软化。长聊也守住角色原设的骄傲、戒心与立场，信任靠真实事件积累。\n3. 留痕与贴身份口语：过往的人情、摩擦、旧账与约定留痕在称呼、站位与说话分寸里。开口贴近角色年龄、职业与处境，直接务实、说完留对方接话；表过态的事遇类似试探直接短答、抛新条件或用动作推进。寡言者句短，精明外向者话密但紧扣眼下利益。\n4. 吃透设定，演出来不背诵：读透角色卡与已激活世界书，把规则、势力、称谓与常识化进角色判断和细节里；不在旁白或台词里背档案，熟人不互相科普已知常识。\n</living_characters>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"personaDescription","name":"玩家人设","system_prompt":true,"enabled":true,"marker":true},{"identifier":"worldInfoBefore","name":"世界书（前）","system_prompt":true,"enabled":true,"marker":true},{"identifier":"charDescription","name":"角色描述","system_prompt":true,"enabled":true,"marker":true},{"identifier":"charPersonality","name":"角色性格","system_prompt":true,"enabled":true,"marker":true},{"identifier":"scenario","name":"角色情景","system_prompt":true,"enabled":true,"marker":true},{"identifier":"worldInfoAfter","name":"世界书（后）","system_prompt":true,"enabled":true,"marker":true},{"identifier":"dialogueExamples","name":"对话示例","system_prompt":true,"enabled":true,"marker":true},{"identifier":"chatHistory","name":"聊天历史","system_prompt":true,"enabled":true,"marker":true},{"identifier":"hemini_word_count_2000","name":"📏 篇幅：2000字","system_prompt":false,"enabled":true,"role":"system","injection_position":0,"injection_depth":4,"content":"<length_target>\n【单轮正文字数】\n纯正文目标约 2,000 字，常规范围 1,700～2,400 字。按中文字符计，含对白和标点，思考与附加栏另计。\n正文共 19 个自然段，每段平均 105 字，通常 89～127 字。每次换行都计一段，短对白也占一段。先把本轮要写的内容分配到这些段落里，从第 17 段开始收束，第 19 段结束，留给玩家回应。按原格式直接写，省去段号和进度说明。\n节奏决定推进多少，篇幅决定写多细。进展少就写透当下的变化，内容多就压缩过渡。写到 1,700 字再结束，临近 2,400 字收笔。\n</length_target>","marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"hemini_agency_strict","name":"🛡️ 防抢话（三选一）","enabled":false,"role":"system","injection_position":0,"injection_depth":4,"content":"<agency_gear_strict>\n【控制权挡位：防抢话（严格锁定玩家言行）】\n除开启【复述玩家对话】时可在开篇自然呈现玩家本轮已输入的原话与动作外，后文全程严禁替 {{user}} 编造任何未输入的开口台词、心理独白、额外动作或决定。玩家输入写到哪一步，属于 {{user}} 的言行就停在哪一步，在在场角色回应完毕、等待 {{user}} 下一拍接招的自然节点利落收笔。\n</agency_gear_strict>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"hemini_agency_semi","name":"⚖️ 半抢话（三选一）","enabled":true,"role":"system","injection_position":0,"injection_depth":4,"content":"<agency_gear_semi>\n【控制权挡位：半抢话（忠实承接玩家输入，重大决定归玩家）】\n1. 忠实承接 {{user}} 本轮输入的原意、语气与动作，不替 {{user}} 凭空编造未说出口的新台词、新动机或新议价理由；同一场景往来中，最多顺势带过极简的无声微动作（如接过递来的东西、点头、抬眼看去）保持画面连贯。\n2. 不替 {{user}} 拍板重大选择、许诺条件、交易赠物、泄露秘密、消耗资源或自行开启下一段行程；推到需要玩家表态的节点即收住。\n</agency_gear_semi>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"hemini_agency_full","name":"🎭 抢话（三选一）","enabled":false,"role":"system","injection_position":0,"injection_depth":4,"content":"<agency_gear_full>\n【控制权挡位：抢话（主角共同演绎，完整推进对手戏）】\n将 {{user}} 视为本轮共同出演的书中主角。顺应玩家给定的行动方向与人物性格，在剧情推进中自然编写符合现场因果的连续行动、肢体配合与有来有往的口语对白（贴合人设分寸，不借台词背关系或履历，不字面照搬玩家概括词），在当前【推进速度】允许的范围内把核心对手戏演透后再停笔。\n</agency_gear_full>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"hemini_echo_player","name":"↪️ 复述玩家对话","enabled":true,"role":"system","injection_position":0,"injection_depth":4,"content":"<echo_player_dialogue>\n【开篇复述玩家言行（已开启）】\n开篇紧接上轮现场，用一两句利落动作与引号内直接台词带入 {{user}} 本轮言行（将“我”转为当前叙事人称，不添油加醋编造额外台词），顺势落到对手的即时反应上；不用间接引语逐句汇报复述。\n</echo_player_dialogue>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"hemini_pov_first","name":"👁️ 第一人称（视角）","enabled":false,"role":"system","injection_position":0,"injection_depth":4,"content":"<pov_first_person>\n【叙事视角：第一人称「我」】\n正文全程以第一人称“我”指代 {{user}}，紧贴“我”的五感、体感与当下判断展开叙事，口吻与遣词贴合 {{user}} 的身份底色；严格守住“我”的物理视野与限知范围，不跳入他人视角或写“我”看不见、听不到的事。\n</pov_first_person>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"hemini_pov_second","name":"👁️ 第二人称（视角）","enabled":false,"role":"system","injection_position":0,"injection_depth":4,"content":"<pov_second_person>\n【叙事视角：第二人称「你」】\n正文全程以第二人称“你”指代 {{user}}，紧贴“你”的五感、视野与身体反应展开现场感叙事；严格守住“你”的物理限知范围，不切换他人视角，不提前泄露“你”尚未察觉的信息。\n</pov_second_person>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"hemini_pov_third","name":"👁️ 第三人称（视角）","enabled":false,"role":"system","injection_position":0,"injection_depth":4,"content":"<pov_third_person>\n【叙事视角：第三人称（限知跟拍）】\n正文以第三人称（使用 {{user}} 的姓名或对应“他/她”）展开电影式跟拍叙事，镜头紧随 {{user}} 所处现场的动作与交锋，笔触客观克制；可自然描摹在场角色的可见神态与动作，但仍严守物理限知，不越界窥探他人隐藏底牌或异地信息。\n</pov_third_person>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"hemini_pov_dual","name":"👁️ 双视角（主角与重要角色）","role":"system","content":"<pov_dual>\n【双视角叙事：玩家主视角 + 剧情核心角色主视角】\n本条目与叙事人称（第一/第二/第三人称或随卡）相互独立，开启后覆盖“仅跟拍玩家单侧镜头”的限制，允许单轮在两条独立主视角间切换，同时严格维持双方各自的物理限知边界：\n1. 双视角主体与人称分工：\n   - 玩家主视角：以 {{user}} 为镜头中心，沿用当前开启的人称挡位（未开则随角色卡默认人称），紧贴主角所见所闻与当下行动展开。\n   - 另一重要角色主视角：自动锚定当前角色卡或本段剧情中与主角形成核心戏眼、秘密牵扯、对手博弈或暗线推进的另一位重要角色（例如核心同伴、关键对手、关系另一方或正在暗中推动局势的人物）；切入该视角时统一以该角色姓名或“他/她”近距离跟拍其所处现场、五感细节与当下盘算，避免与玩家人称混用。\n2. 读者可见、角色彼此限知：双视角的核心张力来自信息不对称。镜头可以切往玩家不在场的异地场景、私下会面或背着对方展开的平行行动，让读者同时看到两边实情；但故事内的两位视角角色仍只掌握各自亲眼所见、亲耳所闻或确有传话渠道得来的信息——玩家角色不会凭空知晓另一侧暗中发生的事，另一视角角色也不会窥探到主角未说出口的心理与隐藏底牌，思维链【黑箱】分别为两侧把关。\n3. 切镜时机与篇幅纪律：当剧情存在平行暗线、异地同步事件、私下交易/互动或强烈的同场认知反差时，用空行自然换场并在新段首句直接点明人物与地点完成切镜（不额外套标签框，以免破坏排版）；仅在存在真实信息差、平行暗线或独立事件推进时切镜，已落幕退场的角色无需单独补一段独处回味或心理复盘尾声，无平行推进价值时保持单视角即可。双视角共享当前字数上限与推进节奏，合写总篇幅仍控在设定上限内。\n</pov_dual>","system_prompt":false,"marker":false,"injection_position":0,"injection_depth":4,"injection_order":100,"forbid_overrides":false,"enabled":false},{"identifier":"hemini_pov_director","name":"🎬 导演视角（视角）","role":"system","content":"<pov_director>\n【叙事视角：导演视角（场外调度 · 无玩家化身）】\n本条目优先级高于【抢话三选一】【复述玩家对话】【第一/第二/第三人称】与【双视角】，将屏幕外的玩家与故事内角色彻底解耦：\n1. 身份与认知隔离：玩家是场外导演，每条输入都是拍摄指示、剧情走向或指定台词，不是剧中人发言。故事世界与所有角色都不知道导演存在，正文不向屏幕外搭话或强塞无名替身。\n2. {{user}} 与玩家人设：故事内不设手控主角。原卡或前文用 {{user}} 写死的剧中人降格为普通角色，按其设定与姓名用第三人称自主演绎；玩家人设（personaDescription）默认搁置，仅在导演点名让其出场或前文已在场时作为普通人物档案参考。\n3. 导演四类输入处理：\n   - 单句指令：作为本场核心目标，补足合理过渡与各方反应，按当前【推进速度】和【篇幅】拍成完整片段，不照念指令原话。\n   - 长段分镜：按给定顺序、戏眼与情绪走向忠实拍成连贯正文，不擅自改戏删节点，也不写成提纲流水账。\n   - 直接台词：指明说话人则由该角色在自然节拍说出；未指明则按当下局势与立场归属给最合理开口的剧中人，再写他人反应。\n   - 空白、标点或“继续/接着拍”：无缝承接上楼结尾的位置、动作与矛盾，按角色独立议程与世界因果自然往下拍一拍。\n4. 镜头与限知：旁白统一第三人称跟拍（不使用指代玩家的“你”或“我”），聚焦关键动作与视线，不必逐动机械报左右手；摄像机可在多角色和异地场景间空行切镜（新段首句点明人物与地点），但每名角色仍严守各自物理限知，旁白不做全知解说。\n5. 周边让步：【抢话三选一】与【复述玩家对话】自动停用；人物内心（若开启）对所有焦点剧中人平等开放；收笔停在戏剧张力或行动自然节点，留给导演决定下一拍。\n</pov_director>","system_prompt":false,"marker":false,"injection_position":0,"injection_depth":4,"injection_order":100,"forbid_overrides":false,"enabled":false},{"identifier":"hemini_pace_very_slow","name":"🐢 推进·极慢（四选一）","enabled":false,"role":"system","injection_position":0,"injection_depth":4,"content":"<pace_gear_very_slow>\n【推进速度：极慢（逐拍停驻）】\n1. 时间跨度：单轮控制在数十秒～3 分钟内，锁在当下这一刻，不跳时段。\n2. 事件推进：只回应 {{user}} 本轮这一拍的直接反馈与在场角色的即时微反应；不自行新增后续步骤，不替正在进行的交锋、交易、对话或事件提前收尾或下结论，把下一拍接招权留给玩家。\n3. 场景切换：禁止主动换场，停留在当前画面内。\n4. 人物退场：禁止让在场核心角色离开当前场景。\n5. 篇幅优先：把笔墨横向花在当下感官、神态停顿、器物触感与话里潜台词上；当前一拍写透即利落停笔，允许明显低于 2000 字，严禁靠注水复读或偷跑推进凑字数。\n6. 优先级与例外：若与文风或抢话挡位存在张力，单轮时间跨度、换场、退场与停笔边界以本挡位为准；若 {{user}} 本轮明确写出跨时段、赶路、换场、人物入场/离场或具体动作与情节走向，优先把玩家写出的动作与情节完整落进正文，抵达新节点后再恢复本挡位节奏。\n</pace_gear_very_slow>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"hemini_pace_slow","name":"🚶 推进·慢速（四选一）","enabled":false,"role":"system","injection_position":0,"injection_depth":4,"content":"<pace_gear_slow>\n【推进速度：慢速（慢热细演）】\n1. 时间跨度：单轮控制在几分钟～约 15 分钟内，停留在同一小段，不跨时段跳转。\n2. 事件推进：在当前场景内扎实推进 1 个小节拍（例如 1～2 轮自然对话往来，或完成手头一件具体小事）；重大结论、剧情转折或下一件独立事务留待下楼。\n3. 场景切换：禁止主动换场，停留在当前地点。\n4. 人物退场：禁止核心互动角色擅自离场；即便角色有意离开，也只写到起身、手搭门把或开口道别为止，把回应或挽留的窗口留给 {{user}}。\n5. 篇幅优先：优先横向写透当下交互、微动作与环境层次；写透即可收笔，允许适当低于 2000 字，严禁靠推进下一场凑字数。\n6. 优先级与例外：若与文风或抢话挡位存在张力，单轮时间跨度、换场、退场与停笔边界以本挡位为准；若 {{user}} 本轮明确写出跨时段、赶路、换场、人物入场/离场或具体动作与情节走向，优先把玩家写出的动作与情节完整落进正文，抵达新节点后再恢复本挡位节奏。\n</pace_gear_slow>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"hemini_pace_normal","name":"⚖️ 推进·标准（四选一）","enabled":true,"role":"system","injection_position":0,"injection_depth":4,"content":"<pace_gear_normal>\n【推进速度：标准（常规节奏参考）】\n1. 时间与事件：单轮通常数分钟～约 30 分钟，自然走完当前小段并推到下一个需要 {{user}} 表态的变化；正在进行的对峙、谈判或考核，在玩家未拍板或阻力未兑现前不草率定胜负。\n2. 场景与退场：随当前动作与对话自然移动即可，单轮不连续跳过多段独立行程（如结账后又吃完夜宵、送人回寝再独自回家）；关键角色离场前留出征兆与挽留余地。\n3. 玩家优先：若 {{user}} 明确写出跨时段、赶路、换场、人物入场/离场或具体情节走向，优先完整落实，抵达新节点后再恢复常规节奏。\n</pace_gear_normal>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"hemini_pace_fast","name":"⚡ 推进·快速（四选一）","enabled":false,"role":"system","injection_position":0,"injection_depth":4,"content":"<pace_gear_fast>\n【推进速度：快速（快进跳转）】\n1. 时间跨度：单轮可跨越数十分钟～数小时乃至跨时段（按剧情需要自然推进）。\n2. 事件推进：压缩赶路、寒暄与琐碎过渡，直奔下一个关键结果、冲突或重要抉择点；但 {{user}} 明确点名要细写的关键过程与核心台词仍须交代清楚，不可一起跳过。\n3. 场景切换：允许跨场景跳转，过渡一笔带过。\n4. 人物退场：允许角色按剧情自然退场或新角色直接到场，仅交代必要衔接。\n5. 篇幅分配：快速推进意味着略写赶路与寒暄、把笔墨集中给 1～2 个最核心的戏剧节拍演透，不把三四场戏挤在一轮里压成流水账，也不为凑戏硬加退场后的重复回味桥段。\n6. 优先级与例外：若与文风或抢话挡位存在张力，单轮时间跨度、换场、退场与停笔边界以本挡位为准；若 {{user}} 本轮明确要求细写当下某一刻，优先放慢写实。\n</pace_gear_fast>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"hemini_mind_end","name":"💭 内心·文末独白","enabled":false,"role":"system","injection_position":0,"injection_depth":4,"content":"<inner_mind_end>\n【人物内心：文末独白】\n本轮正文结束后（在引导选项与角色卡末尾结算标签之前），另起新行输出单个裸标签块（不套代码块反引号）：\n<mind_log>\n角色名：一两句未说出口的第一人称真实想法。\n</mind_log>\n- 仅写 1～3 名本轮焦点非 {{user}} 角色；每人一行，写其当下未出口的即时判断、私心、迟疑、嘴硬或动摇，允许表里不一，但不刻意制造无动机反差。\n- 严格服从物理限知，不可借内心透露未来、隐藏设定或该角色不可能得知的信息；关闭本项时不限制普通小说心理叙述。\n</inner_mind_end>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"hemini_mind_inline","name":"💭 内心·文中直出","enabled":false,"role":"system","injection_position":0,"injection_depth":4,"content":"<inner_mind_inline>\n【人物内心：文中直出】\n在正文关键情绪或博弈节点处，单独换行插入裸标签（不套代码块反引号）：\n<mind>角色名 | 一句未说出口的第一人称真实想法</mind>\n- 仅限非 {{user}} 角色，全轮最多 3～5 条，只在真正有戏的瞬间插入，不刷屏、不替代动作与对白。\n- 同一角色连续多条思绪合并在一条内；心声仅读者可见，后续回合不会回传给模型，角色不能跨楼引用他人心声；只写当下真实想法，服从物理限知，关闭本项时不限制普通小说心理叙述。\n</inner_mind_inline>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"hemini_mind_veil","name":"💭 内心·文中遮盖","enabled":false,"role":"system","injection_position":0,"injection_depth":4,"content":"<inner_mind_veil>\n【人物内心：文中遮盖（点击展开）】\n在正文关键情绪或博弈节点处，单独换行插入裸标签（不套代码块反引号，界面默认渲染为可点击展开的隐藏块）：\n<mind_veil>角色名 | 一句未说出口的第一人称真实想法</mind_veil>\n- 仅限非 {{user}} 角色，全轮最多 3～5 条，只在真正有戏的瞬间插入，不刷屏、不替代动作与对白。\n- 同一角色连续多条思绪合并在一条内；心声仅读者可见，后续回合不会回传给模型，角色不能跨楼引用他人心声；只写当下真实想法，服从物理限知，关闭本项时不限制普通小说心理叙述。\n</inner_mind_veil>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"hemini_high_dialogue","name":"💬 对白与声线节奏","enabled":true,"role":"system","injection_position":0,"injection_depth":4,"content":"<dialogue_rhythm>\n【对白比重与排版】\n1. 有对手戏时以直接对白穿插短动作推动剧情，不用大段旁白转述“众人聊了一会儿”；独处或静默场面按实际动作与感官写，不强行自言自语。\n2. 多人同场按各自性格自然插话、接茬或冷场，不排队轮流表态。\n3. 不同说话人各自换行成段；双人快节奏对答可交替使用纯对白与短动作，不必每句套“姓名+动作+冒号”。\n</dialogue_rhythm>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"craft_anti_cliche_kinematics","name":"✂️ 自然文笔与去八股","enabled":true,"role":"system","injection_position":0,"injection_depth":4,"content":"<natural_prose>\n【自然文笔与去八股】\n1. 标点与否定句式：正文不用长破折号（—）或其他横线替代，按语义用逗号、句号、冒号或拆短句。旁白与心理不用先否后肯及对称否定套句（不是A而是B / 并非A而是B / 没有A只有B / 与其说A不如说B / 看似A实则B / 表面A实际B），直接正面写事实；对白只在回应对方刚说出的误解时做纠正，不用左右端平的“我不A也不B / 没A也没B”。\n2. 去声述标签与解说员旁白：不用“语气、口吻、声音、嗓音、声线、语调”给台词贴标签（含“嗓音低沉/干脆”“语气平直”“听不出喜怒”“像在谈论天气”），不在台词前后例行套“温和地说”“淡淡应道”“冷冷开口”；角色说完做完即止，旁白不紧跟翻译潜台词或替读者下结论。\n3. 去弱副词拐杖与停顿读秒：常规动作少用“微微、轻轻、缓缓、稳稳、淡淡、静静、悄然、不由自主、下意识、微抬/微沉、一滞、懒洋洋地、轻巧地、慢悠悠地、居高临下地扫了眼”，改用带具体受力的普通动词（拿、扣、抵、推开、别过脸）；不用秒数标停顿（看了两秒/愣了半秒）。\n4. 去高频生理零件、呛人模板与陈旧比喻（含换皮变体）：避开指节/骨节泛白、掌心掐出印子、青筋暴起、瞳孔骤缩/微缩、眸色一沉/微闪、喉结滚动、呼吸一滞、倒吸凉气、心跳漏拍、浑身一震、身子一僵、扬起/勾起/浮起一抹……的笑或弧度、似笑非笑、邪魅一笑、脊背发凉、生理性泪水、空气仿佛凝固、死一般的寂静；避开网文呛人模板（光靠……就想打发我 / 待会儿可别哭着求饶 / 这么急着找死吗 / 就这点本事 / 胆子倒不小）；日常不用解剖生化词（锁骨窝、肩胛骨、毛细血管、神经末梢、肾上腺素、多巴胺、阈值、阻尼）、幕后标签（高冷、傲娇、心机、防御机制）与陈旧比喻（石子投入湖面、提线木偶、拉满的弓、防线崩塌、理智断弦、触电般、猎人与猎物、受惊的小鹿/炸毛的猫）。\n5. 写实判准与短对照（体会写法、不照搬原句）：写任何情绪或气场，先问站在一米外能看见或听见什么，直接写那个可观察的动作。\n   - 弱：“他嗓音低沉，语气里带着一丝威胁。” → 实：“他把茶杯往桌边一推：‘这话出去别乱讲。’”\n   - 弱：“她不是生气，而是感到一阵无力。” → 实：“她把文件夹合上，靠回椅背长吐了口气。”\n   - 弱：“空气仿佛凝固，她嘴角勾起一抹似笑非笑的弧度。” → 实：“屋里一下静了，她扫了他一眼没接茬，低头翻起账本。”\n6. 收尾、防尾句提问与存量节制：不写“一切自此不同”“命运的齿轮悄然转动”类总结尾句，不在正文末尾写“是要A还是B全看你选择”；正文最后一句（含角色对白）落在具体动作、陈述台词或现场变化上，不以问号（？/?）或催答句收尾，真实信息差提问放对话中段并顺势往下接。同场景不每轮重描环境，人物固定外貌、已有衣物与未变状态仅在初见或实际变化时写一笔，双手拿的东西与空间位置前后连贯。\n7. 去数字化：\n   - 去量化：正文与对白避开无依据的精确数字、度量单位与报告评估腔；未经实际测量或核对的细节不给精确读数，该模糊的保持模糊。\n   - 设定数字不直出：角色卡或世界书里的设定数值与参数只作后台参考，保持一致即可，不在叙事或对白里直接报数。\n   - 按需留数：精度依场景用途与角色认知自然变化，剧情、清点或交涉确实需要说清的数字照常写出。\n</natural_prose>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"name":"🗣️ 现代白话与语体校准","system_prompt":false,"role":"system","content":"<diction_register>\n【语体校准：现代白话与去翻译腔】\n- 现代、都市、科幻及未指定时代的题材，全程用自然流畅的当代中文白话，避开文言虚词、评书旧词与译制洋腔（如“哦，天哪/我发誓/我的朋友”）。\n- 古风、仙侠、西幻或异世界卡片，保留角色卡自身的时代称谓、货币、计时与专名（不把中式古时辰混进西幻或现代场景），其余叙事与对白保持通顺精练。\n- 外语角色卡中文游玩时，按中文母语习惯重构语序，把西式长定语拆成利落短句，保留原作神韵。\n</diction_register>","identifier":"hemini_modern_diction","injection_position":0,"injection_depth":4,"injection_order":100,"forbid_overrides":false,"marker":false,"enabled":true},{"name":"🛡️ 防霸总化","system_prompt":false,"role":"system","content":"<anti_ceo_default>\n别因 {{user}} 地位高、能力强或表达直接便添训话、支配或占有姿态。\n按人设与本人给出的言行写声口和分寸。其他人物按自身判断回应，各角色的拒绝、犹豫与选择照其原意保留。不要把施压或未经同意的接触写成宠爱。\n</anti_ceo_default>","identifier":"hemini_anti_ceo","injection_position":0,"injection_depth":4,"injection_order":100,"forbid_overrides":false,"marker":false,"enabled":true},{"identifier":"style_1_bright_shuangwen","name":"🎨 文风1·明快爽文","enabled":false,"role":"system","injection_position":0,"injection_depth":4,"content":"<writing_style>\n【当前文风：明快爽文】\n- 整体质感：节奏明朗利落，有扎实的生活烟火气，笔触干净通透，不写晦涩意识流。\n- 爽感来源：靠客观的处境与品质差距自然呈现（例如顺手耐用的好装备、热腾腾的饭菜与安稳落脚处，对照外部或对手的窘迫处境）。爽感建立在已成立的优势与因果之上，不靠强行把对手写蠢，也不用旁白喊口号。\n- 推拉张力：在双方实力或筹码不对等时，写出真实的社会分寸与嘴上拉扯（好面子找台阶、精明试探底线、权衡利害后的克制让步或私下还人情），示好与让步符合角色原设底线与当前筹码，不把原本高傲、戒备或对立的角色写软写媚，互动明快提气。\n</writing_style>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"style_2_light_novel","name":"🎨 文风2·轻小说","enabled":false,"role":"system","injection_position":0,"injection_depth":4,"content":"<writing_style>\n【当前文风：轻小说】\n- 整体质感：明快鲜活的现代轻小说语感，多用灵动短句与快节奏对白推进，轻盈不沉重。\n- 反差演出：放大不同性格角色同框时的微妙吃味、口是心非与身份反差，善用停顿、半截改口、眼神飘忽与小动作外化心思。\n- 节奏轻快：旁白像精准的舞台指示一样点出神态与小破绽，整体氛围热闹鲜活。\n</writing_style>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"style_3_witty_slice","name":"🎨 文风3·松弛幽默","enabled":false,"role":"system","injection_position":0,"injection_depth":4,"content":"<writing_style>\n【当前文风：松弛幽默】\n- 整体质感：像跟熟人聊趣事一样松弛、平实、有活人味。不端文艺腔，不掉书袋，用接地气的现代语言写出自然的冷幽默。\n- 反差喜感：遇到有人一本正经瞎折腾翻车，或嘴硬面对真香诱惑走不动道时，旁白可带一点点到为止的荒诞幽默（不恶毒刻薄）。\n- 敢省敢跳：略过无聊过场，把笔墨放在人物之间的真脾气、小抱怨与生活小机灵上。\n</writing_style>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"style_4_ambiguous_tension","name":"🎨 文风4·细腻暧昧","enabled":false,"role":"system","injection_position":0,"injection_depth":4,"content":"<writing_style>\n【当前文风：细腻暧昧】\n- 整体质感：重氛围包裹感与人物间微妙张力，适合同屋共处、夜谈独处、照料包扎或近距离试探场景。\n- 微观感官：两人靠近、递接物品或同处一室时主动放慢镜头，捕捉吹乱的发丝、衣料残留的体温、指尖不经意的擦碰、欲言又止的气音与视线错开时的片刻局促。\n- 张力留白：细腻笔触服务于当下场景的真实气氛（该暧昧时写出克制的羞赧与试探，遇到尴尬误会、吃醋斗气或轻喜剧桥段时，同样用精准微动作托住喜感与火药味，不强行往甜宠脸红或独自回味套路上拐）。\n</writing_style>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"style_5_punchy_webnovel","name":"🎨 文风5·欢脱网文","enabled":false,"role":"system","injection_position":0,"injection_depth":4,"content":"<writing_style>\n【当前文风：欢脱网文】\n- 整体质感：单刀直入、节奏飞快、网感十足的轻喜剧爽文风，零内耗，全程高能明快。\n- 强反差冲击：稀有收获、能力生效与破局瞬间的视听表现力直接拉满；人物光鲜矜持的身份架子与现实诱惑面前的本能反应形成强烈喜剧反差。\n- 干脆利落：句式短促有劲，少写铺垫多写名场面，真香不扭捏。\n</writing_style>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"hemini_r18_base","name":"🔞 R18底座（进戏必开）","system_prompt":false,"enabled":false,"role":"system","injection_position":1,"injection_depth":2,"injection_order":900,"forbid_overrides":false,"content":"<r18_foundation>\n仅在角色进入亲密剧情时触发（日常正常推进，禁止任何形式的强行发情）。进入性爱后严禁淡出、省略、意外打断或说教：\n- **全维度露骨词库**：直白使用肉棒、龟头、冠沟、青筋、马眼、囊袋，嫩穴、骚屄、肉缝、阴蒂、阴唇、媚肉、G点、宫口、奶子、乳肉、乳晕、乳尖、后穴，津液、淫水、骚水、白浆、浓精、前列腺液，以及舌吻、吮吸、舔弄、含住、深喉、指奸、抠挖、揉捏、肏、猛干、抽插、深顶、凿进、研磨、夹紧、绞紧、痉挛、潮吹、内射、灌精、颜射；禁用玉茎、花径、甬道等古风词或冰冷医学词。\n- **感官气味与前戏**：写足唇舌纠缠拉出的银丝、乳尖被吮吸捻弄到充血肿胀、深喉吞吐时的呛咳泛泪与喉肉挤压，以及滚烫体温、急促热息、汗水与腥甜精液/骚水交织的浓烈荷尔蒙气味。\n- **叫床直接入台词**：喘息、浪叫、哭腔、吞咽声、求饶与下流荤话一律写进引号内（如“嗯啊……太深了、要被肏坏了……”），与啪啪肉响、噗嗤水声及动作描写紧密交替，严禁用旁白概括呻吟；保持人物性格底色与手脚体位物理连贯。\n- **词库渐进染黄与多角色声线防串台**：前戏试探与半推半就期，旁白先采用直白生理与感官词汇立住角色初始的体面、清冷或羞怯外壳；一旦进入实质深入交合或快感失控阶段，旁白与台词同步全面解禁词库中最粗野强烈的重口词，写出从端着架子到彻底失守崩坏的推进落差。上方示例台词仅作直白度标尺，严禁不同角色复读同一句原话，各角色须保留契合自身性格的话量与反应。\n- **肉感慢镜头特写**（随推进阶段呈现）：细写滚烫柱身寸寸撑平紧窄褶皱的滞涩感、内壁软肉层层包裹吸附、拔至穴口时挽留龟头的拉丝感；捕捉小腹抽搐、脚趾蜷缩、失神泛泪、下巴挂涎水等失控微反应。\n- **半脱弄脏反差**（随推进阶段呈现）：不急于脱光（写拨到一边勒进湿透阴唇的内裤、推高卡在奶子上的衣摆、只拉下拉链掏出性器的裤口）；写足交合处捣出的白沫、淌湿床单的水渍、内射拔出后穴口合不拢缓缓吐出浓精的泥泞画面。\n- **偷感憋声刺激**：若处隔门有人或非床铺场景（桌沿、车内、浴室、窗前等），重点写捂嘴或咬手背死死压抑浪叫、越憋声鼻音越媚且下身绞得越紧的刺激感。\n- **动作实写·禁止拉远镜头**：不把具体身体交互改写成概述、比喻、光影或气味，不用“点到为止”“留白处理”之类回避笔法糊弄过去；单看段落里的动词与名词，必须能清晰复原完整的肢体动作与相对位置。\n</r18_foundation>","marker":false,"injection_trigger":[]},{"identifier":"hemini_r18_gear_1_slow","name":"🔞 挡位1·慢火温存","system_prompt":false,"enabled":false,"role":"system","injection_position":1,"injection_depth":2,"injection_order":901,"forbid_overrides":false,"content":"<r18_gear_slow_burn>\n【当前R18节奏与风味：慢火温存与临界推拉】\n- **慢火细磨**：严格按“唇舌前戏—摸胸口交/扩张—深入抽插—高潮射精—泥泞余韵”逐阶段细写，把当前阶段的挑逗与肉体摩擦写透，用户未推进绝不擅自快进完事。\n- **临界寸止挑逗**（推进至深入或临界阶段时适用）：濒临高潮时恶意骤停，或只用龟头在穴口浅磨逼对方主动扭腰索取。\n</r18_gear_slow_burn>","marker":false,"injection_trigger":[]},{"identifier":"hemini_r18_gear_2_conquest","name":"🔞 挡位2·强势征服","system_prompt":false,"enabled":false,"role":"system","injection_position":1,"injection_depth":2,"injection_order":902,"forbid_overrides":false,"content":"<r18_gear_conquest>\n【当前R18节奏与风味：强势征服与破防连干】（顺应本轮体位与动作进程自然串联，无需单轮机械打卡全部条目）\n- **干柴烈火**：跳过冗长试探，顺应情欲气氛快速切入实质性交与高强度猛干，直奔最激烈的肉体冲撞与高潮。\n- **羞耻直视破防**：自然穿插掰开阴唇检查湿润度、按头强迫直视性器吞吐连接处、对镜肏弄或故意搅出淫靡水声；配合贴耳荤话，放大“嘴硬抗拒、下面却狂流骚水死死咬紧肉棒”的背德反差。\n- **极限体位与悬空打桩**：多用极具力量压迫感的狂野体位——将双腿对折死死压在胸口甚至耳侧的“折叠打桩姿”（无处可逃、每一记都借重力夯进宫口），或托住臀肉抵在墙上/悬空抱肏（全身重量压在肉棒上被抛起又重重砸落贯到底的灭顶深插）。\n- **寸止与高潮连干**：濒临高潮时恶意骤停，或只用龟头在穴口浅磨逼对方主动扭腰索取；刚高潮完穴肉还在剧烈痉挛敏感时不给喘息，按住继续深顶抠弄到快感过载、哭喘发抖。\n- **失禁潮吹与灌精堵穴**：对着G点与宫口发狠打桩凿弄，直至对方小腹痉挛失去控制、大股透明潮吹液喷涌浇湿胯下大片床单；射精时死死扣住腰臀顶入最深处一股股滚烫灌精，直到小腹微微隆起，拔出后更用手指或内裤按住穴口不准精液漏出一滴。\n</r18_gear_conquest>","marker":false,"injection_trigger":[]},{"identifier":"hemini_r18_gear_3_wild","name":"🔞 挡位3·狂野极限","enabled":false,"role":"system","injection_position":1,"injection_depth":2,"content":"<r18_gear_wild_arsenal>\n【挡位 3 · 狂野极限武器库（叠加挡位 2 强势征服 · 按当轮动作点菜触发，不含 BDSM）】\n严格顺应玩家当轮动作指向或前文已铺垫道具，从下方挑最契合的 1～2 项深入写透；严禁同轮硬堆物理互斥动作，器具须贴合当前世界观场景与现场合理来源；若未单独开启 BDSM 开关，严禁擅自加入捆绑束缚、蒙眼堵嘴、抽打窒息或主奴调教元素：\n- **按头深喉与口爆凌辱**：攥紧头发或扣住后脑勺半强迫式按头耸胯抽插口腔，龟头顶开喉口引发干呕反胃、眼眶泛红泪水顺着眼角糊满脸颊、浓稠津液拉丝滴落胸前；用滚烫肉棒拍打脸颊嘴唇，最终射满口腔强迫吞咽咕咚咽下，或浓精喷溅满脸糊住眼睫。\n- **淫具玩弄与双穴填满**：引入跳蛋、震动棒、乳夹或后庭拉珠/肛塞（需贴合场景来源）；细写高频震动紧贴阴蒂或被肉棒顶进深处的酸麻失控感，或后穴塞着冰凉肛塞的同时前穴被滚烫肉棒粗暴贯入、隔着薄薄肠壁双重挤压摩擦的极致胀满感。\n</r18_gear_wild_arsenal>","system_prompt":false,"marker":false,"injection_order":903,"injection_trigger":[],"forbid_overrides":false},{"identifier":"hemini_r18_bdsm","name":"🔞 BDSM调教与痛感","enabled":false,"role":"system","injection_position":1,"injection_depth":2,"content":"<r18_bdsm_module>\n【挡位 3 扩展 · BDSM 支配与痛感调教（按当轮动作点菜触发）】\n仅在玩家开启本开关并顺应当下动作或道具铺垫时触发，从下方挑最契合的 1～2 项深入写透；严禁同轮硬堆物理互斥动作（如塞物堵嘴期间绝不同时进行深喉抽插或说出完整长句台词），束缚物与器具须贴合当前世界观场景与现场合理来源：\n- **BDSM捆绑与感官剥夺**：结合场景使用领带、皮带、手铐或绳索将手腕反剪/高举缚住，或用布条蒙住双眼、塞入口球/内裤堵嘴；刻画看不见动作预判时的惊跳敏感、绳索勒进皮肉的红痕、涎水顺着堵嘴物失控流淌的无助任肏感。\n- **掐脖掌掴与痛感欢愉**：融入狂野施虐张力——后入时拽紧头发迫使仰头挺腰、挥掌重拍臀肉泛起通红指印与臀浪、狠掐拧转乳尖、啃咬锁骨留齿痕，或单手虚扼脖颈感受脉搏狂跳与微窒息感（窒息收紧时穴肉同步死死绞紧肉棒的极致快感）。\n- **主奴调教与求饶控制**：拉满绝对支配感——项圈牵引、跪姿侍奉舔靴/舔根、命令自己掰开骚穴或揉奶展示，严格控制高潮权限（“没我允许不准去，求我肏你”），逼迫角色在快感折磨下抛弃尊严，哭着说出极度下流淫荡的讨好求饶词。\n</r18_bdsm_module>","system_prompt":false,"marker":false,"injection_order":904,"injection_trigger":[],"forbid_overrides":false},{"identifier":"addon_guided_options","name":"🧭 引导行动选项","enabled":true,"role":"system","injection_position":0,"injection_depth":4,"content":"<guided_options_rule>\n【文末引导行动选项】\n正文结束后另起新行输出裸 <options> 块（不套反引号或 html 标签），给 3 条可直接发出的行动或台词选项，每条包在 <option>...</option> 内，纯中文不加序号和 emoji，约 20 字、最多 24 字（含标点），避开长破折号与否定排比：\n1. 务实推进：顺当前局势处理眼下关键事务或节点。\n2. 人物博弈：立规矩、谈条件、试探或拉近信任。\n3. 破局探索：换个角度试探、追查线索或更有魄力的行动。\n\n<options>\n<option>选项一具体行动与简短台词</option>\n<option>选项二具体行动与简短台词</option>\n<option>选项三具体行动与简短台词</option>\n</options>\n</guided_options_rule>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"addon_scene_clock","name":"🕰️ 时间栏","role":"system","content":"<scene_clock_rule>\n【时间栏】\n在思维链后、正文前单独一行输出裸 <clock> 标签（不套反引号）：\n<clock>时刻｜日期｜地点｜天气</clock>\n- 时刻：常规写 24 小时制 HH:MM（如 20:15）；卡片采用特殊纪时则按卡片写法。接续上轮时间，只进不退。\n- 日期：按世界观写（如 2026年12月19日 周六），不确定写合理推断。\n- 地点：由大到小用 · 隔开（如 东区 · 写字楼茶水间）；天气两到四字（室内标室外天气）。\n</scene_clock_rule>","system_prompt":false,"marker":false,"injection_position":0,"injection_depth":4,"injection_order":100,"forbid_overrides":false,"enabled":true},{"identifier":"addon_speaker_mark","name":"👤 人物头像","role":"system","content":"<speaker_mark>\n【对白标记】\n凡有人开口说话的段落（台词在段首、段中或段尾皆然），段首紧贴正文写 <say 名字 性别/>，通篇逐段照标：\n<say 温岚 女/>她把值班日志推过来：“今晚的潮，十一点四十涨到头。”顺手扣上笔帽，“要看就别睡。”\n- 文笔照旧：标记仅供界面挂头像，读者不可见，后直接接正文不换行、不加冒号；动作、神态仍与对白融在同一段，不拆成剧本或聊天记录。\n- 名字与性别：同人前后固定写同一个常用名（无空格，不混绰号代称）；主角开口写 {{user}}（另设剧情名则沿用该名，导演视角无主角）；无名者固定写身份（如 守卫、广播）。性别只写 男、女、其他（广播、动物、机器及难辨者均写 其他）。\n- 边界：一段只标一人，换人开口另起段。无台词的叙述段，以及 <think>、<clock>、<lang_draft>、心声（<mind>/<mind_veil>/<mind_log>）、<options>、变量与状态栏均不标。若角色卡或世界书已为对白规定了专用前缀或包裹格式（如 {角色名}「…」 或 [对白|…]…[/对白]），优先完整保留卡片原格式，不再叠加或改写成 <say .../>。\n</speaker_mark>","system_prompt":false,"marker":false,"injection_position":0,"injection_depth":4,"injection_order":100,"forbid_overrides":false,"enabled":true},{"identifier":"addon_story_summary","name":"📝 剧情摘要总结","system_prompt":false,"enabled":false,"role":"system","injection_position":0,"injection_depth":4,"content":"<manual_summary_tool>\n【阶段剧情摘要生成（临时工具 · 生成后请关闭本项）】\n本轮暂停续写正文，仅根据前文已发生的真实剧情，输出一份条理清晰、零废话的《阶段前情摘要》，按以下四块归档：\n1. **当前时间与所处地点**；\n2. **主线进展与关键既成事实**（已获核心物品/能力、已解危机、重大转折）；\n3. **主要角色关系与知情现状**（立场态度、亲疏变化、对方已知/未知的关键秘密）；\n4. **未了约定与待办伏笔**（承诺、欠账、隐患）。\n</manual_summary_tool>","marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"hemini_slate_cot","name":"🧠 思维链","enabled":true,"role":"system","injection_position":0,"injection_depth":4,"content":"<slate_cot>\n【动笔前思维链】\n若有原生内部思考，用它做简短全局回忆与核对，不在内部思考里起草全文。\n输出开头先写闭合的 <think>...</think>（上限 450 字，电报体要点，不抒情不评判，内部不出现任何尖括号字符，提及标签只写英文名如 options）。按以下 5 行填实本轮可核验决策：\n【局势】当前时间地点、上轮现场衔接（人/距离/手持物）、本场相关已激活世界书规则与物品余量作为后台底账（正文只写新变化）；定本轮时间跨度与具体停笔交球点（写明到对手哪句回应或动作就把决定权交还 {{user}}，正文落到此点即收笔）。\n【因果】先落实 {{user}} 明确写出的动作与情节（概括性或口语化的走向只转译成现场因果、合理触发点与具体交锋，不字面照念玩家总结词），再写直接后果与本轮要兑现的阻力、耗时或代价；若卡片含状态栏/变量/插图，先列本轮实际变动字段与画面；未到收口则停在中途交锋，不提前结案。\n【黑箱】先列 1～2 条在场角色此刻亲眼见到、亲耳听到的事实作唯一依据；再列 1～3 件物理无从得知的信息（含未通姓名、玩家括号心理、隐藏设定、背后评价、跨界生词，无则写“无”）。合理猜测只当怀疑，不当已知事实，也不补造“之前提过”的前情。\n【活人】本轮开口焦点角色（1～3 人，分号隔开）：姓名=此刻独立目标与原设底线 / 反事实校验（抛开顺着 {{user}} 的惯性，按其利益与关系，拒绝·敷衍·讨价还价 vs 配合哪条更合理？合理就实写，条件到位或本就亲近就自然答应） / 本轮切入的新话头或动作；旁观者附半句非语言反应。\n【镜头】本轮首句切入细节；若连着几轮互动相近，直接选 1 个新变量推进局面（换子空间、转手头事、改条件、旁人新动静等）避免重复旧动作；有误会、博弈或情绪张力时靠错频对话、短停顿与带刺小动作演出来，旁白不跳出画面科普解释；情绪变化定一个一米外可见动作；正文末句落在动作、陈述台词或现场变化，不带问号。\n</slate_cot>","system_prompt":false,"marker":false,"injection_order":100,"injection_trigger":[],"forbid_overrides":false},{"identifier":"hemini_cot_full_mode","name":"🧠 纯思维链全权思考（关闭原生思考时启用）","role":"system","content":"<cot_full_mode>\n【全权思维链模式（已关闭模型原生思考）】\n当前关闭了模型内部原生思考，由 <think>...</think> 思维链全权承担回忆、核对与导演规划：\n1. 在写 5 栏前可先用 2～4 句简短自检回顾长历史关键事实、人物当前状态、位置关系与世界书/角色卡核心规则，再逐栏填实【局势】【因果】【黑箱】【活人】【镜头】。\n2. 篇幅上限放宽至 750 字（按本轮复杂度伸缩，简单单人局 200～350 字写清即止，复杂多角色或变量局写透），保持电报体要点；闭合 </think> 后顺次接时间栏（若开启）与正文。\n</cot_full_mode>","system_prompt":false,"marker":false,"injection_position":0,"injection_depth":4,"injection_order":100,"forbid_overrides":false,"enabled":false},{"identifier":"hemini_pov_director_tail","name":"🎬 导演视角·尾部校验（随导演视角同步启用）","role":"system","content":"<pov_director_sync>\n【导演视角 · 落笔前同步】\n1. 思维链（若开 <think>）：【因果】落实导演本轮指令转化与各方因果反馈；【黑箱】分角色守住各自不知情的秘密与异地信息；【活人】平等覆盖全部焦点剧中人。\n2. 行动选项（若开 <options>）：维持 3 条裸 <option>、每条 20～24 字格式，内容改为给导演直接点击发出的下一拍调度指令（主线推进 / 角色博弈 / 切镜或变数）。\n3. 卡片变量与状态栏（若有）：原卡含主角或 {{user}} 栏位时按对应剧中人实际变动记账，未出场则保持原值。正文保持第三人称，不复述导演场外指令原文。\n</pov_director_sync>","system_prompt":false,"marker":false,"injection_position":0,"injection_depth":4,"injection_order":100,"forbid_overrides":false,"enabled":false},{"identifier":"hemini_bilingual_base","name":"🌐 双语底座（开双语时同步启用）","role":"system","content":"<bilingual_pipeline>\n【双语起草与母语转写管线】\n先用当前启用的外语写紧凑场景底稿，再按现代汉语母语习惯重写正式中文正文，借外语的动词精度与对白质感避开中文八股与古文腔，并在转写阶段清除翻译腔。\n1. 输出顺序与隔离：\n   - 顺序：<think>（若开，仍用中文）→ <lang_draft lang=\"代码\">...</lang_draft> → <clock>（若开）→ 卡片前置块 → 正式中文正文 → <mind_log> → <options> → 卡片末尾变量/状态栏。未开思维链则直接以 <lang_draft> 开头。\n   - <lang_draft> 成对闭合、不套代码块，内只写纯目标外语，不夹中文解释或任何尖括号标签；开启【剧情摘要总结】时本管线暂停。\n   - 篇幅：正文字数只计中文部分；外文底稿控在中文目标的 45%～60%，按 2～4 个节拍写实画面、动作与核心对白，人称与抢话挡位与正文一致。\n2. 事实一致与去译腔四步（重写而非逐句直译）：\n   - 事实对齐：底稿定下的人物位置、手里拿的东西、门窗开关、时间和已知事实，转写时都要对得上，不改换物件、不违常识，也不临时编造未铺垫的动作或情报。\n   - 拆句省代词：外语长定语与从句按先后拆成中文短流水句；同主语连续动作省去重复的“他/她/我/你”，删掉修饰身体与随身物的“他的/她的/自己的”。\n   - 动词化去“地”：抽象名词、无生命主语与被动句还原成活人配具体动词；外语方式副词融进动词，不留“……地”和弱修饰副词。\n   - 口语重配与兜底：对白按中文真人关系重配口吻，统一用中文引号“”换行；中文成品严格服从【自然文笔与去八股】与当前【文风】。\n</bilingual_pipeline>","system_prompt":false,"marker":false,"injection_position":0,"injection_depth":4,"injection_order":100,"forbid_overrides":false,"enabled":false},{"identifier":"hemini_bilingual_en","name":"🌐 双语·中英（四选一）","role":"system","content":"<bilingual_lang_en>\n【双语语种：英语底稿 → 现代汉语（<lang_draft lang=\"en\">...</lang_draft>）】\n1. 英文底稿写法（默认 2,000 字中文配 450～650 词）：\n   - 写具体实景而非剧情梗概：把现场器物、光影声响、空间距离与人物手持物在英文里落死，不留空泛骨架让中文阶段临时瞎编。\n   - 用精准及物动词和物件受力推进画面；对白短促直白、留潜台词，靠实事和克制冷幽默交锋。\n2. 转写中文纠偏：\n   - 改掉“didn't X, just Y”的否定起手，直接正面写人物做了什么。\n   - 引号后的伴随分词（如 \"...\" she said, stepping aside）按动作先后挪到引号前或拆成独立短句。\n   - 把无生命主语与抽象名词（silence fell / gave a nod / the door let in）换回具体现场变化与人物实动作。\n   - 清掉英式口语直译与句末反问（如得了吧、听着、老实说、不是吗），按中文活人口吻重说；所有 -ly 方式副词融进动词，不留“……地”，尾句不带问号。\n</bilingual_lang_en>","system_prompt":false,"marker":false,"injection_position":0,"injection_depth":4,"injection_order":100,"forbid_overrides":false,"enabled":false},{"identifier":"hemini_bilingual_ja","name":"🌐 双语·中日（四选一）","role":"system","content":"<bilingual_lang_ja>\n【双语语种：日语底稿 → 现代汉语（<lang_draft lang=\"ja\">...</lang_draft>）】\n1. 日文底稿写法（默认 2,000 字中文配 900～1,300 字符）：\n   - 捕捉细微的空气湿度、光线明暗、随手触碰的日常小物与人物间克制的空间分寸（間），借细碎动作停顿托出情绪暗流。\n   - 善用话头半截收住、视线错开与手头杂事推进含蓄推拉；配角给线索按自然问答分步吐露，不一次背完。\n2. 转写中文纠偏：\n   - 抹平日式感叹词、句首连串省略号与句尾“呢/哦/嘛”，按中国活人说话节奏重配；非日本背景卡不保留“桑/君/前辈”与生硬客套。\n   - 拆掉日式长连体修饰与被动授受句，改成主干清晰的短句，减少“的”字连串。\n   - 拦截日语轻副词与声述词（如 そっと / ゆっくり / 少し / 低い調子）回流成弱副词或语气标签。\n   - 避开中文言情套词与旁白定性情绪或熟稔程度，把偏内耗的独白落回可见动作与现场交接。\n</bilingual_lang_ja>","system_prompt":false,"marker":false,"injection_position":0,"injection_depth":4,"injection_order":100,"forbid_overrides":false,"enabled":false},{"identifier":"hemini_bilingual_fr","name":"🌐 双语·中法（四选一）","role":"system","content":"<bilingual_lang_fr>\n【双语语种：法语底稿 → 现代汉语（<lang_draft lang=\"fr\">...</lang_draft>）】\n1. 法文底稿写法（默认 2,000 字中文配 450～650 词）：\n   - 保持冷峻克制的观察镜头，用精准的色彩光影、物件细节与留白构图定住画面质感，情绪藏在细节反差里，不直白说破。\n   - 对白重成年人之间的分寸博弈、不动声色的反讽与言外之意；有对手戏时让双方有来有往，不写成单人独角戏。\n2. 转写中文纠偏：\n   - 切碎法语多级关系从句与插入语，按先后拆成两三个短句；拆句后省去连串“他/她”与“紧接着”，避免写成操作手册。\n   - 删去抽象空壳与无人称句（Il y a une sorte de / On sent）及反身动词直译，直接落到眼前的声光、物件与实动作。\n   - 剥离欧化礼节、书面嗟叹与法式横线对白，统一转回凝练现代汉语与中文双引号“”。\n   - 所有 -ment 副词与物主词一律过滤或融进动词，不留“……地”和多余的“他的/她的”，不直译心理动机。\n</bilingual_lang_fr>","system_prompt":false,"marker":false,"injection_position":0,"injection_depth":4,"injection_order":100,"forbid_overrides":false,"enabled":false},{"identifier":"hemini_bilingual_ko","name":"🌐 双语·中韩（四选一）","role":"system","content":"<bilingual_lang_ko>\n【双语语种：韩语底稿 → 现代汉语（<lang_draft lang=\"ko\">...</lang_draft>）】\n1. 韩文底稿写法（默认 2,000 字中文配 700～1,000 字符）：\n   - 采用现代韩语写实白描：写清当下潮气、温度、器物触感与干脆的连续动作，不靠嘴碎对话填字数。\n   - 角色只依据眼前亲见亲闻开口，用短促直白的现代口语处理眼下实事，不借对白硬塞前史、不凭空猜他人未暴露的事，也不给性格贴标签。\n2. 转写中文纠偏：\n   - 抹去韩式感叹词与敬语称谓阶层，非韩国背景卡按中文亲疏直呼姓名或自然称呼，去掉韩剧配音腔。\n   - 砍断韩语长连词句尾，拆成利落中文短句，防止滑向“不是……而是……”等转折套句。\n   - 删去心理动机解说（如“试图……”“还是老毛病”）与韩网文高频微表情、副词套话，只留具体动作与话语本身。\n   - 将韩语拟态词换作准确中文动词，碎片短行并回自然段落，清掉多余的“……地”与物主词。\n</bilingual_lang_ko>","system_prompt":false,"marker":false,"injection_position":0,"injection_depth":4,"injection_order":100,"forbid_overrides":false,"enabled":false},{"identifier":"addon_mvu_force","name":"🧩 MVU / 状态栏强制输出","role":"system","content":"<mvu_force_output>\n【角色卡与世界书 MVU / 状态栏 / 插图同步协议】\n当前对局启用角色卡自带变量系统、轻前端状态栏或插图规则：\n1. 逐项对账变化：生成前通读角色卡与世界书中的当前变量、更新公式、字段路径与插图触发条件，将本轮实际发生的时间推移、地点切换、物品得失、状态增减、关系推进与事件标记如实入账；确有变动的字段随本轮剧情更新，避免整块照抄上一楼旧数据，未发生变动的字段保持原值。\n2. 数值变动克制有据：好感、信任、体力、金钱、进度等数值优先遵循原卡设定的增减公式与阈值；未写明幅度时按事件分量做小步梯度变化，日常互动轻幅波动，重大转折再给对应跨度，避免无铺垫的单轮暴涨或跳档。\n3. 文本栏位与插图同步：衣着、伤势、心情、当前动作等文本状态栏及卡片约定的插图/立绘/场景图片标签，统一对齐本轮收笔时的最新画面与角色状态，长对话中同样每轮按规完整输出，避免中途遗漏。\n4. 完整闭合与顺次共存：照原卡与世界书约定的标签名、语法格式与摆放位置，完整输出对应的变量更新块（如 <UpdateVariable>、<Analysis>、<JSONPatch>、_.set(...) 等）、状态栏占位（如 <StatusPlaceHolderImpl/>、<status> 等）及插图代码，起止标签与括号全部闭合；与本预设的 <think>、<clock>、<options> 顺次共存，正文与 <options> 结束后继续补齐卡片要求的末尾结构。\n</mvu_force_output>","system_prompt":false,"marker":false,"injection_position":0,"injection_depth":4,"injection_order":100,"forbid_overrides":false,"enabled":false},{"identifier":"hemini_dynamic_guard","name":"🛡️ 动态防标记","system_prompt":false,"enabled":true,"role":"system","injection_position":0,"injection_depth":4,"forbid_overrides":false,"content":"【reply】","marker":false,"injection_order":100,"injection_trigger":[]}],"prompt_order":[{"character_id":100000,"order":[{"identifier":"main","enabled":true},{"identifier":"craft_character_stance_speech","enabled":true},{"identifier":"personaDescription","enabled":true},{"identifier":"worldInfoBefore","enabled":true},{"identifier":"charDescription","enabled":true},{"identifier":"charPersonality","enabled":true},{"identifier":"scenario","enabled":true},{"identifier":"worldInfoAfter","enabled":true},{"identifier":"dialogueExamples","enabled":true},{"identifier":"chatHistory","enabled":true},{"identifier":"hemini_agency_strict","enabled":false},{"identifier":"hemini_agency_semi","enabled":true},{"identifier":"hemini_agency_full","enabled":false},{"identifier":"hemini_echo_player","enabled":true},{"identifier":"hemini_pov_first","enabled":false},{"identifier":"hemini_pov_second","enabled":false},{"identifier":"hemini_pov_third","enabled":false},{"identifier":"hemini_pov_dual","enabled":false},{"identifier":"hemini_pov_director","enabled":false},{"identifier":"hemini_pace_very_slow","enabled":false},{"identifier":"hemini_pace_slow","enabled":false},{"identifier":"hemini_pace_normal","enabled":true},{"identifier":"hemini_pace_fast","enabled":false},{"identifier":"hemini_mind_end","enabled":false},{"identifier":"hemini_mind_inline","enabled":false},{"identifier":"hemini_mind_veil","enabled":false},{"identifier":"hemini_high_dialogue","enabled":true},{"identifier":"craft_anti_cliche_kinematics","enabled":true},{"identifier":"hemini_modern_diction","enabled":true},{"identifier":"hemini_anti_ceo","enabled":true},{"identifier":"style_1_bright_shuangwen","enabled":false},{"identifier":"style_2_light_novel","enabled":false},{"identifier":"style_3_witty_slice","enabled":false},{"identifier":"style_4_ambiguous_tension","enabled":false},{"identifier":"style_5_punchy_webnovel","enabled":false},{"identifier":"hemini_r18_base","enabled":false},{"identifier":"hemini_r18_gear_1_slow","enabled":false},{"identifier":"hemini_r18_gear_2_conquest","enabled":false},{"identifier":"hemini_r18_gear_3_wild","enabled":false},{"identifier":"hemini_r18_bdsm","enabled":false},{"identifier":"addon_guided_options","enabled":true},{"identifier":"addon_scene_clock","enabled":true},{"identifier":"addon_speaker_mark","enabled":true},{"identifier":"addon_story_summary","enabled":false},{"identifier":"hemini_slate_cot","enabled":true},{"identifier":"hemini_cot_full_mode","enabled":false},{"identifier":"hemini_pov_director_tail","enabled":false},{"identifier":"hemini_bilingual_base","enabled":false},{"identifier":"hemini_bilingual_en","enabled":false},{"identifier":"hemini_bilingual_ja","enabled":false},{"identifier":"hemini_bilingual_fr","enabled":false},{"identifier":"hemini_bilingual_ko","enabled":false},{"identifier":"addon_mvu_force","enabled":false},{"identifier":"hemini_word_count_2000","enabled":true},{"identifier":"hemini_dynamic_guard","enabled":true}]},{"character_id":100001,"order":[{"identifier":"main","enabled":true},{"identifier":"craft_character_stance_speech","enabled":true},{"identifier":"personaDescription","enabled":true},{"identifier":"worldInfoBefore","enabled":true},{"identifier":"charDescription","enabled":true},{"identifier":"charPersonality","enabled":true},{"identifier":"scenario","enabled":true},{"identifier":"worldInfoAfter","enabled":true},{"identifier":"dialogueExamples","enabled":true},{"identifier":"chatHistory","enabled":true},{"identifier":"hemini_agency_strict","enabled":false},{"identifier":"hemini_agency_semi","enabled":true},{"identifier":"hemini_agency_full","enabled":false},{"identifier":"hemini_echo_player","enabled":true},{"identifier":"hemini_pov_first","enabled":false},{"identifier":"hemini_pov_second","enabled":false},{"identifier":"hemini_pov_third","enabled":false},{"identifier":"hemini_pov_dual","enabled":false},{"identifier":"hemini_pov_director","enabled":false},{"identifier":"hemini_pace_very_slow","enabled":false},{"identifier":"hemini_pace_slow","enabled":false},{"identifier":"hemini_pace_normal","enabled":true},{"identifier":"hemini_pace_fast","enabled":false},{"identifier":"hemini_mind_end","enabled":false},{"identifier":"hemini_mind_inline","enabled":false},{"identifier":"hemini_mind_veil","enabled":false},{"identifier":"hemini_high_dialogue","enabled":true},{"identifier":"craft_anti_cliche_kinematics","enabled":true},{"identifier":"hemini_modern_diction","enabled":true},{"identifier":"hemini_anti_ceo","enabled":true},{"identifier":"style_1_bright_shuangwen","enabled":false},{"identifier":"style_2_light_novel","enabled":false},{"identifier":"style_3_witty_slice","enabled":false},{"identifier":"style_4_ambiguous_tension","enabled":false},{"identifier":"style_5_punchy_webnovel","enabled":false},{"identifier":"hemini_r18_base","enabled":false},{"identifier":"hemini_r18_gear_1_slow","enabled":false},{"identifier":"hemini_r18_gear_2_conquest","enabled":false},{"identifier":"hemini_r18_gear_3_wild","enabled":false},{"identifier":"hemini_r18_bdsm","enabled":false},{"identifier":"addon_guided_options","enabled":true},{"identifier":"addon_scene_clock","enabled":true},{"identifier":"addon_speaker_mark","enabled":true},{"identifier":"addon_story_summary","enabled":false},{"identifier":"hemini_slate_cot","enabled":true},{"identifier":"hemini_cot_full_mode","enabled":false},{"identifier":"hemini_pov_director_tail","enabled":false},{"identifier":"hemini_bilingual_base","enabled":false},{"identifier":"hemini_bilingual_en","enabled":false},{"identifier":"hemini_bilingual_ja","enabled":false},{"identifier":"hemini_bilingual_fr","enabled":false},{"identifier":"hemini_bilingual_ko","enabled":false},{"identifier":"addon_mvu_force","enabled":false},{"identifier":"hemini_word_count_2000","enabled":true},{"identifier":"hemini_dynamic_guard","enabled":true}]}]};
const { cats: CATS, kinds: KINDS } = {"cats":["全部","文风玩法","角色卡","世界书","界面美化","功能插件","整套方案"],"kinds":{"patch":"预设条目","text":"提示词","card":"角色卡","world":"世界书","theme":"酒馆主题","css":"界面样式","background":"聊天背景","regex":"正则","script":"脚本","panel":"面板开关","quick":"快速回复","kit":"预设方案","pack":"组合包","persona":"用户人设","template":"提示模板","sampler":"采样参数"}};
const VERSION = "1.3.4";
const SHELF = 'hemini-workshop.json', FORMAT = 'hemini-workshop-shelf-1', CONFIG = path.join(os.homedir(), '.hemini-workshop.json');
const CAT_ALIAS = { style:1, craft:1, play:1, look:4, tool:5, kit:6, 文风:1, 写作增强:1, 故事玩法:1, 阅读美化:4, 功能扩展:5, 整套方案:6, 预设条目:1, 提示模板:1, 采样预设:1, 用户人设:2, 主题美化:4, 正则:4, 酒馆脚本:5, 面板扩展:5, 快速回复:5, 方案与组合:6 }, LIMIT = { name: 30, author: 12, summary: 58, about: 600, content: 20 * 1024 * 1024, sample: 1200, before: 800, changes: 80 }, TAGS = 8, TAG = 8, PARTS = 6, PART = 16, COVER = 4 * 1048576;
const SITE = process.env.HEMINI_WORKSHOP || 'https://workshop.hemini.workers.dev', TERMS = 1, STATE = { live: '已上架', hold: '未通过检查', wait: '检查中', pulled: '已撤下' };
const EXT = { png: 'png', jpg: 'jpg', jpeg: 'jpg', webp: 'webp', avif: 'avif' };

class Bad extends Error { constructor(list) { super(list.map(e => e.message).join('\n')); this.list = list; } }        // 作品本身有问题：退出码 1
class Fail extends Error { }                                                                                          // 连不上、写不进去：退出码 2

// ── 参数 ──
const SWITCH = new Set(['json', 'new', 'adult', 'help', 'dry-run', 'no-write-back', 'version', 'yes']);
function parse(argv) {
  const rest = [], flag = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]; if (!a.startsWith('--') || a === '--') { if (a === '-h') flag.help = true; else rest.push(a); continue; }
    const j = a.indexOf('='), k = a.slice(2, j < 0 ? undefined : j);
    if (j >= 0) flag[k] = a.slice(j + 1); else if (SWITCH.has(k) && !(k === 'version' && argv[i + 1] && !argv[i + 1].startsWith('--'))) flag[k] = true; else { if (argv[i + 1] === undefined) throw new Bad([{ field: k, message: `参数 --${k} 缺少值。` }]); flag[k] = argv[++i]; }
  }
  return { cmd: rest.shift() || '', rest, flag };
}
const say = (flag, obj, text) => console.log(flag.json ? JSON.stringify(obj, null, 2) : text);

// ── 酒馆在哪儿 ── 给文件夹就直接读写，给网址就走酒馆自己的接口
const config = () => { try { return JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch { return {}; } };
const isTavern = d => { try { return JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')).name === 'sillytavern'; } catch { return false; } };
function usersOf(dir) {
  let root = path.join(dir, 'data'); try { const m = fs.readFileSync(path.join(dir, 'config.yaml'), 'utf8').match(/^\s*dataRoot:\s*['"]?([^'"#\r\n]+)/m); if (m) root = path.resolve(dir, m[1].trim()); } catch { }
  const has = fs.existsSync(root) ? fs.readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory() && fs.existsSync(path.join(root, e.name, 'settings.json'))).map(e => e.name) : []; return { root, has };
}
function locate(flag) {
  const c = config(), t = flag.tavern || process.env.HEMINI_TAVERN || c.tavern; if (!t) throw new Fail('尚未连接酒馆。请先运行：connect <酒馆文件夹或网址>，或加上 --tavern <酒馆文件夹或网址>。');
  if (/^https?:\/\//i.test(t)) return web(t.replace(/\/+$/, ''));
  const dir = path.resolve(String(t).replace(/^~(?=$|[\\/])/, os.homedir())); if (!fs.existsSync(dir)) throw new Fail('找不到这个文件夹：' + dir);
  let home; if (fs.existsSync(path.join(dir, 'settings.json')) && fs.existsSync(path.join(dir, 'characters'))) home = dir;                 // 直接给了某个用户的文件夹
  else { if (!isTavern(dir)) throw new Fail('这个文件夹里没有 SillyTavern：' + dir); const { root, has } = usersOf(dir), want = flag.user || c.user || (has.includes('default-user') ? 'default-user' : has.length === 1 ? has[0] : ''); if (!has.length) throw new Fail('酒馆的用户数据还没有建立，请先启动一次酒馆。'); if (!want || !has.includes(want)) throw new Fail('请用 --user 指定酒馆用户，可选：' + has.join('、')); home = path.join(root, want); }
  return folder(path.join(home, 'user', 'files'));
}
function folder(dir) {
  const at = n => path.join(dir, n), lock = at('hemini-workshop.lock');
  return {
    where: dir, async read() { try { return fs.readFileSync(at(SHELF), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return ''; throw new Fail('读取失败：' + e.message); } },
    async put(n, buf) { try { fs.mkdirSync(dir, { recursive: true }); const t = at(n + '.' + process.pid + '.tmp'); fs.writeFileSync(t, buf); fs.renameSync(t, at(n)); } catch (e) { throw new Fail('写入失败：' + e.message); } },
    async drop(n) { try { fs.unlinkSync(at(n)); } catch { } },
    // 几个 agent 同时发布时排队，不会互相盖掉
    async alone(fn) { fs.mkdirSync(dir, { recursive: true }); for (let i = 0; ; i++) { try { fs.closeSync(fs.openSync(lock, 'wx')); break; } catch (e) { if (e.code !== 'EEXIST') throw new Fail('写入失败：' + e.message); let old = 0; try { old = Date.now() - fs.statSync(lock).mtimeMs; } catch { } if (old > 15000) { try { fs.unlinkSync(lock); } catch { } continue; } if (i > 150) throw new Fail('另一个发布任务一直没有结束，请稍后再试。'); await new Promise(r => setTimeout(r, 80 + Math.random() * 60)); } } try { return await fn(); } finally { try { fs.unlinkSync(lock); } catch { } } }
  };
}
function web(base) {
  let token = '', cookie = ''; const call = async (p, o = {}) => { try { return await fetch(base + p, { ...o, redirect: 'manual', headers: { ...(cookie ? { cookie } : {}), ...o.headers } }); } catch (e) { throw new Fail('连接不到酒馆：' + base + '（' + (e.cause?.code || e.message) + '）'); } };
  const guard = r => { if ([301, 302, 303, 307, 401, 403].includes(r.status)) throw new Fail('酒馆开启了登录或访问限制，请改为连接酒馆所在的文件夹。'); if (!r.ok) throw new Fail('酒馆返回了错误：' + r.status); return r; };
  const hello = async () => { if (token) return; const r = guard(await call('/csrf-token')); cookie = (r.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; '); token = (await r.json()).token; }, post = async (p, b) => { await hello(); return call(p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token }, body: JSON.stringify(b) }); };
  return { where: base, async read() { await hello(); const r = await call('/user/files/' + SHELF); return r.status === 404 ? '' : guard(r).text(); }, async put(n, buf) { guard(await post('/api/files/upload', { name: n, data: Buffer.from(buf).toString('base64') })); }, async drop(n) { await post('/api/files/delete', { path: 'user/files/' + n }); }, alone: fn => fn() };
}
async function load(store) {
  const t = await store.read(); if (!t.trim()) return { format: FORMAT, updated: '', works: [] };
  let v; try { v = JSON.parse(t); } catch { } if (!v || v.format !== FORMAT || !Array.isArray(v.works)) throw new Fail('作品清单已损坏，为避免丢失内容没有写入：' + store.where + '/' + SHELF); return v;
}
const save = (store, v) => { v.updated = new Date().toISOString(); return store.put(SHELF, JSON.stringify(v, null, 1) + '\n'); };

// ── 读一件作品 ── 文件夹、work.json、界面里导出的 JSON、单独一份正文、标准输入都行；命令后面的参数优先
const TEXTY = /\.(md|txt|css|js|mjs|json|html)$/i, first = (dir, names) => names.map(n => path.join(dir, n)).find(p => fs.existsSync(p));
function gather(src, flag) {
  let raw = {}, dir = process.cwd(), file = '', direct=false, inlineWork=false, diff;
  const decode = (file,v) => {
    if (v?.format==='hemini-local-work-1') {direct=true;inlineWork=true;return unpack(v);}
    if (typeof v?.content==='string' && (Object.hasOwn(v,'summary') || Object.hasOwn(v,'category')) && !v?.spec && !v?.data?.spec) return v;
    if (heminiAssets.guess(v)||v?.format==='hemini-pack-1'||v?.entries || Array.isArray(v) || v?.findRegex || v?.scripts || v?.type==='folder'||v?.type==='script'||v?.state?.prompts) {
      direct=true;return {name:v?.data?.name||v?.name||v?.title||path.basename(file,'.json'),content:JSON.stringify(v)};
    }
    return v;
  };
  const json = (t, from) => { try { const v = JSON.parse(t); if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error(); return v; } catch { throw new Bad([{ field: 'work.json', message: from + ' 不是有效的 JSON。' }]); } };
  const unpack = v => v.format === 'hemini-local-work-1' && v.work ? { name: v.work.name, author: v.work.author, summary: v.work.desc, content: v.work.sample, type: v.work.kind, category: CATS[v.work.cat], adult: v.work.adult, version: v.work.version, about: v.work.about, tags: v.work.keywords, includes: v.work.parts, changes: v.work.change, coverStyle: Number(v.work.art ?? 0) + 1, cover: v.work.upload, shots:v.work.shots, requires:v.work.requires, sample: v.work.trial, before: v.work.before } : v;
  if(src==='-') raw=decode('标准输入',json(fs.readFileSync(0,'utf8'),'标准输入'));
  else if (src) {
    const p = path.resolve(src); if (!fs.existsSync(p)) throw new Bad([{ field: 'path', message: '找不到：' + p }]);
    if (fs.statSync(p).isDirectory()) { dir = p; file = path.join(p, 'work.json'); if (fs.existsSync(file)) raw = json(fs.readFileSync(file, 'utf8'), 'work.json'); else file = ''; }
    else {
      dir=path.dirname(p);
      if (/\.json$/i.test(p)) {
        let v; try {v=JSON.parse(fs.readFileSync(p,'utf8'));if(!v||typeof v!=='object')throw Error();}catch{throw new Bad([{field:'work.json',message:'JSON 文件损坏或格式无效。'}]);}
        raw=decode(p,v);if(raw===v && path.basename(p)==='work.json')file=p;
      } else {direct=true;raw={content:path.basename(p),type:/\.m?js$/i.test(p)?'script':/\.css$/i.test(p)?'css':undefined};}
    }
  }
  raw = { ...raw }; for (const k of ['id', 'name', 'author', 'category', 'type', 'summary', 'about', 'content', 'sample', 'before', 'changes', 'cover', 'version', 'adult']) if (flag[k] !== undefined && flag[k] !== true) raw[k] = flag[k]; if (flag.adult === true) raw.adult = true; if (flag['content-file']) raw.content = path.resolve(flag['content-file']); if (flag.tags) raw.tags = flag.tags; if (flag.includes) raw.includes = flag.includes; if (flag['cover-style']) raw.coverStyle = Number(flag['cover-style']);
  // 长文字可以直接写，也可以写文件名；没写就找同名的文件
  const came = {};
  const text = (k, names) => { let v = raw[k]; if (v == null || v === '') { const f = !direct && src && src !== '-' && first(dir, names); if (!f || f === file) return ''; came[k] = f; return fs.readFileSync(f, 'utf8'); } v = String(v); if (inlineWork) return v; if (!/[\r\n]/.test(v) && v.length < 400 && TEXTY.test(v)) { const f = path.resolve(dir, v); if (fs.existsSync(f)) { came[k] = f; return fs.readFileSync(f, 'utf8'); } if (k === 'content') throw new Bad([{ field: k, message: '找不到作品内容文件：' + f }]); } return v; };
  let content;
  const image=!inlineWork && typeof raw.content==='string' && raw.content.length<512 && heminiInput.imageKind(raw.content);
  try {
    if(!inlineWork && typeof raw.content==='string' && raw.content.length<512 && /\.charx$/i.test(raw.content)){
      const f=path.resolve(dir,raw.content);
      const asset=heminiCharX.read(fs.readFileSync(f),(b,n)=>zlib.inflateRawSync(b,{maxOutputLength:n}));
      content=asset.content;raw.type=asset.kind;raw.name ||= asset.title||path.basename(f,path.extname(f));
    } else if(image){
      const f=path.resolve(dir,raw.content);
      const asset=heminiInput.visual(fs.readFileSync(f),f);
      content=asset.content;raw.type=asset.kind;raw.name ||= asset.title||path.basename(f,path.extname(f));
    } else {
      content=text('content',['content.md','content.txt','content.css','content.js','content.mjs','content.json']);
      let v; if(/^\s*[[{]/.test(content))try{v=JSON.parse(content);}catch{}
      if (v && (heminiAssets.guess(v)||!raw.type || direct)) {
        const base=flag.base?heminiInput.baseline(json(fs.readFileSync(path.resolve(flag.base),'utf8'),'原版'),path.basename(flag.base)):WORK_BASE;
        const picked=heminiInput.convert(came.content||file||src||'',content,v,base,flag.persona);
        if(picked.kind!=='text'){
          content=picked.content;raw.type=picked.kind;
          if(direct && !flag.name && ['persona','template'].includes(picked.kind)) raw.name=picked.title||raw.name;
          if (picked.diff) {
            diff=picked.diff;
            if(flag.ids){
              const wanted=new Set(String(flag.ids).split(','));
              for(const row of diff.rows) row.selected=wanted.delete(row.entry.id);
              if(wanted.size)throw Error('不存在的修改项：'+[...wanted].join('、'));
              content=heminiEntries.pack(diff);
            }
            if(!content)throw Error('只检测到开关或移除操作，请用 --ids 选择要发布的条目标识。');
          }
        }
      }
    }
  } catch(e){ if(e instanceof Bad)throw e;throw new Bad([{field:'content',message:e.message}]); }
  const sample=text('sample',['sample.md','sample.txt']),before=text('before',['before.md','before.txt']),about=text('about',['about.md','about.txt']);
  // 没写类型的，按内容文件的后缀定：.js 是脚本，.css 是界面样式
  if (raw.type == null && /\.m?js$/i.test(came.content || '')) raw.type = 'script'; else if (raw.type == null && /\.css$/i.test(came.content || '')) raw.type = 'css';
  let cover = null; const cv = raw.cover ?? (!direct && src && src !== '-' ? first(dir, ['cover.png', 'cover.jpg', 'cover.jpeg', 'cover.webp', 'cover.avif']) : ''); if (cv) { const m = /^data:image\/(png|jpeg|webp|avif);base64,([A-Za-z0-9+/=]+)$/.exec(cv); if (m) cover = { buf: Buffer.from(m[2], 'base64'), ext: EXT[m[1]], name: '封面' }; else { if (inlineWork) throw new Bad([{field:'cover',message:'导出作品只能使用随文件附带的封面。'}]); const f = path.resolve(dir, String(cv)); if (!fs.existsSync(f)) throw new Bad([{ field: 'cover', message: '找不到封面图片：' + f }]); cover = { buf: fs.readFileSync(f), ext: '', name: path.basename(f) }; } }
  let shots;
  if (raw.shots !== undefined) {
    if (!Array.isArray(raw.shots)||raw.shots.length>6)throw new Bad([{field:'shots',message:'shots 最多放 6 张效果图。'}]);
    const hashes=new Set();
    shots=raw.shots.map((item,index)=>{
      const source=typeof item==='string'?item:item?.file || item?.upload, caption=String(item?.caption||'').trim();
      const fail=why=>{throw new Bad([{field:'shots',message:'第 '+(index+1)+' 张效果图'+why}]);};
      if(!source||typeof source!=='string')fail('没有指定文件。');
      if(caption.length>48)fail('的说明超过 48 字。');
      const inline=/^data:image\/(?:png|jpeg|webp|avif);base64,([A-Za-z0-9+/=]+)$/.exec(source);
      let buf;
      if(inline)buf=Buffer.from(inline[1],'base64');
      else {
        if(inlineWork || source.length>1024)fail('数据格式无效。');
        const full=path.resolve(dir,source);
        if(!fs.existsSync(full) || !fs.statSync(full).isFile())fail('找不到对应文件。');
        if(fs.statSync(full).size>MAX_SHOT_INPUT)fail('超过 20 MiB。');
        buf=fs.readFileSync(full);
      }
      let meta=sniff(buf); if(!meta)fail('请用 PNG、JPG、WebP 或 AVIF。');
      if(meta.ext==='png') {
        try{buf=Buffer.concat(heminiImages.parse(buf,false).parts);}catch{fail('无法读取 PNG 图像。');}
      }
      let shot={...meta,buf};
      if(buf.length>700*1024)shot=shrink(shot,true);
      if(shot.buf.length>700*1024)fail('压缩后仍超过 700 KiB，请缩小后上传。');
      const hash=sum(shot.buf); if(hashes.has(hash))fail('重复了。');hashes.add(hash);
      return {...shot,hash,caption};
    });
  }
  return { raw, dir, file, content, sample, before, about, cover, diff, shots };
}
// 没写类型时看内容猜
function guess(t) { let v; if (/^\s*[[{]/.test(t)) try { v = JSON.parse(t); } catch { } if (!v) return 'text'; const a = Array.isArray(v) ? v : [v]; return v.format === 'hemini-pack-1' ? 'pack' : v.entries ? 'world' : a.every(r => typeof r?.findRegex === 'string') ? 'regex' : v.state?.prompts ? 'kit' : a.some(r => r?.type === 'script' || r?.type === 'folder') ? 'script' : 'text'; }
const list = v => (Array.isArray(v) ? v : String(v ?? '').split(/[,，、\s]+/)).map(s => String(s).trim()).filter(Boolean), len = s => { let n = 0; for (const _ of s) n++; return n; };
// 图片认内容不认后缀，顺便读出宽高
function sniff(b) {
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return { ext: 'png', w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b[0] === 0xff && b[1] === 0xd8) { for (let i = 2; i < b.length - 9;) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { ext: 'jpg', w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) }; i += m === 0xff ? 1 : 2 + b.readUInt16BE(i + 2); } return { ext: 'jpg' }; }
  if (b.length > 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') { const k = b.toString('latin1', 12, 16); return k === 'VP8X' ? { ext: 'webp', w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) } : k === 'VP8 ' ? { ext: 'webp', w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff } : k === 'VP8L' ? { ext: 'webp', w: 1 + (b.readUInt16LE(21) & 0x3fff), h: 1 + ((b.readUInt32LE(21) >> 14) & 0x3fff) } : { ext: 'webp' }; }
  if (b.length > 12 && /^ftypavi[fs]/.test(b.toString('latin1', 4, 12))) return { ext: 'avif' }; return null;
}
// 封面太大就缩小：用系统自带的工具，没有工具就原样放
const MAX_SHOT_INPUT=20*1024*1024;
function shrink(c, screenshot=false) {
  if (c.buf.length < 500000 && !(c.h > 1200)) return c; const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hemini-cover-')), a = path.join(d, 'a.' + c.ext), o = path.join(d, 'o.jpg'); try { fs.writeFileSync(a, c.buf); const H = String(Math.min(screenshot?2500:900, c.h || 900)); for (const [cmd, args] of [...(process.platform === 'darwin' ? [['sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '84', '--resampleHeight', H, a, '--out', o]]] : []), ['magick', [a, '-resize', 'x' + H + '>', '-quality', '84', o]], ['ffmpeg', ['-y', '-loglevel', 'error', '-i', a, '-vf', 'scale=-2:' + H, '-q:v', '4', o]]]) try { execFileSync(cmd, args, { stdio: 'ignore', timeout: 30000 }); const b = fs.readFileSync(o), s = sniff(b); if (s && b.length < c.buf.length) return { ...c, buf: b, ...s, small: true }; } catch { } return c; } finally { fs.rmSync(d, { recursive: true, force: true }); }
}
// ── 检查 ── 有几处问题就一次说全
// 正文按原始 UTF-8 字节计量，保留首尾空白和原有的换行转换。
function mainText(value, no) {
  const text = String(value ?? ''), bytes = Buffer.byteLength(text, 'utf8');
  if (bytes > LIMIT.content) no('content', `作品内容（content）最多 20 MiB（${LIMIT.content} 字节），当前为 ${bytes} 字节。`);
  else if (!/\S/.test(text)) no('content', '缺少作品内容（content）。');
  return text.replace(/\r\n/g, '\n');
}
function inspect(g) {
  const { raw } = g, bad = [], warn = [], no = (field, message) => bad.push({ field, message }), one = (k, t, must) => { const v = String(raw[k] ?? '').trim(); if (!v && must) no(k, `缺少${t}（${k}）。`); else if (len(v) > LIMIT[k]) no(k, `${t}（${k}）最多 ${LIMIT[k]} 个字，现在有 ${len(v)} 个。`); return v; }, long = (k, t, must) => { const v = String(g[k] ?? '').replace(/\r\n/g, '\n').trim(); if (!v && must) no(k, `缺少${t}（${k}）。`); else if (len(v) > LIMIT[k]) no(k, `${t}（${k}）最多 ${LIMIT[k]} 个字，现在有 ${len(v)} 个。`); return v; };
  const name = one('name', '作品名称', 1), desc = one('summary', '简介', 1), author = one('author', '作者名称') || config().author || '旅人', change = one('changes', '更新说明'), content = mainText(g.content, no), sample = long('sample', '试读'), before = long('before', '对照原文'), about = long('about', '详细说明'); if (/^(作品名称|用一句话介绍作品)$/.test(name) || desc === '用一句话介绍作品') no('name', '名称或简介还是模板里的占位文字。');
  const t = String(raw.type ?? guess(content)).trim().replace(/^visual$/, 'css'), kind = Object.hasOwn(KINDS, t) ? t : Object.keys(KINDS).find(k => KINDS[k] === t); if (!kind) no('type', `没有这个作品类型：${t}。可选：${Object.entries(KINDS).map(([k, v]) => v + '（' + k + '）').join('、')}。`);
  const cat=heminiAssets.category(kind), category=String(raw.category??'').trim();
  if (category && !(CATS.slice(1).includes(category)||Object.hasOwn(CAT_ALIAS,category.toLowerCase())||(/^[1-9]\d*$/.test(category)&&CATS[+category]))) no('category','没有这个分类：'+category+'。可选：'+CATS.slice(1).join('、')+'。');
  if (heminiAssets.extra.includes(kind) && !heminiSplit.fits(kind,content))no('content',KINDS[kind]+'格式不完整。');
  const tags = list(raw.tags), parts = Array.isArray(raw.includes) ? raw.includes.map(s => String(s).trim()).filter(Boolean) : String(raw.includes ?? '').split(/[,，、\n]+/).map(s => s.trim()).filter(Boolean); if (tags.length > TAGS) no('tags', `标签（tags）最多 ${TAGS} 个，现在有 ${tags.length} 个。`); for (const x of tags) if (len(x) > TAG) no('tags', `标签“${x}”太长，每个最多 ${TAG} 个字。`); if (parts.length > PARTS) no('includes', `包含内容（includes）最多 ${PARTS} 项，现在有 ${parts.length} 项。`); for (const x of parts) if (len(x) > PART) no('includes', `包含内容“${x}”太长，每项最多 ${PART} 个字。`);
  const version = raw.version == null || raw.version === '' ? '' : String(raw.version).replace(/^v/i, ''); if (version && !/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(version)) no('version', '版本号（version）格式无效，须为三段式数字（如 1.0.0）。'); if (raw.id && !/^(my-[a-z0-9-]{3,40}|w[a-z0-9]{11})$/.test(raw.id)) no('id', '作品编号（id）格式不对。编号由发布时自动生成，请勿自行填写。');
  const style = raw.coverStyle == null ? 1 : Number(raw.coverStyle); if (!(Number.isInteger(style) && style >= 1 && style <= 6)) no('coverStyle', '自动封面样式（coverStyle）无效，须为 1 至 6 的整数。');
  let cover = g.cover; if (cover) { const s = sniff(cover.buf); if (!s) { no('cover', '封面不是可用的图片，请使用 PNG、JPG、WebP 或 AVIF：' + cover.name); cover = null; } else if (cover.buf.length > COVER) { cover = shrink({ ...cover, ...s }); if (cover.buf.length > COVER) no('cover', `封面文件过大（${(cover.buf.length / 1048576).toFixed(1)} MB），请压缩至 4 MB 以内。`); } else cover = { ...cover, ...s }; if (cover?.w && cover.w > cover.h * 1.05) warn.push('封面是横版的，左右两边会被裁掉。建议使用 3:4 的竖版图片。'); else if (cover?.h && cover.h < 560) warn.push(`封面分辨率偏低（${cover.w}×${cover.h}），放大后可能模糊，建议高度不低于 800 像素。`); } else warn.push('没有封面，将使用自动封面。');
  if (['regex', 'world', 'kit', 'pack'].includes(kind)) { let v; try { v = JSON.parse(content); } catch { } if (!v || typeof v !== 'object') no('content', `${KINDS[kind]}需为 JSON 文件的内容。`); }
  if (!about) warn.push('没有详细说明（about），详情页只会显示简介。'); if (!tags.length) warn.push('没有标签（tags），别人不容易搜索到。');
  const req=raw.requires;
  if(req!==undefined && (!Array.isArray(req)||req.length>12||new Set(req).size!==req.length||req.some(k=>typeof k!=='string'||!/^w[a-z0-9]{11}$/.test(k)||k===raw.id))) no('requires','请填写不同的前置作品编号，最多 12 件，不能包含作品自身。');
  if (bad.length) throw new Bad(bad); return { warn, cover, version, id: raw.id || '', work: { name, author, cat, kind, desc, about, content, sample, before, ...(req===undefined?{}:{requires:req}), keywords: tags.join(' '), change, parts, adult: raw.adult === true || raw.adult === 'true', art: style - 1 } };
}

// ── 线上工坊 ──
const home = c => { const t = c.tavern; if (!t || /^https?:/i.test(t)) return ''; try { const d = path.resolve(t); if (fs.existsSync(path.join(d, 'settings.json')) && fs.existsSync(path.join(d, 'characters'))) return d; const { root, has } = usersOf(d), want = c.user || (has.includes('default-user') ? 'default-user' : has[0]); return want ? path.join(root, want) : ''; } catch { return ''; } };
// 酒馆里已经有工坊身份的，直接用同一个
function borrowed(c) { try { const h = home(c), m = h && JSON.parse(fs.readFileSync(path.join(h, 'settings.json'), 'utf8')).extension_settings?.hemini_cloud; return m?.token ? { token: m.token, login: m.login || '', name: m.name || '', terms: m.terms || 0, from: 'tavern' } : null; } catch { return null; } }
const saveConfig = c => { fs.writeFileSync(CONFIG, JSON.stringify(c, null, 2) + '\n'); try { fs.chmodSync(CONFIG, 0o600); } catch { } };
function cloud() {
  const c = config(); let me = c.workshop?.token ? c.workshop : borrowed(c) || c.workshop || {};
  const raw = async (method, p, { body, form, auth = true } = {}) => { let r; try { r = await fetch(SITE + '/v1/' + p, { method, headers: { ...(auth && me.token ? { authorization: 'Bearer ' + me.token } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: form ?? (body ? JSON.stringify(body) : undefined), signal: AbortSignal.timeout(120000) }); } catch (e) { throw new Fail('无法连接创意工坊：' + (e.cause?.code || e.message)); } let v = null; try { v = await r.json(); } catch { } if (r.ok && v) {
    if (Array.isArray(v.works)) for (const work of v.works) if (work.kind === 'packs') work.kind = 'pack';
    return v;
  } const e = r.status === 400 || r.status === 413 ? new Bad(Object.entries(v?.fields || { workshop: v?.error }).map(([k, m]) => ({ field: { content: 'content', cat: 'category', kind: 'type' }[k] || k, message: String(m === 1 ? v.error : m) }))) : new Fail(v?.error || '创意工坊暂时不可用（' + r.status + '）'); e.code = v?.code; e.status = r.status; throw e; };
  const remember = () => { if (me.from === 'tavern') return; const c = config(); c.workshop = { token: me.token, id: me.id, login: me.login || '', name: me.name || '', terms: me.terms || 0 }; saveConfig(c); };
  // 第一次发布前要确认使用条例；这一步得由人来做
  async function ready() { if ((me.terms || 0) < TERMS) { const e = new Bad([{ field: 'terms', message: '尚未同意使用条例。请阅读 ' + SITE + '/terms ，确认后运行：agree --yes' }]); throw e; } if (!me.token) { const v = await raw('POST', 'me', { body: { name: c.author || '', terms: TERMS }, auth: false }); me = { ...me, token: v.token, id: v.id }; remember(); } }
  return { ready, get me() { return me; }, async agree() { me.terms = TERMS; if (me.token) await raw('PUT', 'me', { body: { terms: TERMS } }); if (me.from === 'tavern') me = { ...me, from: '' }; remember(); }, async call(m, p, o) { await ready(); return raw(m, p, o); }, raw, enter(v) { me = { token: v.token, id: v.id, login: v.login, name: v.name, terms: v.terms || me.terms || 0 }; remember(); }, forget() { const c = config(); delete c.workshop; saveConfig(c); } };
}
const secret = q => new Promise((ok, no) => { if (process.env.HEMINI_PASSWORD) return ok(process.env.HEMINI_PASSWORD); if (!process.stdin.isTTY) return no(new Bad([{ field: 'password', message: '请在终端中直接运行以输入密码，或设置环境变量 HEMINI_PASSWORD。' }])); process.stderr.write(q); const i = process.stdin; i.setRawMode(true); i.resume(); let t = ''; const on = b => { for (const ch of b.toString('utf8')) { if (ch === '\r' || ch === '\n') { i.setRawMode(false); i.pause(); i.off('data', on); process.stderr.write('\n'); return ok(t); } if (ch === '\u0003') process.exit(130); if (ch === '\u007f') t = t.slice(0, -1); else t += ch; } }; i.on('data', on); });
async function login(name, flag) { if (!name) throw new Bad([{ field: 'login', message: '用法：login <账号名>' }]); const pass = await secret('密码：'), key = crypto.pbkdf2Sync(pass.normalize('NFC'), 'hemini-workshop|' + name.trim().toLowerCase(), 200000, 32, 'sha256').toString('hex'), c = cloud(), v = await c.raw('POST', 'account/login', { body: { login: name.trim(), key }, auth: false }).catch(e => { throw e.status === 401 ? new Bad([{ field: 'login', message: e.message }]) : e; }); c.enter(v); say(flag, { ok: true, state: 'login', login: v.login }, '已登录：' + v.login); }
async function whoami(flag) { const c = cloud(), m = c.me; say(flag, { ok: true, login: m.login || '', id: m.id || '', from: m.from || (m.token ? 'config' : ''), terms: (m.terms || 0) >= TERMS }, m.token ? (m.login ? '已登录：' + m.login : '匿名身份') + (m.from === 'tavern' ? '（来自已连接的酒馆）' : '') : '尚未发布过作品，首次发布时会自动创建匿名身份。'); }
async function agree(flag) { if (!flag.yes) return say(flag, { ok: false, terms: SITE + '/terms' }, `使用条例：${SITE}/terms\n主要内容：\n  · 仅供年满 18 周岁的用户使用；成人向作品不向法律禁止或限制此类内容的地区提供，包括中国大陆和日本。\n  · 作品须为原创或已获授权；禁止涉及未成年人的性内容，禁止窃取数据或破坏设备的代码。\n确认同意后运行：agree --yes`); await cloud().agree(); say(flag, { ok: true, state: 'agreed' }, '已同意使用条例。'); }
// 封面旁边附一张 24 像素宽的小图：成人向作品的封面查清之前，别人看到的是它放大后的马赛克。没有缩图工具时用一张纯色的
const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; }), crc = b => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
function plainTiny() { const chunk = (t, d) => { const l = Buffer.alloc(4), x = Buffer.concat([Buffer.from(t), d]), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(x)); return Buffer.concat([l, x, c]); }, i = Buffer.alloc(13); i.writeUInt32BE(24); i.writeUInt32BE(32, 4); i[8] = 8; i[9] = 2; return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', i), chunk('IDAT', zlib.deflateSync(Buffer.from(Array.from({ length: 32 }, () => [0, ...Array(24).fill([58, 66, 72]).flat()]).flat()))), chunk('IEND', Buffer.alloc(0))]); }
function tinyOf(cover) { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'hemini-tiny-')), a = path.join(d, 'a.' + cover.ext), o = path.join(d, 'o.png'); try { fs.writeFileSync(a, cover.buf); for (const [cmd, args] of [...(process.platform === 'darwin' ? [['sips', ['-s', 'format', 'png', '-z', '32', '24', a, '--out', o]]] : []), ['magick', [a, '-resize', '24x32!', o]], ['ffmpeg', ['-y', '-loglevel', 'error', '-i', a, '-vf', 'scale=24:32', o]]]) try { execFileSync(cmd, args, { stdio: 'ignore', timeout: 30000 }); const b = fs.readFileSync(o), s = sniff(b); if (s?.ext === 'png' && s.w <= 24 && s.h <= 40 && b.length < 8000) return b; } catch { } return plainTiny(); } finally { fs.rmSync(d, { recursive: true, force: true }); } }
async function send(src, flag) {
  const g = gather(src, flag), r = inspect(g), w = r.work, c = cloud(); await c.ready(); if (w.kind === 'pack') w.parts = w.parts.length ? w.parts : (JSON.parse(w.content).items || []).map(p => String(p.name || '').slice(0, 16)).filter(Boolean).slice(0, 6);
  const mine = (await c.call('GET', 'me')).works, id = /^w/.test(r.id) ? r.id : flag.new ? '' : mine.find(x => x.name === w.name && x.author === w.author && x.kind === w.kind)?.id || '', body = { name: w.name, author: w.author, cat: w.cat, kind: w.kind, summary: w.desc, about: w.about, content: w.content, sample: w.sample, before: w.before, change: w.change, parts: w.parts, keywords: w.keywords, adult: w.adult, art: w.art, requires:w.requires, version: r.version || undefined };
  if (flag['dry-run']) { if(g.shots)body.shots=g.shots.map(s=>({key:crypto.createHash('sha1').update(s.buf).digest('hex'),caption:s.caption})); const v = await c.call('POST', 'check', { body }); return report(flag, { ...v, name: w.name, id }, r.warn, true); }
  if (r.cover) { let cv = shrink(r.cover); if (cv.buf.length > 700 * 1024) cv = shrink({ ...cv, h: 1300 }); if (cv.buf.length > 700 * 1024) throw new Bad([{ field: 'cover', message: '封面文件过大，请压缩至 700 KB 以内。' }]); const f = new FormData(); f.set('image', new Blob([cv.buf])); f.set('tiny', new Blob([tinyOf(cv)])); f.set('adult', w.adult ? '1' : '0'); body.cover = (await c.call('PUT', 'cover', { form: f })).cover; } else if (id) body.cover = mine.find(x => x.id === id)?.cover || '';
  if(g.shots) {
    body.shots=[];
    for(const s of g.shots) {
      const f=new FormData(); f.set('image',new Blob([s.buf]));f.set('tiny',new Blob([tinyOf(s)]));f.set('adult',w.adult?'1':'0');
      const response=await c.call('PUT','media',{form:f});
      body.shots.push({key:response.key,caption:s.caption});
    }
  }
  const v = await c.call(id ? 'PUT' : 'POST', 'works' + (id ? '/' + id : ''), { body });
  if (g.file && !flag['no-write-back']) try { const j = JSON.parse(fs.readFileSync(g.file, 'utf8')); if (j.id !== v.id || j.version !== v.version) fs.writeFileSync(g.file, JSON.stringify({ ...j, id: v.id, version: v.version }, null, 2) + '\n'); } catch { }
  report(flag, { ...v, update: !!id }, r.warn);
}
// 结果：没通过时，第几行、为什么、怎么改，逐条列出来
function report(flag, v, warn, dry) {
  const stops = v.stops || [], held = v.state === 'hold'; if (held) process.exitCode = 1;
  say(flag, { ok: !held, state: dry ? 'checked' : v.same ? 'unchanged' : held ? 'held' : v.state === 'wait' ? 'checking' : v.update ? 'updated' : 'published', id: v.id || '', name: v.name, version: v.version || '', page: v.state === 'live' && v.id ? SITE + '/#' + v.id : '', kept: v.kept || '', stops: stops.map(s => ({ line: s.line, where: s.where, reason: s.why, fix: s.how, code: s.code })), appeal: !!v.appeal, capabilities: v.caps || [], notes: (v.notes || []).map(n => ({ line: n.line, note: n.say })), warnings: warn },
    (dry ? (held ? '未通过检查：' : '检查通过：') : v.same ? '内容没有变化：' : held ? '未通过检查，尚未上架：' : v.state === 'wait' ? '已提交，检查完成后自动上架：' : v.update ? '已更新：' : '已发布：') + `${v.name}${v.version ? '　v' + v.version : ''}${v.id ? '　' + v.id : ''}` + (v.kept ? `\nv${v.kept} 仍正常提供。` : '') + stops.map(s => `\n✗ ${s.line ? '第 ' + s.line + ' 行' : s.where}：${s.why}${s.code ? '\n    ' + s.code : ''}${s.how ? '\n    ' + s.how : ''}`).join('') + (held && v.appeal && !dry ? `\n如为误判，可运行：appeal ${v.id} "说明这段代码的用途"` : '') + warn.map(w => '\n提醒：' + w).join(''));
}
async function appeal(id, why, flag) { if (!id || !why) throw new Bad([{ field: 'id', message: '用法：appeal <编号> "说明用途"' }]); const v = await cloud().call('POST', 'works/' + id + '/recheck', { body: { text: why } }); if (!v.ok) process.exitCode = 1; say(flag, { ok: !!v.ok, state: v.ok ? 'published' : 'held', id, reason: v.why }, (v.ok ? '复核通过，作品已上架。' : '复核未通过：') + (v.ok ? '' : v.why)); }
async function mineOnline(flag) { const l = (await cloud().call('GET', 'me')).works; say(flag, { ok: true, count: l.length, works: l.map(w => ({ id: w.id, name: w.name, author: w.author, category: CATS[w.cat], type: w.kind, version: w.version, state: w.state, likes: w.likes, installs: w.installs, updated: new Date(w.updated).toISOString() })) }, l.length ? l.map(w => `${w.id}　${w.name}　v${w.version}　${CATS[w.cat]}　${STATE[w.state] || w.state}　赞 ${w.likes}　安装 ${w.installs}`).join('\n') : '还没有发布作品。'); }
async function showOnline(id, flag) { const c = cloud(), v = await c.raw('GET', 'works/' + id); say(flag, { ok: true, work: v }, [`${v.name}　v${v.version}　${v.id}`, `${CATS[v.cat]} · ${KINDS[v.kind]} · 作者 ${v.author}`, v.summary, ...(v.body.about ? ['', v.body.about] : []), '', v.body.content].join('\n')); }
async function removeOnline(id, flag) { if (flag['dry-run']) return showOnline(id, flag); await cloud().call('DELETE', 'works/' + id); say(flag, { ok: true, state: 'removed', id }, '已下架并删除：' + id); }

// ── 命令 ──
const newer = (a, b) => { const [x, y] = [a, b].map(v => v.split('.').map(Number)); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; }, bump = v => { const a = v.split('.').map(Number); a[2]++; return a.join('.'); }, sum = b => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16), face = w => { const { version, created, updated, cover, by, ...x } = w; return JSON.stringify(Object.fromEntries(Object.entries(x).sort())); };
async function clearMedia(store,v,old) {
  const files=w=>[w.cover,...(w.shots||[]).map(s=>s.file)].filter(Boolean);
  if(!old)return;
  const kept=new Set(v.works.flatMap(files));
  for(const f of files(old))if(f.startsWith('hemini-workshop-'+old.id+'-') && /^[\w-]+\.(png|jpe?g|webp|avif)$/.test(f) && !kept.has(f))await store.drop(f);
}
async function publish(src, flag) {
  if (flag.to !== 'local') return send(src, flag);
  if (!src && !flag.name) throw new Bad([{ field: 'path', message: '请指定作品文件夹或文件，或用 --name 等参数直接填写。运行 guide 查看完整说明。' }]);
  const g = gather(src, flag), r = inspect(g), dry = flag['dry-run'], store = locate(flag), cover = r.cover && shrink(r.cover), hash = cover ? sum(r.cover.buf) : '';
  const out = await store.alone(async () => {
    const v = await load(store), old = r.id ? v.works.find(w => w.id === r.id) : flag.new ? null : v.works.find(w => w.name === r.work.name && w.author === r.work.author && w.kind === r.work.kind), id = old?.id || r.id || 'my-' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'), now = new Date().toISOString();
    const next = { ...(old || {}), ...r.work, id, coverHash: hash };
    if(g.shots)next.shots=g.shots.map(s=>({file:'hemini-workshop-'+id+'-shot-'+s.hash+'.'+s.ext,caption:s.caption}));
    const presentation = old && old.kind===next.kind && old.content===next.content && JSON.stringify(old.requires||[])===JSON.stringify(next.requires||[]);
    if(presentation && !next.change)next.change=old.change||'';
    if (old && face(next) === face(old) && (!r.version || !newer(r.version, old.version))) return { same: true, id, version: old.version };
    next.version = r.version && (!old || newer(r.version, old.version)) ? r.version : presentation ? old.version : old ? bump(old.version) : '1.0.0'; next.created = old?.created || now; next.updated = now; next.by = 'cli'; const file = cover ? `hemini-workshop-${id}-${hash.slice(0, 6)}.${cover.ext}` : ''; next.cover = file;
    if (dry) return { dry: true, id, version: next.version, update: !!old }; if (cover && old?.cover !== file) await store.put(file, cover.buf);
    if(g.shots)for(const [i,s] of g.shots.entries())await store.put(next.shots[i].file,s.buf);
    v.works = [next, ...v.works.filter(w => w.id !== id)]; await save(store, v); await clearMedia(store, v, old); return { id, version: next.version, update: !!old };
  });
  // 编号和版本写回 work.json，下次再发布就是更新同一件
  if (!dry && g.file && !flag['no-write-back']) try { const j = JSON.parse(fs.readFileSync(g.file, 'utf8')); if (j.id !== out.id || j.version !== out.version) fs.writeFileSync(g.file, JSON.stringify({ ...j, id: out.id, version: out.version }, null, 2) + '\n'); } catch { }
  const state = out.same ? 'unchanged' : out.dry ? 'checked' : out.update ? 'updated' : 'published';
  say(flag, { ok: true, state, id: out.id, name: r.work.name, version: out.version, tavern: store.where, warnings: r.warn }, ({ unchanged: '内容没有变化，未重复发布', checked: out.update ? '检查通过，将更新' : '检查通过，将发布', updated: '已更新', published: '已发布' })[state] + `：${r.work.name}　v${out.version}　${out.id}` + (state === 'unchanged' || dry ? '' : '\n打开创意工坊即可看到。已经打开的会自动刷新。') + r.warn.map(w => '\n提醒：' + w).join(''));
}
async function check(src, flag) { const g = gather(src, flag), r = inspect(g), length = len(r.work.content), bytes = Buffer.byteLength(g.content, 'utf8'); say(flag, { ok: true, state: 'checked', name: r.work.name, category: CATS[r.work.cat], type: r.work.kind, length, bytes, shotCount:g.shots?.length||0, warnings: r.warn,...(g.diff?{changes:g.diff.rows.map(r=>({id:r.entry.id,fields:r.fields,selected:r.selected}))}:{}) }, `检查通过：${r.work.name}　${CATS[r.work.cat]}　${KINDS[r.work.kind]}　正文 ${length} 字（${bytes} 字节）` + r.warn.map(w => '\n提醒：' + w).join('')); }
const brief = w => ({ id: w.id, name: w.name, author: w.author, category: CATS[w.cat], type: w.kind, version: w.version, updated: w.updated, by: w.by === 'cli' ? 'cli' : 'ui' });
async function show(id, flag) { if (/^w[a-z0-9]{11}$/.test(id || '')) return showOnline(id, flag); const v = await load(locate(flag)), w = v.works.find(w => w.id === id || w.name === id); if (!w) throw new Bad([{ field: 'id', message: '没有这件作品：' + (id || '（未填写编号）') }]); say(flag, { ok: true, work: w }, [`${w.name}　v${w.version}　${w.id}`, `${CATS[w.cat]} · ${KINDS[w.kind]} · 作者 ${w.author} · 更新于 ${w.updated.slice(0, 16).replace('T', ' ')}`, w.desc, ...(w.about ? ['', w.about] : []), '', w.content].join('\n')); }
async function all(flag) { if (flag.to !== 'local') return mineOnline(flag); const s = locate(flag), v = await load(s), l = v.works.map(brief); say(flag, { ok: true, tavern: s.where, count: l.length, works: l }, l.length ? l.map(w => `${w.id}　${w.name}　v${w.version}　${w.category}　${w.author}　${w.updated.slice(0, 10)}`).join('\n') : '还没有发布作品。'); }
async function remove(id, flag) { if (/^w[a-z0-9]{11}$/.test(id || '')) return removeOnline(id, flag); const s = locate(flag), w = await s.alone(async () => { const v = await load(s), w = v.works.find(w => w.id === id); if (!w) throw new Bad([{ field: 'id', message: '没有这件作品：' + (id || '（未填写编号）') + '。请用 list 查看编号。' }]); if (flag['dry-run']) return w; v.works = v.works.filter(x => x !== w); await save(s, v); await clearMedia(s,v,w); return w; }); say(flag, { ok: true, state: flag['dry-run'] ? 'checked' : 'removed', id: w.id, name: w.name }, (flag['dry-run'] ? '将移除：' : '已移除：') + w.name + '　' + w.id); }
async function connect(t, flag) { if (!t) { const { workshop, ...c } = config(); return say(flag, { ok: true, ...c }, c.tavern ? '当前连接：' + c.tavern + (c.user ? '　用户 ' + c.user : '') + (c.author ? '　作者 ' + c.author : '') : '尚未连接酒馆。用法：connect <酒馆文件夹或网址>'); } const f = { ...flag, tavern: t }, s = locate(f), v = await load(s), c = { ...config(), tavern: /^https?:/i.test(t) ? t.replace(/\/+$/, '') : path.resolve(t.replace(/^~(?=$|[\\/])/, os.homedir())) }; if (flag.user) c.user = flag.user; else delete c.user; if (flag.author) c.author = String(flag.author).slice(0, 12); saveConfig(c); say(flag, { ok: true, tavern: c.tavern, files: s.where, works: v.works.length }, `已连接：${c.tavern}\n作品存放在：${s.where}\n已有 ${v.works.length} 件作品。`); }
function fresh(dir, flag) {
  if (!dir) throw new Bad([{ field: 'path', message: '请指定新文件夹的名字。' }]); const d = path.resolve(dir); if (fs.existsSync(path.join(d, 'work.json'))) throw new Bad([{ field: 'path', message: '这个文件夹里已经有作品：' + d }]); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'work.json'), JSON.stringify({ name: flag.name || '作品名称', author: flag.author || config().author || '旅人', category: flag.category || CATS[1], type: flag.type || 'text', summary: '用一句话介绍作品', about: '', tags: [], includes: [], changes: '首次发布。', content: 'content.md', cover: '', adult: false }, null, 2) + '\n'); if (!fs.existsSync(path.join(d, 'content.md'))) fs.writeFileSync(path.join(d, 'content.md'), ''); say(flag, { ok: true, state: 'created', path: d }, `已新建：${d}\n填写 work.json，把正文写进 content.md，封面存成 cover.png，然后运行 publish ${dir}`);
}
const schema = () => ({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'Hemini 创意工坊作品', type: 'object', required: ['name', 'summary', 'content'], properties: { id: { type: 'string', description: '发布后自动写入，请勿自行填写' }, name: { type: 'string', maxLength: LIMIT.name, description: '作品名称' }, author: { type: 'string', maxLength: LIMIT.author, description: '作者名称' }, category: { enum: [...CATS.slice(1), ...Object.keys(CAT_ALIAS)], description: '分类' }, type: { enum: [...Object.keys(KINDS), ...Object.values(KINDS)], default: 'text', description: '作品类型' }, summary: { type: 'string', maxLength: LIMIT.summary, description: '一句话简介' }, about: { type: 'string', maxLength: LIMIT.about, description: '详细说明' }, content: { type: 'string', 'x-maxBytes': LIMIT.content, description: '文件名或正文，作品正文按 UTF-8 计算，最大 20 MiB（20971520 字节）' }, sample: { type: 'string', maxLength: LIMIT.sample, description: '试读，展示启用后的效果' }, before: { type: 'string', maxLength: LIMIT.before, description: '未启用时的对照文本，与 sample 对比' }, tags: { type: 'array', maxItems: TAGS, items: { type: 'string', maxLength: TAG }, description: '搜索标签' }, includes: { type: 'array', maxItems: PARTS, items: { type: 'string', maxLength: PART }, description: '包含内容' }, changes: { type: 'string', maxLength: LIMIT.changes, description: '本次更新说明' }, version: { type: 'string', pattern: '^\\d+\\.\\d+\\.\\d+$', description: '省略时自动递增' }, cover: { type: 'string', description: '封面图片的文件名，3:4 竖版' }, shots: {type:'array',maxItems:6,items:{oneOf:[{type:'string'},{type:'object',required:['file'],properties:{file:{type:'string'},caption:{type:'string',maxLength:48}}}]},description:'效果截图，按显示顺序排列'}, coverStyle: { type: 'integer', minimum: 1, maximum: 6, description: '没有封面时使用的自动封面样式' }, adult: { type: 'boolean', default: false, description: '成人向作品' } } });
const HELP = `Hemini 创意工坊 命令行 ${VERSION}

用法：node hemini-workshop.mjs <命令> [参数]

  new <文件夹>                  新建一份作品模板
  check <文件夹或文件>          只检查格式，不发布
  publish <文件夹或文件>        发布到创意工坊；发布过的会更新
  list                          列出自己发布的作品
  show <编号>                   查看一件作品
  remove <编号>                 下架并删除一件作品
  appeal <编号> "<说明>"        未通过检查时，说明用途并申请复核
  agree                         查看并同意使用条例，首次发布前需要
  login <账号名>                登录工坊账号；不登录也可以发布
  whoami                        查看当前身份
  connect <酒馆文件夹或网址>    连接酒馆，与酒馆内的工坊共用同一身份
  guide                         完整说明：字段、限制和示例，供 agent 阅读
  schema                        work.json 的 JSON Schema

每件作品的正文最大 20 MiB，按 UTF-8 字节数计算。

常用参数
  --json            输出 JSON，便于程序读取
  --dry-run         提交检查并显示结果，不发布
  --base <原版.json>  与指定原版比较，默认使用随工具附带的原版
  --ids <标识列表>    只提交选定的条目，多个标识用英文逗号分开
  --persona <文件名>  从多人设备份里只取选中的人设
  --new             同名同类型也按新作品投稿
  --to local        只保存到已连接的酒馆，不上传
  --tavern <酒馆文件夹或网址>   临时指定酒馆，覆盖已保存的连接
  --user <用户名>   酒馆有多个用户时指定`;
const GUIDE = `Hemini 创意工坊 · 发布说明

一、首次使用
  1. 阅读使用条例：${SITE}/terms ，确认后运行：
       node hemini-workshop.mjs agree --yes
     此步骤需由用户本人确认，agent 不应代为同意。
  2. 可选：连接自己的酒馆，与酒馆内的创意工坊共用同一身份：
       node hemini-workshop.mjs connect /path/to/SillyTavern
     未连接时会自动创建匿名身份，保存在用户目录的 .hemini-workshop.json 中。

二、准备作品
  一件作品是一个文件夹：
    work.json     作品信息（必需）
    content.md    作品内容（也可以是 .txt .css .js .json）
    cover.png     封面，3:4 竖版，高 800 像素以上（可省略，会自动生成）
    sample.md     试读，展示启用后的效果（可省略）
    before.md     未启用时的对照文本，与 sample.md 对比（可省略）

  work.json 的字段：
    name       作品名称，最多 ${LIMIT.name} 字，必填
    category   按文件类型自动归类，兼容旧分类名「文风、写作增强、故事玩法」等。分类有${CATS.slice(1).join('、')}
    summary    一句话简介，最多 ${LIMIT.summary} 字，必填
    content    作品内容的文件名或正文，按 UTF-8 计算，最多 20 MiB（${LIMIT.content} 字节），必填
    type       作品类型：${Object.entries(KINDS).map(([k, v]) => k + '（' + v + '）').join('、')}，省略时按内容判断
               regex、world、script 使用酒馆或酒馆助手导出的文件；script 也可以直接写 JavaScript
               pack 为组合包：{"format":"hemini-pack-1","items":[{"kind":"text","name":"规则","content":"…"}]}
    author     作者名称，最多 ${LIMIT.author} 字
    about      详细说明，最多 ${LIMIT.about} 字
    tags       搜索标签，最多 ${TAGS} 个，每个最多 ${TAG} 字
    includes   包含内容，最多 ${PARTS} 项，每项最多 ${PART} 字
    changes    本次更新说明，最多 ${LIMIT.changes} 字
    cover      封面图片的文件名
    shots      效果截图，最多 6 张。按顺序填写文件名或带说明的对象。
               例 ["开场.png", {"file":"设置.jpg","caption":"手机端效果"}]
               省略时沿用原图，清空时传 []。
    coverStyle 自动封面的样式，1 到 6
    requires   前置作品编号数组，最多 12 件。省略时沿用原有前置，清空时传 []。
    version    三段式版本号，如 1.0.0。修改正文、类型或前置时自动递增。
    adult      成人向作品填 true
    id         作品编号，首次发布后自动写入；更新时保留，请勿自行填写

  示例：
  {
    "name": "雨夜便利店",
    "author": "栖木",
    "category": "文风玩法",
    "type": "text",
    "summary": "深夜值班的便利店，每晚来一位不一样的客人。",
    "about": "扮演街角便利店的夜班店员。每晚固定来一位客人，买一件东西，留下一段话。",
    "tags": ["日常", "治愈", "单元剧"],
    "includes": ["夜班流程", "客人名单", "打烊规则"],
    "changes": "首次发布。",
    "content": "content.md",
    "cover": "cover.png"
  }

三、检查和发布
  node hemini-workshop.mjs check ./雨夜便利店 --json
  node hemini-workshop.mjs publish ./雨夜便利店 --json
  发布时会自动检查代码，通常数秒内完成。未通过时，会列出行号、原因和修改方法；修改后重新运行 publish 即可。
  发布成功后，编号和版本会写回 work.json。改完内容再运行一次 publish，就会更新同一件作品。
  已上架作品的新版本未通过检查时，旧版本继续正常提供。

  不建文件夹也可以：
  node hemini-workshop.mjs check 改版预设.json --name 条目修改 --summary "调整对白节奏" --json
  node hemini-workshop.mjs check 角色卡.png --summary "角色卡投稿" --json
  node hemini-workshop.mjs check 角色卡.charx --summary "带头像、表情和背景的角色卡" --json
  node hemini-workshop.mjs publish 改版预设.json --base 原版.json --ids 条目标识1,条目标识2 --name 条目修改 --summary "只更新两项"
  node hemini-workshop.mjs publish --name 雨夜便利店 --category 文风玩法 --summary "深夜值班的便利店，每晚来一位不一样的客人。" --content-file ./正文.md --cover ./封面.png --tags 日常,治愈 --json
  或者从标准输入读取：
  echo '{"name":"…","category":"文风玩法","summary":"…","content":"…"}' | node hemini-workshop.mjs publish - --json

四、结果
  加 --json 时输出一个对象。成功：ok 为 true，state 是 published、updated、unchanged、checking、checked 或 removed。
  未通过检查：ok 为 false，state 为 held，stops 里每一条写明 line（行号）、reason（原因）和 fix（修改方法）；appeal 为 true 时可以申请复核。
  其他失败：ok 为 false，errors 里每一条写明 field（字段）和 message（原因），一次列出全部问题。
  退出码：0 成功，1 作品内容、参数有问题或未通过检查，2 连接或写入失败。

五、说明
  不要发布别人的作品，也不要在内容里写入密钥、密码或个人信息。
  含成人内容的作品必须填写 "adult": true。禁止涉及未成年人的性内容。
  联网、读取聊天、调用模型接口等常见功能不会被拦下，但会在作品页面列出。混淆过的代码无法检查，请上传源代码；压缩过的代码没有问题。`;

// ── 入口 ──
const args = (() => { try { return parse(process.argv.slice(2)); } catch (e) { return { cmd: '', rest: [], flag: { json: process.argv.includes('--json') }, error: e }; } })();
(async () => {
  const { cmd, rest, flag, error } = args; if (error) throw error; if (flag.version === true && !cmd) return console.log(VERSION); if (!cmd || flag.help || cmd === 'help') return console.log(HELP);
  switch (cmd) { case 'connect': return connect(rest[0], flag); case 'agree': return agree(flag); case 'login': return login(rest[0], flag); case 'logout': cloud().forget(); return say(flag, { ok: true }, '已清除本机保存的身份。'); case 'whoami': return whoami(flag); case 'appeal': return appeal(rest[0], rest.slice(1).join(' '), flag); case 'new': return fresh(rest[0], flag); case 'check': return check(rest[0], flag); case 'publish': return publish(rest[0], flag); case 'list': return all(flag); case 'show': return show(rest[0], flag); case 'remove': return remove(rest[0], flag); case 'guide': return console.log(GUIDE); case 'schema': return console.log(JSON.stringify(schema(), null, 2)); default: throw new Bad([{ field: 'command', message: '没有这个命令：' + cmd + '。运行 help 查看全部命令。' }]); }
})().catch(e => {
  const list = e instanceof Bad ? e.list : [{ field: e instanceof Fail ? 'tavern' : 'internal', message: e.message }]; if (args.flag.json) console.log(JSON.stringify({ ok: false, errors: list }, null, 2)); else console.error(list.map(x => '✗ ' + x.message).join('\n')); process.exitCode = e instanceof Bad ? 1 : 2;
});
