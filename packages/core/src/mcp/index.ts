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
import { getJobTool } from './tools/jobs.js'
import {
  adaptPipelineCardTool,
  createPipelineCardsTool,
  createPipelineCardTool,
  deletePipelineCardTool,
  getPipelineCardTool,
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
import { addSubredditTool, listRedditPostsTool, removeSubredditTool, syncRedditTool } from './tools/reddit.js'
import { getPlaybookTool } from './tools/playbook.js'
import { getWorkspaceTool, listCompaniesTool } from './tools/workspace.js'

export * from './define.js'
export { checkCollectRate, COLLECT_LIMIT_PER_MINUTE } from './rate-limit.js'
export { resolveAccountRef, resolveCreatorRef, resolveSubredditRef } from './refs.js'
export { resolveToolCompany, type CompanyOption } from './company.js'
export {
  CONFIRM_FIRST,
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
export { getPrompt, PromptArgumentError, PROMPTS, type PromptArgument, type PromptDef } from './prompts.js'

/** Todas as tools do MCP, na ordem do `tools/list`. */
export const TOOLS: ToolDef<any, any>[] = [
  getWorkspaceTool,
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
  listRedditPostsTool,
  listPipelineTool,
  getPipelineCardTool,
  getJobTool,
  addAccountTool,
  removeAccountTool,
  syncAccountTool,
  syncProfileTool,
  linkAccountToCreatorTool,
  analyzePostUrlTool,
  reanalyzePostTool,
  deletePostTool,
  addSubredditTool,
  removeSubredditTool,
  syncRedditTool,
  createPipelineCardTool,
  createPipelineCardsTool,
  adaptPipelineCardTool,
  updatePipelineCardTool,
  deletePipelineCardTool,
]
