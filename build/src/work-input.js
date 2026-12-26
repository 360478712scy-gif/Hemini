// 同一文件在投稿页和命令行走同一套识别，不按文件名猜预设、角色卡与世界书。
import { heminiAssets } from './work-assets.js';
import { heminiImages } from './work-images.js';
import { heminiEntries } from './work-entries.js';
export const heminiInput = (() => {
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
