import { afterAll, describe, expect, it } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { cleanupCarouselPhotos } from '../src/handlers/carousel-photo-cleanup.js'
import { endTestSql, fakeCardMediaStore, testSql } from './fakes.js'
import { created, newCompany } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

async function photo(companyId: string, name: string, ready: boolean, hours: number): Promise<string> {
  const path = `${companyId}/${name}.jpg`
  await adminSql`
    insert into carousel_photo (company_id, path, width, height, bytes, ready, origin, created_at)
    values (${companyId}, ${path}, 1080, 1350, 1, ${ready}, 'web', now() - make_interval(hours => ${hours}))`
  return path
}

describe('cleanupCarouselPhotos', () => {
  it('apaga objeto e linha das fotos não concluídas com mais de 24 h e deixa as outras', async () => {
    const u = await newCompany()
    const store = fakeCardMediaStore()
    const stale = await photo(u.companyId, 'abandonada', false, 25)
    const recent = await photo(u.companyId, 'enviando', false, 1)
    const done = await photo(u.companyId, 'pronta', true, 48)
    for (const p of [stale, recent, done]) await store.put(p, new Uint8Array([1]), 'image/jpeg')

    const removed = await cleanupCarouselPhotos(
      { sql: testSql(), carouselPhotos: store, now: () => new Date() },
      { companyIds: [u.companyId] },
    )
    expect(removed).toBe(1)
    expect(store.objects.has(stale)).toBe(false)
    expect(store.objects.has(recent)).toBe(true)
    expect(store.objects.has(done)).toBe(true)
    const left = await adminSql<{ path: string }[]>`select path from carousel_photo where company_id = ${u.companyId} order by path`
    expect(left.map((r) => r.path)).toEqual([recent, done].sort())
  })

  it('sem o bucket configurado não faz nada', async () => {
    const u = await newCompany()
    await photo(u.companyId, 'abandonada', false, 25)
    expect(await cleanupCarouselPhotos({ sql: testSql(), now: () => new Date() }, { companyIds: [u.companyId] })).toBe(0)
    expect(await adminSql`select 1 from carousel_photo where company_id = ${u.companyId}`).toHaveLength(1)
  })
})
