'use client'

import {
  ALWAYS_DO_SUGGESTIONS,
  BUSINESS_LIMITS,
  CTA_KIND_LABELS,
  CTA_KINDS,
  EMPTY_BUSINESS_PROFILE,
  GOAL_OPTIONS,
  MARKET_LABELS,
  MARKETS,
  NEVER_DO_SUGGESTIONS,
  OFFER_OPTIONS,
  PUBLISH_PLATFORM_OPTIONS,
  STAGE_LABELS,
  STAGES,
  TONE_OPTIONS,
  TOOL_OPTIONS,
  WEEKLY_VIDEOS,
  WEEKLY_VIDEOS_LABELS,
  type BusinessProfile,
  type BusinessProfilePatch,
} from '@repo/core/business-profile'
import { ChipGroup, Input, ListInput, Textarea } from '@/components/ui'

export type BusinessStepProps = {
  value: BusinessProfile
  onChange(patch: Partial<BusinessProfile>): void
  errors?: Partial<Record<keyof BusinessProfile, string>>
}

type Step = 'business' | 'audience'

/** Obrigatórios do onboarding: passo 3 (nicho e o que faz) e passo 4 (público). */
export function requiredErrors(step: Step, v: BusinessProfile): Partial<Record<keyof BusinessProfile, string>> {
  const empty = (s: string | null) => !s?.trim()
  const out: Partial<Record<keyof BusinessProfile, string>> = {}
  if (step === 'business') {
    if (empty(v.niche)) out.niche = 'Informe seu nicho'
    if (empty(v.what_you_do)) out.what_you_do = 'Conte o que você faz'
  } else if (empty(v.audience)) out.audience = 'Descreva seu público'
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

/** Passo "Seu negócio": nicho, o que faz, mercado, oferta, CTA, plataformas e ferramentas. */
export function BusinessStep({ value, onChange, errors }: BusinessStepProps) {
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
        onChange={(e) => onChange({ what_you_do: e.target.value })}
        error={errors?.what_you_do}
      />
      <ChipGroup
        label="Mercado"
        multiple={false}
        options={opts(MARKETS, MARKET_LABELS)}
        value={one(value.market)}
        onChange={(v) => onChange({ market: pick(MARKETS, v) })}
        error={errors?.market}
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
      <Input
        label="Detalhe do CTA"
        value={value.cta_detail ?? ''}
        maxLength={BUSINESS_LIMITS.cta_detail}
        onChange={(e) => onChange({ cta_detail: e.target.value })}
        error={errors?.cta_detail}
        autoComplete="off"
      />
      <ChipGroup
        label="Plataformas onde publica"
        options={PUBLISH_PLATFORM_OPTIONS}
        value={value.publish_platforms}
        max={BUSINESS_LIMITS.publish_platforms}
        onChange={(publish_platforms) => onChange({ publish_platforms })}
        error={errors?.publish_platforms}
      />
      <ChipGroup
        label="Ferramentas"
        options={TOOL_OPTIONS}
        value={value.tools}
        max={BUSINESS_LIMITS.tools}
        allowOther
        onChange={(tools) => onChange({ tools })}
        error={errors?.tools}
      />
    </div>
  )
}

/** Passo "Seu público": quem é, dores, desejos e pilares. */
export function AudienceStep({ value, onChange, errors }: BusinessStepProps) {
  return (
    <div className="flex flex-col gap-5">
      <Textarea
        label="Quem é o público"
        value={value.audience ?? ''}
        maxLength={BUSINESS_LIMITS.audience}
        onChange={(e) => onChange({ audience: e.target.value })}
        error={errors?.audience}
      />
      <ListInput label="Dores" value={value.pains} max={BUSINESS_LIMITS.pains} maxLength={BUSINESS_LIMITS.item} onChange={(pains) => onChange({ pains })} />
      <ListInput
        label="Desejos"
        value={value.desires}
        max={BUSINESS_LIMITS.desires}
        maxLength={BUSINESS_LIMITS.item}
        onChange={(desires) => onChange({ desires })}
      />
      <ListInput
        label="Pilares de conteúdo"
        value={value.pillars}
        max={BUSINESS_LIMITS.pillars}
        maxLength={BUSINESS_LIMITS.item}
        onChange={(pillars) => onChange({ pillars })}
      />
    </div>
  )
}

/** Passo "Sua voz": tom, objetivo, sempre fazer e nunca fazer. */
export function VoiceStep({ value, onChange, errors }: BusinessStepProps) {
  return (
    <div className="flex flex-col gap-5">
      <ChipGroup
        label="Tom"
        options={TONE_OPTIONS}
        value={value.tones}
        max={BUSINESS_LIMITS.tones}
        allowOther
        onChange={(tones) => onChange({ tones })}
        error={errors?.tones}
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
      <ListInput
        label="Nunca fazer"
        value={value.never_do}
        max={BUSINESS_LIMITS.never_do}
        maxLength={BUSINESS_LIMITS.item}
        suggestions={NEVER_DO_SUGGESTIONS}
        onChange={(never_do) => onChange({ never_do })}
      />
    </div>
  )
}

/** Passo "Seu momento": fase, vídeos por semana, situação atual e história. */
export function MomentStep({ value, onChange, errors }: BusinessStepProps) {
  return (
    <div className="flex flex-col gap-5">
      <ChipGroup
        label="Fase"
        multiple={false}
        options={opts(STAGES, STAGE_LABELS)}
        value={one(value.stage)}
        onChange={(v) => onChange({ stage: pick(STAGES, v) })}
        error={errors?.stage}
      />
      <ChipGroup
        label="Vídeos por semana"
        multiple={false}
        options={opts(WEEKLY_VIDEOS, WEEKLY_VIDEOS_LABELS)}
        value={one(value.weekly_videos)}
        onChange={(v) => onChange({ weekly_videos: pick(WEEKLY_VIDEOS, v) })}
        error={errors?.weekly_videos}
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
