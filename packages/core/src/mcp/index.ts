import type { ToolDef } from './define.js'
import { getWorkspaceTool } from './tools/workspace.js'

export * from './define.js'
export { checkCollectRate, COLLECT_LIMIT_PER_MINUTE } from './rate-limit.js'
export { resolveAccountRef, resolveSubredditRef } from './refs.js'
export { resolveToolCompany, type CompanyOption } from './company.js'
export { toSaoPauloIso, toolErrorMessage, type ToolErrorCode } from './format.js'
export { getWorkspace, summarizeWorkspace, WorkspaceOutput, type Workspace } from './tools/workspace.js'

/** Todas as tools do MCP, na ordem do `tools/list`. */
export const TOOLS: ToolDef<any, any>[] = [getWorkspaceTool]
