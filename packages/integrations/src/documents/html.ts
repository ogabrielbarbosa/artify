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

function textOf(html: string): string {
  return decodeEntities(
    html
      .replace(/<(br|\/p|\/div|\/h[1-6]|\/li|\/tr|\/section|\/article)[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
}

const LOGIN_TITLE = /\b(log ?in|sign ?in|entrar|acesso cafe|shibboleth)\b/i

export function extractHtml(html: string, _url: string): ExtractedHtml {
  const meta: Record<string, string[]> = {}
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const name = (attr(tag, 'name') ?? attr(tag, 'property'))?.toLowerCase()
    const content = attr(tag, 'content')
    if (!name || content === null || !META_NAME.test(name)) continue
    ;(meta[name] ??= []).push(decodeEntities(content).trim())
  }
  const rawTitle = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
  const pageTitle = rawTitle ? decodeEntities(rawTitle).replace(/\s+/g, ' ').trim() : null
  const title = meta.citation_title?.[0] || meta['og:title']?.[0] || pageTitle || null

  const clean = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|nav|header|footer|aside|form|svg|template)\b[\s\S]*?<\/\1>/gi, ' ')
  const body =
    clean.match(/<article\b[\s\S]*<\/article>/i)?.[0] ??
    clean.match(/<main\b[\s\S]*<\/main>/i)?.[0] ??
    clean.match(/<body\b[\s\S]*<\/body>/i)?.[0] ??
    clean
  const text = textOf(body)

  const hasPassword = /<input\b[^>]*type\s*=\s*["']?password/i.test(html)
  const looksLikeLogin = hasPassword || (pageTitle !== null && LOGIN_TITLE.test(pageTitle) && text.length < 2000)
  return { title, text, meta, looksLikeLogin }
}
