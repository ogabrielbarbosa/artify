import { afterAll, describe, expect, it } from 'vitest'
import { deleteTestUsers } from '@repo/db/testing'
import { countTextPosts, voiceGuideDue } from '../src/voice/due.js'
import { endTestSql, testSql } from './fakes.js'
import { created } from './helpers.js'
import { setGuide, voiceCompany, voicePost } from './voice-helpers.js'

const NOW = new Date('2026-10-23T12:00:00Z')
const DAY = 86_400_000

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
})

async function withPosts(n: number) {
  const c = await voiceCompany()
  for (let i = 0; i < n; i++) await voicePost(c, c.ownIg)
  return c
}

describe('voiceGuideDue', () => {
  it('sem guia: 4 posts com texto → false; 5 → true', async () => {
    const c = await withPosts(4)
    expect(await voiceGuideDue(testSql(), c.companyId, NOW)).toBe(false)
    await voicePost(c, c.ownLi, { platform: 'linkedin' })
    expect(await voiceGuideDue(testSql(), c.companyId, NOW)).toBe(true)
  })

  it('guia de 5 posts: 14 → false; 15 → true', async () => {
    const c = await withPosts(14)
    await setGuide(c.companyId, { voiceGuide: 'g', source: 'auto', postCount: 5, updatedAt: NOW })
    expect(await voiceGuideDue(testSql(), c.companyId, NOW)).toBe(false)
    await voicePost(c, c.ownIg)
    expect(await voiceGuideDue(testSql(), c.companyId, NOW)).toBe(true)
  })

  it('guia velho: 31 dias e 1 post novo → true; 29 dias → false; 31 dias sem post novo → false', async () => {
    const c = await withPosts(6)
    await setGuide(c.companyId, { voiceGuide: 'g', source: 'auto', postCount: 5, updatedAt: new Date(NOW.getTime() - 31 * DAY) })
    expect(await voiceGuideDue(testSql(), c.companyId, NOW)).toBe(true)
    await setGuide(c.companyId, { voiceGuide: 'g', source: 'auto', postCount: 5, updatedAt: new Date(NOW.getTime() - 29 * DAY) })
    expect(await voiceGuideDue(testSql(), c.companyId, NOW)).toBe(false)
    await setGuide(c.companyId, { voiceGuide: 'g', source: 'auto', postCount: 6, updatedAt: new Date(NOW.getTime() - 31 * DAY) })
    expect(await voiceGuideDue(testSql(), c.companyId, NOW)).toBe(false)
  })

  it('manual → false mesmo com muitos posts', async () => {
    const c = await withPosts(20)
    await setGuide(c.companyId, { voiceGuide: 'meu', source: 'manual', postCount: 0 })
    expect(await voiceGuideDue(testSql(), c.companyId, NOW)).toBe(false)
  })

  it('não contam: rival, pending, legenda de 39 caracteres sem transcrição; conta: transcrição sem legenda', async () => {
    const c = await voiceCompany()
    await voicePost(c, c.rival)
    await voicePost(c, c.ownIg, { status: 'pending' })
    await voicePost(c, c.ownIg, { caption: 'x'.repeat(39) })
    expect(await countTextPosts(testSql(), c.companyId)).toBe(0)
    await voicePost(c, c.ownIg, { caption: null, transcript: 'fala do reel' })
    await voicePost(c, c.ownIg, { caption: 'x'.repeat(40) })
    expect(await countTextPosts(testSql(), c.companyId)).toBe(2)
  })
})
