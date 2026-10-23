'use client'

import { ClientTabs } from '@/components/connect/ClientTabs'
import { ConnectedApps } from '@/components/connect/ConnectedApps'
import { McpUrl, mcpUrl } from '@/components/connect/McpUrl'
import { PromptList } from '@/components/connect/PromptList'
import { ConnectTabs } from '@/components/networks/ConnectTabs'
import { PageHeader } from '@/components/shell/PageHeader'
import { useWorkspace } from '@/lib/workspace'

/** Conectar seu assistente (mapa §7.2): URL do MCP, passo a passo, prompts prontos e apps conectados. */
export default function ConectarPage() {
  const { userId } = useWorkspace()
  const url = mcpUrl()
  return (
    <>
      <PageHeader title="Conectar seu assistente" />
      <ConnectTabs />
      <div className="flex flex-col gap-10 px-4 pt-4 pb-12 md:px-10 md:pt-8">
        <McpUrl url={url} />
        <div className="grid min-w-0 grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-12">
          <ClientTabs url={url} />
          <PromptList />
        </div>
        <ConnectedApps userId={userId} />
      </div>
    </>
  )
}
