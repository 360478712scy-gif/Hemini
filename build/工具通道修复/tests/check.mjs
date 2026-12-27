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
assert.equal(panel.split(read('turn-history.js').trimEnd()).length, 2, '对话配对需要重新构建');
assert.equal(panel.split(read('form-history.js').trimEnd()).length, 2, '开场表单处理需要重新构建');
assert.equal(panel.split(read('session.js').trimEnd()).length, 2, '分层对话需要重新构建');
// 旧版原件只供升级测试使用。已撤回的文件从本机 Git 历史读取，不重新放进下载目录。
function previousFile(from) {
  const repo = process.env.HEMINI_RELEASE_REPO || local('../..');
  const filename = 'Hemini-' + from + '.json';
  if (from === '1.2.6') return execFileSync('git', ['-C', repo, 'show', '1bf639b:' + filename],
    { encoding:'utf8', maxBuffer:4*1024*1024 });
  if (from === '1.2.5') return execFileSync('git', ['-C', repo, 'show', '9b7f0e1:' + filename],
    { encoding:'utf8', maxBuffer:4*1024*1024 });
  if (from === '1.2.10') return execFileSync('git', ['-C', repo, 'show', 'bc2bc32:' + filename],
    { encoding:'utf8', maxBuffer:4*1024*1024 });
  if (from === version.previous.version || ['1.0.1','1.2.13','1.2.14'].includes(from)) return fs.readFileSync(path.join(repo, filename), 'utf8');
  if (['1.1.3','1.1.4','1.1.5','1.2.7'].includes(from))
    return execFileSync('git', ['-C', repo, 'show', '4b8a8ad59819dc353c9e6e39e03e7092b24a4381:' + filename],
      {encoding:'utf8', maxBuffer:4*1024*1024});
  const commit = from === '1.1.2' ? 'bc875efefcfe4883f210ef0d0f543910fc702de2' : '2fb9d2f6b0c73b6cd1a4f87c01b6451c85951d4f';
  return execFileSync('git', ['-C', repo, 'show', commit + ':' + filename],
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
  if (flags.length === 0 || flags.includes('--all') || flags.includes('--ejs')) {
    fs.mkdirSync(path.join(temp,'base'));
    fs.copyFileSync(local('../base/Hemini.base.json'),path.join(temp,'base/Hemini.base.json'));
  }
  if (flags.length === 0 || flags.includes('--all')) {
    fs.mkdirSync(path.join(temp,'src'));
    for (const id of ['stamp','context','archive-facts','memory','archive-evidence','semantic','layers','turn-state','summary-api','summary','summary-controls','display-repair','chat-css']) {
      const name = id + '.js', module = read('../src/' + name);
      let emitted = module.trimEnd();
      if (id === 'chat-css') {
        const choice = read('../build.mjs').match(/const compactChoice = String\.raw`([^`]+)`;/)?.[1];
        assert(choice, '没有找到紧凑选项匹配规则');
        emitted = emitted.replace('/* @compact-choice */""', () => JSON.stringify(choice));
      }
      assert(panel.includes(emitted), '构建产物与源码不一致 ' + name);
      fs.writeFileSync(path.join(temp,'src',name),module);
    }
    for (const name of ['tour-copy.json','guide-copy.json','interface.json','writing-modes.json','say-prompt.txt','sample-text.json','compat.js','cast.js','response.js','history.js']) fs.copyFileSync(local('../src',name),path.join(temp,'src',name));
    await import('./channel.mjs');
    await import('./reply-delivery.mjs');
    await import('./tail-directives.mjs');
    await import('./light-route.mjs');
    await import('./compat-wire.mjs');
    await import('./main-tools.mjs');
    await import('./required-wire.mjs');
    await import('./stream-fallback.mjs');
    await import('./first-turn.mjs');
    await import('./history-continuity.mjs');
    await import('../../tests/provider-route.mjs');
    await import('../../tests/delivery.mjs');
    await import('../../tests/reply-timeout.mjs');
    await import('../../tests/workshop-size.mjs');
    await import('../../tests/workshop-upgrade.mjs');
    await import('../../tests/workshop-cycle.mjs');
    await import('../../tests/workshop-draft-recovery.mjs');
    await import('../../tests/workshop-boundaries.mjs');
    await import('../../tests/workshop-theme.mjs');
    run('tests/run-tests.mjs');
    for (const name of ['response','reply-guard','error-log']) fs.writeFileSync(path.join(temp,'src',name+'.js'),read('../src/'+name+'.js'));
    fs.mkdirSync(path.join(temp,'工具通道修复'),{recursive:true});
    fs.copyFileSync(local('channel.js'),path.join(temp,'工具通道修复/channel.js'));
    run('tests/reply-guard.mjs');
    // 创意工坊命令行：在临时文件夹里仿一个酒馆，不碰真的
    fs.copyFileSync(local('../dist/hemini-workshop.mjs'),path.join(dist,'hemini-workshop.mjs'));
    run('tests/workshop-cli.mjs');
  }
  if (flags.includes('--host') || flags.includes('--all')) run('tests/host-fixture.mjs');
  if (flags.includes('--import') || flags.includes('--all')) {
    execFileSync(process.execPath,['tests/host-fixture.mjs'],{cwd:temp,stdio:'inherit',
      env:{ ...process.env, HEMINI_IMPORT_TEST:'same-name' } });
  }
  // 面板与引导的真机自测，以及主题切换
  if (flags.includes('--panel') || flags.includes('--all')) {
    for (const mode of ['panel','look']) execFileSync(process.execPath,['tests/host-fixture.mjs'],{cwd:temp,stdio:'inherit',
      env:{ ...process.env, HEMINI_PANEL_TEST:mode } });
  }
  if (flags.includes('--logs') || flags.includes('--all')) {
    execFileSync(process.execPath,['tests/host-fixture.mjs'], { cwd:temp, stdio:'inherit', env:{ ...process.env, HEMINI_LOG_TEST:'1' } });
  }
  if (flags.includes('--wire') || flags.includes('--all')) {
    execFileSync(process.execPath,['tests/host-fixture.mjs'], { cwd:temp, stdio:'inherit',
      env:{ ...process.env, HEMINI_WIRE_TEST:'1' } });
  }
  if (flags.includes('--compat') || flags.includes('--all')) {
    execFileSync(process.execPath,['tests/host-fixture.mjs'], { cwd:temp, stdio:'inherit', env:{ ...process.env, HEMINI_COMPAT_TEST:'1' } });
  }
  if (flags.includes('--archive') || flags.includes('--all')) {
    for (const mode of ['mobile','recovery']) execFileSync(process.execPath, ['tests/host-fixture.mjs'], { cwd:temp, stdio:'inherit',
      env:{ ...process.env, HEMINI_ARCHIVE_TEST:mode } });
  }
  if (flags.includes('--card') || flags.includes('--all')) {
    execFileSync(process.execPath, ['tests/host-fixture.mjs'], { cwd:temp, stdio:'inherit',
      env:{ ...process.env, HEMINI_CARD_TEST:'standard' } });
  }
  if (flags.includes('--ejs') || flags.includes('--all')) {
    const st = process.env.ST_ROOT || path.join(os.homedir(),'Desktop/SillyTavern');
    const plugin = path.join(st,'public/scripts/extensions/third-party/ST-Prompt-Template/manifest.json');
    if (fs.existsSync(plugin) || flags.includes('--ejs')) {
      assert(fs.existsSync(plugin),'未安装 ST-Prompt-Template，无法做 EJS 插件联调');
      execFileSync(process.execPath,['tests/host-fixture.mjs'],
        {cwd:temp,stdio:'inherit',env:{...process.env,HEMINI_EJS_TEST:'1'}});
    } else console.log('未找到 ST-Prompt-Template，跳过 EJS 插件联调，仅测试模板原文。');
  }
  if (flags.includes('--upgrade') || flags.includes('--all')) {
    const test = path.join(temp,'tests/host-check.mjs'), src = fs.readFileSync(test,'utf8');
    const split = "  // @host-scenarios";
    assert.equal(src.split(split).length,2);
    const prefix = src.slice(0,src.indexOf(split))
      .replaceAll('Hemini-Test','Hemini-1.0.1')
      .replace("const preset = read(path.join(root, 'dist/Hemini-' + ver + '.json'));", `
const preset = read(path.join(root, 'previous.json')),seen=[];
preset.temperature=0.77;
for(const group of preset.prompt_order) for(const item of group.order)
  if(['hemini_r18_base','hemini_r18_gear_2_conquest','hemini_r18_gear_3_wild','hemini_r18_bdsm'].includes(item.identifier))item.enabled=true;
preset.function_calling=false;
for(const r of preset.extensions.regex_scripts) if(r.id.endsWith('01a5b7d2e004'))r.disabled=false;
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
    if(d.tools?.some(t=>t.function?.name==='hemini_reply'))return sendTool(route,d,'风吹进了屋子。','normal');`);
    for (const file of ['upgrade-host.mjs','host-cases.mjs']) fs.copyFileSync(local('tests',file),path.join(temp,'tests',file));
    const fixtureSource = `import {testUpgrade} from './upgrade-host.mjs';
import {sendTool} from './host-cases.mjs';
` + prefix + `
  await testUpgrade({page,data,root,seen,calls,generate,ver});
} finally {await browser.close()}
`;
    // HEMINI_UPGRADE_ONLY=1.1.5 可以只测一个版本
    for (const [from,expected] of [[version.previous.version, version.previous.sha256],
      ['1.2.14','ab1bbe3bdfe6c57b5de19dd02a8c5f194a44c44622944fc7bc5eb2d608406fea'],
      ['1.2.13','9276558b567defe3bff9b56e9ce74af7c5eb92a6c52ebd55fb1d09a95113b716'],
      ['1.0.1','416aea45f515656cbffcb9505ef1448b6b449247ff6529069d800dddad13ac41'],
      ['1.1.0','a763ecb8691e08c232e438fd1296c63ee9d9fe886dfb74491ba439eac25e672a'],
      ['1.1.1','e928627b4783b2c2a4b0130b1f6c84c272efcffbb3cedce24f92226b6d7e120f'],
      ['1.1.2','959fbc0ed59f8b11d759c8559dc62777608ead96971a83e5ec933873ddfd9453'],
      ['1.1.3','469262c4087f7a7d632f3eb169e85bee3027b5f1c585ec242bd4234f83f67ff6'],
      ['1.1.4','498876df3596efbcaf32d572af04144cc81dfdacef18f5c3d6db9eefa5aed213'],
      ['1.2.10','374d35de7e7a22b146428ae33c129004173d756ed48ac3c143f9f2fe20a2e9cb'],
      ['1.2.7','e15cfc0e83240dc34e54426d59e999da82260f712849392cef7c6d4fd7474474'],
      ['1.2.6','a7bf75dfd3bc4f020bb4ec69b1d552d1b91cc787d7b85cbf016f155f96e25c5d'],
      ['1.2.5','d5f8ab6050c9c7a17d317f6d01f787f992d56b35d752175bcee98e91ffa1adcd'],
      ['1.1.5','2e7bf1601b349b38595030956a9b885f6b63e92ba77507b05b2be746d88673cd']]) {
      if (process.env.HEMINI_UPGRADE_ONLY && process.env.HEMINI_UPGRADE_ONLY !== from) continue;
      // 用真实旧版本名启动，防止 1.2.5 误把测试文件当成 1.0.1 先改一次名。
      fs.writeFileSync(test,fixtureSource.replaceAll('Hemini-1.0.1','Hemini-'+from));
      fs.writeFileSync(path.join(temp,'tests/upgrade-host.mjs'),read('tests/upgrade-host.mjs').replaceAll('Hemini-1.0.1','Hemini-'+from));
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
    const split = "  // @host-scenarios";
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
  const compare = flags.includes('--compare');
  const pairedText=[];
  if (compare) {
    // 请求基准仍是发布的 1.1.2。先校验本版完整提示词，再只对照已审核的七个原厂系统条目。
    const {matchesApprovedPrompts}=await import('../../tests/prompt-baseline.mjs');
    const next=JSON.parse(preset), prior=JSON.parse(previousFile('1.1.2'));
    assert(matchesApprovedPrompts(next));
    const text=p=>p.content.replaceAll('{{user}}','小舟').trim();
    for(const id of ['main','craft_character_stance_speech','hemini_word_count_2000','craft_anti_cliche_kinematics',
      'style_1_bright_shuangwen','hemini_slate_cot','addon_mvu_force']) {
      const old=prior.prompts.find(p=>p.identifier===id), current=next.prompts.find(p=>p.identifier===id);
      assert.equal(old.role,'system');assert.equal(current.role,'system');
      pairedText.push([text(current),text(old)]);
    }
    assert.notEqual(process.env.HEMINI_TEST_ARCHIVE, '1', '单独运行档案联动用例，保持基准输入一致');
    process.env.HEMINI_TEST_TIMEOUT = '1';
  }
  if (compare || flags.includes('--cross') || flags.includes('--state') || flags.includes('--layers') || flags.includes('--session') || flags.includes('--pairs') || flags.includes('--words') || flags.includes('--channel') || flags.includes('--forms') || flags.includes('--all')) {
    // 复用项目原有的临时酒馆、脚本注入、请求拦截和事件初始化。只替换用例与合成回包。
    const test = path.join(temp,'tests/host-check.mjs');
    const src = fs.readFileSync(test,'utf8');
    const split = "  // @host-scenarios";
    const wire = '    calls.push(d);';
    for (const mark of [split,wire]) assert.equal(src.split(mark).length,2,'需复核宿主测试接入点');
    const extension = read('tests/host-cases.mjs');
    const prelude = src.slice(0,src.indexOf(split)).replace(wire, () => wire + '\n' +
      "    if (d.tools?.some(t => t.function?.name === 'hemini_reply') && scenario !== 'plain') " +
      "return sendTool(route, d, d.type === 'swipe' && candidate !== null ? candidate : reply, scenario);");
    fs.writeFileSync(path.join(temp,'tests/host-cases.mjs'),extension);
    for (const file of ['form-history.mjs','form-host.mjs','word-host.mjs','pair-host.mjs','layers-host.mjs','state-host.mjs'])
      fs.copyFileSync(local('tests', file),path.join(temp,'tests',file));
    for (const [flag,fn] of [['--cross','testCross'],['--state','testState'],['--layers','testLayers'],['--session','testSession'],['--forms','testForms'],['--channel','testChannel'],['--words','testWords'],['--pairs','testPairs']]) {
      if (['--words','--pairs','--session','--layers','--state','--cross'].includes(flag) && compare) continue;
      if (!compare && !flags.includes(flag) && !flags.includes('--all')) continue;
      // 用发布包生成的固定指纹核对完整合成请求。仅测试时检查，不记录正文，也不进入玩家的生成路径。
      const expected = compare ? JSON.parse(read('tests/requests-1.1.2.json'))[fn] : null;
      const guard = compare ? [
        // 旧请求第 4 条会重新带上整页开场。只还原已核对的固定合成表单，其余字段仍按原指纹验证。
        "  const {opening:fullForm}=await import('./form-history.mjs');",
        "  const compactForm=fullForm.replace(/<(style|script)>[\\s\\S]*?<\\/\\1>/g,'');",
        "  const { createHash } = await import('node:crypto');",
        "  const revisions=new Map(" + JSON.stringify(pairedText) + ");",
        "  const hashes=calls.map((raw,i)=>{",
        "    const d=structuredClone(raw);",
        fn==='testForms' ? "    if(i===3){ const pages=d.messages.filter(m=>m.role==='assistant'&&m.content===compactForm);assert.equal(pages.length,1);pages[0].content=fullForm; }" : "",
        // 加深扫描仅在这两轮多命中同一条合成世界书。先核对角色、次数、内容，再以旧深度比较其余字段。
        fn==='testChannel' ? "    if(i===20||i===21){ const hit=d.messages.filter(m=>m.content==='展柜边放着一只浅色沙漏。');assert.deepEqual(hit,[{role:'system',content:'展柜边放着一只浅色沙漏。'}]);d.messages.splice(d.messages.indexOf(hit[0]),1); }" : "",
        // 后台总结改过规则和思考档。先核对只有这两处不同，再还原成旧文字，其余字段仍按原指纹验证。
        fn==='testChannel' ? "    if(d.messages[0]?.content?.startsWith('你是严谨的小说剧情档案员')){ const [head,...extra]=d.messages[0].content.split(/\\n(?=[56]\\. )/);assert.equal(extra.length,2);assert.equal(d.custom_include_body,'reasoning_effort: low');d.messages[0].content=head;d.custom_include_body=''; }" : "",
        "    for(const m of d.messages) if(m.role==='system' && revisions.has(m.content)) m.content=revisions.get(m.content);",
        "    return createHash('sha256').update(JSON.stringify(d)).digest('hex');",
        "  });",
        "  assert.deepEqual(hashes, " + JSON.stringify(expected) + ", '发包与 1.1.2 不一致，请核对差异');",
        "  console.log('" + fn + "', hashes.length, '个请求扣除已核对的文字、表单和扫描深度差异后与基准一致');",
        '',
      ].join('\n') : '';
      fs.writeFileSync(test, "import { sendTool, testChannel } from './host-cases.mjs';\n" +
        "import { testPairs } from './pair-host.mjs';import { testLayers } from './layers-host.mjs';import { testState, testCross } from './state-host.mjs';\nimport { testForms, testSession } from './form-host.mjs';\nimport { testWords } from './word-host.mjs';\nlet scenario = 'normal';\n" +
        prelude + '\n  await ' + fn + '({ page, calls, errors, data, inspect, generate, useHelper, compare: ' + compare + ',\n' +
        '    respond(text, mode = "normal", swipe = null) { reply = text; scenario = mode; candidate = swipe; } });\n' +
        guard + '} finally { await browser.close(); }\n');
      run('tests/host-fixture.mjs');
    }
  }
} finally {
  fs.rmSync(temp,{recursive:true,force:true});
}
