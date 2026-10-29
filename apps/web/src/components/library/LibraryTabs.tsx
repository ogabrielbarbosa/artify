'use client'

import { Tabs, TabsList, TabsTrigger } from '@/components/ui'
import type { BaseTab, LibraryTab } from '@/lib/library-url'

const LABELS: Record<LibraryTab, string> = {
  meus: 'Meus posts',
  pesquisa: 'Pesquisa do dia',
  perfis: 'Perfis',
  conteudos: 'Conteúdos dos perfis',
  artigos: 'Artigos e PDFs',
}

const BASE_TABS: BaseTab[] = ['pesquisa', 'perfis', 'conteudos', 'artigos']

export const tabLabel = (tab: LibraryTab) => LABELS[tab]

/** Abas da Base de conhecimento; o conteúdo é da página (a aba vive na URL). */
export function LibraryTabs({ value, onChange }: { value: BaseTab; onChange: (tab: BaseTab) => void }) {
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as BaseTab)} activationMode="manual">
      <TabsList aria-label="Base de conhecimento">
        {BASE_TABS.map((t) => (
          <TabsTrigger key={t} value={t}>
            {LABELS[t]}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  )
}
