import { randomUUID } from 'node:crypto'
import { adminSql } from '@repo/db/testing'
import { encryptToken } from '../src/connections/crypto.js'
import type { QueueName } from '../src/deps.js'
import { requestPublish } from '../src/publishing/transitions.js'
import { fakeCardMediaStore, fakeDeps, testSql } from './fakes.js'
import { fakeConnections, IG_TOKEN, LI_TOKEN } from './fakes-official.js'
import { insertAccount, newCompany } from './helpers.js'

export type MediaSpec = { kind: 'video' | 'image' | 'document'; mime: string; bytes?: number; durationSeconds?: number }

/** Conexão ativa inserida direto (token cifrado com a chave de teste). */
export async function insertConnection(
  u: { userId: string; companyId: string },
  accountId: string,
  platform: 'instagram' | 'linkedin',
  o: { externalUserId?: string; scopes?: string[]; status?: string } = {},
) {
  const enc = encryptToken(platform === 'instagram' ? IG_TOKEN : LI_TOKEN, { companyId: u.companyId, platform, slot: 'access' })
  const scopes = o.scopes ?? (platform === 'instagram' ? ['instagram_business_content_publish'] : ['w_member_social'])
  const [r] = await adminSql<{ id: string }[]>`
    insert into platform_connection (company_id, platform, account_id, external_user_id, username, scopes,
      token_ciphertext, token_key_id, expires_at, status, origin)
    values (${u.companyId}, ${platform}, ${accountId}, ${o.externalUserId ?? (platform === 'instagram' ? '17841400000000001' : '782bbtaQ')},
      ${platform === 'instagram' ? 'ogabarbosa' : null}, ${scopes}, ${enc.ciphertext}, ${enc.keyId},
      now() + interval '50 days', ${o.status ?? 'active'}, 'web')
    returning id`
  return r!.id
}

/**
 * Company com conta própria conectada, um card `publishing` (pelo `requestPublish`
 * real) e a mídia `ready` no Storage falso. `enqueued` grava fila, payload e opções.
 */
export async function publishSetup(o: {
  platform?: 'instagram' | 'linkedin'
  format?: string
  content?: Record<string, unknown>
  media?: MediaSpec[]
  connect?: boolean
  externalUserId?: string
  official?: Parameters<typeof fakeConnections>[0]
}) {
  const platform = o.platform ?? 'instagram'
  const format = o.format ?? (platform === 'instagram' ? 'reel' : 'text')
  const u = await newCompany()
  const accountId = await insertAccount(u, { platform, handle: platform === 'instagram' ? 'ogabarbosa' : 'gabriel-li' })
  const connectionId =
    o.connect === false ? null : await insertConnection(u, accountId, platform, { externalUserId: o.externalUserId ?? (platform === 'instagram' ? `ig-${randomUUID()}` : '782bbtaQ') })
  const content = o.content ?? (platform === 'instagram' ? { caption: 'Legenda do reel\n\n#ia' } : { hook: 'Gancho', body: 'Corpo' })
  const [c] = await adminSql<{ id: string }[]>`
    insert into pipeline_card (company_id, title, platform, format, content, status, origin)
    values (${u.companyId}, 'Título do card', ${platform}, ${format}, ${adminSql.json(content as never)}, 'ready', 'web') returning id`
  const cardId = c!.id
  const store = fakeCardMediaStore()
  const mediaIds: string[] = []
  for (const [i, m] of (o.media ?? (platform === 'instagram' ? [{ kind: 'video', mime: 'video/mp4', durationSeconds: 30 }] : [])).entries()) {
    const id = randomUUID()
    const ext = m.mime.split('/')[1]!.replace('quicktime', 'mov').replace('jpeg', 'jpg')
    const path = `${u.companyId}/${cardId}/${id}.${ext}`
    const bytes = m.bytes ?? 1000
    await adminSql`
      insert into card_media (id, company_id, card_id, kind, path, mime, bytes, duration_seconds, position, status, origin)
      values (${id}, ${u.companyId}, ${cardId}, ${m.kind}, ${path}, ${m.mime}, ${bytes}, ${m.durationSeconds ?? null}, ${i}, 'ready', 'web')`
    await store.put(path, new Uint8Array(bytes).map((_, j) => j % 256), m.mime)
    mediaIds.push(id)
  }
  const official = fakeConnections(o.official)
  const enqueued: { queue: QueueName; data: any; opts: any }[] = []
  const deps = fakeDeps({
    connections: official.deps,
    cardMedia: store,
    sleep: async () => {},
    now: () => new Date(),
    enqueue: async (queue, data, opts) => void enqueued.push({ queue, data, opts }),
  })
  const { jobId } = await requestPublish(
    { sql: testSql(), enqueue: async () => {} },
    { companyId: u.companyId, cardId, accountId, force: false, origin: 'web', originDetail: null, createdBy: u.userId },
  )
  const { deps: connectionDeps, ...clients } = official
  return { u, accountId, connectionId, cardId, jobId, store, deps, enqueued, mediaIds, connectionDeps, ...clients }
}

export const cardRow = async (id: string) => (await adminSql`select * from pipeline_card where id = ${id}`)[0]!
export const jobRow = async (id: string) => (await adminSql`select * from job where id = ${id}`)[0]!
