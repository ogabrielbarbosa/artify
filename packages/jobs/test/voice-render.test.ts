import { describe, expect, it } from 'vitest'
import { VOICE_GUIDE_MAX_CHARS } from '../src/config.js'
import { normalizeForMatch, renderVoiceGuide, verifyVoiceGuide, type VoicePost } from '../src/voice/render.js'
import type { VoiceGuideOutput } from '../src/voice/schema.js'

const post = (id: string, caption: string, extra: Partial<VoicePost> = {}): VoicePost => ({
  id,
  platform: 'instagram',
  format: 'reel',
  postedAt: new Date('2026-10-01T15:00:00Z'),
  caption,
  transcript: null,
  ...extra,
})

const section = (over: Partial<VoiceGuideOutput['platforms'][number]> = {}): VoiceGuideOutput['platforms'][number] => ({
  platform: 'instagram',
  rhythm: 'Frases curtas.',
  openings: ['Pergunta direta'],
  closings: ['Chama para comentar'],
  expressions: [],
  vocabulary_use: ['automação'],
  vocabulary_avoid: ['formal'],
  examples: [],
  ...over,
})

const out = (platforms: VoiceGuideOutput['platforms']): VoiceGuideOutput => ({ summary: 'Fala direto.', platforms })

describe('normalizeForMatch', () => {
  it('minúsculas, sem aspas retas ou curvas, espaços colapsados', () => {
    expect(normalizeForMatch('“Olha  SÓ\nisso”')).toBe('olha só isso')
    expect(normalizeForMatch(`  "bora" 'lá'  `)).toBe('bora lá')
  })
})

describe('verifyVoiceGuide', () => {
  const posts = [
    post('p1', 'Olha só isso: automatizei meu WhatsApp. Bora?'),
    post('p2', 'Bora testar o n8n hoje.', { transcript: 'E aí, olha só isso aqui na tela' }),
    post('p3', 'Outro post sem nada demais'),
  ]

  it('citação inventada some; real com aspas curvas e quebra de linha fica; de outro post some', () => {
    const v = verifyVoiceGuide(
      out([
        section({
          examples: [
            { post_id: 'p1', quote: 'Frase que nunca existiu' },
            { post_id: 'p1', quote: '“Olha só\nisso: automatizei”' },
            { post_id: 'p3', quote: 'olha só isso' },
            { post_id: 'p2', quote: 'olha só isso aqui na tela' },
          ],
        }),
      ]),
      posts,
      ['instagram'],
    )
    expect(v!.platforms[0]!.examples.map((e) => e.post_id)).toEqual(['p1', 'p2'])
  })

  it('expressão de um post só some; de dois posts fica', () => {
    const v = verifyVoiceGuide(out([section({ expressions: ['bora', 'automatizei', 'olha só isso'] })]), posts, ['instagram'])
    expect(v!.platforms[0]!.expressions).toEqual(['bora', 'olha só isso'])
  })

  it('seção de rede não elegível some; nenhuma sobrando → null', () => {
    const both = out([section(), section({ platform: 'linkedin' })])
    expect(verifyVoiceGuide(both, posts, ['instagram'])!.platforms.map((p) => p.platform)).toEqual(['instagram'])
    expect(verifyVoiceGuide(both, posts, [])).toBeNull()
  })

  it('citação conferida só contra posts da mesma rede', () => {
    const li = [post('l1', 'Texto do LinkedIn bem escrito aqui', { platform: 'linkedin', format: 'text' })]
    const v = verifyVoiceGuide(
      out([section({ examples: [{ post_id: 'l1', quote: 'Texto do LinkedIn' }] })]),
      li,
      ['instagram'],
    )
    expect(v!.platforms[0]!.examples).toEqual([])
  })
})

describe('renderVoiceGuide', () => {
  const today = new Date('2026-10-23T12:00:00Z')
  const posts = [post('p1', 'Olha só isso')]

  it('formato do spec', () => {
    const md = renderVoiceGuide(
      out([
        section({
          expressions: ['bora', 'olha só isso'],
          examples: [{ post_id: 'p1', quote: 'Olha só isso' }],
        }),
      ]),
      today,
      posts,
    )
    expect(md.startsWith('_Gerado dos seus posts em 23/10/2026. Edite à vontade: depois de editado, o autor.ai não muda mais._\n\nFala direto.\n\n## Instagram\n')).toBe(true)
    expect(md).toContain('**Ritmo:** Frases curtas.')
    expect(md).toContain('**Como abre:**\n- Pergunta direta')
    expect(md).toContain('**Como fecha:**\n- Chama para comentar')
    expect(md).toContain('**Expressões:** "bora", "olha só isso"')
    expect(md).toContain('**Vocabulário:** usa automação; evita formal')
    expect(md).toContain('**Exemplos reais:**\n> "Olha só isso" (reel de 01/10)')
  })

  it('corta até 4000 tirando exemplos antes dos itens e nunca a seção de uma rede', () => {
    const big = (platform: 'instagram' | 'linkedin') =>
      section({
        platform,
        rhythm: 'r'.repeat(400),
        openings: Array.from({ length: 5 }, (_, i) => `${i}`.repeat(200)),
        closings: Array.from({ length: 5 }, (_, i) => `${i}`.repeat(200)),
        expressions: Array.from({ length: 12 }, (_, i) => `e${i}`.repeat(20)),
        vocabulary_use: Array.from({ length: 15 }, (_, i) => `u${i}`.repeat(10)),
        vocabulary_avoid: Array.from({ length: 10 }, (_, i) => `a${i}`.repeat(10)),
        examples: Array.from({ length: 5 }, () => ({ post_id: 'p1', quote: 'q'.repeat(280) })),
      })
    const md = renderVoiceGuide({ summary: 's'.repeat(400), platforms: [big('instagram'), big('linkedin')] }, today, posts)
    expect(md.length).toBeLessThanOrEqual(VOICE_GUIDE_MAX_CHARS)
    expect(md).toContain('## Instagram')
    expect(md).toContain('## LinkedIn')
    expect(md).not.toContain('**Exemplos reais:**')

    // Uma rede só: tirar os exemplos basta, e nenhum item de lista sai.
    const one = renderVoiceGuide({ summary: 's', platforms: [big('instagram')] }, today, posts)
    expect(one.length).toBeLessThanOrEqual(VOICE_GUIDE_MAX_CHARS)
    expect(one).toContain(`- ${'4'.repeat(200)}`)
    expect(one).toContain('a9'.repeat(10))
  })
})
