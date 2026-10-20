import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  vector,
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
export const cardSource = pgEnum('card_source', ['own', 'rival', 'reference', 'reddit', 'free'])
export const jobStatus = pgEnum('job_status', ['queued', 'running', 'succeeded', 'failed'])
export const analysisStatus = pgEnum('analysis_status', ['pending', 'done', 'failed'])
export const origin = pgEnum('origin', ['web', 'mcp', 'automation', 'api'])

export const jobKinds = ['ingest_account', 'sync_account', 'analyze_url', 'sync_reddit', 'reanalyze_post', 'sync_profile'] as const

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
    startedAt: timestamp('started_at', tz),
    finishedAt: timestamp('finished_at', tz),
    ...originColumns(),
  },
  (t) => [
    unique().on(t.companyId, t.id),
    check(
      'job_kind_check',
      sql`kind in ('ingest_account', 'sync_account', 'analyze_url', 'sync_reddit', 'reanalyze_post', 'sync_profile')`,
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
  },
  (t) => [
    unique().on(t.companyId, t.id),
    foreignKey({ columns: [t.companyId, t.postId], foreignColumns: [post.companyId, post.id] }).onDelete('cascade'),
    index('post_snapshot_post_captured_idx').on(t.postId, t.capturedAt),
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
    content: jsonb('content').notNull().default({}),
    research: text('research').notNull().default(''),
    parentCardId: uuid('parent_card_id'),
    publishedPostId: uuid('published_post_id'),
    position: doublePrecision('position').notNull().default(0),
    updatedAt: timestamp('updated_at', tz).notNull().defaultNow(),
    ...originColumns(),
  },
  (t) => [
    unique().on(t.companyId, t.id),
    foreignKey({ columns: [t.companyId, t.sourcePostId], foreignColumns: [post.companyId, post.id] }).onDelete(
      'set null',
    ),
    foreignKey({
      columns: [t.companyId, t.sourceRedditPostId],
      foreignColumns: [redditPost.companyId, redditPost.id],
    }).onDelete('set null'),
    foreignKey({ columns: [t.companyId, t.publishedPostId], foreignColumns: [post.companyId, post.id] }).onDelete(
      'set null',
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
