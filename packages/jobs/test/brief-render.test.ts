import { describe, expect, it } from 'vitest'
import { aggregateBrief, type BriefAggregates, type BriefPost } from '../src/brief/aggregate.js'
import { briefDraftText, cleanDraft, draftBrief, type WeeklyBriefDraft } from '../src/brief/draft.js'
import { renderBrief } from '../src/brief/render.js'
import { fakeAI } from './fakes.js'

// Segunda 26/10/2026, 8h em São Paulo.
const NOW = new Date('2026-10-26T11:00:00Z')

let seq = 0
function post(over: Partial<BriefPost> = {}): BriefPost {
  seq++
  return {
    postId: `00000000-0000-0000-0000-${String(seq).padStart(12, '0')}`,
    url: `https://instagram.com/p/${seq}`,
    format: 'reel',
    caption: `legenda ${seq}`,
    postedAt: new Date('2026-09-01T12:00:00Z'),
    durationSeconds: 20,
    metricValue: 1000,
    outlierScore: 1,
    outlierTier: 'average',
    model: 'm1',
    hookStructure: 'Pergunta',
    visualFormat: null,
    contentStructure: null,
    topic: 'agentes',
    spokenHook: `hook falado ${seq}`,
    textHook: null,
    hookFramework: null,
    ...over,
  }
}

/** 6 "Choque" (4 acertos, mediana 2,4×) e 2 "Lista" (amostra pequena); mediana das views 1.239,5. */
function samplePosts(): BriefPost[] {
  const choque = [3, 2.5, 2.4, 2.4, 1, 0.5].map((o, i) => post({ outlierScore: o, hookStructure: "Choque", metricValue: i < 4 ? 1239 : 1240 }))
  choque[2] = { ...choque[2]!, outlierScore: 2.3 }
  choque[3] = { ...choque[3]!, outlierScore: 2.5 }
  const lista = [0.8, 0.7].map((o) => post({ outlierScore: o, hookStructure: "Lista", metricValue: 1240 }))
  return [...choque, ...lista]
}

const DRAFT: WeeklyBriefDraft = {
  hooks: 'Choque abre melhor',
  visual_format: 'Selfie vertical',
  duration: '16–30 s',
  topics: 'agentes',
  avoid: 'listas longas',
  hook_templates: [{ template: 'Vou te ensinar a [X] em 30 segundos', ref: 'p1' }],
  recommendations: [{ text: 'Mais choque', refs: ['p1', 'p2'] }],
  caveat: null,
}

function agg(posts = samplePosts(), maturingCount = 0): BriefAggregates {
  return aggregateBrief({ posts, maturingCount })
}

describe('renderBrief', () => {
  it('Instagram: cabeçalho, bloco do topo, modelos, recomendações e evidência', () => {
    const a = agg()
    const md = renderBrief('instagram', a, DRAFT, NOW)
    expect(md.startsWith('## Brief para roteiro — Instagram\n')).toBe(true)
    expect(md).toContain('_Automático, segunda 26/10/2026 · 8 posts de 90 dias · mediana 1.240 views · 4 acertos (≥2×)_')
    expect(md).toContain('- **Hooks que mais rendem:** Choque abre melhor')
    expect(md).toContain('- **Evitar:** listas longas')
    const best = a.refs[0]!.post
    expect(md).toContain(`- "Vou te ensinar a [X] em 30 segundos" ← "${best.spokenHook}" (3,0×, ${best.url})`)
    expect(md).toMatch(/1\. Mais choque \(posts: 3,0× \S+; 2,5× \S+\)/)
    expect(md).toContain('| Estrutura do hook | Choque | 6 | 2,4× | 4 de 6 |')
    expect(md).toContain('| Estrutura do hook | Lista | 2 ⚠ |')
    expect(md).toContain('_⚠ = menos de 3 posts: não é padrão._')
    expect(md).not.toContain('de fora')
  })

  it('LinkedIn fala em engajamento, nunca em views', () => {
    const md = renderBrief('linkedin', agg(), DRAFT, NOW)
    expect(md).toContain('## Brief para roteiro — LinkedIn')
    expect(md).toContain('mediana 1.240 de engajamento')
    expect(md).not.toContain('views')
  })

  it('posts recentes de fora aparecem no cabeçalho; caveat vai no rodapé', () => {
    const md = renderBrief('instagram', agg(samplePosts(), 4), { ...DRAFT, caveat: 'Amostra curta.' }, NOW)
    expect(md).toContain('8 posts de 90 dias (4 de fora, com menos de 14 dias)')
    expect(md).toContain('_⚠ = menos de 3 posts: não é padrão._ Amostra curta.')
  })

  it('sem modelos nem recomendações válidos, as seções dizem isso', () => {
    const a = agg()
    const md = renderBrief('instagram', a, cleanDraft({ ...DRAFT, hook_templates: [{ template: 't', ref: 'p99' }], recommendations: [{ text: 'r', refs: ['p99'] }] }, a.refs), NOW)
    expect(md).toContain('- (nenhum modelo com post de apoio)')
    expect(md).toContain('1. (nenhuma recomendação com post de apoio)')
  })

  it('não passa de 20 000 caracteres: corta a evidência, nunca o topo', () => {
    const a = agg()
    a.dimensions.topic = Array.from({ length: 200 }, (_, i) => ({ ...a.dimensions.hook_structure[0]!, key: `${i} ${'t'.repeat(150)}` }))
    const md = renderBrief('instagram', a, DRAFT, NOW)
    expect(md.length).toBeLessThanOrEqual(20_000)
    expect(md).toContain('### Modelos de hook')
    expect(md).toContain('### Recomendações')
    expect(md).toContain('| Dimensão | Grupo | Posts | Mediana | ≥2× |')
  })
})

describe('renderBrief: texto que vem de fora não quebra o markdown', () => {
  it('legenda com quebra de linha e | vira uma linha só; chave de grupo com | é escapada', () => {
    const posts = samplePosts().map((p, i) =>
      i === 0 ? { ...p, outlierScore: 9, spokenHook: null, caption: '# Linha 1\nLinha 2 | x', topic: 'a|b' } : p,
    )
    const a = agg(posts)
    const md = renderBrief('linkedin', a, { ...DRAFT, hooks: 'um\n\ndois' }, NOW)
    expect(md).toContain('← "# Linha 1 Linha 2 \\| x"')
    expect(md).toContain('- **Hooks que mais rendem:** um dois')
    expect(md).toContain('| Tema | a\\|b |')
    expect(md).not.toMatch(/^# Linha/m)
  })
})

describe('cleanDraft', () => {
  it('tira refs inventados, derruba modelo sem ref e corta em 5 e 3', () => {
    const a = agg()
    const d = cleanDraft(
      {
        ...DRAFT,
        hook_templates: [...Array.from({ length: 7 }, (_, i) => ({ template: `m${i}`, ref: 'p1' })), { template: 'x', ref: 'p99' }],
        recommendations: [
          { text: 'a', refs: ['p1', 'p99'] },
          { text: 'b', refs: ['p2'] },
          { text: 'c', refs: ['p3'] },
          { text: 'd', refs: ['p4'] },
        ],
      },
      a.refs,
    )
    expect(d.hook_templates).toHaveLength(5)
    expect(d.hook_templates.every((t) => t.ref === 'p1')).toBe(true)
    expect(d.recommendations).toHaveLength(3)
    expect(d.recommendations[0]!.refs).toEqual(['p1'])
  })
})

describe('briefDraftText e draftBrief', () => {
  const business = { whatYouDo: 'Ensino IA', audience: null, pains: [], desires: [], pillars: [], goals: [], neverDo: [] }

  it('texto tem rede, negócio, dimensões e posts por ref', () => {
    const text = briefDraftText('instagram', business, agg())
    expect(text).toContain('Rede: Instagram (métrica: views)')
    expect(text).toContain('O que faz: Ensino IA')
    expect(text).toContain('Dimensão hook_structure:')
    expect(text).toContain('"ref":"p1"')
    expect(briefDraftText('linkedin', null, agg())).toContain('engajamento')
  })

  it('manda o prompt e o texto ao Gemini e limpa a resposta', async () => {
    let seen: { system?: string; text: string } | undefined
    const ai = fakeAI({
      structured: (async (a: { system?: string; text: string }) => {
        seen = a
        return { ...DRAFT, recommendations: [{ text: 'r', refs: ['p99', 'p1'] }] }
      }) as never,
    })
    const a = agg()
    const d = await draftBrief(ai, { platform: 'instagram', business, aggregates: a })
    expect(seen!.system).toContain('p1')
    expect(seen!.text).toBe(briefDraftText('instagram', business, a))
    expect(d.recommendations[0]!.refs).toEqual(['p1'])
  })
})
