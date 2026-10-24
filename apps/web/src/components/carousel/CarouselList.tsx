'use client'

import { useQuery } from '@tanstack/react-query'
import { GalleryHorizontal, Plus, Sparkles } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { Badge, Button, EmptyState, PlatformIcon, Skeleton } from '@/components/ui'
import type { CardStatus } from '@/lib/labels'
import { usePlatformFilter } from '@/lib/platform'
import { carouselEditorApi, type CarouselEditorApi, type CarouselListRow } from '@/lib/queries/carousel-editor'
import { useWorkspace } from '@/lib/workspace'
import { FromContentDialog, NewBlankDialog } from './NewCarouselDialog'

const STATUS: { value: CardStatus; label: string }[] = [
  { value: 'idea', label: 'Ideia' },
  { value: 'script', label: 'Roteiro' },
  { value: 'ready', label: 'Pronto' },
  { value: 'published', label: 'Publicado' },
]
const RENDER_BADGE = {
  none: { label: 'Sem imagens', tone: 'neutral' },
  fresh: { label: 'Atualizadas', tone: 'success' },
  stale: { label: 'Desatualizadas', tone: 'warning' },
} as const

function Thumb({ row, api }: { row: CarouselListRow; api: CarouselEditorApi }) {
  const url = useQuery({ queryKey: ['carousel-thumb', row.thumbPath], queryFn: () => api.thumbUrl(row.thumbPath!), enabled: Boolean(row.thumbPath), staleTime: 300_000 })
  return (
    <div className="grid aspect-[4/5] w-16 shrink-0 place-items-center overflow-hidden rounded-sm border border-border bg-muted">
      {url.data ? <img src={url.data} alt="" className="size-full object-cover" /> : <GalleryHorizontal aria-hidden className="size-5 text-text-tertiary" />}
    </div>
  )
}

/** Tela Carrosséis (H): os carrosséis (Instagram) e documentos (LinkedIn) da pipeline, para abrir no editor. */
export function CarouselList({ api = carouselEditorApi }: { api?: CarouselEditorApi }) {
  const { companyId } = useWorkspace()
  const platform = usePlatformFilter()
  const [statuses, setStatuses] = useState<CardStatus[]>(['script', 'ready'])
  const [dialog, setDialog] = useState<'blank' | 'from' | null>(null)
  const list = useQuery({ queryKey: ['carousel-list', companyId, platform, statuses], queryFn: () => api.list(companyId, { platform, statuses }), refetchInterval: 30_000 })
  const toggle = (s: CardStatus) =>
    setStatuses((cur) =>
      cur.includes(s)
        ? cur.length > 1
          ? cur.filter((x) => x !== s)
          : cur // o último fica: a busca nunca vai sem status
        : STATUS.map((x) => x.value).filter((x) => x === s || cur.includes(x)),
    )

  return (
    <div className="flex flex-col gap-5 px-4 pt-5 pb-12 md:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Status">
          {STATUS.map((s) => (
            <button
              key={s.value}
              type="button"
              aria-pressed={statuses.includes(s.value)}
              onClick={() => toggle(s.value)}
              className="rounded-full border border-border px-3 py-1 text-sm text-text-secondary aria-pressed:border-brand-border aria-pressed:bg-brand-muted aria-pressed:text-text-primary"
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" icon={Sparkles} onClick={() => setDialog('from')}>
            A partir de um conteúdo
          </Button>
          <Button icon={Plus} onClick={() => setDialog('blank')}>
            Novo carrossel
          </Button>
        </div>
      </div>

      {list.isPending ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
      ) : list.data && list.data.length === 0 ? (
        <EmptyState
          icon={GalleryHorizontal}
          title="Nenhum carrossel por aqui"
          description="Crie um carrossel ou documento novo, ou transforme um conteúdo pronto. Com o editor aberto, peça ao seu assistente para escrever: os slides aparecem aqui ao vivo."
          action={
            <Button variant="secondary" asChild>
              <Link href="/pipeline">Ir para a pipeline</Link>
            </Button>
          }
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {(list.data ?? []).map((r) => {
            // A lista só traz atividade do MCP do último minuto (CLAUDE_ACTIVE_MS) e se atualiza a cada 30 s.
            const live = Boolean(r.lastMcpAt)
            const badge = RENDER_BADGE[r.render]
            return (
              <li key={r.id}>
                <Link
                  href={`/carrosseis/${r.id}`}
                  className="flex items-center gap-4 rounded-md border border-border bg-surface p-3 hover:border-border-strong"
                >
                  <Thumb row={r} api={api} />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="truncate font-medium text-text-primary">{r.title}</span>
                    <span className="flex flex-wrap items-center gap-2 text-caption text-text-tertiary">
                      <PlatformIcon platform={r.platform} className="size-3.5" />
                      <span>{STATUS.find((s) => s.value === r.status)?.label}</span>
                      <span>{r.slideCount === 1 ? '1 slide' : `${r.slideCount} slides`}</span>
                      <span>{r.templateName}</span>
                    </span>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge tone={badge.tone}>{badge.label}</Badge>
                    {live && (
                      <Badge tone="brand" dot>
                        Claude editando agora
                      </Badge>
                    )}
                  </div>
                </Link>
              </li>
            )
          })}
        </ul>
      )}

      <NewBlankDialog api={api} companyId={companyId} open={dialog === 'blank'} onOpenChange={(o) => setDialog(o ? 'blank' : null)} />
      <FromContentDialog api={api} companyId={companyId} open={dialog === 'from'} onOpenChange={(o) => setDialog(o ? 'from' : null)} />
    </div>
  )
}
