import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  vector,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core'
import { company, profile } from './tenancy.js'

// Espelho de supabase/migrations/20261012000002_domain.sql (a migration é a fonte da verdade).
// As FKs compostas anuláveis são `on delete set null (x_id)` no banco; o Drizzle
// não expressa a lista de colunas e descreve só `set null`.

export const platform = pgEnum('platform', ['instagram', 'linkedin'])
export const creatorKind = pgEnum('creator_kind', ['own', 'rival'])
export const accountKind = pgEnum('account_kind', ['own', 'rival', 'reference'])
export const accountStatus = pgEnum('account_status', ['active', 'not_found', 'paused'])
export const postFormat = pgEnum('post_format', ['reel', 'carousel', 'image', 'text', 'document', 'video'])
export const cardStatus = pgEnum('card_status', ['idea', 'script', 'ready', 'published'])
export const cardFormat = pgEnum('card_format', ['reel', 'carousel', 'text', 'image', 'document', 'video'])
export const cardSource = pgEnum('card_source', ['own', 'rival', 'reference', 'reddit', 'free', 'research'])
// I — coletas: `canceled` (20261026000700_job_canceled.sql)
export const jobStatus = pgEnum('job_status', ['queued', 'running', 'succeeded', 'failed', 'canceled'])
export const analysisStatus = pgEnum('analysis_status', ['pending', 'done', 'failed'])
export const origin = pgEnum('origin', ['web', 'mcp', 'automation', 'api'])
// D — publicação (20261024000402_publicacao.sql)
export const cardPublishStatus = pgEnum('card_publish_status', ['none', 'scheduled', 'publishing', 'published', 'failed'])

// Lista única de kinds (roadmap da releitura do Noe, item 7): a mesma em toda migration que recria job_kind_check.
export const jobKinds = [
  'ingest_account',
  'sync_account',
  'analyze_url',
  'sync_reddit',
  'reanalyze_post',
  'sync_profile',
  'research_day',
  'voice_guide',
  'publish_card',
  'collect_comments',
  'render_carousel',
  'collect_knowledge',
  'canvas_image',
] as const

const tz = { withTimezone: true } as const

const common = () => ({
  id: uuid('id').primaryKey().defaultRandom(),
  companyId: uuid('company_id')
    .notNull()
    .references(() => company.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at', tz).notNull().defaultNow(),
})

const originColumns = () => ({
  origin: origin('origin').notNull(),
  originDetail: text('origin_detail'),
  createdBy: uuid('created_by').references(() => profile.id, { onDelete: 'set null' }),
})

export const creator = pgTable(
  'creator',
  {
    ...common(),
    kind: creatorKind('kind').notNull(),
    displayName: text('display_name').notNull(),
    notes: text('notes'),
    updatedAt: timestamp('updated_at', tz).notNull().defaultNow(),
    ...originColumns(),
  },
  (t) => [
    unique().on(t.companyId, t.id),
    uniqueIndex('creator_one_own_per_company').on(t.companyId).where(sql`kind = 'own'`),
  ],
)

// Catálogo global de perfis (20261019000001_catalogo_perfis.sql): sem company_id,
// RLS sem policy; só o trigger `link_social_profile` e os workers escrevem e leem.
export const socialProfile = pgTable(
  'social_profile',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    platform: platform('platform').notNull(),
    handle: text('handle').notNull(),
    externalId: text('external_id'),
    displayName: text('display_name'),
    avatarPath: text('avatar_path'),
    followers: integer('followers'),
    firstSeenAt: timestamp('first_seen_at', tz).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', tz).notNull().defaultNow(),
  },
  (t) => [
    unique().on(t.platform, t.handle),
    uniqueIndex('social_profile_external_id').on(t.platform, t.externalId).where(sql`external_id is not null`),
  ],
)

export const account = pgTable(
  'account',
  {
    ...common(),
    creatorId: uuid('creator_id'),
    kind: accountKind('kind').notNull(),
    platform: platform('platform').notNull().default('instagram'),
    handle: text('handle').notNull(),
    externalId: text('external_id'),
    displayName: text('display_name'),
    bio: text('bio'),
    externalUrl: text('external_url'),
    isVerified: boolean('is_verified').notNull().default(false),
    isBusiness: boolean('is_business').notNull().default(false),
    category: text('category'),
    avatarPath: text('avatar_path'),
    avatarSourceId: text('avatar_source_id'),
    platformData: jsonb('platform_data').notNull().default({}),
    status: accountStatus('status').notNull().default('active'),
    lastSyncedAt: timestamp('last_synced_at', tz),
    socialProfileId: uuid('social_profile_id').references(() => socialProfile.id, { onDelete: 'set null' }),
    ...originColumns(),
  },
  (t) => [
    unique().on(t.companyId, t.id),
    unique().on(t.companyId, t.platform, t.handle),
    foreignKey({ columns: [t.companyId, t.creatorId], foreignColumns: [creator.companyId, creator.id] }).onDelete(
      'cascade',
    ),
    check('account_creator_required', sql`(kind = 'reference') = (creator_id is null)`),
    uniqueIndex('account_one_own_per_platform').on(t.companyId, t.platform).where(sql`kind = 'own'`),
    uniqueIndex('account_one_per_creator_platform').on(t.creatorId, t.platform),
    index('account_creator_id_idx').on(t.creatorId),
    index('account_social_profile_id').on(t.socialProfileId),
  ],
)

export const accountSnapshot = pgTable(
  'account_snapshot',
  {
    ...common(),
    accountId: uuid('account_id').notNull(),
    capturedAt: timestamp('captured_at', tz).notNull(),
    followers: integer('followers'),
    following: integer('following'),
    postCount: integer('post_count'),
    displayName: text('display_name'),
    bio: text('bio'),
    externalUrl: text('external_url'),
    isVerified: boolean('is_verified'),
    isBusiness: boolean('is_business'),
    category: text('category'),
    avatarPath: text('avatar_path'),
    platformData: jsonb('platform_data').notNull().default({}),
    // C2 — métricas oficiais (20261024000600_insights_oficiais.sql)
    source: text('source', { enum: ['apify', 'official'] }).notNull().default('apify'),
  },
  (t) => [
    unique().on(t.companyId, t.id),
    foreignKey({ columns: [t.companyId, t.accountId], foreignColumns: [account.companyId, account.id] }).onDelete(
      'cascade',
    ),
    index('account_snapshot_account_captured_idx').on(t.accountId, t.capturedAt),
  ],
)

export const job = pgTable(
  'job',
  {
    ...common(),
    kind: text('kind', { enum: jobKinds }).notNull(),
    status: jobStatus('status').notNull().default('queued'),
    progress: integer('progress').notNull().default(0),
    total: integer('total'),
    error: text('error'),
    accountId: uuid('account_id'),
    // E — comentários e carrossel: card do `render_carousel` (dedupe por card).
    cardId: uuid('card_id'),
    startedAt: timestamp('started_at', tz),
    finishedAt: timestamp('finished_at', tz),
    // I — coletas: quem cancelou e quando (`cancel_job`).
    canceledAt: timestamp('canceled_at', tz),
    canceledBy: uuid('canceled_by').references(() => profile.id, { onDelete: 'set null' }),
    ...originColumns(),
  },
  (t) => [
    unique().on(t.companyId, t.id),
    check(
      'job_kind_check',
      sql`kind in ('ingest_account', 'sync_account', 'analyze_url', 'sync_reddit', 'reanalyze_post', 'sync_profile', 'research_day', 'voice_guide', 'publish_card', 'collect_comments', 'render_carousel', 'collect_knowledge', 'canvas_image')`,
    ),
    foreignKey({ columns: [t.companyId, t.accountId], foreignColumns: [account.companyId, account.id] }).onDelete(
      'set null',
    ),
    index('job_account_id_idx').on(t.accountId),
    index('job_created_by_created_at_idx').on(t.createdBy, t.createdAt),
  ],
)

export const post = pgTable(
  'post',
  {
    ...common(),
    accountId: uuid('account_id').notNull(),
    platform: platform('platform').notNull().default('instagram'),
    externalId: text('external_id').notNull(),
    format: postFormat('format').notNull(),
    url: text('url'),
    thumbnailUrl: text('thumbnail_url'),
    caption: text('caption'),
    postedAt: timestamp('posted_at', tz),
    durationSeconds: numeric('duration_seconds'),
    isPinned: boolean('is_pinned').notNull().default(false),
    views: integer('views'),
    likes: integer('likes'),
    comments: integer('comments'),
    shares: integer('shares'),
    metricsUpdatedAt: timestamp('metrics_updated_at', tz),
    analysisStatus: analysisStatus('analysis_status').notNull().default('pending'),
    analysisError: text('analysis_error'),
    firstJobId: uuid('first_job_id'),
    platformData: jsonb('platform_data').notNull().default({}),
    // C2 — métricas oficiais: última gravação do oficial (por 72 h o Apify não sobrescreve as métricas)
    officialMetricsAt: timestamp('official_metrics_at', tz),
  },
  (t) => [
    unique().on(t.companyId, t.id),
    unique().on(t.companyId, t.platform, t.externalId),
    foreignKey({ columns: [t.companyId, t.accountId], foreignColumns: [account.companyId, account.id] }).onDelete(
      'cascade',
    ),
    foreignKey({ columns: [t.companyId, t.firstJobId], foreignColumns: [job.companyId, job.id] }).onDelete('set null'),
    index('post_account_posted_idx').on(t.accountId, t.postedAt),
    index('post_first_job_id_idx').on(t.firstJobId),
  ],
)

export const postSnapshot = pgTable(
  'post_snapshot',
  {
    ...common(),
    postId: uuid('post_id').notNull(),
    capturedAt: timestamp('captured_at', tz).notNull(),
    views: integer('views'),
    likes: integer('likes'),
    comments: integer('comments'),
    shares: integer('shares'),
    // C2 — métricas oficiais (20261024000600_insights_oficiais.sql); nulas no Apify
    // F — `official_basic`: o sync da conta conectada, sem os insights do C2 (20261025000100_snapshot_official_basic.sql)
    source: text('source', { enum: ['apify', 'official', 'official_basic'] }).notNull().default('apify'),
    reach: integer('reach'),
    saves: integer('saves'),
    reposts: integer('reposts'),
    follows: integer('follows'),
    profileVisits: integer('profile_visits'),
    avgWatchMs: integer('avg_watch_ms'),
    totalWatchMs: bigint('total_watch_ms', { mode: 'number' }),
    /** 0–100, como a API devolve. */
    skipRate: numeric('skip_rate'),
  },
  (t) => [
    unique().on(t.companyId, t.id),
    foreignKey({ columns: [t.companyId, t.postId], foreignColumns: [post.companyId, post.id] }).onDelete('cascade'),
    index('post_snapshot_post_captured_idx').on(t.postId, t.capturedAt),
    // C2
    index('post_snapshot_official_idx').on(t.postId, t.capturedAt.desc()).where(sql`source = 'official'`),
  ],
)

export const postAnalysis = pgTable(
  'post_analysis',
  {
    ...common(),
    postId: uuid('post_id').notNull(),
    model: text('model').notNull(),
    transcript: text('transcript'),
    slides: jsonb('slides'),
    spokenHook: text('spoken_hook'),
    hookFramework: text('hook_framework'),
    hookStructure: text('hook_structure'),
    textHook: text('text_hook'),
    visualHookGraphic: text('visual_hook_graphic'),
    visualHookMovement: text('visual_hook_movement'),
    visualHookLayout: text('visual_hook_layout'),
    visualFormat: text('visual_format'),
    audioHookStructure: text('audio_hook_structure'),
    audioHookSpecifics: text('audio_hook_specifics'),
    topic: text('topic'),
    topicSummary: text('topic_summary'),
    contentStructure: text('content_structure'),
    cta: text('cta'),
    contentType: text('content_type'),
    wordsPerMinute: numeric('words_per_minute'),
    cutsFirst10s: integer('cuts_first_10s'),
    energy: text('energy'),
    hookScore: smallint('hook_score'),
    strengths: text('strengths').array(),
    weaknesses: text('weaknesses').array(),
    embedding: vector('embedding', { dimensions: 1536 }),
  },
  (t) => [
    unique().on(t.companyId, t.id),
    unique().on(t.postId, t.model),
    foreignKey({ columns: [t.companyId, t.postId], foreignColumns: [post.companyId, post.id] }).onDelete('cascade'),
    index('post_analysis_embedding_idx').using('hnsw', t.embedding.op('vector_cosine_ops')),
  ],
)

export const subreddit = pgTable(
  'subreddit',
  {
    ...common(),
    name: text('name').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    ...originColumns(),
  },
  (t) => [unique().on(t.companyId, t.id), unique().on(t.companyId, t.name)],
)

export const redditPost = pgTable(
  'reddit_post',
  {
    ...common(),
    subredditId: uuid('subreddit_id').notNull(),
    externalId: text('external_id').notNull(),
    title: text('title').notNull(),
    body: text('body'),
    score: integer('score'),
    numComments: integer('num_comments'),
    url: text('url'),
    postedAt: timestamp('posted_at', tz),
  },
  (t) => [
    unique().on(t.companyId, t.id),
    unique().on(t.companyId, t.externalId),
    foreignKey({
      columns: [t.companyId, t.subredditId],
      foreignColumns: [subreddit.companyId, subreddit.id],
    }).onDelete('cascade'),
    index('reddit_post_subreddit_id_idx').on(t.subredditId),
  ],
)

export const researchSource = pgEnum('research_source', ['x', 'reddit', 'web', 'github'])

export const researchRun = pgTable(
  'research_run',
  {
    ...common(),
    jobId: uuid('job_id').references(() => job.id, { onDelete: 'set null' }),
    runDate: date('run_date').notNull(),
    plan: jsonb('plan').notNull(),
    sourceStats: jsonb('source_stats').notNull(),
    evaluatedCount: integer('evaluated_count').notNull(),
    skippedRepeats: integer('skipped_repeats').notNull().default(0),
    alsoNoted: jsonb('also_noted').notNull().default([]),
    model: text('model').notNull(),
    ...originColumns(),
  },
  (t) => [
    unique().on(t.companyId, t.id),
    index('research_run_company_date_idx').on(t.companyId, t.runDate.desc(), t.createdAt.desc()),
    uniqueIndex('research_run_job_id_key').on(t.jobId).where(sql`${t.jobId} is not null`),
  ],
)

export const researchItem = pgTable(
  'research_item',
  {
    ...common(),
    runId: uuid('run_id').notNull(),
    source: researchSource('source').notNull(),
    url: text('url').notNull(),
    title: text('title'),
    body: text('body'),
    author: text('author'),
    metrics: jsonb('metrics').notNull().default({}),
    publishedAt: timestamp('published_at', tz),
  },
  (t) => [
    unique().on(t.companyId, t.id),
    foreignKey({ columns: [t.companyId, t.runId], foreignColumns: [researchRun.companyId, researchRun.id] }).onDelete(
      'cascade',
    ),
    index('research_item_run_id_idx').on(t.runId),
  ],
)

export const researchIdea = pgTable(
  'research_idea',
  {
    ...common(),
    runId: uuid('run_id').notNull(),
    rank: smallint('rank').notNull(),
    title: text('title').notNull(),
    archetypes: smallint('archetypes').array().notNull(),
    decision: text('decision', { enum: ['make', 'maybe'] }).notNull(),
    why: text('why').notNull(),
    angle: text('angle').notNull(),
    itemIds: uuid('item_ids').array().notNull(),
  },
  (t) => [
    unique().on(t.companyId, t.id),
    unique().on(t.runId, t.rank),
    foreignKey({ columns: [t.companyId, t.runId], foreignColumns: [researchRun.companyId, researchRun.id] }).onDelete(
      'cascade',
    ),
    check('research_idea_rank_check', sql`rank between 1 and 10`),
    check('research_idea_decision_check', sql`decision in ('make', 'maybe')`),
    index('research_idea_company_created_idx').on(t.companyId, t.createdAt.desc()),
  ],
)

export const pipelineCard = pgTable(
  'pipeline_card',
  {
    ...common(),
    status: cardStatus('status').notNull().default('idea'),
    platform: platform('platform').notNull().default('instagram'),
    siblingGroupId: uuid('sibling_group_id'),
    format: cardFormat('format').notNull().default('reel'),
    title: text('title').notNull(),
    sourceType: cardSource('source_type').notNull().default('free'),
    sourcePostId: uuid('source_post_id'),
    sourceRedditPostId: uuid('source_reddit_post_id'),
    sourceResearchIdeaId: uuid('source_research_idea_id'),
    content: jsonb('content').notNull().default({}),
    research: text('research').notNull().default(''),
    parentCardId: uuid('parent_card_id'),
    publishedPostId: uuid('published_post_id'),
    plannedFor: timestamp('planned_for', tz),
    position: doublePrecision('position').notNull().default(0),
    updatedAt: timestamp('updated_at', tz).notNull().defaultNow(),
    ...originColumns(),
    // D — publicação: só o JobsPort (conexão privilegiada) escreve.
    publishStatus: cardPublishStatus('publish_status').notNull().default('none'),
    autoPublish: boolean('auto_publish').notNull().default(false),
    publishError: text('publish_error'),
    publishErrorCode: text('publish_error_code'),
    externalContainerId: text('external_container_id'),
    publishState: jsonb('publish_state').notNull().default({}),
    publishLeaseUntil: timestamp('publish_lease_until', tz),
    publishJobId: uuid('publish_job_id'),
    publishRequestedBy: uuid('publish_requested_by').references(() => profile.id, { onDelete: 'set null' }),
    publishRequestedAt: timestamp('publish_requested_at', tz),
    publishedAt: timestamp('published_at', tz),
    publishedExternalId: text('published_external_id'),
    publishedUrl: text('published_url'),
    // H — editor de carrossel: template do card (nulo = padrão da company).
    carouselTemplateId: uuid('carousel_template_id').references((): AnyPgColumn => carouselTemplate.id, { onDelete: 'set null' }),
    // I — override do visual do carrossel (nulo = sem override).
    carouselDesign: jsonb('carousel_design').$type<Record<string, unknown>>(),
    // Canva (20261130000100_canva.sql): o documento e a última exportação ({ hash, at, count }).
    canvas: jsonb('canvas').$type<Record<string, unknown>>(),
    canvasExport: jsonb('canvas_export').$type<{ hash: string; at: string; count: number }>(),
  },
  (t) => [
    unique().on(t.companyId, t.id),
    foreignKey({ columns: [t.companyId, t.publishJobId], foreignColumns: [job.companyId, job.id] }).onDelete('set null'),
    check('pipeline_card_scheduled_check', sql`publish_status <> 'scheduled' or (auto_publish and planned_for is not null)`),
    index('pipeline_card_scheduled_idx').on(t.plannedFor).where(sql`publish_status = 'scheduled'`),
    foreignKey({ columns: [t.companyId, t.sourcePostId], foreignColumns: [post.companyId, post.id] }).onDelete(
      'set null',
    ),
    foreignKey({
      columns: [t.companyId, t.sourceRedditPostId],
      foreignColumns: [redditPost.companyId, redditPost.id],
    }).onDelete('set null'),
    foreignKey({
      columns: [t.companyId, t.sourceResearchIdeaId],
      foreignColumns: [researchIdea.companyId, researchIdea.id],
    }).onDelete('set null'),
    foreignKey({ columns: [t.companyId, t.publishedPostId], foreignColumns: [post.companyId, post.id] }).onDelete(
      'set null',
    ),
    index('pipeline_card_source_research_idea_id_idx').on(t.sourceResearchIdeaId),
    // A — ciclo de aprendizado: card parado (get_workspace).
    index('pipeline_card_open_updated_idx').on(t.companyId, t.updatedAt).where(sql`status in ('idea', 'script', 'ready')`),
    check(
      'pipeline_card_single_source',
      sql`num_nonnulls(source_post_id, source_reddit_post_id, source_research_idea_id) <= 1`,
    ),
    foreignKey({ columns: [t.companyId, t.parentCardId], foreignColumns: [t.companyId, t.id] }).onDelete(
      'set null',
    ),
    index('pipeline_card_parent_card_id_idx').on(t.parentCardId),
    check('pipeline_card_parent_not_self', sql`parent_card_id <> id`),
    index('pipeline_card_source_post_id_idx').on(t.sourcePostId),
    index('pipeline_card_source_reddit_post_id_idx').on(t.sourceRedditPostId),
    index('pipeline_card_published_post_id_idx').on(t.publishedPostId),
    index('pipeline_card_sibling_group_id_idx').on(t.siblingGroupId),
    check(
      'pipeline_card_format_by_platform',
      sql`(platform = 'instagram' and format::text in ('reel', 'carousel')) or (platform = 'linkedin' and format::text in ('text', 'image', 'document', 'video'))`,
    ),
  ],
)

export const mcpAuditLog = pgTable(
  'mcp_audit_log',
  {
    ...common(),
    profileId: uuid('profile_id').references(() => profile.id, { onDelete: 'set null' }),
    clientId: text('client_id'),
    clientName: text('client_name'),
    tool: text('tool').notNull(),
    durationMs: integer('duration_ms'),
    errorCode: text('error_code'),
  },
  (t) => [
    unique().on(t.companyId, t.id),
    index('mcp_audit_log_profile_client_created_idx').on(t.profileId, t.clientId, t.createdAt),
  ],
)

// Espelho de supabase/migrations/20261021000001_business_profile.sql (1:1 com company).
export const businessProfile = pgTable(
  'business_profile',
  {
    companyId: uuid('company_id')
      .primaryKey()
      .references(() => company.id, { onDelete: 'cascade' }),
    whatYouDo: text('what_you_do'),
    market: text('market'),
    offers: text('offers').array().notNull().default(sql`'{}'`),
    ctaKind: text('cta_kind'),
    ctaDetail: text('cta_detail'),
    publishPlatforms: text('publish_platforms').array().notNull().default(sql`'{}'`),
    tools: text('tools').array().notNull().default(sql`'{}'`),
    audience: text('audience'),
    pains: text('pains').array().notNull().default(sql`'{}'`),
    desires: text('desires').array().notNull().default(sql`'{}'`),
    pillars: text('pillars').array().notNull().default(sql`'{}'`),
    tones: text('tones').array().notNull().default(sql`'{}'`),
    goals: text('goals').array().notNull().default(sql`'{}'`),
    alwaysDo: text('always_do').array().notNull().default(sql`'{}'`),
    neverDo: text('never_do').array().notNull().default(sql`'{}'`),
    stage: text('stage'),
    weeklyVideos: text('weekly_videos'),
    currentSituation: text('current_situation'),
    story: text('story'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    updatedBy: uuid('updated_by').references(() => profile.id, { onDelete: 'set null' }),
    // B — configurar uma vez (20261024000200): guia de voz gerado dos posts ou escrito pela pessoa.
    voiceGuide: text('voice_guide'),
    voiceGuideSource: text('voice_guide_source'),
    voiceGuideUpdatedAt: timestamp('voice_guide_updated_at', { withTimezone: true }),
    voiceGuidePostCount: integer('voice_guide_post_count').notNull().default(0),
  },
  (t) => [
    check('business_profile_voice_guide_check', sql`char_length(${t.voiceGuide}) <= 4000`),
    check('business_profile_voice_guide_source_check', sql`${t.voiceGuideSource} in ('auto', 'manual')`),
    check('business_profile_what_you_do_check', sql`char_length(${t.whatYouDo}) <= 500`),
    check('business_profile_audience_check', sql`char_length(${t.audience}) <= 500`),
    check('business_profile_current_situation_check', sql`char_length(${t.currentSituation}) <= 1000`),
    check('business_profile_story_check', sql`char_length(${t.story}) <= 1000`),
    check('business_profile_cta_detail_check', sql`char_length(${t.ctaDetail}) <= 200`),
    check('business_profile_market_check', sql`${t.market} in ('b2c', 'b2b', 'both')`),
    check(
      'business_profile_cta_kind_check',
      sql`${t.ctaKind} in ('link_bio', 'dm_keyword', 'site', 'whatsapp', 'follow')`,
    ),
    check(
      'business_profile_stage_check',
      sql`${t.stage} in ('starting', 'growing', 'scaling', 'established')`,
    ),
    check('business_profile_weekly_videos_check', sql`${t.weeklyVideos} in ('1', '2-3', '4-6', 'daily')`),
    check('business_profile_offers_check', sql`cardinality(${t.offers}) <= 10`),
    check('business_profile_publish_platforms_check', sql`cardinality(${t.publishPlatforms}) <= 6`),
    check('business_profile_tools_check', sql`cardinality(${t.tools}) <= 30`),
    check('business_profile_pains_check', sql`cardinality(${t.pains}) <= 5`),
    check('business_profile_desires_check', sql`cardinality(${t.desires}) <= 5`),
    check('business_profile_pillars_check', sql`cardinality(${t.pillars}) <= 5`),
    check('business_profile_tones_check', sql`cardinality(${t.tones}) <= 3`),
    check('business_profile_goals_check', sql`cardinality(${t.goals}) <= 5`),
    check('business_profile_always_do_check', sql`cardinality(${t.alwaysDo}) <= 10`),
    check('business_profile_never_do_check', sql`cardinality(${t.neverDo}) <= 10`),
  ],
)

// Espelho de supabase/migrations/20261022000001_hook_library.sql: catálogo global
// (sem company_id) de hooks provados, só leitura para a IA consultar.
export const hookLibrary = pgTable(
  'hook_library',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    source: text('source').notNull(),
    spokenHook: text('spoken_hook').notNull(),
    framework: text('framework'),
    hookStructure: text('hook_structure').notNull(),
    rawStructure: text('raw_structure'),
    visualHookGraphic: text('visual_hook_graphic'),
    visualHookMovement: text('visual_hook_movement'),
    visualHookLayout: text('visual_hook_layout'),
    textHook: text('text_hook'),
    audioHookStructure: text('audio_hook_structure'),
    url: text('url'),
    niche: text('niche'),
    contentType: text('content_type'),
    topic: text('topic'),
    topicSummary: text('topic_summary'),
    visualFormat: text('visual_format'),
    contentStructure: text('content_structure'),
    durationSeconds: numeric('duration_seconds'),
    views: bigint('views', { mode: 'number' }),
    performanceRank: integer('performance_rank'),
    embedding: vector('embedding', { dimensions: 1536 }),
    createdAt: timestamp('created_at', tz).notNull().defaultNow(),
  },
  (t) => [
    index('hook_library_structure_idx').on(t.hookStructure, t.views.desc()),
    index('hook_library_embedding_idx').using('hnsw', t.embedding.op('vector_cosine_ops')),
  ],
)

// Espelho de supabase/migrations/20261022000002_criacao.sql: brief de desempenho por rede, versionado.
export const contentBrief = pgTable(
  'content_brief',
  {
    ...common(),
    platform: platform('platform').notNull(),
    body: text('body').notNull(),
    periodDays: integer('period_days'),
    // A — ciclo de aprendizado: posts que geraram o brief automático (só os workers gravam).
    inputFingerprint: text('input_fingerprint'),
    ...originColumns(),
  },
  (t) => [unique().on(t.companyId, t.id), index('content_brief_company_platform_idx').on(t.companyId, t.platform, t.createdAt.desc())],
)

// D — conexão oficial e publicação
// Espelho de supabase/migrations/20261024000400_conexoes.sql. A view
// platform_connection_public não entra no Drizzle (o web lê pelo PostgREST).
export const platformConnection = pgTable(
  'platform_connection',
  {
    ...common(),
    platform: platform('platform').notNull(),
    /** Nulo só no LinkedIn, entre o OAuth e achar o perfil (migration 20261027000200). */
    accountId: uuid('account_id'),
    externalUserId: text('external_user_id').notNull(),
    appScopedUserId: text('app_scoped_user_id'),
    username: text('username'),
    displayName: text('display_name'),
    scopes: text('scopes').array().notNull().default(sql`'{}'::text[]`),
    tokenCiphertext: text('token_ciphertext'),
    tokenKeyId: text('token_key_id'),
    refreshTokenCiphertext: text('refresh_token_ciphertext'),
    expiresAt: timestamp('expires_at', tz),
    refreshExpiresAt: timestamp('refresh_expires_at', tz),
    lastRefreshedAt: timestamp('last_refreshed_at', tz),
    status: text('status', { enum: ['active', 'expired', 'revoked', 'error'] }).notNull().default('active'),
    revokedReason: text('revoked_reason', { enum: ['user', 'provider', 'data_deletion'] }),
    lastError: text('last_error'),
    lastErrorAt: timestamp('last_error_at', tz),
    revokedAt: timestamp('revoked_at', tz),
    connectedBy: uuid('connected_by').references(() => profile.id, { onDelete: 'set null' }),
    connectedAt: timestamp('connected_at', tz).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', tz).notNull().defaultNow(),
    pictureUrl: text('picture_url'),
    profileStatus: text('profile_status', { enum: ['searching', 'matched', 'needs_confirmation'] }),
    profileCandidates: jsonb('profile_candidates'),
    ...originColumns(),
  },
  (t) => [
    check('platform_connection_account_required', sql`account_id is not null or platform = 'linkedin'`),
    unique('platform_connection_company_platform_key').on(t.companyId, t.platform),
    unique('platform_connection_company_id_id_key').on(t.companyId, t.id),
    foreignKey({ columns: [t.companyId, t.accountId], foreignColumns: [account.companyId, account.id] }).onDelete(
      'cascade',
    ),
    index('platform_connection_status_expires_idx').on(t.status, t.expiresAt),
    index('platform_connection_app_scoped_idx').on(t.platform, t.appScopedUserId),
    index('platform_connection_account_id_idx').on(t.accountId),
    index('platform_connection_external_user_idx').on(t.platform, t.externalUserId),
  ],
)

// Espelho de supabase/migrations/20261024000401_card_media.sql.
export const cardMediaKind = pgEnum('card_media_kind', ['video', 'image', 'document'])

export const cardMedia = pgTable(
  'card_media',
  {
    ...common(),
    cardId: uuid('card_id').notNull(),
    kind: cardMediaKind('kind').notNull(),
    path: text('path').notNull(),
    mime: text('mime').notNull(),
    bytes: bigint('bytes', { mode: 'number' }).notNull(),
    width: integer('width'),
    height: integer('height'),
    durationSeconds: numeric('duration_seconds'),
    position: smallint('position').notNull().default(0),
    status: text('status', { enum: ['pending', 'ready'] }).notNull().default('pending'),
    ...originColumns(),
    // E — comentários e carrossel: mídia gerada por um render (nula = subida à mão).
    renderId: uuid('render_id').references((): AnyPgColumn => carouselRender.id, { onDelete: 'cascade' }),
  },
  (t) => [
    unique('card_media_path_key').on(t.path),
    unique('card_media_company_id_id_key').on(t.companyId, t.id),
    foreignKey({ columns: [t.companyId, t.cardId], foreignColumns: [pipelineCard.companyId, pipelineCard.id] }).onDelete(
      'cascade',
    ),
    index('card_media_card_position_idx').on(t.cardId, t.position),
  ],
)

/** Lixeira do Storage: só a rotina `card_media_cleanup` lê (sem grants). */
export const cardMediaTrash = pgTable(
  'card_media_trash',
  {
    path: text('path').primaryKey(),
    deletedAt: timestamp('deleted_at', tz).notNull().defaultNow(),
    /** O objeto só sai do Storage depois disso (a URL de upload assinada já venceu). */
    purgeAfter: timestamp('purge_after', tz).notNull().default(sql`(now() + interval '2 hours')`),
  },
  (t) => [index('card_media_trash_purge_idx').on(t.purgeAfter)],
)

// Espelho de supabase/migrations/20261024000404_lixeira_e_exclusao.sql: pedidos de exclusão de dados da Meta (sem grants).
export const dataDeletionRequest = pgTable('data_deletion_request', {
  confirmationCode: text('confirmation_code').primaryKey(),
  platform: platform('platform').notNull(),
  connections: integer('connections').notNull().default(0),
  status: text('status', { enum: ['pending', 'completed'] }).notNull().default('completed'),
  requestedAt: timestamp('requested_at', tz).notNull().defaultNow(),
  completedAt: timestamp('completed_at', tz),
})

// E — comentários e carrossel
// Espelho de supabase/migrations/20261024000500_comentarios.sql.
export const audienceQuestion = pgTable(
  'audience_question',
  {
    ...common(),
    platform: platform('platform').notNull(),
    text: text('text').notNull(),
    kind: text('kind', { enum: ['question', 'request', 'objection', 'praise'] }).notNull(),
    mentions: integer('mentions').notNull().default(0),
    likes: integer('likes').notNull().default(0),
    firstSeen: timestamp('first_seen', tz).notNull(),
    lastSeen: timestamp('last_seen', tz).notNull(),
    examples: jsonb('examples')
      .$type<{ comment_id: string; post_id: string | null; excerpt: string; like_count: number }[]>()
      .notNull()
      .default([]),
    postIds: uuid('post_ids').array().notNull().default(sql`'{}'`),
    status: text('status', { enum: ['open', 'used', 'dismissed'] }).notNull().default('open'),
    usedCardId: uuid('used_card_id'),
    statusChangedAt: timestamp('status_changed_at', tz),
    statusChangedBy: uuid('status_changed_by').references(() => profile.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', tz).notNull().defaultNow(),
  },
  (t) => [
    unique('audience_question_company_id_id_key').on(t.companyId, t.id),
    foreignKey({ columns: [t.companyId, t.usedCardId], foreignColumns: [pipelineCard.companyId, pipelineCard.id] }),
    index('audience_question_list_idx').on(t.companyId, t.status, t.mentions, t.lastSeen),
  ],
)

/** Comentário cru (só workers; sem autor em claro; apagado depois de 90 dias). */
export const audienceComment = pgTable(
  'audience_comment',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => company.id, { onDelete: 'cascade' }),
    accountId: uuid('account_id').notNull(),
    platform: platform('platform').notNull(),
    externalId: text('external_id').notNull(),
    parentExternalId: text('parent_external_id'),
    mediaId: text('media_id').notNull(),
    postId: uuid('post_id'),
    text: text('text').notNull(),
    likeCount: integer('like_count').notNull().default(0),
    authorHash: text('author_hash').notNull(),
    commentedAt: timestamp('commented_at', tz).notNull(),
    collectedAt: timestamp('collected_at', tz).notNull().defaultNow(),
    clusteredAt: timestamp('clustered_at', tz),
    questionId: uuid('question_id').references(() => audienceQuestion.id, { onDelete: 'set null' }),
  },
  (t) => [
    unique('audience_comment_external_key').on(t.companyId, t.platform, t.externalId),
    foreignKey({ columns: [t.companyId, t.accountId], foreignColumns: [account.companyId, account.id] }).onDelete('cascade'),
    foreignKey({ columns: [t.companyId, t.postId], foreignColumns: [post.companyId, post.id] }),
    index('audience_comment_commented_at_idx').on(t.commentedAt),
    index('audience_comment_post_id_idx').on(t.postId),
  ],
)

/** Última leitura de cada mídia (incremental pelo `comments_count`); só workers. */
export const commentMediaState = pgTable(
  'comment_media_state',
  {
    accountId: uuid('account_id').notNull(),
    mediaId: text('media_id').notNull(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => company.id, { onDelete: 'cascade' }),
    shortcode: text('shortcode'),
    postId: uuid('post_id'),
    commentsCount: integer('comments_count'),
    collectedAt: timestamp('collected_at', tz).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.mediaId] }),
    foreignKey({ columns: [t.companyId, t.accountId], foreignColumns: [account.companyId, account.id] }).onDelete('cascade'),
    foreignKey({ columns: [t.companyId, t.postId], foreignColumns: [post.companyId, post.id] }),
  ],
)

// Espelho de supabase/migrations/20261024000501_carrossel.sql.
export const carouselStyle = pgTable('carousel_style', {
  companyId: uuid('company_id')
    .primaryKey()
    .references(() => company.id, { onDelete: 'cascade' }),
  defaultTemplate: text('default_template', { enum: ['classico', 'tweet'] }).notNull().default('classico'),
  background: text('background', { enum: ['branco', 'creme', 'grafite', 'preto'] }).notNull().default('branco'),
  accent: text('accent', {
    enum: ['azul', 'verde', 'laranja', 'rosa', 'roxo', 'vermelho', 'amarelo', 'turquesa'],
  })
    .notNull()
    .default('azul'),
  font: text('font', { enum: ['inter', 'montserrat', 'lora'] }).notNull().default('inter'),
  updatedAt: timestamp('updated_at', tz).notNull().defaultNow(),
  updatedBy: uuid('updated_by').references(() => profile.id, { onDelete: 'set null' }),
})

/** Último render de cada card; escrita só pelos workers. */
export const carouselRender = pgTable(
  'carousel_render',
  {
    ...common(),
    cardId: uuid('card_id').notNull(),
    jobId: uuid('job_id').references(() => job.id, { onDelete: 'set null' }),
    template: text('template', { enum: ['classico', 'tweet'] }).notNull(),
    style: jsonb('style').$type<{ background: string; accent: string; font: string }>().notNull(),
    contentHash: text('content_hash').notNull(),
    slideCount: smallint('slide_count').notNull(),
    slidePaths: text('slide_paths').array().notNull().default(sql`'{}'`),
    warnings: jsonb('warnings').$type<{ slide: number; code: string }[]>().notNull().default([]),
    ...originColumns(),
    // H — template usado (o `style` leva também as `options`).
    templateId: uuid('template_id').references((): AnyPgColumn => carouselTemplate.id, { onDelete: 'set null' }),
    // I — visual efetivo usado no render.
    design: jsonb('design').$type<Record<string, unknown>>(),
  },
  (t) => [
    unique('carousel_render_card_id_key').on(t.cardId),
    unique('carousel_render_company_id_id_key').on(t.companyId, t.id),
    foreignKey({ columns: [t.companyId, t.cardId], foreignColumns: [pipelineCard.companyId, pipelineCard.id] }).onDelete(
      'cascade',
    ),
  ],
)

// --- H — editor de carrossel (supabase/migrations/20261025000300_editor_carrossel.sql) ---

/** Templates de carrossel: do sistema (`company_id` nulo, só leitura) e da company. */
export const carouselTemplate = pgTable('carousel_template', {
  id: uuid('id').primaryKey().defaultRandom(),
  companyId: uuid('company_id').references(() => company.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  base: text('base', { enum: ['classico', 'tweet'] }).notNull(),
  style: jsonb('style').$type<{ background: string; accent: string; font: string }>().notNull(),
  options: jsonb('options').$type<Record<string, unknown>>().notNull().default({}),
  isDefault: boolean('is_default').notNull().default(false),
  createdBy: uuid('created_by').references(() => profile.id, { onDelete: 'set null' }),
  updatedBy: uuid('updated_by').references(() => profile.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', tz).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', tz).notNull().defaultNow(),
})

export const CARD_ACTIVITY_ACTIONS = [
  'slide_set',
  'slide_added',
  'slide_removed',
  'slide_moved',
  'slides_replaced',
  'meta_set',
  'template_applied',
  'render_started',
  'outline_set',
  'design_set',
  'photo_set',
  'canvas_set',
] as const
export type CardActivityAction = (typeof CARD_ACTIVITY_ACTIONS)[number]

/** O que mudou no card e quem mudou (Realtime: o editor aberto vê o Claude escrevendo). */
export const cardActivity = pgTable(
  'card_activity',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => company.id, { onDelete: 'cascade' }),
    cardId: uuid('card_id').notNull(),
    slideId: text('slide_id'),
    action: text('action', { enum: CARD_ACTIVITY_ACTIONS }).notNull(),
    fields: text('fields').array().notNull().default(sql`'{}'`),
    ...originColumns(),
    createdAt: timestamp('created_at', tz).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.companyId, t.cardId], foreignColumns: [pipelineCard.companyId, pipelineCard.id] }).onDelete('cascade'),
    index('card_activity_card_created_idx').on(t.cardId, t.createdAt),
  ],
)

// --- I — carrossel de formato único (supabase/migrations/20261026000100_carrossel_formato_unico.sql) ---

/** Visual da marca (um por company); sem linha = só o padrão do sistema. */
export const carouselLook = pgTable('carousel_look', {
  companyId: uuid('company_id')
    .primaryKey()
    .references(() => company.id, { onDelete: 'cascade' }),
  design: jsonb('design').$type<Record<string, unknown>>().notNull().default({}),
  updatedAt: timestamp('updated_at', tz).notNull().defaultNow(),
  updatedBy: uuid('updated_by').references(() => profile.id, { onDelete: 'set null' }),
})

/** Fotos da marca (JPEG no bucket privado `carousel-photos`). */
export const carouselPhoto = pgTable(
  'carousel_photo',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => company.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    bytes: integer('bytes').notNull(),
    ready: boolean('ready').notNull().default(false),
    mime: text('mime', { enum: ['image/jpeg', 'image/png'] }).notNull().default('image/jpeg'),
    cutoutOf: uuid('cutout_of').references((): AnyPgColumn => carouselPhoto.id, { onDelete: 'cascade' }),
    source: text('source', { enum: ['upload', 'url', 'generated', 'cutout'] }).notNull().default('upload'),
    sourceUrl: text('source_url'),
    prompt: text('prompt'),
    ...originColumns(),
    createdAt: timestamp('created_at', tz).notNull().defaultNow(),
  },
  (t) => [
    unique('carousel_photo_company_id_id_key').on(t.companyId, t.id),
    unique('carousel_photo_path_key').on(t.path),
    index('carousel_photo_company_idx').on(t.companyId, t.createdAt),
    index('carousel_photo_source_idx').on(t.companyId, t.source, t.createdAt),
  ],
)

/** Estilos do Canva criados pela pessoa (os de sistema vivem no código). */
export const canvasStyle = pgTable(
  'canvas_style',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => company.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    doc: jsonb('doc').$type<Record<string, unknown>>().notNull(),
    ...originColumns(),
    createdAt: timestamp('created_at', tz).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', tz).notNull().defaultNow(),
  },
  (t) => [index('canvas_style_company_idx').on(t.companyId, t.createdAt)],
)

// I — coletas (20261026000701_coletas.sql): itens brutos de cada coleta de posts, 30 dias; só workers gravam.
export const JOB_ITEM_FATES = ['new', 'existing', 'skipped_old', 'skipped_pinned'] as const
export const JOB_ITEM_SOURCES = ['apify', 'official'] as const

export const jobItem = pgTable(
  'job_item',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => company.id, { onDelete: 'cascade' }),
    jobId: uuid('job_id').notNull(),
    position: integer('position').notNull(),
    externalId: text('external_id'),
    postId: uuid('post_id'),
    fate: text('fate', { enum: JOB_ITEM_FATES }).notNull(),
    raw: jsonb('raw').notNull(),
    source: text('source', { enum: JOB_ITEM_SOURCES }).notNull(),
    createdAt: timestamp('created_at', tz).notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.companyId, t.jobId], foreignColumns: [job.companyId, job.id] }).onDelete('cascade'),
    foreignKey({ columns: [t.companyId, t.postId], foreignColumns: [post.companyId, post.id] }).onDelete('set null'),
    index('job_item_job_idx').on(t.jobId, t.position),
    index('job_item_created_idx').on(t.createdAt),
    index('job_item_post_id_idx').on(t.postId),
  ],
)

// Custos (20261028000100_custos.sql): um evento por chamada paga ao Gemini ou ao Apify. Só os workers
// gravam; o superadmin lê pelas funções admin_usage_*. Sem FK para job/post/conta (o custo fica).
export const usageEvent = pgTable(
  'usage_event',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    createdAt: timestamp('created_at', tz).notNull().defaultNow(),
    companyId: uuid('company_id').references(() => company.id, { onDelete: 'set null' }),
    provider: text('provider', { enum: ['gemini', 'apify'] }).notNull(),
    operation: text('operation', { enum: ['structured', 'search', 'embed', 'actor', 'image'] }).notNull(),
    sku: text('sku').notNull(),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
    cachedTokens: integer('cached_tokens').notNull().default(0),
    searchQueries: integer('search_queries').notNull().default(0),
    images: integer('images').notNull().default(0),
    costUsd: numeric('cost_usd', { precision: 12, scale: 6 }),
    externalId: text('external_id'),
    queue: text('queue'),
    bossJobId: uuid('boss_job_id'),
    jobId: uuid('job_id'),
    postId: uuid('post_id'),
    accountId: uuid('account_id'),
    contentKind: text('content_kind'),
  },
  (t) => [
    index('usage_event_created_idx').on(t.createdAt),
    index('usage_event_company_created_idx').on(t.companyId, t.createdAt),
  ],
)

export const usagePrice = pgTable(
  'usage_price',
  {
    provider: text('provider', { enum: ['gemini', 'apify'] }).notNull(),
    sku: text('sku').notNull(),
    kind: text('kind', { enum: ['input', 'output', 'cached', 'search', 'image'] }).notNull(),
    usdPerUnit: numeric('usd_per_unit', { precision: 18, scale: 12 }).notNull(),
    validFrom: timestamp('valid_from', tz).notNull(),
  },
  (t) => [primaryKey({ columns: [t.provider, t.sku, t.kind, t.validFrom] })],
)

// Base de conhecimento (20261029000100_base_de_conhecimento.sql): artigos, PDFs e páginas lidos uma vez.
export const KNOWLEDGE_STATUSES = ['processing', 'ready', 'failed'] as const
export const KNOWLEDGE_INPUTS = ['url', 'upload'] as const
export const KNOWLEDGE_KINDS = ['pdf', 'html'] as const

export const knowledgeItem = pgTable(
  'knowledge_item',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    companyId: uuid('company_id')
      .notNull()
      .references(() => company.id, { onDelete: 'cascade' }),
    input: text('input', { enum: KNOWLEDGE_INPUTS }).notNull(),
    url: text('url'),
    status: text('status', { enum: KNOWLEDGE_STATUSES }).notNull().default('processing'),
    error: text('error'),
    duplicateOfId: uuid('duplicate_of_id').references((): AnyPgColumn => knowledgeItem.id, { onDelete: 'set null' }),
    kind: text('kind', { enum: KNOWLEDGE_KINDS }),
    title: text('title'),
    authors: text('authors').array().notNull().default(sql`'{}'`),
    year: integer('year'),
    venue: text('venue'),
    doi: text('doi'),
    abstract: text('abstract'),
    content: text('content'),
    contentChars: integer('content_chars'),
    contentTruncated: boolean('content_truncated').notNull().default(false),
    noText: boolean('no_text').notNull().default(false),
    filePath: text('file_path'),
    fileBytes: bigint('file_bytes', { mode: 'number' }),
    contentSha256: text('content_sha256'),
    embedding: vector('embedding', { dimensions: 1536 }),
    jobId: uuid('job_id').references(() => job.id, { onDelete: 'set null' }),
    ...originColumns(),
    createdAt: timestamp('created_at', tz).notNull().defaultNow(),
    processedAt: timestamp('processed_at', tz),
  },
  (t) => [
    unique('knowledge_item_file_path_key').on(t.filePath),
    index('knowledge_item_company_idx').on(t.companyId, t.createdAt),
    uniqueIndex('knowledge_item_sha_key').on(t.companyId, t.contentSha256).where(sql`status = 'ready'`),
    check('knowledge_item_input_check', sql`input in ('url', 'upload')`),
    check('knowledge_item_status_check', sql`status in ('processing', 'ready', 'failed')`),
    check('knowledge_item_kind_check', sql`kind in ('pdf', 'html')`),
    check('knowledge_item_url_check', sql`input = 'upload' or url is not null`),
  ],
)

export const knowledgeFileTrash = pgTable(
  'knowledge_file_trash',
  {
    path: text('path').primaryKey(),
    purgeAfter: timestamp('purge_after', tz).notNull().default(sql`now() + interval '2 hours'`),
  },
  (t) => [index('knowledge_file_trash_purge_idx').on(t.purgeAfter)],
)
