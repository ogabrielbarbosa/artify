import { afterAll, describe, expect, it } from 'vitest'
import type { IgComment, IgMedia } from '@repo/integrations'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import {
  linkOrphanComments,
  mediaState,
  postIdsByShortcode,
  saveComments,
  saveMediaState,
} from '../src/comments/store.js'
import { endTestSql, testSql } from './fakes.js'
import { created, insertAccount, newCompany } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

let seq = 0
const media = (over: Partial<IgMedia> = {}): IgMedia => ({
  id: `m-${Date.now()}-${++seq}`,
  shortcode: `SC${Date.now()}${seq}`,
  permalink: 'https://www.instagram.com/p/x/',
  timestamp: new Date('2026-10-20T10:00:00Z'),
  caption: 'Legenda',
  mediaType: 'VIDEO',
  mediaProductType: 'REELS',
  thumbnailUrl: null,
  mediaUrl: null,
  commentsCount: 2,
  ...over,
})
const comment = (over: Partial<IgComment> = {}): IgComment => ({
  id: `c-${Date.now()}-${++seq}`,
  text: 'Como conecta o Claude no WhatsApp?',
  timestamp: new Date('2026-10-22T10:00:00Z'),
  likeCount: 1,
  hidden: false,
  fromId: '9001',
  username: 'ana.secreta',
  parentId: null,
  ...over,
})

async function insertPost(companyId: string, accountId: string, shortcode: string) {
  const [p] = await adminSql<{ id: string }[]>`
    insert into post (company_id, account_id, platform, external_id, format)
    values (${companyId}, ${accountId}, 'instagram', ${shortcode}, 'reel') returning id`
  return p!.id
}

describe('saveComments', () => {
  it('grava o mínimo, corta o texto, nunca o autor, e a segunda vez só atualiza curtidas', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const m = media()
    const postId = await insertPost(u.companyId, accountId, m.shortcode)
    const map = await postIdsByShortcode(testSql(), accountId, [m.shortcode, 'nao-existe'])
    expect(map.get(m.shortcode)).toBe(postId)
    expect(map.has('nao-existe')).toBe(false)

    const parent = comment({ text: 'x'.repeat(1200) })
    const reply = comment({ parentId: parent.id, fromId: null, username: 'bruno' })
    expect(await saveComments(testSql(), { companyId: u.companyId, accountId, media: m, postId, comments: [parent, reply] })).toBe(2)
    const rows = await adminSql`select * from audience_comment where account_id = ${accountId} order by commented_at, external_id`
    expect(rows).toHaveLength(2)
    const p = rows.find((r) => r.external_id === parent.id)!
    expect(p.text).toHaveLength(1000)
    expect(p.post_id).toBe(postId)
    expect(p.media_id).toBe(m.id)
    expect(p.author_hash).toMatch(/^[0-9a-f]{16}$/)
    expect(rows.find((r) => r.external_id === reply.id)!.parent_external_id).toBe(parent.id)
    expect(JSON.stringify(rows)).not.toContain('ana.secreta')
    expect(JSON.stringify(rows)).not.toContain('9001')

    await saveComments(testSql(), {
      companyId: u.companyId,
      accountId,
      media: m,
      postId,
      comments: [{ ...parent, likeCount: 9 }],
    })
    const again = await adminSql`select like_count from audience_comment where account_id = ${accountId} and external_id = ${parent.id}`
    expect(again).toHaveLength(1)
    expect(again[0]!.like_count).toBe(9)
  })

  it('mídia sem post fica com post_id nulo e é ligada depois', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const m = media()
    await saveComments(testSql(), { companyId: u.companyId, accountId, media: m, postId: null, comments: [comment()] })
    await saveMediaState(testSql(), { companyId: u.companyId, accountId, media: m, postId: null })
    expect(await linkOrphanComments(testSql(), accountId)).toBe(0)
    const postId = await insertPost(u.companyId, accountId, m.shortcode)
    expect(await linkOrphanComments(testSql(), accountId)).toBe(1)
    const [row] = await adminSql`select post_id from audience_comment where account_id = ${accountId}`
    expect(row!.post_id).toBe(postId)
    const [st] = await adminSql`select post_id from comment_media_state where account_id = ${accountId}`
    expect(st!.post_id).toBe(postId)
  })

  it('mediaState devolve a contagem e a data da última leitura', async () => {
    const u = await newCompany()
    const accountId = await insertAccount(u)
    const m = media({ commentsCount: 7 })
    await saveMediaState(testSql(), { companyId: u.companyId, accountId, media: m, postId: null })
    const st = await mediaState(testSql(), accountId)
    expect(st.get(m.id)!.commentsCount).toBe(7)
    expect(st.get(m.id)!.collectedAt).toBeInstanceOf(Date)
  })
})
