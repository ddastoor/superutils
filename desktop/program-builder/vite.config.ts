import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  root: resolve(__dirname, 'renderer'),
  base: './',
  publicDir: resolve(__dirname, 'renderer/public'),
  resolve: {
    alias: {
      '@su': resolve(__dirname, '../../src'),
    },
  },
  server: {
    fs: {
      allow: [resolve(__dirname, '../..')],
    },
  },
  build: {
    outDir: resolve(__dirname, 'dist-renderer'),
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 8000,
    sourcemap: false,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'renderer/index.html'),
        stage: resolve(__dirname, 'renderer/stage.html'),
      },
    },
  },
  worker: { format: 'es' },
});
