'use client'

import { PostCard } from '@/components/library/PostCard'
import { Skeleton } from '@/components/ui'
import type { PostListItem } from '@/lib/queries/posts'

const SLOTS = 5

/** Grade de até 5 Post Cards (2 colunas no celular); vagas sem post viram skeleton enquanto carrega. */
export function PostCardsGrid({
  posts,
  loading,
  empty,
  highlight,
  showPlatform,
}: {
  posts: PostListItem[] | undefined
  loading: boolean
  empty: string
  highlight?: (post: PostListItem) => boolean
  /** Ícone da rede em cada card (rede global em "Todas"). */
  showPlatform?: boolean
}) {
  if (!loading && (posts ?? []).length === 0) {
    return <p className="rounded-lg border border-border bg-surface px-6 py-10 text-center text-sm text-text-secondary">{empty}</p>
  }
  const list = posts ?? []
  return (
    // No celular só os 2 primeiros (frame Mobile · Dashboard); "Ver todos" leva ao resto.
    <div className="grid grid-cols-2 gap-3 max-md:[&>*:nth-child(n+3)]:hidden md:grid-cols-3 md:gap-4 xl:grid-cols-5">
      {list.map((p) => (
        <PostCard key={p.id} post={p} highlightHandle={highlight?.(p)} showPlatform={showPlatform} />
      ))}
      {loading &&
        Array.from({ length: SLOTS - list.length }, (_, i) => (
          <div key={i} aria-hidden className="flex flex-col overflow-hidden rounded-md border border-border bg-surface">
            <Skeleton className="h-70 rounded-none" />
            <div className="flex flex-col gap-2.5 p-3">
              <Skeleton className="h-3 w-3/5" />
              <Skeleton className="h-3 w-4/5" />
              <Skeleton className="h-3 w-2/5" />
            </div>
          </div>
        ))}
    </div>
  )
}
