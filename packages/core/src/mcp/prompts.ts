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
  /** Uma frase "Use quando…": em que situação o assistente deve seguir este playbook. */
  whenToUse: string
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

type Plataforma = 'instagram' | 'linkedin'
const REDE_NOME: Record<Plataforma, string> = { instagram: 'Instagram', linkedin: 'LinkedIn' }

const plataformaArg: ArgSpec = {
  name: 'plataforma',
  description:
    'Rede do conteúdo: `instagram` ou `linkedin`. Sem ela vale a única rede conectada; com duas, o assistente pergunta qual.',
  required: false,
  parse: oneOf('instagram', 'linkedin'),
}

/** Seções "## Rede: X" de `_redes.md`, na ordem do arquivo. */
function secoesRede(only?: Plataforma): string {
  const secoes = readMarkdown('prompts', '_redes').split(/^(?=## Rede: )/m)
  return secoes.filter((s) => !only || s.startsWith(`## Rede: ${REDE_NOME[only]}`)).map((s) => s.trim()).join('\n\n')
}

/**
 * O prompt não lê o workspace ao renderizar (é texto puro, copiado também na tela /conectar): com a rede
 * dada, manda passar `platform`; sem ela, manda ler `platforms` no `get_workspace` e perguntar se houver duas.
 */
function blocoRede(p?: Plataforma): string {
  if (p) {
    return (
      `## Rede\n\nRede escolhida: ${REDE_NOME[p]}. Em todas as tools que aceitam, passe \`platform: "${p}"\` ` +
      '(listas de contas e posts, outliers, horários, resumo da conta e pipeline). Confira em `platforms`, no `get_workspace`, ' +
      'que a rede está conectada; se não estiver, avise e pare.\n\n' +
      secoesRede(p)
    )
  }
  return (
    '## Rede\n\nA pessoa não escolheu a rede. Veja `platforms` no `get_workspace`: com uma rede só, trabalhe nela. ' +
    'Com duas redes, pergunte "Instagram ou LinkedIn?" antes de continuar e espere a resposta (só trabalhe nas duas ' +
    'juntas se a pessoa pedir). Com a rede definida, passe `platform` (`instagram` ou `linkedin`) em todas as tools ' +
    'que aceitam.\n\n' +
    secoesRede()
  )
}

/** Com o card dado e sem `plataforma`, a rede é a do card: nada de perguntar. */
function blocoRedeDoCard(card: string): string {
  return (
    `## Rede\n\nA rede é a do card \`${card}\`: leia o \`platform\` dele no \`get_pipeline_card\` e trabalhe nessa rede, sem perguntar. ` +
    'Passe esse `platform` em todas as tools que aceitam (outliers, busca, pipeline) e confira em `platforms`, no `get_workspace`, que a rede está conectada; ' +
    'se não estiver, avise e pare.\n\n' +
    secoesRede()
  )
}

const porRede = <T>(p: Plataforma | undefined, v: { instagram: T; linkedin: T; ambas: T }): T => (p ? v[p] : v.ambas)

function redeVars(a: Parsed) {
  const p = a.plataforma as Plataforma | undefined
  return {
    rede: blocoRede(p),
    rede_curta: p ? REDE_NOME[p] : 'Instagram ou LinkedIn, conforme a rede escolhida',
  }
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
  whenToUse: string
  arguments: ArgSpec[]
  vars(a: Parsed): Record<string, string | number>
}): PromptDef {
  return {
    name: p.name,
    title: p.title,
    description: p.description,
    whenToUse: p.whenToUse,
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

const FORMATOS = ['reel', 'carousel', 'text', 'image', 'document', 'video'] as const
const FORMATOS_DA_REDE: Record<Plataforma, readonly string[]> = {
  instagram: ['reel', 'carousel'],
  linkedin: ['text', 'image', 'document', 'video'],
}
const FORMATO_SO: Record<string, string> = {
  reel: 'só reels',
  carousel: 'só carrosséis',
  text: 'só posts de texto',
  image: 'só posts de imagem',
  document: 'só documentos (carrossel em PDF)',
  video: 'só vídeos',
}

/** Formato tem de existir na rede; sem `plataforma`, o formato decide a rede. */
function checarFormato(plataforma: Plataforma | undefined, formato: string | undefined): Plataforma | undefined {
  if (!formato) return plataforma
  const dona: Plataforma = FORMATOS_DA_REDE.instagram.includes(formato) ? 'instagram' : 'linkedin'
  if (plataforma && plataforma !== dona) {
    throw new PromptArgumentError(
      'formato',
      `\`${formato}\` não existe no ${REDE_NOME[plataforma]}; use ${FORMATOS_DA_REDE[plataforma].map((f) => `\`${f}\``).join(', ')}`,
    )
  }
  return dona
}

/** Framework de hook do LinkedIn: o `hook.md` é de vídeo (falado, 15 palavras, 2 segundos) e não vale para texto. */
const HOOK_LINKEDIN = [
  '## Hook no LinkedIn (texto)',
  '',
  "O hook são as primeiras linhas do post. O feed corta depois de 210 caracteres ou 3 quebras de linha, o que vier primeiro: a promessa e a tensão têm de caber inteiras antes do 'ver mais'.",
  '',
  '1. **Contexto que puxa** (1 linha). Deixa o tema claro: uma dor, um resultado ou uma situação que a pessoa reconhece.',
  '2. **Interrupção** (1 linha). Uma palavra de contraste ("mas", "só que", "até que") que quebra o que ela esperava.',
  '3. **Virada contrária**. A promessa do que vem depois, sem entregar a resposta: quem quer saber clica em ver mais.',
  '',
  'Erros a evitar: abrir com "Hoje quero falar sobre"; começar por hashtag ou por apresentação; demorar para chegar ao tema; frase longa ou vaga; falar de si em vez da dor de quem lê.',
].join('\n')

const FONTE = {
  meus: 'os posts da conta própria',
  rivais: 'os posts dos perfis de inspiração',
  pesquisa: 'as ideias da pesquisa do dia',
  todas: 'os posts da conta própria, dos perfis de inspiração e a pesquisa do dia',
} as const

/** Textos por rede que `gerar_ideias` e `desenvolver_ideia` compartilham. */
const ideiaVars = (p: Plataforma | undefined) => ({
  formato_opcoes: porRede(p, {
    instagram: '`reel` ou `carousel`',
    linkedin: '`text`, `image`, `document` ou `video`',
    ambas: '`reel` ou `carousel` (Instagram); `text`, `image`, `document` ou `video` (LinkedIn)',
  }),
  enquadramentos: porRede(p, {
    instagram: 'demonstração ("olha o que isso faz"), tutorial ("vou te ensinar a... em 30 segundos")',
    linkedin: 'caso real ("o que aconteceu quando fiz X"), tutorial ("como fazer X em 3 passos")',
    ambas:
      'demonstração ("olha o que isso faz") ou caso real ("o que aconteceu quando fiz X", no LinkedIn), ' +
      'tutorial ("vou te ensinar a... em 30 segundos" no Instagram; "como fazer X em 3 passos" no LinkedIn)',
  }),
  dica_demo: porRede(p, {
    instagram: 'Mostrar algo na tela rende mais que só opinar.',
    linkedin: 'Experiência real e número concreto rendem mais que só opinar.',
    ambas: 'No Instagram, mostrar algo na tela rende mais que só opinar; no LinkedIn, experiência real e número concreto.',
  }),
  proximo_prompt: porRede(p, {
    instagram: 'o prompt `escrever_roteiro_reel` ou `escrever_carrossel`',
    linkedin: 'o prompt `escrever_post_linkedin`',
    ambas: 'o prompt `escrever_roteiro_reel` ou `escrever_carrossel` (Instagram) ou `escrever_post_linkedin` (LinkedIn)',
  }),
})

/** Os 9 prompts, na ordem do `prompts/list` (spec §4 e §7.3; `desenvolver_ideia` no spec dos playbooks). */
export const PROMPTS: PromptDef[] = [
  definePrompt({
    name: 'gerar_ideias',
    title: 'Gerar ideias',
    whenToUse:
      'Use quando a pessoa quer ideias novas de conteúdo a partir do que já funcionou: os posts dela, os dos perfis de inspiração ou a pesquisa do dia.',
    description:
      'Propõe ideias de conteúdo a partir dos posts que mais performaram (seus, de perfis de inspiração) e da pesquisa do dia, ' +
      'com ângulo, hook sugerido, formato e origem, no Instagram ou no LinkedIn; cria na pipeline só as que você aprovar.',
    arguments: [
      {
        name: 'fonte',
        description: 'De onde tirar as ideias: `meus`, `rivais` (perfis de inspiração), `pesquisa` (pesquisa do dia) ou `todas` (padrão).',
        required: false,
        parse: oneOf('meus', 'rivais', 'pesquisa', 'todas'),
      },
      { name: 'quantidade', description: 'Quantas ideias propor, de 1 a 10 (padrão 5).', required: false, parse: int(1, 10) },
      {
        name: 'formato',
        description:
          'Instagram: `reel` ou `carousel`. LinkedIn: `text`, `image`, `document` ou `video`. Sem ele, o que combinar com cada ideia.',
        required: false,
        parse: oneOf(...FORMATOS),
      },
      plataformaArg,
    ],
    vars(a) {
      const formato = a.formato as string | undefined
      const plataforma = checarFormato(a.plataforma as Plataforma | undefined, formato)
      const fonte = (a.fonte as keyof typeof FONTE | undefined) ?? 'todas'
      const kind = fonte === 'meus' ? 'own' : fonte === 'rivais' ? 'rival' : 'all'
      return {
        quantidade: a.quantidade ?? 5,
        fonte_texto: FONTE[fonte],
        ...redeVars({ ...a, plataforma }),
        formato_texto: formato
          ? FORMATO_SO[formato]!
          : porRede(plataforma, {
              instagram: 'reel ou carrossel, o que combinar com cada ideia',
              linkedin: 'texto, imagem, documento ou vídeo, o que combinar com cada ideia',
              ambas: 'o que combinar com a rede e com cada ideia',
            }),
        ...ideiaVars(plataforma),
        hook_regra: porRede(plataforma, {
          instagram: 'menos de 15 palavras, seguindo a fórmula abaixo;',
          linkedin:
            "as 2 primeiras linhas do post, inteiras antes do 'ver mais' (até 210 caracteres ou 3 quebras de linha), seguindo a fórmula abaixo adaptada ao texto;",
          ambas:
            "menos de 15 palavras no Instagram; no LinkedIn, as 2 primeiras linhas inteiras antes do 'ver mais' (até 210 caracteres ou 3 quebras de linha). Siga a fórmula abaixo;",
        }),
        hook_framework: porRede(plataforma, {
          instagram: readFramework('hook'),
          linkedin: HOOK_LINKEDIN,
          ambas: `### Instagram\n\n${readFramework('hook')}\n\n### LinkedIn\n\n${HOOK_LINKEDIN}`,
        }),
        passo_outliers:
          fonte === 'pesquisa'
            ? 'A fonte é só a pesquisa do dia: pule `top_outliers`.'
            : `Chame \`top_outliers\` com \`kind\` \`${kind}\` (padrão: 30 dias, a partir de \`hit\`) para ver os posts que mais passaram da mediana da própria conta.`,
        passo_pesquisa:
          fonte === 'meus' || fonte === 'rivais'
            ? 'A fonte não inclui a pesquisa do dia: pule `get_daily_research`.'
            : 'Chame `get_daily_research` para ler as ideias da pesquisa do dia (fontes, porquê e ângulo já avaliados); fique com o que é do nicho e some aos candidatos. Se não houver pesquisa, siga sem ela e avise.',
      }
    },
  }),
  definePrompt({
    name: 'desenvolver_ideia',
    title: 'Desenvolver ideia',
    whenToUse:
      'Use quando a pessoa já tem uma ideia na pipeline e quer pesquisá-la a fundo e desdobrá-la em várias variações, cada uma no seu card.',
    description:
      'Pesquisa a fundo uma ideia da pipeline (na web, se o assistente tiver busca, e na sua biblioteca de posts) e a desdobra ' +
      'em 3 a 5 variações com enquadramentos diferentes; cria um card por variação aprovada, ligado ao card original.',
    arguments: [
      { name: 'card_id', description: 'Id do card da ideia (de `list_pipeline`); sem ele, o assistente lista as ideias para você escolher.', required: false },
      { name: 'variacoes', description: 'Quantas variações propor por ideia, de 3 a 5 (padrão 5).', required: false, parse: int(3, 5) },
      plataformaArg,
    ],
    vars(a) {
      const p = a.plataforma as Plataforma | undefined
      const card = a.card_id as string | undefined
      return {
        variacoes: a.variacoes ?? 5,
        ...redeVars(a),
        ...(card && !p ? { rede: blocoRedeDoCard(card) } : {}),
        ...ideiaVars(p),
        exemplo_evidencia: porRede(p, {
          instagram: '"tutorial com tela, @voce, 5,1× a mediana de views"',
          linkedin: '"caso real com número, @voce, 3,4× a mediana de engajamento"',
          ambas:
            '"tutorial com tela, @voce, 5,1× a mediana de views" no Instagram; "caso real com número, @voce, 3,4× a mediana de engajamento" no LinkedIn',
        }),
        alvo: card ? `a ideia do card \`${card}\`` : 'uma ou mais ideias',
        passo_escolha: card
          ? `A pessoa já escolheu a ideia: use o card \`${card}\`. Siga direto para o passo 3.`
          : 'Chame `list_pipeline` com `status` `idea` (e `platform`, com a rede definida). Mostre as ideias numa lista numerada: ' +
            'título, origem (`source_type`), data (`updated_at`) e se já tem pesquisa (`has_research`); marque as que já são variação ' +
            'de outro card (`parent_card_id`). Pergunte quais a pessoa quer desenvolver (uma ou mais) e espere a resposta.',
        tamanho: porRede(p, {
          instagram: '**Duração ou tamanho alvo:** segundos, no reel; número de slides, no carrossel;',
          linkedin: '**Tamanho alvo:** caracteres, no texto e na imagem; número de slides, no documento; segundos, no vídeo;',
          ambas:
            '**Duração ou tamanho alvo:** segundos (reel ou vídeo), número de slides (carrossel ou documento) ou caracteres (texto do LinkedIn);',
        }),
      }
    },
  }),
  definePrompt({
    name: 'escrever_roteiro_reel',
    title: 'Escrever roteiro de reel',
    whenToUse:
      'Use quando a pessoa quer escrever ou revisar o roteiro de um reel que já está na pipeline.',
    description:
      'Escreve o roteiro de um reel da pipeline com a fórmula de hook em 3 passos, a regra das 3 batidas e os 6 ' +
      'checkpoints; salva no card (status `script`) depois da sua aprovação.',
    arguments: [{ name: 'card_id', description: 'Id do card da pipeline (de `list_pipeline`).', required: true }],
    vars: (a) => ({ card_id: a.card_id! }),
  }),
  definePrompt({
    name: 'escrever_carrossel',
    title: 'Escrever carrossel',
    whenToUse:
      'Use quando a pessoa quer escrever ou revisar um carrossel do Instagram que já está na pipeline.',
    description:
      'Escreve um carrossel da pipeline slide a slide (gancho, valor, CTA); salva no card (status `script`) depois da sua aprovação.',
    arguments: [
      { name: 'card_id', description: 'Id do card da pipeline (de `list_pipeline`).', required: true },
      { name: 'slides', description: 'Número de slides, de 3 a 20 (padrão 7).', required: false, parse: int(3, 20) },
    ],
    vars: (a) => ({ card_id: a.card_id!, slides: a.slides ?? 7 }),
  }),
  definePrompt({
    name: 'escrever_post_linkedin',
    title: 'Escrever post de LinkedIn',
    whenToUse:
      'Use quando a pessoa quer escrever um post ou um documento do LinkedIn, a partir de um tema ou de um card da pipeline.',
    description:
      'Escreve um post de LinkedIn (texto ou documento) com o gancho inteiro antes do \'ver mais\', parágrafos curtos e CTA, ' +
      'usando o seu perfil como autoridade; salva na pipeline (status `script`) depois da sua aprovação.',
    arguments: [
      { name: 'tema', description: 'Assunto do post; sem ele e sem card, o assistente pergunta.', required: false },
      { name: 'card_id', description: 'Id de um card da pipeline (de `list_pipeline`) para escrever ou revisar.', required: false },
      { name: 'formato', description: '`text` (padrão) ou `document` (carrossel em PDF).', required: false, parse: oneOf('text', 'document') },
    ],
    vars(a) {
      const document = a.formato === 'document'
      const tema = a.tema as string | undefined
      const card = a.card_id as string | undefined
      const chavesDoCard = card
        ? 'O formato do card manda: leia o `format` dele e escreva o `content` com as chaves exatas desse formato. ' +
          '`text` → `hook`, `body`, `cta`, `hashtags`; `image` → `hook`, `body`, `cta`, `hashtags`, `image_brief`; ' +
          '`document` → `slides` (lista de `{ title, body }`), `cta`, `caption`; `video` → este prompt não monta o roteiro: use as chaves do ' +
          'prompt `escrever_roteiro_reel` (`spoken_hook`, `on_screen_hook`, `beats`, `cta`, `recording_notes`). ' +
          `Se o \`format\` do card for diferente de ${document ? '`document`' : '`text`'}, siga o do card. `
        : ''
      const formatoTexto = document ? '`document` (slides em PDF)' : '`text`'
      return {
        rede: secoesRede('linkedin'),
        hook_linkedin: HOOK_LINKEDIN,
        o_que: document ? 'um documento (carrossel em PDF)' : 'um post',
        tema_texto: tema ? `"${tema}"` : 'o assunto que o card ou a pessoa indicar',
        formato_texto: formatoTexto,
        passo_entrada:
          `Entrada: ${card ? `o card \`${card}\`` : 'nenhum card informado'}. Com card, chame \`get_pipeline_card\` com o \`card_id\`: leia o título, ` +
          'o `content` que já existir, a origem e a `research` (a pesquisa do card: use os fatos dela). Se a origem for um post, chame `get_post` com o `source_post_id` para ler o texto e a análise ' +
          'e use os fatos dele, nunca placeholders. ' +
          chavesDoCard +
          'Se o card for de outra rede (ex.: um reel), ofereça `adapt_pipeline_card` com `platform` ' +
          '`linkedin` e o formato pedido, e espere a aprovação antes de seguir. Sem card, parta do tema; sem tema, pergunte sobre o que é o post.',
        passo_escrita: document
          ? 'Escreva o documento pelo método do carrossel. Escolha o formato: **Listicle** (padrão: um item por slide, numerado), **Workflow** (um passo por slide), **Resource Reveal** (a visão geral e depois os trechos) ou **Comparison** (antes e depois por slide). De 5 a 7 slides, nunca mais de 8 sem a pessoa pedir: o primeiro é a capa com o gancho escolhido (até 10 palavras, com um número específico) e o último fecha com o CTA, uma pergunta que convida a comentar (sem palavra-gatilho). Nos slides do meio, a mesma estrutura em todos: `title` com o item e `body` com 10 a 15 palavras e uma `**palavra**` de destaque; benefício, não recurso; o real (o número, o nome, o print), nunca um exemplo inventado. Escreva também a `caption`, a legenda do post, com o gancho escolhido nas primeiras linhas, antes do \'ver mais\'.'
          : 'Escreva o post: o gancho escolhido nas primeiras linhas, depois parágrafos de 1 a 2 linhas separados por linha em branco, uma ideia só, frases concretas com a experiência real do perfil, entre 900 e 1.500 caracteres, terminando em um CTA que convida a comentar e 3 a 5 hashtags no fim.',
        passo_salvar: document
          ? `sem card, \`create_pipeline_card\` com \`platform: "linkedin"\`, \`title\`, \`format\` \`document\`, \`status\` \`script\` e \`content\` só com \`caption\`; com card, \`update_pipeline_card\` com o \`card_id\`, \`status\` \`script\` e \`content\` só com \`caption\` (mesclado: só as chaves enviadas mudam). Os \`slides\` (cada um com \`title\` e \`body\`) entram no passo 8, um a um, ao vivo no editor; o CTA vai no último slide, não no \`cta\` do card.`
          : 'sem card, `create_pipeline_card` com `platform: "linkedin"`, `title`, `format` `text`, `status` `script` e `content` com `hook` (as primeiras linhas), `body`, `cta` e `hashtags` (lista); com card, `update_pipeline_card` com o `card_id`, `status` `script` e o `content` nas chaves do `format` do card (mesclado: só as chaves enviadas mudam).',
      }
    },
  }),
  definePrompt({
    name: 'analisar_meu_conteudo',
    title: 'Analisar meu conteúdo',
    whenToUse:
      'Use quando a pessoa quer saber como a própria conta está indo: o que funciona, o que não funciona e quando postar.',
    description:
      'Diagnóstico da conta própria (Instagram ou LinkedIn) no período: visão geral, o que funciona e o que não, melhores horários e 3 recomendações com evidência.',
    arguments: [periodoDias, plataformaArg],
    vars(a) {
      const dias = (a.periodo_dias as number | undefined) ?? 30
      return { periodo_dias: dias, periodo_horarios: Math.max(dias, 90), ...redeVars(a) }
    },
  }),
  definePrompt({
    name: 'analisar_rivais',
    title: 'Analisar perfis de inspiração',
    whenToUse:
      'Use quando a pessoa quer entender o que funciona para os perfis de inspiração e o que dá para adaptar na conta dela.',
    description:
      'Mostra o que funciona para os perfis de inspiração, compara com a conta própria e aponta as lacunas e os hooks para adaptar.',
    arguments: [
      { name: 'rival', description: 'Um perfil de inspiração só (@, link `/in/` ou id); sem ele, todos os acompanhados.', required: false },
      periodoDias,
      plataformaArg,
    ],
    vars(a) {
      const rival = a.rival as string | undefined
      const at = rival && !/^(@|https?:\/\/|www\.|linkedin\.com)/i.test(rival) && !/^[0-9a-f-]{36}$/i.test(rival) ? `@${rival}` : rival
      return {
        ...redeVars(a),
        periodo_dias: (a.periodo_dias as number | undefined) ?? 30,
        rival_texto: at ? `o perfil de inspiração ${at}` : 'os perfis de inspiração acompanhados',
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
    whenToUse:
      'Use quando a pessoa quer pautas do dia a partir do Top 10 da pesquisa do dia (X, Reddit, notícias e GitHub).',
    description:
      'Apresenta o Top 10 da pesquisa do dia (X, Reddit, GitHub e notícias, já avaliado), pergunta quais números viram card e cria na pipeline só os que você aprovar.',
    arguments: [],
    vars: () => ({}),
  }),
  definePrompt({
    name: 'planejar_semana',
    title: 'Planejar a semana',
    whenToUse:
      'Use quando a pessoa quer montar o calendário de publicação: o que sai em cada dia e horário, a partir da pipeline.',
    description:
      'Monta o calendário dos próximos dias com os cards da pipeline, nos melhores horários da conta e alternando os pilares, e grava as datas nos cards que você aprovar.',
    arguments: [
      { name: 'dias', description: 'Quantos dias planejar, de 1 a 31 (padrão 7).', required: false, parse: int(1, 31) },
      plataformaArg,
    ],
    vars(a) {
      return { dias: a.dias ?? 7, ...redeVars(a) }
    },
  }),
  definePrompt({
    name: 'descobrir_rivais',
    title: 'Descobrir perfis de inspiração',
    whenToUse:
      'Use quando a pessoa quer encontrar perfis do nicho para acompanhar como inspiração.',
    description:
      'Sugere perfis do Instagram ou do LinkedIn do mesmo nicho para acompanhar como perfis de inspiração e cadastra os que você aprovar.',
    arguments: [
      { name: 'quantidade', description: 'Quantos perfis sugerir, de 1 a 20 (padrão 10).', required: false, parse: int(1, 20) },
      plataformaArg,
    ],
    vars(a) {
      const p = a.plataforma as Plataforma | undefined
      // B — regra 5/3/2 do curso (micro, macro, outlier) e o mínimo de seguidores por rede.
      const quantidade = (a.quantidade as number | undefined) ?? 10
      const split = splitRivals(quantidade)
      return {
        quantidade,
        micro: split.micro,
        macro: split.macro,
        outlier: split.outlier,
        min_seguidores: porRede(p, {
          instagram: '25 mil',
          linkedin: '10 mil',
          ambas: '25 mil no Instagram, 10 mil no LinkedIn',
        }),
        ...redeVars(a),
        rede_de: porRede(p, { instagram: 'do Instagram', linkedin: 'do LinkedIn', ambas: 'da rede escolhida' }),
        conteudo_frequente: porRede(p, {
          instagram: 'reels ou carrosséis',
          linkedin: 'posts de texto, documentos ou vídeos',
          ambas: 'conteúdo na rede',
        }),
        identificador: porRede(p, {
          instagram: 'o @',
          linkedin: 'o nome, o título profissional e o link `linkedin.com/in/…`',
          ambas: 'o @ (Instagram) ou o nome e o link `linkedin.com/in/…` (LinkedIn)',
        }),
        identificador_arg: porRede(p, { instagram: 'o @', linkedin: 'o link `/in/`', ambas: 'o @ ou o link `/in/`' }),
      }
    },
  }),
]

/**
 * B — divisão dos perfis de inspiração em micro, macro e outlier (regra "5, 3, 2" do curso): piso de
 * 50/30/20% e a sobra distribuída um a um em micro → macro → outlier (10 → 5/3/2; 5 → 3/1/1; 3 → 2/1/0).
 */
export function splitRivals(q: number): { micro: number; macro: number; outlier: number } {
  const out = { micro: Math.floor(q * 0.5), macro: Math.floor(q * 0.3), outlier: Math.floor(q * 0.2) }
  const order = ['micro', 'macro', 'outlier'] as const
  for (let i = 0, left = q - out.micro - out.macro - out.outlier; left > 0; i++, left--) out[order[i % 3]!] += 1
  return out
}

export const getPrompt = (name: string): PromptDef | undefined => PROMPTS.find((p) => p.name === name)
