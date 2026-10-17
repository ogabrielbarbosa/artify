'use client'

import { AudioLines, Check, ChevronDown, Copy, Cpu, RefreshCw, TriangleAlert } from 'lucide-react'
import { useEffect, useId, useState, type ReactNode } from 'react'
import { Badge, Button, Skeleton } from '@/components/ui'
import { cn } from '@/lib/cn'
import { formatDateTime, formatRelative, mediaKind } from '@/lib/format'
import { analysisErrorLabel, analysisValueLabel, LABELS } from '@/lib/labels'
import { platformOf } from '@/lib/platform'
import type { PostAnalysis, PostDetailData, PostSlide } from '@/lib/queries/posts'

/** Card com cabeçalho que recolhe o conteúdo (o título é o botão). Aberto por padrão. */
function Section({
  title,
  description,
  action,
  children,
}: {
  title: string
  description?: ReactNode
  action?: ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = useState(true)
  const headingId = useId()
  const bodyId = useId()
  return (
    <section aria-labelledby={headingId} className="overflow-hidden rounded-lg border border-border bg-surface">
      <div className={cn('flex items-start justify-between gap-3 px-5 py-4', open && 'border-b border-border')}>
        <div className="flex min-w-0 flex-col gap-0.5">
          <h3 id={headingId} className="text-body-lg font-medium text-text-primary">
            <button
              type="button"
              aria-expanded={open}
              aria-controls={bodyId}
              onClick={() => setOpen((v) => !v)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xs text-left outline-none focus-visible:outline-2 focus-visible:outline-ring"
            >
              {title}
              <ChevronDown
                aria-hidden
                className={cn('size-4 text-text-tertiary transition-transform', !open && '-rotate-90')}
              />
            </button>
          </h3>
          {description && <p className="text-caption text-text-secondary">{description}</p>}
        </div>
        {open && action}
      </div>
      <div id={bodyId} hidden={!open} className="flex flex-col gap-5 px-5 py-5">
        {children}
      </div>
    </section>
  )
}

function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <span className="font-mono text-overline text-text-tertiary uppercase">{label}</span>
      <div className="text-body break-words text-text-primary">{children}</div>
    </div>
  )
}

/** Só os campos com valor; sem nenhum, a frase de vazio. */
function Fields({ items }: { items: { label: string; value: ReactNode | null; wide?: boolean }[] }) {
  const present = items.filter((i) => i.value !== null && i.value !== '')
  if (present.length === 0) return <p className="text-sm text-text-tertiary">Nada identificado nesta análise.</p>
  return (
    <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
      {present.map((i) => (
        <Field key={i.label} label={i.label} className={i.wide ? 'sm:col-span-2' : undefined}>
          {i.value}
        </Field>
      ))}
    </div>
  )
}

const label = (kind: Parameters<typeof analysisValueLabel>[0], v: string | null) =>
  v === null ? null : analysisValueLabel(kind, v)

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(t)
  }, [copied])
  return (
    <Button
      variant="outline"
      size="sm"
      icon={copied ? Check : Copy}
      onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}
    >
      {copied ? 'Copiado' : 'Copiar'}
    </Button>
  )
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length
}

function TranscriptSection({ transcript }: { transcript: string }) {
  const empty = transcript.trim() === ''
  return (
    <Section
      title="Transcrição"
      description={empty ? 'Sem fala' : `${wordCount(transcript)} palavras`}
      action={empty ? undefined : <CopyButton text={transcript} />}
    >
      {empty ? (
        <p className="text-sm text-text-tertiary">Ninguém fala neste vídeo.</p>
      ) : (
        <p className="text-body whitespace-pre-line text-text-primary">{transcript}</p>
      )}
    </Section>
  )
}

function SlidesSection({ slides }: { slides: PostSlide[] }) {
  return (
    <Section title="Slides" description={slides.length === 1 ? '1 slide' : `${slides.length} slides`}>
      <ol aria-label="Slides" className="flex flex-col gap-4">
        {slides.map((s) => (
          <li key={s.index} className="flex gap-3">
            <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-surface font-mono text-micro text-text-secondary">
              {s.index}
            </span>
            <div className="flex min-w-0 flex-col gap-1.5">
              <span className="inline-flex h-5.5 self-start items-center rounded-xs border border-border-strong px-1.75 text-micro text-text-secondary">
                {analysisValueLabel('slideRole', s.role)}
              </span>
              <p className="text-body break-words whitespace-pre-line text-text-primary">{s.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </Section>
  )
}

function ReelHook({ a }: { a: PostAnalysis }) {
  return (
    <Section title="Hook">
      {a.spoken_hook && (
        <Field label="Hook falado">
          <blockquote className="border-l-2 border-brand pl-3 text-body-lg">“{a.spoken_hook}”</blockquote>
        </Field>
      )}
      <Fields
        items={[
          { label: 'Framework', value: a.hook_framework },
          {
            label: 'Hook em texto',
            value: a.text_hook && <span className="font-mono font-medium uppercase">{a.text_hook}</span>,
          },
          { label: 'Estrutura', value: label('hookStructure', a.hook_structure), wide: true },
        ]}
      />
    </Section>
  )
}

function CarouselHook({ a }: { a: PostAnalysis }) {
  const first = a.slides?.find((s) => s.index === 1) ?? a.slides?.[0]
  return (
    <Section title="Hook">
      <Fields
        items={[
          { label: 'Framework', value: a.hook_framework, wide: true },
          { label: 'Texto do slide 1', value: first?.text ?? null, wide: true },
        ]}
      />
    </Section>
  )
}

/** Post de texto: o gancho é o que aparece antes do "ver mais" (`text_hook`). */
function TextHook({ a }: { a: PostAnalysis }) {
  return (
    <Section title="Gancho (antes do ver mais)">
      {a.text_hook && (
        <Field label="Primeiras linhas">
          <blockquote className="border-l-2 border-brand pl-3 text-body-lg whitespace-pre-line">{a.text_hook}</blockquote>
        </Field>
      )}
      <Fields
        items={[
          { label: 'Framework', value: a.hook_framework },
          { label: 'Estrutura', value: label('hookStructure', a.hook_structure) },
        ]}
      />
    </Section>
  )
}

function VisualHook({ a }: { a: PostAnalysis }) {
  return (
    <Section title="Hook visual" description="Primeiros 3 segundos">
      <Fields
        items={[
          { label: 'Gráfico', value: a.visual_hook_graphic, wide: true },
          { label: 'Movimento', value: a.visual_hook_movement },
          { label: 'Composição', value: a.visual_hook_layout },
          { label: 'Formato visual', value: label('visualFormat', a.visual_format) },
        ]}
      />
    </Section>
  )
}

function AudioHook({ a }: { a: PostAnalysis }) {
  return (
    <Section title="Hook de áudio">
      {a.audio_hook_structure || a.audio_hook_specifics ? (
        <div className="flex items-start gap-3">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-sm bg-accent-surface text-text-secondary">
            <AudioLines className="size-4" />
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            {a.audio_hook_structure && <p className="text-body font-medium text-text-primary">{a.audio_hook_structure}</p>}
            {a.audio_hook_specifics && <p className="text-caption text-text-secondary">{a.audio_hook_specifics}</p>}
          </div>
        </div>
      ) : (
        <p className="text-sm text-text-tertiary">Nada identificado nesta análise.</p>
      )}
    </Section>
  )
}

function ContentSection({ a }: { a: PostAnalysis }) {
  return (
    <Section title="Conteúdo">
      <Fields
        items={[
          { label: 'Tema', value: a.topic },
          { label: 'CTA', value: a.cta },
          { label: 'Resumo', value: a.topic_summary, wide: true },
          { label: 'Estrutura', value: label('contentStructure', a.content_structure), wide: true },
        ]}
      />
    </Section>
  )
}

function StatusBadge({ post }: { post: PostDetailData }) {
  if (post.analysis_status === 'done' && post.analysis) {
    return (
      <Badge tone="success">
        {LABELS.analysisStatus.done} {formatRelative(post.analysis.created_at)}
      </Badge>
    )
  }
  const tone = post.analysis_status === 'failed' ? 'error' : post.analysis_status === 'pending' ? 'warning' : 'neutral'
  return <Badge tone={tone}>{LABELS.analysisStatus[post.analysis_status]}</Badge>
}

function Pending() {
  return (
    <div aria-busy className="flex flex-col gap-4">
      <p className="text-sm text-text-secondary">Analisando… isso leva alguns minutos.</p>
      <div className="grid gap-5 lg:grid-cols-2">
        {[0, 1].map((col) => (
          <div key={col} className="flex flex-col gap-5">
            {[0, 1].map((i) => (
              <div key={i} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-4/5" />
                <Skeleton className="h-3 w-3/5" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

export type AnalysisSectionsProps = {
  post: PostDetailData
  onReanalyze: () => void
  reanalyzing: boolean
}

/** Análise (mapa §4.2): seções recolhíveis conforme o tipo de mídia (vídeo, slides ou texto), e o rodapé com o modelo. */
export function AnalysisSections({ post, onReanalyze, reanalyzing }: AnalysisSectionsProps) {
  const a = post.analysis
  // O worker manda vídeo sem URL e slides sem imagens (inclusive no Instagram, com a mídia expirada)
  // pelo caminho de texto: a análise não tem transcrição nem slides, e o layout acompanha.
  const textFallback =
    a != null &&
    !a.transcript &&
    !(a.slides && a.slides.length > 0) &&
    (Boolean(a.text_hook) || post.platform_data?.video_unavailable === true)
  const kind = textFallback ? 'text' : mediaKind(platformOf(post), post.format)
  const titleId = useId()
  let body: ReactNode
  if (post.analysis_status === 'pending') {
    body = <Pending />
  } else if (post.analysis_status === 'failed') {
    body = (
      <div
        role="alert"
        className="flex flex-col gap-4 rounded-lg border border-error/30 bg-error-muted p-5 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-start gap-3">
          <TriangleAlert aria-hidden className="mt-0.5 size-4.5 shrink-0 text-error" />
          <div className="flex flex-col gap-0.5">
            <p className="text-body font-medium text-text-primary">A análise falhou</p>
            <p className="text-sm text-text-secondary">{analysisErrorLabel(post.analysis_error)}</p>
          </div>
        </div>
        <Button variant="outline" icon={RefreshCw} loading={reanalyzing} onClick={onReanalyze} className="self-start sm:self-auto">
          Reanalisar
        </Button>
      </div>
    )
  } else if (!a) {
    body = <p className="text-sm text-text-tertiary">Análise indisponível. Clique em Reanalisar.</p>
  } else if (kind === 'text') {
    body = (
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <TextHook a={a} />
        <ContentSection a={a} />
      </div>
    )
  } else if (kind === 'video') {
    body = (
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-5">
          <TranscriptSection transcript={a.transcript ?? ''} />
          <VisualHook a={a} />
          <AudioHook a={a} />
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <ReelHook a={a} />
          <ContentSection a={a} />
        </div>
      </div>
    )
  } else {
    body = (
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-5">
          <SlidesSection slides={a.slides ?? []} />
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <CarouselHook a={a} />
          <ContentSection a={a} />
        </div>
      </div>
    )
  }

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id={titleId} className="font-display text-[22px] leading-7 font-medium text-text-primary">
          Análise
        </h2>
        <StatusBadge post={post} />
      </div>
      {body}
      {post.analysis_status === 'done' && a && (
        <footer className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border pt-4 text-caption text-text-tertiary">
          <Cpu aria-hidden className="size-3.5" />
          <span className="font-mono">Modelo: {a.model}</span>
          <span aria-hidden>·</span>
          <span>Analisado em {formatDateTime(a.created_at)}</span>
        </footer>
      )}
    </section>
  )
}
