import type { ActivityRow } from './queries/carousel-editor'

const FIELD_PT: Record<string, string> = { title: 'o título', body: 'o texto', cta: 'o CTA', caption: 'a legenda', photo_id: 'a foto' }

function list(fields: string[]): string | null {
  const pt = [...new Set(fields.map((f) => FIELD_PT[f]).filter((f): f is string => Boolean(f)))]
  if (!pt.length) return null
  return pt.length > 1 ? `${pt.slice(0, -1).join(', ')} e ${pt.at(-1)}` : pt[0]!
}

/** Quem fez: a própria pessoa no app, o Claude (MCP), outra pessoa ou o autor.ai. */
function who(row: ActivityRow, me: string): string {
  if (row.origin === 'mcp') return 'Claude'
  if (row.origin === 'web') return row.created_by === me ? 'Você' : 'Alguém da equipe'
  return 'O autor.ai'
}

/**
 * Frase da gaveta Atividade (I §9): "Claude mudou o título do slide 6", "Você mudou o visual".
 * O número é a posição atual do slide (`slideNumber`); slide que sumiu fica sem número.
 * `total` é o número de slides de agora (para "criou o plano com N slides").
 */
export function activitySentence(row: ActivityRow, slideNumber: (id: string) => number | null, me: string, total?: number): string {
  const n = row.slide_id ? slideNumber(row.slide_id) : null
  const of = n ? ` do slide ${n}` : ' de um slide'
  const fields = list(row.fields)
  let what: string
  switch (row.action) {
    case 'slide_set':
      what = fields ? `mudou ${fields}${of}` : n ? `mudou o slide ${n}` : 'mudou um slide'
      break
    case 'photo_set':
      what = `mudou a foto${of}`
      break
    case 'slide_added':
      what = n ? `adicionou o slide ${n}` : 'adicionou um slide'
      break
    case 'slide_removed':
      what = 'tirou um slide'
      break
    case 'slide_moved':
      what = 'reordenou os slides'
      break
    case 'slides_replaced':
      what = 'reescreveu os slides'
      break
    case 'outline_set':
      what = total ? `criou o plano com ${total} ${total === 1 ? 'slide' : 'slides'}` : 'criou o plano dos slides'
      break
    case 'meta_set':
      what = `mudou ${fields ?? 'o carrossel'}`
      break
    case 'design_set':
      what = 'mudou o visual'
      break
    case 'template_applied':
      what = 'trocou o template'
      break
    case 'render_started':
      what = 'pediu as imagens'
      break
    default:
      what = 'mexeu no carrossel'
  }
  return `${who(row, me)} ${what}`
}
