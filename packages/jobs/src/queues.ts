/** Filas do pg-boss: nome = chave. Fonte única para `QueueName` e para o registro dos workers. */
export const QUEUES = {
  ingest_account: 'ingest_account',
  sync_account: 'sync_account',
  analyze_url: 'analyze_url',
  analyze_post: 'analyze_post',
  analyze_post_failed: 'analyze_post_failed',
  job_failed: 'job_failed',
  research_day: 'research_day',
  reanalyze_post: 'reanalyze_post',
  sync_profile: 'sync_profile',
  daily_sync: 'daily_sync',
  daily_research: 'daily_research',
  daily_profiles: 'daily_profiles',
  embed_hooks: 'embed_hooks',
  // A — ciclo de aprendizado
  weekly_brief: 'weekly_brief',
  weekly_brief_company: 'weekly_brief_company',
  // B — configurar uma vez
  voice_guide: 'voice_guide',
  // D — conexão oficial e publicação
  publish_card: 'publish_card',
  publish_due: 'publish_due',
  refresh_connections: 'refresh_connections',
  card_media_cleanup: 'card_media_cleanup',
  // C2 — métricas oficiais do Instagram
  daily_official_insights: 'daily_official_insights',
  official_insights: 'official_insights',
  // E — comentários e carrossel
  collect_comments: 'collect_comments',
  daily_comments: 'daily_comments',
  render_carousel: 'render_carousel',
  // I — coletas
  job_item_cleanup: 'job_item_cleanup',
  carousel_photo_cleanup: 'carousel_photo_cleanup',
  // LinkedIn só com o botão
  match_linkedin_profile: 'match_linkedin_profile',
  // Base de conhecimento
  collect_knowledge: 'collect_knowledge',
  // Canva com imagens
  canvas_image: 'canvas_image',
} as const

export type QueueName = keyof typeof QUEUES
