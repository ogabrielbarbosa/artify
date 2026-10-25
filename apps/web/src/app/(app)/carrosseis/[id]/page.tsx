import { DeckEditor } from '@/components/carousel/deck/DeckEditor'

/** Editor de carrossel (I, formato único). Os dados vêm no cliente, pela company do workspace. */
export default async function CarouselEditorPage({ params }: PageProps<'/carrosseis/[id]'>) {
  const { id } = await params
  return <DeckEditor cardId={id} />
}
