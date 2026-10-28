'use client'

import { ClientTabs } from '@/components/connect/ClientTabs'
import { ConnectedApps } from '@/components/connect/ConnectedApps'
import { McpUrl, mcpUrl } from '@/components/connect/McpUrl'
import { useWorkspace } from '@/lib/workspace'

/** Conexões → Assistente: URL do MCP, como conectar e os apps já conectados ao lado. */
export default function AssistentePage() {
  const { userId } = useWorkspace()
  const url = mcpUrl()
  return (
    <div className="flex flex-col gap-12 px-4 pt-4 pb-12 md:px-8 md:pt-7">
      <McpUrl url={url} />
      <div className="grid min-w-0 grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-12">
        <ClientTabs url={url} />
        <ConnectedApps userId={userId} />
      </div>
    </div>
  )
}
