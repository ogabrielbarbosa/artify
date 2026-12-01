'use client'

import { CalendarClock, ExternalLink, LoaderCircle, Send, X } from 'lucide-react'
import Link from 'next/link'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { checkPublishable, composePublishText, type PublishPlatform } from '@repo/db/publishing'
import { Alert, Button, ConfirmDialog, useToast } from '@/components/ui'
import { ApiError, apiFetch } from '@/lib/api'
import { fromSaoPauloLocal, toSaoPauloLocal } from '@/lib/format'
import { LABELS, type CardFormat, type PlatformName } from '@/lib/labels'
import type { CardMediaItem } from '@/lib/queries/card-media'
import { useActiveJobs } from '@/lib/queries/jobs'
import type { NetworkConnection } from '@/lib/queries/networks'
import { pipelineKey, type PublishStatus } from '@/lib/queries/pipeline'

const STATUS_TEXT: Record<PublishStatus, string> = {
  none: 'Não agendado',
  scheduled: 'Agendado',
  publishing: 'Publicando…',
  published: 'Publicado',
  failed: 'Falhou',
}

/** Rótulo do código de erro da publicação. */
export const PUBLISH_ERROR_LABELS: Record<string, string> = {
  not_connected: 'Rede não conectada',
  connection_expired: 'Conexão vencida',
  not_publishable: 'Card incompleto',
  canvas_not_exported: 'Imagens do Canva desatualizadas',
  media_rejected: 'Mídia recusada pela rede',
  container_error: 'O Instagram não processou a mídia',
  container_expired: 'O container do Instagram venceu',
  processing_timeout: 'A rede demorou demais para processar',
  rate_limited: 'Limite de publicações',
  missed_schedule: 'Horário perdido',
  publish_unconfirmed: 'Não deu para confirmar se saiu',
  retries_exhausted: 'Falhou depois de 3 tentativas',
  not_configured: 'Publicação indisponível neste ambiente',
  internal: 'Erro interno',
}

const sp = (iso: string) => {
  const l = toSaoPauloLocal(iso)
  return `${l.slice(8, 10)}/${l.slice(5, 7)} ${l.slice(11, 16)}`
}

export type PublishCard = {
  id: string
  title: string
  platform: PlatformName
  format: CardFormat
  content: unknown
  planned_for: string | null
  publish_status: PublishStatus
  publish_error_code: string | null
  publish_error: string | null
  published_at: string | null
  published_url: string | null
  publish_job_id: string | null
}

type Action = { kind: 'publish' } | { kind: 'schedule'; plannedFor: string }

/**
 * Bloco "Publicação" do editor: selo, pendências do `checkPublishable`, publicar
 * agora, agendar, cancelar e tentar de novo, sempre com confirmação. Acompanha
 * o job pelo Realtime e relê o card quando ele termina.
 */
export function PublishBlock({
  companyId,
  card,
  media,
  connection,
  onChanged,
}: {
  companyId: string
  card: PublishCard
  media: CardMediaItem[]
  connection: NetworkConnection | null
  /** Depois de agendar/publicar ou quando o job termina: relê o card (o `updated_at` mudou). */
  onChanged: () => Promise<void> | void
}) {
  const { toast } = useToast()
  const qc = useQueryClient()
  /** Relê o card e o quadro (o selo do card mudou). */
  const changed = async () => {
    await onChanged()
    await qc.invalidateQueries({ queryKey: pipelineKey(companyId) })
  }
  const [pending, setPending] = useState<Action | null>(null)
  const [askDate, setAskDate] = useState(false)
  const [date, setDate] = useState(card.planned_for ? toSaoPauloLocal(card.planned_for) : '')
  const [checked, setChecked] = useState(false)
  const [loading, setLoading] = useState(false)
  const { jobs } = useActiveJobs(companyId)
  const seenJob = useRef(false)

  const status = card.publish_status
  // O job some da lista de ativos ao terminar: relê o card.
  useEffect(() => {
    if (status !== 'publishing' || !card.publish_job_id) return
    const active = jobs.some((j) => j.id === card.publish_job_id)
    if (active) seenJob.current = true
    else if (seenJob.current) {
      seenJob.current = false
      void onChanged()
      void qc.invalidateQueries({ queryKey: pipelineKey(companyId) })
    }
  }, [jobs, status, card.publish_job_id, onChanged, qc, companyId])

  const platform = card.platform as PublishPlatform
  const check = checkPublishable(
    { platform, format: card.format, content: card.content, title: card.title },
    media.map((m) => ({ kind: m.kind, mime: m.mime, bytes: m.bytes, durationSeconds: m.duration_seconds, status: m.status })),
  )
  const canPublish = Boolean(connection?.can_publish && connection.status === 'active')
  const unconfirmed = status === 'failed' && card.publish_error_code === 'publish_unconfirmed'
  const net = LABELS.platform[card.platform]
  const text = composePublishText(platform, card.format, (card.content ?? {}) as Record<string, unknown>)
  const firstLines = text.split('\n').filter(Boolean).slice(0, 2).join(' · ')
  const readyMedia = media.filter((m) => m.status === 'ready').length

  async function run(a: Action) {
    setLoading(true)
    try {
      if (a.kind === 'publish') {
        await apiFetch(`/v1/pipeline/${card.id}/publish`, { method: 'POST', json: unconfirmed ? { force: true } : {} })
        toast({ tone: 'success', title: `Publicando no ${net}` })
      } else {
        const r = await apiFetch<{ warnings: string[] }>(`/v1/pipeline/${card.id}/schedule`, {
          method: 'POST',
          json: { plannedFor: a.plannedFor },
        })
        toast({ tone: 'success', title: `Agendado para ${sp(a.plannedFor)}`, ...(r.warnings[0] ? { description: r.warnings.join('; ') } : {}) })
      }
      setPending(null)
      await changed()
    } catch (err) {
      toast({ tone: 'error', title: 'Não deu para publicar', description: err instanceof ApiError ? err.message : 'Tente de novo' })
    } finally {
      setLoading(false)
    }
  }

  async function cancel() {
    setLoading(true)
    try {
      await apiFetch(`/v1/pipeline/${card.id}/schedule`, { method: 'DELETE' })
      await changed()
    } catch (err) {
      toast({ tone: 'error', title: 'Não deu para cancelar', description: err instanceof ApiError ? err.message : 'Tente de novo' })
    } finally {
      setLoading(false)
    }
  }

  const scheduleAt = (local: string) => {
    if (!local) return setAskDate(true)
    setPending({ kind: 'schedule', plannedFor: fromSaoPauloLocal(local) })
  }

  return (
    <section aria-label="Publicação" className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <h3 className="text-body font-medium text-text-primary">Publicação</h3>
        <span data-testid="publish-status" className="rounded-pill border border-border px-2 py-0.5 text-caption text-text-secondary">
          {status === 'publishing' && <LoaderCircle aria-hidden className="mr-1 inline size-3 animate-spin" />}
          {STATUS_TEXT[status]}
          {status === 'scheduled' && card.planned_for ? ` · ${sp(card.planned_for)}` : ''}
        </span>
      </div>

      {status === 'published' && (
        <p className="flex items-center gap-2 text-caption text-text-secondary">
          {card.published_at ? `Publicado em ${sp(card.published_at)}` : 'Publicado'}
          {card.published_url && (
            <a href={card.published_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">
              Ver na rede <ExternalLink className="size-3" />
            </a>
          )}
        </p>
      )}

      {status === 'failed' && (
        <Alert
          tone="error"
          title={PUBLISH_ERROR_LABELS[card.publish_error_code ?? ''] ?? 'A publicação falhou'}
          description={card.publish_error ?? undefined}
        />
      )}

      {status !== 'published' && status !== 'publishing' && (
        <>
          {!canPublish && (
            <p className="text-caption text-text-secondary">
              O {net} não está conectado para publicar.{' '}
              <Link href="/conexoes" className="underline underline-offset-2">
                Conectar em Minhas redes
              </Link>
            </p>
          )}
          {check.problems.length > 0 && (
            <ul aria-label="Pendências" className="list-disc pl-5 text-caption text-text-secondary">
              {check.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {unconfirmed && (
            <label className="flex items-center gap-2 text-caption text-text-primary">
              <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
              Conferi e o post não saiu
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              icon={Send}
              size="sm"
              disabled={!canPublish || !check.ok || (unconfirmed && !checked)}
              onClick={() => setPending({ kind: 'publish' })}
            >
              {status === 'failed' ? 'Tentar de novo' : 'Publicar agora'}
            </Button>
            {status === 'scheduled' ? (
              <Button variant="outline" size="sm" icon={X} loading={loading} onClick={() => void cancel()}>
                Cancelar agendamento
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                icon={CalendarClock}
                disabled={!canPublish || !check.ok || unconfirmed}
                onClick={() => scheduleAt(card.planned_for ? toSaoPauloLocal(card.planned_for) : '')}
              >
                {card.planned_for ? `Agendar para ${sp(card.planned_for)}` : 'Agendar'}
              </Button>
            )}
          </div>
          {askDate && (
            <div className="flex items-center gap-2">
              <input
                type="datetime-local"
                aria-label="Data da publicação"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="h-9 rounded-md border border-input-border bg-input px-2 text-body max-md:h-10 max-md:text-body-lg"
              />
              <Button size="sm" disabled={!date} onClick={() => (setAskDate(false), scheduleAt(date))}>
                Continuar
              </Button>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(o) => !o && setPending(null)}
        title={pending?.kind === 'schedule' ? `Agendar no ${net}?` : `Publicar agora no ${net}?`}
        description="O post sai na sua conta, à vista de todos."
        confirmLabel={pending?.kind === 'schedule' ? 'Agendar' : 'Publicar'}
        loading={loading}
        onConfirm={() => pending && void run(pending)}
      >
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-caption">
          <dt className="text-text-tertiary">Rede</dt>
          <dd>{net}</dd>
          <dt className="text-text-tertiary">Conta</dt>
          <dd>{connection?.username ? `@${connection.username}` : (connection?.display_name ?? '—')}</dd>
          <dt className="text-text-tertiary">Formato</dt>
          <dd>{LABELS.cardFormat[card.format]}</dd>
          <dt className="text-text-tertiary">Legenda</dt>
          <dd className="line-clamp-2">{firstLines || '(vazia)'}</dd>
          <dt className="text-text-tertiary">Mídia</dt>
          <dd>{readyMedia} arquivo(s)</dd>
          <dt className="text-text-tertiary">Horário</dt>
          <dd>{pending?.kind === 'schedule' ? sp(pending.plannedFor) : 'agora'}</dd>
        </dl>
        {check.warnings.length > 0 && <p className="mt-2 text-caption text-text-secondary">Aviso: {check.warnings.join('; ')}</p>}
      </ConfirmDialog>
    </section>
  )
}
