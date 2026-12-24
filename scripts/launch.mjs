#!/usr/bin/env node
/**
 * One-click launcher for the Web ARPG demo.
 *
 *   node scripts/launch.mjs                start (reuse if already running) + open browser
 *   node scripts/launch.mjs --no-browser   start/reuse without opening a browser (CI/headless)
 *   node scripts/launch.mjs --stop         stop the background instance started by this launcher
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runDir = path.join(root, '.run');
const stateFile = path.join(runDir, 'launch-state.json');
const logFile = path.join(runDir, 'launch.log');

const argv = new Set(process.argv.slice(2));
const noBrowser = argv.has('--no-browser') || process.env.KCD_NO_BROWSER === '1';
const doStop = argv.has('--stop');
const DEFAULT_WS_PORT = 8787;
const DEFAULT_UI_PORT = 5173;
const START_TIMEOUT_MS = 45000;

function say(...parts) {
  console.log(...parts);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function ensureRunDir() {
  fs.mkdirSync(runDir, { recursive: true });
}

function readState() {
  try {
    return JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  } catch {
    return null;
  }
}

function writeState(state) {
  ensureRunDir();
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2), 'utf8');
}

function removeState() {
  try {
    fs.unlinkSync(stateFile);
  } catch {
    /* already gone */
  }
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function ensureNodeVersion() {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 18)) {
    say(`当前 Node.js 版本为 ${process.version}。本项目需要 Node.js 22.18+（推荐 Node.js 24）。`);
    say('请从 https://nodejs.org/ 安装 Node.js 24 后重新双击启动。');
    return false;
  }
  return true;
}

function depsInstalled() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const names = new Set([
      ...Object.keys(pkg.dependencies ?? {}),
      'vite',
      'vite-plugin-singlefile',
    ]);
    for (const name of names) {
      if (!fs.existsSync(path.join(root, 'node_modules', name, 'package.json'))) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function ensureDeps() {
  if (depsInstalled()) return true;
  say('首次启动：正在安装依赖（npm install），请稍候…');
  const res = spawnSync('npm', ['install'], {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    windowsHide: true,
  });
  if (res.status !== 0) {
    say('依赖安装失败。请检查网络或 npm 配置后重试，也可以在终端手动运行 npm install。');
    return false;
  }
  return true;
}

async function fetchText(url, timeoutMs = 1500) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      resolve(value);
    };
    try {
      const req = http.get(url, { headers: { connection: 'close' }, timeout: timeoutMs }, (res) => {
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          finish(null);
          return;
        }
        const chunks = [];
        let size = 0;
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size > 2_000_000) {
            req.destroy();
            finish(null);
          } else {
            chunks.push(chunk);
          }
        });
        res.on('end', () => finish(Buffer.concat(chunks).toString('utf8')));
        res.on('error', () => finish(null));
      });
      req.on('timeout', () => {
        req.destroy();
        finish(null);
      });
      req.on('error', () => finish(null));
    } catch {
      finish(null);
    }
  });
}

async function wsHealthy(wsPort) {
  if (!Number.isInteger(wsPort) || wsPort <= 0) return false;
  const text = await fetchText(`http://127.0.0.1:${wsPort}/health`, 900);
  if (!text) return false;
  try {
    const data = JSON.parse(text);
    return data && data.ok === true && typeof data.rooms === 'number';
  } catch {
    return false;
  }
}

async function uiLooksLikeGame(uiPort) {
  if (!Number.isInteger(uiPort) || uiPort <= 0) return false;
  const html = await fetchText(`http://127.0.0.1:${uiPort}/`, 1200);
  return !!html && (html.includes('织境边陲') || html.includes('id="view"'));
}

async function servicePairReady(uiPort, wsPort) {
  const [wsOk, uiOk] = await Promise.all([wsHealthy(wsPort), uiLooksLikeGame(uiPort)]);
  return wsOk && uiOk;
}

async function findExisting() {
  const state = readState();
  const candidates = [];
  if (state && Number.isInteger(state.uiPort) && Number.isInteger(state.wsPort)) {
    candidates.push({ uiPort: state.uiPort, wsPort: state.wsPort, pid: state.pid, source: 'launcher' });
  }
  // Production `npm run serve`: UI and WS share port 8787.
  candidates.push({ uiPort: DEFAULT_WS_PORT, wsPort: DEFAULT_WS_PORT, pid: null, source: 'serve' });
  // Dev `npm start`: Vite 5173 + WS 8787.
  candidates.push({ uiPort: DEFAULT_UI_PORT, wsPort: DEFAULT_WS_PORT, pid: null, source: 'dev' });
  const seen = new Set();
  for (const c of candidates) {
    const key = `${c.uiPort}:${c.wsPort}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (await servicePairReady(c.uiPort, c.wsPort)) return c;
  }
  return null;
}

function canListen(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, '127.0.0.1');
  });
}

function ephemeralPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function pickPort(preferred, busy) {
  if (!busy.has(preferred) && (await canListen(preferred))) return preferred;
  for (let i = 0; i < 20; i++) {
    const port = await ephemeralPort();
    if (port > 0 && !busy.has(port)) return port;
  }
  throw new Error('无法分配空闲端口');
}

function openBrowser(url) {
  if (noBrowser) return;
  try {
    let cmd;
    let args;
    if (process.platform === 'win32') {
      cmd = 'cmd.exe';
      args = ['/c', 'start', '', url];
    } else if (process.platform === 'darwin') {
      cmd = 'open';
      args = [url];
    } else {
      cmd = 'xdg-open';
      args = [url];
    }
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    /* browser launch is best-effort; the URL is printed below */
  }
}

function killTree(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return;
  if (process.platform === 'win32') {
    if (isProcessAlive(pid)) {
      spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    }
  } else {
    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        /* already gone */
      }
    }
  }
}

async function stopExisting() {
  const state = readState();
  if (!state || !Number.isInteger(Number(state.pid))) {
    say('没有找到由一键启动器启动的游戏进程。');
    say('如果你是用 npm start 在前台启动的，请回到那个终端按 Ctrl+C 停止。');
    return 0;
  }
  const pid = Number(state.pid);
  const wasAlive = isProcessAlive(pid);
  say(`正在停止背景服务（PID ${pid}）…`);
  killTree(pid);
  if (process.platform !== 'win32' && wasAlive) {
    await sleep(350);
    if (isProcessAlive(pid)) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          /* ignore */
        }
      }
    }
  }
  const wsPort = Number(state.wsPort);
  const deadline = Date.now() + 4000;
  let stillUp = true;
  while (Date.now() < deadline) {
    stillUp = Number.isInteger(wsPort) && wsPort > 0 ? await wsHealthy(wsPort) : false;
    if (!stillUp) break;
    await sleep(150);
  }
  removeState();
  if (stillUp) {
    say('已发送停止信号，但服务端口仍可访问；稍候片刻，或手动结束 node 进程。');
    return 0;
  }
  say('游戏已停止。');
  return 0;
}

async function start() {
  if (!ensureNodeVersion()) return 1;
  const existing = await findExisting();
  if (existing) {
    const url = `http://127.0.0.1:${existing.uiPort}/`;
    const editor = `http://127.0.0.1:${existing.uiPort}/editor.html`;
    say('游戏已经在运行，直接为你打开页面。');
    say(`游戏：${url}`);
    say(`编辑器：${editor}`);
    openBrowser(url);
    return 0;
  }
  removeState();
  if (!ensureDeps()) return 1;

  ensureRunDir();
  let wsPort;
  let uiPort;
  try {
    wsPort = await pickPort(DEFAULT_WS_PORT, new Set());
    uiPort = await pickPort(DEFAULT_UI_PORT, new Set([wsPort]));
  } catch (err) {
    say(`启动失败：${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }

  const logFd = fs.openSync(logFile, 'w');
  say('正在后台启动游戏服务与在线决斗服务器…');
  const quitToken = randomBytes(24).toString('hex');
  const child = spawn(process.execPath, ['server/dev.ts'], {
    cwd: root,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', logFd, logFd],
    env: {
      ...process.env,
      PORT: String(wsPort),
      UI_PORT: String(uiPort),
      LAUNCHER: '1',
      KCD_LAUNCH_TOKEN: quitToken,
    },
  });
  let exited = false;
  let exitCode = null;
  child.on('exit', (code) => {
    exited = true;
    exitCode = code;
  });
  child.on('error', () => {
    exited = true;
    exitCode = -1;
  });
  child.unref();
  fs.closeSync(logFd);

  const url = `http://127.0.0.1:${uiPort}/`;
  const editor = `http://127.0.0.1:${uiPort}/editor.html`;
  writeState({
    pid: child.pid,
    uiPort,
    wsPort,
    url,
    editorUrl: editor,
    startedAt: new Date().toISOString(),
  });

  const deadline = Date.now() + START_TIMEOUT_MS;
  let ready = false;
  while (Date.now() < deadline) {
    if (exited) break;
    if (await servicePairReady(uiPort, wsPort)) {
      ready = true;
      break;
    }
    await sleep(250);
  }

  if (!ready) {
    say('启动失败：服务没有在预期时间内就绪。');
    if (child.pid) killTree(child.pid);
    try {
      const log = fs.readFileSync(logFile, 'utf8');
      const tail = log.trim().split(/\r?\n/).slice(-18).join('\n');
      if (tail) {
        say('--- 最近启动日志 ---');
        say(tail);
      }
    } catch {
      /* ignore */
    }
    removeState();
    if (exited) say(`服务进程提前退出（exit code ${exitCode ?? 'unknown'}）。`);
    return 1;
  }

  say('启动完成！');
  say(`游戏：${url}`);
  say(`编辑器：${editor}`);
  say(`在线服务器：ws://127.0.0.1:${wsPort}/ws（已由 Vite 代理到同源 /ws）`);
  say('游戏内「退出游戏」会保存进度并停止本地服务；也可以双击「停止游戏.bat」，或在终端运行 npm run stop。');
  openBrowser(url);
  return 0;
}

try {
  const code = doStop ? await stopExisting() : await start();
  process.exitCode = code;
} catch (err) {
  console.error('启动器异常：', err);
  process.exitCode = 1;
}
