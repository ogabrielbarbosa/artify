import { defineConfig } from 'vitest/config'

/** E2E do OAuth: Supabase local, Chromium do Playwright, mcp em :8788 e web em :3000 (sobe se faltar). */
export default defineConfig({
  test: {
    include: ['test/**/*.e2e.test.ts'],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 180_000,
  },
})
