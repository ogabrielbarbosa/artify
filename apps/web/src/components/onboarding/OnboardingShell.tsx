'use client'

import type { LucideIcon } from 'lucide-react'
import { ArrowLeft, LogOut, Plus, X } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Logo } from '@/components/shell/Logo'
import { Button, Input, Stepper } from '@/components/ui'
import { signOut } from '@/lib/auth'

// Rótulos curtos: os passos cabem no Stepper a partir do xl.
// F — as redes se conectam no passo 1 (cartões de Minhas redes); o passo de redes à parte saiu.
export const ONBOARDING_STEPS = ['Redes', 'Inspiração', 'Negócio', 'Conteúdo', 'Assistente']

/** Número de cada passo (`?passo=N`). Links para um passo usam a constante, nunca o número solto. */
export const ONBOARDING_STEP = { redes: 1, inspiracao: 2, negocio: 3, conteudo: 4, assistente: 5 } as const
export type OnboardingStepNumber = (typeof ONBOARDING_STEP)[keyof typeof ONBOARDING_STEP]
export const onboardingHref = (n: OnboardingStepNumber) => `/onboarding?passo=${n}`

export type OnboardingShellProps = {
  /** Passo atual, de 1 a `ONBOARDING_STEPS.length`. */
  step: number
  title: string
  subtitle: string
  /** Sem `onBack` o Voltar fica desabilitado (primeiro passo). */
  onBack?: () => void
  onSkip?: () => void
  /** Botão principal do rodapé (Continuar / Concluir). */
  primary: ReactNode
  children: ReactNode
}

/** Moldura do onboarding, sem barra lateral: topo (logo · passos · Sair), progresso, coluna de 560 e rodapé de ações. */
export function OnboardingShell({ step, title, subtitle, onBack, onSkip, primary, children }: OnboardingShellProps) {
  const total = ONBOARDING_STEPS.length
  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-bg pt-safe pb-safe">
      <header className="relative flex h-18 shrink-0 items-center justify-between px-4 sm:px-10">
        <Logo />
        {/* Os passos com rótulo só cabem no topo a partir de xl; abaixo ficam o "PASSO N DE M" e a barra. */}
        <Stepper
          steps={ONBOARDING_STEPS}
          current={step}
          className="absolute left-1/2 -translate-x-1/2 max-xl:hidden"
        />
        <button
          type="button"
          onClick={() => void signOut()}
          className="inline-flex cursor-pointer items-center gap-2 rounded-xs text-sm text-text-secondary outline-none hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring"
        >
          Sair
          <LogOut aria-hidden className="size-3.75" />
        </button>
      </header>
      <div aria-hidden className="h-0.5 shrink-0 bg-border">
        <div
          className="h-full bg-linear-to-r from-brand-lime via-brand to-brand-lime transition-[width] duration-300"
          style={{ width: `${(step / total) * 100}%` }}
        />
      </div>

      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-148 flex-col gap-8 px-4 pt-8 pb-12 sm:pt-18">
          <div className="flex flex-col gap-3">
            <p className="font-mono text-overline tracking-[2px] text-outlier-viral">
              PASSO {step} DE {total}
            </p>
            <h1 className="font-display text-[28px] leading-tight font-semibold tracking-[-0.7px] text-text-primary sm:text-h1">
              {title}
            </h1>
            <p className="text-[15px] leading-[1.55] text-text-secondary">{subtitle}</p>
          </div>
          {children}
        </div>
      </main>

      <footer className="flex h-20 shrink-0 items-center justify-between gap-3 border-t border-border bg-bg-deep px-4 sm:px-10">
        <Button variant="ghost" icon={ArrowLeft} onClick={onBack} disabled={!onBack}>
          Voltar
        </Button>
        <div className="flex items-center gap-2 sm:gap-4">
          {onSkip && (
            <Button variant="ghost" onClick={onSkip} className="max-sm:px-2.5">
              Pular esta etapa
            </Button>
          )}
          {primary}
        </div>
      </footer>
    </div>
  )
}

export type AddFormProps = {
  label: string
  placeholder: string
  helper: string
  /** Ícone à esquerda ou prefixo mono. */
  icon?: LucideIcon
  prefix?: string
  pending: boolean
  error: string | null
  /** Devolve `true` quando adicionou (o campo é limpo). */
  onAdd: (value: string) => Promise<boolean>
  onChange: () => void
}

/** Campo "Adicionar …" com o botão Adicionar dentro (perfis de inspiração). */
export function AddForm({ label, placeholder, helper, icon, prefix, pending, error, onAdd, onChange }: AddFormProps) {
  const [value, setValue] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (pending || !value.trim()) return
    if (await onAdd(value)) setValue('')
  }
  return (
    <form onSubmit={submit} noValidate>
      <Input
        label={label}
        icon={icon}
        prefix={prefix}
        value={value}
        onChange={(e) => {
          setValue(e.target.value)
          onChange()
        }}
        placeholder={placeholder}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        className="h-11 pr-1.5"
        error={error}
        helper={helper}
        trailing={
          <Button type="submit" size="sm" icon={Plus} loading={pending} className="h-8">
            Adicionar
          </Button>
        }
      />
    </form>
  )
}

/** Cabeçalho + lista com divisórias ("3 perfis adicionados"). */
export function AddedList({ title, label, children }: { title: string; label: string; children: ReactNode }) {
  return (
    <section className="flex flex-col">
      <h2 className="border-b border-border pb-3 text-body font-medium text-text-primary">{title}</h2>
      <ul aria-label={label} className="flex flex-col">
        {children}
      </ul>
    </section>
  )
}

/** Linha da lista: marca à esquerda, título + linha de apoio, remover (×). */
export function AddedRow({
  leading,
  title,
  detail,
  removeLabel,
  onRemove,
  removing,
}: {
  leading: ReactNode
  title: string
  detail: ReactNode
  removeLabel: string
  onRemove: () => void
  removing: boolean
}) {
  return (
    <li className="flex items-center gap-3 border-b border-border py-3">
      {leading}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-body font-medium text-text-primary">{title}</span>
        <span className="truncate text-caption text-text-secondary">{detail}</span>
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        icon={X}
        aria-label={removeLabel}
        loading={removing}
        onClick={onRemove}
      />
    </li>
  )
}
