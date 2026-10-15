import { defineConfig } from 'vitest/config'

// O e2e do OAuth (Chromium + web + mcp de pé) fica fora do `pnpm test`: `pnpm --filter @repo/mcp test:e2e`.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    exclude: ['test/**/*.e2e.test.ts', '**/node_modules/**'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
})
