'use client'

import {
  ALWAYS_DO_SUGGESTIONS,
  BUSINESS_LIMITS,
  CTA_KIND_LABELS,
  CTA_KINDS,
  ctaUsesDetail,
  EMPTY_BUSINESS_PROFILE,
  GOAL_OPTIONS,
  MARKET_LABELS,
  MARKETS,
  NEVER_DO_SUGGESTIONS,
  OFFER_OPTIONS,
  STAGE_LABELS,
  STAGES,
  TONE_OPTIONS,
  WEEKLY_VIDEOS,
  WEEKLY_VIDEOS_LABELS,
  type BusinessProfile,
  type BusinessProfilePatch,
  type CtaKind,
} from '@repo/core/business-profile'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Alert, Badge, Button, ChipGroup, ConfirmDialog, Input, ListInput, Skeleton, Textarea, useToast } from '@/components/ui'
import {
  businessProfileKey,
  latestVoiceGuideJobKey,
  useBusinessProfile,
  useLatestVoiceGuideJob,
  useRegenerateVoiceGuide,
  useUpdateBusinessProfile,
} from '@/lib/queries/business-profile'
import { useActiveJobs } from '@/lib/queries/jobs'
import { useWorkspace } from '@/lib/workspace'

export type BusinessStepProps = {
  value: BusinessProfile
  onChange(patch: Partial<BusinessProfile>): void
  errors?: Partial<Record<keyof BusinessProfile, string>>
}

/** Obrigatórios do onboarding (passo 3): nicho, o que faz e público. */
export function requiredErrors(v: BusinessProfile): Partial<Record<keyof BusinessProfile, string>> {
  const empty = (s: string | null) => !s?.trim()
  const out: Partial<Record<keyof BusinessProfile, string>> = {}
  if (empty(v.niche)) out.niche = 'Informe seu nicho'
  if (empty(v.what_you_do)) out.what_you_do = 'Conte o que você faz'
  if (empty(v.audience)) out.audience = 'Descreva seu público'
  return out
}

// Todos os campos editáveis (o `updated_at` só vem do banco).
const PATCH_KEYS = (Object.keys(EMPTY_BUSINESS_PROFILE) as (keyof BusinessProfile)[]).filter(
  (k): k is keyof BusinessProfilePatch => k !== 'updated_at',
)

const clean = (v: unknown) => (typeof v === 'string' ? v.trim() || null : v)

/** Só as chaves que mudaram entre `base` e `draft` (textos aparados; vazio vira `null`). */
export function changedFields(base: BusinessProfile, draft: BusinessProfile): BusinessProfilePatch {
  const out: Record<string, unknown> = {}
  for (const key of PATCH_KEYS) {
    const next = clean(draft[key])
    if (JSON.stringify(clean(base[key])) !== JSON.stringify(next)) out[key] = next
  }
  return out as BusinessProfilePatch
}

const opts = <T extends string>(values: readonly T[], labels: Record<T, string>) =>
  values.map((value) => ({ value, label: labels[value] }))
const one = (v: string | null) => (v ? [v] : [])
const pick = <T extends string>(values: readonly T[], v: string[]): T | null =>
  values.find((x) => x === v[0]) ?? null

/** Rótulo do detalhe do CTA conforme o tipo; `null` quando o tipo não pede detalhe ("Seguir"). */
export function ctaDetailLabel(kind: CtaKind): string | null {
  if (!ctaUsesDetail(kind)) return null
  const labels: Record<Exclude<CtaKind, 'follow'>, string> = {
    dm_keyword: 'Palavra-chave',
    site: 'Link',
    whatsapp: 'Número ou link',
    link_bio: 'O que tem no link',
  }
  return labels[kind as Exclude<CtaKind, 'follow'>]
}

/** Campos de "Mais detalhes": opcionais, também preenchidos pelo assistente via MCP. */
export const DETAIL_KEYS = ['market', 'desires', 'goals', 'always_do', 'stage', 'current_situation', 'story'] as const

/** Quantos dos `keys` estão preenchidos (lista não vazia, texto não só de espaços, enum não nulo). */
export function countFilled(v: BusinessProfile, keys: readonly (keyof BusinessProfile)[]): number {
  return keys.filter((k) => {
    const x = v[k]
    return Array.isArray(x) ? x.length > 0 : typeof x === 'string' ? x.trim() !== '' : x != null
  }).length
}

/** Passo 3 e primeiro bloco de Meu negócio: nicho, o que faz, público, oferta e CTA. */
export function BusinessEssentials({ value, onChange, errors }: BusinessStepProps) {
  const detailLabel = value.cta_kind ? ctaDetailLabel(value.cta_kind) : null
  return (
    <div className="flex flex-col gap-5">
      <Input
        label="Nicho"
        value={value.niche ?? ''}
        maxLength={BUSINESS_LIMITS.niche}
        onChange={(e) => onChange({ niche: e.target.value })}
        error={errors?.niche}
        autoComplete="off"
      />
      <Textarea
        label="O que você faz"
        value={value.what_you_do ?? ''}
        maxLength={BUSINESS_LIMITS.what_you_do}
        rows={2}
        placeholder="Ex.: ajudo dentistas a lotar a agenda com Instagram"
        onChange={(e) => onChange({ what_you_do: e.target.value })}
        error={errors?.what_you_do}
      />
      <Textarea
        label="Quem é o seu público"
        value={value.audience ?? ''}
        maxLength={BUSINESS_LIMITS.audience}
        rows={2}
        placeholder="Ex.: donos de clínica pequena que não têm tempo de postar"
        onChange={(e) => onChange({ audience: e.target.value })}
        error={errors?.audience}
      />
      <ChipGroup
        label="Oferta"
        options={OFFER_OPTIONS}
        value={value.offers}
        max={BUSINESS_LIMITS.offers}
        allowOther
        onChange={(offers) => onChange({ offers })}
        error={errors?.offers}
      />
      <ChipGroup
        label="CTA principal"
        multiple={false}
        options={opts(CTA_KINDS, CTA_KIND_LABELS)}
        value={one(value.cta_kind)}
        onChange={(v) => onChange({ cta_kind: pick(CTA_KINDS, v) })}
        error={errors?.cta_kind}
      />
      {/* Trocar ou desmarcar o tipo esconde o campo, mas não apaga o detalhe. */}
      {detailLabel && (
        <Input
          label={detailLabel}
          value={value.cta_detail ?? ''}
          maxLength={BUSINESS_LIMITS.cta_detail}
          onChange={(e) => onChange({ cta_detail: e.target.value })}
          error={errors?.cta_detail}
          autoComplete="off"
        />
      )}
    </div>
  )
}

/** Passo 4 e segundo bloco de Meu negócio: pilares, dores, tom, nunca fazer e vídeos por semana. */
export function ContentEssentials({ value, onChange, errors }: BusinessStepProps) {
  return (
    <div className="flex flex-col gap-5">
      <ListInput
        label="Pilares de conteúdo"
        value={value.pillars}
        max={BUSINESS_LIMITS.pillars}
        maxLength={BUSINESS_LIMITS.item}
        onChange={(pillars) => onChange({ pillars })}
      />
      <ListInput
        label="Dores do público"
        value={value.pains}
        max={BUSINESS_LIMITS.pains}
        maxLength={BUSINESS_LIMITS.item}
        onChange={(pains) => onChange({ pains })}
      />
      <ChipGroup
        label="Tom"
        options={TONE_OPTIONS}
        value={value.tones}
        max={BUSINESS_LIMITS.tones}
        allowOther
        onChange={(tones) => onChange({ tones })}
        error={errors?.tones}
      />
      <ListInput
        label="Nunca fazer"
        value={value.never_do}
        max={BUSINESS_LIMITS.never_do}
        maxLength={BUSINESS_LIMITS.item}
        suggestions={NEVER_DO_SUGGESTIONS}
        onChange={(never_do) => onChange({ never_do })}
      />
      <ChipGroup
        label="Vídeos por semana"
        multiple={false}
        options={opts(WEEKLY_VIDEOS, WEEKLY_VIDEOS_LABELS)}
        value={one(value.weekly_videos)}
        onChange={(v) => onChange({ weekly_videos: pick(WEEKLY_VIDEOS, v) })}
        error={errors?.weekly_videos}
      />
    </div>
  )
}

/** "Mais detalhes" de Meu negócio (só em Configurações): os opcionais que poucos leitores usam. */
export function BusinessDetails({ value, onChange, errors }: BusinessStepProps) {
  return (
    <div className="flex flex-col gap-5">
      <ChipGroup
        label="Mercado"
        multiple={false}
        options={opts(MARKETS, MARKET_LABELS)}
        value={one(value.market)}
        onChange={(v) => onChange({ market: pick(MARKETS, v) })}
        error={errors?.market}
      />
      <ListInput
        label="Desejos do público"
        value={value.desires}
        max={BUSINESS_LIMITS.desires}
        maxLength={BUSINESS_LIMITS.item}
        onChange={(desires) => onChange({ desires })}
      />
      <ChipGroup
        label="Objetivo do conteúdo"
        options={GOAL_OPTIONS}
        value={value.goals}
        max={BUSINESS_LIMITS.goals}
        onChange={(goals) => onChange({ goals })}
        error={errors?.goals}
      />
      <ListInput
        label="Sempre fazer"
        value={value.always_do}
        max={BUSINESS_LIMITS.always_do}
        maxLength={BUSINESS_LIMITS.item}
        suggestions={ALWAYS_DO_SUGGESTIONS}
        onChange={(always_do) => onChange({ always_do })}
      />
      <ChipGroup
        label="Fase"
        multiple={false}
        options={opts(STAGES, STAGE_LABELS)}
        value={one(value.stage)}
        onChange={(v) => onChange({ stage: pick(STAGES, v) })}
        error={errors?.stage}
      />
      <Textarea
        label="Situação atual"
        value={value.current_situation ?? ''}
        maxLength={BUSINESS_LIMITS.current_situation}
        onChange={(e) => onChange({ current_situation: e.target.value })}
        error={errors?.current_situation}
      />
      <Textarea
        label="História e diferencial"
        value={value.story ?? ''}
        maxLength={BUSINESS_LIMITS.story}
        onChange={(e) => onChange({ story: e.target.value })}
        error={errors?.story}
      />
    </div>
  )
}

// B — guia de voz -------------------------------------------------------------

const dayMonth = (iso: string) =>
  new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' })

type GuideState = 'empty' | 'generating' | 'auto' | 'manual' | 'failed'

/**
 * Configurações → Meu negócio → "Guia de voz": o texto que o assistente usa para escrever como a pessoa
 * fala. Gerado dos posts (`auto`) ou editado por ela (`manual`, o worker não muda mais).
 */
export function VoiceGuideSection() {
  const { companyId } = useWorkspace()
  const profile = useBusinessProfile()
  const { jobs } = useActiveJobs(companyId)
  const last = useLatestVoiceGuideJob(companyId)
  const qc = useQueryClient()
  const generating = jobs.some((j) => j.kind === 'voice_guide')
  // O job saiu da fila (concluiu ou falhou): relê o guia e o último job, que o cache ainda tem de antes.
  const wasGenerating = useRef(generating)
  useEffect(() => {
    if (wasGenerating.current && !generating) {
      void qc.invalidateQueries({ queryKey: businessProfileKey(companyId) })
      void qc.invalidateQueries({ queryKey: latestVoiceGuideJobKey(companyId) })
    }
    wasGenerating.current = generating
  }, [generating, companyId, qc])
  if (!profile.data) return <Skeleton className="h-40 w-full" />
  const p = profile.data
  const state: GuideState = generating
    ? 'generating'
    : !p.voice_guide && last.data?.status === 'failed' && last.data.error === 'not_enough_posts'
      ? 'failed'
      : p.voice_guide && p.voice_guide_source === 'manual'
        ? 'manual'
        : p.voice_guide
          ? 'auto'
          : 'empty'
  return (
    <VoiceGuideEditor
      key={`${p.voice_guide_updated_at ?? 'none'}:${state === 'generating'}`}
      initial={p.voice_guide ?? ''}
      updatedAt={p.voice_guide_updated_at}
      state={state}
    />
  )
}

function VoiceGuideEditor({ initial, updatedAt, state }: { initial: string; updatedAt: string | null; state: GuideState }) {
  const { toast } = useToast()
  const update = useUpdateBusinessProfile()
  const regen = useRegenerateVoiceGuide()
  const [text, setText] = useState(initial)
  const [confirming, setConfirming] = useState(false)
  const max = BUSINESS_LIMITS.voice_guide
  const dirty = text.trim() !== initial.trim()

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!dirty || update.isPending) return
    try {
      await update.mutateAsync({ voice_guide: text.trim() || null })
      toast({ title: 'Guia de voz salvo' })
    } catch {
      toast({ title: 'Não foi possível salvar o guia de voz', tone: 'error' })
    }
  }

  async function regenerate() {
    setConfirming(false)
    try {
      await regen.mutateAsync()
      toast({ title: 'Gerando o guia a partir dos seus posts' })
    } catch {
      toast({ title: 'Não foi possível gerar o guia agora', tone: 'error' })
    }
  }

  const note = {
    empty: 'Assim que 5 posts seus forem analisados, montamos o guia a partir deles. Você também pode escrever o seu.',
    generating: 'Gerando a partir dos seus posts…',
    auto: updatedAt ? `Gerado dos seus posts em ${dayMonth(updatedAt)}` : 'Gerado dos seus posts',
    manual: 'Editado por você: o autor.ai não muda mais',
    failed: 'Ainda não há posts seus com texto suficiente.',
  }[state]
  const canRegenerate = state === 'auto' || state === 'manual'

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-medium tracking-wide text-text-tertiary uppercase">Guia de voz</h3>
        {state === 'auto' || state === 'manual' ? (
          <Badge tone={state === 'manual' ? 'brand' : 'info'} className="self-start">
            {note}
          </Badge>
        ) : state === 'failed' ? (
          <Alert tone="warning" title={note} />
        ) : (
          <p className="text-sm text-text-secondary">{note}</p>
        )}
      </div>
      <Textarea
        label="Guia de voz"
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={max}
        readOnly={state === 'generating'}
        rows={12}
        helper="Apague tudo e salve para voltar ao guia automático."
      />
      <p aria-live="polite" className="-mt-2 self-end font-mono text-caption text-text-tertiary">
        {`${text.length}/${max}`}
      </p>
      <div className="flex justify-end gap-2">
        {canRegenerate && (
          <Button
            type="button"
            variant="ghost"
            loading={regen.isPending}
            onClick={() => (state === 'manual' ? setConfirming(true) : void regenerate())}
          >
            Gerar de novo
          </Button>
        )}
        <Button type="submit" disabled={!dirty || state === 'generating'} loading={update.isPending}>
          Salvar guia
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Gerar o guia de novo?"
        description="Isso substitui o que você escreveu."
        confirmLabel="Substituir"
        onConfirm={() => void regenerate()}
      />
    </form>
  )
}

