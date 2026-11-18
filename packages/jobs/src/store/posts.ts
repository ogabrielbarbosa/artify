import { sql as dsql } from 'drizzle-orm'
import { createServiceDb, schema, type Platform, type Sql } from '@repo/db'
import type { Post, Profile } from '@repo/integrations'
import { OFFICIAL_PREFERRED_HOURS } from '../config.js'
import { linkPublishedCards } from '../publishing/link.js'
import { THUMB_URL_MARK } from './thumbs.js'

const excluded = (column: string) => dsql.raw(`excluded.${column}`)
/** Métrica nula no re-fetch (ex.: curtidas ocultadas) não apaga o último valor conhecido. */
const keepKnownSql = (column: string) => `coalesce(excluded.${column}, post.${column})`
/**
 * C2: métrica oficial gravada há menos de `OFFICIAL_PREFERRED_HOURS` vence o Apify
 * (o post fica com o número oficial); passado o prazo (conexão caiu), volta `otherwise`.
 */
const officialHolds = (column: string, otherwise: string) =>
  dsql.raw(
    `case when post.official_metrics_at > excluded.metrics_updated_at - interval '${OFFICIAL_PREFERRED_HOURS} hours' ` +
      `then post.${column} else ${otherwise} end`,
  )

/**
 * Upsert por (company_id, platform, external_id): atualiza metadados, métricas
 * (nula no re-fetch mantém a anterior) e `metrics_updated_at`; `first_job_id` só é gravado na inserção. Acrescenta um
 * `post_snapshot` por post com os valores crus, nulos inclusive (séries
 * temporais só crescem).
 *
 * `isNew` = o post foi trazido por **este** job (`first_job_id = jobId`): na
 * primeira execução é a inserção; num retry do mesmo job, os posts que ele
 * inseriu continuam "novos" para que a análise seja reenfileirada. Post que
 * outro job trouxe nunca é novo, então reingestão e sync não reanalisam.
 */
export async function upsertPosts(
  sql: Sql,
  a: {
    companyId: string
    accountId: string
    platform: Platform
    jobId: string
    posts: Post[]
    capturedAt: Date
    /**
     * F — `official_basic`: lista de mídias da conta conectada (sem os insights completos). Os números
     * dela valem (nulo mantém o anterior), mas o snapshot não é `official` nem renova
     * `official_metrics_at`: isso é só do `official_insights` (C2), que senão pularia o post no dia.
     */
    source?: 'apify' | 'official_basic'
  },
): Promise<{ postId: string; isNew: boolean; thumbnailUrl: string | null; post: Post }[]> {
  const official = a.source === 'official_basic'
  // Oficial: o número novo vale (nulo mantém o anterior); Apify: a regra de C2 (oficial recente segura).
  const metric = (column: string) => (official ? dsql.raw(keepKnownSql(column)) : officialHolds(column, keepKnownSql(column)))
  // O mesmo shortCode duas vezes no lote (ex.: fixado repetido) quebraria o ON CONFLICT.
  const byExternal = new Map(a.posts.map((p) => [p.externalId, p]))
  const posts = [...byExternal.values()]
  if (posts.length === 0) return []

  return createServiceDb(sql).transaction(async (tx) => {
    const rows = await tx
      .insert(schema.post)
      .values(
        posts.map((p) => ({
          companyId: a.companyId,
          accountId: a.accountId,
          platform: a.platform,
          externalId: p.externalId,
          format: p.format,
          url: p.url,
          thumbnailUrl: p.thumbnailUrl,
          caption: p.caption,
          postedAt: p.postedAt,
          durationSeconds: p.durationSeconds === null ? null : String(p.durationSeconds),
          isPinned: p.isPinned,
          platformData: p.platformData,
          views: p.views,
          likes: p.likes,
          comments: p.comments,
          shares: p.shares,
          metricsUpdatedAt: a.capturedAt,
          firstJobId: a.jobId,
        })),
      )
      .onConflictDoUpdate({
        target: [schema.post.companyId, schema.post.platform, schema.post.externalId],
        set: {
          format: excluded('format'),
          url: excluded('url'),
          // Capa já guardada no nosso Storage não volta para o link do CDN (que vence em dias).
          thumbnailUrl: dsql.raw(
            `case when post.thumbnail_url like '%${THUMB_URL_MARK}%' then post.thumbnail_url else excluded.thumbnail_url end`,
          ),
          caption: excluded('caption'),
          postedAt: excluded('posted_at'),
          // F — o oficial não sabe a duração nem se o post está fixado: não apaga o que o Apify trouxe.
          durationSeconds: official ? dsql.raw(keepKnownSql('duration_seconds')) : excluded('duration_seconds'),
          // Limitação aceita: com a conta conectada o Apify não coleta mais a lista, então `is_pinned`
          // congela no último valor que ele trouxe (fixar/desafixar depois não aparece).
          isPinned: official ? dsql.raw('post.is_pinned') : excluded('is_pinned'),
          // Merge de jsonb nas duas fontes: o oficial guarda `ig_media_id`, o Apify as chaves dele; nenhuma apaga a outra.
          platformData: dsql.raw('post.platform_data || excluded.platform_data'),
          views: metric('views'),
          likes: metric('likes'),
          comments: metric('comments'),
          shares: metric('shares'),
          metricsUpdatedAt: official ? excluded('metrics_updated_at') : officialHolds('metrics_updated_at', 'excluded.metrics_updated_at'),
        },
      })
      .returning({
        id: schema.post.id,
        externalId: schema.post.externalId,
        firstJobId: schema.post.firstJobId,
        thumbnailUrl: schema.post.thumbnailUrl,
      })

    const result = rows.map((r) => ({
      postId: r.id,
      isNew: r.firstJobId === a.jobId,
      thumbnailUrl: r.thumbnailUrl,
      post: byExternal.get(r.externalId)!,
    }))

    await tx.insert(schema.postSnapshot).values(
      result.map(({ postId, post }) => ({
        companyId: a.companyId,
        postId,
        capturedAt: a.capturedAt,
        views: post.views,
        likes: post.likes,
        comments: post.comments,
        shares: post.shares,
        ...(official ? { source: 'official_basic' as const } : {}),
      })),
    )
    // D: post da conta própria publicado pelo artify (LinkedIn) se liga ao card pelo texto e pela hora.
    await linkPublishedCards(tx, { companyId: a.companyId, accountId: a.accountId, platform: a.platform })
    return result
  })
}

/** Um snapshot completo do perfil por coleta (séries temporais só crescem). */
export async function insertAccountSnapshot(
  sql: Sql,
  companyId: string,
  accountId: string,
  p: Profile,
  avatarPath: string | null,
  capturedAt: Date,
  /** F — `official` quando os contadores vieram da API oficial. */
  source: 'apify' | 'official' = 'apify',
): Promise<void> {
  await createServiceDb(sql).insert(schema.accountSnapshot).values({
    source,
    companyId,
    accountId,
    capturedAt,
    followers: p.followers,
    following: p.following,
    postCount: p.postCount,
    displayName: p.displayName,
    bio: p.bio,
    externalUrl: p.externalUrl,
    isVerified: p.isVerified,
    isBusiness: p.isBusiness,
    category: p.category,
    platformData: p.platformData,
    avatarPath,
  })
}
