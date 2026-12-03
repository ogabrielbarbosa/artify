export * from './context.js'
export * from './normalize.js'
export * from './business-profile.js'
export * from './growth.js'
export {
  ActionError,
  type ActionDeps,
  type ActionErrorCode,
  type AiPort,
  type CanvasImageRequest,
  type CardMediaPort,
  type ImageAspect,
  type KnowledgeFilesPort,
  type JobOrigin,
  type JobsPort,
} from './actions/deps.js'
export { addAccount, analyzePostUrl, ingestAccountNow, removeAccount, syncAccountNow, syncProfileNow, type AccountRow } from './actions/accounts.js'
export { getBusinessProfile, regenerateVoiceGuide, updateBusinessProfile } from './actions/business-profile.js'
export { createCreator, getOrCreateOwnCreator, linkAccountToCreator, removeCreator, updateCreator, type CreatorRow } from './actions/creators.js'
export {
  CARD_FORMATS,
  CarouselContent,
  DocumentContent,
  ImageContent,
  ReelContent,
  TextContent,
  assertFormat,
  parseContent,
  type CardFormat,
} from './actions/pipeline-content.js'
export { logActivity, newSlideId, normalizeSlides, SLIDE_ID, slidesOf, type CardSlide } from './actions/slides.js'
export {
  adaptPipelineCard,
  createPipelineCard,
  createPipelineCards,
  deletePipelineCard,
  MAX_BATCH,
  MAX_RESEARCH,
  reorderPipelineCard,
  updatePipelineCard,
  type CardStatus,
  type PipelineCardRow,
} from './actions/pipeline.js'
export { getDailyResearch, runDailyResearch, type DailyResearch, type DailyResearchSource } from './actions/research.js'
// I — coletas
export { cancelJob, CANCELABLE_JOB_KINDS } from './actions/jobs.js'
export { ARCHETYPE_NAMES } from './research.js'
export { deletePosts, reanalyzePosts, searchPosts, type PostSearchHit } from './actions/posts.js'
export { HOOK_STRUCTURES, searchHooks, type HookRow } from './actions/hooks.js'
export { getContentBriefs, saveContentBrief, type ContentBrief } from './actions/content-brief.js'
// A — ciclo de aprendizado
export {
  CARD_RESULT_COLUMNS,
  cardResultJoin,
  getPipelineResults,
  RESULT_MATURE_DAYS,
  summarizeResults,
  toCardResult,
  type CardResult,
  type CardResultRow,
  type PipelineResults,
  type ResultGroup,
  type ResultRow,
} from './actions/pipeline-results.js'
export {
  deleteCompany,
  updateCompany,
  updateProfile,
  type CompanyRow,
  type ProfileRow,
} from './actions/workspace.js'

// D — conexão oficial e publicação
export {
  disconnectPlatform,
  attachLinkedInProfile,
  linkOwnAccountForConnection,
  prepareConnection,
  type ConnectionIdentityInput,
} from './actions/connections.js'
export {
  completeCardMediaUpload,
  createCardMediaUpload,
  deleteCardMedia,
  listCardMedia,
  reorderCardMedia,
  type CardMediaRow,
} from './actions/card-media.js'
export {
  cancelPublication,
  isPublishStateError,
  publishNow,
  schedulePublication,
  SCHEDULE_MAX_AHEAD_DAYS,
  SCHEDULE_MIN_AHEAD_MS,
} from './actions/publishing.js'
// E — comentários e carrossel
export {
  AUDIENCE_KINDS,
  AUDIENCE_STATUSES,
  collectComments,
  listAudienceQuestions,
  updateAudienceQuestion,
  type AudienceConnection,
  type AudienceExample,
  type AudienceKind,
  type AudienceQuestionOut,
  type AudienceStatus,
} from './actions/audience.js'
export {
  cardRenderInfo,
  renderCarousel,
  type CardRenderInfo,
} from './actions/carousel.js'
export { isSlideCard, lockSlideCard } from './actions/carousel-card.js'
export {
  cardEditorUrl,
  createCarouselFromCard,
  NOE_RULES,
  getCarouselKit,
  removeCarouselSlide,
  reorderCarouselSlides,
  setCarouselMeta,
  setCarouselOutline,
  setCarouselSlide,
  type CarouselKit,
  type EditorSlide,
} from './actions/carousel-editor.js'
export { loadDesignTx, setCarouselDesign } from './actions/carousel-design.js'
export {
  applyCanvasOps,
  assertCanvasExported,
  canvasExportState,
  completeCanvasExport,
  createCanvas,
  deleteCanvasStyle,
  enableCanvas,
  getCanvas,
  getCanvasKit,
  isCanvasFormat,
  listCanvasStyles,
  saveCanvasStyle,
  startCanvasExport,
  type CanvasCardInfo,
  type CanvasExportState,
  type CanvasKit,
  type CanvasWarning,
} from './actions/canvas.js'
export { aspectOf, attachCanvasImage, CANVAS_IMAGE_DAILY_LIMIT, clearCanvasImage, requestCanvasImage, type CanvasImageSource } from './actions/canvas-images.js'
export {
  completeCarouselPhoto,
  createCarouselPhoto,
  deleteCarouselPhoto,
  listCarouselPhotosTx,
  PHOTO_MAX_BYTES,
  PHOTO_PNG_MAX_BYTES,
  type PhotoMime,
} from './actions/carousel-photos.js'
export {
  addKnowledgeLink,
  completeKnowledgeUpload,
  createKnowledgeUpload,
  deleteKnowledgeItem,
  getKnowledgeItem,
  KNOWLEDGE_MAX_BYTES,
  KNOWLEDGE_STATUSES,
  knowledgeFileUrl,
  listKnowledge,
  searchKnowledge,
} from './actions/knowledge.js'
export type { KnowledgeItemRead, KnowledgeListItem, KnowledgeStatus } from './actions/knowledge.js'
