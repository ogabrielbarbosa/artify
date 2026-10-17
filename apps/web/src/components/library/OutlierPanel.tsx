import { useId } from 'react'
import { NO_BASELINE_HINT, OutlierBadge } from '@/components/ui'
import { cn } from '@/lib/cn'
import { formatCompact } from '@/lib/format'
import { platformOf } from '@/lib/platform'
import type { PostDetailData } from '@/lib/queries/posts'

const BAR_MAX_PX = 80

function postsText(n: number) {
  return n === 1 ? '1 post anterior' : `${n} posts anteriores`
}

/** Mini-histograma: a métrica do score dos anteriores (cinza) e a deste post (lime), na mesma escala. */
function Histogram({ prior, current, unit }: { prior: number[]; current: number; unit: string }) {
  const max = Math.max(current, ...prior, 1)
  const height = (v: number) => `${Math.max(2, Math.round((v / max) * BAR_MAX_PX))}px`
  return (
    <div className="flex w-full max-w-80 flex-col gap-2 md:w-75 md:shrink-0">
      <div
        role="img"
        aria-label={`${unit} deste post comparadas às dos ${postsText(prior.length)}`}
        className="flex items-end gap-0.75"
        style={{ height: BAR_MAX_PX }}
      >
        {prior.map((v, i) => (
          <span key={i} className="flex-1 rounded-t-[2px] bg-accent-surface" style={{ height: height(v) }} />
        ))}
        <span className="flex-1 rounded-t-[2px] bg-brand" style={{ height: height(current) }} />
      </div>
      <div className="flex justify-between gap-2 text-micro">
        <span className="text-text-tertiary">{postsText(prior.length)}</span>
        <span className="font-medium text-brand">este post</span>
      </div>
    </div>
  )
}

/** Desempenho (mapa §4.2): selo grande "Viral · 5,2× a mediana", a base usada e o histograma da janela. */
export function OutlierPanel({ post }: { post: PostDetailData }) {
  const titleId = useId()
  const handle = `@${post.account.handle}`
  const hasBase = post.outlier_tier !== null
  const prior = post.priorValues
  const engagement = post.score_metric === 'engagement' || platformOf(post) === 'linkedin'
  const unit = engagement ? 'Pontos de engajamento' : 'Views'
  return (
    <section
      aria-labelledby={titleId}
      className={cn(
        'flex flex-col gap-5 rounded-lg border border-border p-6 md:flex-row md:items-end md:justify-between',
        hasBase ? 'bg-linear-to-br from-brand/10 via-surface to-surface' : 'bg-surface',
      )}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <h2 id={titleId} className="font-mono text-overline text-text-tertiary uppercase">
          Desempenho
        </h2>
        <OutlierBadge
          tier={post.outlier_tier}
          score={post.outlier_score}
          size="lg"
          metric={engagement ? 'engagement' : 'views'}
          className="self-start"
        />
        {hasBase ? (
          <p className="text-body text-text-secondary">
            Comparado aos {postsText(prior.length)} de {handle}.
            {post.baseline_median !== null && (
              <> Mediana da conta: {formatCompact(post.baseline_median)} {engagement ? 'pontos de engajamento (curtidas + 2× comentários + 3× compartilhamentos)' : 'views'}.</>
            )}
          </p>
        ) : (
          <p className="text-body text-text-secondary">
            {post.scoreValue === null ? `${engagement ? 'O engajamento' : 'As views'} deste post não estão disponíveis.` : NO_BASELINE_HINT}
          </p>
        )}
      </div>
      {hasBase && post.scoreValue !== null && prior.length > 0 && (
        <Histogram prior={prior} current={post.scoreValue} unit={unit} />
      )}
    </section>
  )
}
