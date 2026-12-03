export * from './config.js'
export { QUEUES } from './queues.js'
export { createUsageRecorder, type UsageRecorder } from './usage/record.js'
export { runWithUsageContext } from './usage/context.js'
export type { AnalyzePostData, Enqueue, JobDeps, JobOrigin, QueueName } from './deps.js'
export { createJob, failJob, incrementProgress, startJob, type JobKind } from './store/jobs.js'
export { insertAccountSnapshot, upsertPosts } from './store/posts.js'
export { ingestAccount, type AccountJobData } from './handlers/ingest-account.js'
export { refreshProfile } from './handlers/profile.js'
export {
  AVATAR_BUCKET,
  AVATAR_MAX_BYTES,
  AVATAR_TIMEOUT_MS,
  createAvatarStore,
  type AvatarStore,
} from './avatars.js'
export { syncAccount } from './handlers/sync-account.js'
export { syncProfile } from './handlers/sync-profile.js'
export { dailyComments, dailyProfiles, dailySync } from './handlers/daily.js'
export { dailyResearch, researchDay, type ResearchJobData } from './handlers/research.js'
export { analyzeUrl, type AnalyzeUrlData } from './handlers/analyze-url.js'
export { reanalyzePost, type ReanalyzePostData } from './handlers/reanalyze-post.js'
export { DownloadError, downloadToTemp } from './media.js'
export { ReelAnalysis, SlidesAnalysis } from './analysis/schemas.js'
export { analyzeReel, analyzeSlides } from './analysis/analyze.js'
export { analyzePost, markAnalysisFailed } from './handlers/analyze-post.js'
export { bossEnqueue, createBoss, createQueues, registerWorkers, scheduleCrons } from './boss.js'
export {
  createJobsPort,
  enqueueAnalyzeUrl,
  enqueueIngest,
  enqueueJob,
  enqueueReanalyze,
  enqueueResearch,
  enqueueSync,
  enqueueSyncProfile,
  enqueueVoiceGuide,
  enqueueCollectComments,
  enqueueRenderCarousel,
  enqueueCollectKnowledge,
  enqueueCanvasImage,
  enqueueMatchLinkedIn,
  type EnqueueDeps,
} from './enqueue.js'
// B — configurar uma vez: guia de voz
export { voiceGuide, type VoiceGuideJobData, type VoiceGuideResult } from './handlers/voice-guide.js'
export { countTextPosts, voiceGuideDue } from './voice/due.js'
export { VoiceGuideOutput } from './voice/schema.js'

// D — conexão oficial e publicação
export {
  configureConnectionKeys,
  connectionKeysConfigured,
  ConnectionKeyError,
  currentKeyId,
  type TokenAad,
} from './connections/crypto.js'
export {
  OAuthStateError,
  peekConnectionState,
  signConnectionState,
  STATE_TTL_SECONDS,
  verifyConnectionState,
  type OAuthPayload,
} from './connections/oauth-state.js'
export {
  canPublishWith,
  completeConnection,
  ConnectionFlowError,
  type ConnectionDeps,
  type ConnectionFlowCode,
  type ConnectionIdentity,
} from './connections/complete.js'
export {
  disconnectByAppScopedUser,
  disconnectConnection,
  attachConnectionAccount,
  getConnectionToken,
  getDataDeletion,
  recordDataDeletion,
  type DataDeletion,
  reportConnectionFailure,
  safeErrorText,
  type ConnectionToken,
} from './connections/store.js'
export { matchLinkedInProfile, type MatchLinkedInData } from './connections/match-linkedin.js'
export { refreshConnections, type RefreshResult } from './connections/refresh.js'
export {
  CARD_MEDIA_BUCKET,
  CARD_MEDIA_FETCH_TTL_SECONDS,
  CARD_MEDIA_UPLOAD_TTL_SECONDS,
  cardMediaPath,
  createCardMediaStore,
  storeCardMedia,
  type CardMediaStore,
} from './card-media.js'
export { cleanupCardMedia } from './handlers/card-media-cleanup.js'
export {
  cancelPublish,
  markPublishFailed,
  PublishStateError,
  requestPublish,
  schedulePublish,
  type PublishCardData,
  type PublishErrorCode,
} from './publishing/transitions.js'
export { publishCard, PublishFailure, type PublisherCtx, type PublishResult } from './publishing/publish-card.js'
export { linkPublishedCards } from './publishing/link.js'
export { MISSED_SCHEDULE_MESSAGE, publishDue } from './publishing/publish-due.js'
// C2 — métricas oficiais do Instagram
export { dailyOfficialInsights } from './handlers/daily.js'
export {
  INSIGHTS_SCOPE,
  officialInsights,
  type OfficialInsightsData,
  type OfficialInsightsResult,
} from './handlers/official-insights.js'
// E — comentários e carrossel
export { collectComments, type CollectCommentsData } from './handlers/collect-comments.js'
export { clusterComments, CommentClusters } from './comments/cluster.js'
export { authorHash, discardReason, normalizeKeyword, type DiscardReason } from './comments/filter.js'
export { renderCarousel, type RenderCarouselData } from './handlers/render-carousel.js'

// I — coletas: cancelar e itens brutos
export { cancelJob } from './cancel.js'
export { isCanceled } from './store/jobs.js'
export { saveJobItems, boundedRaw, type JobItem, type JobItemFate } from './store/job-items.js'
export { cleanupJobItems } from './handlers/job-item-cleanup.js'
// Base de conhecimento
export { collectKnowledge, realDocuments, type CollectKnowledgeData, type DocumentsPort } from './handlers/collect-knowledge.js'
export { cleanupKnowledgeFiles } from './handlers/knowledge-cleanup.js'
// Canva com imagens
export {
  canvasImage,
  realImages,
  type CanvasImageApplyResult,
  type CanvasImageData,
  type ImagesPort,
} from './handlers/canvas-image.js'
