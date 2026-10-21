import { z } from 'zod'
import { ActionError } from '../../actions/deps.js'
import type { ToolDef } from '../define.js'
import { PromptArgumentError, PROMPTS } from '../prompts.js'

const names = PROMPTS.map((p) => p.name) as [string, ...string[]]

/** Uma linha "- `nome`: quando usar" por playbook, na ordem de `PROMPTS`. */
export const playbookCatalog = (): string => PROMPTS.map((p) => `- \`${p.name}\`: ${p.whenToUse}`).join('\n')

const GetPlaybookInput = z.object({
  name: z.enum(names).describe('Nome do playbook (veja a lista na descrição da tool).'),
  args: z
    .record(z.string(), z.union([z.string(), z.number()]))
    .optional()
    .describe('Argumentos do playbook, quando ele pedir (ex.: `{ "card_id": "…" }`).'),
})
const GetPlaybookOutput = z.object({ name: z.string(), title: z.string(), text: z.string() })

export const getPlaybookTool: ToolDef<typeof GetPlaybookInput, typeof GetPlaybookOutput> = {
  name: 'get_playbook',
  title: 'Ler um playbook',
  description:
    'Chame ANTES de gerar ideias, roteiros ou análises para ler o passo a passo completo de um método do autor.ai, ' +
    'e siga o texto devolvido à risca. Playbooks:\n' +
    playbookCatalog(),
  input: GetPlaybookInput,
  output: GetPlaybookOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  companyFree: true,
  async handler(_ctx, { name, args }) {
    const def = PROMPTS.find((p) => p.name === name)!
    const given: Record<string, string> = Object.fromEntries(
      Object.entries(args ?? {}).map(([k, v]) => [k, String(v)]),
    )
    const valid = def.arguments.map((a) => a.name)
    const unknown = Object.keys(given).filter((k) => !valid.includes(k))
    if (unknown.length) {
      const known = valid.length ? `argumentos válidos: ${valid.join(', ')}` : 'este playbook não recebe nenhum argumento'
      throw new ActionError('invalid_args', `argumento desconhecido: ${unknown.join(', ')} (${known})`)
    }
    for (const a of def.arguments) {
      if (a.required && !given[a.name]?.trim()) throw new ActionError('missing_argument', a.name)
    }
    let text: string
    try {
      text = def.render(given)
    } catch (err) {
      if (err instanceof PromptArgumentError) throw new ActionError('invalid_args', err.message)
      throw err
    }
    return { summary: text, data: { name: def.name, title: def.title, text } }
  },
}
