'use client'

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Segmented } from '@/components/ui'
import { PLATFORM_LABEL, PLATFORM_PARAM, readPlatform, usePlatforms, withPlatform, type PlatformFilter } from '@/lib/platform'

type Choice = 'all' | NonNullable<PlatformFilter>

/**
 * Seletor global de rede: "Todas · Instagram · LinkedIn", guardado em `?rede=`. Com uma rede só
 * (ou antes de as contas carregarem) não aparece. Trocar mantém os outros parâmetros da URL.
 */
export function PlatformSelect() {
  const { data: platforms } = usePlatforms()
  const params = useSearchParams()
  const pathname = usePathname()
  const router = useRouter()
  if (!platforms || platforms.length < 2) return null

  const current = readPlatform(params)
  const pick = (choice: Choice) => {
    const next = choice === 'all' ? null : choice
    const qs = new URLSearchParams(params.toString())
    qs.delete(PLATFORM_PARAM)
    router.push(withPlatform(`${pathname}${qs.size ? `?${qs}` : ''}`, next))
  }

  return (
    <div className="flex justify-end px-4 pt-3 md:px-8 md:pt-4">
      <Segmented<Choice>
        label="Rede"
        value={current ?? 'all'}
        onValueChange={pick}
        options={[{ value: 'all', label: 'Todas' }, ...platforms.map((p) => ({ value: p, label: PLATFORM_LABEL[p] }))]}
      />
    </div>
  )
}
