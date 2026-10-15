import { mkdirSync } from 'node:fs'
import { chromium, type FullConfig } from '@playwright/test'
import { AUTH_DIR, storageStateFor, supabaseEnv } from './env'
import { closeSeedConnection, seed, type SeedUser } from './seed'

/** Entra pela tela de login e guarda a sessão (cookies do @supabase/ssr) para os specs. */
async function saveSession(baseURL: string, user: SeedUser, path: string) {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ baseURL })
    await page.goto('/login')
    await page.getByLabel('E-mail').fill(user.email)
    await page.getByLabel('Senha', { exact: true }).fill(user.password)
    await page.getByRole('button', { name: 'Entrar' }).click()
    await page.getByRole('heading', { name: 'Dashboard', level: 1 }).waitFor({ timeout: 30_000 })
    await page.context().storageState({ path })
  } finally {
    await browser.close()
  }
}

/** Refaz o seed `e2e` (apagando o anterior e os cadastros `e2e-…` do spec de onboarding) e loga os dois usuários. */
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0]!.use.baseURL!
  mkdirSync(AUTH_DIR, { recursive: true })
  try {
    const { creator, admin } = await seed({ prefix: 'e2e', purgeAll: true, ...supabaseEnv() })
    await saveSession(baseURL, creator, storageStateFor('creator'))
    await saveSession(baseURL, admin, storageStateFor('admin'))
  } finally {
    await closeSeedConnection()
  }
}
