import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: { globals: true, include: ['shared/src/**/*.test.ts', 'server/src/**/*.test.ts'], environment: 'node' },
});
