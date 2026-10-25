import { z } from 'zod'
import {
  getCarouselKit,
  removeCarouselSlide,
  reorderCarouselSlides,
  setCarouselOutline,
  setCarouselSlide,
} from '../../actions/carousel-editor.js'
import { setCarouselDesign } from '../../actions/carousel-design.js'
import { webUrlOf } from '../../actions/deps.js'
import { FONTS, type CarouselDesign, type FontKey, type SlideWarning } from '@repo/render/hash'
import type { ToolDef } from '../define.js'

/**
 * I — carrossel de formato único: o assistente monta o plano, escreve um slide por
 * chamada e ajusta o visual; a pessoa, com o editor do app aberto, vê tudo ao vivo
 * (Realtime da `card_activity`). Avisos (corte, contraste, método do Noe) nunca bloqueiam.
 */
const Slide = z.object({
  id: z.string(),
  position: z.number().int(),
  title: z.string(),
  body: z.string(),
  photo_id: z.string().nullable(),
})
const Warning = z.object({ slide: z.number().int(), code: z.string(), overflow_chars: z.number().int().optional() })
const Design = z.object({
  background: z.string(),
  text: z.string(),
  muted: z.string(),
  accent: z.string(),
  photo_text: z.string(),
  overlay: z.number(),
  title_font: z.string(),
  body_font: z.string(),
  title_size: z.number(),
  body_size: z.number(),
  line_height: z.number(),
  align: z.enum(['left', 'center']),
  vertical: z.enum(['top', 'center']),
  show_header: z.boolean(),
  show_verified: z.boolean(),
  show_counter: z.boolean(),
  cover_hint: z.string(),
})

const CUT: Record<string, string> = { title_truncated: 'título cortado', body_truncated: 'texto cortado', cta_truncated: 'CTA cortado' }

/** Um aviso em português, numa linha. */
export function warningPt(w: SlideWarning): string {
  const cut = CUT[w.code]
  if (cut) return `Aviso: ${cut} no slide ${w.slide} (encurte ${w.overflow_chars ? `~${w.overflow_chars} caracteres` : 'o texto'}).`
  switch (w.code) {
    case 'cover_over_10_words':
      return 'Aviso: capa com mais de 10 palavras (o método pede até 10, com um número específico).'
    case 'body_over_15_words':
      return `Aviso: texto do slide ${w.slide} com mais de 15 palavras (o método pede de 10 a 15).`
    case 'over_8_slides':
      return 'Aviso: mais de 8 slides (o método pede de 5 a 7; só passe disso se a pessoa pedir).'
    case 'low_contrast':
      return `Aviso: pouco contraste entre o texto e o fundo no slide ${w.slide}.`
    case 'unsupported_chars':
      return `Aviso: caracteres que a fonte não desenha no slide ${w.slide} (saem da imagem).`
    case 'photo_missing':
      return `Aviso: a foto do slide ${w.slide} não carregou.`
    default:
      return `Aviso: ${w.code} no slide ${w.slide}.`
  }
}

/** Linhas de aviso, com o de contraste agrupado (vem um por slide quando o visual é o mesmo). */
function warningLines(ws: SlideWarning[]): string[] {
  const low = ws.filter((w) => w.code === 'low_contrast')
  const lines = ws.filter((w) => w.code !== 'low_contrast').map(warningPt)
  if (low.length === 1) lines.push(warningPt(low[0]!))
  else if (low.length > 1) lines.push(`Aviso: pouco contraste entre o texto e o fundo (slides ${low.map((w) => w.slide).join(', ')}).`)
  return lines
}

const fontLabel = (k: FontKey) => FONTS[k]?.label ?? k
/** O visual numa frase: fonte, fundo e destaque. */
const lookPt = (d: CarouselDesign) =>
  `${d.title_font === d.body_font ? `fonte ${fontLabel(d.title_font)}` : `fonte ${fontLabel(d.title_font)} nos títulos e ${fontLabel(d.body_font)} no texto`}, ` +
  `fundo ${d.background}, texto ${d.text}, destaque ${d.accent}`

const KitInput = z.object({
  card_id: z
    .string()
    .min(1)
    .optional()
    .describe('Card de carrossel (Instagram) ou documento (LinkedIn); sem ele, só o visual da marca, as fotos e as regras.'),
})
const KitOutput = z.object({
  brand_design: Design.describe('Visual da marca (padrão de todos os carrosséis da pessoa).'),
  fonts: z.array(z.object({ key: z.string(), label: z.string() })),
  presets: z.record(z.string(), z.object({ label: z.string(), background: z.string(), text: z.string(), muted: z.string() })),
  photos: z.array(z.object({ id: z.string(), width: z.number().int(), height: z.number().int() })).describe('Fotos que a pessoa subiu no app; use o `id` em `photo_id`.'),
  rules: z.string().describe('O método do carrossel, para seguir ao escrever.'),
  card: z
    .object({
      id: z.string(),
      title: z.string(),
      platform: z.enum(['instagram', 'linkedin']),
      design: Design.describe('Visual efetivo do card (marca + ajustes do card).'),
      design_override: Design.partial().nullable().describe('Só o que este card muda em relação à marca.'),
      fit_hints: z.object({ title: z.number().int(), body: z.number().int() }).describe('Caracteres que cabem no tamanho máximo, sem diminuir a letra.'),
      slides: z.array(Slide),
      cta: z.string().nullable(),
      caption: z.string().nullable(),
      render: z
        .object({ created_at: z.string(), slide_count: z.number().int(), stale: z.boolean(), warnings: z.array(Warning) })
        .nullable(),
      warnings: z.array(Warning),
      editor_url: z.string(),
    })
    .optional(),
})

export const getCarouselKitTool: ToolDef<typeof KitInput, typeof KitOutput> = {
  name: 'get_carousel_kit',
  title: 'Kit do carrossel',
  description:
    'Use antes de escrever ou revisar um carrossel (Instagram) ou documento (LinkedIn): devolve o visual da marca, as fotos ' +
    'que a pessoa subiu, as regras do método e, com `card_id`, os slides do card com o `id` de cada um, os avisos e o ' +
    '`editor_url`, o link do editor no app para a pessoa acompanhar ao vivo.',
  input: KitInput,
  output: KitOutput,
  // Não é só leitura: em card antigo grava os ids de slide que faltam (uma vez; depois é igual).
  annotations: { idempotentHint: true },
  async handler(ctx, args, tc) {
    const kit = await getCarouselKit(tc.deps, ctx, { webUrl: webUrlOf(tc.deps), ...(args.card_id ? { cardId: args.card_id } : {}) })
    const lines: string[] = []
    const c = kit.card
    if (c) {
      lines.push(`Peça para a pessoa abrir ${c.editor_url} para acompanhar ao vivo.`)
      lines.push(`Card "${c.title}" (${c.platform}).`)
    }
    lines.push(`Visual da marca: ${lookPt(kit.brand_design)}.`)
    if (c?.design_override) lines.push(`Visual deste card: ${lookPt(c.design)} (com ajustes só deste card).`)
    if (c) {
      lines.push(
        c.slides.length
          ? `Slides (${c.slides.length}):`
          : 'Sem slides ainda: monte o plano com `set_carousel_outline` e escreva com `set_carousel_slide`, um por chamada.',
      )
      for (const s of c.slides) {
        lines.push(`${s.position}. [${s.id}] ${s.title || '(sem título)'}${s.body ? ` — ${s.body.slice(0, 80)}` : ''}${s.photo_id ? ' (com foto)' : ''}`)
      }
      lines.push(...warningLines(c.warnings))
      if (c.render?.stale) lines.push('As imagens geradas estão desatualizadas: gere de novo com `render_carousel` quando o texto estiver pronto.')
    }
    lines.push(kit.photos.length ? `Fotos da pessoa: ${kit.photos.length} (use o \`id\` em \`photo_id\`).` : 'Sem fotos subidas no app.')
    lines.push('Siga as regras do método (`rules`).')
    return {
      summary: lines.join('\n'),
      data: { ...kit, presets: { ...kit.presets }, ...(c ? { card: { ...c, render: c.render ? { ...c.render } : null } } : {}) },
    }
  },
}

const OutlineInput = z.object({
  card_id: z.string().min(1).describe('Card de carrossel ou documento.'),
  slides: z
    .array(
      z.object({
        slide_id: z.string().optional().describe('Id de um slide que já existe (mantém o texto e troca o título); sem ele, cria um slide vazio.'),
        title: z.string().describe('Título do slide (a capa é o primeiro).'),
      }),
    )
    .min(1)
    .describe('A lista inteira, na ordem: os slides que não vierem saem.'),
})
const OutlineOutput = z.object({ slides: z.array(Slide), warnings: z.array(Warning) })

export const setCarouselOutlineTool: ToolDef<typeof OutlineInput, typeof OutlineOutput> = {
  name: 'set_carousel_outline',
  title: 'Plano do carrossel',
  description:
    'Use para gravar o plano do carrossel depois que a pessoa escolher a capa: a lista inteira de títulos, na ordem (5 a 7 ' +
    'slides). Com `slide_id` mantém o slide; sem ele, cria vazio; os que não vierem saem. A pessoa vê o esqueleto no editor ' +
    'ao vivo; depois escreva cada slide com `set_carousel_slide`. Avisos não bloqueiam.',
  input: OutlineInput,
  output: OutlineOutput,
  annotations: { destructiveHint: true },
  async handler(ctx, args, tc) {
    const r = await setCarouselOutline(tc.deps, ctx, {
      cardId: args.card_id,
      slides: args.slides.map((s) => ({ title: s.title, ...(s.slide_id !== undefined ? { slideId: s.slide_id } : {}) })),
    })
    const lines = [`Plano salvo: ${r.slides.length} slides.`]
    for (const s of r.slides) lines.push(`${s.position}. [${s.id}] ${s.title || '(sem título)'}`)
    lines.push(...warningLines(r.warnings))
    return { summary: lines.join('\n'), data: r }
  },
}

const SetInput = z.object({
  card_id: z.string().min(1).describe('Card de carrossel ou documento.'),
  slide_id: z.string().optional().describe('Id do slide (do `get_carousel_kit` ou do plano) para reescrever ou mover; sem ele, cria um slide novo.'),
  after_slide_id: z.string().optional().describe('Só ao criar: o slide novo entra logo depois deste.'),
  position: z.number().int().min(1).optional().describe('Posição 1-based: onde criar o slide novo (padrão: no fim) ou para onde mover.'),
  title: z.string().optional().describe('Título do slide.'),
  body: z.string().optional().describe('Texto do slide; `**trecho**` sai em destaque (uma palavra por slide).'),
  photo_id: z
    .string()
    .nullable()
    .optional()
    .describe('Foto de fundo: o `id` de uma das `photos` do `get_carousel_kit`; `null` tira a foto.'),
})
const SetOutput = z.object({ slide: Slide, total: z.number().int(), warnings: z.array(Warning) })

export const setCarouselSlideTool: ToolDef<typeof SetInput, typeof SetOutput> = {
  name: 'set_carousel_slide',
  title: 'Escrever um slide',
  description:
    'Use para escrever o carrossel slide a slide (um por chamada, na ordem): com `slide_id` reescreve só os campos enviados ' +
    '(ou move com `position`); sem ele, cria um slide. A pessoa vê cada slide sendo escrito no editor ao vivo. Avisos não ' +
    'bloqueiam: com aviso de corte, encurte e chame de novo com o mesmo `slide_id`.',
  input: SetInput,
  output: SetOutput,
  annotations: {},
  async handler(ctx, args, tc) {
    const r = await setCarouselSlide(tc.deps, ctx, {
      cardId: args.card_id,
      ...(args.slide_id !== undefined ? { slideId: args.slide_id } : {}),
      ...(args.after_slide_id !== undefined ? { afterSlideId: args.after_slide_id } : {}),
      ...(args.position !== undefined ? { position: args.position } : {}),
      ...(args.title !== undefined ? { title: args.title } : {}),
      ...(args.body !== undefined ? { body: args.body } : {}),
      ...(args.photo_id !== undefined ? { photoId: args.photo_id } : {}),
    })
    const lines = [`Slide ${r.slide.position} de ${r.total} salvo (id ${r.slide.id}).`, ...warningLines(r.warnings)]
    return { summary: lines.join('\n'), data: { slide: r.slide, total: r.total, warnings: r.warnings } }
  },
}

const RemoveInput = z.object({ card_id: z.string().min(1), slide_id: z.string().min(1).describe('Id do slide a tirar.') })
const RemoveOutput = z.object({ total: z.number().int() })

export const removeCarouselSlideTool: ToolDef<typeof RemoveInput, typeof RemoveOutput> = {
  name: 'remove_carousel_slide',
  title: 'Tirar um slide',
  description: 'Use para tirar do carrossel um slide que sobrou; some do editor ao vivo. Confirme com a pessoa antes.',
  input: RemoveInput,
  output: RemoveOutput,
  annotations: { destructiveHint: true },
  async handler(ctx, args, tc) {
    const r = await removeCarouselSlide(tc.deps, ctx, { cardId: args.card_id, slideId: args.slide_id })
    return { summary: `Slide tirado; o carrossel tem ${r.total} slide(s).`, data: r }
  },
}

const ReorderInput = z.object({
  card_id: z.string().min(1),
  order: z.array(z.string()).min(1).describe('Todos os ids dos slides, cada um uma vez, na ordem nova.'),
})
const ReorderOutput = z.object({ slides: z.array(Slide) })

export const reorderCarouselSlidesTool: ToolDef<typeof ReorderInput, typeof ReorderOutput> = {
  name: 'reorder_carousel_slides',
  title: 'Reordenar os slides',
  description: 'Use para mudar a ordem dos slides do carrossel: mande todos os ids na ordem nova. A pessoa vê a troca no editor ao vivo.',
  input: ReorderInput,
  output: ReorderOutput,
  annotations: { idempotentHint: true },
  async handler(ctx, args, tc) {
    const r = await reorderCarouselSlides(tc.deps, ctx, { cardId: args.card_id, order: args.order })
    return { summary: `Ordem salva: ${r.slides.map((s) => s.title || s.id).join(' → ')}.`, data: r }
  },
}

const DesignInput = z.object({
  card_id: z.string().min(1).optional().describe('Card do carrossel; obrigatório com `scope` `card` e com `promote`.'),
  scope: z.enum(['card', 'company']).describe('`card`: só este carrossel; `company`: o visual da marca, padrão de todos.'),
  design: z
    .record(z.string(), z.unknown())
    .optional()
    .describe(
      'Só as chaves que mudam. Cores `#RRGGBB`: `background`, `text`, `muted`, `accent` (o `**destaque**`), `photo_text`; ' +
        '`overlay` 0–80 (% de preto sobre a foto); `title_font`/`body_font` (as `fonts` do kit); `title_size` 40–96; ' +
        '`body_size` 28–80; `line_height` 1.1–1.6; `align` `left`|`center`; `vertical` `top`|`center`; `show_header`, ' +
        '`show_verified`, `show_counter` (true/false); `cover_hint` (até 20 caracteres, `""` esconde).',
    ),
  reset: z.boolean().optional().describe('Com `scope` `card`: volta o card ao visual da marca.'),
  promote: z.boolean().optional().describe('Com `scope` `company` e `card_id`: o visual deste card vira o da marca.'),
})
const DesignOutput = z.object({
  brand: Design,
  effective: Design.nullable(),
  override: Design.partial().nullable(),
  warnings: z.array(Warning),
})

export const setCarouselDesignTool: ToolDef<typeof DesignInput, typeof DesignOutput> = {
  name: 'set_carousel_design',
  title: 'Mudar o visual do carrossel',
  description:
    'Use só quando a pessoa pedir para mudar o visual (cores, fontes, tamanhos, alinhamento): `scope` `card` muda só este ' +
    'carrossel; "deixe como padrão" é `scope` `company`. A pessoa vê a mudança no editor ao vivo. Aviso de contraste não bloqueia.',
  input: DesignInput,
  output: DesignOutput,
  annotations: { idempotentHint: true },
  async handler(ctx, args, tc) {
    const r = await setCarouselDesign(tc.deps, ctx, {
      scope: args.scope,
      ...(args.card_id !== undefined ? { cardId: args.card_id } : {}),
      ...(args.design !== undefined ? { patch: args.design } : {}),
      ...(args.reset !== undefined ? { reset: args.reset } : {}),
      ...(args.promote !== undefined ? { promote: args.promote } : {}),
    })
    const lines = [
      args.scope === 'company' ? `Visual da marca salvo: ${lookPt(r.brand)}.` : `Visual do card salvo: ${lookPt(r.effective ?? r.brand)}.`,
    ]
    if (r.effective && args.scope === 'company' && r.override) lines.push('Este card mantém os ajustes próprios por cima da marca.')
    lines.push(...warningLines(r.warnings))
    return { summary: lines.join('\n'), data: r }
  },
}
