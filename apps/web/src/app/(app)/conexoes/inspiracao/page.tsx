'use client'

import { KnowledgeSection } from '@/components/connections/KnowledgeSection'
import { RivalsSection } from '@/components/connections/RivalsSection'
import { useRefreshOnJobChanges } from '@/lib/queries/connections'
import { useActiveJobs } from '@/lib/queries/jobs'
import { useWorkspace } from '@/lib/workspace'

/** Conexões → Inspiração: perfis de inspiração (acompanhados e só analisados) e a base de conhecimento. */
export default function InspiracaoPage() {
  const { companyId } = useWorkspace()
  const { jobs } = useActiveJobs(companyId)
  useRefreshOnJobChanges(companyId, jobs)
  return (
    <div className="flex flex-col gap-10 px-4 pt-5 pb-12 md:px-8 md:pt-7">
      <RivalsSection activeJobs={jobs} />
      <KnowledgeSection activeJobs={jobs} />
    </div>
  )
}
