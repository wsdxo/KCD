import { execFileSync } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import type { Plugin } from 'vite';
import { startDuelServer } from './server.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
execFileSync(process.execPath, [path.join(root, 'scripts', 'build-html.mjs')], {
  cwd: root,
  stdio: 'inherit',
});

const wsPort = Number(process.env.PORT || 8787);
const uiPort = Number(process.env.UI_PORT || 5173);
const quitToken = process.env.KCD_LAUNCH_TOKEN ?? '';

const duel = startDuelServer(wsPort);
const strictPort = process.env.LAUNCHER === '1';
let triggerShutdown: () => void = () => {};

const quitPlugin: Plugin = {
  name: 'kcd-local-quit',
  transformIndexHtml(html) {
    if (!quitToken) return html;
    return html.replace('</head>', `    <meta name="kcd-quit-token" content="${quitToken}" />\n  </head>`);
  },
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const pathname = (req.url ?? '').split('?')[0];
      if (pathname !== '/__kcd/quit') return next();
      res.setHeader('content-type', 'application/json; charset=utf-8');
      if (req.method !== 'POST') {
        res.statusCode = 405;
        res.end(JSON.stringify({ ok: false, error: 'method not allowed' }));
        return;
      }
      const remote = req.socket.remoteAddress ?? '';
      const loopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
      const given = req.headers['x-kcd-quit-token'];
      const ok =
        !!quitToken &&
        loopback &&
        typeof given === 'string' &&
        given.length === quitToken.length &&
        timingSafeEqual(Buffer.from(given), Buffer.from(quitToken));
      if (!ok) {
        res.statusCode = 403;
        res.end(JSON.stringify({ ok: false, error: 'forbidden' }));
        return;
      }
      res.statusCode = 200;
      res.end(JSON.stringify({ ok: true }));
      setTimeout(() => triggerShutdown(), 260);
    });
  },
};

const vite = await createServer({
  server: { port: uiPort, strictPort },
  plugins: [quitPlugin],
});
await vite.listen();
vite.printUrls();
console.log(`[dev] Duel server: ws://127.0.0.1:${wsPort}/ws · Game UI: http://127.0.0.1:${uiPort}/ · Editor: http://127.0.0.1:${uiPort}/editor.html`);

let shuttingDown = false;
const shutdown = async (): Promise<void> => {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    await vite.close();
  } catch {
    /* ignore */
  }
  duel.close();
  process.exit(0);
};
triggerShutdown = () => void shutdown();
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
