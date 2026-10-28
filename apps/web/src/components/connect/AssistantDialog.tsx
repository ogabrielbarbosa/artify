'use client'

import type { LucideIcon } from 'lucide-react'
import { ArrowRight, Bot, Check, Copy, Link2, Sparkles, X } from 'lucide-react'
import Link from 'next/link'
import { Dialog } from 'radix-ui'
import type { ReactNode } from 'react'
import { LogoGlyph } from '@/components/shell/Logo'
import { Button, modalDescriptionClass, modalFooterClass, modalPanelClass, overlayClass } from '@/components/ui'
import { cn } from '@/lib/cn'
import { mcpUrl, useCopy } from './McpUrl'

/** Um assistente no desenho do topo: caixa com ícone e o nome embaixo (decorativo). */
function AssistantNode({ icon: Icon, label, delay }: { icon: LucideIcon; label: string; delay: string }) {
  return (
    <div className="flex animate-rise flex-col items-center gap-2" style={{ animationDelay: delay }}>
      <span className="grid size-12 place-items-center rounded-md border border-border-strong bg-surface shadow-raised">
        <Icon className="size-5 text-text-primary" />
      </span>
      <span className="text-caption font-medium text-text-secondary">{label}</span>
    </div>
  )
}

/**
 * Fio entre o autor.ai e um assistente: a linha e um ponto de luz que corre por ela (3 vezes, depois
 * para). `toLeft` faz o ponto sair do autor.ai para a esquerda.
 */
function Wire({ toLeft = false }: { toLeft?: boolean }) {
  return (
    <span className="relative mb-6 h-px w-10 sm:w-16">
      <span
        className={cn(
          'absolute inset-0 from-border-strong to-brand-border-strong',
          toLeft ? 'bg-linear-to-r' : 'bg-linear-to-l',
        )}
      />
      <span
        className={cn(
          'absolute -top-0.5 size-1.25 animate-flow rounded-full bg-brand shadow-[0_0_10px_2px_color-mix(in_srgb,var(--color-brand)_70%,transparent)] [animation-delay:500ms]',
          toLeft ? 'right-0 [--flow-distance:-40px] sm:[--flow-distance:-64px]' : 'left-0 [--flow-distance:40px] sm:[--flow-distance:64px]',
        )}
      />
    </span>
  )
}

/** Topo do diálogo: grade sumindo nas bordas, brilho da marca e o autor.ai ligado aos dois assistentes. */
function Hero() {
  return (
    <div aria-hidden className="relative isolate flex h-44 items-center justify-center overflow-hidden border-b border-border bg-bg-deep">
      <div className="absolute inset-0 -z-10 animate-glow-in bg-[radial-gradient(55%_75%_at_50%_100%,color-mix(in_srgb,var(--color-brand)_30%,transparent),transparent_70%)]" />
      <div className="absolute inset-0 -z-10 bg-[linear-gradient(var(--color-border)_1px,transparent_1px),linear-gradient(90deg,var(--color-border)_1px,transparent_1px)] bg-size-[24px_24px] mask-[radial-gradient(70%_70%_at_50%_45%,black,transparent)] opacity-70" />
      <div className="flex items-center gap-3">
        <AssistantNode icon={Sparkles} label="Claude" delay="120ms" />
        <Wire toLeft />
        <div className="mb-6 animate-dialog-in [animation-delay:60ms]">
          <span className="grid size-16 place-items-center rounded-md bg-brand shadow-[0_0_0_6px_color-mix(in_srgb,var(--color-brand)_12%,transparent),0_14px_44px_-8px_color-mix(in_srgb,var(--color-brand)_65%,transparent)]">
            <LogoGlyph className="h-8 w-7 text-brand-foreground" />
          </span>
        </div>
        <Wire />
        <AssistantNode icon={Bot} label="ChatGPT" delay="180ms" />
      </div>
    </div>
  )
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3.5">
      <span className="grid size-6 shrink-0 place-items-center rounded-full border border-brand-border-strong bg-brand-muted font-mono text-caption text-brand-lime">
        {n}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-2 pt-0.5">
        <h3 className="text-sm font-medium text-text-primary">{title}</h3>
        {children}
      </div>
    </li>
  )
}

/** Campo da URL do MCP com o copiar no próprio campo (cabe na coluna do diálogo). */
function UrlField() {
  const url = mcpUrl()
  const { copied, copy } = useCopy()
  return (
    <div className="flex h-10 min-w-0 items-center gap-2 rounded-sm border border-input-border bg-input pr-1 pl-3">
      <Link2 aria-hidden className="size-3.5 shrink-0 text-text-tertiary" />
      <code className="min-w-0 flex-1 truncate font-mono text-caption text-text-primary">{url || 'URL do MCP não configurada'}</code>
      <Button
        size="sm"
        variant={copied ? 'secondary' : 'primary'}
        icon={copied ? Check : Copy}
        aria-label="Copiar a URL do MCP"
        disabled={!url}
        onClick={() => void copy(url)}
        className="h-8"
      >
        {copied ? 'Copiado' : 'Copiar'}
      </Button>
    </div>
  )
}

/**
 * "Conecte sua IA": o convite que abre pelo banner da barra lateral. Mostra o caminho em três passos e
 * leva ao passo a passo completo de cada assistente (`/conexoes/assistente`).
 */
export function AssistantDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={overlayClass} />
        <Dialog.Content className={cn(modalPanelClass, 'max-w-130')}>
          <Hero />
          <Dialog.Close
            aria-label="Fechar"
            className="absolute top-3 right-3 grid size-8 cursor-pointer place-items-center rounded-pill bg-bg-deep/60 text-text-secondary outline-none backdrop-blur transition-[color,rotate] duration-200 hover:rotate-90 hover:text-text-primary focus-visible:outline-2 focus-visible:outline-ring coarse:size-10"
          >
            <X aria-hidden className="size-4" />
          </Dialog.Close>
          <div className="flex min-h-0 flex-col gap-5 overflow-y-auto p-6">
            <div className="flex flex-col gap-1.5">
              <Dialog.Title className="font-display text-h3 font-medium text-text-primary">Conecte sua IA ao autor.ai</Dialog.Title>
              <Dialog.Description className={modalDescriptionClass}>
                Seu ChatGPT ou Claude passa a ler sua biblioteca, a pesquisa do dia e a pipeline, e escreve ideias,
                roteiros e carrosséis direto nos seus cards.
              </Dialog.Description>
            </div>
            <ol className="stagger flex flex-col gap-4">
              <Step n={1} title="Copie a URL do MCP">
                <UrlField />
              </Step>
              <Step n={2} title="Adicione como conector">
                <p className="text-sm text-text-secondary">
                  No Claude, em Configurações → Conectores. No ChatGPT, em Apps e conectores (com o Developer Mode ligado).
                </p>
              </Step>
              <Step n={3} title="Autorize e peça">
                <p className="text-sm text-text-secondary">
                  Entre com sua conta, clique em Permitir e peça:{' '}
                  <span className="text-text-primary">“Gere 5 ideias de Reels a partir dos meus outliers”</span>.
                </p>
              </Step>
            </ol>
          </div>
          <div className={modalFooterClass}>
            <Dialog.Close asChild>
              <Button variant="ghost">Agora não</Button>
            </Dialog.Close>
            <Button asChild className="group">
              <Link href="/conexoes/assistente" onClick={() => onOpenChange(false)}>
                Ver passo a passo
                <ArrowRight aria-hidden className="transition-transform duration-200 group-hover:translate-x-0.5" />
              </Link>
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
