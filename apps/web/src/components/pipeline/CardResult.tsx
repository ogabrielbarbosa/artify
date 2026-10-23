'use client'

import { OutlierBadge } from '@/components/ui'
import { formatCompact, formatRelative } from '@/lib/format'
import { cardResultOf, type PublishedPostResult } from '@/lib/pipeline'

/** Bloco "Resultado" do editor: quanto o post ligado rendeu (A — ciclo de aprendizado). */
export function CardResult({ post, now = new Date() }: { post: PublishedPostResult; now?: Date }) {
  const r = cardResultOf(post, now)
  const n = (v: number | null) => (v === null ? '—' : formatCompact(v))
  return (
    <section aria-label="Resultado" className="flex min-w-0 flex-col items-start gap-1.5 text-body text-text-primary">
      <div className="flex flex-wrap items-center gap-2">
        <OutlierBadge tier={r.tier} score={r.score} metric={r.metric} />
        {r.metric === 'views' ? (
          <span className="font-medium">{`${n(r.value)} views`}</span>
        ) : (
          <span className="font-medium">{`Engajamento ${n(r.value)}`}</span>
        )}
        {r.postedAt && <span className="text-caption text-text-tertiary">{`publicado ${formatRelative(r.postedAt, now)}`}</span>}
      </div>
      {r.metric === 'engagement' && (
        <span className="text-caption text-text-secondary">
          {`Curtidas ${n(r.likes)} · Comentários ${n(r.comments)} · Compartilhamentos ${n(r.shares)}`}
        </span>
      )}
      {r.maturing && <span className="text-caption text-text-secondary">Ainda medindo: o número sobe até uns 14 dias</span>}
      {r.score === null && (
        <span className="text-caption text-text-secondary">Poucos posts anteriores para comparar (precisa de 5)</span>
      )}
    </section>
  )
}
