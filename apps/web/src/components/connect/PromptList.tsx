'use client'

import { Check, Copy } from 'lucide-react'
import { PROMPTS, type PromptDef } from '@repo/core/mcp-prompts'
import { Button } from '@/components/ui'
import { PROMPT_ASKS } from './asks'
import { useCopy } from './McpUrl'

/** A descrição vem do MCP com `código` entre crases: aqui só o texto, sem as crases. */
const plain = (text: string) => text.replaceAll('`', '')

function AskItem({ prompt }: { prompt: PromptDef }) {
  const { copied, copy } = useCopy()
  const ask = PROMPT_ASKS[prompt.name] ?? prompt.title
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-surface p-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h3 className="text-[15px] leading-5 font-medium text-text-primary">{prompt.title}</h3>
        <p className="line-clamp-2 text-sm leading-[1.45] text-text-secondary">{plain(prompt.description)}</p>
      </div>
      <div className="mt-auto flex min-w-0 items-center gap-2 rounded-sm border border-border bg-input py-1 pr-1 pl-3">
        <p className="min-w-0 flex-1 text-sm text-text-primary">“{ask}”</p>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Copiar o pedido: ${prompt.title}`}
          icon={copied ? Check : Copy}
          onClick={() => void copy(ask)}
        />
      </div>
    </li>
  )
}

/**
 * "O que pedir": os 10 playbooks do MCP (`@repo/core/mcp-prompts`) como pedidos em português. A IA acha o
 * método sozinha (`get_playbook`), então funciona em qualquer cliente, com ou sem menu de prompts.
 */
export function PromptList() {
  return (
    <section aria-labelledby="o-que-pedir" className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h2 id="o-que-pedir" className="font-display text-section font-medium text-text-primary">
          O que pedir
        </h2>
        <p className="text-sm text-text-secondary">
          Peça com suas palavras: a IA segue o método do autor.ai sozinha. No Claude e no Cursor, os mesmos métodos também
          aparecem no menu de prompts.
        </p>
      </div>
      <ul aria-label="O que pedir" className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {PROMPTS.map((p) => (
          <AskItem key={p.name} prompt={p} />
        ))}
      </ul>
    </section>
  )
}
