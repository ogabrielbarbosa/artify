import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import {
  ActionError,
  addKnowledgeLink,
  cancelJob,
  completeKnowledgeUpload,
  createKnowledgeUpload,
  deleteKnowledgeItem,
  getKnowledgeItem,
  knowledgeFileUrl,
  listKnowledge,
  searchKnowledge,
  type ActionDeps,
  type JobsPort,
  type KnowledgeFilesPort,
  type RequestContext,
} from '../src/index.js'

type U = { userId: string; companyId: string }
let sql: Sql
const created: string[] = []
const enqueued: { companyId: string; itemId: string; origin: string }[] = []

/** Faz o que o `@repo/jobs` faz: cria o job e liga ao item. */
const jobs = new Proxy({} as JobsPort, {
  get: (_t, name) => {
    if (name === 'enqueueCollectKnowledge') {
      return async (a: { companyId: string; itemId: string; origin: string }) => {
        enqueued.push({ companyId: a.companyId, itemId: a.itemId, origin: a.origin })
        const [j] = await adminSql<{ id: string }[]>`
          insert into job (company_id, kind, origin) values (${a.companyId}, 'collect_knowledge', ${a.origin}) returning id`
        await adminSql`update knowledge_item set job_id = ${j!.id} where id = ${a.itemId}`
        return { jobId: j!.id }
      }
    }
    if (name === 'cancelJob') {
      return async (a: { jobId: string }) => {
        await adminSql`update job set status = 'canceled' where id = ${a.jobId}`
        return { canceled: true }
      }
    }
    return async () => ({ jobId: randomUUID() })
  },
})
const objects = new Map<string, { bytes: number; mime: string }>()
const files: KnowledgeFilesPort = {
  createUploadUrl: async (path) => ({ url: `https://fake/upload/${path}`, token: 't', expiresAt: new Date(Date.now() + 3600_000) }),
  createDownloadUrl: async (path, ttl) => `https://fake/sign/${path}?ttl=${ttl}`,
  stat: async (path) => objects.get(path) ?? null,
  remove: async (paths) => void paths.forEach((p) => objects.delete(p)),
}
const vec = (i: number) => Array.from({ length: 1536 }, (_, k) => (k === i ? 1 : 0))
const ai = { embed: async (q: string) => vec(q.includes('sono') ? 0 : 1) } as ActionDeps['ai']
const deps = (o: Partial<ActionDeps> = {}): ActionDeps => ({ sql, jobs, knowledgeFiles: files, ai, ...o })

beforeAll(() => {
  sql = createSql(databaseUrl)
})
afterAll(async () => {
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

async function user(): Promise<U> {
  const u = await createTestUser()
  created.push(u.userId)
  return u
}
const ctxOf = (u: U, origin: 'web' | 'mcp' = 'web'): RequestContext => ({
  userId: u.userId,
  companyId: u.companyId,
  isPlatformAdmin: false,
  actingAsAdmin: false,
  origin,
  originDetail: null,
})
const codeOf = async (p: Promise<unknown>) => ((await p.catch((e) => e)) as ActionError).code

async function readyItem(u: U, o: { title: string; v: number; content?: string; filePath?: string }) {
  const [r] = await adminSql<{ id: string }[]>`
    insert into knowledge_item (company_id, input, url, origin, status, title, content, content_chars, content_sha256, embedding, file_path, kind)
    values (${u.companyId}, 'url', 'https://x.org', 'web', 'ready', ${o.title}, ${o.content ?? null}, ${o.content?.length ?? null},
      ${randomUUID()}, ${`[${vec(o.v).join(',')}]`}::extensions.vector, ${o.filePath ?? null}, 'pdf')
    returning id`
  return r!.id
}

describe('base de conhecimento', () => {
  it('adicionar link valida a URL, cria o item e enfileira', async () => {
    const u = await user()
    expect(await codeOf(addKnowledgeLink(deps(), ctxOf(u), { url: 'ftp://x.org/a.pdf' }))).toBe('invalid_url')
    expect(await codeOf(addKnowledgeLink(deps(), ctxOf(u), { url: 'não é url' }))).toBe('invalid_url')
    expect(await codeOf(addKnowledgeLink(deps(), ctxOf(u), { url: `https://x.org/${'a'.repeat(4001)}` }))).toBe('invalid_url')
    const r = await addKnowledgeLink(deps(), ctxOf(u, 'mcp'), { url: '  https://scholar.example/a.pdf?Expires=1  ' })
    expect(r.item).toMatchObject({ input: 'url', url: 'https://scholar.example/a.pdf?Expires=1', status: 'processing', title: null })
    expect(r.jobId).toBeTruthy()
    expect(enqueued.at(-1)).toEqual({ companyId: u.companyId, itemId: r.item.id, origin: 'mcp' })
  })

  it('fila fora do ar: o item não fica lendo para sempre', async () => {
    const u = await user()
    const broken = new Proxy({} as JobsPort, {
      get: () => async () => {
        throw new Error('fila fora do ar')
      },
    })
    await expect(addKnowledgeLink(deps({ jobs: broken }), ctxOf(u), { url: 'https://x.org/a.pdf' })).rejects.toThrow('fila fora do ar')
    expect(await adminSql`select 1 from knowledge_item where company_id = ${u.companyId}`).toHaveLength(0)
  })

  it('upload: limites, sem Storage, URL assinada no caminho da company', async () => {
    const u = await user()
    expect(await codeOf(createKnowledgeUpload(deps(), ctxOf(u), { filename: 'a.pdf', bytes: 60 * 1024 * 1024 }))).toBe('invalid_args')
    expect(await codeOf(createKnowledgeUpload(deps(), ctxOf(u), { filename: 'a.docx', bytes: 10 }))).toBe('invalid_args')
    expect(await codeOf(createKnowledgeUpload({ sql, jobs }, ctxOf(u), { filename: 'a.pdf', bytes: 10 }))).toBe('not_configured')
    const r = await createKnowledgeUpload(deps(), ctxOf(u), { filename: 'Artigo.PDF', bytes: 1000 })
    expect(r.uploadUrl).toContain(`${u.companyId}/${r.item.id}.pdf`)
    expect(r.item).toMatchObject({ input: 'upload', url: null, status: 'processing' })
  })

  it('concluir upload confere o objeto e enfileira uma vez só', async () => {
    const u = await user()
    const missing = await createKnowledgeUpload(deps(), ctxOf(u), { filename: 'a.pdf', bytes: 1000 })
    expect(await codeOf(completeKnowledgeUpload(deps(), ctxOf(u), { id: missing.item.id }))).toBe('not_found')

    const png = await createKnowledgeUpload(deps(), ctxOf(u), { filename: 'b.pdf', bytes: 1000 })
    objects.set(`${u.companyId}/${png.item.id}.pdf`, { bytes: 1000, mime: 'image/png' })
    expect(await codeOf(completeKnowledgeUpload(deps(), ctxOf(u), { id: png.item.id }))).toBe('invalid_content')
    expect(await adminSql`select 1 from knowledge_item where id = ${png.item.id}`).toHaveLength(0)
    expect(objects.has(`${u.companyId}/${png.item.id}.pdf`)).toBe(false)

    const ok = await createKnowledgeUpload(deps(), ctxOf(u), { filename: 'c.pdf', bytes: 1000 })
    objects.set(`${u.companyId}/${ok.item.id}.pdf`, { bytes: 1000, mime: 'application/pdf' })
    const { jobId } = await completeKnowledgeUpload(deps(), ctxOf(u), { id: ok.item.id })
    expect(jobId).toBeTruthy()
    expect(await codeOf(completeKnowledgeUpload(deps(), ctxOf(u), { id: ok.item.id }))).toBe('conflict')
  })

  it('lista só a própria company e lê o texto em fatias', async () => {
    const u = await user()
    const other = await user()
    const content = 'abcdefghij'.repeat(3)
    const id = await readyItem(u, { title: 'Sono', v: 0, content })
    await readyItem(other, { title: 'Alheio', v: 0 })
    const list = await listKnowledge(deps(), ctxOf(u), {})
    expect(list.total).toBe(1)
    expect(list.items.map((i) => i.title)).toEqual(['Sono'])
    expect(list.items[0]).not.toHaveProperty('content')

    const a = await getKnowledgeItem(deps(), ctxOf(u), { id, offset: 0, limit: 10 })
    expect(a).toMatchObject({ content: 'abcdefghij', offset: 0, next_offset: 10, content_chars: 30 })
    const last = await getKnowledgeItem(deps(), ctxOf(u), { id, offset: 20, limit: 10 })
    expect(last.next_offset).toBeNull()
    const big = await getKnowledgeItem(deps(), ctxOf(u), { id, limit: 99_999 })
    expect(big.content).toBe(content)
    expect(await codeOf(getKnowledgeItem(deps(), ctxOf(other), { id }))).toBe('not_found')
  })

  it('busca por significado só nos prontos da company', async () => {
    const u = await user()
    expect(await codeOf(searchKnowledge(deps({ ai: undefined }), ctxOf(u), { query: 'sono' }))).toBe('not_configured')
    expect(await codeOf(searchKnowledge(deps(), ctxOf(u), { query: '  ' }))).toBe('invalid_body')
    const near = await readyItem(u, { title: 'Sono e notas', v: 0 })
    await readyItem(u, { title: 'Jejum', v: 1 })
    await adminSql`insert into knowledge_item (company_id, input, url, origin) values (${u.companyId}, 'url', 'https://y.org', 'web')`
    const hits = await searchKnowledge(deps(), ctxOf(u), { query: 'sono' })
    expect(hits).toHaveLength(2)
    expect(hits[0]!.id).toBe(near)
    expect(hits[0]!.similarity).toBeCloseTo(1)
  })

  it('apagar e abrir o arquivo respeitam a company', async () => {
    const u = await user()
    const other = await user()
    const id = await readyItem(u, { title: 'X', v: 0, filePath: `${u.companyId}/${randomUUID()}.pdf` })
    expect(await codeOf(deleteKnowledgeItem(deps(), ctxOf(other), { id }))).toBe('not_found')
    expect(await codeOf(knowledgeFileUrl(deps(), ctxOf(other), { id }))).toBe('not_found')
    expect((await knowledgeFileUrl(deps(), ctxOf(u), { id })).url).toContain('ttl=600')
    await deleteKnowledgeItem(deps(), ctxOf(u), { id })
    expect(await adminSql`select 1 from knowledge_item where id = ${id}`).toHaveLength(0)
    await adminSql`delete from knowledge_file_trash where path like ${`${u.companyId}/%`}`
  })

  it('cancelar a leitura apaga o item que esperava', async () => {
    const u = await user()
    const r = await addKnowledgeLink(deps(), ctxOf(u), { url: 'https://x.org/a.pdf' })
    await cancelJob(deps(), ctxOf(u), r.jobId)
    expect(await adminSql`select 1 from knowledge_item where id = ${r.item.id}`).toHaveLength(0)
  })
})
