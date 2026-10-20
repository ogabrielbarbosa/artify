'use client'

import type { ReactNode } from 'react'
import type { PostListItem } from '@/lib/queries/posts'
import { PostCard } from './PostCard'

/** Grade de cards (272 no desktop, 4 colunas; uma coluna no celular). */
export function PostGrid({
  posts,
  selected,
  onToggle,
  onDelete,
  onRetry,
  retryingIds,
  leading,
  showPlatform,
}: {
  posts: PostListItem[]
  selected: Set<string>
  onToggle: (id: string, selected: boolean) => void
  onDelete: (id: string) => void
  onRetry: (id: string) => void
  retryingIds: Set<string>
  /** Cards provisórios dos links em análise, antes dos posts. */
  leading?: ReactNode
  /** Em Todas, com mais de uma rede, o card leva o ícone da rede. */
  showPlatform?: boolean
}) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-4">
      {leading}
      {posts.map((p) => (
        <PostCard
          key={p.id}
          post={p}
          selected={selected.has(p.id)}
          selecting={selected.size > 0}
          onSelectedChange={(v) => onToggle(p.id, v)}
          onDelete={() => onDelete(p.id)}
          onRetry={() => onRetry(p.id)}
          retrying={retryingIds.has(p.id)}
          showPlatform={showPlatform}
        />
      ))}
    </div>
  )
}
