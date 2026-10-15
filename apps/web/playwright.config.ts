import { defineConfig, devices } from '@playwright/test'

/** E2E contra a stack local (Supabase 55321, api 8787, web 3000). Fora do `pnpm test`: rode `pnpm --filter web e2e`. */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  retries: 0,
  use: { baseURL: 'http://localhost:3000', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'pnpm dev',
    url: 'http://localhost:3000/login',
    reuseExistingServer: true,
    timeout: 120_000,
  },
})
