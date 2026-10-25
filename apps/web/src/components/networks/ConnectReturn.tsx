'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef } from 'react'
import { Skeleton } from '@/components/ui'
import { ApiError, apiFetch } from '@/lib/api'
import { isReturnTo, NONCE_KEY, RETURN_KEY } from '@/lib/queries/networks'

function take(key: string): string | undefined {
  try {
    const v = sessionStorage.getItem(key) ?? undefined
    sessionStorage.removeItem(key)
    return v
  } catch {
    return undefined
  }
}

const withResult = (path: string, rede: string, motivo?: string) => {
  const u = new URL(path, 'http://x')
  u.searchParams.set('rede', rede)
  u.searchParams.set('resultado', motivo ? 'erro' : 'ok')
  if (motivo) u.searchParams.set('motivo', motivo)
  return `${u.pathname}${u.search}`
}

/**
 * Volta da rede (`/conexoes/retorno?rede&code&state`): conclui a conexão
 * com o JWT da pessoa e o nonce que esta aba guardou, e segue para o caminho
 * de volta. Quem chega aqui sem ter começado o fluxo (link de outra pessoa) não
 * tem o nonce e a api recusa.
 */
export function ConnectReturn() {
  const params = useSearchParams()
  const router = useRouter()
  const ran = useRef(false)

  useEffect(() => {
    if (ran.current) return
    ran.current = true
    const rede = params.get('rede') ?? ''
    const code = params.get('code')
    const state = params.get('state') ?? ''
    const nonce = take(NONCE_KEY)
    const started = take(RETURN_KEY) ?? null
    const back = isReturnTo(started) ? started : '/conexoes'
    // Tira code/state da barra de endereço antes de qualquer requisição (histórico, Referer, extensões).
    window.history.replaceState(window.history.state, '', window.location.pathname)
    if (rede !== 'instagram' && rede !== 'linkedin') return router.replace('/conexoes')
    if (!code) return router.replace(withResult(back, rede, params.get('error') ? 'access_denied' : 'state_invalid'))
    apiFetch<{ returnTo: string }>(`/v1/connections/${rede}/complete`, { method: 'POST', json: { code, state, nonce } })
      .then((r) => router.replace(withResult(r.returnTo, rede)))
      .catch((err) => router.replace(withResult(back, rede, err instanceof ApiError ? err.code : 'internal')))
  }, [params, router])

  return (
    <div className="flex flex-col gap-3 px-4 pt-8 md:px-10">
      <p className="text-body text-text-secondary">Concluindo a conexão…</p>
      <Skeleton className="h-24 w-full" />
    </div>
  )
}
