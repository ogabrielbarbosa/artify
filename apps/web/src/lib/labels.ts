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
/** `post_with_score.outlier_tier` é texto na view; nulo (sem base) é a chave `none`. */
export type OutlierTier = 'viral' | 'hit' | 'above_average' | 'average' | 'below_average'
/** `job.kind` é texto com check constraint (packages/db `jobKinds`). */
export type JobKind = 'ingest_account' | 'sync_account' | 'analyze_url' | 'sync_reddit' | 'reanalyze_post'

export const LABELS = {
  accountKind: { own: 'Minha conta', rival: 'Rival', reference: 'Referência' },
  accountStatus: { active: 'Ativa', not_found: 'Não encontrada', paused: 'Pausada' },
  postFormat: { reel: 'Reel', carousel: 'Carrossel', image: 'Imagem' },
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
  cardFormat: { reel: 'Reel', carousel: 'Carrossel' },
  cardSource: { own: 'Meu post', rival: 'Rival', reference: 'Referência', reddit: 'Reddit', free: 'Livre' },
  jobStatus: { queued: 'Na fila', running: 'Em andamento', succeeded: 'Concluído', failed: 'Falhou' },
  jobKind: {
    ingest_account: 'Coleta inicial',
    sync_account: 'Atualização',
    analyze_url: 'Análise de link',
    sync_reddit: 'Reddit',
    reanalyze_post: 'Reanálise',
  },
} as const satisfies {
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
 * Texto do `job.error` (códigos dos workers: `not_found`, `account_deleted`, `retries_exhausted: …`).
 * `short` é a versão da linha de conta ("Conta privada"); a tabela do histórico usa a longa.
 */
export function jobErrorLabel(kind: JobKind, error: string | null, short = false): string | null {
  if (!error) return null
  if (error === 'not_found') {
    if (kind === 'analyze_url' || kind === 'reanalyze_post') return 'Post não encontrado'
    return short ? 'Conta privada' : 'Conta privada ou inexistente'
  }
  if (error === 'account_deleted') return 'Conta removida'
  return short ? 'Erro na coleta' : 'A coleta falhou depois de várias tentativas'
}
