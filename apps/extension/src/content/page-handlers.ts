import { pageProfile } from '../lib/detect'
import type { FollowingPage, IgProfile } from '../lib/instagram'
import type { FollowingResult, PageInfo, PageMsg } from '../lib/messages'
import { profileDisplayName } from '../lib/profile-name'

export type PageDeps = {
  url: () => string
  doc: () => Document
  ig: {
    profile: (handle: string) => Promise<IgProfile>
    following: (userId: string, maxId: string | null) => Promise<FollowingPage>
  }
}

/** Responde ao popup: o perfil aberto na aba e, no Instagram, a lista de quem ele segue. */
export function createPageHandler(deps: PageDeps) {
  // O id do perfil vem da primeira chamada; a lista pagina com ele.
  let cached: IgProfile | null = null
  const igProfile = async (handle: string) => {
    if (cached?.handle !== handle) cached = await deps.ig.profile(handle)
    return cached
  }

  return async (msg: PageMsg): Promise<PageInfo | FollowingResult | null> => {
    const profile = pageProfile(deps.url())
    if (msg.type === 'page:info') {
      if (!profile) return null
      if (profile.platform === 'linkedin') {
        return {
          ...profile,
          name: profileDisplayName(deps.doc(), 'linkedin'),
          avatar: null,
          following: { available: false, reason: 'unsupported' },
        }
      }
      try {
        const ig = await igProfile(profile.handle)
        return {
          platform: 'instagram',
          handle: profile.handle,
          name: ig.name,
          avatar: ig.avatar,
          following: ig.canListFollowing
            ? { available: true, count: ig.followingCount }
            : { available: false, reason: 'private' },
        }
      } catch {
        return { ...profile, name: null, avatar: null, following: { available: false, reason: 'failed' } }
      }
    }
    if (profile?.platform !== 'instagram') return { error: 'failed' }
    try {
      const ig = await igProfile(profile.handle)
      if (!ig.canListFollowing) return { error: 'private' }
      return await deps.ig.following(ig.id, msg.maxId)
    } catch {
      return { error: 'failed' }
    }
  }
}
