import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'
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
}

function ipv4Private(ip: string): boolean {
  const [a, b] = ip.split('.').map(Number) as [number, number]
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    a >= 224
  )
}

/** Loopback, rede privada, link-local, CGNAT, multicast e IPv4 mapeado em IPv6 que caia nesses. */
export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip)
  if (v === 4) return ipv4Private(ip)
  if (v !== 6) return true
  const s = ip.toLowerCase()
  const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  if (mapped) return ipv4Private(mapped[1]!)
  if (s === '::' || s === '::1') return true
  return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(s)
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

/**
 * Baixa o documento do link uma vez, para a base de conhecimento. Cada salto (até 5 redirects) só vai
 * para host público (contra SSRF); 401/403 e página de login viram `login_required`; corpo lido em
 * stream e cortado em `maxBytes`. Só PDF e HTML.
 */
export async function downloadDocument(rawUrl: string, o: DownloadOptions = {}): Promise<DownloadedDocument> {
  const f = o.fetch ?? fetch
  const lookup = o.lookup ?? defaultLookup
  const max = o.maxBytes ?? DOCUMENT_MAX_BYTES
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    throw new DocumentError('blocked_url', 'link inválido')
  }
  const signal = AbortSignal.timeout(o.timeoutMs ?? DOCUMENT_TIMEOUT_MS)

  for (let hop = 0; ; hop++) {
    await assertPublic(url, lookup)
    let res: Response
    try {
      res = await f(url.href, {
        redirect: 'manual',
        signal,
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; autor.ai)', accept: 'application/pdf,text/html;q=0.9,*/*;q=0.5' },
      })
    } catch (err) {
      throw new DocumentError('download_failed', (err as Error).message)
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
    const type = (res.headers.get('content-type') ?? '').toLowerCase()
    if (startsWith(bytes, '%pdf-') || type.includes('application/pdf')) {
      return { kind: 'pdf', bytes, mime: 'application/pdf', finalUrl: url.href }
    }
    if (type.includes('text/html') || startsWith(bytes, '<!doctype html') || startsWith(bytes, '<html')) {
      if (extractHtml(new TextDecoder().decode(bytes), url.href).looksLikeLogin) throw new DocumentError('login_required')
      return { kind: 'html', bytes, mime: 'text/html', finalUrl: url.href }
    }
    throw new DocumentError('unsupported_type', type || 'sem content-type')
  }
}
