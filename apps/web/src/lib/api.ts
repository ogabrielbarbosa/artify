import { getSupabaseBrowser } from './supabase-browser'
import { APP_HOME, safeNext } from './safe-next'

/** Erro de uma chamada à api: `code` é o `{ error }` do corpo (ex.: 'conflict', 'invalid_post'). */
export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message?: string) {
    super(message ?? code)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

let actingCompanyId: string | null = null

/** Workspace atuante: vai em `x-company-id` em toda chamada (só o WorkspaceProvider registra, a partir do cookie). */
export function setActingCompany(companyId: string | null): void {
  actingCompanyId = companyId
}

export type ApiInit = RequestInit & {
  json?: unknown
  /** Company desta chamada: vence a atuante; `null` omite o `x-company-id`. */
  companyId?: string | null
}

function send(path: string, init: ApiInit, token: string | undefined, companyId: string | null): Promise<Response> {
  // `companyId` não é opção do fetch: sai do resto.
  const { json, headers: initHeaders, ...rest } = init
  delete (rest as ApiInit).companyId
  const headers = new Headers(initHeaders)
  if (token) headers.set('authorization', `Bearer ${token}`)
  if (companyId) headers.set('x-company-id', companyId)
  let body = rest.body
  if (json !== undefined) {
    headers.set('content-type', 'application/json')
    body = JSON.stringify(json)
  }
  return fetch(`${process.env.NEXT_PUBLIC_API_URL}${path}`, { ...rest, headers, body })
}

function redirectToLogin(): void {
  const next = safeNext(`${window.location.pathname}${window.location.search}`)
  // Fora do React (sem router): recarregar em /login também limpa o estado da sessão vencida.
  // Numa tela de auth (ou com rota inválida) não leva `next`: nada de /login?next=/login.
  const to = next === APP_HOME && window.location.pathname !== APP_HOME ? '/login' : `/login?next=${encodeURIComponent(next)}`
  window.location.assign(to)
}

async function errorFrom(res: Response): Promise<ApiError> {
  const body: unknown = await res.json().catch(() => null)
  const code =
    body && typeof body === 'object' && 'error' in body && typeof body.error === 'string' ? body.error : 'http_error'
  // A api manda `{ error, detail? }`: o `detail` é o texto para a pessoa.
  const message =
    body && typeof body === 'object' && 'detail' in body && typeof body.detail === 'string' ? body.detail : undefined
  return new ApiError(res.status, code, message)
}

/**
 * Chamada autenticada à api (`NEXT_PUBLIC_API_URL`). Em 401 renova a sessão uma vez e repete;
 * se continuar 401, manda para `/login?next=<rota atual>`.
 */
export async function apiFetch<T>(path: string, init: ApiInit = {}): Promise<T> {
  const res = await authed(path, init)
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

/** Como `apiFetch`, mas devolve os bytes (ex.: a prévia JPEG do visual do carrossel). */
export async function apiBlob(path: string, init: ApiInit = {}): Promise<Blob> {
  return (await authed(path, init)).blob()
}

async function authed(path: string, init: ApiInit): Promise<Response> {
  // A company é a da hora da chamada: trocar de workspace durante o await não muda o destino.
  const companyId = init.companyId !== undefined ? init.companyId : actingCompanyId
  const supabase = getSupabaseBrowser()
  const { data } = await supabase.auth.getSession()
  let res = await send(path, init, data.session?.access_token, companyId)

  if (res.status === 401) {
    const refreshed = await supabase.auth.refreshSession()
    const token = refreshed.error ? undefined : refreshed.data.session?.access_token
    if (token) res = await send(path, init, token, companyId)
    if (res.status === 401) {
      const err = await errorFrom(res)
      redirectToLogin()
      throw err
    }
  }

  if (!res.ok) throw await errorFrom(res)
  return res
}
