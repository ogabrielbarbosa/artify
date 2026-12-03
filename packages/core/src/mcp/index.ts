import {
  createCanvasTool,
  editCanvasTool,
  getCanvasKitTool,
  removeCanvasPageTool,
  reorderCanvasPagesTool,
  setCanvasImageTool,
  setCanvasPageTool,
} from './tools/canvas.js'
import { renderCarouselTool } from './tools/carousel.js'
import {
  getCarouselKitTool,
  removeCarouselSlideTool,
  reorderCarouselSlidesTool,
  setCarouselDesignTool,
  setCarouselOutlineTool,
  setCarouselSlideTool,
} from './tools/carousel-editor.js'
import { listAudienceQuestionsTool, updateAudienceQuestionTool } from './tools/audience.js'
import type { ToolDef } from './define.js'
import {
  addAccountTool,
  getAccountOverviewTool,
  listAccountsTool,
  removeAccountTool,
  syncAccountTool,
  syncProfileTool,
} from './tools/accounts.js'
import { listCreatorsTool, linkAccountToCreatorTool } from './tools/creators.js'
import { cancelJobTool, getJobTool } from './tools/jobs.js'
import {
  adaptPipelineCardTool,
  createPipelineCardsTool,
  createPipelineCardTool,
  deletePipelineCardTool,
  getPipelineCardTool,
  getPipelineResultsTool,
  listPipelineTool,
  updatePipelineCardTool,
} from './tools/pipeline.js'
import {
  analyzePostUrlTool,
  deletePostTool,
  getPostTool,
  listPostsTool,
  postingTimePerformanceTool,
  reanalyzePostTool,
  searchPostsTool,
  topOutliersTool,
} from './tools/posts.js'
import { getDailyResearchTool, runDailyResearchTool } from './tools/research.js'
import { getPlaybookTool } from './tools/playbook.js'
import { getWorkspaceTool, listCompaniesTool } from './tools/workspace.js'
import { getContentBriefTool, saveContentBriefTool, searchHooksTool } from './tools/hooks.js'
import {
  BusinessProfileOutput,
  getBusinessProfileTool,
  regenerateVoiceGuideTool,
  updateBusinessProfileTool,
} from './tools/business-profile.js'
// D — conexão oficial e publicação
import { cancelPublicationTool, listCardMediaTool, publishNowTool, schedulePublicationTool } from './tools/publishing.js'
import {
  addKnowledgeLinkTool,
  deleteKnowledgeItemTool,
  getKnowledgeItemTool,
  listKnowledgeTool,
  searchKnowledgeTool,
} from './tools/knowledge.js'

export * from './define.js'
export { checkCollectRate, COLLECT_LIMIT_PER_MINUTE } from './rate-limit.js'
export { resolveAccountRef, resolveCreatorRef } from './refs.js'
export { resolveToolCompany, type CompanyOption } from './company.js'
export {
  CONFIRM_FIRST,
  CONFIRM_PUBLISH,
  decodeCursor,
  encodeCursor,
  FOLLOW_JOB,
  metricFields,
  metricWithReason,
  NullReason,
  toSaoPauloIso,
  toolErrorMessage,
  type ToolErrorCode,
} from './format.js'
export { createGetJobTool, MAX_JOB_WAIT_MS, type GetJobOptions } from './tools/jobs.js'
export { OUTLIER_TIERS, PostSummary, selectPostSummaries } from './tools/posts.js'
export {
  getWorkspace,
  readWorkspaceResource,
  summarizeWorkspace,
  WorkspaceOutput,
  type Workspace,
} from './tools/workspace.js'
export {
  FRAMEWORK_NAMES,
  readFramework,
  readFrameworkResource,
  RESOURCES,
  WORKSPACE_URI,
  type FrameworkName,
  type ResourceDef,
} from './resources.js'
export { playbookCatalog } from './tools/playbook.js'
export { BusinessProfileOutput }
export { getPrompt, PromptArgumentError, PROMPTS, type PromptArgument, type PromptDef } from './prompts.js'

/** Todas as tools do MCP, na ordem do `tools/list`. */
export const TOOLS: ToolDef<any, any>[] = [
  getWorkspaceTool,
  getBusinessProfileTool,
  updateBusinessProfileTool,
  getPlaybookTool,
  listCompaniesTool,
  listAccountsTool,
  listCreatorsTool,
  getAccountOverviewTool,
  listPostsTool,
  getPostTool,
  searchPostsTool,
  topOutliersTool,
  postingTimePerformanceTool,
  searchHooksTool,
  getContentBriefTool,
  saveContentBriefTool,
  getDailyResearchTool,
  listPipelineTool,
  getPipelineCardTool,
  // A — ciclo de aprendizado
  getPipelineResultsTool,
  getJobTool,
  // I — coletas
  cancelJobTool,
  addAccountTool,
  removeAccountTool,
  syncAccountTool,
  syncProfileTool,
  runDailyResearchTool,
  linkAccountToCreatorTool,
  analyzePostUrlTool,
  reanalyzePostTool,
  deletePostTool,
  createPipelineCardTool,
  createPipelineCardsTool,
  adaptPipelineCardTool,
  updatePipelineCardTool,
  deletePipelineCardTool,
  // B — configurar uma vez
  regenerateVoiceGuideTool,
  // D — conexão oficial e publicação
  listCardMediaTool,
  schedulePublicationTool,
  publishNowTool,
  cancelPublicationTool,
  // E — comentários e carrossel
  listAudienceQuestionsTool,
  updateAudienceQuestionTool,
  renderCarouselTool,
  // H/I — editor de carrossel (formato único)
  getCarouselKitTool,
  setCarouselOutlineTool,
  setCarouselSlideTool,
  removeCarouselSlideTool,
  reorderCarouselSlidesTool,
  setCarouselDesignTool,
  // Canva (app de desktop)
  getCanvasKitTool,
  createCanvasTool,
  setCanvasPageTool,
  setCanvasImageTool,
  editCanvasTool,
  removeCanvasPageTool,
  reorderCanvasPagesTool,
  // Base de conhecimento
  listKnowledgeTool,
  searchKnowledgeTool,
  getKnowledgeItemTool,
  addKnowledgeLinkTool,
  deleteKnowledgeItemTool,
]
