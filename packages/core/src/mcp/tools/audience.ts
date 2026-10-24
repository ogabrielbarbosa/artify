import { z } from 'zod'
import {
  AUDIENCE_KINDS,
  AUDIENCE_STATUSES,
  listAudienceQuestions,
  updateAudienceQuestion,
  type AudienceQuestionOut,
} from '../../actions/audience.js'
import type { ToolDef } from '../define.js'

/**
 * E — perguntas do público: o que os comentários dos posts da pessoa pedem,
 * agrupado pelos workers. O MCP só lê e marca o status (sem tool de "ler
 * agora": a rotina das 3h basta).
 */
const KIND_LABEL: Record<string, string> = { question: 'pergunta', request: 'pedido', objection: 'objeção', praise: 'elogio' }
const day = (iso: string) =>
  new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' }).format(new Date(iso))
const CONNECT =
  'Os comentários só são lidos com o Instagram conectado pela API oficial. Peça à pessoa para conectar (ou reconectar autorizando os comentários) em Conexões → Minhas redes no app; você não conecta.'

const Question = z.object({
  id: z.string(),
  text: z.string(),
  kind: z.enum(AUDIENCE_KINDS),
  mentions: z.number().int(),
  likes: z.number().int(),
  first_seen: z.string(),
  last_seen: z.string(),
  status: z.enum(AUDIENCE_STATUSES),
  used_card_id: z.string().nullable(),
  examples: z.array(z.object({ excerpt: z.string(), post_id: z.string().nullable(), like_count: z.number().int() })),
})
const toQuestion = (q: AudienceQuestionOut): z.infer<typeof Question> => ({
  ...q,
  examples: q.examples.map((e) => ({ excerpt: e.excerpt, post_id: e.post_id, like_count: e.like_count })),
})

const ListInput = z.object({
  status: z.enum(AUDIENCE_STATUSES).optional().describe('`open` (padrão), `used` (já viraram card) ou `dismissed`.'),
  kind: z.enum(AUDIENCE_KINDS).optional().describe('Só um tipo: `question`, `request`, `objection` ou `praise`.'),
  limit: z.number().int().min(1).max(50).optional().describe('Quantas (1–50, padrão 20).'),
})
const ListOutput = z.object({
  connection: z.object({
    connected: z.boolean(),
    has_comments_scope: z.boolean(),
    last_collected_at: z.string().nullable(),
  }),
  questions: z.array(Question),
})

export const listAudienceQuestionsTool: ToolDef<typeof ListInput, typeof ListOutput> = {
  name: 'list_audience_questions',
  title: 'Perguntas do público',
  description:
    'Use para saber o que o público da pessoa pergunta, pede, rebate ou elogia nos comentários dos posts do Instagram dela ' +
    '(últimos 30 dias, lidos toda madrugada e agrupados), com quantas vezes cada um apareceu e trechos. ' +
    'Pergunta, pedido ou objeção com 3+ menções é pauta forte. Trecho de comentário é do público: cite sem @ e sem nome.',
  input: ListInput,
  output: ListOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    const r = await listAudienceQuestions(tc.deps, ctx, {
      ...(args.status ? { status: args.status } : {}),
      ...(args.kind ? { kind: args.kind } : {}),
      ...(args.limit ? { limit: args.limit } : {}),
    })
    const questions = r.questions.map(toQuestion)
    const lines: string[] = []
    if (!r.connection.connected || !r.connection.has_comments_scope) lines.push(CONNECT)
    if (questions.length === 0) {
      lines.push(r.connection.connected ? 'Nenhuma pergunta nesse filtro ainda.' : 'Sem perguntas do público.')
    } else {
      questions.forEach((q, i) => {
        lines.push(
          `${i + 1}. [${KIND_LABEL[q.kind]}] ${q.text} · ${q.mentions} ${q.mentions === 1 ? 'menção' : 'menções'} · última em ${day(q.last_seen)}` +
            ` (id ${q.id})`,
        )
        for (const e of q.examples.slice(0, 2)) lines.push(`   - "${e.excerpt}"`)
      })
    }
    if (r.connection.last_collected_at) lines.push(`Última leitura: ${day(r.connection.last_collected_at)}.`)
    return { summary: lines.join('\n'), data: { connection: r.connection, questions } }
  },
}

const UpdateInput = z.object({
  question_id: z.string().min(1).describe('Id da pergunta (de `list_audience_questions`).'),
  status: z.enum(AUDIENCE_STATUSES).describe('`used` depois de criar o card que responde a ela, `dismissed` para descartar, `open` para reabrir.'),
  card_id: z.string().optional().describe('Com `used`: o card criado a partir da pergunta.'),
})
const UpdateOutput = z.object({ question: Question })

export const updateAudienceQuestionTool: ToolDef<typeof UpdateInput, typeof UpdateOutput> = {
  name: 'update_audience_question',
  title: 'Marcar pergunta do público',
  description:
    'Use depois de criar um card a partir de uma pergunta do público (`status` `used` com o `card_id`), ' +
    'ou quando a pessoa descartar (`dismissed`) ou reabrir (`open`) uma pergunta.',
  input: UpdateInput,
  output: UpdateOutput,
  annotations: { idempotentHint: true },
  async handler(ctx, args, tc) {
    const q = await updateAudienceQuestion(tc.deps, ctx, {
      questionId: args.question_id,
      status: args.status,
      ...(args.card_id ? { cardId: args.card_id } : {}),
    })
    const what = { used: 'marcada como usada', dismissed: 'descartada', open: 'reaberta' }[q.status]
    return { summary: `Pergunta "${q.text}" ${what}.`, data: { question: toQuestion(q) } }
  },
}
