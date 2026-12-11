import { defineConfig } from 'vite';

export default defineConfig({
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  test: { include: ['tests/*.test.js'], environment: 'node', testTimeout: 30000 },
});
