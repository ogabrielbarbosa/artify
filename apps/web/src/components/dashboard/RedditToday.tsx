'use client'

import { ArrowBigUp } from 'lucide-react'
import { Metric, Skeleton } from '@/components/ui'
import { formatCompact } from '@/lib/format'
import type { RedditPostItem } from '@/lib/queries/posts'
import { Panel, SeeAll } from './Panel'

const comments = (n: number | null) =>
  n === null ? null : `${formatCompact(n)} ${n === 1 ? 'comentário' : 'comentários'}`

/** Reddit hoje: os 5 posts com maior score das últimas 24 h. */
export function RedditToday({ posts, loading, className }: { posts: RedditPostItem[] | undefined; loading: boolean; className?: string }) {
  const list = posts ?? []
  return (
    <Panel
      title="Reddit hoje"
      description="Top 5 por score nas últimas 24 h"
      aside={<SeeAll href="/biblioteca?aba=reddit" />}
      className={className}
    >
      {loading ? (
        <Skeleton className="h-48 w-full" />
      ) : list.length === 0 ? (
        <p className="py-8 text-center text-sm text-text-secondary">Nenhum post do Reddit nas últimas 24 h</p>
      ) : (
        <ul className="flex flex-col">
          {list.map((p) => {
            const meta = [`r/${p.subreddit.name}`, comments(p.num_comments)].filter(Boolean).join(' · ')
            const title = <span className="line-clamp-2 text-sm font-medium text-text-primary">{p.title}</span>
            return (
              <li key={p.id} className="flex items-start gap-3 border-b border-border py-3.5 first:pt-0 last:border-b-0 last:pb-0">
                <span className="flex h-11 w-13 shrink-0 flex-col items-center justify-center rounded-sm border border-border bg-muted">
                  <ArrowBigUp aria-hidden className="size-3.5 text-brand-orange" />
                  <span className="sr-only">Score </span>
                  <Metric value={p.score} metric="views" className="font-mono text-micro font-medium text-text-primary" />
                </span>
                <div className="flex min-w-0 flex-col gap-1">
                  {p.url ? (
                    <a href={p.url} target="_blank" rel="noreferrer" className="rounded-xs outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring">
                      {title}
                    </a>
                  ) : (
                    title
                  )}
                  <span className="text-caption text-text-tertiary">{meta}</span>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}
