/** Id de extensão do Chrome: 32 letras de `a` a `p`. */
const EXTENSION_ID = /^[a-p]{32}$/

/** Id vindo de `?ext=` (a extensão abre a página com o próprio id); inválido ou ausente cai no `NEXT_PUBLIC_EXTENSION_ID`. */
export function extensionIdFrom(param: string | null): string | null {
  if (param && EXTENSION_ID.test(param)) return param
  const fallback = process.env.NEXT_PUBLIC_EXTENSION_ID
  return fallback && EXTENSION_ID.test(fallback) ? fallback : null
}

/** Mensagem que entrega à extensão o magic link de uso único e a company da conexão. */
export type ConnectMessage = { type: 'autor:connect'; tokenHash: string; companyId: string }

type ChromeRuntime = {
  sendMessage: (id: string, msg: unknown, cb: (res: unknown) => void) => void
  lastError?: { message?: string }
}

/**
 * Manda a mensagem à extensão pelo `externally_connectable`. Sem `chrome.runtime` (outro navegador, extensão
 * não instalada) ou com `lastError` (id sem extensão), `not_installed`.
 */
export function sendToExtension(id: string, msg: ConnectMessage): Promise<{ ok: boolean; error?: string }> {
  const runtime = (globalThis as { chrome?: { runtime?: ChromeRuntime } }).chrome?.runtime
  if (!runtime?.sendMessage) return Promise.resolve({ ok: false, error: 'not_installed' })
  return new Promise((resolve) => {
    try {
      runtime.sendMessage(id, msg, (res) => {
        if (runtime.lastError) return resolve({ ok: false, error: 'not_installed' })
        const r = res as { ok?: unknown; error?: unknown } | undefined
        resolve(r?.ok === true ? { ok: true } : { ok: false, error: typeof r?.error === 'string' ? r.error : 'failed' })
      })
    } catch {
      resolve({ ok: false, error: 'not_installed' })
    }
  })
}
