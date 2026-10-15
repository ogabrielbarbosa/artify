// Prompts do MCP. Módulo puro (sem banco): é o `@repo/core/mcp-prompts`, que o web
// importa para mostrar cada prompt como texto copiável. O texto vem de
// `prompts/*.md`; `{{arg}}` vira o argumento e `{{framework:x}}` o framework
// de `resources/x.md`, embutido para clientes que não leem recursos.
export { clientLabel } from './client-label.js'
import { FRAMEWORK_NAMES, readFramework, readMarkdown, type FrameworkName } from './resources.js'

export type PromptArgument = { name: string; description: string; required: boolean }

/** Argumento com valor fora do formato. */
export class PromptArgumentError extends Error {
  constructor(
    readonly argument: string,
    detail: string,
  ) {
    super(`argumento \`${argument}\`: ${detail}`)
    this.name = 'PromptArgumentError'
  }
}

export type PromptDef = {
  name: string
  title: string
  description: string
  arguments: PromptArgument[]
  /**
   * Texto do prompt com os argumentos aplicados. Opcional ausente → o padrão;
   * obrigatório ausente → o placeholder `<nome>` (a tela de copiar e colar usa assim).
   * Valor fora do formato → `PromptArgumentError`.
   */
  render(args?: Record<string, string | undefined>): string
}

type Parsed = Record<string, string | number | undefined>
type ArgSpec = PromptArgument & { parse?: (raw: string) => string | number }

const int = (min: number, max: number) => (raw: string) => {
  const n = /^\d+$/.test(raw) ? Number(raw) : NaN
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`use um número inteiro de ${min} a ${max}`)
  return n
}

const oneOf =
  (...values: string[]) =>
  (raw: string) => {
    const v = raw.toLowerCase()
    if (!values.includes(v)) throw new Error(`use ${values.map((x) => `\`${x}\``).join(', ')}`)
    return v
  }

function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{\{([a-z_]+)(?::([a-z_]+))?\}\}/g, (match, key: string, sub?: string) => {
    if (key === 'framework' && sub && (FRAMEWORK_NAMES as readonly string[]).includes(sub)) {
      return readFramework(sub as FrameworkName)
    }
    if (key === 'regras' && !sub) return readMarkdown('prompts', '_regras')
    const value = vars[key]
    if (value === undefined || sub) throw new Error(`placeholder ${match} sem valor`)
    return String(value)
  })
}

function definePrompt(p: {
  name: string
  title: string
  description: string
  arguments: ArgSpec[]
  vars(a: Parsed): Record<string, string | number>
}): PromptDef {
  return {
    name: p.name,
    title: p.title,
    description: p.description,
    arguments: p.arguments.map(({ name, description, required }) => ({ name, description, required })),
    render(args = {}) {
      const parsed: Parsed = {}
      for (const spec of p.arguments) {
        const raw = args[spec.name]?.trim()
        if (!raw) {
          parsed[spec.name] = spec.required ? `<${spec.name}>` : undefined
          continue
        }
        try {
          parsed[spec.name] = spec.parse ? spec.parse(raw) : raw
        } catch (err) {
          throw new PromptArgumentError(spec.name, (err as Error).message)
        }
      }
      return fill(readMarkdown('prompts', p.name), p.vars(parsed))
    },
  }
}

const periodoDias: ArgSpec = {
  name: 'periodo_dias',
  description: 'Janela da análise em dias até hoje (padrão 30).',
  required: false,
  parse: int(1, 365),
}

const FONTE = {
  meus: 'os posts da conta própria',
  rivais: 'os posts dos rivais',
  reddit: 'os posts em alta no Reddit',
  todas: 'os posts da conta própria, dos rivais e do Reddit',
} as const

/** Os 7 prompts, na ordem do `prompts/list` (spec §4). */
export const PROMPTS: PromptDef[] = [
  definePrompt({
    name: 'gerar_ideias',
    title: 'Gerar ideias',
    description:
      'Propõe ideias de conteúdo a partir dos posts que mais performaram (seus, de rivais) e do Reddit em alta, ' +
      'com ângulo, hook sugerido, formato e origem; cria na pipeline só as que você aprovar.',
    arguments: [
      {
        name: 'fonte',
        description: 'De onde tirar as ideias: `meus`, `rivais`, `reddit` ou `todas` (padrão).',
        required: false,
        parse: oneOf('meus', 'rivais', 'reddit', 'todas'),
      },
      { name: 'quantidade', description: 'Quantas ideias propor, de 1 a 10 (padrão 5).', required: false, parse: int(1, 10) },
      { name: 'formato', description: '`reel` ou `carousel`; sem ele, o que combinar com cada ideia.', required: false, parse: oneOf('reel', 'carousel') },
    ],
    vars(a) {
      const fonte = (a.fonte as keyof typeof FONTE | undefined) ?? 'todas'
      const kind = fonte === 'meus' ? 'own' : fonte === 'rivais' ? 'rival' : 'all'
      return {
        quantidade: a.quantidade ?? 5,
        fonte_texto: FONTE[fonte],
        formato_texto: a.formato === 'reel' ? 'só reels' : a.formato === 'carousel' ? 'só carrosséis' : 'reel ou carrossel, o que combinar com cada ideia',
        passo_outliers:
          fonte === 'reddit'
            ? 'A fonte é só o Reddit: pule `top_outliers`.'
            : `Chame \`top_outliers\` com \`kind\` \`${kind}\` (padrão: 30 dias, a partir de \`hit\`) para ver os posts que mais passaram da mediana da própria conta.`,
        passo_reddit:
          fonte === 'meus' || fonte === 'rivais'
            ? 'A fonte não inclui o Reddit: pule `list_reddit_posts`.'
            : 'Chame `list_reddit_posts` (padrão: últimas 24 horas) para ver o que está em alta nos subreddits da company; fique com o que é do nicho.',
      }
    },
  }),
  definePrompt({
    name: 'escrever_roteiro_reel',
    title: 'Escrever roteiro de reel',
    description:
      'Escreve o roteiro de um reel da pipeline com a fórmula de hook em 3 passos, a regra das 3 batidas e os 6 ' +
      'checkpoints; salva no card (status `script`) depois da sua aprovação.',
    arguments: [{ name: 'card_id', description: 'Id do card da pipeline (de `list_pipeline`).', required: true }],
    vars: (a) => ({ card_id: a.card_id! }),
  }),
  definePrompt({
    name: 'escrever_carrossel',
    title: 'Escrever carrossel',
    description:
      'Escreve um carrossel da pipeline slide a slide (gancho, valor, CTA); salva no card (status `script`) depois da sua aprovação.',
    arguments: [
      { name: 'card_id', description: 'Id do card da pipeline (de `list_pipeline`).', required: true },
      { name: 'slides', description: 'Número de slides, de 3 a 20 (padrão 7).', required: false, parse: int(3, 20) },
    ],
    vars: (a) => ({ card_id: a.card_id!, slides: a.slides ?? 7 }),
  }),
  definePrompt({
    name: 'analisar_meu_conteudo',
    title: 'Analisar meu conteúdo',
    description:
      'Diagnóstico da conta própria no período: visão geral, o que funciona e o que não, melhores horários e 3 recomendações com evidência.',
    arguments: [periodoDias],
    vars(a) {
      const dias = (a.periodo_dias as number | undefined) ?? 30
      return { periodo_dias: dias, periodo_horarios: Math.max(dias, 90) }
    },
  }),
  definePrompt({
    name: 'analisar_rivais',
    title: 'Analisar rivais',
    description:
      'Mostra o que funciona para os rivais, compara com a conta própria e aponta as lacunas e os hooks para adaptar.',
    arguments: [
      { name: 'rival', description: 'Um rival só (@ ou id); sem ele, todos os rivais cadastrados.', required: false },
      periodoDias,
    ],
    vars(a) {
      const rival = a.rival as string | undefined
      const at = rival && !rival.startsWith('@') && !/^[0-9a-f-]{36}$/i.test(rival) ? `@${rival}` : rival
      return {
        periodo_dias: (a.periodo_dias as number | undefined) ?? 30,
        rival_texto: at ? `o rival ${at}` : 'os rivais cadastrados',
        passo_rival: at ? ` Confira que ${at} está entre eles; se não estiver, ofereça cadastrá-lo e pare.` : '',
        filtro_rival: at
          ? ` Fique só com os posts de ${at}; se vierem poucos, use \`list_posts\` com \`account\` ${at} e \`sort\` \`outlier\`.`
          : '',
      }
    },
  }),
  definePrompt({
    name: 'pesquisa_do_dia',
    title: 'Pesquisa do dia',
    description:
      'Lê o Reddit em alta nas últimas 24 horas, filtra pelo nicho e traz as 5 melhores pautas; oferece criar os cards na pipeline.',
    arguments: [],
    vars: () => ({}),
  }),
  definePrompt({
    name: 'descobrir_rivais',
    title: 'Descobrir rivais',
    description:
      'Sugere perfis do Instagram do mesmo nicho para acompanhar como rivais e cadastra os que você aprovar.',
    arguments: [
      { name: 'quantidade', description: 'Quantos perfis sugerir, de 1 a 20 (padrão 5).', required: false, parse: int(1, 20) },
    ],
    vars: (a) => ({ quantidade: a.quantidade ?? 5 }),
  }),
]

export const getPrompt = (name: string): PromptDef | undefined => PROMPTS.find((p) => p.name === name)
