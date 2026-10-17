import { defineConfig, devices } from '@playwright/test'
import { rootEnv } from './e2e/env'
import { assertLocalE2eEnv } from './e2e/local-db'

/**
 * E2E contra a stack local: o Supabase (55321/55322) já tem de estar de pé e os pacotes
 * construídos (`pnpm build`). Sobe o `api` (8787, sem workers: nada de Apify/Gemini) e o
 * `web` (3000), sempre novos (a porta ocupada faz o teste falhar). Env: `.env.example` + ambiente do
 * processo, nunca o `.env` da raiz. O global-setup refaz o seed.
 * Fora do `pnpm test`: rode `pnpm --filter web e2e`.
 */
const env = rootEnv()
// Antes de subir api/web ou de qualquer seed: nada de nuvem (o env vem do .env.example, não do .env da raiz).
assertLocalE2eEnv({ ...env, NEXT_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL })
// E2E_API_PORT: outra porta quando a 8787 está ocupada por uma api de desenvolvimento (que aponta para a nuvem).
const apiPort = process.env.E2E_API_PORT ?? '8787'
const apiEnv = { ...env, ENABLE_WORKERS: 'false', PORT: apiPort }
const webEnv = {
  NEXT_PUBLIC_SUPABASE_URL: env.NEXT_PUBLIC_SUPABASE_URL ?? env.SUPABASE_URL ?? 'http://127.0.0.1:55321',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? env.SUPABASE_ANON_KEY ?? '',
  NEXT_PUBLIC_API_URL: env.NEXT_PUBLIC_API_URL ?? `http://localhost:${apiPort}`,
  // O e2e roda na 3000 (Supabase local); o `pnpm dev` do dia a dia usa 3100.
  WEB_PORT: '3000',
}
// Nunca reaproveita um servidor que já esteja de pé: a 8787/3000 pode ser a api/web de desenvolvimento apontando para a nuvem.
const reuseExistingServer = false

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  forbidOnly: Boolean(process.env.CI),
  globalSetup: './e2e/global-setup.ts',
  use: { baseURL: 'http://localhost:3000', trace: 'retain-on-failure', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: [
    {
      // Um processo só (sem pnpm/tsx cli no meio), para o SIGTERM chegar ao servidor e ele fechar limpo.
      command: 'node --import tsx src/server.ts',
      cwd: '../api',
      url: `http://localhost:${apiPort}/v1/health`,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
      env: apiEnv,
      reuseExistingServer,
      timeout: 60_000,
    },
    {
      command: 'pnpm dev',
      url: 'http://localhost:3000/login',
      env: webEnv,
      reuseExistingServer,
      timeout: 120_000,
    },
  ],
})
