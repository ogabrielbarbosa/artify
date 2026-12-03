import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP, type LookupFunction } from 'node:net'
import { Agent, fetch as undiciFetch } from 'undici'
import { extractHtml } from './html.js'

/** Teto do arquivo da base de conhecimento (o mesmo do bucket `knowledge-files`). */
export const DOCUMENT_MAX_BYTES = 50 * 1024 * 1024
export const DOCUMENT_TIMEOUT_MS = 60_000
export const DOCUMENT_MAX_REDIRECTS = 5

export type DocumentErrorCode =
  | 'login_required'
  | 'not_found'
  | 'too_large'
  | 'unsupported_type'
  | 'download_failed'
  | 'blocked_url'

/** Falha definitiva do download: o worker grava o `code` no item e não tenta de novo. */
export class DocumentError extends Error {
  constructor(
    readonly code: DocumentErrorCode,
    message?: string,
  ) {
    super(message ?? code)
    this.name = 'DocumentError'
  }
}

export type DownloadedDocument = {
  kind: 'pdf' | 'html'
  bytes: Uint8Array
  mime: 'application/pdf' | 'text/html'
  finalUrl: string
}

export type DownloadOptions = {
  maxBytes?: number
  timeoutMs?: number
  fetch?: typeof fetch
  /** Resolve o host em IPs (padrão: DNS do sistema, todos os endereços). */
  lookup?: (host: string) => Promise<string[]>
  /**
   * Resolução usada na conexão de verdade (padrão: a mesma do `lookup`). Só sem `fetch` injetado: a
   * conexão recusa IP interno de novo, contra DNS rebinding (o host muda de IP entre a checagem e o fetch).
   */
  connectLookup?: (host: string) => Promise<string[]>
}

/** Agent do undici cuja resolução na hora de conectar só aceita IP público. */
function publicAgent(resolve: (host: string) => Promise<string[]>): Agent {
  const lookup = ((hostname: string, options: { all?: boolean }, cb: (...args: unknown[]) => void) => {
    resolve(hostname).then(
      (ips) => {
        if (ips.length === 0 || ips.some(isPrivateAddress)) return cb(new DocumentError('blocked_url'))
        if (options.all) return cb(null, ips.map((address) => ({ address, family: isIP(address) })))
        return cb(null, ips[0], isIP(ips[0]!))
      },
      (err: Error) => cb(err),
    )
  }) as unknown as LookupFunction
  return new Agent({ connect: { lookup } })
}

const blockedCause = (err: unknown): DocumentError | null => {
  for (let e: unknown = err; e && typeof e === 'object'; e = (e as { cause?: unknown }).cause) {
    if (e instanceof DocumentError) return e
  }
  return null
}

function ipv4Private(ip: string): boolean {
  const [a, b, c] = ip.split('.').map(Number) as [number, number, number]
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  )
}

/** Os 16 bytes de um IPv6 (aceita `::` e o IPv4 pontuado no fim); inválido → null. */
function ipv6Bytes(ip: string): number[] | null {
  let s = ip.toLowerCase()
  const dotted = s.match(/(\d+\.\d+\.\d+\.\d+)$/)
  if (dotted) {
    const [a, b, c, d] = dotted[1]!.split('.').map(Number) as [number, number, number, number]
    s = s.slice(0, -dotted[1]!.length) + `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }
  const halves = s.split('::')
  if (halves.length > 2) return null
  const part = (h: string) => (h ? h.split(':') : [])
  const head = part(halves[0]!)
  const tail = halves.length === 2 ? part(halves[1]!) : []
  const fill = 8 - head.length - tail.length
  if (halves.length === 1 ? fill !== 0 : fill < 0) return null
  const groups = [...head, ...Array(fill).fill('0'), ...tail]
  const bytes: number[] = []
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null
    const n = parseInt(g, 16)
    bytes.push(n >> 8, n & 0xff)
  }
  return bytes
}

const v4 = (b: number[], at: number) => b.slice(at, at + 4).join('.')
const zeros = (b: number[], from: number, to: number) => b.slice(from, to).every((x) => x === 0)

/**
 * Loopback, rede privada, link-local, CGNAT, multicast e reservados; no IPv6, também o IPv4 embutido
 * (mapeado `::ffff:0:0/96`, compatível `::/96`, NAT64 `64:ff9b::/96`, 6to4 `2002::/16`) em qualquer forma
 * (pontuada ou hexadecimal, que é a que o parser de URL produz).
 */
export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip)
  if (v === 4) return ipv4Private(ip)
  if (v !== 6) return true
  const b = ipv6Bytes(ip)
  if (!b) return true
  if (zeros(b, 0, 16)) return true // ::
  if (zeros(b, 0, 15) && b[15] === 1) return true // ::1
  if (zeros(b, 0, 10) && b[10] === 0xff && b[11] === 0xff) return ipv4Private(v4(b, 12)) // ::ffff:a.b.c.d
  if (zeros(b, 0, 8) && b[8] === 0xff && b[9] === 0xff && zeros(b, 10, 12)) return ipv4Private(v4(b, 12)) // ::ffff:0:a.b.c.d
  if (zeros(b, 0, 12)) return ipv4Private(v4(b, 12)) // ::a.b.c.d (compatível)
  if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && zeros(b, 4, 12)) return ipv4Private(v4(b, 12)) // NAT64
  if (b[0] === 0x20 && b[1] === 0x02) return ipv4Private(v4(b, 2)) // 6to4
  if ((b[0]! & 0xfe) === 0xfc) return true // fc00::/7 (ULA)
  if (b[0] === 0xfe && (b[1]! & 0xc0) === 0x80) return true // fe80::/10 (link-local)
  if (b[0] === 0xfe && (b[1]! & 0xc0) === 0xc0) return true // fec0::/10 (site-local)
  if (b[0] === 0xff) return true // multicast
  return false
}

const defaultLookup = async (host: string) => (await dnsLookup(host, { all: true })).map((r) => r.address)

async function assertPublic(url: URL, lookup: (host: string) => Promise<string[]>): Promise<void> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new DocumentError('blocked_url', 'só http e https')
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost')) throw new DocumentError('blocked_url')
  const ips = isIP(host) ? [host] : await lookup(host).catch(() => {
    throw new DocumentError('download_failed', `não resolveu ${host}`)
  })
  if (ips.length === 0 || ips.some(isPrivateAddress)) throw new DocumentError('blocked_url')
}

async function readCapped(res: Response, max: number): Promise<Uint8Array> {
  const declared = Number(res.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > max) {
    await res.body?.cancel()
    throw new DocumentError('too_large')
  }
  if (!res.body) return new Uint8Array()
  const reader = res.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      await reader.cancel()
      throw new DocumentError('too_large')
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.byteLength
  }
  return out
}

const startsWith = (bytes: Uint8Array, text: string) =>
  new TextDecoder().decode(bytes.subarray(0, 1024)).trimStart().toLowerCase().startsWith(text)

export type FetchPublicOptions = {
  maxBytes: number
  timeoutMs?: number
  fetch?: typeof fetch
  lookup?: (host: string) => Promise<string[]>
  connectLookup?: (host: string) => Promise<string[]>
  accept?: string
}

/**
 * Busca a URL só em host público: cada salto (até 5 redirects) passa por `assertPublic`, a conexão
 * recusa IP interno de novo (DNS rebinding) e o corpo é lido em stream e cortado em `maxBytes`.
 * Lança `DocumentError` (`blocked_url`, `login_required`, `not_found`, `too_large`, `download_failed`).
 */
export async function fetchPublic(
  rawUrl: string,
  o: FetchPublicOptions,
): Promise<{ bytes: Uint8Array; contentType: string | null; finalUrl: string }> {
  const lookup = o.lookup ?? defaultLookup
  const agent = o.fetch ? null : publicAgent(o.connectLookup ?? lookup)
  const f = o.fetch ?? ((input: string, init: RequestInit) =>
    undiciFetch(input, { ...(init as object), dispatcher: agent! }) as unknown as Promise<Response>)
  const max = o.maxBytes
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new DocumentError('blocked_url', 'link inválido')
  }
  const signal = AbortSignal.timeout(o.timeoutMs ?? DOCUMENT_TIMEOUT_MS)

  try {
    for (let hop = 0; ; hop++) {
      await assertPublic(url, lookup)
      let res: Response
      try {
        res = await f(url.href, {
          redirect: 'manual',
          signal,
          headers: { 'user-agent': 'Mozilla/5.0 (compatible; artify)', accept: o.accept ?? '*/*' },
        })
      } catch (err) {
        throw blockedCause(err) ?? new DocumentError('download_failed', (err as Error).message)
      }
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
        await res.body?.cancel()
        if (hop >= DOCUMENT_MAX_REDIRECTS) throw new DocumentError('download_failed', 'redirects demais')
        url = new URL(res.headers.get('location')!, url)
        continue
      }
      if (res.status === 401 || res.status === 403) throw new DocumentError('login_required')
      if (res.status === 404 || res.status === 410) throw new DocumentError('not_found')
      if (!res.ok) throw new DocumentError('download_failed', `HTTP ${res.status}`)

      let bytes: Uint8Array
      try {
        bytes = await readCapped(res, max)
      } catch (err) {
        if (err instanceof DocumentError) throw err
        throw new DocumentError('download_failed', (err as Error).message)
      }
      return { bytes, contentType: res.headers.get('content-type'), finalUrl: url.href }
    }
  } finally {
    await agent?.close()
  }
}

/**
 * Baixa o documento do link uma vez, para a base de conhecimento. Cada salto (até 5 redirects) só vai
 * para host público (contra SSRF); 401/403 e página de login viram `login_required`; corpo lido em
 * stream e cortado em `maxBytes`. Só PDF e HTML.
 */
export async function downloadDocument(rawUrl: string, o: DownloadOptions = {}): Promise<DownloadedDocument> {
  const { bytes, contentType, finalUrl } = await fetchPublic(rawUrl, {
    maxBytes: o.maxBytes ?? DOCUMENT_MAX_BYTES,
    timeoutMs: o.timeoutMs,
    fetch: o.fetch,
    lookup: o.lookup,
    connectLookup: o.connectLookup,
    accept: 'application/pdf,text/html;q=0.9,*/*;q=0.5',
  })
  const type = (contentType ?? '').toLowerCase()
  if (startsWith(bytes, '%pdf-') || type.includes('application/pdf')) {
    return { kind: 'pdf', bytes, mime: 'application/pdf', finalUrl }
  }
  if (type.includes('text/html') || startsWith(bytes, '<!doctype html') || startsWith(bytes, '<html')) {
    if (extractHtml(new TextDecoder().decode(bytes), finalUrl).looksLikeLogin) throw new DocumentError('login_required')
    return { kind: 'html', bytes, mime: 'text/html', finalUrl }
  }
  throw new DocumentError('unsupported_type', type || 'sem content-type')
}
