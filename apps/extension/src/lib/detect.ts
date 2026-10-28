import { detectProfile } from '@repo/core/normalize'

export type PageProfile = { platform: 'instagram' | 'linkedin'; handle: string }

/** Abas do perfil do Instagram que ainda são o perfil (`/<handle>/<aba>/`). */
const IG_TABS = new Set(['following', 'followers', 'reels', 'tagged', 'saved'])

/** URL da página → perfil aberto nela, ou null (feed, post, explorar, outra rede). */
export function pageProfile(url: string): PageProfile | null {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return null
  }
  const host = u.hostname.replace(/^www\./, '')
  const parts = u.pathname.split('/').filter(Boolean)
  if (host === 'instagram.com') {
    if (parts.length === 0 || parts.length > 2) return null
    if (parts.length === 2 && !IG_TABS.has(parts[1]!)) return null
    const found = detectProfile(`https://www.instagram.com/${parts[0]}/`)
    return found?.platform === 'instagram' ? { platform: 'instagram', handle: found.handle } : null
  }
  if (host.endsWith('linkedin.com')) {
    if (parts[0] !== 'in' || !parts[1]) return null
    const found = detectProfile(`https://www.linkedin.com/in/${parts[1]}/`)
    return found?.platform === 'linkedin' ? { platform: 'linkedin', handle: found.handle } : null
  }
  return null
}

/** `instagram.com/<handle>/following/`: o modal Seguindo está aberto. */
export function isFollowingUrl(url: string): boolean {
  const p = pageProfile(url)
  if (p?.platform !== 'instagram') return false
  return /^\/[^/]+\/following\/?$/.test(new URL(url).pathname)
}
