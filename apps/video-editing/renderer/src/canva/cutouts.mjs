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
 * O que impede exportar agora, na ordem da página. `failed`: chaves `${elementId}:${photoId}` cujo
 * recorte não deu. Tipos:
 * - `image_missing`: imagem obrigatória vazia (recusa);
 * - `photo_unknown`: imagem com "Tirar o fundo" cuja foto a lista ainda não tem (não dá para saber se já
 *   é recorte: espera a lista);
 * - `cutout_pending`: recorte ainda por fazer (espera a fila);
 * - `cutout_failed`: o recorte não deu e a foto segue com fundo (recusa: a pessoa desliga a chave).
 * @returns {{ kind: 'image_missing'|'photo_unknown'|'cutout_pending'|'cutout_failed', pageIndex: number, elementId: string }[]}
 */
export function exportBlockers(doc, photos, failed = new Set()) {
  if (!doc) return []
  const byId = new Map((photos || []).map((p) => [p.id, p]))
  const out = []
  doc.pages.forEach((page, pageIndex) => {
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
      else if (!p.cutout_of) out.push({ kind: failed.has(`${el.id}:${el.photo_id}`) ? 'cutout_failed' : 'cutout_pending', ...at })
    }
  })
  return out
}
