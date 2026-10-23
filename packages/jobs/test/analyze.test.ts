import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { schema } from '@repo/db'
import { adminSql, deleteTestUsers } from '@repo/db/testing'
import type { AI, MediaInput } from '@repo/integrations'
import { analyzeReel, analyzeSlides, analyzeText, REEL_PROMPT, SLIDES_PROMPT, TEXT_PROMPT } from '../src/analysis/analyze.js'
import { ReelAnalysis, SlidesAnalysis } from '../src/analysis/schemas.js'
import type { AnalyzePostData } from '../src/deps.js'
import { analyzePost, markAnalysisFailed } from '../src/handlers/analyze-post.js'
import { DownloadError, downloadToTemp } from '../src/media.js'
import { DOWNLOAD_MAX_BYTES, DOWNLOAD_TIMEOUT_MS } from '../src/config.js'
import { startJob } from '../src/store/jobs.js'
import { endTestSql, fakeAI, fakeDeps, testSql } from './fakes.js'
import { created, db, getJob, insertAccount, newCompany, newJob } from './helpers.js'

// --- Servidor HTTP local com as mídias de test/assets ------------------------

const assets = new URL('./assets/', import.meta.url)
const asset = (name: string) => readFile(new URL(name, assets))

let server: Server
let base: string
beforeAll(async () => {
  server = createServer(async (req, res) => {
    const path = new URL(req.url!, 'http://x').pathname
    if (path === '/expired.mp4') return void res.writeHead(403).end('URL signature expired')
    if (path === '/gone.jpg') return void res.writeHead(404).end()
    if (path === '/boom.mp4') return void res.writeHead(502).end()
    // Manda o cabeçalho e um pedaço, e nunca termina o corpo.
    if (path === '/slow.mp4') return void res.writeHead(200, { 'content-type': 'video/mp4' }).write('abc')
    // Sem Content-Length (chunked): o limite tem de ser contado no stream.
    if (path === '/chunked.mp4') {
      res.writeHead(200, { 'content-type': 'video/mp4' })
      res.write(Buffer.alloc(8))
      return void setTimeout(() => res.end(Buffer.alloc(8)), 5)
    }
    const [, mode, file] = path.split('/')
    try {
      const body = await asset(file!)
      const type = file!.endsWith('.mp4') ? 'video/mp4' : 'image/jpeg'
      // /ct/... manda Content-Type com parâmetro; /bare/... não manda nenhum.
      res.writeHead(200, mode === 'ct' ? { 'content-type': `${type}; charset=binary` } : {}).end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
  server.closeAllConnections()
  await new Promise((r) => server.close(r))
  await deleteTestUsers(created)
  await endTestSql()
  await adminSql.end()
})

const IG_CONTEXT = 'post do Instagram'

// --- Fakes ------------------------------------------------------------------

const reelResult = {
  transcript: 'Você está usando o ChatGPT errado. Eu testei três jeitos e só um funciona.',
  spoken_hook: 'Você está usando o ChatGPT errado.',
  hook_framework: 'Você está usando X errado',
  hook_structure: 'Contrarian',
  text_hook: 'PARE DE FAZER ISSO',
  visual_hook_graphic: 'Texto grande em amarelo no topo',
  visual_hook_movement: 'Zoom rápido no rosto',
  visual_hook_layout: 'Rosto centralizado, texto em cima',
  visual_format: 'Talking Head',
  audio_hook_structure: 'Voz direto, sem música',
  audio_hook_specifics: null,
  topic: 'ChatGPT produtividade',
  topic_summary: 'Mostra o jeito certo de pedir tarefas ao ChatGPT.',
  content_structure: 'Problem/Solution',
  cta: 'Comenta "prompt" que eu te mando',
  content_type: 'Take',
  hook_score: 7,
  strengths: ['Gancho contrário claro'],
  weaknesses: [],
  words_per_minute: 182.4,
  cuts_first_10s: 4,
  energy: 'alta',
}

const slidesResult = {
  slides: [
    { index: 1, text: '5 erros no Instagram', role: 'hook' },
    { index: 2, text: 'Erro 1: postar sem gancho', role: 'body' },
  ],
  hook_framework: 'X erros em Y',
  hook_structure: 'Educational',
  text_hook: '5 erros no Instagram',
  topic: 'Instagram crescimento',
  topic_summary: 'Lista os erros que travam o crescimento no Instagram.',
  content_structure: 'Listicle',
  cta: null,
  content_type: 'Tutorial',
  hook_score: 12,
  strengths: ['a', 'b', 'c', 'd'],
  weaknesses: [],
}

type StructuredCall = { system: string; text: string; media: MediaInput[]; bytes: Buffer[] }

/** Registra a chamada e lê as mídias enquanto ainda existem no diretório temporário. */
function recordingAI(result: unknown, opts: { model?: string; fail?: Error } = {}) {
  const calls: StructuredCall[] = []
  const embeds: string[] = []
  const ai: AI = fakeAI({
    analysisModel: opts.model ?? 'fake-model',
    structured: (async (a: { system: string; text: string; media?: MediaInput[] }) => {
      const media = a.media ?? []
      const bytes = await Promise.all(media.map((m) => readFile('path' in m ? m.path : '')))
      calls.push({ system: a.system, text: a.text, media, bytes })
      if (opts.fail) throw opts.fail
      return result
    }) as AI['structured'],
    embed: async (text) => {
      embeds.push(text)
      return Array.from({ length: 1536 }, (_, i) => (i === 0 ? 0.5 : 0))
    },
  })
  return { ai, calls, embeds }
}

let tmp: string
beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), 'analyze-test-'))
  return () => rm(tmp, { recursive: true, force: true })
})

// --- Cenário no banco -------------------------------------------------------

async function scenario(
  format: 'reel' | 'carousel' | 'image' | 'text' | 'document' | 'video',
  opts: { total?: number; posts?: number; platform?: 'instagram' | 'linkedin'; caption?: string | null } = {},
) {
  const u = await newCompany()
  const platform = opts.platform ?? 'instagram'
  const accountId = await insertAccount(u, { platform })
  const jobId = await newJob(u, accountId)
  const n = opts.posts ?? 1
  const rows = await db()
    .insert(schema.post)
    .values(
      Array.from({ length: n }, (_, i) => ({
        companyId: u.companyId,
        accountId,
        platform,
        externalId: `${format}-${i}-${crypto.randomUUID().slice(0, 8)}`,
        format,
        caption: opts.caption === undefined ? 'Legenda do post #ia' : opts.caption,
        firstJobId: jobId,
      })),
    )
    .returning({ id: schema.post.id })
  await startJob(testSql(), jobId, opts.total ?? n)
  return { ...u, accountId, jobId, postIds: rows.map((r) => r.id) }
}

const reelData = (s: { companyId: string; jobId: string }, postId: string, videoUrl = `${base}/ct/reel.mp4`): AnalyzePostData => ({
  postId,
  companyId: s.companyId,
  jobId: s.jobId,
  media: { videoUrl, slideUrls: [] },
})

const getPost = async (id: string) => (await db().select().from(schema.post).where(eq(schema.post.id, id)))[0]!
const analysesOf = (postId: string) =>
  db().select().from(schema.postAnalysis).where(eq(schema.postAnalysis.postId, postId))

// --- media.ts ---------------------------------------------------------------

describe('downloadToTemp', () => {
  it('grava o arquivo e tira o mimeType do Content-Type (sem parâmetros)', async () => {
    const out = await downloadToTemp(`${base}/ct/reel.mp4`, tmp, 'video')
    expect(out).toEqual({ path: join(tmp, 'video'), mimeType: 'video/mp4', bytes: 24 })
    expect(await readFile(out.path)).toEqual(await asset('reel.mp4'))
  })

  it('sem Content-Type, deduz o mimeType pela extensão da URL', async () => {
    expect((await downloadToTemp(`${base}/bare/reel.mp4?sig=abc`, tmp, 'v')).mimeType).toBe('video/mp4')
    expect((await downloadToTemp(`${base}/bare/slide-1.jpg`, tmp, 's')).mimeType).toBe('image/jpeg')
  })

  it('4xx vira DownloadError(status); 5xx lança erro comum (transitório)', async () => {
    const e403 = await downloadToTemp(`${base}/expired.mp4`, tmp, 'v').catch((e) => e)
    expect(e403).toBeInstanceOf(DownloadError)
    expect(e403.status).toBe(403)
    const e404 = await downloadToTemp(`${base}/gone.jpg`, tmp, 's').catch((e) => e)
    expect(e404).toBeInstanceOf(DownloadError)
    expect(e404.status).toBe(404)
    const e502 = await downloadToTemp(`${base}/boom.mp4`, tmp, 'v').catch((e) => e)
    expect(e502).toBeInstanceOf(Error)
    expect(e502).not.toBeInstanceOf(DownloadError)
    expect(e502.message).toMatch(/502/)
  })
})

describe('downloadToTemp: limites', () => {
  it('timeout (DOWNLOAD_TIMEOUT_MS) aborta o download e lança erro transitório', async () => {
    expect(DOWNLOAD_TIMEOUT_MS).toBe(120_000)
    const err = await downloadToTemp(`${base}/slow.mp4`, tmp, 'v', { timeoutMs: 100 }).catch((e) => e)
    expect(err).toBeInstanceOf(Error)
    expect(err).not.toBeInstanceOf(DownloadError)
    expect(String(err.message)).toMatch(/timeout|abort/i)
  })

  it('acima de DOWNLOAD_MAX_BYTES é DownloadError(413), pelo Content-Length ou contando o stream', async () => {
    expect(DOWNLOAD_MAX_BYTES).toBe(200 * 1024 * 1024)
    const byHeader = await downloadToTemp(`${base}/ct/reel.mp4`, tmp, 'a', { maxBytes: 10 }).catch((e) => e)
    expect(byHeader).toBeInstanceOf(DownloadError)
    expect(byHeader.status).toBe(413)
    const byStream = await downloadToTemp(`${base}/chunked.mp4`, tmp, 'b', { maxBytes: 12 }).catch((e) => e)
    expect(byStream).toBeInstanceOf(DownloadError)
    expect(byStream.status).toBe(413)
    expect((await downloadToTemp(`${base}/chunked.mp4`, tmp, 'c', { maxBytes: 16 })).bytes).toBe(16)
  })
})

// --- schemas e prompts ------------------------------------------------------

describe('schemas e prompts', () => {
  it('schemas aceitam os resultados e exigem os campos (nulos permitidos)', () => {
    expect(ReelAnalysis.parse(reelResult)).toEqual(reelResult)
    expect(SlidesAnalysis.parse(slidesResult)).toEqual(slidesResult)
    expect(() => ReelAnalysis.parse({ ...reelResult, transcript: null })).toThrow()
    const { cta: _cta, ...semCta } = slidesResult
    expect(() => SlidesAnalysis.parse(semCta)).toThrow()
  })

  it('prompts em português cobrem todos os campos do schema', () => {
    expect(REEL_PROMPT).toMatch(/transcri/i)
    expect(REEL_PROMPT).toMatch(/idioma original/i)
    for (const field of Object.keys(ReelAnalysis.shape)) expect(REEL_PROMPT).toContain(field)
    for (const field of Object.keys(SlidesAnalysis.shape)) expect(SLIDES_PROMPT).toContain(field)
    for (const field of ['index', 'text', 'role']) expect(SLIDES_PROMPT).toContain(field)
  })

  it('hook_framework é mad-lib com X/Y/Z (semântica do legado); hook_structure é categoria', () => {
    for (const p of [REEL_PROMPT, SLIDES_PROMPT]) {
      expect(p).toMatch(/mad-lib/i)
      expect(p).toContain('`Eu troquei X por Y`')
      expect(p).toMatch(/no máximo 3/)
      expect(p).toContain('Fórmula do Gancho em 3 Passos')
    }
    for (const c of ['Secret Reveal', 'Educational', 'Contrarian', 'Question', 'Raw Shock', 'Experimentation', 'Comparison'])
      expect(REEL_PROMPT).toContain(`\`${c}\``)
    // Os fixtures seguem a mesma semântica.
    expect(reelResult.hook_framework).toMatch(/\bX\b/)
    expect(slidesResult.hook_framework).toMatch(/\bX\b.*\bY\b/)
    expect(reelResult.hook_structure).toBe('Contrarian')
  })
})

// --- analyze.ts -------------------------------------------------------------

describe('analyzeReel / analyzeSlides', () => {
  it('o limite de download vem de JobDeps.downloadMaxBytes (env da api)', async () => {
    const { ai, calls } = recordingAI(reelResult)
    const err = await analyzeReel(fakeDeps({ ai, tmpDir: tmp, downloadMaxBytes: 10 }), {
      platform: 'instagram',
      caption: null,
      videoUrl: `${base}/ct/reel.mp4`,
    }).catch((e) => e)
    expect(err).toBeInstanceOf(DownloadError)
    expect(err.status).toBe(413)
    expect(calls).toHaveLength(0)
  })

  it('reel: uma chamada com system = reel.md, legenda no texto e o vídeo como media', async () => {
    const { ai, calls } = recordingAI(reelResult)
    const out = await analyzeReel(fakeDeps({ ai, tmpDir: tmp }), { platform: 'instagram', caption: 'minha legenda', videoUrl: `${base}/ct/reel.mp4` })
    expect(out).toEqual(reelResult)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.system).toBe(REEL_PROMPT.replaceAll('{{platform}}', IG_CONTEXT))
    expect(calls[0]!.text).toContain('minha legenda')
    expect(calls[0]!.media).toHaveLength(1)
    expect(calls[0]!.media[0]!.mimeType).toBe('video/mp4')
    expect(calls[0]!.bytes[0]).toEqual(await asset('reel.mp4'))
  })

  it('legenda nula não vira "null" no texto', async () => {
    const { ai, calls } = recordingAI(slidesResult)
    await analyzeSlides(fakeDeps({ ai, tmpDir: tmp }), { platform: 'instagram', caption: null, slideUrls: [`${base}/ct/slide-1.jpg`] })
    expect(calls[0]!.text).not.toContain('null')
    expect(calls[0]!.system).toBe(SLIDES_PROMPT.replaceAll('{{platform}}', IG_CONTEXT))
  })
})

const textResult = {
  text_hook: 'Ninguém te conta isso sobre liderança.',
  hook_framework: 'Ninguém te conta X sobre Y',
  hook_structure: 'Secret Reveal',
  topic: 'Liderança',
  topic_summary: 'Conta o que ninguém diz sobre liderar equipes.',
  content_structure: 'Story',
  cta: 'Comente "eu" para receber o guia',
  content_type: 'Opinião',
  hook_score: 6,
  strengths: [],
  weaknesses: ['CTA fraco'],
}

describe('analyzePost: caminho pela mídia', () => {
  it('post de texto do LinkedIn usa o prompt de texto', async () => {
    const s = await scenario('text', { platform: 'linkedin', caption: 'Ninguém te conta isso sobre liderança.\n\nMais texto.' })
    const { ai, calls, embeds } = recordingAI(textResult)
    await analyzePost(fakeDeps({ ai, tmpDir: tmp }), {
      postId: s.postIds[0]!,
      companyId: s.companyId,
      jobId: s.jobId,
      media: { videoUrl: null, slideUrls: [] },
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.system).toContain("antes do 'ver mais'")
    expect(calls[0]!.system).not.toContain('{{platform}}')
    expect(calls[0]!.system).toContain(TEXT_PROMPT.split('{{platform}}')[0]!)
    expect(calls[0]!.text).toContain('Ninguém te conta isso sobre liderança.')
    expect(calls[0]!.media).toHaveLength(0)
    const [a] = await analysesOf(s.postIds[0]!)
    expect(a).toMatchObject({
      textHook: textResult.text_hook,
      spokenHook: null,
      transcript: null,
      slides: null,
      hookFramework: textResult.hook_framework,
      contentType: null,
      hookScore: 6,
      weaknesses: ['CTA fraco'],
      hookStructure: textResult.hook_structure,
      topicSummary: textResult.topic_summary,
      cta: textResult.cta,
    })
    expect(embeds).toEqual([`${textResult.topic_summary} ${textResult.text_hook}`])
    expect((await getPost(s.postIds[0]!)).analysisStatus).toBe('done')
  })

  it('documento do LinkedIn vai pelos slides', async () => {
    const s = await scenario('document', { platform: 'linkedin' })
    const { ai, calls } = recordingAI(slidesResult)
    await analyzePost(fakeDeps({ ai, tmpDir: tmp }), {
      postId: s.postIds[0]!,
      companyId: s.companyId,
      jobId: s.jobId,
      media: { videoUrl: null, slideUrls: [`${base}/ct/slide-1.jpg`, `${base}/ct/slide-2.jpg`] },
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.media).toHaveLength(2)
    expect(calls[0]!.system).toContain('post do LinkedIn')
    const [a] = await analysesOf(s.postIds[0]!)
    expect(a!.slides).toEqual(slidesResult.slides)
  })

  it('vídeo sem URL com legenda cai no texto', async () => {
    const s = await scenario('video', { platform: 'linkedin', caption: 'Legenda do vídeo' })
    const { ai, calls } = recordingAI(textResult)
    await analyzePost(fakeDeps({ ai, tmpDir: tmp }), {
      postId: s.postIds[0]!,
      companyId: s.companyId,
      jobId: s.jobId,
      media: { videoUrl: null, slideUrls: [] },
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.system).toContain("antes do 'ver mais'")
    expect((await getPost(s.postIds[0]!)).analysisStatus).toBe('done')
  })

  it('vídeo sem URL e sem legenda é no_media', async () => {
    const s = await scenario('video', { platform: 'linkedin', caption: null })
    const { ai, calls } = recordingAI(textResult)
    await analyzePost(fakeDeps({ ai, tmpDir: tmp }), {
      postId: s.postIds[0]!,
      companyId: s.companyId,
      jobId: s.jobId,
      media: { videoUrl: null, slideUrls: [] },
    })
    expect(calls).toHaveLength(0)
    expect(await getPost(s.postIds[0]!)).toMatchObject({ analysisStatus: 'failed', analysisError: 'no_media' })
  })

  it('reel do Instagram continua pelo vídeo', async () => {
    const s = await scenario('reel')
    const { ai, calls } = recordingAI(reelResult)
    await analyzePost(fakeDeps({ ai, tmpDir: tmp }), reelData(s, s.postIds[0]!))
    expect(calls).toHaveLength(1)
    expect(calls[0]!.media[0]!.mimeType).toBe('video/mp4')
    expect(calls[0]!.system).toContain('post do Instagram')
    expect(calls[0]!.system).not.toContain('{{platform}}')
  })
})

// --- analyzePost ------------------------------------------------------------

describe('analyzePost', () => {
  it('reel: manda o vídeo como media e grava transcript e campos', async () => {
    const s = await scenario('reel')
    const { ai, calls, embeds } = recordingAI(reelResult, { model: 'gemini-x' })
    await analyzePost(fakeDeps({ ai, tmpDir: tmp }), reelData(s, s.postIds[0]!))

    expect(calls).toHaveLength(1)
    expect(calls[0]!.media[0]!.mimeType).toBe('video/mp4')
    expect(calls[0]!.text).toContain('Legenda do post #ia')
    expect(embeds).toEqual([`${reelResult.topic_summary} ${reelResult.spoken_hook}`])

    const [a] = await analysesOf(s.postIds[0]!)
    expect(a).toMatchObject({
      companyId: s.companyId,
      model: 'gemini-x',
      transcript: reelResult.transcript,
      slides: null,
      spokenHook: reelResult.spoken_hook,
      hookFramework: reelResult.hook_framework,
      hookStructure: reelResult.hook_structure,
      textHook: reelResult.text_hook,
      visualHookGraphic: reelResult.visual_hook_graphic,
      visualHookMovement: reelResult.visual_hook_movement,
      visualHookLayout: reelResult.visual_hook_layout,
      visualFormat: reelResult.visual_format,
      audioHookStructure: reelResult.audio_hook_structure,
      audioHookSpecifics: null,
      topic: reelResult.topic,
      topicSummary: reelResult.topic_summary,
      contentStructure: reelResult.content_structure,
      cta: reelResult.cta,
      contentType: 'Take',
      hookScore: 7,
      strengths: ['Gancho contrário claro'],
      weaknesses: [],
      wordsPerMinute: '182',
      cutsFirst10s: 4,
      energy: 'alta',
    })
    expect(a!.embedding).toHaveLength(1536)
    expect(a!.embedding![0]).toBeCloseTo(0.5)
  })

  it('carousel: manda as imagens na ordem e grava slides', async () => {
    const s = await scenario('carousel')
    const { ai, calls, embeds } = recordingAI(slidesResult)
    await analyzePost(fakeDeps({ ai, tmpDir: tmp }), {
      postId: s.postIds[0]!,
      companyId: s.companyId,
      jobId: s.jobId,
      media: { videoUrl: null, slideUrls: [`${base}/ct/slide-2.jpg`, `${base}/bare/slide-1.jpg`] },
    })

    expect(calls).toHaveLength(1)
    expect(calls[0]!.media.map((m) => m.mimeType)).toEqual(['image/jpeg', 'image/jpeg'])
    expect(calls[0]!.bytes).toEqual([await asset('slide-2.jpg'), await asset('slide-1.jpg')])
    expect(embeds).toEqual([`${slidesResult.topic_summary} ${slidesResult.slides[0]!.text}`])

    const [a] = await analysesOf(s.postIds[0]!)
    expect(a).toMatchObject({
      transcript: null,
      spokenHook: null,
      textHook: '5 erros no Instagram',
      hookStructure: 'Educational',
      slides: slidesResult.slides,
      hookFramework: slidesResult.hook_framework,
      contentType: 'Tutorial',
      hookScore: 10,
      strengths: ['a', 'b', 'c'],
      topic: slidesResult.topic,
      topicSummary: slidesResult.topic_summary,
      contentStructure: slidesResult.content_structure,
      cta: null,
    })
  })

  it('image: post de imagem única também vai pelos slides', async () => {
    const s = await scenario('image')
    const { ai, calls } = recordingAI({ ...slidesResult, slides: [slidesResult.slides[0]] })
    await analyzePost(fakeDeps({ ai, tmpDir: tmp }), {
      postId: s.postIds[0]!,
      companyId: s.companyId,
      jobId: s.jobId,
      media: { videoUrl: null, slideUrls: [`${base}/ct/slide-1.jpg`] },
    })
    expect(calls[0]!.system).toBe(SLIDES_PROMPT.replaceAll('{{platform}}', IG_CONTEXT))
    expect((await getPost(s.postIds[0]!)).analysisStatus).toBe('done')
  })

  it('embedding sem hook não leva "null" nem "undefined"', async () => {
    const s = await scenario('reel')
    const { ai, embeds } = recordingAI({ ...reelResult, spoken_hook: null })
    await analyzePost(fakeDeps({ ai, tmpDir: tmp }), reelData(s, s.postIds[0]!))
    expect(embeds).toEqual([reelResult.topic_summary])
  })

  it('marca analysis_status done e incrementa o job', async () => {
    const s = await scenario('reel', { total: 2, posts: 1 })
    const { ai } = recordingAI(reelResult)
    await analyzePost(fakeDeps({ ai, tmpDir: tmp }), reelData(s, s.postIds[0]!))

    const post = await getPost(s.postIds[0]!)
    expect(post.analysisStatus).toBe('done')
    expect(post.analysisError).toBeNull()
    const job = await getJob(s.jobId)
    expect(job.progress).toBe(1)
    expect(job.status).toBe('running')
  })

  it('sem jobId (reanálise avulsa) grava sem mexer em job', async () => {
    const s = await scenario('reel')
    const { ai } = recordingAI(reelResult)
    await analyzePost(fakeDeps({ ai, tmpDir: tmp }), { ...reelData(s, s.postIds[0]!), jobId: null })
    expect((await getPost(s.postIds[0]!)).analysisStatus).toBe('done')
    expect((await getJob(s.jobId)).progress).toBe(0)
  })

  it('download 403 → failed, analysis_error preenchido, job avança, não lança', async () => {
    const s = await scenario('reel', { total: 2, posts: 1 })
    const { ai, calls } = recordingAI(reelResult)
    await expect(
      analyzePost(fakeDeps({ ai, tmpDir: tmp }), reelData(s, s.postIds[0]!, `${base}/expired.mp4`)),
    ).resolves.toBeUndefined()

    expect(calls).toHaveLength(0)
    const post = await getPost(s.postIds[0]!)
    expect(post.analysisStatus).toBe('failed')
    expect(post.analysisError).toMatch(/403/)
    expect(await analysesOf(s.postIds[0]!)).toHaveLength(0)
    expect((await getJob(s.jobId)).progress).toBe(1)
  })

  it('download 5xx e erro do Gemini lançam (retry do pg-boss), sem mexer no post nem no job', async () => {
    const s = await scenario('reel')
    const { ai } = recordingAI(reelResult)
    await expect(
      analyzePost(fakeDeps({ ai, tmpDir: tmp }), reelData(s, s.postIds[0]!, `${base}/boom.mp4`)),
    ).rejects.toThrow(/502/)

    const failing = recordingAI(reelResult, { fail: new Error('Gemini 503') })
    await expect(analyzePost(fakeDeps({ ai: failing.ai, tmpDir: tmp }), reelData(s, s.postIds[0]!))).rejects.toThrow(
      'Gemini 503',
    )

    expect((await getPost(s.postIds[0]!)).analysisStatus).toBe('pending')
    expect((await getJob(s.jobId)).progress).toBe(0)
  })

  it('reanálise avulsa de post já analisado com download 403 mantém done e a análise anterior', async () => {
    const s = await scenario('reel', { total: 1 })
    await analyzePost(fakeDeps({ ai: recordingAI(reelResult).ai, tmpDir: tmp }), reelData(s, s.postIds[0]!))
    expect((await getPost(s.postIds[0]!)).analysisStatus).toBe('done')

    await analyzePost(fakeDeps({ ai: recordingAI(reelResult, { model: 'novo' }).ai, tmpDir: tmp }), {
      ...reelData(s, s.postIds[0]!, `${base}/expired.mp4`),
      jobId: null,
    })
    const post = await getPost(s.postIds[0]!)
    expect(post).toMatchObject({ analysisStatus: 'done', analysisError: null })
    expect((await analysesOf(s.postIds[0]!)).map((a) => a.model)).toEqual(['fake-model'])
  })

  it('reel sem URL de vídeo e sem legenda é falha definitiva (no_media)', async () => {
    const s = await scenario('reel', { caption: null })
    const { ai, calls } = recordingAI(reelResult)
    await analyzePost(fakeDeps({ ai, tmpDir: tmp }), { ...reelData(s, s.postIds[0]!), media: { videoUrl: null, slideUrls: [] } })
    expect(calls).toHaveLength(0)
    const post = await getPost(s.postIds[0]!)
    expect(post.analysisStatus).toBe('failed')
    expect(post.analysisError).toBe('no_media')
    expect((await getJob(s.jobId)).status).toBe('succeeded')
  })

  it('job pai fica succeeded quando o último post termina (sucesso ou falha)', async () => {
    const s = await scenario('reel', { posts: 2 })
    const { ai } = recordingAI(reelResult)
    const deps = fakeDeps({ ai, tmpDir: tmp })

    await analyzePost(deps, reelData(s, s.postIds[0]!))
    expect((await getJob(s.jobId)).status).toBe('running')

    await analyzePost(deps, reelData(s, s.postIds[1]!, `${base}/expired.mp4`))
    const job = await getJob(s.jobId)
    expect(job).toMatchObject({ status: 'succeeded', progress: 2, total: 2 })
    expect(job.finishedAt).not.toBeNull()
  })

  it('reanalisar com o mesmo model não duplica (e cada execução avança o job uma vez)', async () => {
    const s = await scenario('reel', { total: 3 })
    const deps = fakeDeps({ ai: recordingAI(reelResult).ai, tmpDir: tmp })
    await analyzePost(deps, reelData(s, s.postIds[0]!))
    await analyzePost(deps, reelData(s, s.postIds[0]!))
    expect(await analysesOf(s.postIds[0]!)).toHaveLength(1)
    expect((await getJob(s.jobId)).progress).toBe(2)
    expect((await getPost(s.postIds[0]!)).analysisStatus).toBe('done')

    await analyzePost(fakeDeps({ ai: recordingAI(reelResult, { model: 'outro-model' }).ai, tmpDir: tmp }), reelData(s, s.postIds[0]!))
    const rows = await analysesOf(s.postIds[0]!)
    expect(rows.map((r) => r.model).sort()).toEqual(['fake-model', 'outro-model'])
  })

  it('analyzePost com replace substitui a análise do mesmo model', async () => {
    const s = await scenario('reel', { total: 2 })
    await analyzePost(fakeDeps({ ai: recordingAI(reelResult).ai, tmpDir: tmp }), reelData(s, s.postIds[0]!))
    const [before] = await analysesOf(s.postIds[0]!)
    // O post virou carrossel na nova busca: os campos que o formato novo não tem ficam nulos.
    await db()
      .update(schema.post)
      .set({ analysisStatus: 'pending', format: 'carousel' })
      .where(eq(schema.post.id, s.postIds[0]!))

    await analyzePost(fakeDeps({ ai: recordingAI(slidesResult).ai, tmpDir: tmp }), {
      postId: s.postIds[0]!,
      companyId: s.companyId,
      jobId: s.jobId,
      media: { videoUrl: null, slideUrls: [`${base}/ct/slide-1.jpg`] },
      replace: true,
    })

    const rows = await analysesOf(s.postIds[0]!)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      id: before!.id,
      model: 'fake-model',
      slides: slidesResult.slides,
      topic: slidesResult.topic,
      transcript: null,
      spokenHook: null,
      visualFormat: null,
    })
    expect(rows[0]!.createdAt.getTime()).toBeGreaterThanOrEqual(before!.createdAt.getTime())
    expect((await getPost(s.postIds[0]!)).analysisStatus).toBe('done')
    expect((await getJob(s.jobId)).progress).toBe(2)
  })

  it('falha definitiva de post pending que já tem análise volta a done (a anterior continua valendo)', async () => {
    const s = await scenario('reel', { total: 2 })
    await analyzePost(fakeDeps({ ai: recordingAI(reelResult).ai, tmpDir: tmp }), reelData(s, s.postIds[0]!))
    await db().update(schema.post).set({ analysisStatus: 'pending' }).where(eq(schema.post.id, s.postIds[0]!))

    await analyzePost(fakeDeps({ ai: recordingAI(reelResult).ai, tmpDir: tmp }), {
      ...reelData(s, s.postIds[0]!, `${base}/expired.mp4`),
      replace: true,
    })
    expect(await getPost(s.postIds[0]!)).toMatchObject({ analysisStatus: 'done', analysisError: null })
    expect(await analysesOf(s.postIds[0]!)).toHaveLength(1)
  })

  it('diretório temporário é apagado mesmo em erro', async () => {
    const s = await scenario('carousel', { total: 5 })
    const carousel = (urls: string[]): AnalyzePostData => ({
      postId: s.postIds[0]!,
      companyId: s.companyId,
      jobId: s.jobId,
      media: { videoUrl: null, slideUrls: urls },
    })

    // sucesso
    await analyzePost(fakeDeps({ ai: recordingAI(slidesResult).ai, tmpDir: tmp }), carousel([`${base}/ct/slide-1.jpg`]))
    expect(await readdir(tmp)).toEqual([])
    // erro do Gemini depois de baixar
    const failing = recordingAI(slidesResult, { fail: new Error('Gemini caiu') })
    await expect(
      analyzePost(fakeDeps({ ai: failing.ai, tmpDir: tmp }), carousel([`${base}/ct/slide-1.jpg`])),
    ).rejects.toThrow()
    expect(failing.calls).toHaveLength(1)
    expect(await readdir(tmp)).toEqual([])
    // download definitivo no segundo slide, com o primeiro já baixado
    await analyzePost(
      fakeDeps({ ai: recordingAI(slidesResult).ai, tmpDir: tmp }),
      carousel([`${base}/ct/slide-1.jpg`, `${base}/gone.jpg`]),
    )
    expect(await readdir(tmp)).toEqual([])
    // download transitório
    await expect(
      analyzeReel(fakeDeps({ ai: recordingAI(reelResult).ai, tmpDir: tmp }), { platform: 'instagram', caption: null, videoUrl: `${base}/boom.mp4` }),
    ).rejects.toThrow()
    expect(await readdir(tmp)).toEqual([])
  })
})

describe('markAnalysisFailed', () => {
  it('grava failed e analysis_error e incrementa o job uma vez', async () => {
    const s = await scenario('reel', { total: 2 })
    await markAnalysisFailed(fakeDeps(), reelData(s, s.postIds[0]!), 'Gemini: 3 tentativas falharam')
    const post = await getPost(s.postIds[0]!)
    expect(post).toMatchObject({ analysisStatus: 'failed', analysisError: 'Gemini: 3 tentativas falharam' })
    expect((await getJob(s.jobId)).progress).toBe(1)
  })
})

// --- B: gatilho do guia de voz ---------------------------------------------

describe('analyzePost: gatilho do guia de voz', () => {
  it('post de conta own enfileira voice_guide da company; de rival, não', async () => {
    const own = await scenario('reel')
    const { ai } = recordingAI(reelResult)
    const depsOwn = fakeDeps({ ai, tmpDir: tmp })
    await analyzePost(depsOwn, reelData(own, own.postIds[0]!))
    expect(depsOwn.enqueued).toContainEqual({ queue: 'voice_guide', data: { companyId: own.companyId } })

    const u = await newCompany()
    const rival = await insertAccount(u, { kind: 'rival', handle: 'rivalvoz' })
    const [p] = await db()
      .insert(schema.post)
      .values({ companyId: u.companyId, accountId: rival, platform: 'instagram', externalId: `r-${crypto.randomUUID()}`, format: 'reel', caption: 'x' })
      .returning({ id: schema.post.id })
    const depsRival = fakeDeps({ ai, tmpDir: tmp })
    await analyzePost(depsRival, { postId: p!.id, companyId: u.companyId, jobId: null, media: { videoUrl: `${base}/ct/reel.mp4`, slideUrls: [] } })
    expect(depsRival.enqueued.filter((e) => e.queue === 'voice_guide')).toEqual([])
  })
})
