// 验证实际导入包。只向临时目录复制测试和模拟安装，最后删除这个临时副本。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const root = fileURLToPath(new URL('../', import.meta.url));
const local = (...parts) => path.resolve(root, ...parts);
const read = name => fs.readFileSync(local(name),'utf8');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = JSON.parse(read('../dist/manifest.json'));
const version = JSON.parse(read('../version.json'));
assert.equal(manifest.file, version.name + '-' + version.version + '.json');
const preset = read('../dist/' + manifest.file);
const panel = JSON.parse(preset).extensions.tavern_helper.scripts[0].content;
assert.equal(manifest.sha256, hash(preset));
assert.equal(manifest.size, Buffer.byteLength(preset));
assert.equal(read('../dist/设置面板.js'), panel);
assert.equal(panel.split(read('channel.js').trimEnd()).length, 2, '工具正文需要重新构建');
assert.equal(panel.split(read('form-history.js').trimEnd()).length, 2, '开场表单处理需要重新构建');
// 旧版原件只供升级测试使用。已撤回的文件从本机 Git 历史读取，不重新放进下载目录。
function previousFile(from) {
  const repo = process.env.HEMINI_RELEASE_REPO || local('../..');
  const filename = 'Hemini-' + from + '.json';
  if (from === '1.0.1') return fs.readFileSync(path.join(repo, filename), 'utf8');
  return execFileSync('git', ['-C', repo, 'show', '2fb9d2f6b0c73b6cd1a4f87c01b6451c85951d4f:' + filename],
    { encoding: 'utf8', maxBuffer: 2048 * 1024 });
}
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'hemini-verify.'));
const run = file => execFileSync(process.execPath, [file], {cwd:temp,stdio:'inherit'});
try {
  console.log('直接测试发布清单指定的成品', manifest.file, manifest.sha256);
  fs.cpSync(local('../tests'), path.join(temp,'tests'), {recursive:true});
  fs.copyFileSync(local('../version.json'), path.join(temp,'version.json'));
  const dist = path.join(temp,'dist');
  fs.mkdirSync(dist);
  fs.writeFileSync(path.join(dist,manifest.file),preset);
  fs.copyFileSync(local('../dist/manifest.json'),path.join(dist,'manifest.json'));
  fs.writeFileSync(path.join(dist,'设置面板.js'),panel);
  const flags = process.argv.slice(2);
  if (flags.length === 0 || flags.includes('--all')) {
    await import('./channel.mjs');
    run('tests/run-tests.mjs');
  }
  if (flags.includes('--host') || flags.includes('--all')) run('tests/host-fixture.mjs');
  if (flags.includes('--upgrade') || flags.includes('--all')) {
    const test = path.join(temp,'tests/host-check.mjs'), src = fs.readFileSync(test,'utf8');
    const split = "  const test = await generate('敲敲木窗。');";
    assert.equal(src.split(split).length,2);
    const prefix = src.slice(0,src.indexOf(split))
      .replaceAll('Hemini-Test','Hemini-1.0.1')
      .replace("const preset = read(path.join(root, 'dist/Hemini-' + ver + '.json'));", `
const preset = read(path.join(root, 'previous.json')),seen=[];
preset.temperature=0.77;
for(const group of preset.prompt_order) for(const item of group.order)
  if(['hemini_r18_base','hemini_r18_gear_2_conquest','hemini_r18_gear_3_wild','hemini_r18_bdsm'].includes(item.identifier))item.enabled=true;
preset.function_calling=false;
preset.prompts.push({identifier:'hm_custom_upgrade',name:'自定义测试',enabled:true,content:'示例',role:'system'});
preset.prompt_order.forEach(o=>o.order.push({identifier:'hm_custom_upgrade',enabled:true}));`)
      .replace('if (process.env.HEMINI_SWITCH_TEST) await page.waitForFunction','if (true) await page.waitForFunction')
      .replace('if (u.origin !== url) {', `if (u.origin !== url) {
    const f=path.basename(u.pathname);
    if (u.hostname==='raw.githubusercontent.com' && u.pathname==='/360478712scy-gif/Hemini/main/'+f &&
        ['manifest.json','Hemini-'+ver+'.json'].includes(f)){
      seen.push(f);
      return route.fulfill({path:path.join(root,'dist',f),contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'}});
    }`)
      .replace('calls.push(d);', `calls.push(d);
    if(d.tools?.some(t=>t.function?.name==='soliumbra_reply'))return sendTool(route,d,'风吹进了屋子。','normal');`);
    for (const file of ['upgrade-host.mjs','host-cases.mjs']) fs.copyFileSync(local('tests',file),path.join(temp,'tests',file));
    fs.writeFileSync(test, `import {testUpgrade} from './upgrade-host.mjs';
import {sendTool} from './host-cases.mjs';
` + prefix + `
  await testUpgrade({page,data,root,seen,calls,generate,ver});
} finally {await browser.close()}
`);
    for (const [from,expected] of [['1.0.1','416aea45f515656cbffcb9505ef1448b6b449247ff6529069d800dddad13ac41'],
      ['1.1.0','a763ecb8691e08c232e438fd1296c63ee9d9fe886dfb74491ba439eac25e672a'],
      ['1.1.1','e928627b4783b2c2a4b0130b1f6c84c272efcffbb3cedce24f92226b6d7e120f']]) {
      const older=previousFile(from);
      assert.equal(hash(older),expected);
      fs.writeFileSync(path.join(temp,'previous.json'), older);
      execFileSync(process.execPath,['tests/host-fixture.mjs'],{cwd:temp,stdio:'inherit',env:{...process.env,HEMINI_UPGRADE_FROM:from}});
    }
    fs.writeFileSync(test,src);
  }
  if (flags.includes('--switch') || flags.includes('--all')) {
    // 使用仓库上次正式发布的原件。先核对指纹，再放入隔离酒馆。
    const previous = previousFile('1.0.1');
    assert.equal(hash(previous),'416aea45f515656cbffcb9505ef1448b6b449247ff6529069d800dddad13ac41');
    fs.writeFileSync(path.join(temp,'previous.json'),previous);
    const test = path.join(temp,'tests/host-check.mjs');
    const src = fs.readFileSync(test,'utf8');
    const split = "  const test = await generate('敲敲木窗。');";
    const setup = 'fs.writeFileSync(path.join(data, \'settings.json\')';
    for (const mark of [split,setup]) assert.equal(src.split(mark).length,2,'需复核切换用例接入点');
    const prelude = src.slice(0,src.indexOf(split)).replace(setup,
      '  seedSwitch({ settings, root, data, preset });\n' + setup);
    fs.copyFileSync(local('tests/switch-cases.mjs'),path.join(temp,'tests/switch-cases.mjs'));
    fs.writeFileSync(test, "import { seedSwitch, testSwitch } from './switch-cases.mjs';\n" +
      prelude + '\n  await testSwitch({ page, calls, generate, respond(text){ reply=text; } });\n' +
      '} finally { await browser.close(); }\n');
    for (const mode of ['stream','standard','no-renderer']) execFileSync(process.execPath,['tests/host-fixture.mjs'],
      {cwd:temp,stdio:'inherit',env:{...process.env,HEMINI_SWITCH_TEST:mode}});
    fs.writeFileSync(test,src);
  }
  if (flags.includes('--channel') || flags.includes('--forms') || flags.includes('--all')) {
    // 复用项目原有的临时酒馆、脚本注入、请求拦截和事件初始化。只替换用例与合成回包。
    const test = path.join(temp,'tests/host-check.mjs');
    const src = fs.readFileSync(test,'utf8');
    const split = "  const test = await generate('敲敲木窗。');";
    const wire = '    calls.push(d);';
    for (const mark of [split,wire]) assert.equal(src.split(mark).length,2,'需复核宿主测试接入点');
    const extension = read('tests/host-cases.mjs');
    const prelude = src.slice(0,src.indexOf(split)).replace(wire, () => wire + '\n' +
      "    if (d.tools?.some(t => t.function?.name === 'soliumbra_reply') && scenario !== 'plain') " +
      "return sendTool(route, d, d.type === 'swipe' && candidate !== null ? candidate : reply, scenario);");
    fs.writeFileSync(path.join(temp,'tests/host-cases.mjs'),extension);
    for (const file of ['form-history.mjs','form-host.mjs'])
      fs.copyFileSync(local('tests', file),path.join(temp,'tests',file));
    for (const [flag,fn] of [['--forms','testForms'],['--channel','testChannel']]) {
      if (!flags.includes(flag) && !flags.includes('--all')) continue;
      fs.writeFileSync(test, "import { sendTool, testChannel } from './host-cases.mjs';\n" +
        "import { testForms } from './form-host.mjs';\nlet scenario = 'normal';\n" +
        prelude + '\n  await ' + fn + '({ page, calls, errors, data, inspect, generate, useHelper,\n' +
        '    respond(text, mode = "normal", swipe = null) { reply = text; scenario = mode; candidate = swipe; } });\n' +
        '} finally { await browser.close(); }\n');
      run('tests/host-fixture.mjs');
    }
  }
} finally {
  fs.rmSync(temp,{recursive:true,force:true});
}
