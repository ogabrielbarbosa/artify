'use client'

import { JobHistory } from '@/components/connections/JobHistory'
import { useRefreshOnJobChanges } from '@/lib/queries/connections'
import { useActiveJobs } from '@/lib/queries/jobs'
import { useWorkspace } from '@/lib/workspace'

/** Conexões → Coletas: histórico de coletas de todas as contas. */
export default function ColetasPage() {
  const { companyId } = useWorkspace()
  const { jobs } = useActiveJobs(companyId)
  useRefreshOnJobChanges(companyId, jobs)
  return (
    <div className="flex flex-col gap-10 px-4 pt-5 pb-12 md:px-8 md:pt-7">
      <JobHistory activeJobs={jobs} />
    </div>
  )
}
