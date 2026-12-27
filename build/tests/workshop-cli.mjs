// 命令行的检查（只放进自己酒馆的那一种，--to local；发到线上的在后台工程的 test/cli.mjs 里）：在临时文件夹里仿一个酒馆，把每条命令和各种错误都走一遍。用法：node workshop-cli.mjs（项目的 tests 里）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CLI = process.env.CLI || path.join(path.dirname(fileURLToPath(import.meta.url)), '../dist/hemini-workshop.mjs'), T = fs.mkdtempSync(path.join(os.tmpdir(), 'hemini-cli-')), HOME = path.join(T, '家'), ST = path.join(T, 'SillyTavern'), FILES = path.join(ST, 'data/default-user/user/files');
let bad = 0, n = 0; const ok = (c, t, x) => { n++; if (!c) { bad++; console.log('✗ ' + t + (x === undefined ? '' : '：' + JSON.stringify(x).slice(0, 400))); } else if (process.env.ALL) console.log('✓ ' + t); };
fs.mkdirSync(HOME, { recursive: true }); fs.mkdirSync(path.join(ST, 'data/default-user/characters'), { recursive: true }); fs.writeFileSync(path.join(ST, 'package.json'), '{"name":"sillytavern"}'); fs.writeFileSync(path.join(ST, 'data/default-user/settings.json'), '{}');
const env = { ...process.env, HOME, USERPROFILE: HOME }; delete env.HEMINI_TAVERN;
const run = (args, input) => { const r = spawnSync(process.execPath, [CLI, ...args, ...(/^(publish|list|show|remove)$/.test(args[0]) && !args.includes('--to') ? ['--to', 'local'] : [])], { cwd: T, env, input, encoding: 'utf8' }); let j = null; try { j = JSON.parse(r.stdout); } catch { } return { code: r.status, out: r.stdout, err: r.stderr, j }; }, shelf = () => JSON.parse(fs.readFileSync(path.join(FILES, 'hemini-workshop.json'), 'utf8')), W = (p, s) => { fs.mkdirSync(path.dirname(path.join(T, p)), { recursive: true }); fs.writeFileSync(path.join(T, p), s); };
// 最小的 PNG，宽高随便填
const png = (w, h, pad = 0) => { const b = Buffer.alloc(33 + pad, 7); b.writeUInt32BE(0x89504e47, 0); b.writeUInt32BE(0x0d0a1a0a, 4); b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
let r;
r = run([]); ok(r.code === 0 && r.out.includes('publish'), '不带参数显示帮助'); r = run(['guide']); ok(r.out.includes('故事玩法') && r.out.includes('退出码'), '完整说明'); r = run(['schema']); ok(r.j?.properties?.category?.enum?.includes('文风'), '字段规范是 JSON'); r = run(['飞']); ok(r.code === 1 && r.err.includes('没有这个命令'), '不认识的命令');
r = run(['list', '--json']); ok(r.code === 2 && r.j.ok === false && /尚未连接/.test(r.j.errors[0].message), '没连接时说清楚怎么连', r.j); r = run(['connect', path.join(T, '没有')]); ok(r.code === 2, '文件夹不存在'); r = run(['connect', HOME]); ok(r.code === 2 && r.err.includes('没有 SillyTavern'), '不是酒馆的文件夹', r.err);
r = run(['connect', ST, '--author', '测试员']); ok(r.code === 0 && r.out.includes('已有 0 件'), '连接', r); r = run(['connect']); ok(r.out.includes(ST) && r.out.includes('测试员'), '查看连接');
r = run(['new', '雨夜便利店', '--category', '故事玩法']); ok(r.code === 0 && fs.existsSync(path.join(T, '雨夜便利店/work.json')), '新建模板', r); r = run(['check', '雨夜便利店', '--json']); ok(r.code === 1 && r.j.errors.length >= 2, '模板没填完，一次列出全部问题', r.j); r = run(['new', '雨夜便利店']); ok(r.code === 1, '不覆盖已有作品');
const work = { name: '雨夜便利店', category: '故事玩法', summary: '深夜值班的便利店，每晚来一位不一样的客人。', about: '扮演夜班店员。', tags: ['日常', '治愈'], includes: ['夜班流程', '客人名单'], changes: '首次发布。', content: 'content.md', cover: 'cover.png' }; W('雨夜便利店/work.json', JSON.stringify(work)); W('雨夜便利店/content.md', '# 规则\n\n每晚来一位客人。'); W('雨夜便利店/cover.png', png(900, 1200));
r = run(['publish', '雨夜便利店', '--dry-run', '--json']); ok(r.j?.state === 'checked' && !fs.existsSync(path.join(FILES, 'hemini-workshop.json')), '试运行不写入', r); r = run(['publish', '雨夜便利店', '--json']); ok(r.code === 0 && r.j.state === 'published' && r.j.version === '1.0.0' && !r.j.warnings.length, '发布', r.j); const id = r.j.id;
let s = shelf(); ok(s.works.length === 1 && s.works[0].author === '测试员' && s.works[0].cat === 1 && s.works[0].by === 'cli', '旧分类按条目类型写入清单', s.works[0]); ok(fs.existsSync(path.join(FILES, s.works[0].cover)), '封面放好'); let j = JSON.parse(fs.readFileSync(path.join(T, '雨夜便利店/work.json'), 'utf8')); ok(j.id === id && j.version === '1.0.0' && j.content === 'content.md', '编号写回 work.json', j);
r = run(['publish', '雨夜便利店', '--json']); ok(r.j.state === 'unchanged' && r.j.id === id, '没变化不重复发布', r.j); W('雨夜便利店/content.md', '# 规则\n\n每晚来两位客人。'); r = run(['publish', '雨夜便利店', '--json']); ok(r.j.state === 'updated' && r.j.version === '1.0.1' && r.j.id === id && shelf().works.length === 1, '改了内容就更新，版本加一', r.j);
const old = shelf().works[0].cover; W('雨夜便利店/cover.png', png(600, 800, 9)); r = run(['publish', '雨夜便利店', '--version', '2.0.0', '--json']); ok(r.j.version === '2.0.0' && shelf().works[0].cover !== old && !fs.existsSync(path.join(FILES, old)), '换封面，旧的清掉，版本可指定', r.j); r = run(['publish', '雨夜便利店', '--summary', '换一句简介。', '--version', '1.5.0', '--json']); ok(r.j.version === '2.0.0' && shelf().works[0].desc === '换一句简介。', '只改简介不升版也不倒退', r.j);
r = run(['publish', '--name', '短句', '--category', 'style', '--summary', '句子都写短一点。', '--content', '多用短句。', '--tags', '文风,短句', '--json']); ok(r.j?.ok && r.j.warnings.some(w => w.includes('没有封面')), '不建文件夹直接发', r); r = run(['publish', '--name', '短句', '--category', 'style', '--summary', '句子都写短一点。', '--content', '多用短句，少用逗号。', '--json']); ok(r.j.state === 'updated' && shelf().works.length === 2, '同名同作者算更新', r.j); r = run(['publish', '--name', '短句', '--category', 'style', '--summary', '另一件。', '--content', '另一件。', '--new', '--json']); ok(r.j.state === 'published' && shelf().works.length === 3, '加 --new 另发一件', r.j);
r = run(['publish', '-', '--json'], JSON.stringify({ name: '从管道来', category: '写作增强', summary: '从标准输入读取。', content: '正文', cover: 'data:image/png;base64,' + png(300, 400).toString('base64') })); ok(r.j?.ok && r.j.warnings.some(w => w.includes('分辨率偏低')), '标准输入', r); r = run(['publish', '-', '--json'], '{坏'); ok(r.code === 1 && r.j.errors[0].message.includes('JSON'), '坏 JSON', r.j);
W('插件.js', 'console.log(1)'); r = run(['publish', '插件.js', '--name', '小插件', '--category', '功能扩展', '--summary', '演示脚本。', '--json']); ok(r.j?.ok && shelf().works[0].kind === 'script', '脚本文件认得出类型', r); W('导出.json', JSON.stringify({ format: 'hemini-local-work-1', work: { name: '从界面导出', desc: '导出再发布。', sample: '正文', kind: 'visual', art: 2, cat: 4, author: '旅人', version: '1.0.3' } })); r = run(['publish', '导出.json', '--json']); ok(r.j?.version === '1.0.3' && shelf().works[0].art === 2 && shelf().works[0].kind === 'css', '界面导出的文件也认，旧的类型名换成新的', r);
r = run(['publish', '--name', '字'.repeat(31), '--category', '没有的', '--type', '没有的', '--summary', '好', '--tags', '一二三四五六七八九', '--version', 'x', '--json']); ok(r.code === 1 && ['name', 'category', 'type', 'content', 'tags', 'version'].every(f => r.j.errors.some(e => e.field === f)), '每个字段的错都列出来', r.j); W('假.png', 'not image'); r = run(['publish', '--name', '假封面', '--category', '文风', '--summary', '好', '--content', '好', '--cover', '假.png', '--json']); ok(r.code === 1 && r.j.errors[0].field === 'cover', '假图片', r.j); W('横.png', png(1600, 900)); r = run(['check', '-', '--json'], JSON.stringify({ name: '横封面', category: '文风', summary: '好', content: '好', cover: '横.png' })); ok(r.j?.warnings.some(w => w.includes('横版')), '横版封面会提醒', r);
r = run(['publish', '--name', '没找到正文', '--category', '文风', '--summary', '好', '--content', '不在.md', '--json']); ok(r.code === 1 && r.j.errors[0].message.includes('找不到作品内容文件'), '正文文件不存在', r.j); r = run(['list', '--json']); ok(r.j.count === shelf().works.length, '列表', r.j); r = run(['show', id]); ok(r.out.includes('每晚来两位客人'), '查看', r.out); r = run(['remove', 'my-none', '--json']); ok(r.code === 1, '移除不存在的'); const cover = shelf().works.find(w => w.id === id).cover; r = run(['remove', id, '--json']); ok(r.j.state === 'removed' && !shelf().works.some(w => w.id === id) && !fs.existsSync(path.join(FILES, cover)), '移除，封面一起清掉', r.j);
// 本地测试使用文件传递大作品，不占用命令行参数长度。
{
  const max = 20 * 1024 * 1024;
  ok(run(['schema']).j?.properties?.content?.['x-maxBytes'] === max && run(['guide']).out.includes('20 MiB'), '字段说明和发布指南标出 UTF-8 字节上限');
  const args = ['容量.txt', '--name', '容量', '--category', '文风', '--summary', '字节边界。', '--json'];
  const unit = '甲A😀', n = (max - 8) / 8;
  const text = '  \n ' + unit.repeat(n) + '\n  \n';
  W(args[0], text);
  r = run(['check', ...args]);
  ok(r.j?.ok && r.j.bytes === max && r.j.length === n * 3 + 8, '中英文和表情恰好 20 MiB 可通过，字数另计', r.j);
  r = run(['publish', ...args]);
  ok(r.j?.ok && shelf().works.find(x => x.id === r.j.id)?.content === text, '20 MiB 正文发布到本机，首尾空白完整保留', r.j);
  const workId = r.j?.id;
  W(args[0], text + ' ');
  r = run(['publish', ...args]);
  ok(r.code === 1 && r.j?.errors.some(e => e.field === 'content' && e.message.includes('20 MiB')) && shelf().works.find(x => x.id === workId)?.content === text, '多一个空格超上限，保留原有版本', r.j);
  W(args[0], ' 甲\r\n乙 \r\n');
  r = run(['publish', ...args]);
  ok(r.j?.ok && shelf().works.find(x => x.id === workId)?.content === ' 甲\n乙 \n', '保留首尾空格和末行，CRLF 仍按原规则转为 LF', r.j);
  W(args[0], ' \n \t ');
  r = run(['check', ...args]);
  ok(r.code === 1 && r.j?.errors.some(e => e.field === 'content'), '只含空白的正文仍会被拒绝', r.j);
}
// 八个一起发，一件都不能丢
const before = shelf().works.length; await Promise.all(Array.from({ length: 8 }, (_, i) => new Promise(res => spawn(process.execPath, [CLI, 'publish', '--name', '并发' + i, '--category', '文风', '--summary', '同时发布。', '--content', '第' + i, '--to', 'local'], { cwd: T, env, stdio: 'ignore' }).on('close', res)))); ok(shelf().works.length === before + 8, '八个同时发，一件不少', shelf().works.length - before); ok(!fs.readdirSync(FILES).some(f => /lock|tmp/.test(f)), '不留临时文件', fs.readdirSync(FILES).filter(f => /lock|tmp/.test(f)));
fs.writeFileSync(path.join(FILES, 'hemini-workshop.json'), '{坏了'); r = run(['publish', '--name', '坏清单', '--category', '文风', '--summary', '好', '--content', '好', '--json']); ok(r.code === 2 && fs.readFileSync(path.join(FILES, 'hemini-workshop.json'), 'utf8') === '{坏了', '清单坏了就停下，不覆盖', r.j);
fs.mkdirSync(path.join(ST, 'data/alice/characters'), { recursive: true }); fs.writeFileSync(path.join(ST, 'data/alice/settings.json'), '{}'); r = run(['publish', '--name', '给别的用户', '--category', '文风', '--summary', '好', '--content', '好', '--user', 'alice', '--json']); ok(r.j?.ok && fs.existsSync(path.join(ST, 'data/alice/user/files/hemini-workshop.json')), '指定用户', r); r = run(['list', '--user', 'nobody']); ok(r.code === 2 && r.err.includes('alice'), '用户不存在时列出可选的', r.err);
if (process.env.LIVE) { const L = process.env.LIVE; r = run(['publish', '--tavern', L, '--name', '走接口发布', '--category', '文风', '--summary', '通过酒馆的接口发布。', '--content', '正文', '--cover', '雨夜便利店/cover.png', '--json']); ok(r.j?.ok, '通过网址发布', r); const i = r.j?.id; r = run(['list', '--tavern', L, '--json']); ok(r.j?.works.some(w => w.id === i), '通过网址列出', r.j); r = run(['remove', i, '--tavern', L, '--json']); ok(r.j?.ok, '通过网址移除', r); r = run(['list', '--tavern', 'http://127.0.0.1:9', '--json']); ok(r.code === 2 && r.j.errors[0].message.includes('连接不到'), '酒馆没开', r.j); }
fs.rmSync(T, { recursive: true, force: true }); console.log(bad ? `${n} 项，${bad} 项没过` : `命令行 ${n} 项全部通过`); process.exit(bad ? 1 : 0);
