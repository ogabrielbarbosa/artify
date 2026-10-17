import type { Platform } from '@repo/db'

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

const LI_HOST = String.raw`(?:https?:\/\/)?(?:(?:[a-z]{1,3}|www)\.)?linkedin\.com\/`
const LI_PROFILE = new RegExp(`^${LI_HOST}in\\/([^/?#]+)(?:\\/[^?#]*)?(?:[?#].*)?$`, 'i')
const LI_TYPE = String.raw`(activity|share|ugcPost)`
const LI_COLON = String.raw`(?::|%3A)`
const LI_POST_SLUG = new RegExp(`^${LI_HOST}posts\\/[^/?#]*-${LI_TYPE}-(\\d+)(?:-[^/?#]*)?${TAIL}`, 'i')
const LI_POST_URN = new RegExp(
  `^(?:${LI_HOST}feed\\/update\\/)?urn${LI_COLON}li${LI_COLON}${LI_TYPE}${LI_COLON}(\\d+)${TAIL}`,
  'i',
)
const LI_URN_TYPES: Record<string, string> = { activity: 'activity', share: 'share', ugcpost: 'ugcPost' }
const LI_ID = /^[a-z0-9-]{3,100}$/
const LI_ANY = new RegExp(`^${LI_HOST}`, 'i')

/** `true` se o texto é uma URL do LinkedIn (de perfil ou não). */
export function isLinkedInUrl(input: string): boolean {
  return LI_ANY.test(input.trim())
}

/** `true` se o texto é uma URL de perfil pessoal (`/in/…`) do LinkedIn. */
export function isLinkedInProfileUrl(input: string): boolean {
  return LI_PROFILE.test(input.trim())
}

/** `@fulano`, `fulano`, URL do Instagram ou `linkedin.com/in/<id>` → rede + handle; null se nada casar. */
export function detectProfile(input: string): { platform: Platform; handle: string } | null {
  const s = input.trim()
  const li = LI_PROFILE.exec(s)
  if (li) {
    let id: string
    try {
      id = decodeURIComponent(li[1]!).toLowerCase()
    } catch {
      return null
    }
    return LI_ID.test(id) ? { platform: 'linkedin', handle: id } : null
  }
  if (isLinkedInUrl(s)) return null
  const handle = normalizeHandle(s)
  return handle ? { platform: 'instagram', handle } : null
}

/** URL de post do Instagram ou do LinkedIn → rede + URL canônica + id; null se nada casar. */
export function detectPost(input: string): { platform: Platform; url: string; externalId: string } | null {
  const s = input.trim()
  const li = LI_POST_SLUG.exec(s) ?? LI_POST_URN.exec(s)
  if (li) {
    const type = LI_URN_TYPES[li[1]!.toLowerCase()]!
    const id = li[2]!
    return { platform: 'linkedin', externalId: id, url: `https://www.linkedin.com/feed/update/urn:li:${type}:${id}/` }
  }
  const ig = POST_URL.exec(s)
  if (ig) return { platform: 'instagram', externalId: ig[1]!, url: `https://www.instagram.com/p/${ig[1]}/` }
  return null
}
