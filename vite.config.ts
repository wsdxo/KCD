import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 5000,
    cssCodeSplit: false,
    assetsInlineLimit: 100_000_000,
    rollupOptions: {
      input: 'index.html',
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    watch: {
      ignored: ['**/shots/**', '**/.chrome-profile*/**', '**/dist/**'],
    },
    proxy: {
      '/ws': {
        target: `ws://127.0.0.1:${process.env.PORT || 8787}`,
        ws: true,
        changeOrigin: true,
      },
    },
  },
});
