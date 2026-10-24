'use client'

import { Copy, Sparkles } from 'lucide-react'
import Link from 'next/link'
import { Button, useToast } from '@/components/ui'

/** Frase pronta para colar no Claude/ChatGPT (o app não tem chat: quem escreve é o assistente da pessoa). */
export const askPhrase = (title: string) =>
  `No autor.ai, escreva o carrossel do card «${title}» a partir do card de origem, seguindo o playbook escrever_carrossel.`

export function AskAssistantBox({ title }: { title: string }) {
  const { toast } = useToast()
  const phrase = askPhrase(title)
  return (
    <section aria-label="Peça ao seu assistente" className="flex flex-col gap-3 rounded-md border border-brand-border bg-brand-muted p-4">
      <h2 className="flex items-center gap-2 text-sm font-medium text-text-primary">
        <Sparkles aria-hidden className="size-4" />
        Peça ao seu assistente
      </h2>
      <p className="text-sm text-text-secondary">
        Deixe esta tela aberta e cole no Claude ou no ChatGPT conectado ao autor.ai. Os slides aparecem aqui enquanto ele escreve.
      </p>
      <p className="rounded-sm bg-surface px-3 py-2 text-sm text-text-primary">{phrase}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          icon={Copy}
          onClick={() => {
            void navigator.clipboard?.writeText(phrase)
            toast({ title: 'Frase copiada', tone: 'success' })
          }}
        >
          Copiar frase
        </Button>
        <Button size="sm" variant="ghost" asChild>
          <Link href="/conexoes/assistente">Conectar o assistente</Link>
        </Button>
      </div>
    </section>
  )
}
