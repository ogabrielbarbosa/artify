import { readFileSync } from 'node:fs'
import { z } from 'zod'
import type { Sql } from '@repo/db'
import { COMMENTS_CLUSTER_BATCH, COMMENTS_RETENTION_DAYS } from '../config.js'
import type { JobDeps } from '../deps.js'
import { businessLines, loadResearchBusiness } from '../research/business.js'
import { stripMentions } from './filter.js'

// O build copia `src/comments/prompts` para `dist/comments/prompts`.
export const CLUSTER_PROMPT = readFileSync(new URL('./prompts/cluster.md', import.meta.url), 'utf8')

export const CommentClusters = z.object({
  questions: z.array(
    z.object({
      existing: z.string().nullable().describe('ref da pergunta existente (q1…) ou null para nova'),
      text: z.string().describe('a pergunta, pedido, objeção ou elogio, em uma frase curta na voz do público'),
      kind: z.enum(['question', 'request', 'objection', 'praise']),
      comment_refs: z.array(z.string()).describe('refs dos comentários do grupo (c1…), pelo menos um'),
    }),
  ),
  ignored_refs: z.array(z.string()),
})
export type CommentClusters = z.infer<typeof CommentClusters>

/** Perguntas existentes que entram no prompt (as `open` e as tratadas recentes). */
const EXISTING_MAX = 200
const QUESTION_MAX = 300
const EXCERPT_MAX = 200
const EXAMPLES_MAX = 5
const COMMENT_IN_PROMPT = 300
/** Freio contra laço: lotes por chamada. */
const MAX_BATCHES = 20

type BatchComment = {
  id: string
  text: string
  like_count: number
  post_id: string | null
  commented_at: Date
  post_title: string | null
}
type Existing = { id: string; text: string; kind: string; status: string }
type Example = { comment_id: string; post_id: string | null; excerpt: string; like_count: number }

const cut = (s: string, n: number) => [...s.trim()].slice(0, n).join('')

async function loadBatch(sql: Sql, companyId: string): Promise<BatchComment[]> {
  return sql<BatchComment[]>`
    select c.id, c.text, c.like_count, c.post_id, c.commented_at,
      coalesce(
        (select pa.topic from public.post_analysis pa where pa.post_id = c.post_id and pa.topic is not null
          order by pa.created_at desc limit 1),
        left(p.caption, 80)
      ) as post_title
    from public.audience_comment c
    left join public.post p on p.id = c.post_id
    where c.company_id = ${companyId} and c.clustered_at is null
    order by c.commented_at desc, c.id
    limit ${COMMENTS_CLUSTER_BATCH}`
}

async function loadExisting(sql: Sql, companyId: string): Promise<Existing[]> {
  return sql<Existing[]>`
    select id, text, kind, status from public.audience_question
    where company_id = ${companyId}
      and (status = 'open' or last_seen > now() - make_interval(days => ${COMMENTS_RETENTION_DAYS}))
    order by (status = 'open') desc, mentions desc, last_seen desc
    limit ${EXISTING_MAX}`
}

/** Texto do lote para o Gemini: contexto, perguntas existentes (`q<n>`) e comentários (`c<n>`). */
export function clusterText(a: {
  niche: string | null
  business: string
  existing: Existing[]
  comments: BatchComment[]
}): string {
  const qs = a.existing.map((q, i) => `q${i + 1} [${q.kind}/${q.status}] ${q.text}`)
  const cs = a.comments.map(
    (c, i) =>
      `c${i + 1} (♥ ${c.like_count}${c.post_title ? ` · post: ${cut(c.post_title, 80)}` : ''}) ${cut(c.text, COMMENT_IN_PROMPT)}`,
  )
  return [
    `Nicho: ${a.niche ?? '(não informado)'}`,
    a.business,
    `Perguntas existentes:\n${qs.join('\n') || '(nenhuma)'}`,
    `Comentários:\n${cs.join('\n')}`,
  ].join('\n\n')
}

type Group = { existing: Existing | null; text: string; kind: Existing['kind']; comments: BatchComment[] }

/** Regras de validação do spec: refs inválidos saem, comentário fica no primeiro grupo, `existing` inválido vira novo. */
export function validateClusters(out: CommentClusters, existing: Existing[], comments: BatchComment[]): Group[] {
  const byRef = new Map(comments.map((c, i) => [`c${i + 1}`, c]))
  const qByRef = new Map(existing.map((q, i) => [`q${i + 1}`, q]))
  const used = new Set<string>()
  const groups: Group[] = []
  for (const q of out.questions) {
    const members: BatchComment[] = []
    for (const ref of q.comment_refs) {
      const c = byRef.get(ref.trim())
      if (!c || used.has(c.id)) continue
      used.add(c.id)
      members.push(c)
    }
    const text = cut(stripMentions(q.text), QUESTION_MAX)
    if (members.length === 0 || (!text && !q.existing)) continue
    const ex = q.existing ? (qByRef.get(q.existing.trim()) ?? null) : null
    if (!ex && !text) continue
    groups.push({ existing: ex, text, kind: q.kind, comments: members })
  }
  return groups
}

const examplesOf = (cs: BatchComment[]): Example[] =>
  cs.map((c) => ({ comment_id: c.id, post_id: c.post_id, excerpt: cut(stripMentions(c.text), EXCERPT_MAX), like_count: c.like_count }))

function topExamples(list: Example[]): Example[] {
  const seen = new Set<string>()
  return list
    .sort((a, b) => b.like_count - a.like_count)
    .filter((e) => (seen.has(e.comment_id) ? false : (seen.add(e.comment_id), true)))
    .slice(0, EXAMPLES_MAX)
}

async function applyBatch(sql: Sql, companyId: string, batch: BatchComment[], groups: Group[]) {
  let created = 0
  let updated = 0
  await sql.begin(async (tx) => {
    for (const g of groups) {
      const mentions = g.comments.length
      const likes = g.comments.reduce((s, c) => s + c.like_count, 0)
      const times = g.comments.map((c) => new Date(c.commented_at).getTime())
      const first = new Date(Math.min(...times)).toISOString()
      const last = new Date(Math.max(...times)).toISOString()
      const postIds = [...new Set(g.comments.map((c) => c.post_id).filter((p): p is string => !!p))]
      // Literal de array: o postgres.js não infere o tipo de array vazio em parâmetro.
      const postIdsLit = `{${postIds.join(',')}}`
      let questionId: string
      if (g.existing) {
        const [cur] = await tx<{ examples: Example[] }[]>`
          select examples from public.audience_question where id = ${g.existing.id} for update`
        const examples = topExamples([...(cur?.examples ?? []), ...examplesOf(g.comments)])
        await tx`
          update public.audience_question set
            mentions = mentions + ${mentions}, likes = likes + ${likes},
            last_seen = greatest(last_seen, ${last}::timestamptz), first_seen = least(first_seen, ${first}::timestamptz),
            post_ids = (select coalesce(array_agg(distinct x), '{}') from unnest(post_ids || ${postIdsLit}::uuid[]) as x),
            examples = ${JSON.stringify(examples)}::jsonb
          where id = ${g.existing.id}`
        questionId = g.existing.id
        updated++
      } else {
        const [row] = await tx<{ id: string }[]>`
          insert into public.audience_question (company_id, platform, text, kind, mentions, likes, first_seen, last_seen,
            examples, post_ids)
          values (${companyId}, 'instagram', ${g.text}, ${g.kind}, ${mentions}, ${likes}, ${first}, ${last},
            ${JSON.stringify(topExamples(examplesOf(g.comments)))}::jsonb, ${postIdsLit}::uuid[])
          returning id`
        questionId = row!.id
        created++
      }
      const ids = g.comments.map((c) => c.id)
      await tx`
        update public.audience_comment set question_id = ${questionId}, clustered_at = now()
        where id in ${tx(ids)}`
    }
    // Todo o lote sai da fila, inclusive os ignorados e os que o modelo esqueceu.
    const all = batch.map((c) => c.id)
    await tx`update public.audience_comment set clustered_at = now() where id in ${tx(all)} and clustered_at is null`
  })
  return { created, updated }
}

/**
 * Agrupa (Gemini, só texto) os comentários da company ainda sem `clustered_at`,
 * em lotes de `COMMENTS_CLUSTER_BATCH`, mais recentes primeiro. A contagem de
 * menções é nossa, nunca do modelo. Erro do Gemini relança: o lote só é marcado
 * depois de aplicado, então o retry não duplica.
 */
export async function clusterComments(
  deps: Pick<JobDeps, 'sql' | 'ai'>,
  companyId: string,
): Promise<{ batches: number; created: number; updated: number }> {
  const { sql } = deps
  const [co] = await sql<{ niche: string | null }[]>`select niche from public.company where id = ${companyId}`
  const business = businessLines(await loadResearchBusiness(sql, companyId))
  let batches = 0
  let created = 0
  let updated = 0
  while (batches < MAX_BATCHES) {
    const batch = await loadBatch(sql, companyId)
    if (batch.length === 0) break
    const existing = await loadExisting(sql, companyId)
    const out = await deps.ai.structured({
      schema: CommentClusters,
      system: CLUSTER_PROMPT,
      text: clusterText({ niche: co?.niche ?? null, business, existing, comments: batch }),
    })
    const r = await applyBatch(sql, companyId, batch, validateClusters(out, existing, batch))
    batches++
    created += r.created
    updated += r.updated
  }
  return { batches, created, updated }
}
