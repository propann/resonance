import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    setupFiles: ['src/test/browser-storage.setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
  },
});
