import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { MediaInput, Platform } from '@repo/integrations'
import type { JobDeps } from '../deps.js'
import { downloadToTemp } from '../media.js'
import { ReelAnalysis, SlidesAnalysis, TextAnalysis } from './schemas.js'

// Os prompts vivem em .md ao lado deste arquivo; o build copia `src/analysis/prompts`
// para `dist/analysis/prompts`, então o mesmo caminho relativo vale em src e em dist.
const prompt = (name: string) => readFileSync(new URL(`./prompts/${name}`, import.meta.url), 'utf8')
export const REEL_PROMPT = prompt('reel.md')
export const SLIDES_PROMPT = prompt('slides.md')
export const TEXT_PROMPT = prompt('text.md')

/** Linha de contexto que entra no lugar de `{{platform}}` nos três prompts. */
const PLATFORM_CONTEXT: Record<Platform, string> = {
  instagram: 'post do Instagram',
  linkedin: "post do LinkedIn: o gancho é o que aparece antes do 'ver mais'",
}
const withPlatform = (template: string, platform: Platform) =>
  template.replaceAll('{{platform}}', PLATFORM_CONTEXT[platform])

const captionText = (caption: string | null) =>
  caption?.trim() ? `Legenda do post:\n${caption}` : 'O post não tem legenda.'

/**
 * Cria um diretório temporário só para esta análise e o apaga no fim, com
 * sucesso ou erro: nenhuma mídia fica guardada.
 */
async function withTempDir<T>(deps: JobDeps, fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(deps.tmpDir, 'analyze-'))
  try {
    return await fn(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** Baixa tudo; se algum falhar, espera os outros terminarem antes de lançar (o `rm` do finally não corre com escrita em andamento). */
async function downloadAll(deps: JobDeps, urls: string[], dir: string, prefix: string): Promise<MediaInput[]> {
  const opts = deps.downloadMaxBytes === undefined ? {} : { maxBytes: deps.downloadMaxBytes }
  const settled = await Promise.allSettled(urls.map((url, i) => downloadToTemp(url, dir, `${prefix}-${i + 1}`, opts)))
  const failed = settled.find((r) => r.status === 'rejected')
  if (failed) throw failed.reason
  return settled.map((r) => {
    const { path, mimeType } = (r as PromiseFulfilledResult<Awaited<ReturnType<typeof downloadToTemp>>>).value
    return { path, mimeType }
  })
}

/** Reel: o vídeo inteiro numa única chamada (áudio e imagem juntos), com a legenda como texto. */
export function analyzeReel(deps: JobDeps, a: { platform: Platform; caption: string | null; videoUrl: string }): Promise<ReelAnalysis> {
  return withTempDir(deps, async (dir) => {
    const media = await downloadAll(deps, [a.videoUrl], dir, 'video')
    return deps.ai.structured({ schema: ReelAnalysis, system: withPlatform(REEL_PROMPT, a.platform), text: captionText(a.caption), media })
  })
}

/** Carrossel ou imagem única: todas as imagens numa chamada, na ordem dos slides. */
export function analyzeSlides(deps: JobDeps, a: { platform: Platform; caption: string | null; slideUrls: string[] }): Promise<SlidesAnalysis> {
  return withTempDir(deps, async (dir) => {
    const media = await downloadAll(deps, a.slideUrls, dir, 'slide')
    return deps.ai.structured({ schema: SlidesAnalysis, system: withPlatform(SLIDES_PROMPT, a.platform), text: captionText(a.caption), media })
  })
}

/** Post de texto (ou vídeo/documento sem mídia): a legenda é a fonte; imagens anexas, se houver, vão junto. */
export function analyzeText(
  deps: JobDeps,
  a: { platform: Platform; caption: string; imageUrls: string[] },
): Promise<TextAnalysis> {
  return withTempDir(deps, async (dir) => {
    const media = await downloadAll(deps, a.imageUrls, dir, 'image')
    return deps.ai.structured({
      schema: TextAnalysis,
      system: withPlatform(TEXT_PROMPT, a.platform),
      text: captionText(a.caption),
      media,
    })
  })
}
