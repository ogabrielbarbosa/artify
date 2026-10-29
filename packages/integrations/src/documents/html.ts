/** O que interessa de uma página para a base de conhecimento, sem dependência de parser. */
export type ExtractedHtml = {
  title: string | null
  text: string
  /** Metas `citation_*`, `og:*`, `dc.*` e `description` (nome em minúsculas → valores). */
  meta: Record<string, string[]>
  looksLikeLogin: boolean
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú',
  atilde: 'ã', otilde: 'õ', Atilde: 'Ã', Otilde: 'Õ', ccedil: 'ç', Ccedil: 'Ç',
  acirc: 'â', ecirc: 'ê', ocirc: 'ô', Acirc: 'Â', Ecirc: 'Ê', Ocirc: 'Ô', agrave: 'à', Agrave: 'À', uuml: 'ü',
}

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : m
    }
    return ENTITIES[e] ?? m
  })
}

const META_NAME = /^(citation_|og:|dc\.|dcterms\.|description$)/

function attr(tag: string, name: string): string | null {
  const m = tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))
  return m ? (m[2] ?? m[3] ?? m[4] ?? '') : null
}

/**
 * Cada tag (`<…>`) numa passada só: devolve o texto de fora das tags e chama `onTag` com o miolo de cada
 * uma. Um `<` sem `>` depois encerra (nenhum `<` seguinte tem `>` também), e o resto vira texto.
 */
function scanTags(html: string, onTag: (inner: string) => string): string {
  let out = ''
  let pos = 0
  for (;;) {
    const lt = html.indexOf('<', pos)
    if (lt === -1) return out + html.slice(pos)
    const gt = html.indexOf('>', lt + 1)
    if (gt === -1) return out + html.slice(pos)
    out += html.slice(pos, lt) + onTag(html.slice(lt + 1, gt))
    pos = gt + 1
  }
}

const BREAK_TAG = /^(br|\/p|\/div|\/h[1-6]|\/li|\/tr|\/section|\/article)\b/i

function textOf(html: string): string {
  return decodeEntities(scanTags(html, (inner) => (BREAK_TAG.test(inner) ? '\n' : ' ')))
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
}

/** Teto do HTML analisado: página maior é cortada (o resto quase nunca é conteúdo). */
export const HTML_MAX_CHARS = 5 * 1024 * 1024

/** Tira `<!-- … -->` numa passada (comentário sem fim vai até o fim do documento). */
function stripComments(html: string): string {
  let out = ''
  let pos = 0
  for (;;) {
    const start = html.indexOf('<!--', pos)
    if (start === -1) return out + html.slice(pos)
    out += html.slice(pos, start) + ' '
    const end = html.indexOf('-->', start + 4)
    if (end === -1) return out
    pos = end + 3
  }
}

const BLOCKS = ['script', 'style', 'noscript', 'nav', 'header', 'footer', 'aside', 'form', 'svg', 'template']

/**
 * Tira os blocos (`<script>…</script>` etc.) em tempo linear: tag sem fechamento sai sozinha, e um nome
 * cujo fechamento já faltou não é procurado de novo (a regex com retrovisor era quadrática).
 */
function stripBlocks(html: string): string {
  const open = new RegExp(`<(${BLOCKS.join('|')})\\b`, 'gi')
  const unclosed = new Set<string>()
  let out = ''
  let pos = 0
  for (let m = open.exec(html); m; m = open.exec(html)) {
    const name = m[1]!.toLowerCase()
    out += html.slice(pos, m.index) + ' '
    let end = -1
    if (!unclosed.has(name)) {
      const close = new RegExp(`</${name}\\s*>`, 'gi')
      close.lastIndex = open.lastIndex
      const c = close.exec(html)
      if (c) end = c.index + c[0].length
      else unclosed.add(name)
    }
    if (end === -1) {
      const gt = html.indexOf('>', open.lastIndex)
      end = gt === -1 ? html.length : gt + 1
    }
    pos = end
    open.lastIndex = end
  }
  return out + html.slice(pos)
}

/** Do primeiro `<tag` ao último `</tag>` (ou ao primeiro, com `first`), em tempo linear; sem par → null. */
function section(html: string, tag: string, o: { first?: boolean; inner?: boolean } = {}): string | null {
  const open = new RegExp(`<${tag}\\b[^>]*>`, 'i').exec(html)
  if (!open) return null
  const close = new RegExp(`</${tag}\\s*>`, 'gi')
  close.lastIndex = open.index + open[0].length
  let last: RegExpExecArray | null = null
  for (let m = close.exec(html); m; m = close.exec(html)) {
    last = m
    if (o.first) break
  }
  if (!last) return null
  return o.inner ? html.slice(open.index + open[0].length, last.index) : html.slice(open.index, last.index + last[0].length)
}

const LOGIN_TITLE = /\b(log ?in|sign ?in|entrar|acesso cafe|shibboleth)\b/i

export function extractHtml(full: string, _url: string): ExtractedHtml {
  const html = full.length > HTML_MAX_CHARS ? full.slice(0, HTML_MAX_CHARS) : full
  const meta: Record<string, string[]> = {}
  const metaTags: string[] = []
  let hasPassword = false
  scanTags(html, (inner) => {
    if (/^meta\b/i.test(inner)) metaTags.push(inner)
    else if (/^input\b/i.test(inner) && /\btype\s*=\s*["']?password/i.test(inner)) hasPassword = true
    return ''
  })
  for (const tag of metaTags) {
    const name = (attr(tag, 'name') ?? attr(tag, 'property'))?.toLowerCase()
    const content = attr(tag, 'content')
    if (!name || content === null || !META_NAME.test(name)) continue
    ;(meta[name] ??= []).push(decodeEntities(content).trim())
  }
  const rawTitle = section(html, 'title', { first: true, inner: true })
  const pageTitle = rawTitle ? decodeEntities(rawTitle).replace(/\s+/g, ' ').trim() : null
  const title = meta.citation_title?.[0] || meta['og:title']?.[0] || pageTitle || null

  const clean = stripBlocks(stripComments(html))
  const body = section(clean, 'article') ?? section(clean, 'main') ?? section(clean, 'body') ?? clean
  const text = textOf(body)

  const looksLikeLogin = hasPassword || (pageTitle !== null && LOGIN_TITLE.test(pageTitle) && text.length < 2000)
  return { title, text, meta, looksLikeLogin }
}
