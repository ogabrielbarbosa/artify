'use client'

import { ClientTabs } from '@/components/connect/ClientTabs'
import { ConnectedApps } from '@/components/connect/ConnectedApps'
import { McpUrl, mcpUrl } from '@/components/connect/McpUrl'
import { PromptList } from '@/components/connect/PromptList'
import { useWorkspace } from '@/lib/workspace'

/** Conexões → Assistente (o antigo `/conectar`): URL do MCP, passo a passo, prompts prontos e apps conectados. */
export default function AssistentePage() {
  const { userId } = useWorkspace()
  const url = mcpUrl()
  return (
    <div className="flex flex-col gap-10 px-4 pt-4 pb-12 md:px-8 md:pt-7">
      <McpUrl url={url} />
      <div className="grid min-w-0 grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-12">
        <ClientTabs url={url} />
        <PromptList />
      </div>
      <ConnectedApps userId={userId} />
    </div>
  )
}
