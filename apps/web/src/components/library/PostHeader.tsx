'use client'

import { ArrowUpRight, CalendarDays, Pin, Play, Timer } from 'lucide-react'
import { Avatar, FORMAT_ICONS, FormatBadge, PlatformIcon, SourceBadge } from '@/components/ui'
import { avatarUrl } from '@/lib/avatar'
import { cn } from '@/lib/cn'
import { formatDateTime, formatDuration, mediaKind } from '@/lib/format'
import { LABELS } from '@/lib/labels'
import { accountLabel, PLATFORM_LABEL, platformOf } from '@/lib/platform'
import type { PostDetailData } from '@/lib/queries/posts'
import { PostThumb } from './PostCard'

/** Proporção da capa pela mídia: vídeo vertical (Reel) ou horizontal (LinkedIn), documento e imagem em retrato. */
function coverRatio(post: PostDetailData): string {
  if (post.format === 'reel') return 'aspect-[9/16]'
  if (post.format === 'video') return 'aspect-video'
  return 'aspect-[4/5]'
}

/** Capa grande (clicável → o post na rede), com formato, duração e "Abrir no Instagram/LinkedIn". */
export function PostCover({ post }: { post: PostDetailData }) {
  const platform = platformOf(post)
  const isVideo = mediaKind(platform, post.format) === 'video'
  const unavailable = post.platform_data?.video_unavailable === true
  const body = (
    <>
      <PostThumb src={post.thumbnail_url} className="absolute inset-0 size-full" />
      <div className="absolute inset-0 flex flex-col justify-between p-4">
        <div className="flex items-center justify-between gap-2">
          <FormatBadge format={post.format} />
          {isVideo && post.duration_seconds !== null && (
            <span className="rounded-[4px] bg-scrim px-1.5 py-0.5 font-mono text-micro text-text-primary">
              {formatDuration(post.duration_seconds)}
            </span>
          )}
        </div>
        {isVideo && !unavailable && (
          <span
            aria-hidden
            className="grid size-14 place-items-center self-center rounded-full border border-border-strong bg-scrim text-text-primary"
          >
            <Play className="size-5" />
          </span>
        )}
        {isVideo && unavailable && (
          <span className="self-center rounded-pill bg-scrim px-3 py-1 text-caption text-text-primary">Vídeo indisponível</span>
        )}
        {post.url ? (
          <span className="inline-flex h-10 items-center justify-center gap-2 rounded-pill border border-border-strong bg-scrim text-body font-medium text-text-primary">
            <PlatformIcon platform={platform} className="size-4" />
            Abrir no {PLATFORM_LABEL[platform]}
            <ArrowUpRight aria-hidden className="size-3.5" />
          </span>
        ) : (
          <span />
        )}
      </div>
    </>
  )
  const box = cn(
    'relative block w-full overflow-hidden rounded-lg border border-border bg-muted',
    coverRatio(post),
  )
  if (!post.url) return <div className={box}>{body}</div>
  return (
    <a
      href={post.url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Abrir o post de ${accountLabel({ platform, handle: post.account.handle })} no ${PLATFORM_LABEL[platform]}`}
      className={cn(box, 'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring')}
    >
      {body}
    </a>
  )
}

/** @ e avatar da conta, tipo de conta, "Fixado" e a linha de formato · data e hora · duração (só Reel). */
export function PostIdentity({ post }: { post: PostDetailData }) {
  const platform = platformOf(post)
  const handle = accountLabel({ platform, handle: post.account.handle })
  const data = post.platform_data
  const pages = typeof data?.page_count === 'number' ? data.page_count : null
  const documentTitle = typeof data?.document_title === 'string' ? data.document_title : null
  const FormatIcon = FORMAT_ICONS[post.format]
  return (
    <div className="flex min-w-0 items-center gap-3.5">
      <Avatar name={handle} src={avatarUrl(post.account.avatar_path)} size={48} />
      <div className="flex min-w-0 flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="min-w-0 truncate font-display text-section font-medium text-text-primary">{handle}</h2>
          <SourceBadge sourceType={post.account.kind} label={LABELS.accountKind[post.account.kind]} />
          {post.is_pinned && (
            <span className="inline-flex h-5.5 items-center gap-1.25 rounded-xs border border-brand-border bg-brand-muted px-1.75 text-micro font-medium text-brand">
              <Pin aria-hidden className="size-2.75" />
              Fixado
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-text-secondary">
          <span className="inline-flex items-center gap-1.5">
            <FormatIcon aria-hidden className="size-3.5" />
            {LABELS.postFormat[post.format]}
          </span>
          {post.posted_at && (
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays aria-hidden className="size-3.5" />
              {formatDateTime(post.posted_at)}
            </span>
          )}
          {mediaKind(platform, post.format) === 'video' && post.duration_seconds !== null && (
            <span className="inline-flex items-center gap-1.5">
              <Timer aria-hidden className="size-3.5" />
              Duração {formatDuration(post.duration_seconds)}
            </span>
          )}
          {post.format === 'document' && (documentTitle || pages !== null) && (
            <span className="inline-flex min-w-0 items-center gap-1.5">
              {[documentTitle, pages === null ? null : pages === 1 ? '1 página' : `${pages} páginas`].filter(Boolean).join(' · ')}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}
