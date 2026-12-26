// 临时的真实酒馆副本。只复制程序、出厂配置、酒馆助手和用例指定的扩展，不读已有 data 或密钥。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as pause } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const st = process.env.ST_ROOT || path.join(os.homedir(), 'Desktop/SillyTavern');
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hemini-st.'));
const local = name => path.join(folder, name);
const server = createServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const port = server.address().port;
server.close();
const sync = (cwd, args, to) => execFileSync('rsync', ['-a', '--exclude=.git', ...args, to + '/'], { cwd });
let host;
try {
  fs.writeFileSync(local('.hemini-temporary'), 'Isolated test profile');
  sync(st, ['--exclude=/public/scripts/extensions/third-party/*', '--exclude=node_modules/.cache/',
    'src','public','default','server.js','package.json','webpack.config.js','node_modules'], folder);
  const helper = 'public/scripts/extensions/third-party/JS-Slash-Runner';
  const useHelper = fs.existsSync(path.join(st, helper, 'manifest.json'));
  if (useHelper) {
    fs.mkdirSync(local(helper), { recursive: true });
    sync(path.join(st, helper), ['dist','lib','i18n','manifest.json'], local(helper));
  }
  if (process.env.HEMINI_SWITCH_TEST) {
    const plugin = 'public/scripts/extensions/third-party/SPreset';
    fs.mkdirSync(local(plugin), { recursive: true });
    sync(path.join(st, plugin), ['manifest.json','index.js','inject.js','bundled.html'], local(plugin));
  }
  if (process.env.HEMINI_EJS_TEST) {
    const plugin = 'public/scripts/extensions/third-party/ST-Prompt-Template';
    fs.mkdirSync(local(plugin), { recursive: true });
    sync(path.join(st,plugin), ['manifest.json','dist','libs','locales','settings.html'],local(plugin));
  }
  const config = fs.readFileSync(local('default/config.yaml'), 'utf8')
    .replace(/(browserLaunch:[\s\S]*?enabled: )true/, '$1false')
    .replace(/(autoDownload|enableDownloadableTokenizers|autoUpdate|enableServerPluginsAutoUpdate): true/g, '$1: false');
  fs.writeFileSync(local('config.yaml'), process.env.HEMINI_ARCHIVE_TEST==='relay' && process.env.HEMINI_TEST_RESPONSES_PROXY ? config.replace('enableCorsProxy: false','enableCorsProxy: true') : config);
  const out = fs.openSync(local('host.log'), 'w');
  host = spawn(process.execPath, ['server.js','--port',String(port),'--browserLaunchEnabled','false','--dataRoot',local('data')],
    { cwd: folder, stdio: ['ignore', out, out], env: { PATH: process.env.PATH, HOME: folder, TMPDIR: folder, NODE_ENV: 'production' } });
  fs.closeSync(out);
  for (let i = 0; i < 240; ++i) {
    if (host.exitCode !== null) throw Error('临时酒馆未能启动');
    if (fs.readFileSync(local('host.log'), 'utf8').includes('127.0.0.1:' + port)) break;
    if (i === 239) throw Error('临时酒馆启动超时');
    await pause(250);
  }
  const check = spawn(process.execPath, [process.env.HEMINI_WORKSHOP_TEST?'tests/workshop-host.mjs':'tests/host-check.mjs'], { cwd: root, stdio: 'inherit',
    env: { ...process.env, HEMINI_ST_TMP: folder, HEMINI_ST_PORT: String(port), HEMINI_HELPER: useHelper ? '1' : '' } });
  const [status] = await once(check, 'exit');
  process.exitCode = status ?? 1;
} finally {
  if (host && host.exitCode === null) {
    const done = once(host, 'exit');
    host.kill('SIGTERM');
    const stop = setTimeout(() => host.kill('SIGKILL'), 3500);
    await done; clearTimeout(stop);
  }
  fs.rmSync(folder, { recursive: true, force: true });
}
