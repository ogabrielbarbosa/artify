import { z } from 'zod'
import {
  addKnowledgeLink,
  deleteKnowledgeItem,
  getKnowledgeItem,
  KNOWLEDGE_STATUSES,
  listKnowledge,
  searchKnowledge,
  type KnowledgeListItem,
} from '../../actions/knowledge.js'
import type { ToolDef } from '../define.js'
import { toSaoPauloIso } from '../format.js'

// ---------------------------------------------------------------------------
// Base de conhecimento: artigos, PDFs e páginas que a pessoa guardou (lidos uma vez)
// ---------------------------------------------------------------------------

const ERROR_PT: Record<string, string> = {
  login_required: 'o link pede login; peça para a pessoa baixar o PDF e usar "Enviar PDF" no app',
  not_found: 'o link não abre mais',
  too_large: 'o arquivo passa de 50 MB',
  unsupported_type: 'o link não é um PDF nem uma página',
  download_failed: 'não deu para baixar',
  duplicate: 'o arquivo já estava na base',
  extract_failed: 'não deu para ler o conteúdo',
  blocked_url: 'endereço não permitido',
}

const Item = z.object({
  id: z.string(),
  input: z.enum(['url', 'upload']).describe('Como entrou: link colado ou PDF enviado no app.'),
  url: z.string().nullable().describe('Link original (pode ter expirado; o arquivo fica guardado).'),
  status: z.enum(KNOWLEDGE_STATUSES).describe('`processing` (lendo), `ready` ou `failed`.'),
  error: z.string().nullable(),
  duplicate_of_id: z.string().nullable(),
  kind: z.enum(['pdf', 'html']).nullable(),
  title: z.string().nullable(),
  authors: z.array(z.string()),
  year: z.number().int().nullable(),
  venue: z.string().nullable().describe('Revista, evento ou site.'),
  doi: z.string().nullable(),
  abstract: z.string().nullable(),
  no_text: z.boolean().describe('PDF escaneado: guardado, mas sem texto para ler.'),
  created_at: z.string().describe('Quando foi adicionado (São Paulo).'),
})
type ItemOut = z.infer<typeof Item>

const toItem = (i: KnowledgeListItem): ItemOut => ({
  id: i.id,
  input: i.input,
  url: i.url,
  status: i.status,
  error: i.error,
  duplicate_of_id: i.duplicate_of_id,
  kind: i.kind,
  title: i.title,
  authors: i.authors,
  year: i.year,
  venue: i.venue,
  doi: i.doi,
  abstract: i.abstract,
  no_text: i.no_text,
  created_at: toSaoPauloIso(i.created_at)!,
})

/** "Título — Autor, Autor · 2019 · Revista" (ou o estado, se não está pronto). */
function line(i: ItemOut): string {
  if (i.status === 'processing') return `- (lendo…) ${i.url ?? 'PDF enviado'} [${i.id}]`
  if (i.status === 'failed') return `- (falhou: ${ERROR_PT[i.error ?? ''] ?? i.error}) ${i.url ?? 'PDF enviado'} [${i.id}]`
  const by = [i.authors.slice(0, 3).join(', ') + (i.authors.length > 3 ? ' et al.' : ''), i.year, i.venue].filter(Boolean).join(' · ')
  return `- ${i.title ?? '(sem título)'}${by ? ` — ${by}` : ''}${i.no_text ? ' (sem texto)' : ''} [${i.id}]`
}

// add_knowledge_link -------------------------------------------------------

const AddInput = z.object({
  url: z.string().min(1).describe('Link do artigo, PDF ou página (Google Scholar, SciELO, CAPES, blog…).'),
})
const AddOutput = z.object({ item: Item, job_id: z.string() })

export const addKnowledgeLinkTool: ToolDef<typeof AddInput, typeof AddOutput> = {
  name: 'add_knowledge_link',
  title: 'Guardar link na base de conhecimento',
  description:
    'Use quando a pessoa quer guardar um artigo, PDF ou página na base de conhecimento dela: o autor.ai lê uma vez e guarda o arquivo, os metadados e o texto. ' +
    'A leitura roda em segundo plano: acompanhe com `get_job` ou `list_knowledge`. Link que pede login (CAPES/CAFe, editora) ' +
    'falha com `login_required`: peça para a pessoa baixar o PDF e usar "Enviar PDF" no app.',
  input: AddInput,
  output: AddOutput,
  annotations: { destructiveHint: false, idempotentHint: false, openWorldHint: true },
  collects: true,
  async handler(ctx, args, tc) {
    const r = await addKnowledgeLink(tc.deps, ctx, { url: args.url })
    return {
      summary: `Lendo o link (job ${r.jobId}). Em alguns segundos o item fica pronto em \`list_knowledge\`.`,
      data: { item: toItem(r.item), job_id: r.jobId },
    }
  },
}

// list_knowledge -----------------------------------------------------------

const ListInput = z.object({
  status: z.enum(KNOWLEDGE_STATUSES).optional().describe('Só itens neste estado.'),
  limit: z.number().int().min(1).max(200).optional().describe('Quantos (padrão 50).'),
  offset: z.number().int().min(0).optional(),
})
const ListOutput = z.object({ items: z.array(Item), total: z.number().int() })

export const listKnowledgeTool: ToolDef<typeof ListInput, typeof ListOutput> = {
  name: 'list_knowledge',
  title: 'Base de conhecimento',
  description: 'Use para ver o que a pessoa guardou na base de conhecimento (artigos, PDFs e páginas), do mais novo ao mais antigo.',
  input: ListInput,
  output: ListOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    const { items, total } = await listKnowledge(tc.deps, ctx, args)
    const list = items.map(toItem)
    const head = total === 0 ? 'A base de conhecimento está vazia.' : `${total} ${total === 1 ? 'item' : 'itens'} na base:`
    return { summary: [head, ...list.map(line)].join('\n'), data: { items: list, total } }
  },
}

// search_knowledge ---------------------------------------------------------

const SearchInput = z.object({
  query: z.string().min(1).describe('Tema ou pergunta, em qualquer língua (busca por significado no título e no resumo).'),
  limit: z.number().int().min(1).max(20).optional().describe('Quantos (padrão 8).'),
})
const SearchOutput = z.object({
  items: z.array(Item.extend({ similarity: z.number().describe('0 a 1.') })),
})

export const searchKnowledgeTool: ToolDef<typeof SearchInput, typeof SearchOutput> = {
  name: 'search_knowledge',
  title: 'Buscar na base de conhecimento',
  description:
    'Use ao gerar ideias, roteiros, carrosséis e posts para achar estudos e dados que a pessoa guardou sobre o tema. ' +
    'Leia o trecho com `get_knowledge_item` antes de citar, e cite pelo título e ano. Nunca invente número ou estudo.',
  input: SearchInput,
  output: SearchOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    const hits = await searchKnowledge(tc.deps, ctx, args)
    const items = hits.map((h) => ({ ...toItem(h), similarity: Math.round(h.similarity * 1000) / 1000 }))
    const head = items.length ? `${items.length} itens mais parecidos com o tema:` : 'Nada na base sobre esse tema.'
    return { summary: [head, ...items.map((i) => `${line(i)}${i.abstract ? `\n  ${i.abstract.slice(0, 300)}` : ''}`)].join('\n'), data: { items } }
  },
}

// get_knowledge_item -------------------------------------------------------

const GetInput = z.object({
  id: z.string().min(1),
  offset: z.number().int().min(0).optional().describe('Caractere de onde começar (use o `next_offset` da chamada anterior).'),
  limit: z.number().int().min(1).max(50_000).optional().describe('Quantos caracteres (padrão 20 000, máximo 50 000).'),
})
const GetOutput = Item.extend({
  content: z.string().nullable().describe('Este pedaço do texto.'),
  offset: z.number().int(),
  next_offset: z.number().int().nullable().describe('Onde continuar; nulo = acabou.'),
  content_chars: z.number().int().nullable(),
  content_truncated: z.boolean().describe('O texto guardado foi cortado em 1 milhão de caracteres.'),
})

export const getKnowledgeItemTool: ToolDef<typeof GetInput, typeof GetOutput> = {
  name: 'get_knowledge_item',
  title: 'Ler item da base de conhecimento',
  description: 'Use para ler um item da base de conhecimento antes de citá-lo: metadados, resumo e o texto em pedaços (siga `next_offset` para continuar).',
  input: GetInput,
  output: GetOutput,
  annotations: { readOnlyHint: true, idempotentHint: true },
  async handler(ctx, args, tc) {
    const r = await getKnowledgeItem(tc.deps, ctx, args)
    const data = {
      ...toItem(r),
      content: r.content,
      offset: r.offset,
      next_offset: r.next_offset,
      content_chars: r.content_chars,
      content_truncated: r.content_truncated,
    }
    const more = r.next_offset === null ? '' : `\n\n(continua: chame de novo com offset ${r.next_offset})`
    const body = r.content ?? (r.no_text ? '(PDF escaneado: sem texto)' : '(sem texto)')
    return { summary: `${line(data)}\n${r.abstract ? `Resumo: ${r.abstract}\n` : ''}\n${body}${more}`, data }
  },
}

// delete_knowledge_item ----------------------------------------------------

const DeleteInput = z.object({ id: z.string().min(1) })
const DeleteOutput = z.object({ id: z.string(), deleted: z.literal(true) })

export const deleteKnowledgeItemTool: ToolDef<typeof DeleteInput, typeof DeleteOutput> = {
  name: 'delete_knowledge_item',
  title: 'Apagar item da base de conhecimento',
  description: 'Use para apagar um item da base de conhecimento, com o arquivo guardado. Não dá para desfazer: confirme com a pessoa antes.',
  input: DeleteInput,
  output: DeleteOutput,
  annotations: { destructiveHint: true, idempotentHint: false },
  async handler(ctx, args, tc) {
    await deleteKnowledgeItem(tc.deps, ctx, { id: args.id })
    return { summary: 'Item apagado da base de conhecimento.', data: { id: args.id, deleted: true as const } }
  },
}
