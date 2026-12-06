import { defineConfig } from 'vitest/config';

// Keep this config import-free: node: imports here break Vite 8's rolldown config bundler
// (it fails silently, leaving the runner without a config so every describe() throws).
export default defineConfig({
  resolve: {
    alias: {
      '@': import.meta.dirname, // mirror tsconfig "@/*" -> "./*"
      'server-only': import.meta.dirname + '/test/stubs/server-only.ts',
    },
  },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
