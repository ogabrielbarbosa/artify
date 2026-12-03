// O que falta recortar no carrossel: imagens com "Tirar o fundo" ligado cuja foto ainda é a original.
// Puro (sem `@canvas`), para rodar no `node --test` sem o Vite.

/**
 * `photos`: a biblioteca (`{ id, mime, cutout_of }`). Entra no plano a imagem com `cutout: true`, foto
 * conhecida e que não é recorte (`cutout_of` nulo), sem pedido de imagem em andamento (`pending`: a foto
 * nova vem aí). `reuse`: um recorte daquela foto que já existe (troca sem recortar de novo). Foto que a
 * biblioteca ainda não tem fica de fora até a lista ser recarregada.
 * @returns {{ pageId: string, elementId: string, photoId: string, reuse?: string }[]}
 */
export function planCutouts(doc, photos) {
  if (!doc) return []
  const byId = new Map()
  const cutOf = new Map()
  for (const p of photos || []) {
    byId.set(p.id, p)
    if (p.cutout_of && !cutOf.has(p.cutout_of)) cutOf.set(p.cutout_of, p.id)
  }
  const out = []
  for (const page of doc.pages) {
    for (const el of page.elements) {
      if (el.kind !== 'image' || !el.cutout || !el.photo_id || el.pending) continue
      const p = byId.get(el.photo_id)
      if (!p || p.cutout_of) continue
      const item = { pageId: page.id, elementId: el.id, photoId: el.photo_id }
      const reuse = cutOf.get(el.photo_id)
      if (reuse) item.reuse = reuse
      out.push(item)
    }
  }
  return out
}

/**
 * O que impede exportar agora, na ordem da página. `failed`: Map `${elementId}:${photoId}` → motivo do
 * recorte que não deu (`no_subject`, `unsupported_os`, `failed`). Tipos:
 * - `image_missing`: imagem obrigatória vazia, ou fundo que é espaço (`background.slot`) sem foto (recusa;
 *   no fundo, `elementId` é nulo). É a mesma regra do aviso do servidor;
 * - `photo_unknown`: imagem com "Tirar o fundo" cuja foto a lista ainda não tem (não dá para saber se já
 *   é recorte: espera a lista);
 * - `cutout_pending`: recorte ainda por fazer (espera a fila);
 * - `cutout_failed`: o recorte falhou por um erro passageiro (`failed`) e a foto segue com fundo (recusa:
 *   tentar de novo ou desligar a chave).
 * `no_subject` (nada para recortar) e `unsupported_os` (macOS abaixo de 14) não bloqueiam: a imagem sai
 * com a foto original e o editor mostra o aviso no elemento.
 * @returns {{ kind: 'image_missing'|'photo_unknown'|'cutout_pending'|'cutout_failed', pageIndex: number, elementId: string|null }[]}
 */
export function exportBlockers(doc, photos, failed = new Map()) {
  if (!doc) return []
  const byId = new Map((photos || []).map((p) => [p.id, p]))
  const out = []
  doc.pages.forEach((page, pageIndex) => {
    if (page.background.slot && !page.background.photo_id) out.push({ kind: 'image_missing', pageIndex, elementId: null })
    for (const el of page.elements) {
      if (el.kind !== 'image') continue
      const at = { pageIndex, elementId: el.id }
      if (!el.photo_id) {
        if (el.required) out.push({ kind: 'image_missing', ...at })
        continue
      }
      if (!el.cutout) continue
      const p = byId.get(el.photo_id)
      if (!p) out.push({ kind: 'photo_unknown', ...at })
      else if (!p.cutout_of) {
        const reason = failed.get(`${el.id}:${el.photo_id}`)
        if (!reason) out.push({ kind: 'cutout_pending', ...at })
        else if (reason === 'failed') out.push({ kind: 'cutout_failed', ...at })
      }
    }
  })
  return out
}

/** Publicação agendada ou feita: o carrossel fica só para leitura, então nada é recortado (nem esperado). */
export const cutoutsFrozen = (publishStatus) => ['scheduled', 'publishing', 'published'].includes(publishStatus)

/** Espera da exportação automática: `base` e, depois de cada falha ou bloqueio, o dobro (até 5 min). */
export const autoExportDelay = (failures, base = 3000) => (failures ? Math.min(300_000, base * 2 ** failures) : base)
