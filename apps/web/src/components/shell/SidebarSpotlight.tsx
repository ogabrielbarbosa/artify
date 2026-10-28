'use client'

import { ArrowRight, Plug, Puzzle, X } from 'lucide-react'
import Link from 'next/link'
import { useState, useSyncExternalStore, type ComponentType, type ReactNode } from 'react'
import { AssistantDialog } from '@/components/connect/AssistantDialog'
import { LogoGlyph } from '@/components/shell/Logo'
import { cn } from '@/lib/cn'
import { usePlatformConnections } from '@/lib/queries/connections'
import { useAssistantStatus } from '@/lib/queries/oauth'
import { useWorkspace } from '@/lib/workspace'

type PromoId = 'assistant' | 'networks' | 'extension'

type Promo = {
  id: PromoId
  icon: ComponentType<{ className?: string }>
  /** Selo ao lado do ícone; sem ele, só o ícone. */
  tag?: string
  title: string
  body: string
  cta: string
  /** `dialog` abre o "Conecte sua IA"; `href` navega (externo abre em outra aba). */
  action: { kind: 'dialog' } | { kind: 'link'; href: string; external?: boolean }
}

export const PROMOS: Record<PromoId, Promo> = {
  assistant: {
    id: 'assistant',
    icon: LogoGlyph,
    title: 'Conecte sua IA',
    body: 'Use o autor.ai dentro do ChatGPT, do Claude ou da IA que você usa, com os seus dados.',
    cta: 'Conectar',
    action: { kind: 'dialog' },
  },
  networks: {
    id: 'networks',
    icon: Plug,
    tag: 'Métricas oficiais',
    title: 'Conecte suas redes',
    body: 'Números oficiais do Instagram e publicação direto do app.',
    cta: 'Conectar',
    action: { kind: 'link', href: '/conexoes' },
  },
  extension: {
    id: 'extension',
    icon: Puzzle,
    tag: 'Novo',
    title: 'Extensão do Chrome',
    body: 'Adicione perfis de inspiração enquanto navega no Instagram.',
    cta: 'Instalar',
    action: { kind: 'link', href: process.env.NEXT_PUBLIC_EXTENSION_STORE_URL ?? '', external: true },
  },
}

/** Fechado, o convite volta depois de 14 dias (o que falta configurar continua faltando). */
const SNOOZE_MS = 14 * 24 * 60 * 60 * 1000
const dismissKey = (companyId: string) => `autor:spotlight:${companyId}`

type Dismissed = Partial<Record<PromoId, number>>

// O localStorage pode não existir ou lançar (navegação privada, site bloqueado): aí nada fica fechado.
function readDismissed(companyId: string): Dismissed {
  try {
    return JSON.parse(window.localStorage.getItem(dismissKey(companyId)) ?? '{}') as Dismissed
  } catch {
    return {}
  }
}

/** Fecha o convite agora e devolve o novo mapa (data de quando cada um foi fechado). */
function dismiss(companyId: string, current: Dismissed, id: PromoId): Dismissed {
  const next = { ...current, [id]: Date.now() }
  try {
    window.localStorage.setItem(dismissKey(companyId), JSON.stringify(next))
  } catch {
    // Sem armazenamento o convite só some nesta visita.
  }
  return next
}

/** Os convites fechados há menos de `SNOOZE_MS`. */
function snoozedIn(dismissed: Dismissed): Set<PromoId> {
  const now = Date.now()
  return new Set((Object.keys(dismissed) as PromoId[]).filter((id) => now - (dismissed[id] ?? 0) < SNOOZE_MS))
}

const noopSubscribe = () => () => {}

/**
 * Convite da barra lateral, acima de Configurações: mostra o primeiro passo que ainda falta (assistente,
 * redes oficiais, extensão). Um por vez; fechar mostra o próximo. Fora para o superadmin numa company
 * alheia (o status do assistente é do `profile_id` dele).
 */
export function SidebarSpotlight() {
  const { companyId, actingAsAdmin } = useWorkspace()
  // Só no navegador: no servidor não há localStorage (e o banner entra animado de qualquer jeito).
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false)
  if (!mounted || actingAsAdmin) return null
  return <Spotlight key={companyId} companyId={companyId} />
}

function Spotlight({ companyId }: { companyId: string }) {
  const { userId } = useWorkspace()
  const [dismissed, setDismissed] = useState(() => readDismissed(companyId))
  const [snoozed, setSnoozed] = useState(() => snoozedIn(dismissed))
  const [dialogOpen, setDialogOpen] = useState(false)
  const assistant = useAssistantStatus(userId, { poll: false })
  const networks = usePlatformConnections(companyId)

  const open = (id: PromoId) => !snoozed.has(id)
  const queue: Promo[] = []
  if (assistant.data && assistant.data.state !== 'connected' && open('assistant')) queue.push(PROMOS.assistant)
  const n = networks.data
  if (n?.state === 'ready' && n.instagram !== 'active' && n.linkedin !== 'active' && open('networks')) queue.push(PROMOS.networks)
  if (PROMOS.extension.action.kind === 'link' && PROMOS.extension.action.href && open('extension')) queue.push(PROMOS.extension)
  const promo = queue[0]

  return (
    <>
      {promo && (
        <SpotlightCard
          key={promo.id}
          promo={promo}
          remaining={queue.length - 1}
          onAction={() => setDialogOpen(true)}
          onDismiss={() => {
            const next = dismiss(companyId, dismissed, promo.id)
            setDismissed(next)
            setSnoozed(snoozedIn(next))
          }}
        />
      )}
      <AssistantDialog open={dialogOpen} onOpenChange={setDialogOpen} />
    </>
  )
}

function CtaInner({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <ArrowRight aria-hidden className="size-3.5 transition-transform duration-200 group-hover/cta:translate-x-0.5" />
    </>
  )
}

const ctaClass = cn(
  'group/cta press inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-pill bg-brand px-3',
  'text-sm font-medium text-brand-foreground hover:bg-brand/90',
  'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
)

/** Cartão do convite: brilho da marca no canto, textura de grade, reflexo que passa no hover. */
export function SpotlightCard({
  promo,
  remaining,
  onAction,
  onDismiss,
}: {
  promo: Promo
  remaining: number
  onAction: () => void
  onDismiss: () => void
}) {
  const Icon = promo.icon
  const { action } = promo
  return (
    <section
      aria-labelledby={`spotlight-${promo.id}`}
      // Some em janelas baixas: a navegação vem antes do convite.
      className="shrink-0 animate-rise px-2.5 pb-2 [@media(max-height:680px)]:hidden"
    >
      <div
        className={cn(
          'group/banner relative isolate flex flex-col gap-3 overflow-hidden rounded-md border border-brand-border bg-surface p-3.5',
          'transition-[border-color,box-shadow] duration-300 hover:border-brand-border-strong',
          'hover:shadow-[0_10px_36px_-12px_color-mix(in_srgb,var(--color-brand)_45%,transparent)]',
        )}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute -top-12 -right-12 -z-10 size-36 animate-glow-in rounded-full bg-brand/25 blur-2xl transition-transform duration-700 ease-out-expo group-hover/banner:scale-125"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(var(--color-border)_1px,transparent_1px),linear-gradient(90deg,var(--color-border)_1px,transparent_1px)] bg-size-[16px_16px] mask-[radial-gradient(90%_80%_at_100%_0%,black,transparent)] opacity-60"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 -left-full w-1/2 -skew-x-12 bg-linear-to-r from-transparent via-white/8 to-transparent transition-[translate] duration-1000 ease-out-expo group-hover/banner:translate-x-[420%]"
        />

        <div className="flex items-start gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-sm bg-linear-to-br from-brand-lime to-brand text-brand-foreground shadow-[0_6px_18px_-6px_color-mix(in_srgb,var(--color-brand)_80%,transparent)]">
            <Icon aria-hidden className="size-4" />
          </span>
          {promo.tag && (
            <span className="mt-0.5 inline-flex h-5 items-center rounded-pill border border-brand-border bg-brand-muted px-2 text-micro font-medium text-brand-lime">
              {promo.tag}
            </span>
          )}
          <button
            type="button"
            aria-label={`Fechar: ${promo.title}`}
            onClick={onDismiss}
            className="-mt-1 -mr-1.5 ml-auto grid size-7 cursor-pointer place-items-center rounded-xs text-text-tertiary opacity-0 outline-none transition-[opacity,color,rotate] duration-200 group-hover/banner:opacity-100 hover:rotate-90 hover:text-text-primary focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring"
          >
            <X aria-hidden className="size-3.5" />
          </button>
        </div>

        <div className="flex flex-col gap-1">
          <h2 id={`spotlight-${promo.id}`} className="font-display text-body font-medium text-text-primary">
            {promo.title}
          </h2>
          <p className="text-caption leading-[1.45] text-text-secondary">{promo.body}</p>
        </div>

        {action.kind === 'dialog' ? (
          <button type="button" onClick={onAction} className={ctaClass}>
            <CtaInner>{promo.cta}</CtaInner>
          </button>
        ) : action.external ? (
          <a href={action.href} target="_blank" rel="noreferrer" className={ctaClass}>
            <CtaInner>{promo.cta}</CtaInner>
          </a>
        ) : (
          <Link href={action.href} className={ctaClass}>
            <CtaInner>{promo.cta}</CtaInner>
          </Link>
        )}

        {remaining > 0 && (
          <span className="text-center text-micro text-text-tertiary">
            {remaining === 1 ? 'Mais 1 passo depois deste' : `Mais ${remaining} passos depois deste`}
          </span>
        )}
      </div>
    </section>
  )
}
