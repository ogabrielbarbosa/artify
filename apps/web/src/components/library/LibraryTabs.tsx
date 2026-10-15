'use client'

import { Tabs, TabsList, TabsTrigger } from '@/components/ui'
import type { LibraryTab } from '@/lib/library-url'

const TABS: { value: LibraryTab; label: string }[] = [
  { value: 'meus', label: 'Meus posts' },
  { value: 'rivais', label: 'Rivais' },
  { value: 'referencias', label: 'Referências' },
  { value: 'reddit', label: 'Reddit' },
]

export const tabLabel = (tab: LibraryTab) => TABS.find((t) => t.value === tab)!.label

/** Abas da Biblioteca; o conteúdo é da página (a aba vive na URL). */
export function LibraryTabs({ value, onChange }: { value: LibraryTab; onChange: (tab: LibraryTab) => void }) {
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as LibraryTab)} activationMode="manual">
      <TabsList aria-label="Biblioteca">
        {TABS.map((t) => (
          <TabsTrigger key={t.value} value={t.value}>
            {t.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  )
}
