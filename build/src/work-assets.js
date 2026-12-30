// 发布端、审核端与安装端共用。按内容识别作品；文件名仅用于区分纯文本和代码。
export const heminiAssets = (() => {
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
