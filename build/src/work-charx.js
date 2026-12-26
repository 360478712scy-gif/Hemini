// CharX 是一个含 card.json 和图片的 ZIP。只读取卡片声明的内嵌图片，安装时只重建这批文件。
import { heminiImages } from './work-images.js';
import { heminiAssets } from './work-assets.js';
export const heminiCharX=(()=>{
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
