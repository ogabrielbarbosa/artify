import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { describe, expect, it, vi } from 'vitest'
import { DocumentError, downloadDocument, extractHtml, extractPdfText, isPrivateAddress } from '../src/index.js'

const fixture = (name: string) => readFileSync(new URL(`../fixtures/documents/${name}`, import.meta.url))
const PUBLIC = async () => ['93.184.216.34']

/** fetch falso: cada URL responde do mapa; o resto é 404. */
function fakeFetch(routes: Record<string, () => Response>) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const r = routes[url]
    return r ? r() : new Response('nope', { status: 404 })
  })
}

const codeOf = async (p: Promise<unknown>) => {
  const err = await p.catch((e) => e)
  expect(err).toBeInstanceOf(DocumentError)
  return (err as DocumentError).code
}

function streamOf(totalBytes: number, chunk = 1024 * 1024): ReadableStream<Uint8Array> {
  let sent = 0
  return new ReadableStream({
    pull(c) {
      if (sent >= totalBytes) return c.close()
      const n = Math.min(chunk, totalBytes - sent)
      sent += n
      c.enqueue(new Uint8Array(n))
    },
  })
}

describe('isPrivateAddress', () => {
  it('reconhece endereços internos', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1']) {
      expect(isPrivateAddress(ip), ip).toBe(true)
    }
    for (const ip of ['8.8.8.8', '93.184.216.34', '2606:4700::1111']) expect(isPrivateAddress(ip), ip).toBe(false)
  })

  it('reconhece IPv4 embutido em IPv6 na forma hexadecimal (a que o parser de URL produz)', () => {
    for (const ip of ['::ffff:7f00:1', '::ffff:a9fe:a9fe', '::7f00:1', '64:ff9b::7f00:1', '2002:7f00:1::', 'fec0::1', '::ffff:0:7f00:1']) {
      expect(isPrivateAddress(ip), ip).toBe(true)
    }
    expect(isPrivateAddress('::ffff:808:808'), '8.8.8.8 mapeado').toBe(false)
  })
})

describe('downloadDocument', () => {
  it('recusa endereço interno sem fazer a requisição', async () => {
    const f = fakeFetch({})
    expect(await codeOf(downloadDocument('http://localhost/x', { fetch: f, lookup: async () => ['127.0.0.1'] }))).toBe('blocked_url')
    expect(await codeOf(downloadDocument('http://169.254.169.254/latest', { fetch: f }))).toBe('blocked_url')
    expect(await codeOf(downloadDocument('ftp://exemplo.org/a.pdf', { fetch: f, lookup: PUBLIC }))).toBe('blocked_url')
    expect(await codeOf(downloadDocument('http://[::ffff:127.0.0.1]:8787/x', { fetch: f }))).toBe('blocked_url')
    expect(await codeOf(downloadDocument('http://[::ffff:169.254.169.254]/latest', { fetch: f }))).toBe('blocked_url')
    expect(f).not.toHaveBeenCalled()
  })

  it('DNS rebinding: a conexão de verdade também recusa IP interno', async () => {
    let hits = 0
    const server = createServer((_req, res) => {
      hits++
      res.end('segredo interno')
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    const { port } = server.address() as AddressInfo
    try {
      const code = await codeOf(
        downloadDocument(`http://rebind.test:${port}/a.pdf`, { lookup: PUBLIC, connectLookup: async () => ['127.0.0.1'] }),
      )
      expect(code).toBe('blocked_url')
      expect(hits).toBe(0)
    } finally {
      server.close()
    }
  })

  it('recusa redirect para endereço interno', async () => {
    const f = fakeFetch({
      'https://pub.org/a.pdf': () => new Response(null, { status: 302, headers: { location: 'http://10.0.0.5/secret' } }),
    })
    const lookup = async (host: string) => (host === '10.0.0.5' ? ['10.0.0.5'] : ['93.184.216.34'])
    expect(await codeOf(downloadDocument('https://pub.org/a.pdf', { fetch: f, lookup }))).toBe('blocked_url')
    expect(f).toHaveBeenCalledTimes(1)
  })

  it('segue redirect público até o PDF', async () => {
    const f = fakeFetch({
      'https://pub.org/a': () => new Response(null, { status: 301, headers: { location: '/b.pdf' } }),
      'https://pub.org/b.pdf': () => new Response(fixture('artigo.pdf'), { headers: { 'content-type': 'application/octet-stream' } }),
    })
    const doc = await downloadDocument('https://pub.org/a', { fetch: f, lookup: PUBLIC })
    expect(doc.kind).toBe('pdf')
    expect(doc.mime).toBe('application/pdf')
    expect(doc.finalUrl).toBe('https://pub.org/b.pdf')
    expect(doc.bytes.byteLength).toBe(fixture('artigo.pdf').byteLength)
  })

  it('link vencido ou proibido pede login; 404 é not_found', async () => {
    const f = fakeFetch({
      'https://cdn.org/expired.pdf': () => new Response(fixture('s3-expired.xml'), { status: 403, headers: { 'content-type': 'application/xml' } }),
    })
    expect(await codeOf(downloadDocument('https://cdn.org/expired.pdf', { fetch: f, lookup: PUBLIC }))).toBe('login_required')
    expect(await codeOf(downloadDocument('https://cdn.org/missing.pdf', { fetch: f, lookup: PUBLIC }))).toBe('not_found')
  })

  it('página de login com 200 pede login', async () => {
    const f = fakeFetch({
      'https://cafe.org/x': () => new Response(fixture('cafe-login.html'), { headers: { 'content-type': 'text/html; charset=utf-8' } }),
    })
    expect(await codeOf(downloadDocument('https://cafe.org/x', { fetch: f, lookup: PUBLIC }))).toBe('login_required')
  })

  it('arquivo grande demais aborta no stream', async () => {
    const f = fakeFetch({
      'https://big.org/a.pdf': () => new Response(streamOf(51 * 1024 * 1024), { headers: { 'content-type': 'application/pdf' } }),
      'https://big.org/b.pdf': () => new Response(streamOf(2000, 500), { headers: { 'content-type': 'application/pdf' } }),
      'https://big.org/c.pdf': () =>
        new Response(streamOf(10), { headers: { 'content-type': 'application/pdf', 'content-length': String(60 * 1024 * 1024) } }),
    })
    expect(await codeOf(downloadDocument('https://big.org/a.pdf', { fetch: f, lookup: PUBLIC }))).toBe('too_large')
    expect(await codeOf(downloadDocument('https://big.org/b.pdf', { fetch: f, lookup: PUBLIC, maxBytes: 1000 }))).toBe('too_large')
    expect(await codeOf(downloadDocument('https://big.org/c.pdf', { fetch: f, lookup: PUBLIC }))).toBe('too_large')
  })

  it('identifica HTML e recusa outros tipos', async () => {
    const f = fakeFetch({
      'https://scielo.br/a': () => new Response(fixture('scielo-artigo.html'), { headers: { 'content-type': 'text/html' } }),
      'https://img.org/a.png': () => new Response(new Uint8Array([137, 80, 78, 71]), { headers: { 'content-type': 'image/png' } }),
    })
    const doc = await downloadDocument('https://scielo.br/a', { fetch: f, lookup: PUBLIC })
    expect(doc.kind).toBe('html')
    expect(doc.mime).toBe('text/html')
    expect(await codeOf(downloadDocument('https://img.org/a.png', { fetch: f, lookup: PUBLIC }))).toBe('unsupported_type')
  })
})

describe('extractPdfText', () => {
  it('lê o texto do PDF', async () => {
    const r = await extractPdfText(new Uint8Array(fixture('artigo.pdf')))
    expect(r.text).toContain('perderam em media 3,2 kg')
    expect(r.pages).toBe(1)
  })

  it('PDF só com imagem vem praticamente sem texto', async () => {
    const r = await extractPdfText(new Uint8Array(fixture('scanned.pdf')))
    expect(r.text.trim().length).toBeLessThan(200)
  })
})

describe('extractHtml', () => {
  it('pega título, metas e o texto do artigo', () => {
    const r = extractHtml(fixture('scielo-artigo.html').toString('utf8'), 'https://scielo.br/a')
    expect(r.title).toBe('Sono e desempenho cognitivo em estudantes universitários')
    expect(r.meta.citation_author).toEqual(['Ana Pereira', 'Carlos Lima'])
    expect(r.meta.citation_doi).toEqual(['10.1590/s1518-8787.2019053001234'])
    expect(r.text).toContain('notas 18% menores')
    expect(r.text).not.toContain('NAO_DEVE_APARECER')
    expect(r.text).not.toContain('Periódicos')
    expect(r.looksLikeLogin).toBe(false)
  })

  it('página hostil com tags sem fechar não trava (tempo linear) e o HTML enorme é cortado', () => {
    const hostile =
      '<html><body>' + '<form x>'.repeat(32_000) + '<script>'.repeat(32_000) + '<title>'.repeat(32_000) + '<article>'.repeat(32_000) + '<main>'.repeat(32_000) + '<p>fim</p>' + '<meta '.repeat(32_000) + '<input '.repeat(32_000) + 'a<'.repeat(32_000)
    const t0 = performance.now()
    extractHtml(hostile, 'https://x.org')
    extractHtml(hostile + hostile, 'https://x.org')
    // Linear leva ~100 ms (até ~400 ms com a suíte inteira em paralelo); a versão quadrática passava de 10 s.
    expect(performance.now() - t0).toBeLessThan(2000)
    const huge = '<html><body><p>' + 'a'.repeat(8 * 1024 * 1024) + '</p></body></html>'
    expect(extractHtml(huge, 'https://x.org').text.length).toBeLessThanOrEqual(5 * 1024 * 1024)
  })

  it('reconhece página de login', () => {
    const r = extractHtml(fixture('cafe-login.html').toString('utf8'), 'https://cafe.org/x')
    expect(r.looksLikeLogin).toBe(true)
  })
})
