import { and, eq, isNull, sql as dsql } from 'drizzle-orm'
import { createServiceDb, schema } from '@repo/db'
import type { JobDeps } from '../deps.js'

/** Texto do embedding de um hook: o hook falado, o modelo e o tema, para a busca achar por assunto e por forma. */
function hookText(h: { spokenHook: string; framework: string | null; topic: string | null; topicSummary: string | null; niche: string | null }) {
  return [h.spokenHook, h.framework, h.topicSummary ?? h.topic, h.niche].filter((v) => v?.trim()).join('\n')
}

/**
 * Gera o embedding dos hooks da biblioteca que ainda não têm (`search_hooks`
 * só acha os que têm). Roda quando os workers sobem; com tudo pronto, não faz
 * nada. Devolve quantos gravou.
 */
export async function embedHookLibrary(deps: Pick<JobDeps, 'sql' | 'ai'>, opts: { batch?: number } = {}): Promise<number> {
  const db = createServiceDb(deps.sql)
  const h = schema.hookLibrary
  let done = 0
  for (;;) {
    const rows = await db
      .select({
        id: h.id,
        spokenHook: h.spokenHook,
        framework: h.framework,
        topic: h.topic,
        topicSummary: h.topicSummary,
        niche: h.niche,
      })
      .from(h)
      .where(isNull(h.embedding))
      .orderBy(h.id)
      .limit(opts.batch ?? 50)
    if (rows.length === 0) return done
    for (const row of rows) {
      const embedding = await deps.ai.embed(hookText(row))
      await db
        .update(h)
        .set({ embedding: dsql`${`[${embedding.join(',')}]`}::extensions.vector` as never })
        .where(and(eq(h.id, row.id), isNull(h.embedding)))
      done++
    }
  }
}
