import { z } from 'zod'
import { renderCarousel } from '../../actions/carousel.js'
import type { ToolDef } from '../define.js'
import { FOLLOW_JOB } from '../format.js'

/** E — carrossel desenhado: o autor.ai desenha os slides do card por template (nunca IA de imagem). */
const Input = z.object({
  card_id: z.string().min(1).describe('Id do card de carrossel (Instagram) ou documento (LinkedIn).'),
  template: z
    .string()
    .min(1)
    .optional()
    .describe('Nome do template da pessoa, o id, `classico` ou `tweet`; sem ele, o template do card (ou o padrão da pessoa).'),
  replace: z.boolean().optional().describe('`true` para substituir imagens que a pessoa subiu à mão no card.'),
})
const Output = z.object({ job_id: z.string(), slide_count: z.number().int(), template: z.enum(['classico', 'tweet']) })

export const TEMPLATE_PT = { classico: 'clássico', tweet: 'tweet' } as const

export const renderCarouselTool: ToolDef<typeof Input, typeof Output> = {
  name: 'render_carousel',
  title: 'Gerar as imagens do carrossel',
  description:
    'Use para desenhar as imagens dos slides de um card de carrossel (Instagram) ou documento (LinkedIn) depois que os slides ' +
    'estiverem escritos e aprovados: o autor.ai gera os JPEGs 1080×1350 (e o PDF do documento) num layout fixo com a marca da ' +
    'pessoa, no template do card. Só passe `template` se a pessoa pedir outro. Se o card tiver imagens subidas à mão, só com `replace` e com o "sim" dela.',
  input: Input,
  output: Output,
  annotations: { idempotentHint: true },
  async handler(ctx, args, tc) {
    const r = await renderCarousel(tc.deps, ctx, {
      cardId: args.card_id,
      ...(args.template ? { template: args.template } : {}),
      ...(args.replace !== undefined ? { replace: args.replace } : {}),
    })
    return {
      summary:
        `Gerando ${r.slideCount} imagens (template ${TEMPLATE_PT[r.template]}). Acompanhe com \`get_job\` (job ${r.jobId}; ${FOLLOW_JOB}); ` +
        'a pessoa vê e baixa as imagens no card do app.',
      data: { job_id: r.jobId, slide_count: r.slideCount, template: r.template },
    }
  },
}
