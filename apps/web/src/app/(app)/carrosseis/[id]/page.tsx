import type { Viewport } from 'next'
import { DeckEditor } from '@/components/carousel/deck/DeckEditor'

/**
 * O texto do slide é editado no lugar, na fonte da escala do slide (menos de 16 px): sem travar a
 * escala o Safari do iPhone daria zoom a cada toque num campo.
 */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  viewportFit: 'cover',
  themeColor: '#09090b',
}

/** Editor de carrossel (I, formato único). Os dados vêm no cliente, pela company do workspace. */
export default async function CarouselEditorPage({ params }: PageProps<'/carrosseis/[id]'>) {
  const { id } = await params
  return <DeckEditor cardId={id} />
}
