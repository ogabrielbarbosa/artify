import type { Platform } from '@repo/db'
import { VOICE_GUIDE_MAX_CHARS } from '../config.js'
import type { VoiceGuideOutput, VoiceGuidePlatform } from './schema.js'

/** Post próprio que entra no guia (o que o Gemini lê e o que confere as citações). */
export type VoicePost = {
  id: string
  platform: Platform
  format: string
  postedAt: Date | null
  caption: string | null
  transcript: string | null
}

const QUOTES = /["“”„‟'‘’‚‛«»]/g

/** Minúsculas, sem aspas (retas, curvas, angulares), espaços colapsados: base da conferência de trechos. */
export function normalizeForMatch(s: string): string {
  return s.toLowerCase().replace(QUOTES, '').replace(/\s+/g, ' ').trim()
}

const textsOf = (p: VoicePost) => [p.caption, p.transcript].filter((t): t is string => Boolean(t)).map(normalizeForMatch)

/**
 * Confere a saída do Gemini contra os posts: só ficam as redes elegíveis, os exemplos cujo trecho
 * (normalizado) está na legenda ou na transcrição do post citado, da mesma rede, e as expressões que
 * aparecem em pelo menos 2 posts da rede. Sem nenhuma seção sobrando, `null`.
 */
export function verifyVoiceGuide(out: VoiceGuideOutput, posts: VoicePost[], eligible: Platform[]): VoiceGuideOutput | null {
  const seen = new Set<Platform>()
  const platforms = out.platforms
    .filter((s) => eligible.includes(s.platform) && !seen.has(s.platform) && seen.add(s.platform))
    .map((s): VoiceGuidePlatform => {
      const mine = posts.filter((p) => p.platform === s.platform)
      const byId = new Map(mine.map((p) => [p.id, textsOf(p)]))
      const examples = s.examples.filter((e) => {
        const q = normalizeForMatch(e.quote)
        return q !== '' && (byId.get(e.post_id) ?? []).some((t) => t.includes(q))
      })
      const expressions = s.expressions.filter((x) => {
        const q = normalizeForMatch(x)
        return q !== '' && mine.filter((p) => textsOf(p).some((t) => t.includes(q))).length >= 2
      })
      return { ...s, examples, expressions }
    })
  return platforms.length ? { ...out, platforms } : null
}

const NETWORK: Record<Platform, string> = { instagram: 'Instagram', linkedin: 'LinkedIn' }
const FORMAT_PT: Record<string, string> = {
  reel: 'reel',
  carousel: 'carrossel',
  image: 'post',
  text: 'post',
  document: 'documento',
  video: 'vídeo',
}
const SP = 'America/Sao_Paulo'
const dayMonth = (d: Date) => d.toLocaleDateString('pt-BR', { timeZone: SP, day: '2-digit', month: '2-digit' })
const fullDate = (d: Date) => d.toLocaleDateString('pt-BR', { timeZone: SP, day: '2-digit', month: '2-digit', year: 'numeric' })

function renderSection(s: VoiceGuidePlatform, posts: Map<string, VoicePost>): string {
  const lines = [`## ${NETWORK[s.platform]}`]
  if (s.rhythm.trim()) lines.push(`**Ritmo:** ${s.rhythm.trim()}`)
  if (s.openings.length) lines.push('**Como abre:**', ...s.openings.map((o) => `- ${o}`))
  if (s.closings.length) lines.push('**Como fecha:**', ...s.closings.map((o) => `- ${o}`))
  if (s.expressions.length) lines.push(`**Expressões:** ${s.expressions.map((e) => `"${e}"`).join(', ')}`)
  const vocab = [
    s.vocabulary_use.length ? `usa ${s.vocabulary_use.join(', ')}` : null,
    s.vocabulary_avoid.length ? `evita ${s.vocabulary_avoid.join(', ')}` : null,
  ].filter(Boolean)
  if (vocab.length) lines.push(`**Vocabulário:** ${vocab.join('; ')}`)
  if (s.examples.length) {
    lines.push('**Exemplos reais:**')
    for (const e of s.examples) {
      const p = posts.get(e.post_id)
      const where = p ? ` (${FORMAT_PT[p.format] ?? 'post'}${p.postedAt ? ` de ${dayMonth(p.postedAt)}` : ''})` : ''
      lines.push(`> "${e.quote.trim()}"${where}`)
    }
  }
  return lines.join('\n')
}

function renderAll(out: VoiceGuideOutput, today: Date, posts: Map<string, VoicePost>): string {
  const head = `_Gerado dos seus posts em ${fullDate(today)}. Edite à vontade: depois de editado, o autor.ai não muda mais._`
  return [head, out.summary.trim(), ...out.platforms.map((s) => renderSection(s, posts))].filter(Boolean).join('\n\n')
}

/** Ordem de corte das listas, do fim da seção para o começo. */
const LISTS = ['vocabulary_avoid', 'vocabulary_use', 'expressions', 'closings', 'openings'] as const

/**
 * Markdown do guia (o que a pessoa vê e edita). Cabe em `VOICE_GUIDE_MAX_CHARS`: tira primeiro os
 * exemplos do fim, depois itens de lista do fim; nunca a seção de uma rede.
 */
export function renderVoiceGuide(out: VoiceGuideOutput, today: Date, posts: VoicePost[]): string {
  const byId = new Map(posts.map((p) => [p.id, p]))
  const draft: VoiceGuideOutput = {
    summary: out.summary,
    platforms: out.platforms.map((s) => ({ ...s, ...Object.fromEntries(LISTS.map((k) => [k, [...s[k]]])), examples: [...s.examples] })),
  }
  let md = renderAll(draft, today, byId)
  while (md.length > VOICE_GUIDE_MAX_CHARS) {
    const withExample = [...draft.platforms].reverse().find((s) => s.examples.length)
    if (withExample) withExample.examples.pop()
    else {
      let removed = false
      for (const s of [...draft.platforms].reverse()) {
        const key = LISTS.find((k) => s[k].length)
        if (key) {
          s[key].pop()
          removed = true
          break
        }
      }
      if (!removed) return md.slice(0, VOICE_GUIDE_MAX_CHARS)
    }
    md = renderAll(draft, today, byId)
  }
  return md
}
