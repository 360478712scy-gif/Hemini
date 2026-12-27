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

/* @workshop-util */
const { cats: CATS, kinds: KINDS } = /* @shop-rules */{ cats: [], kinds: {} };
const VERSION = /* @shop-version */'0';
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
