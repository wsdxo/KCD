import { createServer } from 'vite';
import { startDuelServer } from './server.ts';

const wsPort = Number(process.env.PORT || 8787);
const uiPort = Number(process.env.UI_PORT || 5173);

const duel = startDuelServer(wsPort);
const vite = await createServer({
  server: { port: uiPort, strictPort: false },
});
await vite.listen();
vite.printUrls();
console.log(`[dev] Duel server: ws://localhost:${wsPort}/ws · Game UI: http://localhost:${uiPort}/ · Editor: http://localhost:${uiPort}/editor.html`);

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
