'use client'

import { ArrowRight, Check, Copy, Link2, X } from 'lucide-react'
import Link from 'next/link'
import { Dialog } from 'radix-ui'
import type { ReactNode } from 'react'
import { LogoGlyph } from '@/components/shell/Logo'
import { Button, modalDescriptionClass, modalFooterClass, modalPanelClass, overlayClass } from '@/components/ui'
import { cn } from '@/lib/cn'
import { mcpUrl, useCopy } from './McpUrl'

/**
 * IAs que aceitam conector MCP; o ícone é o oficial de cada uma (em `public/ai/`). `x`/`y` é onde fica no
 * desenho do topo (coordenadas do `HERO`), espalhadas em volta do autor.ai.
 */
const ASSISTANTS = [
  { id: 'chatgpt', label: 'ChatGPT', x: 78, y: 42 },
  { id: 'claude', label: 'Claude', x: 138, y: 164 },
  { id: 'gemini', label: 'Gemini', x: 36, y: 128 },
  { id: 'copilot', label: 'Copilot', x: 352, y: 30 },
  { id: 'perplexity', label: 'Perplexity', x: 408, y: 106 },
  { id: 'mistral', label: 'Le Chat', x: 306, y: 166 },
] as const

/** Lista legível dos nomes ("ChatGPT, Claude, … e Le Chat"). */
export const ASSISTANT_NAMES = new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(ASSISTANTS.map((a) => a.label))

/** Tela do desenho do topo (o SVG e as posições usam estas unidades; tudo escala junto). */
const HERO = { w: 444, h: 196, cx: 222, cy: 98 }

/** Fio do autor.ai até a IA: sai na horizontal do centro e chega na horizontal na IA (curva em S). */
function wirePath(x: number, y: number) {
  const dir = x < HERO.cx ? -1 : 1
  const bend = Math.abs(x - HERO.cx) * 0.55
  return `M ${HERO.cx} ${HERO.cy} C ${HERO.cx + dir * bend} ${HERO.cy}, ${x - dir * bend} ${y}, ${x} ${y}`
}

/** Um assistente no desenho: o ícone oficial num quadrado claro, como o ícone do app. */
function AssistantNode({ id, label, x, y, delay }: { id: string; label: string; x: number; y: number; delay: string }) {
  return (
    <span
      title={label}
      className="absolute grid size-10 -translate-1/2 animate-pop-in place-items-center rounded-sm bg-white shadow-raised ring-1 ring-black/5"
      style={{ left: `${(x / HERO.w) * 100}%`, top: `${(y / HERO.h) * 100}%`, animationDelay: delay }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- SVG estático pequeno, sem otimização */}
      <img src={`/ai/${id}.svg`} alt="" className="size-5.5" />
    </span>
  )
}

/**
 * Os fios: cada um se desenha do centro até a IA e depois um ponto de luz corre por ele (3 vezes, em
 * momentos diferentes, e para). Sem os pontos com movimento reduzido.
 */
function Wires() {
  return (
    <svg viewBox={`0 0 ${HERO.w} ${HERO.h}`} className="absolute inset-0 size-full overflow-visible" fill="none">
      <defs>
        <radialGradient id="assistant-wire" cx={HERO.cx} cy={HERO.cy} r={HERO.w / 2} gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--color-brand)" stopOpacity="0.9" />
          <stop offset="1" stopColor="var(--color-border-strong)" />
        </radialGradient>
      </defs>
      {ASSISTANTS.map((a, i) => (
        <path
          key={a.id}
          d={wirePath(a.x, a.y)}
          pathLength={1}
          stroke="url(#assistant-wire)"
          strokeWidth={1}
          strokeDasharray={1}
          className="animate-draw"
          style={{ animationDelay: `${80 + i * 60}ms` }}
        />
      ))}
      <g className="motion-reduce:hidden">
        {ASSISTANTS.map((a, i) => (
          <circle key={a.id} r={2.5} fill="var(--color-brand)" opacity={0} className="drop-shadow-[0_0_4px_var(--color-brand)]">
            <animateMotion path={wirePath(a.x, a.y)} dur="1.8s" begin={`${0.9 + i * 0.35}s`} repeatCount="3" calcMode="spline" keyTimes="0;1" keySplines="0.16 1 0.3 1" />
            <animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.1;0.75;1" dur="1.8s" begin={`${0.9 + i * 0.35}s`} repeatCount="3" />
          </circle>
        ))}
      </g>
    </svg>
  )
}

/** Topo do diálogo: grade sumindo nas bordas, brilho da marca e o autor.ai ligado às IAs espalhadas. */
function Hero() {
  return (
    <div aria-hidden className="relative isolate flex items-center justify-center overflow-hidden border-b border-border bg-bg-deep px-4 py-3">
      <div className="absolute inset-0 -z-10 animate-glow-in bg-[radial-gradient(55%_75%_at_50%_100%,color-mix(in_srgb,var(--color-brand)_30%,transparent),transparent_70%)]" />
      <div className="absolute inset-0 -z-10 bg-[linear-gradient(var(--color-border)_1px,transparent_1px),linear-gradient(90deg,var(--color-border)_1px,transparent_1px)] bg-size-[24px_24px] mask-[radial-gradient(70%_70%_at_50%_45%,black,transparent)] opacity-70" />
      <div className="relative aspect-444/196 w-full max-w-111">
        <Wires />
        {ASSISTANTS.map((a, i) => (
          <AssistantNode key={a.id} id={a.id} label={a.label} x={a.x} y={a.y} delay={`${260 + i * 60}ms`} />
        ))}
        <span className="absolute top-1/2 left-1/2 -translate-1/2">
          <span className="grid size-16 animate-dialog-in place-items-center rounded-md bg-brand shadow-[0_0_0_6px_color-mix(in_srgb,var(--color-brand)_12%,transparent),0_14px_44px_-8px_color-mix(in_srgb,var(--color-brand)_65%,transparent)] [animation-delay:60ms]">
            <LogoGlyph className="h-8 w-7 text-brand-foreground" />
          </span>
        </span>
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
                Sua IA passa a ler sua biblioteca, a pesquisa do dia e a pipeline, e escreve ideias, roteiros e
                carrosséis direto nos seus cards. Funciona com {ASSISTANT_NAMES}, ou qualquer IA que aceite conector MCP.
              </Dialog.Description>
            </div>
            <ol className="stagger flex flex-col gap-4">
              <Step n={1} title="Copie a URL do MCP">
                <UrlField />
              </Step>
              <Step n={2} title="Adicione como conector">
                <p className="text-sm text-text-secondary">
                  No Claude, em Configurações → Conectores. No ChatGPT, em Apps e conectores (com o Developer Mode ligado).
                  Nas outras, procure por conector ou servidor MCP personalizado.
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
