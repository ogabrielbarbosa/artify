'use client'

import { CircleCheck, LoaderCircle, ShieldCheck } from 'lucide-react'
import { ClientTabs } from '@/components/connect/ClientTabs'
import { McpUrl, mcpUrl } from '@/components/connect/McpUrl'
import { useAssistantStatus } from '@/lib/queries/oauth'

const hourMinute = (iso: string) =>
  new Date(iso).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' })

/** Passo do assistente (último) no onboarding: URL do MCP, passo a passo por cliente e o status, verde na primeira chamada. */
export function StepAssistant({ userId }: { userId: string }) {
  const url = mcpUrl()
  const status = useAssistantStatus(userId)
  const s = status.data
  return (
    <div className="flex flex-col gap-8">
      <McpUrl url={url} />
      <ClientTabs url={url} />
      <p role="status" className="flex items-center gap-2 text-sm text-text-secondary">
        {s?.state === 'connected' ? (
          <>
            <CircleCheck aria-hidden className="size-4 text-success" />
            {`Conectado: primeira chamada recebida às ${hourMinute(s.firstCallAt)}.`}
          </>
        ) : s?.state === 'authorized' ? (
          <>
            <ShieldCheck aria-hidden className="size-4 text-brand" />
            Autorizado. Agora peça ao assistente: &apos;chame get_workspace do autor.ai&apos;.
          </>
        ) : (
          <>
            <LoaderCircle aria-hidden className="size-4 animate-spin" />
            Esperando a conexão. Siga o passo a passo acima.
          </>
        )}
      </p>
    </div>
  )
}
