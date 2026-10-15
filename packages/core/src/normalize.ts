// Normalização do que a pessoa digita (no app ou na conversa com o modelo).
// As saídas respeitam os CHECKs do banco: minúsculas, sem `@`, sem `r/`.

const HANDLE = /^[a-z0-9._]{1,30}$/
const SUBREDDIT = /^[a-z0-9_]{2,21}$/

const IG_HOST = String.raw`(?:https?:\/\/)?(?:www\.|m\.)?instagram\.com\/`
const TAIL = String.raw`\/?(?:[?#].*)?$`
const PROFILE_URL = new RegExp(`^${IG_HOST}([^/?#]+)${TAIL}`, 'i')
const POST_URL = new RegExp(`^${IG_HOST}(?:p|reels?|tv)\\/([A-Za-z0-9_-]+)${TAIL}`, 'i')
const REDDIT_URL = /^(?:https?:\/\/)?(?:(?:www|old|new|m)\.)?reddit\.com(?=\/r\/)/i

/** Caminhos do Instagram que não são perfil. */
const RESERVED = new Set(['p', 'reel', 'reels', 'tv', 'stories', 'explore', 'accounts', 'direct'])

/** `@Fulano`, `fulano` ou a URL do perfil → `fulano`. `null` se não for um handle válido. */
export function normalizeHandle(input: string): string | null {
  let s = input.trim()
  const url = PROFILE_URL.exec(s)
  if (url) {
    s = url[1]!
    if (RESERVED.has(s.toLowerCase())) return null
  }
  s = s.replace(/^@/, '').toLowerCase()
  return HANDLE.test(s) ? s : null
}

/** Link de post (`/p/`, `/reel/`, `/reels/` ou `/tv/` + código), com ou sem query → `https://www.instagram.com/p/<code>/`. */
export function normalizePostUrl(input: string): string | null {
  const m = POST_URL.exec(input.trim())
  return m ? `https://www.instagram.com/p/${m[1]}/` : null
}

/** `r/Marketing`, `/r/Marketing/`, `Marketing` ou a URL do subreddit → `marketing`. `null` se não for um nome válido. */
export function normalizeSubreddit(input: string): string | null {
  const s = input
    .trim()
    .replace(REDDIT_URL, '')
    .replace(/[?#].*$/, '')
    .replace(/^\/?r\//i, '')
    .replace(/\/$/, '')
    .toLowerCase()
  return SUBREDDIT.test(s) ? s : null
}
