'use client'

import { Check, Copy, Link2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Badge, Button } from '@/components/ui'

/** URL do servidor MCP (`NEXT_PUBLIC_MCP_URL`, com o `/mcp`); vazia se não configurada. */
export const mcpUrl = (): string => process.env.NEXT_PUBLIC_MCP_URL?.trim() ?? ''

/** Copia texto para a área de transferência; `copied` fica `true` por 2 s depois de copiar. */
export function useCopy(): { copied: boolean; copy: (text: string) => Promise<boolean> } {
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const t = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(t)
  }, [copied])
  return {
    copied,
    copy: (text) =>
      navigator.clipboard.writeText(text).then(
        () => {
          setCopied(true)
          return true
        },
        () => false,
      ),
  }
}

/**
 * Banner "Sua URL do MCP": f gradiente da marca, borda brand, campo mono + Primary "Copiar". O layout
 * segue a largura do próprio banner (container query), não a da tela: no onboarding a coluna é estreita.
 */
export function McpUrl({ url }: { url: string }) {
  const { copied, copy } = useCopy()
  return (
    <section
      aria-labelledby="mcp-url-title"
      className="@container rounded-lg border border-brand-border bg-[linear-gradient(135deg,color-mix(in_srgb,var(--color-brand)_6%,var(--color-surface)),var(--color-surface)_60%)] p-5 md:p-8"
    >
      <div className="flex flex-col gap-5 @3xl:flex-row @3xl:items-center @3xl:justify-between @3xl:gap-10">
        <div className="flex min-w-0 flex-col gap-2 @3xl:max-w-115 @3xl:basis-2/5">
          <div className="flex items-center gap-2.5">
            <h2 id="mcp-url-title" className="font-display text-h3 font-medium text-text-primary">
              Sua URL do MCP
            </h2>
            {url && (
              <Badge tone="success" size="sm">
                Ativo
              </Badge>
            )}
          </div>
          <p className="text-body leading-[1.55] text-text-secondary">
            Uma URL só, para qualquer IA que aceite conector MCP: ChatGPT, Claude, Cursor, Claude Code e outras. Ela
            passa a ler sua biblioteca, gerar ideias e escrever direto na pipeline.
          </p>
        </div>
        <div className="flex min-w-0 flex-col gap-2.5 @md:flex-row @md:items-center @3xl:max-w-140 @3xl:flex-1">
          <div className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-sm border border-input-border bg-input px-3.5">
            <Link2 aria-hidden className="size-4 shrink-0 text-text-secondary" />
            <code className="truncate font-mono text-sm text-text-primary">{url || 'URL do MCP não configurada'}</code>
          </div>
          <Button
            icon={copied ? Check : Copy}
            aria-label="Copiar a URL do MCP"
            disabled={!url}
            onClick={() => void copy(url)}
            className="h-11"
          >
            {copied ? 'Copiado' : 'Copiar'}
          </Button>
        </div>
      </div>
    </section>
  )
}
