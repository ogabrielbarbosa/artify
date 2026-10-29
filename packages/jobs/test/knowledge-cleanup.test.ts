import { afterAll, describe, expect, it } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { cleanupKnowledgeFiles } from '../src/handlers/knowledge-cleanup.js'
import { endTestSql, fakeCardMediaStore, testSql } from './fakes.js'
import { created, newCompany } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

describe('cleanupKnowledgeFiles', () => {
  it('esvazia a lixeira vencida e apaga upload abandonado há mais de 24 h', async () => {
    const u = await newCompany()
    const store = fakeCardMediaStore()
    const due = `${u.companyId}/vencido.pdf`
    const later = `${u.companyId}/depois.pdf`
    await adminSql`insert into knowledge_file_trash (path, purge_after) values (${due}, now() - interval '1 minute'), (${later}, now() + interval '1 hour')`
    for (const p of [due, later]) await store.put(p, new Uint8Array([1]), 'application/pdf')

    const stalePath = `${u.companyId}/abandonado.pdf`
    const recentPath = `${u.companyId}/enviando.pdf`
    await adminSql`
      insert into knowledge_item (company_id, input, file_path, origin, created_at)
      values (${u.companyId}, 'upload', ${stalePath}, 'web', now() - interval '25 hours'),
             (${u.companyId}, 'upload', ${recentPath}, 'web', now() - interval '1 hour')`

    const r = await cleanupKnowledgeFiles({ sql: testSql(), knowledgeFiles: store, now: () => new Date() }, { companyIds: [u.companyId] })
    expect(r).toEqual({ removed: 1, staleUploads: 1 })
    expect(store.objects.has(due)).toBe(false)
    expect(store.objects.has(later)).toBe(true)
    const left = await adminSql<{ file_path: string }[]>`select file_path from knowledge_item where company_id = ${u.companyId}`
    expect(left.map((x) => x.file_path)).toEqual([recentPath])
    // O abandonado foi para a lixeira (sai na rodada em que vencer).
    expect(await adminSql`select 1 from knowledge_file_trash where path = ${stalePath}`).toHaveLength(1)
    await adminSql`delete from knowledge_file_trash where path like ${`${u.companyId}/%`}`
  })

  it('sem o bucket configurado não faz nada', async () => {
    const u = await newCompany()
    expect(await cleanupKnowledgeFiles({ sql: testSql(), now: () => new Date() }, { companyIds: [u.companyId] })).toEqual({
      removed: 0,
      staleUploads: 0,
    })
  })
})
