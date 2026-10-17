import { and, eq } from 'drizzle-orm'
import { createServiceDb, schema } from '@repo/db'
import type { AnalyzePostData, JobDeps } from '../deps.js'
import { INGEST_POST_LIMIT } from '../config.js'
import { failJob, startJob } from '../store/jobs.js'
import { refreshProfile } from './profile.js'
import { upsertPosts } from '../store/posts.js'

export type AccountJobData = { accountId: string; companyId: string; jobId: string }

/**
 * Caminho comum de `ingestAccount` e `syncAccount`. Com `profile`, coleta o
 * perfil antes (`refreshProfile`); sem, só confere que a conta existe. Erros do
 * Apify lançam (o pg-boss faz o retry); perfil inexistente ou privado é
 * definitivo e não lança.
 */
export async function collectAccount(
  deps: JobDeps,
  data: AccountJobData,
  opts: { newerThan?: Date; profile: boolean },
): Promise<void> {
  const db = createServiceDb(deps.sql)
  const where = and(eq(schema.account.id, data.accountId), eq(schema.account.companyId, data.companyId))

  if (opts.profile) {
    const result = await refreshProfile(deps, { companyId: data.companyId, accountId: data.accountId })
    if (result !== 'ok') {
      await failJob(deps.sql, data.jobId, result)
      return
    }
  }

  const [account] = await db.select({ handle: schema.account.handle, platform: schema.account.platform }).from(schema.account).where(where)
  if (!account) {
    // Conta removida depois de enfileirar: nada a coletar, sem retry.
    await failJob(deps.sql, data.jobId, 'account_deleted')
    return
  }

  const fetched = await deps.platforms[account.platform].fetchPosts(account.handle, {
    limit: INGEST_POST_LIMIT,
    ...(opts.newerThan ? { newerThan: opts.newerThan } : {}),
  })
  // O actor pode devolver posts fixados antigos mesmo com `onlyPostsNewerThan`.
  const newerThan = opts.newerThan
  const posts = newerThan ? fetched.filter((p) => p.postedAt >= newerThan) : fetched

  const upserted = await upsertPosts(deps.sql, {
    companyId: data.companyId,
    accountId: data.accountId,
    platform: account.platform,
    jobId: data.jobId,
    posts,
    capturedAt: deps.now(),
  })
  const fresh = upserted.filter((u) => u.isNew)

  // Num retry da ingestão, os mesmos posts voltam como `isNew` (first_job_id é
  // este job) e são reenviados com o mesmo `singletonKey` `${jobId}:${postId}`
  // (`bossEnqueue`): a política `exclusive` de `analyze_post` descarta o envio
  // se a análise da 1ª tentativa ainda está na fila ou rodando, e ela conta uma
  // vez só no progresso zerado aqui. Janela que sobra: uma análise que avança o
  // job depois do `startJob` abaixo e termina antes do reenvio dela roda de novo
  // e conta duas vezes, fechando o job um pouco antes. A análise em si não
  // duplica (unique por post+model) e job fechado não reabre.
  await startJob(deps.sql, data.jobId, fresh.length)
  for (const { postId, post } of fresh) {
    const payload: AnalyzePostData = { postId, companyId: data.companyId, jobId: data.jobId, media: post.media }
    await deps.enqueue('analyze_post', payload)
  }
}

/** Perfil + últimos `INGEST_POST_LIMIT` posts; um `analyze_post` por post novo. */
export function ingestAccount(deps: JobDeps, data: AccountJobData): Promise<void> {
  return collectAccount(deps, data, { profile: true })
}
