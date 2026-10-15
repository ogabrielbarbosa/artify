'use client'

import type { PostListItem } from '@/lib/queries/posts'
import { Section } from './Panel'
import { PostCardsGrid } from './PostCardsGrid'

/** Top posts do período: 5 cards por views (mapa §3). */
export function TopPosts({
  posts,
  loading,
  description,
  href,
}: {
  posts: PostListItem[] | undefined
  loading: boolean
  description: string
  href: string
}) {
  return (
    <Section title="Top posts do período" description={description} href={href} linkLabel="Ver todos na Biblioteca">
      <PostCardsGrid posts={posts} loading={loading} empty="Nenhum post publicado neste período" />
    </Section>
  )
}
