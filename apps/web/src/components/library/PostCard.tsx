'use client'

import { Eye, Heart, ImageOff, Link2, LoaderCircle, MessageCircle, RotateCw, Send, X } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Badge, Button, Checkbox, FormatBadge, Metric, OutlierBadge, PlatformIcon, Progress, Skeleton, type BadgeTone } from '@/components/ui'
import { cn } from '@/lib/cn'
import { formatDuration, formatRelative, mediaKind, type Metric as MetricKind } from '@/lib/format'
import { jobErrorLabel, LABELS, type AnalysisStatus } from '@/lib/labels'
import type { JobRow } from '@/lib/queries/jobs'
import { accountLabel, platformOf, usePlatformFilter, withPlatform } from '@/lib/platform'
import { useJob, type PostListItem } from '@/lib/queries/posts'
import { useWorkspace } from '@/lib/workspace'

export const postHref = (id: string) => `/biblioteca/post/${encodeURIComponent(id)}`

/** Link do post mantendo a rede do seletor global (`?rede=`). */
export function usePostHref(): (id: string) => string {
  const platform = usePlatformFilter()
  return (id) => withPlatform(postHref(id), platform)
}

const analysisTone: Record<AnalysisStatus, BadgeTone> = { done: 'success', pending: 'warning', failed: 'error' }

export function AnalysisBadge({ status }: { status: AnalysisStatus }) {
  return (
    <Badge tone={analysisTone[status]} size="sm">
      {LABELS.analysisStatus[status]}
    </Badge>
  )
}

/** Capa do post: a URL do Instagram expira, então cai num placeholder no `onError`. */
export function PostThumb({ src, className }: { src: string | null; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (!src || failed === src) {
    return (
      <div aria-hidden className={cn('grid place-items-center bg-accent-surface text-text-tertiary', className)}>
        <ImageOff className="size-5" />
      </div>
    )
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- capa externa (CDN do Instagram), sem otimização do Next.
    <img
      src={src}
      alt=""
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(src)}
      className={cn('object-cover', className)}
    />
  )
}

const metricIcons = { views: Eye, likes: Heart, comments: MessageCircle, shares: Send } as const
const metricNames: Record<keyof typeof metricIcons, string> = {
  views: 'Views',
  shares: 'Compartilhamentos',
  likes: 'Curtidas',
  comments: 'Comentários',
}

function MetricItem({ metric, value }: { metric: keyof typeof metricIcons & MetricKind; value: number | null }) {
  const Icon = metricIcons[metric]
  return (
    <span role="group" aria-label={metricNames[metric]} className="relative z-10 inline-flex items-center gap-1">
      <Icon aria-hidden className="size-3.25 text-text-secondary" />
      <Metric value={value} metric={metric} className="text-caption font-medium text-text-secondary-fg" />
    </span>
  )
}

export type PostCardProps = {
  post: PostListItem
  /** Seleção múltipla (Biblioteca); sem `onSelectedChange` o card não tem caixa. */
  selected?: boolean
  onSelectedChange?: (selected: boolean) => void
  /** Com algo selecionado a caixa fica sempre visível (não só no hover). */
  selecting?: boolean
  onRetry?: () => void
  retrying?: boolean
  /** @ em destaque (lime): Outliers recentes do Dashboard, onde se misturam meus posts e dos rivais. */
  highlightHandle?: boolean
  /** Em "Todas" (rede global sem filtro) o card leva o ícone da rede do post. */
  showPlatform?: boolean
  className?: string
}

/** Texto do post no lugar da capa (LinkedIn de texto não tem imagem). */
function TextCover({ text, className }: { text: string | null | undefined; className?: string }) {
  return (
    <div className={cn('overflow-hidden bg-accent-surface p-4 pt-12', className)}>
      <p className="line-clamp-8 text-sm break-words whitespace-pre-line text-text-secondary">{text?.trim() || 'Post sem texto.'}</p>
    </div>
  )
}

/** Card de post (mapa §0): capa, formato, outlier, @, data, métricas e a linha de análise. */
export function PostCard({
  post,
  selected = false,
  onSelectedChange,
  selecting,
  onRetry,
  retrying,
  highlightHandle,
  showPlatform,
  className,
}: PostCardProps) {
  const platform = platformOf(post)
  const handle = accountLabel({ platform, handle: post.account.handle })
  const kind = mediaKind(platform, post.format)
  const href = usePostHref()(post.id)
  const date = post.posted_at ? formatRelative(post.posted_at) : null
  return (
    <article
      aria-label={[handle, LABELS.postFormat[post.format], date].filter(Boolean).join(' · ')}
      className={cn(
        'group relative flex flex-col overflow-hidden rounded-md border bg-surface transition-colors',
        selected ? 'border-brand-lime/60' : 'border-border hover:border-border-strong',
        className,
      )}
    >
      <div className="relative h-70 shrink-0">
        {kind === 'text' && !post.thumbnail_url ? (
          <TextCover text={post.caption} className="absolute inset-0 size-full" />
        ) : (
          <PostThumb src={post.thumbnail_url} className="absolute inset-0 size-full" />
        )}
        <div className="absolute inset-0 flex flex-col justify-between p-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {onSelectedChange && (
                <span
                  className={cn(
                    'relative z-10 grid size-6 place-items-center rounded-xs bg-scrim',
                    !selected && !selecting && 'opacity-0 group-focus-within:opacity-100 group-hover:opacity-100',
                  )}
                >
                  <Checkbox
                    checked={selected}
                    onCheckedChange={(v) => onSelectedChange(v === true)}
                    aria-label={`Selecionar post de ${handle}`}
                  />
                </span>
              )}
              <FormatBadge format={post.format} />
            </div>
            <span className="relative z-10">
              <OutlierBadge
                tier={post.outlier_tier}
                score={post.outlier_score}
                size="sm"
                metric={post.score_metric ?? undefined}
                compact
              />
            </span>
          </div>
          {kind === 'video' && post.duration_seconds !== null && (
            <span className="self-end rounded-[4px] bg-scrim px-1.5 py-0.5 font-mono text-micro text-text-primary">
              {formatDuration(post.duration_seconds)}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-2.5 p-3">
        <div className="flex items-center justify-between gap-2">
          <Link
            href={href}
            className={cn(
              'min-w-0 truncate rounded-xs text-sm font-medium outline-none after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-ring',
              highlightHandle ? 'text-brand' : 'text-text-primary',
            )}
          >
            {showPlatform && (
              <PlatformIcon platform={platform} className="mr-1.5 inline size-3.5 align-[-2px] text-text-secondary" />
            )}
            {handle}
          </Link>
          {date && <span className="shrink-0 text-caption text-text-tertiary">{date}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {platform === 'instagram' && <MetricItem metric="views" value={post.views} />}
          <MetricItem metric="likes" value={post.likes} />
          <MetricItem metric="comments" value={post.comments} />
          {platform === 'linkedin' && <MetricItem metric="shares" value={post.shares} />}
        </div>
        <div className="flex min-h-5 items-center justify-between gap-2">
          {post.analysis_status === 'pending' ? (
            <Skeleton className="h-3 w-28" />
          ) : post.analysis_status === 'failed' && onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              disabled={retrying}
              className="relative z-10 inline-flex cursor-pointer items-center gap-1.5 rounded-xs text-caption font-medium text-text-primary outline-none hover:underline focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
            >
              <RotateCw aria-hidden className={cn('size-3.5', retrying && 'animate-spin')} />
              Tentar de novo
            </button>
          ) : (
            <span className="line-clamp-2 min-w-0 text-caption text-text-secondary">{post.topic ?? ''}</span>
          )}
          <AnalysisBadge status={post.analysis_status} />
        </div>
      </div>
    </article>
  )
}

/** Link em análise: o que ele já é para a pessoa. */
export type PendingLink = { jobId: string; url: string; startedAt: string }

function shortUrl(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/, '')
}

/**
 * Card provisório de um link em análise (mapa §4.1). O progresso vem do Realtime de `job`;
 * quando o post já existe (o job ganhou `total`) ou o job terminou, ele sai e o card real assume.
 */
export function ProvisionalPostCard({
  link,
  activeJob,
  onFound,
  onDismiss,
}: {
  link: PendingLink
  activeJob: JobRow | undefined
  onFound: () => void
  onDismiss: () => void
}) {
  const { companyId } = useWorkspace()
  const version = activeJob ? `${activeJob.status}:${activeJob.progress}:${activeJob.total ?? ''}` : 'gone'
  const tracked = useJob(companyId, link.jobId, version)
  const job = activeJob ?? tracked.data ?? null
  const found = job !== null && (job.status === 'succeeded' || (job.status === 'running' && job.total !== null))
  const failed = job?.status === 'failed'

  const reported = useRef(false)
  useEffect(() => {
    if (found && !reported.current) {
      reported.current = true
      onFound()
    }
  }, [found, onFound])

  let title: ReactNode = 'Analisando link…'
  let step = job ? LABELS.jobStatus[job.status] : LABELS.jobStatus.queued
  if (failed) {
    title = jobErrorLabel('analyze_url', 'error' in job ? job.error : null) ?? 'Não deu para analisar esse link'
    step = LABELS.jobStatus.failed
  }

  return (
    <article
      aria-label={`Link em análise: ${shortUrl(link.url)}`}
      aria-busy={!failed}
      className="flex flex-col overflow-hidden rounded-md border border-border-strong bg-surface"
    >
      <div className="relative grid h-70 shrink-0 place-items-center bg-muted">
        {failed ? (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              icon={X}
              aria-label="Dispensar"
              onClick={onDismiss}
              className="absolute top-2.5 right-2.5"
            />
            <span className="text-sm text-error">Falhou</span>
          </>
        ) : (
          <div className="flex flex-col items-center gap-3 text-text-secondary">
            <LoaderCircle aria-hidden className="size-5 animate-spin text-text-primary" />
            <span className="text-caption">Buscando post…</span>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-2.5 p-3">
        <div className="flex items-center gap-1.5">
          <Link2 aria-hidden className="size-3.5 shrink-0 text-text-secondary" />
          <span className="min-w-0 flex-1 truncate font-mono text-micro text-text-secondary">{shortUrl(link.url)}</span>
          <span className="shrink-0 text-caption text-text-tertiary">{formatRelative(link.startedAt)}</span>
        </div>
        <span className={cn('text-sm font-medium', failed ? 'text-error' : 'text-text-primary')}>{title}</span>
        {!failed && <Progress value={0} max={null} label="Progresso da análise do link" variant="job" />}
        <span className="text-caption text-text-tertiary">{step}</span>
      </div>
    </article>
  )
}
