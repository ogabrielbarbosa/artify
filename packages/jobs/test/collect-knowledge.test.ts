import { readFileSync } from 'node:fs'
import { afterAll, describe, expect, it } from 'vitest'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import { DocumentError, extractHtml, extractPdfText, type DownloadedDocument } from '@repo/integrations'
import { enqueueCollectKnowledge } from '../src/enqueue.js'
import { collectKnowledge, type DocumentsPort } from '../src/handlers/collect-knowledge.js'
import { endTestSql, fakeAI, fakeCardMediaStore, fakeDeps, testSql, type FakeCardMediaStore } from './fakes.js'
import { created, getJob, newCompany } from './helpers.js'

afterAll(async () => {
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../integrations/fixtures/documents/${name}`, import.meta.url)))

const META = { title: 'Jejum intermitente e gordura', authors: ['Maria Silva', 'João Souza'], year: 2021, venue: 'RBN', doi: null, abstract: 'Resumo curto.' }

type U = { userId: string; companyId: string }

async function item(u: U, o: { input?: 'url' | 'upload'; url?: string; filePath?: string } = {}) {
  const input = o.input ?? 'url'
  const [r] = await adminSql<{ id: string }[]>`
    insert into knowledge_item (company_id, input, url, file_path, origin, created_by)
    values (${u.companyId}, ${input}, ${input === 'url' ? (o.url ?? 'https://pub.org/a.pdf') : null}, ${o.filePath ?? null}, 'web', ${u.userId})
    returning id`
  const [j] = await adminSql<{ id: string }[]>`
    insert into job (company_id, kind, origin, created_by) values (${u.companyId}, 'collect_knowledge', 'web', ${u.userId}) returning id`
  await adminSql`update knowledge_item set job_id = ${j!.id} where id = ${r!.id}`
  return { itemId: r!.id, jobId: j!.id }
}

const getItem = async (id: string) => {
  const [r] = await adminSql`select * from knowledge_item where id = ${id}`
  return r!
}

function docs(download: (url: string) => Promise<DownloadedDocument>): DocumentsPort {
  return { download: async (url) => download(url), pdfText: extractPdfText, html: extractHtml }
}
const pdfDoc = (bytes = fixture('artigo.pdf')): DownloadedDocument => ({ kind: 'pdf', bytes, mime: 'application/pdf', finalUrl: 'https://pub.org/a.pdf' })

function deps(o: { download?: (url: string) => Promise<DownloadedDocument>; structured?: () => Promise<unknown>; store?: FakeCardMediaStore } = {}) {
  const store = o.store ?? fakeCardMediaStore()
  const embeds: string[] = []
  const d = fakeDeps({
    ai: fakeAI({
      structured: (o.structured ?? (async () => META)) as never,
      embed: async (t) => {
        embeds.push(t)
        return Array.from({ length: 1536 }, (_, i) => (i === 0 ? 1 : 0))
      },
    }),
    knowledgeFiles: store,
    documents: docs(o.download ?? (async () => pdfDoc())),
  })
  return { d, store, embeds }
}

describe('collectKnowledge', () => {
  it('PDF por link: guarda o arquivo, o texto, os metadados e o embedding', async () => {
    const u = await newCompany()
    const { itemId, jobId } = await item(u)
    const { d, store, embeds } = deps()
    await collectKnowledge(d, { companyId: u.companyId, jobId, itemId })

    const it = await getItem(itemId)
    expect(it).toMatchObject({ status: 'ready', kind: 'pdf', title: META.title, year: 2021, venue: 'RBN', abstract: 'Resumo curto.', no_text: false })
    expect(it.authors).toEqual(META.authors)
    expect(it.content).toContain('perderam em media 3,2 kg')
    expect(it.content_chars).toBe(it.content.length)
    expect(it.file_path).toBe(`${u.companyId}/${itemId}.pdf`)
    expect(Number(it.file_bytes)).toBe(fixture('artigo.pdf').byteLength)
    expect(it.content_sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(it.embedding).not.toBeNull()
    expect(it.processed_at).not.toBeNull()
    expect(store.objects.has(it.file_path)).toBe(true)
    expect(embeds[0]).toBe(`${META.title}\n\nResumo curto.`)
    expect((await getJob(jobId)).status).toBe('succeeded')
  })

  it('HTML por link vira item html', async () => {
    const u = await newCompany()
    const { itemId, jobId } = await item(u, { url: 'https://scielo.br/a' })
    const html = fixture('scielo-artigo.html')
    const { d, store } = deps({ download: async () => ({ kind: 'html', bytes: html, mime: 'text/html', finalUrl: 'https://scielo.br/a' }) })
    await collectKnowledge(d, { companyId: u.companyId, jobId, itemId })
    const it = await getItem(itemId)
    expect(it).toMatchObject({ status: 'ready', kind: 'html', file_path: `${u.companyId}/${itemId}.html` })
    expect(it.content).toContain('notas 18% menores')
    expect(store.objects.get(it.file_path)?.mime).toBe('text/html')
  })

  it('link que pede login: falha definitiva sem arquivo e sem lançar', async () => {
    const u = await newCompany()
    const { itemId, jobId } = await item(u)
    const { d, store } = deps({
      download: async () => {
        throw new DocumentError('login_required')
      },
    })
    await collectKnowledge(d, { companyId: u.companyId, jobId, itemId })
    expect(await getItem(itemId)).toMatchObject({ status: 'failed', error: 'login_required', file_path: null })
    expect(store.objects.size).toBe(0)
    expect(await getJob(jobId)).toMatchObject({ status: 'failed', error: 'login_required' })
  })

  it('mesmo arquivo de novo vira duplicata e o objeto novo sai', async () => {
    const u = await newCompany()
    const store = fakeCardMediaStore()
    const first = await item(u)
    await collectKnowledge(deps({ store }).d, { companyId: u.companyId, ...first })
    const second = await item(u, { url: 'https://cdn.org/outra-assinatura.pdf' })
    await collectKnowledge(deps({ store }).d, { companyId: u.companyId, ...second })

    const dup = await getItem(second.itemId)
    expect(dup).toMatchObject({ status: 'failed', error: 'duplicate', duplicate_of_id: first.itemId, file_path: null })
    expect(store.objects.has(`${u.companyId}/${second.itemId}.pdf`)).toBe(false)
    expect(store.objects.has(`${u.companyId}/${first.itemId}.pdf`)).toBe(true)
    expect((await getJob(second.jobId)).error).toBe('duplicate')
  })

  it('PDF escaneado fica pronto sem texto', async () => {
    const u = await newCompany()
    const { itemId, jobId } = await item(u)
    const { d } = deps({ download: async () => pdfDoc(fixture('scanned.pdf')) })
    await collectKnowledge(d, { companyId: u.companyId, jobId, itemId })
    expect(await getItem(itemId)).toMatchObject({ status: 'ready', no_text: true, content: null })
  })

  it('Gemini falha: extract_failed, arquivo guardado continua apagável', async () => {
    const u = await newCompany()
    const { itemId, jobId } = await item(u)
    const { d } = deps({
      structured: async () => {
        throw new Error('gemini caiu')
      },
    })
    await collectKnowledge(d, { companyId: u.companyId, jobId, itemId })
    const it = await getItem(itemId)
    expect(it).toMatchObject({ status: 'failed', error: 'extract_failed', file_path: `${u.companyId}/${itemId}.pdf` })
    expect((await getJob(jobId)).status).toBe('failed')
    await adminSql`delete from knowledge_item where id = ${itemId}`
    expect(await adminSql`select 1 from knowledge_file_trash where path = ${it.file_path}`).toHaveLength(1)
    await adminSql`delete from knowledge_file_trash where path = ${it.file_path}`
  })

  it('upload: lê o PDF do Storage; arquivo que não é PDF falha', async () => {
    const u = await newCompany()
    const store = fakeCardMediaStore()
    const ok = await item(u, { input: 'upload', filePath: `${u.companyId}/up-ok.pdf` })
    await store.put(`${u.companyId}/up-ok.pdf`, fixture('artigo.pdf'), 'application/pdf')
    const { d } = deps({ store, download: async () => { throw new Error('upload não baixa') } })
    await collectKnowledge(d, { companyId: u.companyId, ...ok })
    expect(await getItem(ok.itemId)).toMatchObject({ status: 'ready', kind: 'pdf' })

    const bad = await item(u, { input: 'upload', filePath: `${u.companyId}/up-bad.pdf` })
    await store.put(`${u.companyId}/up-bad.pdf`, new Uint8Array([137, 80, 78, 71]), 'application/pdf')
    await collectKnowledge(d, { companyId: u.companyId, ...bad })
    expect(await getItem(bad.itemId)).toMatchObject({ status: 'failed', error: 'unsupported_type' })
  })

  it('item apagado durante o download: nada fica no Storage e o Gemini não é chamado', async () => {
    const u = await newCompany()
    const { itemId, jobId } = await item(u)
    let geminiCalls = 0
    const { d, store } = deps({
      download: async () => {
        await adminSql`delete from knowledge_item where id = ${itemId}`
        return pdfDoc()
      },
      structured: async () => {
        geminiCalls++
        return META
      },
    })
    await collectKnowledge(d, { companyId: u.companyId, jobId, itemId })
    expect(store.objects.size).toBe(0)
    expect(geminiCalls).toBe(0)
    expect((await getJob(jobId)).status).not.toBe('running')
  })

  it('job cancelado antes: nada muda', async () => {
    const u = await newCompany()
    const { itemId, jobId } = await item(u)
    await adminSql`update job set status = 'canceled', canceled_at = now() where id = ${jobId}`
    const { d, store } = deps()
    await collectKnowledge(d, { companyId: u.companyId, jobId, itemId })
    expect(await getItem(itemId)).toMatchObject({ status: 'processing' })
    expect(store.objects.size).toBe(0)
  })
})

describe('enqueueCollectKnowledge', () => {
  it('grava o job com a origem, liga ao item e envia', async () => {
    const u = await newCompany()
    const [r] = await adminSql<{ id: string }[]>`
      insert into knowledge_item (company_id, input, url, origin) values (${u.companyId}, 'url', 'https://x.org/a.pdf', 'mcp') returning id`
    const sent: { queue: string; data: unknown }[] = []
    const { jobId } = await enqueueCollectKnowledge(
      { sql: testSql(), enqueue: async (queue, data) => void sent.push({ queue, data }) },
      { companyId: u.companyId, itemId: r!.id, origin: 'mcp', originDetail: 'claude', createdBy: u.userId },
    )
    expect(await getJob(jobId)).toMatchObject({ kind: 'collect_knowledge', origin: 'mcp', originDetail: 'claude', status: 'queued' })
    expect((await getItem(r!.id)).job_id).toBe(jobId)
    expect(sent).toEqual([{ queue: 'collect_knowledge', data: { companyId: u.companyId, jobId, itemId: r!.id } }])
  })
})
