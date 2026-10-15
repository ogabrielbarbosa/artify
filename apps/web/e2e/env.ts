import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseEnv } from 'node:util'

export const WEB_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')
export const ROOT_DIR = join(WEB_DIR, '..', '..')

function readEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {}
  return parseEnv(readFileSync(path, 'utf8')) as Record<string, string>
}

/**
 * Env da stack local: `.env.example` da raiz, sobrescrito por `.env` (se existir) e pelo ambiente.
 * É o mesmo env que o `apps/api` usa em desenvolvimento.
 */
export function rootEnv(): Record<string, string> {
  const fromProcess = Object.fromEntries(
    Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined),
  )
  return { ...readEnvFile(join(ROOT_DIR, '.env.example')), ...readEnvFile(join(ROOT_DIR, '.env')), ...fromProcess }
}

/** URL e anon key do Supabase local para o seed. */
export function supabaseEnv(): { supabaseUrl: string; anonKey: string } {
  const env = rootEnv()
  const supabaseUrl = env.SUPABASE_URL ?? 'http://127.0.0.1:55321'
  const anonKey = env.SUPABASE_ANON_KEY
  if (!anonKey) throw new Error('SUPABASE_ANON_KEY ausente (veja .env.example)')
  return { supabaseUrl, anonKey }
}

/** Sessões salvas pelo global-setup (gitignored). */
export const AUTH_DIR = join(WEB_DIR, 'e2e', '.auth')
export const storageStateFor = (who: 'creator' | 'admin') => join(AUTH_DIR, `${who}.json`)
