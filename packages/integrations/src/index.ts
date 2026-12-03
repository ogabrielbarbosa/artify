export { emitUsage, setUsageListener } from './usage.js'
export type { UsageEvent } from './usage.js'
export { APIFY_ACTOR_TIMEOUT_SECS, ApifyRunError, CollectionPausedError, runActor, setCollectionPaused } from './apify/client.js'
export type { RunActor } from './apify/client.js'
export {
  avatarSourceId,
  createInstagramSource,
  normalizeIgPost,
  normalizeIgProfile,
} from './apify/instagram.js'
export { createLinkedInSource, normalizeLiPost, normalizeLiProfile } from './apify/linkedin.js'
export { createLinkedInProfileSearch, linkedinImageId } from './apify/linkedin-search.js'
export type { LinkedInCandidate, LinkedInProfileSearch } from './apify/linkedin-search.js'
export { createPlatforms } from './platforms.js'
export type { Platform, PlatformSource, Platforms, Post, PostFormat, Profile } from './platform.js'
export { createRedditSource, normalizeRedditPost } from './reddit/apify.js'
export type { RedditPost, RedditSource } from './reddit/apify.js'
export { createGemini, EMBEDDING_DIMENSIONS, GEMINI_INLINE_MAX_REQUEST_BYTES, ImageGenerationRefused, ImageModelNotConfigured } from './gemini/client.js'
export type { AI, GeminiOptions, ImageAspect, MediaInput } from './gemini/client.js'
export { createTrendsSource, normalizeTweet, parseGithubTrending } from './trends/source.js'
export type { TrendingRepo, TrendsSource, Tweet } from './trends/source.js'

// D — conexão oficial e publicação
export { instagramError, linkedinError, networkError, OfficialApiError, redactSecrets } from './official/errors.js'
export type { OfficialErrorKind, OfficialPlatform } from './official/errors.js'
export {
  createInstagramOAuth,
  createInstagramOfficial,
  IG_COMMENTS_MAX_PER_MEDIA,
  IG_GRAPH_VERSION,
  INSTAGRAM_PUBLISH_SCOPE,
  INSTAGRAM_SCOPES,
} from './official/instagram.js'
export type {
  IgComment,
  IgContainerInput,
  IgContainerStatus,
  IgIdentity,
  IgMedia,
  IgMediaChild,
  IgProfileStats,
  InstagramOAuth,
  InstagramOfficial,
} from './official/instagram.js'
// C2 — métricas oficiais do Instagram
// F — conta conectada como fonte de posts
export { createInstagramOfficialSource, igMediaToPost } from './official/instagram-source.js'
export type { InstagramOfficialSource } from './official/instagram-source.js'
export { MEDIA_METRICS, mediaMetricsFor, parseInsights, parseUsage, toPostMetrics } from './official/instagram-insights.js'
export type { IgUsage, OfficialPostMetrics } from './official/instagram-insights.js'
export {
  createLinkedInOAuth,
  createLinkedInOfficial,
  escapeLittleText,
  LINKEDIN_API_VERSION,
  LINKEDIN_SCOPES,
} from './official/linkedin.js'
export type {
  LiAssetStatus,
  LiIdentity,
  LinkedInOAuth,
  LinkedInOfficial,
  LiPostInput,
  UploadSource,
} from './official/linkedin.js'

// Base de conhecimento: download seguro e extração de PDF/HTML
export * from './documents/index.js'
export { downloadImage, ImageError } from './images/download-image.js'
export type { ImageErrorCode } from './images/download-image.js'
