import { clientLabel } from '@repo/core/mcp-prompts'
import type { Database } from './database.types'

/** Rótulos da interface: exatamente a tabela "Rótulos" do mapa de telas (§0). Nenhum enum cru vai para a tela. */

type Enums = Database['public']['Enums']
export type AccountKind = Enums['account_kind']
export type AccountStatus = Enums['account_status']
export type PostFormat = Enums['post_format']
export type AnalysisStatus = Enums['analysis_status']
export type CardStatus = Enums['card_status']
export type CardFormat = Enums['card_format']
export type CardSource = Enums['card_source']
export type JobStatus = Enums['job_status']
export type Origin = Enums['origin']
export type PlatformName = Enums['platform']
export type ResearchSource = Enums['research_source']
/** `research_idea.decision` é texto com check (`make|maybe`). */
export type ResearchDecision = 'make' | 'maybe'
/** `post_with_score.score_metric`: o que o score do outlier mede em cada rede. */
export type ScoreMetricName = 'views' | 'engagement'
/** `post_with_score.outlier_tier` é texto na view; nulo (sem base) é a chave `none`. */
export type OutlierTier = 'viral' | 'hit' | 'above_average' | 'average' | 'below_average'
/** `job.kind` é texto com check constraint (packages/db `jobKinds`). */
export type JobKind =
  | 'ingest_account'
  | 'sync_account'
  | 'analyze_url'
  | 'sync_reddit'
  | 'reanalyze_post'
  | 'sync_profile'
  | 'research_day'
  | 'voice_guide'
  | 'publish_card'
  | 'collect_comments'
  | 'render_carousel'
  | 'collect_knowledge'

export const LABELS = {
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
} as const satisfies {
  platform: Record<PlatformName, string>
  scoreMetric: Record<ScoreMetricName, string>
  accountKind: Record<AccountKind, string>
  accountStatus: Record<AccountStatus, string>
  postFormat: Record<PostFormat, string>
  analysisStatus: Record<AnalysisStatus, string>
  outlierTier: Record<OutlierTier | 'none', string>
  cardStatus: Record<CardStatus, string>
  cardFormat: Record<CardFormat, string>
  cardSource: Record<CardSource, string>
  jobStatus: Record<JobStatus, string>
  jobKind: Record<JobKind, string>
  researchSource: Record<ResearchSource, string>
  researchDecision: Record<ResearchDecision, string>
}

/**
 * Arquétipos da pesquisa do dia (1–8). Mesmos nomes do `ARCHETYPE_NAMES` do `core` e do MCP;
 * cópia aqui porque o web não importa a raiz do `core`.
 */
export const ARCHETYPE_LABELS: Record<number, string> = {
  1: 'Alguém construiu X',
  2: 'Empresa lançou X',
  3: 'Ferramenta gratuita',
  4: 'Correção contrária',
  5: 'X vs Y',
  6: 'Nova capacidade',
  7: 'Choque da indústria',
  8: 'Automação divertida',
}

/**
 * `job.error` de uma pesquisa do dia que falhou (`no_context`, `retries_exhausted: all_sources_failed`,
 * `retries_exhausted: <erro do Gemini>`) em texto para a pessoa.
 */
export function researchErrorLabel(error: string | null): string {
  if (error === 'no_context') return 'Falta contexto para pesquisar: preencha o nicho em Configurações.'
  if (error === 'collection_paused') return 'As coletas estão pausadas.'
  if (error?.includes('all_sources_failed')) return 'Nenhuma fonte respondeu. Tente de novo em alguns minutos.'
  return 'A pesquisa falhou depois de várias tentativas. Tente de novo em alguns minutos.'
}

/**
 * Formatos de card por rede (o `core` tem o mesmo `CARD_FORMATS` e o banco, o mesmo check). Cópia
 * aqui porque o web não importa a raiz do `core` (traz o banco junto); o teste confere a igualdade.
 */
export const CARD_FORMATS: Record<PlatformName, readonly CardFormat[]> = {
  instagram: ['reel', 'carousel'],
  linkedin: ['text', 'image', 'document', 'video'],
}

/** Quem criou: web → 'Você'; mcp → nome do cliente ('ChatGPT', 'Claude'); automation → 'Automático'; api → 'API'. */
export function originLabel(origin: Origin, originDetail: string | null): string {
  switch (origin) {
    case 'web':
      return 'Você'
    case 'mcp':
      return originDetail?.trim() || 'Assistente'
    case 'automation':
      return 'Automático'
    case 'api':
      return 'API'
  }
}

/**
 * Nome do assistente a partir do `client_name` do cliente OAuth — o mesmo
 * `clientLabel` do `origin_detail` no MCP; sem nome → 'Assistente'.
 */
export function assistantLabel(clientName: string | null): string {
  return clientLabel(clientName, 'Assistente')
}

/**
 * Texto do `job.error` (códigos dos workers: `not_found`, `account_deleted`, `retries_exhausted: …`).
 * `short` é a versão da linha de conta ("Conta privada"); a tabela do histórico usa a longa.
 */
export function jobErrorLabel(kind: JobKind, error: string | null, short = false): string | null {
  if (!error) return null
  if (error === 'not_found') {
    if (kind === 'analyze_url' || kind === 'reanalyze_post') return 'Post não encontrado'
    return short ? 'Conta privada' : 'Conta privada ou inexistente'
  }
  if (error === 'collection_paused') return 'Coletas pausadas'
  if (error === 'account_deleted') return 'Conta removida'
  if (error === 'not_enough_posts') return 'Ainda não há posts seus com texto suficiente.'
  return short ? 'Erro na coleta' : 'A coleta falhou depois de várias tentativas'
}

/**
 * `post.analysis_error` (códigos dos workers: `no_media`, `download_failed: HTTP 403`, `not_found`,
 * `retries_exhausted: …`) em texto para a pessoa.
 */
export function analysisErrorLabel(error: string | null): string {
  if (!error) return 'A análise falhou.'
  if (error === 'no_media') return 'O Instagram não entregou a mídia deste post.'
  if (error === 'not_found') return 'Post não encontrado no Instagram.'
  if (error === 'download_failed: HTTP 413') return 'O vídeo passou do tamanho máximo para análise.'
  if (error.startsWith('download_failed')) return 'Não deu para baixar a mídia (o link expirou ou o post foi apagado).'
  if (error.startsWith('retries_exhausted')) return 'A análise falhou depois de várias tentativas.'
  return 'A análise falhou.'
}

/**
 * Valores de lista fechada que a análise (Gemini) devolve em inglês (prompts em packages/jobs).
 * Valor fora da lista aparece como veio.
 */
const ANALYSIS_VALUES = {
  slideRole: {
    hook: 'Gancho',
    context: 'Contexto',
    body: 'Valor',
    rehook: 'Novo gancho',
    proof: 'Prova',
    cta: 'CTA',
  },
  hookStructure: {
    'Secret Reveal': 'Revelação de segredo',
    Educational: 'Educativo',
    Contrarian: 'Contraintuitivo',
    Question: 'Pergunta',
    'Raw Shock': 'Choque',
    Experimentation: 'Experimento',
    Comparison: 'Comparação',
  },
  visualFormat: {
    'Talking Head': 'Falando para a câmera',
    'Screen Recording': 'Gravação de tela',
    'Split Screen': 'Tela dividida',
    'B-Roll': 'B-roll',
    'Text Only': 'Só texto',
    'Mixed/Overlay': 'Misto com sobreposição',
    'Product Demo': 'Demonstração de produto',
  },
  contentStructure: {
    Listicle: 'Lista',
    'Step-by-Step': 'Passo a passo',
    Story: 'História',
    Demonstration: 'Demonstração',
    'Problem/Solution': 'Problema e solução',
    Rant: 'Desabafo',
  },
} as const satisfies Record<string, Record<string, string>>

export function analysisValueLabel(kind: keyof typeof ANALYSIS_VALUES, value: string): string {
  const labels: Record<string, string> = ANALYSIS_VALUES[kind]
  return labels[value] ?? value
}

/**
 * `admin_access_log.action` guarda "<MÉTODO> <caminho>" de cada chamada feita na company alheia.
 * A entrada vira "Entrou como admin"; escritas viram "Alterou dados" e leituras "Consultou dados".
 */
export function adminActionLabel(action: string): string {
  if (action === 'POST /v1/admin/enter') return 'Entrou como admin'
  const method = action.split(' ')[0]
  return method === 'GET' || method === 'HEAD' ? 'Consultou dados' : 'Alterou dados'
}

/** Custos (Admin): tipo de conteúdo de `admin_usage_breakdown`. Categoria nova sem rótulo cai em "Outros". */
export const USAGE_CATEGORY_LABELS: Record<string, string> = {
  post_video: 'Reel / vídeo analisado',
  post_slides: 'Carrossel / imagem analisado',
  post_text: 'Post de texto analisado',
  account_collect: 'Coleta de conta',
  research: 'Pesquisa do dia',
  analyze_url: 'Post avulso (link)',
  voice_guide: 'Guia de voz',
  weekly_brief: 'Brief semanal',
  comments: 'Leitura de comentários',
  linkedin_match: 'Busca de perfil do LinkedIn',
  hook_library: 'Biblioteca de hooks',
  canvas_image: 'Imagem do Canva',
  other: 'Outros',
}
