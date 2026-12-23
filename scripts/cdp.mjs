// Minimal Chrome DevTools Protocol harness used by the smoke tests.
// Usage: import { launchGame } from './cdp.mjs';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';

const CHROME =
  process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForJson(port, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((x) => x.type === 'page' && x.webSocketDebuggerUrl);
        if (page) return page;
      }
    } catch {
      /* retry */
    }
    await sleep(150);
  }
  throw new Error('Chrome DevTools endpoint did not come up');
}

export async function launchGame(url, opts = {}) {
  const width = opts.width ?? 1280;
  const height = opts.height ?? 720;
  const port = opts.port ?? 9400 + Math.floor(Math.random() * 400);
  const profile = path.join(os.tmpdir(), `kcd-cdp-${Date.now()}-${Math.floor(Math.random() * 1e6)}`);
  const args = [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu-sandbox',
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`,
    '--hide-scrollbars',
    '--mute-audio',
    '--autoplay-policy=no-user-gesture-required',
    'about:blank',
  ];
  const proc = spawn(CHROME, args, { stdio: 'ignore', windowsHide: true });
  const page = await waitForJson(port);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  let nextId = 1;
  const pending = new Map();
  const logs = [];
  const errors = [];
  ws.on('message', (data) => {
    let msg;
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else resolve(msg.result);
      return;
    }
    if (msg.method === 'Runtime.consoleAPICalled') {
      const text = msg.params.args.map((a) => a.value ?? a.description ?? '').join(' ');
      logs.push(`[${msg.params.type}] ${text}`);
      if (msg.params.type === 'error') errors.push(text);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      const text = d.exception?.description || d.text || 'exception';
      errors.push(text);
    } else if (msg.method === 'Log.entryAdded') {
      const e = msg.params.entry;
      logs.push(`[log:${e.level}] ${e.text}`);
      if (e.level === 'error') errors.push(e.text);
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send('Page.navigate', { url });

  const evalJS = async (expression, awaitPromise = false) => {
    const res = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    }
    return res.result?.value;
  };

  const waitFor = async (expression, timeoutMs = 20000, label = expression) => {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      try {
        const v = await evalJS(expression);
        if (v) return v;
      } catch {
        /* page might still be navigating */
      }
      await sleep(120);
    }
    throw new Error(`Timeout waiting for: ${label}\nConsole: ${logs.slice(-15).join('\n')}\nErrors: ${errors.join('\n')}`);
  };

  const keyInfo = (code, key) => {
    const map = {
      KeyW: [87, 'w'],
      KeyA: [65, 'a'],
      KeyS: [83, 's'],
      KeyD: [68, 'd'],
      KeyE: [69, 'e'],
      KeyF: [70, 'f'],
      KeyQ: [81, 'q'],
      KeyR: [82, 'r'],
      KeyC: [67, 'c'],
      KeyM: [77, 'm'],
      KeyJ: [74, 'j'],
      Digit1: [49, '1'],
      Digit2: [50, '2'],
      Digit3: [51, '3'],
      Tab: [9, 'Tab'],
      Space: [32, ' '],
      Escape: [27, 'Escape'],
      ShiftLeft: [16, 'Shift'],
      Enter: [13, 'Enter'],
    };
    const [vk, fallbackKey] = map[code] ?? [0, key ?? code];
    return { code, key: key ?? fallbackKey, vk };
  };

  const keyDown = (code, key) => {
    const k = keyInfo(code, key);
    return send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      code: k.code,
      key: k.key,
      windowsVirtualKeyCode: k.vk,
      nativeVirtualKeyCode: k.vk,
    });
  };
  const keyUp = (code, key) => {
    const k = keyInfo(code, key);
    return send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      code: k.code,
      key: k.key,
      windowsVirtualKeyCode: k.vk,
      nativeVirtualKeyCode: k.vk,
    });
  };
  const tap = async (code, key, holdMs = 60) => {
    await keyDown(code, key);
    await sleep(holdMs);
    await keyUp(code, key);
  };

  const mouseMove = (x, y) =>
    send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
  const mouseClick = async (x, y, button = 'left') => {
    await mouseMove(x, y);
    await send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button,
      buttons: button === 'right' ? 2 : 1,
      clickCount: 1,
    });
    await sleep(35);
    await send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button,
      buttons: 0,
      clickCount: 1,
    });
  };
  const centerOf = async (selector) => {
    const rect = await evalJS(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return {x: r.x + r.width/2, y: r.y + r.height/2, w: r.width, h: r.height}; })()`);
    if (!rect) throw new Error(`Element not found: ${selector}`);
    return rect;
  };
  const clickSelector = async (selector, button = 'left') => {
    const p = await centerOf(selector);
    await mouseClick(p.x, p.y, button);
  };
  const clickCanvas = async (fx = 0.5, fy = 0.5, button = 'left') => {
    await mouseClick(Math.round(width * fx), Math.round(height * fy), button);
  };
  const screenshot = async (file) => {
    const res = await send('Page.captureScreenshot', { format: 'png' });
    const dir = path.dirname(file);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, Buffer.from(res.data, 'base64'));
    return file;
  };
  const close = async () => {
    try {
      ws.close();
    } catch {
      /* ignore */
    }
    try {
      proc.kill();
    } catch {
      /* ignore */
    }
    await sleep(120);
    try {
      fs.rmSync(profile, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  };

  return {
    send,
    evalJS,
    waitFor,
    keyDown,
    keyUp,
    tap,
    mouseMove,
    mouseClick,
    centerOf,
    clickSelector,
    clickCanvas,
    screenshot,
    close,
    logs,
    errors,
    sleep,
  };
}
