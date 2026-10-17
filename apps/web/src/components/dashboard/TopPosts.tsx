'use client'

import type { PostListItem } from '@/lib/queries/posts'
import { Section } from './Panel'
import { PostCardsGrid } from './PostCardsGrid'

/** Top posts do período: 5 cards por views (engajamento, no LinkedIn) (mapa §3). */
export function TopPosts({
  posts,
  loading,
  description,
  href,
  showPlatform,
}: {
  posts: PostListItem[] | undefined
  loading: boolean
  description: string
  href: string
  showPlatform?: boolean
}) {
  return (
    <Section title="Top posts do período" description={description} href={href} linkLabel="Ver todos na Biblioteca">
      <PostCardsGrid posts={posts} loading={loading} empty="Nenhum post publicado neste período" showPlatform={showPlatform} />
    </Section>
  )
}
