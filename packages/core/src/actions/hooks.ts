import { sql as dsql, type SQL } from 'drizzle-orm'
import { withUser } from '@repo/db'
import { ActionError, type ActionDeps } from './deps.js'

/** As 7 estruturas de hook da análise de posts (as mesmas da `hook_library`). */
export const HOOK_STRUCTURES = [
  'Secret Reveal',
  'Educational',
  'Contrarian',
  'Question',
  'Raw Shock',
  'Experimentation',
  'Comparison',
] as const
export type HookStructure = (typeof HOOK_STRUCTURES)[number]
export const HOOK_SOURCES = ['kallaway', 'noe'] as const

const EMBEDDING_DIMENSIONS = 1536
export const HOOKS_DEFAULT_LIMIT = 10
export const HOOKS_MAX_LIMIT = 30

export type HookRow = {
  id: string
  source: (typeof HOOK_SOURCES)[number]
  spoken_hook: string
  framework: string | null
  hook_structure: HookStructure
  text_hook: string | null
  visual_hook_graphic: string | null
  visual_hook_movement: string | null
  visual_hook_layout: string | null
  visual_format: string | null
  content_type: string | null
  topic: string | null
  views: number | null
  url: string | null
  similarity: number | null
}

const COLUMNS = dsql`h.id, h.source, h.spoken_hook, h.framework, h.hook_structure, h.text_hook, h.visual_hook_graphic,
  h.visual_hook_movement, h.visual_hook_layout, h.visual_format, h.content_type, h.topic, h.views::float8 as views, h.url`

/**
 * Biblioteca de hooks provados (catálogo global, só leitura). Com `query` e
 * Gemini, busca por significado (`search_hooks`); sem um dos dois, ou sem
 * nenhum hook com embedding ainda, devolve os mais vistos dos filtros
 * (`semantic: false`). Lê como o usuário (`userId`), sem company.
 */
export async function searchHooks(
  deps: ActionDeps,
  userId: string,
  a: { query?: string; structure?: HookStructure; source?: (typeof HOOK_SOURCES)[number]; limit?: number },
): Promise<{ hooks: HookRow[]; semantic: boolean }> {
  if (a.structure !== undefined && !HOOK_STRUCTURES.includes(a.structure)) throw new ActionError('invalid_body', 'structure inválida')
  if (a.source !== undefined && !HOOK_SOURCES.includes(a.source)) throw new ActionError('invalid_body', 'source inválida')
  const limit = Math.min(HOOKS_MAX_LIMIT, Math.max(1, Math.trunc(a.limit ?? HOOKS_DEFAULT_LIMIT)))
  const query = a.query?.trim() ?? ''

  let vector: string | null = null
  if (query && deps.ai) {
    const embedding = await deps.ai.embed(query)
    if (embedding.length !== EMBEDDING_DIMENSIONS || !embedding.every(Number.isFinite)) {
      throw new Error(`searchHooks: embedding com ${embedding.length} dimensões (esperado ${EMBEDDING_DIMENSIONS})`)
    }
    vector = `[${embedding.join(',')}]`
  }

  return withUser(deps.sql, userId, async (tx) => {
    if (vector) {
      const rows = await tx.execute<HookRow>(dsql`
        select ${COLUMNS}, s.similarity
        from public.search_hooks(${vector}::extensions.vector, ${a.structure ?? null}::text, ${a.source ?? null}::text, ${limit}::int) s
        join public.hook_library h on h.id = s.hook_id
        order by s.similarity desc, h.id`)
      if (rows.length > 0) return { hooks: [...rows].map((r) => ({ ...r, similarity: Number(r.similarity) })), semantic: true }
    }
    const conds: SQL[] = [dsql`true`]
    if (a.structure) conds.push(dsql`h.hook_structure = ${a.structure}`)
    if (a.source) conds.push(dsql`h.source = ${a.source}`)
    const rows = await tx.execute<HookRow>(dsql`
      select ${COLUMNS}, null::float8 as similarity
      from public.hook_library h
      where ${dsql.join(conds, dsql` and `)}
      order by h.views desc nulls last, h.id
      limit ${limit}`)
    return { hooks: [...rows], semantic: false }
  })
}
