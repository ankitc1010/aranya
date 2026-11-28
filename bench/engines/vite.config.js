import { defineConfig } from 'vite';
import { resolve } from 'node:path';

const page = process.env.PAGE ?? 'three';

export default defineConfig({
  base: './',
  publicDir: false,
  build: {
    outDir: `dist/${page}`,
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 100000,
    rollupOptions: { input: resolve(import.meta.dirname, `${page}.html`) },
  },
  preview: { port: 4290, strictPort: true, host: '127.0.0.1' },
});
