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
