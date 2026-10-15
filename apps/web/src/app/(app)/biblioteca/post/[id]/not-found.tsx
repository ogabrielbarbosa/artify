import { ArrowLeft } from 'lucide-react'
import Link from 'next/link'
import { PageHeader } from '@/components/shell/PageHeader'
import { Button } from '@/components/ui'

/** Post que não existe (ou é de outra company): o `notFound()` do detalhe cai aqui. */
export default function PostNotFound() {
  return (
    <>
      <PageHeader title="Detalhe do post" />
      <div className="flex flex-col items-start gap-4 px-4 pt-8 md:px-8">
        <h2 className="font-display text-h3 font-medium text-text-primary">Post não encontrado</h2>
        <p className="text-body text-text-secondary">Ele pode ter sido apagado ou não pertence a esta conta.</p>
        <Button variant="outline" asChild>
          <Link href="/biblioteca">
            <ArrowLeft aria-hidden />
            Voltar para a Biblioteca
          </Link>
        </Button>
      </div>
    </>
  )
}
