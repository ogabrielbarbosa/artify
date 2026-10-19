'use client'

import type { PostListItem } from '@/lib/queries/posts'
import { Section } from './Panel'
import { PostCardsGrid } from './PostCardsGrid'

/** Outliers recentes: posts Viral e Hit dos últimos 30 dias, meus e dos perfis de inspiração, com o @ do perfil em destaque. */
export function RecentOutliers({
  posts,
  loading,
  href,
  showPlatform,
}: {
  posts: PostListItem[] | undefined
  loading: boolean
  href: string
  showPlatform?: boolean
}) {
  return (
    <Section title="Outliers recentes" description="Posts Viral e Hit dos últimos 30 dias — seus e dos perfis de inspiração" href={href}>
      <PostCardsGrid
        posts={posts}
        loading={loading}
        empty="Nenhum post Viral ou Hit nos últimos 30 dias"
        showPlatform={showPlatform}
        highlight={(p) => p.account.kind !== 'own'}
      />
    </Section>
  )
}
