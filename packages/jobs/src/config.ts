// Parâmetros da coleta (spec §6: "os números ficam em configuração").

export const INGEST_POST_LIMIT = 50
export const SYNC_WINDOW_DAYS = 30
export const DAILY_SYNC_CRON = '0 4 * * *'
/** Pesquisa do dia de todas as companies com contexto. */
export const DAILY_RESEARCH_CRON = '0 4 * * *'
/** Perfis (seguidores) de todas as contas ativas, junto do sync de posts e da pesquisa das 4h. */
export const DAILY_PROFILES_CRON = '0 4 * * *'
export const CRON_TZ = 'America/Sao_Paulo'
export const ANALYZE_CONCURRENCY = 3
/** Retries por job além da primeira tentativa: 3 tentativas no total (spec: "tenta até 3 vezes"). */
export const JOB_RETRY_LIMIT = 2
/** Espera antes do 1º retry, em segundos; dobra a cada tentativa (`retryBackoff`) até `RETRY_DELAY_MAX_SECONDS`. */
export const RETRY_DELAY_SECONDS = 60
export const RETRY_DELAY_MAX_SECONDS = 15 * 60
/**
 * Tempo máximo `active` das filas que chamam o Apify (ingest_account,
 * sync_account, sync_profile, analyze_url, research_day). O run do actor tem timeout
 * `APIFY_ACTOR_TIMEOUT_SECS` (25 min), abaixo disso. A ingestão faz dois
 * runs em sequência (perfil e posts): só os dois no limite estourariam a fila.
 * O sync de posts e o de perfil fazem um run cada.
 */
export const APIFY_QUEUE_EXPIRE_SECONDS = 30 * 60
/** Tempo máximo `active` de `analyze_post` (download + Gemini). */
export const ANALYZE_EXPIRE_SECONDS = 15 * 60
/** Heartbeat de `analyze_post`: worker que morreu é detectado em 1 min, sem esperar a expiração. */
export const ANALYZE_HEARTBEAT_SECONDS = 60
export { APIFY_ACTOR_TIMEOUT_SECS, GEMINI_INLINE_MAX_REQUEST_BYTES } from '@repo/integrations'
/** Download de mídia: tempo máximo (conexão + corpo); estourar é transitório (retry). */
export const DOWNLOAD_TIMEOUT_MS = 120_000
/**
 * Download de mídia: tamanho máximo padrão; acima disso é falha definitiva
 * (`DownloadError(413)`). Em produção vem de `DOWNLOAD_MAX_BYTES` no env da api
 * (`JobDeps.downloadMaxBytes`).
 */
export const DOWNLOAD_MAX_BYTES = 200 * 1024 * 1024

// Pesquisa do dia
export const RESEARCH_TWEETS_PER_QUERY = 30
export const RESEARCH_REDDIT_PER_SUBREDDIT = 15
export const RESEARCH_GITHUB_LANGUAGES = ['', 'python', 'typescript']
/** Ideias dos N dias anteriores (dia de São Paulo) entram no prompt para não repetir. */
export const RESEARCH_DEDUP_DAYS = 2
/** Corte por engajamento antes da avaliação. */
export const RESEARCH_MAX_ITEMS = { x: 120, reddit: 90, web: 20, github: 35 }
/** Teto do plano do Gemini (ele às vezes passa do pedido). */
export const RESEARCH_PLAN_MAX = { xQueries: 14, webQueries: 3, subreddits: 6 }
/** Ideias por pesquisa e tamanho do texto de cada item enviado à avaliação. */
export const RESEARCH_MAX_IDEAS = 10
export const RESEARCH_EVAL_BODY_MAX = 600

// A — ciclo de aprendizado: brief semanal
/** Segunda 5h (`CRON_TZ`), depois do `daily_sync` das 4h. */
export const WEEKLY_BRIEF_CRON = '0 5 * * 1'
/** Janela de posts do brief; vira o `period_days` gravado. */
export const BRIEF_WINDOW_DAYS = 90
/** Posts mais novos que isso ficam de fora (métrica ainda subindo). Mesmo valor de `RESULT_MATURE_DAYS` em `packages/core/src/actions/pipeline-results.ts`. */
export const BRIEF_MATURE_DAYS = 14
/** Posts maduros com outlier e análise vigente, por rede, para haver brief. */
export const BRIEF_MIN_POSTS = 8
/** Limiar do acerto (outlier ≥ 2×). */
export const BRIEF_HIT = 2
/** Brief manual mais novo que isso não é substituído pelo automático. */
export const BRIEF_MANUAL_GRACE_DAYS = 7
/** Posts do topo e do fundo mandados ao Gemini. */
export const BRIEF_TOP_POSTS = 5
/** Grupos de tema no brief (os de mais posts). */
export const BRIEF_TOPICS_MAX = 8
/** Tempo máximo `active` de `weekly_brief_company`. */
export const BRIEF_EXPIRE_SECONDS = 600

// B — configurar uma vez: guia de voz automático (spec 2026-10-23-b-configurar-uma-vez-design.md)
/** Posts com texto, por rede, para a rede entrar no guia (e no total, para gerar o primeiro). */
export const VOICE_GUIDE_MIN_POSTS = 5
export const VOICE_GUIDE_POSTS_PER_PLATFORM = 30
/** Posts novos desde a última geração que disparam outra. */
export const VOICE_GUIDE_NEW_POSTS = 10
/** Guia velho + ≥1 post novo → gera de novo. */
export const VOICE_GUIDE_MAX_AGE_DAYS = 30
/** Espera as outras análises da mesma coleta antes de gerar. */
export const VOICE_GUIDE_DEBOUNCE_S = 900
export const VOICE_GUIDE_MAX_CHARS = 4000
// D — conexão oficial e publicação
/** A cada 5 min: enfileira os cards agendados vencidos. */
export const PUBLISH_DUE_CRON = '*/5 * * * *'
/** Renova tokens, marca vencidos e recifra na rotação. */
export const REFRESH_CONNECTIONS_CRON = '0 3 * * *'
/** Apaga do Storage a lixeira da mídia e os uploads `pending` abandonados. */
export const CARD_MEDIA_CLEANUP_CRON = '30 3 * * *'
/** Card agendado com mais de 6 h de atraso (servidor fora do ar) falha com `missed_schedule`. */
export const PUBLISH_MISSED_AFTER_HOURS = 6
export const PUBLISH_POLL_INTERVAL_SECONDS = 30
export const PUBLISH_POLL_MAX_SECONDS = 600
export const PUBLISH_LEASE_SECONDS = 300
export const PUBLISH_RETRY_LIMIT = 3
export const PUBLISH_EXPIRE_SECONDS = 1800
export const PUBLISH_HEARTBEAT_SECONDS = 60
/** Teto desenhado do Instagram (a doc diz 50 no carrossel e 100 no geral). */
export const IG_PUBLISH_LIMIT_PER_24H = 50
export const IG_REFRESH_BEFORE_DAYS = 15
export const EXPIRING_SOON_DAYS = 7
/** LinkedIn: o post publicado aparece no Apify algum tempo depois; o sync da conta própria vem 20 min depois. */
export const LINKEDIN_SYNC_AFTER_PUBLISH_SECONDS = 1200
/** Cards agendados por rodada do `publish_due`. */
export const PUBLISH_DUE_BATCH = 50
// C2 — métricas oficiais do Instagram (spec 2026-10-23-c-metricas-de-evolucao-design.md, seção C2)
/** Junto do `daily_sync`, `daily_profiles` e `daily_research` das 4h. */
export const OFFICIAL_INSIGHTS_CRON = '0 4 * * *'
/** Mesma janela do sync do Apify (30 dias, decisão do Gabriel). */
export const OFFICIAL_WINDOW_DAYS = SYNC_WINDOW_DAYS
/** Mídias por leitura do `listRecentMedia` (sem paginação); veio cheio com a última ainda na janela → aviso no log. */
export const OFFICIAL_MEDIA_LIMIT = 50
/** Uso da cota (headers) a partir do qual a conta para por hoje. */
export const OFFICIAL_USAGE_STOP_PCT = 90
/** Oficial gravado há menos que isto: o sync do Apify não sobrescreve as métricas do post. */
export const OFFICIAL_PREFERRED_HOURS = 72
export const OFFICIAL_INSIGHTS_EXPIRE_SECONDS = 15 * 60
export const OFFICIAL_INSIGHTS_CONCURRENCY = 2

// E — comentários e carrossel
/** Leitura diária dos comentários (3h, uma hora antes da pesquisa do dia). */
export const DAILY_COMMENTS_CRON = '0 3 * * *'
/** Só os comentários dos posts publicados nestes dias. */
export const COMMENTS_WINDOW_DAYS = 30
/** Mídias pedidas ao `listRecentMedia` (filtradas pela janela). */
export const COMMENTS_RECENT_MEDIA_LIMIT = 100
/** Comentários por chamada de agrupamento ao Gemini. */
export const COMMENTS_CLUSTER_BATCH = 300
/** Comentário cru é apagado depois disto; as perguntas ficam. */
export const COMMENTS_RETENTION_DAYS = 90
export const COMMENTS_SCOPE = 'instagram_business_manage_comments'
/** Teto de um `render_carousel` (8 slides levam ~2–4 s). */
export const RENDER_EXPIRE_SECONDS = 300

// I — coletas: itens brutos de cada coleta de posts (`job_item`).
/** Limpeza dos itens às 3h45 (depois da `card_media_cleanup` das 3h30). */
export const JOB_ITEM_CLEANUP_CRON = '45 3 * * *'
/** Os itens ficam 30 dias. */
export const JOB_ITEM_RETENTION_DAYS = 30
/** Bruto acima disto (JSON serializado) vira `{ truncated: true, bytes }`. */
export const JOB_ITEM_RAW_MAX_BYTES = 256 * 1024

// I — carrossel: fotos cujo envio não foi concluído (`carousel_photo.ready = false`).
/** Limpeza às 3h50 (depois da `job_item_cleanup` das 3h45). */
export const CAROUSEL_PHOTO_CLEANUP_CRON = '50 3 * * *'
/** A URL de upload vence em 2 h; com 24 h nenhum reenvio tardio sobra no bucket. */
export const CAROUSEL_PHOTO_PENDING_HOURS = 24

// Base de conhecimento (collect_knowledge)
/** Teto do arquivo (o mesmo do bucket `knowledge-files`). */
export const KNOWLEDGE_MAX_BYTES = 50 * 1024 * 1024
/** Texto guardado por item; acima disso corta e marca `content_truncated`. */
export const KNOWLEDGE_CONTENT_MAX_CHARS = 1_000_000
/** Resumo gerado quando o documento não tem um. */
export const KNOWLEDGE_ABSTRACT_MAX_CHARS = 1500
/** PDF com menos texto que isso é escaneado (`no_text`). */
export const KNOWLEDGE_MIN_TEXT_CHARS = 200
/** Quanto da página vai para o Gemini. */
export const KNOWLEDGE_HTML_PROMPT_CHARS = 30_000
/** Upload sem conclusão some depois disso. */
export const KNOWLEDGE_UPLOAD_PENDING_HOURS = 24
/** Download + Gemini de um PDF grande. */
export const KNOWLEDGE_EXPIRE_SECONDS = 10 * 60

// Canva com imagens (canvas_image)
/** Lado maior da imagem guardada (2× a página de 1080). */
export const CANVAS_IMAGE_MAX_SIDE = 2160
/** Lado maior na segunda tentativa, quando o JPEG passa do teto. */
export const CANVAS_IMAGE_FALLBACK_SIDE = 1600
/** Teto do JPEG guardado. */
export const CANVAS_IMAGE_JPEG_MAX_BYTES = 5 * 1024 * 1024
/** Teto do PNG guardado (o do bucket `carousel-photos`). */
export const CANVAS_IMAGE_PNG_MAX_BYTES = 10 * 1024 * 1024
/**
 * Teto de pixels da imagem de entrada (lido do cabeçalho, antes de decodificar): um PNG liso de 15 MB pode
 * ter 16000×16000 e virar ~1 GB em memória. 40 M pixels ≈ 160 MB RGBA no pior caso. Acima → `too_large`.
 */
export const CANVAS_IMAGE_MAX_PIXELS = 40_000_000
/** Download (ou geração) + sharp + Storage. */
export const CANVAS_IMAGE_EXPIRE_SECONDS = 5 * 60
/** Um por vez: a decodificação pode chegar a ~160 MB e o container de 1,5 GB divide com a api e os outros workers. */
export const CANVAS_IMAGE_CONCURRENCY = 1
