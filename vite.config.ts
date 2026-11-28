import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 2500 },
  server: { port: 5200, strictPort: true, host: true },
  preview: { port: 4200, strictPort: true, host: true },
  test: { include: ['test/**/*.test.ts'], testTimeout: 30_000 },
});
