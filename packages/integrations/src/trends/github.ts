export type TrendingRepo = {
  fullName: string
  url: string
  description: string | null
  language: string | null
  starsToday: number
  stars: number
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'" }

function text(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&(#?\w+);/g, (m, e: string) => ENTITIES[e] ?? m)
    .replace(/\s+/g, ' ')
    .trim()
}

const num = (s: string | undefined): number => (s ? Number(s.replace(/,/g, '')) : 0)

/** Extrai os repos da página de trending (blocos `article.Box-row`), sem dependência de parser HTML. */
export function parseGithubTrending(html: string): TrendingRepo[] {
  const repos: TrendingRepo[] = []
  for (const m of html.matchAll(/<article\b[^>]*class="[^"]*\bBox-row\b[^"]*"[^>]*>([\s\S]*?)<\/article>/g)) {
    const block = m[1]!
    const href = /<h2\b[\s\S]*?<a\b[^>]*href="\/([^"/?#]+\/[^"/?#]+)"/.exec(block)?.[1]
    if (!href) continue
    const description = /<p\b[^>]*>([\s\S]*?)<\/p>/.exec(block)?.[1]
    const language = /itemprop="programmingLanguage"[^>]*>([\s\S]*?)<\/span>/.exec(block)?.[1]
    const stars = /<a\b[^>]*href="[^"]*\/stargazers"[^>]*>([\s\S]*?)<\/a>/.exec(block)?.[1]
    const today = /([\d,]+)\s+stars?\s+today/i.exec(block)?.[1]
    repos.push({
      fullName: href,
      url: `https://github.com/${href}`,
      description: (description && text(description)) || null,
      language: (language && text(language)) || null,
      starsToday: num(today),
      stars: num(stars && /[\d,]+/.exec(text(stars))?.[0]),
    })
  }
  return repos
}
