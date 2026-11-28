import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: { open: false, host: '127.0.0.1', port: 5173 },
  build: {
    outDir: 'dist',
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 1200,
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.js'],
    coverage: {
      provider: 'v8',
      include: ['src/core/**', 'src/game/**'],
      reporter: ['text', 'html'],
    },
  },
});
