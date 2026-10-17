import type { LucideIcon } from 'lucide-react'
import { Eye, Heart, MessageCircle, RefreshCw, Send } from 'lucide-react'
import { Metric } from '@/components/ui'
import { cn } from '@/lib/cn'
import { platformOf } from '@/lib/platform'
import { formatCompact, formatRelative, type Metric as MetricKind } from '@/lib/format'
import type { PostDetailData, PostSnapshotPoint } from '@/lib/queries/posts'

const ITEMS: { metric: MetricKind; label: string; icon: LucideIcon }[] = [
  { metric: 'views', label: 'Views', icon: Eye },
  { metric: 'likes', label: 'Curtidas', icon: Heart },
  { metric: 'comments', label: 'Comentários', icon: MessageCircle },
  { metric: 'shares', label: 'Shares', icon: Send },
]

const REACTION_LABEL: Record<string, string> = {
  LIKE: 'Gostei',
  PRAISE: 'Parabéns',
  EMPATHY: 'Apoio',
  INTEREST: 'Genial',
  APPRECIATION: 'Torcida',
  ENTERTAINMENT: 'Engraçado',
}

/** Reações do LinkedIn por tipo (`platform_data.reactions`), da mais usada para a menos, só as com contagem. */
export function reactionsOf(post: PostDetailData): { type: string; label: string; count: number }[] {
  const raw = post.platform_data?.reactions
  if (!raw || typeof raw !== 'object') return []
  return Object.entries(raw as Record<string, unknown>)
    .flatMap(([type, count]) => (typeof count === 'number' && count > 0 ? [{ type, label: REACTION_LABEL[type.toUpperCase()] ?? type, count }] : []))
    .sort((a, b) => b.count - a.count)
}

const DAY_MS = 86_400_000
/** As medições são diárias, mas não no mesmo minuto: "24 h atrás" aceita a de ~20 h antes. */
const DAY_TOLERANCE_MS = 4 * 3_600_000

/**
 * Quanto a métrica cresceu nas últimas 24 h, pelos snapshots (última medição contra a de um dia antes).
 * `null` sem duas medições não nulas com um dia entre elas.
 */
export function growthIn24h(snapshots: PostSnapshotPoint[], metric: MetricKind): number | null {
  const points = snapshots.filter((s) => s[metric] !== null)
  const last = points[points.length - 1]
  if (!last) return null
  const cutoff = Date.parse(last.captured_at) - DAY_MS + DAY_TOLERANCE_MS
  const before = points.findLast((s) => Date.parse(s.captured_at) <= cutoff)
  if (!before) return null
  return last[metric]! - before[metric]!
}

function updatedText(at: string): string {
  const rel = formatRelative(at)
  return rel === 'agora' || rel.startsWith('há') ? `Métricas atualizadas ${rel}` : `Métricas atualizadas em ${rel}`
}

/** Views, curtidas, comentários e shares (nulo → "—" com a dica), o crescimento em 24 h e "atualizadas há X". */
export function PostMetrics({ post }: { post: PostDetailData }) {
  // O LinkedIn não expõe views: três métricas, com "Compartilhamentos" por extenso.
  const linkedin = platformOf(post) === 'linkedin'
  const items = linkedin
    ? ITEMS.filter((i) => i.metric !== 'views').map((i) => (i.metric === 'shares' ? { ...i, label: 'Compartilhamentos' } : i))
    : ITEMS
  const reactions = linkedin ? reactionsOf(post) : []
  return (
    <div className="flex flex-col gap-2">
      <dl
        className={cn(
          'grid overflow-hidden rounded-lg border border-border bg-surface',
          linkedin ? 'grid-cols-3' : 'grid-cols-2 md:grid-cols-4',
        )}
      >
        {items.map(({ metric, label, icon: Icon }, i) => {
          const growth = post[metric] === null ? null : growthIn24h(post.snapshots, metric)
          return (
            <div
              key={metric}
              // Divisórias: 2×2 no celular, uma faixa de 4 a partir do md.
              className={cn(
                'flex min-w-0 flex-col gap-2 border-border p-5',
                linkedin
                  ? i > 0 && 'border-l'
                  : cn(i % 2 === 1 && 'border-l', i >= 2 && 'border-t md:border-t-0', i === 2 && 'md:border-l'),
              )}
            >
              <dt className="inline-flex items-center gap-1.5 text-caption text-text-secondary">
                <Icon aria-hidden className="size-3.5" />
                {label}
              </dt>
              <dd className="font-display text-[28px] leading-8 font-medium tracking-[-0.6px] text-text-primary">
                <Metric value={post[metric]} metric={metric} />
              </dd>
              {growth !== null && growth > 0 && (
                <dd className="text-caption text-outlier-hit">+{formatCompact(growth)} em 24 h</dd>
              )}
            </div>
          )
        })}
      </dl>
      {reactions.length > 0 && (
        <p aria-label="Reações" className="flex flex-wrap gap-x-3 gap-y-1 text-caption text-text-secondary">
          {reactions.map((r) => (
            <span key={r.type}>
              {r.label} {formatCompact(r.count)}
            </span>
          ))}
        </p>
      )}
      {post.metrics_updated_at && (
        <p className="inline-flex items-center gap-1.5 self-end text-caption text-text-tertiary">
          <RefreshCw aria-hidden className="size-3.5" />
          {updatedText(post.metrics_updated_at)}
        </p>
      )}
    </div>
  )
}
