import { z } from 'zod'
import { applyCanvasOps, createCanvas, getCanvasKit, type CanvasWarning } from '../../actions/canvas.js'
import type { CanvasOp } from '@repo/render/canvas'
import { requestCanvasImage } from '../../actions/canvas-images.js'
import { ActionError } from '../../actions/deps.js'
import type { ToolDef } from '../define.js'

/**
 * Canva: o assistente monta o carrossel no app de desktop da pessoa, que vê cada página nascer ao
 * vivo (Realtime da `card_activity`). Uma página por chamada de `set_canvas_page`. As imagens saem do
 * app (com o carrossel aberto); publicar antes disso dá `canvas_not_exported`.
 */
const RATIO = z.enum(['1:1', '4:5', '3:4', '9:16'])
const Texts = z
  .object({
    title: z.string().optional(),
    body: z.string().optional(),
    kicker: z.string().optional(),
    cta: z.string().optional(),
  })
  .describe('Textos por papel do layout (veja `roles` no `get_canvas_kit`). `**trecho**` sai em destaque.')
const Background = z
  .object({
    color: z.string().optional().describe('`#RRGGBB` ou `$background`/`$text`/`$muted`/`$accent`.'),
    photo_id: z.string().nullable().optional().describe('Foto de fundo: um `id` de `photos`; `null` tira.'),
    dim: z.number().min(0).max(90).optional().describe('Escurecer a foto, de 0 a 90.'),
  })
  .optional()
const WarningOut = z.object({ page: z.number().int(), element: z.string().optional(), code: z.string() })
const PageOut = z.object({ id: z.string(), position: z.number().int(), layout: z.string(), texts: z.record(z.string(), z.string()), background_photo: z.string().nullable() })

function warningLines(ws: CanvasWarning[]): string[] {
  const over = [...new Set(ws.filter((w) => w.code === 'text_overflow').map((w) => w.page))]
  const photo = [...new Set(ws.filter((w) => w.code === 'photo_missing').map((w) => w.page))]
  const image = [...new Set(ws.filter((w) => w.code === 'image_missing').map((w) => w.page))]
  const out: string[] = []
  if (over.length) out.push(`Aviso: texto que provavelmente não cabe na página ${over.join(', ')} (encurte ou troque de layout).`)
  if (photo.length) out.push(`Aviso: foto inexistente na página ${photo.join(', ')} (use um id de \`photos\`).`)
  if (image.length) out.push(`Aviso: espaço de imagem obrigatório vazio na página ${image.join(', ')} (preencha com \`set_canvas_image\`).`)
  return out
}

const KitInput = z.object({ card_id: z.string().min(1).optional().describe('Card de carrossel (Instagram) ou documento (LinkedIn).') })
const KitOutput = z.object({
  image_generation: z.boolean().describe('Gerar imagem por `prompt` está ligado; senão só por `url`.'),
  image_daily_limit: z.number().int(),
  generated_today: z.number().int().describe('Imagens geradas hoje (a cota é por dia de São Paulo).'),
  styles: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      system: z.boolean(),
      ratio: RATIO,
      layouts: z
        .array(
          z.object({
            name: z.string(),
            roles: z.record(z.string(), z.number()),
            slots: z.array(z.object({ slot: z.string(), required: z.boolean(), cutout: z.boolean(), target: z.enum(['element', 'background']) })),
          }),
        )
        .describe('`roles`: papel → caracteres que cabem. `slots`: espaços de imagem (o `slot` de `set_canvas_image`; `cutout` = já pede recorte; `target` background = a foto é a página inteira).'),
    }),
  ),
  fonts: z.array(z.object({ key: z.string(), label: z.string() })),
  photos: z.array(z.object({ id: z.string(), width: z.number().int(), height: z.number().int() })),
  rules: z.string(),
  card: z
    .object({
      id: z.string(),
      title: z.string(),
      platform: z.enum(['instagram', 'linkedin']),
      ratios: z.array(RATIO),
      canvas: z.boolean(),
      ratio: RATIO.nullable(),
      style: z.string().nullable(),
      export: z.enum(['fresh', 'stale', 'none']),
      pages: z.array(PageOut),
      warnings: z.array(WarningOut),
    })
    .optional(),
})

export const getCanvasKitTool: ToolDef<typeof KitInput, typeof KitOutput> = {
  name: 'get_canvas_kit',
  title: 'Kit do Canva',
  description:
    'Use para saber o que dá para montar no Canva (o editor do app de desktop artify), antes de criar um carrossel lá: devolve os estilos com seus layouts ' +
    '(`cover`, `content`, `end`…) e quantos caracteres cabem em cada papel, as fontes, as fotos da pessoa e as regras do ' +
    'método; com `card_id`, as páginas do card, a proporção e se as imagens estão atualizadas.',
  input: KitInput,
  output: KitOutput,
  annotations: { readOnlyHint: true },
  async handler(ctx, args, tc) {
    const kit = await getCanvasKit(tc.deps, ctx, { ...(args.card_id ? { cardId: args.card_id } : {}) })
    const lines = ['Peça para a pessoa abrir o app artify → Canva para acompanhar ao vivo.']
    lines.push(
      kit.image_generation
        ? `Imagens: dá para buscar por URL ou gerar por prompt (${kit.generated_today} de ${kit.image_daily_limit} geradas hoje).`
        : 'Imagens: só por URL (gerar por prompt não está ligado).',
    )
    lines.push(`Estilos: ${kit.styles.map((s) => `${s.name} (\`${s.id}\`${s.system ? '' : ', da pessoa'})`).join(', ')}.`)
    const c = kit.card
    if (c) {
      if (!c.canvas) lines.push(`Card "${c.title}" ainda sem Canva: crie com \`create_canvas\` (proporções: ${c.ratios.join(', ')}).`)
      else {
        lines.push(`Card "${c.title}" — estilo \`${c.style}\`, ${c.ratio}, ${c.pages.length} páginas; imagens ${c.export === 'fresh' ? 'atualizadas' : 'por gerar (saem quando a pessoa abre no app)'}.`)
        for (const p of c.pages) lines.push(`${p.position}. [${p.id}] ${p.layout}: ${p.texts.title ?? p.texts.cta ?? '(sem título)'}`)
        lines.push(...warningLines(c.warnings))
      }
    }
    lines.push(kit.photos.length ? `Fotos da pessoa: ${kit.photos.length}.` : 'Sem fotos subidas.', 'Siga as regras do método (`rules`).')
    return { summary: lines.join('\n'), data: kit as z.infer<typeof KitOutput> }
  },
}

const CreateInput = z.object({
  card_id: z.string().min(1),
  style: z.string().optional().describe('Id do estilo (padrão `twitter`).'),
  ratio: RATIO.optional().describe('Instagram: 1:1 ou 4:5 (padrão). LinkedIn documento: também 3:4 e 9:16.'),
  replace: z.boolean().optional().describe('Recomeça do zero um card que já tem Canva (confirme com a pessoa).'),
})
const CreateOutput = z.object({ pages: z.array(PageOut), warnings: z.array(WarningOut) })
const pagesOut = (doc: { pages: { id: string; layout: string; background: { photo_id: string | null }; elements: { kind: string; role?: string | null; text?: string }[] }[] }) =>
  doc.pages.map((p, i) => ({
    id: p.id,
    position: i + 1,
    layout: p.layout,
    texts: Object.fromEntries(p.elements.filter((e) => e.kind === 'text' && e.role).map((e) => [e.role!, e.text ?? ''])),
    background_photo: p.background.photo_id,
  }))

export const createCanvasTool: ToolDef<typeof CreateInput, typeof CreateOutput> = {
  name: 'create_canvas',
  title: 'Criar carrossel no Canva',
  description:
    'Use para começar o carrossel de um card no Canva, com o estilo e a proporção: nasce com a capa vazia. Depois escreva ' +
    'cada página com `set_canvas_page` (a capa é a página 1).',
  input: CreateInput,
  output: CreateOutput,
  annotations: {},
  async handler(ctx, args, tc) {
    const r = await createCanvas(tc.deps, ctx, {
      cardId: args.card_id,
      ...(args.style ? { style: args.style } : {}),
      ...(args.ratio ? { ratio: args.ratio } : {}),
      ...(args.replace ? { replace: true } : {}),
    })
    const pages = pagesOut(r.doc)
    return { summary: `Canva criado (estilo \`${r.doc.style}\`, ${r.doc.ratio}). Capa: [${pages[0]!.id}]. Escreva com \`set_canvas_page\`.`, data: { pages, warnings: r.warnings } }
  },
}

const PageInput = z.object({
  card_id: z.string().min(1),
  page_id: z.string().optional().describe('Página para reescrever (troca layout e textos dados); sem ela, cria uma página.'),
  after_page_id: z.string().optional().describe('Só ao criar: entra logo depois desta (padrão: no fim).'),
  layout: z.string().describe('Layout do estilo: `cover` (capa), `content` (miolo), `end` (último, com o CTA) ou outro do kit.'),
  texts: Texts,
  background: Background,
})
const PageOutput = z.object({ page_id: z.string(), position: z.number().int(), total: z.number().int(), warnings: z.array(WarningOut) })

export const setCanvasPageTool: ToolDef<typeof PageInput, typeof PageOutput> = {
  name: 'set_canvas_page',
  title: 'Escrever uma página do Canva',
  description:
    'Use para escrever o carrossel do Canva página a página (uma por chamada, na ordem): sem `page_id` cria a página no ' +
    'layout dado; com `page_id` reescreve. A pessoa vê cada página nascer no app. Aviso de texto que não cabe: encurte e ' +
    'chame de novo com o mesmo `page_id`.',
  input: PageInput,
  output: PageOutput,
  annotations: {},
  async handler(ctx, args, tc) {
    const fill = Object.fromEntries(Object.entries(args.texts ?? {}).filter(([, v]) => v !== undefined)) as Record<string, string>
    const bg = args.background ? (Object.fromEntries(Object.entries(args.background).filter(([, v]) => v !== undefined)) as Record<string, unknown>) : undefined
    const op: CanvasOp = args.page_id
      ? { op: 'page.set', id: args.page_id, layout: args.layout, fill, ...(bg ? { background: bg } : {}) }
      : { op: 'page.add', after: args.after_page_id ?? null, layout: args.layout, fill, ...(bg ? { background: bg } : {}) }
    const r = await applyCanvasOps(tc.deps, ctx, { cardId: args.card_id, ops: [op] })
    const pageId = args.page_id ?? r.touched.pages[0]!
    const position = r.doc.pages.findIndex((p) => p.id === pageId) + 1
    if (position === 0) throw new ActionError('not_found', 'page_id')
    const mine = r.warnings.filter((w) => w.page === position)
    return {
      summary: [`Página ${position} de ${r.doc.pages.length} salva (id ${pageId}).`, ...warningLines(mine)].join('\n'),
      data: { page_id: pageId, position, total: r.doc.pages.length, warnings: mine },
    }
  },
}

const EditInput = z.object({
  card_id: z.string().min(1),
  ops: z
    .array(z.record(z.string(), z.unknown()))
    .min(1)
    .max(50)
    .describe(
      'Operações em ordem: `{op:"el.set", page, id, patch}`, `{op:"el.add", page, el}`, `{op:"el.remove", page, id}`, ' +
        '`{op:"el.order", page, id, to}`, `{op:"page.set", id, background|layout|fill}`, `{op:"doc.set", ratio|theme|caption|cta}`, ' +
        '`{op:"style.apply", style}`. Coordenadas em px (largura 1080).',
    ),
})
const EditOutput = z.object({ rev: z.number().int(), pages: z.array(PageOut), warnings: z.array(WarningOut) })

export const editCanvasTool: ToolDef<typeof EditInput, typeof EditOutput> = {
  name: 'edit_canvas',
  title: 'Ajuste fino no Canva',
  description:
    'Use para ajustes que `set_canvas_page` não cobre: mover ou redimensionar elementos, trocar cores e fontes do tema, ' +
    'proporção, aplicar outro estilo, legenda. Prefira `set_canvas_page` para escrever textos.',
  input: EditInput,
  output: EditOutput,
  annotations: {},
  async handler(ctx, args, tc) {
    const r = await applyCanvasOps(tc.deps, ctx, { cardId: args.card_id, ops: args.ops as unknown as CanvasOp[] })
    return { summary: [`Canva atualizado (${r.doc.pages.length} páginas).`, ...warningLines(r.warnings)].join('\n'), data: { rev: r.doc.rev, pages: pagesOut(r.doc), warnings: r.warnings } }
  },
}

const RemoveInput = z.object({ card_id: z.string().min(1), page_id: z.string().min(1) })
const RemoveOutput = z.object({ total: z.number().int() })
export const removeCanvasPageTool: ToolDef<typeof RemoveInput, typeof RemoveOutput> = {
  name: 'remove_canvas_page',
  title: 'Tirar página do Canva',
  description: 'Use para tirar uma página do carrossel do Canva; some do app ao vivo. Confirme com a pessoa antes.',
  input: RemoveInput,
  output: RemoveOutput,
  annotations: { destructiveHint: true },
  async handler(ctx, args, tc) {
    const r = await applyCanvasOps(tc.deps, ctx, { cardId: args.card_id, ops: [{ op: 'page.remove', id: args.page_id }] })
    return { summary: `Página tirada; ficam ${r.doc.pages.length}.`, data: { total: r.doc.pages.length } }
  },
}

const ReorderInput = z.object({ card_id: z.string().min(1), page_ids: z.array(z.string()).min(1).describe('Todos os ids, na ordem nova.') })
const ReorderOutput = z.object({ pages: z.array(PageOut) })
export const reorderCanvasPagesTool: ToolDef<typeof ReorderInput, typeof ReorderOutput> = {
  name: 'reorder_canvas_pages',
  title: 'Reordenar páginas do Canva',
  description: 'Use para mudar a ordem das páginas do carrossel do Canva: mande todos os ids na ordem nova.',
  input: ReorderInput,
  output: ReorderOutput,
  annotations: { idempotentHint: true },
  async handler(ctx, args, tc) {
    const ops: CanvasOp[] = args.page_ids.map((id, i) => ({ op: 'page.move', id, to: i }))
    const r = await applyCanvasOps(tc.deps, ctx, { cardId: args.card_id, ops })
    return { summary: `Ordem salva: ${r.doc.pages.map((p, i) => `${i + 1}. [${p.id}]`).join(' ')}`, data: { pages: pagesOut(r.doc) } }
  },
}

const ImageInput = z.object({
  card_id: z.string().min(1),
  page_id: z.string().min(1),
  slot: z.string().optional().describe('Espaço de imagem do layout (veja `slots` no `get_canvas_kit`); padrão `hero`.'),
  element_id: z.string().optional().describe('Em vez do `slot`: uma imagem específica da página.'),
  url: z.string().optional().describe('Link direto do arquivo da imagem (.jpg/.png). Exclusivo com `prompt`.'),
  prompt: z.string().optional().describe('O que gerar. Exclusivo com `url`.'),
  cutout: z.boolean().optional().describe('Tirar o fundo no app (personagem, objeto).'),
  brief: z.string().optional().describe('Nota curta do que a imagem deve mostrar.'),
})
const ImageOutput = z.object({ job_id: z.string(), element_id: z.string().nullable(), target: z.enum(['element', 'background']) })

export const setCanvasImageTool: ToolDef<typeof ImageInput, typeof ImageOutput> = {
  name: 'set_canvas_image',
  title: 'Pôr imagem numa página do Canva',
  description:
    'Use para pôr a imagem de uma página do Canva: `url` de uma imagem que você achou (o link direto do arquivo .jpg/.png, não a página) ' +
    'ou `prompt` para gerar (objeto, cena, conceito; o gerador recusa pessoas reais e personagens: busque esses). ' +
    '`cutout: true` tira o fundo no app. Não espere: escreva as outras páginas e confira com `get_job` no fim.',
  input: ImageInput,
  output: ImageOutput,
  annotations: {},
  async handler(ctx, args, tc) {
    if ((args.url === undefined) === (args.prompt === undefined)) {
      throw new ActionError('invalid_args', 'mande `url` ou `prompt` (um dos dois, não os dois)')
    }
    const r = await requestCanvasImage(tc.deps, ctx, {
      cardId: args.card_id,
      pageId: args.page_id,
      ...(args.slot !== undefined ? { slot: args.slot } : {}),
      ...(args.element_id !== undefined ? { elementId: args.element_id } : {}),
      source: args.url !== undefined ? { url: args.url } : { prompt: args.prompt! },
      ...(args.cutout !== undefined ? { cutout: args.cutout } : {}),
      ...(args.brief !== undefined ? { brief: args.brief } : {}),
    })
    const how = args.url !== undefined ? 'buscando a imagem pelo link' : 'gerando a imagem'
    return {
      summary: `Pedido enviado (job ${r.jobId}): ${how} para a página ${args.page_id}. Siga com as outras páginas e confira com \`get_job\` no fim.`,
      data: { job_id: r.jobId, element_id: r.elementId, target: r.target },
    }
  },
}
