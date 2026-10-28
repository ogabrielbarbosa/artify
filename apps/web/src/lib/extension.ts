/** Id de extensão do Chrome: 32 letras de `a` a `p`. */
const EXTENSION_ID = /^[a-p]{32}$/

/**
 * Para qual extensão a sessão vai. Só ids da lista `NEXT_PUBLIC_EXTENSION_ID` (separados por vírgula: a da loja e,
 * em dev, a descompactada): um `?ext=` de outra extensão (link de phishing) cai no primeiro da lista, senão
 * qualquer extensão que declarasse esta origem receberia a sessão da pessoa.
 */
export function extensionIdFrom(param: string | null): string | null {
  const allowed = (process.env.NEXT_PUBLIC_EXTENSION_ID ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter((id) => EXTENSION_ID.test(id))
  if (param && allowed.includes(param)) return param
  return allowed[0] ?? null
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
