import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: { include: ['packages/*/test/**/*.test.ts', 'app/electron/**/*.test.ts', 'app/src/**/*.test.ts', 'scratch/**/*.test.ts'] },
});
