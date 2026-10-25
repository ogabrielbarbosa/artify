import { JobDetail } from '@/components/connections/JobDetail'

/** I — Conexões → Coletas → detalhe de uma coleta. Os dados vêm no cliente, pela company do workspace. */
export default async function ColetaPage({ params }: PageProps<'/conexoes/coletas/[id]'>) {
  const { id } = await params
  return (
    <div className="flex flex-col gap-10 px-4 pt-5 pb-12 md:px-8 md:pt-7">
      <JobDetail id={id} />
    </div>
  )
}
