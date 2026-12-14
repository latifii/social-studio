import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/**/*.test.ts', 'studio/**/*.test.ts'],
    environment: 'node',
  },
});
