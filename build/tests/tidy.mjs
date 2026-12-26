// 写歪的标记掰正：该认的认，标准的一字不动，别人的标签不碰
import fs from 'node:fs'; import vm from 'node:vm'; import { fileURLToPath } from 'node:url';
export function testTidy(check) {
  const src = fs.readFileSync(fileURLToPath(new URL('../src/display-repair.js', import.meta.url)), 'utf8'), box = { WeakSet, runtimeDisposed: false, W: {}, D: {}, adapter: { getST: () => null }, cleanupFns: [], CORE_SIGNATURE_IDS: [], console }; vm.createContext(box);
  const { tidy } = vm.runInContext(src + '\nHeminiDisplay', box), C = '<clock>23:48｜11月6日 周五｜雾港 · 码头｜浓雾</clock>', T = '<think>\n【局势】夜里。\n【因果】修船。\n</think>', O = '<options>\n<option>问钥匙</option>\n<option>先开船</option>\n<option>去望风</option>\n</options>';
  const page = (s, c = C, t = T, o = O) => `${t}\n${c}\n\n雾里有响动。\n\n${s}\n\n${o}`, good = page('<say 温岚 女/>“锁能对上。”');
  const sample='<think>说明 `game_content` 与 `<think>...</think>`\n`[场外|示例]内容[/场外]`</think>\n';
  check(tidy(sample+good)===good,'先清理格式说明再整顿标签，防止引号中的标签提前闭合');
  check(tidy(good) === good, '标准写法一字不动'); check(tidy('没有任何标记的普通正文，价格 < 30。') === '没有任何标记的普通正文，价格 < 30。', '普通正文不动');
  for (const s of ['<say name="温岚" gender="女"/>“锁能对上。”', '<say name=温岚 女/>“锁能对上。”', '“<say 温岚 女/>锁能对上。”', '<say 温岚（领航员） 女/>“锁能对上。”', '<say “温岚” 女/>“锁能对上。”', '＜say 温岚 女/＞“锁能对上。”', '<say 温岚 女／>“锁能对上。”', '<say:温岚 女/>“锁能对上。”', '<say 温岚 female/>“锁能对上。”', '**<say 温岚 女/>**“锁能对上。”', '> <say 温岚 女/>“锁能对上。”', '<speak 温岚 女/>“锁能对上。”', '&lt;say 温岚 女/&gt;“锁能对上。”', '`<say 温岚 女/>`“锁能对上。”', '<say 温岚/女/>“锁能对上。”']) check(tidy(page(s)) === good, '对白标记掰正：' + s);
  check(tidy(page('她抬头。<say 温岚 女/>“锁能对上。”')).includes('\n<say 温岚 女/>她抬头。“锁能对上。”'), '写在段中的挪到段首');
  check(/<say 温岚 女\/>“走。”她说。\n\n<say 老秤 男\/>“行。”/.test(tidy(page('<say 温岚 女/>“走。”她说。<say 老秤 男/>“行。”'))), '一段两人分成两段');
  for (const c of ['<clock>\n23:48\n11月6日 周五\n雾港 · 码头\n浓雾\n</clock>', C.replace('<clock>', '<clock type="scene">'), C.replaceAll('<', '＜').replaceAll('>', '＞'), C.replace('</clock>', '</clock >'), C.replace('</clock>', ''), '**' + C + '**', C.replaceAll('｜', '，'), C.replace('23:48', '23:48:15')]) check(tidy(page('<say 温岚 女/>“锁能对上。”', c)) === good, '时间栏掰正：' + c.replace(/\n/g, '⏎'));
  check(tidy(page('', '<clock>23:48｜11月6日｜雾港｜浓雾｜8℃</clock>')).includes('｜浓雾 8℃</clock>'), '多出来的一项并到最后');
  const t = tidy(page('<say 温岚 女/>“锁能对上。”', C, '<think>\n【局势】结尾写 <options> 和 <clock>。\n【因果】修船。\n</think>')); check(t.startsWith('<think>\n【局势】结尾写 options 和 clock。') && t.endsWith(good.slice(T.length)), '思维链里提到标签，后面不受影响');
  check(tidy(good.replace('<think>\n', '')) === good, '只剩结尾的思维链补上开头'); check(tidy('\n</think>\n正文开始。') === '\n正文开始。', '孤零零的收尾去掉'); const story = '她说：“走吧。”\n\n<say 温岚 女/>“好。”\n</think>\n完。'; check(!tidy(story).startsWith('<think>'), '正文不会被当成思维链收起来');
  for (const o of ['<options>\n1. 问钥匙\n2. 先开船\n3. 去望风\n</options>', O.replaceAll('<option>', '<option value="1">'), O.replaceAll('options>', 'option>'), O.replaceAll('</option>', ''), O.replace('\n</options>', '')]) check(tidy(page('<say 温岚 女/>“锁能对上。”', C, T, o)).trim() === good, '选项掰正：' + o.replace(/\n/g, '⏎'));
  check(tidy(page('', C, T, O.replace('<options>\n', '').replace('\n</options>', ''))).includes(O), '没有外框的补上');
  const form = '<select><option>甲</option><option>乙</option></select>'; check(tidy(form) === form, '网页表单不动'); const code = '```\n<say name="甲"/>\n```\n正文'; check(tidy(code) === code, '代码块不动'); const web = '<!DOCTYPE html><html><body><option>1</option></body></html>'; check(tidy(web) === web, '整页代码不动');
  const own = '<options>\n1. 甲\n2. 乙\n</options>'; check(tidy(own, k => k === 'option') === own, '角色卡自己在用的标签不碰');
  const big = page('<say 温岚 女>“锁能对上。”</say>\n\n'.repeat(1500)), t0 = performance.now(); tidy(big); check(performance.now() - t0 < 60, '长回复整理不拖时间'); const bad = '<say '.repeat(8000) + '<option>'.repeat(4000) + '<clock>'.repeat(3000), t1 = performance.now(); tidy(bad); check(performance.now() - t1 < 400, '怪输入不会卡住');
}
