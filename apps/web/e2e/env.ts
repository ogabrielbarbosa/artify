import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'
import { assertLocalE2eEnv } from './local-db'

export const WEB_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')
export const ROOT_DIR = join(WEB_DIR, '..', '..')

function readEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {}
  return parseEnv(readFileSync(path, 'utf8')) as Record<string, string>
}

/**
 * Env do E2E: `.env.example` da raiz (a stack local), sobrescrito só pelo ambiente do processo.
 * O `.env` da raiz NÃO entra: ele aponta para a nuvem, e o E2E apaga e cria usuários. A config do
 * Playwright e o seed recusam qualquer URL que não seja local (`assertLocalE2eEnv`).
 */
export function rootEnv(): Record<string, string> {
  const fromProcess = Object.fromEntries(
    Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined),
  )
  return { ...readEnvFile(join(ROOT_DIR, '.env.example')), ...fromProcess }
}

/** URL e anon key do Supabase local para o seed. */
export function supabaseEnv(): { supabaseUrl: string; anonKey: string } {
  const env = rootEnv()
  assertLocalE2eEnv(env)
  const supabaseUrl = env.SUPABASE_URL ?? 'http://127.0.0.1:55321'
  const anonKey = env.SUPABASE_ANON_KEY
  if (!anonKey) throw new Error('SUPABASE_ANON_KEY ausente (veja .env.example)')
  return { supabaseUrl, anonKey }
}

/** Sessões salvas pelo global-setup (gitignored). */
export const AUTH_DIR = join(WEB_DIR, 'e2e', '.auth')
export const storageStateFor = (who: 'creator' | 'admin') => join(AUTH_DIR, `${who}.json`)
