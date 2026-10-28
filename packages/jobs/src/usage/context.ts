import { AsyncLocalStorage } from 'node:async_hooks'

/** De onde veio a chamada paga: a fila e os ids do payload do job que estava rodando. */
export type UsageContext = {
  queue: string
  bossJobId: string
  companyId: string | null
  jobId: string | null
  postId: string | null
  accountId: string | null
}

const storage = new AsyncLocalStorage<UsageContext>()

const id = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

/** Roda `fn` com o contexto do job: o custo que as integrações emitirem lá dentro é dele. */
export function runWithUsageContext<T>(
  job: { name: string; id: string; data: unknown },
  fn: () => Promise<T>,
): Promise<T> {
  const d = (job.data ?? {}) as Record<string, unknown>
  return storage.run(
    {
      queue: job.name,
      bossJobId: job.id,
      companyId: id(d.companyId),
      jobId: id(d.jobId),
      postId: id(d.postId),
      accountId: id(d.accountId),
    },
    fn,
  )
}

export function currentUsageContext(): UsageContext | undefined {
  return storage.getStore()
}
