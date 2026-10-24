'use client'

import { CarouselTabs } from '@/components/carousel/CarouselTabs'
import { TemplateList } from '@/components/carousel/TemplateList'
import { PageHeader } from '@/components/shell/PageHeader'

/** Carrosséis → Templates (H): o visual dos slides (antes em Configurações → Visual do carrossel). */
export default function TemplatesPage() {
  return (
    <>
      <PageHeader title="Carrosséis" />
      <CarouselTabs />
      <TemplateList />
    </>
  )
}
