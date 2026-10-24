'use client'

import { OwnAccountSection } from '@/components/connections/OwnAccountSection'
import { useRefreshOnJobChanges } from '@/lib/queries/connections'
import { useActiveJobs } from '@/lib/queries/jobs'
import { useWorkspace } from '@/lib/workspace'

/** Conexões → Minhas redes: a conta própria de cada rede, com a conexão oficial. */
export default function MinhasRedesPage() {
  const { companyId } = useWorkspace()
  // Canal próprio (tópico por instância): cada linha mostra o progresso do seu job ao vivo.
  const { jobs } = useActiveJobs(companyId)
  useRefreshOnJobChanges(companyId, jobs)
  return (
    <div className="flex flex-col gap-10 px-4 pt-5 pb-12 md:px-8 md:pt-7">
      <OwnAccountSection activeJobs={jobs} />
    </div>
  )
}
