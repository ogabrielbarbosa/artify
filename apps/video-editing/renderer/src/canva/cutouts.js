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
