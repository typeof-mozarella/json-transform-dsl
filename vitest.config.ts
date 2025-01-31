import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'html'],
      // property tests keep this high; fail loudly if that changes
      thresholds: {
        lines: 95,
        functions: 95,
        branches: 92,
      },
    },
  },
});
