const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]'])

/**
 * O seed apaga usuários e grava com conexão superuser: só no Postgres local. Para qualquer
 * outro host de `DATABASE_URL` (ex.: a nuvem) lança antes de abrir conexão.
 */
export function assertLocalDatabase(url: string): void {
  let host: string | null = null
  try {
    host = new URL(url).hostname
  } catch {
    host = null
  }
  if (host === null || !LOCAL_HOSTS.has(host)) {
    throw new Error(
      `O seed só roda no banco local: DATABASE_URL aponta para "${host ?? 'URL inválida'}" ` +
        '(esperado 127.0.0.1 ou localhost). Ajuste o DATABASE_URL para a stack local.',
    )
  }
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname
  } catch {
    return null
  }
}

/** O cadastro do seed vai pelo GoTrue de `SUPABASE_URL`: só o da stack local (nunca o da nuvem). */
export function assertLocalSupabase(url: string, name = 'SUPABASE_URL'): void {
  const host = hostOf(url)
  if (host === null || !LOCAL_HOSTS.has(host)) {
    throw new Error(
      `O E2E só roda contra o Supabase local: ${name} aponta para "${host ?? 'URL inválida'}" ` +
        '(esperado 127.0.0.1 ou localhost). Use o env da stack local (.env.example).',
    )
  }
}

/**
 * Env efetivo do E2E: nenhuma URL do banco ou do Supabase (que o seed, a api e o web usam) pode
 * apontar para fora da máquina. Chamada na config do Playwright, antes de subir qualquer servidor.
 */
export function assertLocalE2eEnv(env: Record<string, string | undefined>): void {
  if (env.DATABASE_URL) assertLocalDatabase(env.DATABASE_URL)
  else throw new Error('O E2E precisa de DATABASE_URL (stack local); veja o .env.example.')
  for (const name of ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL']) {
    const value = env[name]
    if (value) assertLocalSupabase(value, name)
  }
}
