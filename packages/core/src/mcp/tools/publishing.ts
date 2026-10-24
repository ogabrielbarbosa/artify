import { z } from 'zod'
import { checkPublishable, type PublishPlatform } from '@repo/db/publishing'
import { listCardMedia } from '../../actions/card-media.js'
import { ActionError, isUuid } from '../../actions/deps.js'
import { lockCard } from '../../actions/pipeline.js'
import { cancelPublication, publishNow, schedulePublication } from '../../actions/publishing.js'
import { withUser } from '@repo/db'
import type { ToolDef } from '../define.js'
import { CONFIRM_PUBLISH, FOLLOW_JOB, toSaoPauloIso } from '../format.js'

/**
 * D — publicação pela API oficial. O MCP não anexa mídia (a pessoa sobe no app):
 * lista, agenda, publica e cancela, sempre com confirmação na conversa.
 */
const CardIdInput = z.object({ card_id: z.string().min(1).describe('Id do card (de `list_pipeline`).') })
const PublishStatus = z.enum(['none', 'scheduled', 'publishing', 'published', 'failed'])
const NO_MEDIA = 'Peça à pessoa para subir os arquivos no app, no editor do card (seção Mídia)'

const RULES: Record<string, string> = {
  'instagram/reel': 'Reel: 1 vídeo mp4 ou mov até 50 MB, 3 s a 15 min; capa JPEG opcional.',
  'instagram/carousel': 'Carrossel: 2 a 20 imagens JPEG até 8 MB.',
  'linkedin/text': 'Post de texto: sem mídia.',
  'linkedin/image': 'Imagem: 1 a 20 imagens JPEG ou PNG até 8 MB.',
  'linkedin/video': 'Vídeo: 1 mp4 até 50 MB.',
  'linkedin/document': 'Documento: 1 PDF até 50 MB.',
}

const MediaItem = z.object({
  id: z.string(),
  kind: z.enum(['video', 'image', 'document']),
  mime: z.string(),
  bytes: z.number(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  duration_seconds: z.number().nullable(),
  position: z.number().int(),
  status: z.enum(['pending', 'ready']),
})
const ListMediaOutput = z.object({
  card_id: z.string(),
  items: z.array(MediaItem),
  rules: z.string().describe('O que o formato do card pede.'),
  publishable: z.object({ ok: z.boolean(), problems: z.array(z.string()), warnings: z.array(z.string()) }),
})

export const listCardMediaTool: ToolDef<typeof CardIdInput, typeof ListMediaOutput> = {
  name: 'list_card_media',
  title: 'Ver a mídia do card',
  description:
    'Use para conferir a mídia antes de agendar ou publicar: lista os arquivos (vídeo, imagens, PDF) que a pessoa subiu no card, o que o formato pede ' +
    'e se o card já pode ser publicado (`publishable`). A mídia só sobe pelo app (editor do card); você não anexa arquivos.',
  input: CardIdInput,
  output: ListMediaOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    const media = await listCardMedia(tc.deps, ctx, args.card_id)
    const card = await withUser(tc.deps.sql, ctx.userId, (tx) => lockCard(tx, ctx, args.card_id))
    const items = media.map((m) => ({
      id: m.id,
      kind: m.kind,
      mime: m.mime,
      bytes: m.bytes,
      width: m.width,
      height: m.height,
      duration_seconds: m.durationSeconds === null ? null : Number(m.durationSeconds),
      position: m.position,
      status: m.status,
    }))
    const publishable = checkPublishable(
      { platform: card.platform as PublishPlatform, format: card.format, content: card.content, title: card.title },
      items.map((m) => ({ ...m, durationSeconds: m.duration_seconds })),
    )
    const rules = RULES[`${card.platform}/${card.format}`] ?? ''
    const lines = [
      items.length ? `${items.length} arquivo(s) no card:` : `Card sem mídia. ${NO_MEDIA}.`,
      ...items.map((m) => `- ${m.position + 1}. ${m.kind} ${m.mime}, ${(m.bytes / 1024 / 1024).toFixed(1)} MB${m.status === 'pending' ? ' (enviando)' : ''}`),
      `Regra: ${rules}`,
      publishable.ok ? 'Pode ser publicado.' : `Falta: ${publishable.problems.join('; ')}.`,
      ...publishable.warnings.map((w) => `Aviso: ${w}.`),
    ]
    return { summary: lines.join('\n'), data: { card_id: card.id, items, rules, publishable } }
  },
}

const ScheduleInput = CardIdInput.extend({
  planned_for: z
    .string()
    .optional()
    .describe('Quando publicar (ISO 8601 com fuso, ex. `2026-10-27T18:00:00-03:00`); sem ele, usa o `planned_for` do card.'),
})
const ScheduleOutput = z.object({
  card_id: z.string(),
  publish_status: PublishStatus,
  planned_for: z.string().nullable(),
  warnings: z.array(z.string()),
})

export const schedulePublicationTool: ToolDef<typeof ScheduleInput, typeof ScheduleOutput> = {
  name: 'schedule_publication',
  title: 'Agendar a publicação',
  description:
    'Use para o autor.ai publicar o card sozinho no horário (de 2 minutos a 90 dias a partir de agora), na rede do card, pela ' +
    'conta conectada em Conexões → Minhas redes. Antes, chame `list_card_media` para conferir a mídia. ' +
    CONFIRM_PUBLISH,
  input: ScheduleInput,
  output: ScheduleOutput,
  annotations: { openWorldHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    if (args.planned_for !== undefined && !/(Z|[+-]\d{2}:\d{2})$/.test(args.planned_for)) {
      throw new ActionError('invalid_args', 'planned_for precisa do fuso, ex. 2026-10-27T18:00:00-03:00')
    }
    const { card, warnings } = await schedulePublication(tc.deps, ctx, args.card_id, {
      ...(args.planned_for !== undefined ? { plannedFor: args.planned_for } : {}),
    })
    const planned = toSaoPauloIso(card.plannedFor)
    const lines = [`Agendado: "${card.title}" sai em ${planned} (${card.platform}/${card.format}).`, ...warnings.map((w) => `Aviso: ${w}.`)]
    return {
      summary: lines.join('\n'),
      data: { card_id: card.id, publish_status: card.publishStatus, planned_for: planned, warnings },
    }
  },
}

/**
 * Sem `force`: depois de `publish_unconfirmed` (pode ter saído), só a pessoa
 * libera a nova tentativa, no app, marcando que conferiu o perfil. O modelo
 * nunca pula essa checagem.
 */
const PublishInput = CardIdInput
const PublishOutput = z.object({ card_id: z.string(), publish_status: PublishStatus, job_id: z.string() })

export const publishNowTool: ToolDef<typeof PublishInput, typeof PublishOutput> = {
  name: 'publish_now',
  title: 'Publicar agora',
  description:
    'Use para publicar o card agora na rede do card, pela conta conectada. Antes, chame `list_card_media` para conferir a mídia. ' +
    'Se a última tentativa ficou sem confirmação (`publish_unconfirmed`), não insista: peça para a pessoa conferir o perfil e tentar de novo no app. ' +
    `Acompanhe com \`get_job\`. ${CONFIRM_PUBLISH}`,
  input: PublishInput,
  output: PublishOutput,
  annotations: { destructiveHint: true, openWorldHint: true },
  async handler(ctx, args, tc) {
    if (!isUuid(args.card_id)) throw new ActionError('not_found')
    const { card, jobId } = await publishNow(tc.deps, ctx, args.card_id)
    return {
      summary: `Publicando "${card.title}" no ${card.platform === 'instagram' ? 'Instagram' : 'LinkedIn'}. Job ${jobId}; ${FOLLOW_JOB}.`,
      data: { card_id: card.id, publish_status: card.publishStatus, job_id: jobId },
    }
  },
}

const CancelOutput = z.object({ card_id: z.string(), publish_status: PublishStatus })

export const cancelPublicationTool: ToolDef<typeof CardIdInput, typeof CancelOutput> = {
  name: 'cancel_publication',
  title: 'Cancelar o agendamento',
  description:
    'Use para tirar um card do agendamento (ou limpar uma publicação que falhou). Não desfaz um post já publicado na rede.',
  input: CardIdInput,
  output: CancelOutput,
  annotations: { idempotentHint: true },
  async handler(ctx, args, tc) {
    const { card } = await cancelPublication(tc.deps, ctx, args.card_id)
    return {
      summary: `Agendamento de "${card.title}" cancelado; o card continua na pipeline.`,
      data: { card_id: card.id, publish_status: card.publishStatus },
    }
  },
}
