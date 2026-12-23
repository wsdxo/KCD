import { createServer } from 'vite';
import { startDuelServer } from './server.ts';

const wsPort = Number(process.env.PORT || 8787);
const uiPort = Number(process.env.UI_PORT || 5173);

const duel = startDuelServer(wsPort);
const strictPort = process.env.LAUNCHER === '1';
const vite = await createServer({
  server: { port: uiPort, strictPort },
});
await vite.listen();
vite.printUrls();
console.log(`[dev] Duel server: ws://127.0.0.1:${wsPort}/ws · Game UI: http://127.0.0.1:${uiPort}/ · Editor: http://127.0.0.1:${uiPort}/editor.html`);

const shutdown = async (): Promise<void> => {
  try {
    await vite.close();
  } catch {
    /* ignore */
  }
  duel.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
