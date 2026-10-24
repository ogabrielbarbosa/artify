import { TemplateEditor } from '@/components/carousel/TemplateEditor'

/** Editor de template de carrossel (H). Os dados vêm no cliente, pela company do workspace. */
export default async function TemplatePage({ params }: PageProps<'/carrosseis/templates/[id]'>) {
  const { id } = await params
  return <TemplateEditor id={id} />
}
