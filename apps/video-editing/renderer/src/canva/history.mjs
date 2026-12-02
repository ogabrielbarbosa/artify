// Desfazer/refazer do Canva. Cada passo guarda as operações que levam de um doc ao outro (`diffOps`):
// desfazer só mexe no que a pessoa mudou, sem apagar o que o assistente escreveu em outra página.

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** Operações que transformam `from` em `to` (páginas inteiras com `page.put`). */
export function diffOps(from, to) {
  const ops = []
  const doc = {}
  if (from.ratio !== to.ratio) doc.ratio = to.ratio
  if (!same(from.theme, to.theme)) doc.theme = to.theme
  if (from.caption !== to.caption) doc.caption = to.caption
  if (from.cta !== to.cta) doc.cta = to.cta
  if (Object.keys(doc).length) ops.push({ op: 'doc.set', ...doc })
  const keep = new Set(to.pages.map((p) => p.id))
  for (const p of from.pages) if (!keep.has(p.id)) ops.push({ op: 'page.remove', id: p.id })
  const before = new Map(from.pages.map((p) => [p.id, p]))
  to.pages.forEach((p, i) => {
    const old = before.get(p.id)
    if (!old || !same(old, p) || doc.ratio) ops.push({ op: 'page.put', page: p, to: i })
  })
  // ordem final
  to.pages.forEach((p, i) => ops.push({ op: 'page.move', id: p.id, to: i }))
  return ops
}

const elAt = (doc, pageId, id) => {
  const page = doc.pages.find((p) => p.id === pageId)
  const i = page ? page.elements.findIndex((e) => e.id === id) : -1
  return { page, i, el: i >= 0 ? page.elements[i] : null }
}

/**
 * Operações que desfazem `ops` (aplicadas sobre `before`), mexendo só no que elas mexeram: um `el.set`
 * volta só as chaves que mudou, então o que o assistente escreveu depois em outros campos fica.
 */
export function invertOps(before, after, ops) {
  const inv = []
  const pageIndex = (doc, id) => doc.pages.findIndex((p) => p.id === id)
  for (const o of ops) {
    switch (o.op) {
      case 'el.set': {
        const { el } = elAt(before, o.page, o.id)
        if (el) inv.push({ op: 'el.set', page: o.page, id: o.id, patch: Object.fromEntries(Object.keys(o.patch).map((k) => [k, el[k]])) })
        break
      }
      case 'el.add':
        if (o.el?.id) inv.push({ op: 'el.remove', page: o.page, id: o.el.id })
        break
      case 'el.remove': {
        const { el, i } = elAt(before, o.page, o.id)
        if (el) inv.push({ op: 'el.add', page: o.page, el, to: i })
        break
      }
      case 'el.order': {
        const { i } = elAt(before, o.page, o.id)
        if (i >= 0) inv.push({ op: 'el.order', page: o.page, id: o.id, to: i })
        break
      }
      case 'page.put':
      case 'page.set':
      case 'page.remove':
      case 'page.move': {
        const id = o.op === 'page.put' ? o.page.id : o.id
        const i = pageIndex(before, id)
        if (i >= 0) inv.push({ op: 'page.put', page: before.pages[i], to: i })
        else inv.push({ op: 'page.remove', id })
        break
      }
      case 'page.add':
        for (const p of after.pages) if (pageIndex(before, p.id) < 0) inv.push({ op: 'page.remove', id: p.id })
        break
      case 'doc.set':
      case 'style.apply':
        inv.push(...diffOps(after, before))
        break
      default:
        break
    }
  }
  return inv.reverse()
}

/** Refazer: as mesmas operações, com página criada por `page.add` trocada pela página exata (mesmos ids). */
function redoOps(before, after, ops) {
  return ops.flatMap((o) => {
    if (o.op !== 'page.add') return [o]
    return after.pages.map((p, i) => [p, i]).filter(([p]) => !before.pages.some((b) => b.id === p.id)).map(([p, i]) => ({ op: 'page.put', page: p, to: i }))
  })
}

export function createHistory(limit = 100) {
  const steps = []
  let at = 0 // steps[0..at) estão aplicados
  return {
    push(before, after, ops) {
      steps.splice(at)
      steps.push(ops ? { undo: invertOps(before, after, ops), redo: redoOps(before, after, ops) } : { undo: diffOps(after, before), redo: diffOps(before, after) })
      if (steps.length > limit) steps.shift()
      at = steps.length
    },
    undo() {
      if (at === 0) return null
      return steps[--at].undo
    },
    redo() {
      if (at >= steps.length) return null
      return steps[at++].redo
    },
    get canUndo() {
      return at > 0
    },
    get canRedo() {
      return at < steps.length
    },
    clear() {
      steps.length = 0
      at = 0
    },
  }
}
