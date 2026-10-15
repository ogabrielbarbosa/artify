'use client'

import { ArrowDown } from 'lucide-react'
import Link from 'next/link'
import { Checkbox, FORMAT_ICONS, Metric, OutlierBadge, Skeleton, Table, TBody, TCell, TH, THead, TRow } from '@/components/ui'
import { formatDay } from '@/lib/format'
import { LABELS } from '@/lib/labels'
import type { PostSort } from '@/lib/library-url'
import type { PostListItem } from '@/lib/queries/posts'
import { AnalysisBadge, postHref, PostThumb } from './PostCard'

const SORTED_COLUMN: Record<PostSort, string> = {
  recent: 'Data',
  views: 'Views',
  outlier: 'Outlier',
  comments: 'Comentários',
}

/**
 * Tabela (mapa §4.1): capa pequena, @, formato, data, views, curtidas, comentários, shares,
 * outlier, análise e tema. Números em mono; nulos viram "—" com a dica.
 */
export function PostTable({
  posts,
  sort,
  selected,
  onToggle,
  onToggleAll,
}: {
  posts: PostListItem[]
  sort: PostSort
  selected: Set<string>
  onToggle: (id: string, selected: boolean) => void
  onToggleAll: (selected: boolean) => void
}) {
  const all = posts.length > 0 && posts.every((p) => selected.has(p.id))
  const some = !all && posts.some((p) => selected.has(p.id))
  const head = (label: string, className: string, numeric = false) => (
    <TH numeric={numeric} className={className} aria-sort={SORTED_COLUMN[sort] === label ? 'descending' : undefined}>
      <span className="inline-flex items-center gap-1">
        {label}
        {SORTED_COLUMN[sort] === label && <ArrowDown aria-hidden className="size-3" />}
      </span>
    </TH>
  )

  return (
    // Larguras do design (1136): fixas, e o tema fica com o resto; abaixo disso rola dentro do card.
    <Table className="min-w-284 table-fixed">
      <THead>
        <tr>
          <TH className="w-10 pr-0">
            <Checkbox
              checked={all ? true : some ? 'indeterminate' : false}
              onCheckedChange={(v) => onToggleAll(v === true)}
              aria-label="Selecionar todos os posts carregados"
            />
          </TH>
          <TH className="w-13 px-2">Capa</TH>
          <TH className="w-37.5 px-2">@</TH>
          <TH className="w-25 px-2">Formato</TH>
          {head('Data', 'w-18 px-2')}
          {head('Views', 'w-19 px-2', true)}
          <TH numeric className="w-19 px-2">
            Curtidas
          </TH>
          {head('Comentários', 'w-24 px-2', true)}
          <TH numeric className="w-17 px-2">
            Shares
          </TH>
          {head('Outlier', 'w-43 pr-2 pl-4')}
          <TH className="w-26 px-2">Análise</TH>
          <TH className="px-2 pr-4">Tema</TH>
        </tr>
      </THead>
      <TBody>
        {posts.map((p) => {
          const Icon = FORMAT_ICONS[p.format]
          const isSelected = selected.has(p.id)
          return (
            <TRow key={p.id} selected={isSelected} className="h-15">
              <TCell className="w-10 pr-0">
                <Checkbox
                  checked={isSelected}
                  onCheckedChange={(v) => onToggle(p.id, v === true)}
                  aria-label={`Selecionar post de @${p.account.handle}`}
                />
              </TCell>
              <TCell className="px-2">
                <PostThumb src={p.thumbnail_url} className="h-11 w-8.5 rounded-xs" />
              </TCell>
              <TCell className="px-2">
                <Link
                  href={postHref(p.id)}
                  className="block truncate rounded-xs font-medium outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring"
                >
                  @{p.account.handle}
                </Link>
              </TCell>
              <TCell className="px-2">
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <Icon aria-hidden className="size-3.5 text-text-secondary" />
                  {LABELS.postFormat[p.format]}
                </span>
              </TCell>
              <TCell className="px-2 whitespace-nowrap text-text-secondary">{p.posted_at ? formatDay(p.posted_at) : '—'}</TCell>
              <TCell numeric className="px-2 whitespace-nowrap">
                <Metric value={p.views} metric="views" />
              </TCell>
              <TCell numeric className="px-2 whitespace-nowrap">
                <Metric value={p.likes} metric="likes" />
              </TCell>
              <TCell numeric className="px-2 whitespace-nowrap">
                <Metric value={p.comments} metric="comments" />
              </TCell>
              <TCell numeric className="px-2 whitespace-nowrap">
                <Metric value={p.shares} metric="shares" />
              </TCell>
              <TCell className="pr-2 pl-4">
                <OutlierBadge tier={p.outlier_tier} score={p.outlier_score} size="sm" />
              </TCell>
              <TCell className="px-2">
                <AnalysisBadge status={p.analysis_status} />
              </TCell>
              <TCell className="px-2 pr-4 text-caption text-text-secondary">
                {p.analysis_status === 'pending' ? (
                  <Skeleton className="h-1.5 w-full" />
                ) : (
                  <span className="line-clamp-2">{p.topic ?? '—'}</span>
                )}
              </TCell>
            </TRow>
          )
        })}
      </TBody>
    </Table>
  )
}
