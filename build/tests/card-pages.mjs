import fs from 'node:fs';
import vm from 'node:vm';

export function testCardPages(check) {
  const source=fs.readFileSync(new URL('../src/display-repair.js',import.meta.url),'utf8');
  const hooks=[], cleanupFns=[], stage={BEFORE_REGEX:'before',AFTER_REGEX:'after'};
  const ticks=String.fromCharCode(96).repeat(3);
  const html=ticks+'html\n<!doctype html>\n<html lang="zh"><body>舞台</body></html>\n\n'+ticks;
  const rule={placement:[2],markdownOnly:true,replaceString:html};
  const msg={mes:'<立绘>合成</立绘>后面的正文',swipes:['测试']};
  const card={avatar:'fixture.png',data:{extensions:{regex_scripts:[rule]}}};
  const ctx={chat:[msg],characters:[card],characterId:0,extensionSettings:{character_allowed_regex:[card.avatar]},
    messageFormatter:{stage,addHook(fn,{stage}){hooks.push({fn,stage});}}};
  const before=JSON.stringify(ctx), adapter={getST:()=>ctx};
  const box={W:{},D:{querySelectorAll:()=>[]},adapter,cleanupFns,runtimeDisposed:false,WeakSet,console};
  const display=vm.runInNewContext(source+'\nHeminiDisplay',box);
  display.install(ctx,()=>true);
  display.install(ctx,()=>true);
  check(hooks.length===2,'热更新不叠加角色卡显示修复');
  const after=hooks.find(x=>x.stage==='after').fn;
  const draw=(s,meta={})=>after(s,{messageId:0,...meta});
  const title='<aside>记录</aside>', text='叙述\n<span>对白</span>';
  const broken=title+html+text;
  const expected=title+'\n\n'+html+'\n\n'+text;
  check(draw(broken)===expected,'立绘页两侧紧贴标签和正文时，仅补足换行');
  check(draw(expected)===expected,'正常代码块不受影响');
  check(draw(html+html+text)===html+'\n\n'+html+'\n\n'+text,'两个连续角色卡页面均保持独立');
  check(draw(broken.replaceAll('\n','\r\n'))===expected.replace(html,html.replaceAll('\n','\r\n')).replace(text,text.replaceAll('\n','\r\n')),'CRLF 页面保持原换行');
  for(const s of [title+html.slice(0,-1),title+ticks+'css\n.x{}\n'+ticks+text, title+'<style>p{}</style>'+text, '普通文本'])
    check(draw(s)===s,'不处理残缺页面、普通代码、正文或样式');
  for(const k of ['isUser','isSystem','isReasoning'])check(draw(broken,{[k]:true})===broken,'跳过 '+k);
  const orig=msg.mes;
  msg.mes=broken;check(draw(broken)===broken,'原文中的网页示例不改写');msg.mes=orig;
  for(const delta of [{disabled:true},{markdownOnly:false},{placement:[1]},{replaceString:'普通样式'}]) {
    card.data.extensions.regex_scripts=[{...rule,...delta}];check(draw(broken)===broken,'不处理非本卡显示页');
  }
  card.data.extensions.regex_scripts=[rule];
  ctx.extensionSettings.character_allowed_regex=[];check(draw(broken)===broken,'禁用角色卡正则时不改写');
  ctx.extensionSettings.character_allowed_regex=[card.avatar];
  check(before===JSON.stringify(ctx),'原消息、候选、卡片规则都不改动');
  for(const off of cleanupFns)off();
  check(draw(broken)===broken,'卸载后停止处理');
}
