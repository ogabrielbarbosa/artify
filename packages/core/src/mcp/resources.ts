// Recursos do MCP. Módulo puro (sem banco): o texto dos frameworks também entra
// embutido nos prompts, e o `@repo/core/mcp-prompts` é importado pelo web.
// O `autor://workspace` é lido em `tools/workspace.ts` (`readWorkspaceResource`).
import { MARKDOWN } from './markdown.generated.js'

export const FRAMEWORK_NAMES = ['hook', 'roteiro', 'carrossel', 'checklist'] as const
export type FrameworkName = (typeof FRAMEWORK_NAMES)[number]

export type ResourceDef = {
  uri: string
  name: string
  title: string
  description: string
  mimeType: string
}

export const WORKSPACE_URI = 'autor://workspace'

const FRAMEWORK_META: Record<FrameworkName, { title: string; description: string }> = {
  hook: { title: 'Framework de hook', description: 'Fórmula de hook em 3 passos e os 4 erros de hook.' },
  roteiro: {
    title: 'Framework de roteiro',
    description: 'Estrutura de roteiro de reel, regra das 3 batidas, rehook e os 6 checkpoints.',
  },
  carrossel: { title: 'Framework de carrossel', description: 'Estrutura de carrossel, slide a slide.' },
  checklist: { title: 'Checklist de validação', description: 'Checklist para rodar antes de entregar roteiro ou carrossel.' },
}

/** Os 5 recursos, na ordem do `resources/list`. */
export const RESOURCES: ResourceDef[] = [
  {
    uri: WORKSPACE_URI,
    name: 'workspace',
    title: 'Workspace',
    description:
      'O mesmo conteúdo de `get_workspace`: company, redes conectadas, perfis da pessoa por rede, perfis de inspiração (acompanhados por pessoa e só analisados), subreddits, jobs em andamento e pipeline.',
    mimeType: 'application/json',
  },
  ...FRAMEWORK_NAMES.map((name) => ({
    uri: `autor://frameworks/${name}`,
    name: `framework-${name}`,
    ...FRAMEWORK_META[name],
    mimeType: 'text/markdown',
  })),
]

/**
 * Texto de um `.md` de `src/mcp/{prompts,resources}`, embutido no build
 * (`markdown.generated.ts`): sem `fs`, o mesmo em `src`, no `dist` e no bundle do web.
 */
export function readMarkdown(dir: 'prompts' | 'resources', name: string): string {
  const text = MARKDOWN[`${dir}/${name}`]
  if (text === undefined) throw new Error(`markdown ${dir}/${name}.md não existe`)
  return text
}

export const readFramework = (name: FrameworkName): string => readMarkdown('resources', name)

/** Texto de um recurso de framework pela URI; `undefined` se a URI não for de framework. */
export function readFrameworkResource(uri: string): { uri: string; mimeType: string; text: string } | undefined {
  const name = uri.startsWith('autor://frameworks/') ? uri.slice('autor://frameworks/'.length) : null
  if (!name || !(FRAMEWORK_NAMES as readonly string[]).includes(name)) return undefined
  return { uri, mimeType: 'text/markdown', text: readFramework(name as FrameworkName) }
}
