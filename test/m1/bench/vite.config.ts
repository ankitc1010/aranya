import { join } from 'node:path';
import { defineConfig } from 'vite';

// Cross-origin isolation gives performance.now its 5 µs resolution, which a per-tick cost of tens of µs needs.
const isolated = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };

export default defineConfig({
  root: import.meta.dirname,
  base: './',
  publicDir: join(import.meta.dirname, '..', '..', '..', 'public'),
  build: { target: 'es2022', outDir: process.env.BENCH_OUT ?? join(import.meta.dirname, '..', '..', '..', '.cache', 'm1-bench'), emptyOutDir: true },
  preview: { port: 4210, strictPort: true, headers: isolated },
});
