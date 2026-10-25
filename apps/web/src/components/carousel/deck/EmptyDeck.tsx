'use client'

import { Copy, Sparkles } from 'lucide-react'
import Link from 'next/link'
import { Button, useToast } from '@/components/ui'

/** O pedido pronto para colar no assistente (o app não tem chat). */
export const deckAsk = (title: string) => `escreve o carrossel do card “${title}”`

/** Carrossel sem slides: quem escreve é o Claude ou o ChatGPT da pessoa, pelo MCP. */
export function EmptyDeck({ title }: { title: string }) {
  const { toast } = useToast()
  const ask = deckAsk(title)
  return (
    <div className="flex flex-1 items-center justify-center bg-[radial-gradient(ellipse_45%_55%_at_50%_50%,#1c1c20_0%,#000000_100%)] p-6">
      <section
        aria-label="Peça ao seu assistente"
        className="flex w-full max-w-110 flex-col items-center gap-4 rounded-md border border-border bg-surface p-6 text-center"
      >
        <span className="grid size-10 place-items-center rounded-full bg-brand-orange-muted text-brand-orange">
          <Sparkles aria-hidden className="size-5" />
        </span>
        <p className="text-body-lg text-text-primary">
          Abra no Claude ou ChatGPT e peça: <em className="text-text-secondary-fg">{ask}</em>
        </p>
        <p className="text-sm text-text-secondary">Deixe esta tela aberta: os slides aparecem aqui enquanto ele escreve.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            size="sm"
            icon={Copy}
            onClick={() => {
              void navigator.clipboard?.writeText(ask)
              toast({ title: 'Pedido copiado', tone: 'success' })
            }}
          >
            Copiar pedido
          </Button>
          <Button size="sm" variant="ghost" asChild>
            <Link href="/conexoes/assistente">Conectar o assistente</Link>
          </Button>
        </div>
      </section>
    </div>
  )
}
