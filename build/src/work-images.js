// 角色卡 PNG 的图片与卡片分开保存。重建时只写一份审核过的资料，不携带旧的 chara / ccv3 或其他文本元数据。
export const heminiImages = (() => {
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
