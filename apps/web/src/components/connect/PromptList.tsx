'use client'

import { Check, Copy } from 'lucide-react'
import { PROMPTS, type PromptDef } from '@repo/core/mcp-prompts'
import { Button } from '@/components/ui'
import { useCopy } from './McpUrl'

/** A descrição vem do MCP com `código` entre crases: vira mono. */
function Description({ text }: { text: string }) {
  return (
    <p className="text-sm leading-[1.45] text-text-secondary">
      {text.split('`').map((part, i) =>
        i % 2 ? (
          <code key={i} className="font-mono text-caption text-text-primary">
            {part}
          </code>
        ) : (
          part
        ),
      )}
    </p>
  )
}

function PromptItem({ prompt }: { prompt: PromptDef }) {
  const { copied, copy } = useCopy()
  return (
    <li className="flex items-start gap-3 px-4 py-3.5">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="font-mono text-sm font-medium text-text-primary">
          <span aria-hidden className="mr-1.5 text-outlier-viral">
            /
          </span>
          {prompt.name}
        </p>
        <Description text={prompt.description} />
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Copiar o prompt ${prompt.name}`}
        icon={copied ? Check : Copy}
        // Para clientes sem suporte a prompts: o texto inteiro, com `<card_id>` etc. no lugar dos argumentos.
        onClick={() => void copy(prompt.render())}
      />
    </li>
  )
}

/** "Prompts prontos": os 10 prompts do MCP (`@repo/core/mcp-prompts`), cada um com o texto para copiar. */
export function PromptList() {
  return (
    <section aria-labelledby="prompts-prontos" className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="prompts-prontos" className="font-display text-section font-medium text-text-primary">
          Prompts prontos
        </h2>
        <p className="text-sm text-text-secondary">Aparecem no menu do seu assistente. É só escolher.</p>
      </div>
      <ul
        aria-label="Prompts prontos"
        className="flex flex-col divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface"
      >
        {PROMPTS.map((p) => (
          <PromptItem key={p.name} prompt={p} />
        ))}
      </ul>
    </section>
  )
}
