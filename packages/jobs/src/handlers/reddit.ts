import { and, eq, sql as dsql } from 'drizzle-orm'
import { createServiceDb, schema } from '@repo/db'
import { REDDIT_POSTS_PER_SUBREDDIT } from '../config.js'
import type { JobDeps, JobOrigin } from '../deps.js'
import { enqueueRedditSync } from '../enqueue.js'
import { startJob } from '../store/jobs.js'

const DAILY_REDDIT_ORIGIN: JobOrigin = { origin: 'automation', originDetail: 'daily_reddit', createdBy: null }

const excluded = (column: string) => dsql.raw(`excluded.${column}`)

/**
 * Busca o top dos subreddits ativos da company e faz upsert em `reddit_post`
 * por (company_id, external_id), atualizando título, corpo, score e comentários.
 * Post de subreddit que não é da company é descartado. Não há itens a esperar
 * (sem análise por post), então o job fecha como `succeeded` ao final.
 */
export async function syncReddit(deps: JobDeps, data: { companyId: string; jobId: string }): Promise<void> {
  const db = createServiceDb(deps.sql)
  const active = await db
    .select({ id: schema.subreddit.id, name: schema.subreddit.name })
    .from(schema.subreddit)
    .where(and(eq(schema.subreddit.companyId, data.companyId), eq(schema.subreddit.isActive, true)))

  if (active.length > 0) {
    const idByName = new Map(active.map((s) => [s.name, s.id]))
    const fetched = await deps.reddit.fetchTop([...idByName.keys()], REDDIT_POSTS_PER_SUBREDDIT)

    // O mesmo externalId duas vezes no lote quebraria o ON CONFLICT.
    const byExternal = new Map<string, (typeof schema.redditPost.$inferInsert)>()
    for (const p of fetched) {
      const subredditId = idByName.get(p.subreddit)
      if (!subredditId) continue
      byExternal.set(p.externalId, {
        companyId: data.companyId,
        subredditId,
        externalId: p.externalId,
        title: p.title,
        body: p.body,
        score: p.score,
        numComments: p.numComments,
        url: p.url,
        postedAt: p.postedAt,
      })
    }

    if (byExternal.size > 0) {
      await db
        .insert(schema.redditPost)
        .values([...byExternal.values()])
        .onConflictDoUpdate({
          target: [schema.redditPost.companyId, schema.redditPost.externalId],
          set: {
            title: excluded('title'),
            body: excluded('body'),
            score: excluded('score'),
            numComments: excluded('num_comments'),
          },
        })
    }
  }

  await startJob(deps.sql, data.jobId, 0)
}

/**
 * Um `sync_reddit` por company com pelo menos um subreddit ativo. Cada company
 * é enfileirada à parte (job + envio atômicos): uma que falha é registrada no
 * log e não impede as outras.
 */
export async function dailyReddit(deps: JobDeps): Promise<void> {
  const companies = await createServiceDb(deps.sql)
    .selectDistinct({ companyId: schema.subreddit.companyId })
    .from(schema.subreddit)
    .where(eq(schema.subreddit.isActive, true))

  for (const c of companies) {
    try {
      await enqueueRedditSync(deps, { companyId: c.companyId, ...DAILY_REDDIT_ORIGIN })
    } catch (err) {
      console.error(`dailyReddit: falhou ao enfileirar a company ${c.companyId}`, err)
    }
  }
}
