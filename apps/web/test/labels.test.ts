import { describe, expect, it } from 'vitest'
import { clientLabel } from '@repo/core/mcp-prompts'
import { ARCHETYPE_NAMES } from '@repo/core'
import { ARCHETYPE_LABELS, assistantLabel, LABELS, originLabel, researchErrorLabel } from '../src/lib/labels'

describe('LABELS', () => {
  it('é exatamente a tabela do mapa de telas', () => {
    expect(LABELS).toEqual({
      platform: { instagram: 'Instagram', linkedin: 'LinkedIn' },
      scoreMetric: { views: 'Views', engagement: 'Engajamento' },
      accountKind: { own: 'Minha conta', rival: 'Inspiração', reference: 'Inspiração' },
      accountStatus: { active: 'Ativa', not_found: 'Não encontrada', paused: 'Pausada' },
      postFormat: {
        reel: 'Reel',
        carousel: 'Carrossel',
        image: 'Imagem',
        text: 'Texto',
        document: 'Documento',
        video: 'Vídeo',
      },
      analysisStatus: { pending: 'Analisando', done: 'Analisado', failed: 'Falhou' },
      outlierTier: {
        viral: 'Viral',
        hit: 'Hit',
        above_average: 'Acima da média',
        average: 'Na média',
        below_average: 'Abaixo da média',
        none: 'Sem base',
      },
      cardStatus: { idea: 'Ideia', script: 'Roteiro', ready: 'Pronto para gravar', published: 'Publicado' },
      cardFormat: {
        reel: 'Reel',
        carousel: 'Carrossel',
        text: 'Texto',
        image: 'Imagem',
        document: 'Documento',
        video: 'Vídeo',
      },
      cardSource: { own: 'Meu post', rival: 'Inspiração', reference: 'Inspiração', reddit: 'Reddit', free: 'Livre', research: 'Pesquisa do dia' },
      jobStatus: { queued: 'Na fila', running: 'Em andamento', succeeded: 'Concluído', failed: 'Falhou', canceled: 'Cancelada' },
      jobKind: {
        ingest_account: 'Coleta inicial',
        sync_account: 'Atualização',
        analyze_url: 'Análise de link',
        sync_reddit: 'Reddit',
        reanalyze_post: 'Reanálise',
        sync_profile: 'Atualização do perfil',
        research_day: 'Pesquisa do dia',
        voice_guide: 'Guia de voz',
        publish_card: 'Publicação',
        collect_comments: 'Comentários',
        render_carousel: 'Imagens do carrossel',
        collect_knowledge: 'Base de conhecimento',
      },
      researchSource: { x: 'X', reddit: 'Reddit', github: 'GitHub', web: 'Notícias' },
      researchDecision: { make: 'Fazer', maybe: 'Talvez' },
    })
  })

  it('outlier acima da média', () => {
    expect(LABELS.outlierTier.above_average).toBe('Acima da média')
  })
})

describe('originLabel', () => {
  it('web, mcp, automation e api', () => {
    expect(originLabel('web', null)).toBe('Você')
    expect(originLabel('mcp', 'ChatGPT')).toBe('ChatGPT')
    expect(originLabel('mcp', null)).toBe('Assistente')
    expect(originLabel('automation', null)).toBe('Automático')
    expect(originLabel('api', 'x')).toBe('API')
  })
})

describe('assistantLabel', () => {
  it('usa o clientLabel do core (o mesmo do origin_detail no MCP); sem nome → Assistente', () => {
    for (const name of ['openai-mcp', 'ChatGPT Developer Mode', 'claude-ai', 'Cursor']) {
      expect(assistantLabel(name)).toBe(clientLabel(name, 'x'))
    }
    expect(assistantLabel('openai-mcp')).toBe('ChatGPT')
    expect(assistantLabel('claude-ai')).toBe('Claude')
    expect(assistantLabel('  ')).toBe('Assistente')
    expect(assistantLabel(null)).toBe('Assistente')
  })
})

describe('pesquisa do dia', () => {
  it('arquétipos com os mesmos nomes do core (e do MCP)', () => {
    expect(ARCHETYPE_LABELS).toEqual(ARCHETYPE_NAMES)
  })

  it('erro do job em texto', () => {
    expect(researchErrorLabel('retries_exhausted: all_sources_failed')).toBe('Nenhuma fonte respondeu. Tente de novo em alguns minutos.')
    expect(researchErrorLabel('no_context')).toMatch(/nicho em Configurações/)
    expect(researchErrorLabel('retries_exhausted: 503')).toMatch(/várias tentativas/)
  })
})
