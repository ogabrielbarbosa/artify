'use client'

import { JobHistory } from '@/components/connections/JobHistory'
import { OwnAccountSection } from '@/components/connections/OwnAccountSection'
import { ReferencesSection } from '@/components/connections/ReferencesSection'
import { RivalsSection } from '@/components/connections/RivalsSection'
import { SubredditsSection } from '@/components/connections/SubredditsSection'
import { PageHeader } from '@/components/shell/PageHeader'
import { useRefreshOnJobChanges } from '@/lib/queries/connections'
import { useActiveJobs } from '@/lib/queries/jobs'
import { useWorkspace } from '@/lib/workspace'

/** Conexões (mapa §6): minha conta, rivais, referências, subreddits e histórico de coletas. */
export default function ConexoesPage() {
  const { companyId, companyName } = useWorkspace()
  // Canal próprio (tópico por instância): cada linha mostra o progresso do seu job ao vivo.
  const { jobs } = useActiveJobs(companyId)
  useRefreshOnJobChanges(companyId, jobs)

  return (
    <>
      <PageHeader
        title="Conexões"
        actions={
          <p className="text-sm text-text-tertiary">Contas, subreddits e coletas do projeto {companyName}</p>
        }
      />
      <div className="flex flex-col gap-10 px-4 pt-5 pb-12 md:px-8 md:pt-7">
        <OwnAccountSection activeJobs={jobs} />
        <RivalsSection activeJobs={jobs} />
        <ReferencesSection />
        <SubredditsSection activeJobs={jobs} />
        <JobHistory activeJobs={jobs} />
      </div>
    </>
  )
}
