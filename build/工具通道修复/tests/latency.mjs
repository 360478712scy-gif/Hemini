// 仅测本地正文参数的编解码开销，不含网络、模型、事件和 DOM。
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
const src=fs.readFileSync(new URL('../channel.js',import.meta.url),'utf8');
const reader=vm.runInNewContext(src.replace('return { configure, clear:', 'return { configure, reader, clear:')+'\nHeminiToolBody.reader');
assert.equal(typeof reader,'function','工具正文解码器接入点已变');
const paragraph='她撑起旧雨伞，转过脸，指了指书架最上面那只木盒。\n“那封信还在，你要看看吗？”\n纸条上有一行小字 "for tomorrow"。雨从檐角滴下来。\n\n';
const body=paragraph.repeat(150).slice(0,7263);
const size=JSON.stringify({game_content:body}).length;
console.log('模拟正文字符',body.length,'含 JSON 字符',size);
for(const frame of [size,32,4]){
  const times=[];
  for(let k=-15;k<120;++k){
    const start=performance.now();
    const args=JSON.stringify({game_content:body});
    const decode=reader();
    for(let i=frame;i<args.length;i+=frame)decode.read(args.slice(0,i));
    const full=decode.read(args),ok=decode.complete();
    if(k>=0)times.push(performance.now()-start);
    assert(ok); assert.equal(full,body);
  }
  times.sort((a,b)=>a-b);
  const percentile=q=>times[Math.ceil(q*times.length)-1].toFixed(3);
  console.log('分片',Math.ceil(size/frame),'中位',percentile(.5),'毫秒，P95',percentile(.95),'毫秒');
}
