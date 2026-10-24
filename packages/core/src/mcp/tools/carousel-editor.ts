import { z } from 'zod'
import { getCarouselKit, removeCarouselSlide, setCarouselSlide } from '../../actions/carousel-editor.js'
import { applyCarouselTemplate, type CarouselTemplateOut } from '../../actions/carousel-templates.js'
import { webUrlOf } from '../../actions/deps.js'
import { ACCENTS, BACKGROUNDS, FONTS } from '@repo/render/hash'
import type { ToolDef } from '../define.js'
import { TEMPLATE_PT } from './carousel.js'

/**
 * H — editor de carrossel: o assistente escreve um slide por chamada e a pessoa,
 * com o editor do app aberto, vê cada um nascer (Realtime da `card_activity`).
 */
const Base = z.enum(['classico', 'tweet'])
const Template = z.object({
  id: z.string(),
  name: z.string(),
  base: Base,
  style: z.object({ background: z.string(), accent: z.string(), font: z.string() }),
  options: z.record(z.string(), z.unknown()),
  is_default: z.boolean(),
  system: z.boolean(),
})
const Slide = z.object({ id: z.string(), position: z.number().int(), title: z.string(), body: z.string() })
const Warning = z.object({ slide: z.number().int(), code: z.string() })
const FitHint = z.object({ title: z.number().int(), body: z.number().int() })

const toTemplate = (t: CarouselTemplateOut): z.infer<typeof Template> => ({
  id: t.id,
  name: t.name,
  base: t.base,
  style: t.style,
  options: { ...t.options },
  is_default: t.is_default,
  system: t.system,
})
const look = (t: CarouselTemplateOut) =>
  `${TEMPLATE_PT[t.base]}, fundo ${BACKGROUNDS[t.style.background].label.toLowerCase()}, destaque ${ACCENTS[t.style.accent].label.toLowerCase()}, fonte ${FONTS[t.style.font].label}`

const KitInput = z.object({
  card_id: z.string().min(1).optional().describe('Card de carrossel (Instagram) ou documento (LinkedIn); sem ele, só os templates e os limites.'),
})
const KitOutput = z.object({
  templates: z.array(Template),
  default_template_id: z.string(),
  fit_hints: z.object({ classico: FitHint, tweet: FitHint }).describe('Caracteres que cabem sem corte por slide, por base.'),
  card: z
    .object({
      id: z.string(),
      title: z.string(),
      platform: z.enum(['instagram', 'linkedin']),
      template: Template,
      slides: z.array(Slide),
      cta: z.string().nullable(),
      caption: z.string().nullable(),
      render: z
        .object({ template: Base, created_at: z.string(), slide_count: z.number().int(), stale: z.boolean(), warnings: z.array(Warning) })
        .nullable(),
      editor_url: z.string(),
    })
    .optional(),
})

export const getCarouselKitTool: ToolDef<typeof KitInput, typeof KitOutput> = {
  name: 'get_carousel_kit',
  title: 'Kit do carrossel',
  description:
    'Use antes de escrever ou revisar os slides de um carrossel (Instagram) ou documento (LinkedIn): devolve os templates ' +
    'da pessoa, quanto texto cabe sem corte em cada um e, com `card_id`, os slides do card com o `id` de cada um e o ' +
    '`editor_url`, o link do editor no app para a pessoa acompanhar ao vivo.',
  input: KitInput,
  output: KitOutput,
  // Não é só leitura: em card antigo grava os ids de slide que faltam (uma vez; depois é igual).
  annotations: { idempotentHint: true },
  async handler(ctx, args, tc) {
    const kit = await getCarouselKit(tc.deps, ctx, { webUrl: webUrlOf(tc.deps), ...(args.card_id ? { cardId: args.card_id } : {}) })
    const lines: string[] = []
    if (kit.card) {
      lines.push(`Peça para a pessoa abrir ${kit.card.editor_url} para acompanhar ao vivo.`)
      lines.push(`Card "${kit.card.title}" (${kit.card.platform}), template ${kit.card.template.name}.`)
      lines.push(
        kit.card.slides.length
          ? `Slides (${kit.card.slides.length}):`
          : 'Sem slides ainda: crie com `set_carousel_slide` (sem `slide_id`), um por chamada.',
      )
      for (const s of kit.card.slides) lines.push(`${s.position}. [${s.id}] ${s.title || '(sem título)'}${s.body ? ` — ${s.body.slice(0, 80)}` : ''}`)
    }
    lines.push('Templates:')
    for (const t of kit.templates) {
      lines.push(`- ${t.name}${t.id === kit.default_template_id ? ' (padrão)' : ''}${t.system ? ' (do sistema)' : ''}: ${look(t)}`)
    }
    lines.push(
      `Cabe sem corte: clássico até ${kit.fit_hints.classico.title} caracteres no título e ${kit.fit_hints.classico.body} no texto; ` +
        `tweet até ${kit.fit_hints.tweet.title} e ${kit.fit_hints.tweet.body}.`,
    )
    return {
      summary: lines.join('\n'),
      data: {
        templates: kit.templates.map(toTemplate),
        default_template_id: kit.default_template_id,
        fit_hints: kit.fit_hints,
        ...(kit.card ? { card: { ...kit.card, template: toTemplate(kit.card.template) } } : {}),
      },
    }
  },
}

const WARN_PT: Record<string, string> = { title_truncated: 'o título', body_truncated: 'o texto', cta_truncated: 'o CTA' }

const SetInput = z.object({
  card_id: z.string().min(1).describe('Card de carrossel ou documento.'),
  slide_id: z.string().optional().describe('Id do slide (do `get_carousel_kit`) para reescrever ou mover; sem ele, cria um slide novo.'),
  position: z.number().int().min(1).optional().describe('Posição 1-based: onde criar o slide novo (padrão: no fim) ou para onde mover.'),
  title: z.string().optional().describe('Título do slide.'),
  body: z.string().optional().describe('Texto do slide; `**trecho**` sai em destaque e linha com "- " vira tópico.'),
})
const SetOutput = z.object({ slide: Slide, total: z.number().int(), fit: z.array(Warning) })

export const setCarouselSlideTool: ToolDef<typeof SetInput, typeof SetOutput> = {
  name: 'set_carousel_slide',
  title: 'Escrever um slide',
  description:
    'Use para escrever o carrossel slide a slide (um por chamada, na ordem): sem `slide_id` cria um slide; com ele, reescreve ' +
    'só os campos enviados ou move com `position`. A pessoa vê cada slide aparecer no editor. Se a resposta trouxer aviso de ' +
    'corte, encurte e chame de novo com o mesmo `slide_id`.',
  input: SetInput,
  output: SetOutput,
  annotations: {},
  async handler(ctx, args, tc) {
    const r = await setCarouselSlide(tc.deps, ctx, {
      cardId: args.card_id,
      ...(args.slide_id !== undefined ? { slideId: args.slide_id } : {}),
      ...(args.position !== undefined ? { position: args.position } : {}),
      ...(args.title !== undefined ? { title: args.title } : {}),
      ...(args.body !== undefined ? { body: args.body } : {}),
    })
    const lines = [`Slide ${r.slide.position} de ${r.total} salvo (id ${r.slide.id}).`]
    for (const w of r.fit) {
      if (WARN_PT[w.code]) {
        lines.push(`Aviso: ${WARN_PT[w.code]} do slide ${w.slide} não cabe no template ${r.templateName}; encurte e chame de novo com o mesmo slide_id.`)
      }
    }
    return { summary: lines.join('\n'), data: { slide: r.slide, total: r.total, fit: r.fit } }
  },
}

const RemoveInput = z.object({ card_id: z.string().min(1), slide_id: z.string().min(1).describe('Id do slide a tirar.') })
const RemoveOutput = z.object({ total: z.number().int() })

export const removeCarouselSlideTool: ToolDef<typeof RemoveInput, typeof RemoveOutput> = {
  name: 'remove_carousel_slide',
  title: 'Tirar um slide',
  description: 'Use para tirar do carrossel um slide que sobrou (ex.: ao reescrever com menos slides). Confirme com a pessoa antes.',
  input: RemoveInput,
  output: RemoveOutput,
  annotations: { destructiveHint: true },
  async handler(ctx, args, tc) {
    const r = await removeCarouselSlide(tc.deps, ctx, { cardId: args.card_id, slideId: args.slide_id })
    return { summary: `Slide tirado; o carrossel tem ${r.total} slide(s).`, data: r }
  },
}

const ApplyInput = z.object({
  card_id: z.string().min(1),
  template: z.string().min(1).describe('Nome do template da pessoa (do `get_carousel_kit`), o id, `classico` ou `tweet`.'),
})
const ApplyOutput = z.object({ template: Template })

export const applyCarouselTemplateTool: ToolDef<typeof ApplyInput, typeof ApplyOutput> = {
  name: 'apply_carousel_template',
  title: 'Aplicar template',
  description:
    'Use quando a pessoa pedir um template para o carrossel (pelo nome): o editor redesenha os slides nele e o `render_carousel` ' +
    'passa a usá-lo. Templates se criam e editam só no app.',
  input: ApplyInput,
  output: ApplyOutput,
  annotations: { idempotentHint: true },
  async handler(ctx, args, tc) {
    const r = await applyCarouselTemplate(tc.deps, ctx, { cardId: args.card_id, template: args.template })
    return { summary: `Template ${r.template.name} aplicado (${look(r.template)}).`, data: { template: toTemplate(r.template) } }
  },
}
