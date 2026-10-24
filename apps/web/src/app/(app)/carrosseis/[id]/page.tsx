import { Suspense } from 'react'
import { CarouselEditor } from '@/components/carousel/CarouselEditor'

/** Editor de carrossel (H). Os dados vêm no cliente, pela company do workspace. */
export default async function CarouselEditorPage({ params }: PageProps<'/carrosseis/[id]'>) {
  const { id } = await params
  return (
    // useSearchParams (?origem=1) pede um limite de Suspense.
    <Suspense fallback={null}>
      <CarouselEditor id={id} />
    </Suspense>
  )
}
