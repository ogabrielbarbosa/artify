import { readFileSync } from 'node:fs'

/** Fixture de `fixtures/official/<name>.json`. */
export const officialFixture = (name: string): any =>
  JSON.parse(readFileSync(new URL(`../fixtures/official/${name}.json`, import.meta.url), 'utf8'))

export type RecordedCall = {
  method: string
  url: URL
  headers: Headers
  body: string | null
  bytes: Uint8Array | null
}

type Reply = { status?: number; json?: unknown; headers?: Record<string, string> }

/**
 * `fetch` falso: grava cada chamada e responde com a próxima resposta da fila
 * (ou a de `route`, que casa por método + trecho da URL).
 */
export function fakeFetch(routes: [match: string, reply: Reply | ((call: RecordedCall) => Reply)][]) {
  const calls: RecordedCall[] = []
  const fn = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const method = (init.method ?? 'GET').toUpperCase()
    let body: string | null = null
    let bytes: Uint8Array | null = null
    if (typeof init.body === 'string') body = init.body
    else if (init.body instanceof URLSearchParams) body = init.body.toString()
    else if (init.body instanceof Uint8Array) bytes = init.body
    else if (init.body instanceof ArrayBuffer) bytes = new Uint8Array(init.body)
    else if (init.body && typeof (init.body as ReadableStream).getReader === 'function') {
      bytes = new Uint8Array(await new Response(init.body as ReadableStream).arrayBuffer())
    }
    const call: RecordedCall = { method, url, headers: new Headers(init.headers), body, bytes }
    calls.push(call)
    const key = `${method} ${url.href}`
    const route = routes.find(([m]) => key.includes(m))
    if (!route) throw new Error(`fakeFetch: sem rota para ${key}`)
    const r = typeof route[1] === 'function' ? route[1](call) : route[1]
    const status = r.status ?? 200
    return new Response(r.json === undefined ? null : JSON.stringify(r.json), {
      status,
      headers: { 'content-type': 'application/json', ...r.headers },
    })
  }) as typeof fetch
  return { fetch: fn, calls }
}

/** Corpo form-urlencoded da chamada como objeto. */
export const formOf = (c: RecordedCall) => Object.fromEntries(new URLSearchParams(c.body ?? ''))
