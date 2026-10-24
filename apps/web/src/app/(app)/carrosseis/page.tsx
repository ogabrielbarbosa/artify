'use client'

import { Suspense } from 'react'
import { CarouselList } from '@/components/carousel/CarouselList'
import { CarouselTabs } from '@/components/carousel/CarouselTabs'
import { PageHeader } from '@/components/shell/PageHeader'
import { PlatformSelect } from '@/components/shell/PlatformSelect'

/** Carrosséis (H): carrosséis e documentos da pipeline; abre o editor slide a slide. */
export default function CarrosseisPage() {
  return (
    <>
      <PageHeader title="Carrosséis" actions={<PlatformSelect />} />
      <CarouselTabs />
      {/* useSearchParams (filtro de rede) numa página estática pede um limite de Suspense. */}
      <Suspense fallback={null}>
        <CarouselList />
      </Suspense>
    </>
  )
}
