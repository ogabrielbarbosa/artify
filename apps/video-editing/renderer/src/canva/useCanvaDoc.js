// Estado de um carrossel aberto no Canva: o doc (com a sincronia otimista), desfazer/refazer, o ao vivo
// do assistente, o recorte automático ("Tirar o fundo", um por vez, no Mac) e a exportação automática
// das imagens (3 s depois da última mudança).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { applyOps, canvasHash, SYSTEM_STYLES } from '@canvas'
import { createSync } from './sync.mjs'
import { createHistory } from './history.mjs'
import { unwrap } from '../lib/util'
import { planCutouts } from './cutouts'

const AUTO_EXPORT_MS = 3000
const CLAUDE_GLOW_MS = 3500
const CUTOUT_WAIT_MS = 180_000
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** A primeira página com imagem obrigatória ainda vazia (ou -1). */
function missingImage(doc) {
  return doc.pages.findIndex((p) => p.elements.some((e) => e.kind === 'image' && e.required && !e.photo_id))
}

export function useCanvaDoc(cardId, { toast, active }) {
  const [card, setCard] = useState(null)
  const [doc, setDoc] = useState(null)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState(null)
  const [status, setStatus] = useState('saved')
  const [styles, setStyles] = useState(SYSTEM_STYLES)
  const [photos, setPhotos] = useState([])
  const [brand, setBrand] = useState(null)
  const [exportedHash, setExportedHash] = useState(null)
  const [exporting, setExporting] = useState(false)
  const [claude, setClaude] = useState(null) // { pageId, at }
  const [, bump] = useState(0)
  const sync = useRef(null)
  const failures = useRef(0)
  const history = useRef(createHistory())
  const stylesRef = useRef(styles)
  stylesRef.current = styles
  const platformRef = useRef('instagram')
  const photosRef = useRef([])
  const photosLoaded = useRef(false)
  const askedPhotos = useRef(new Set()) // fotos que o doc usa e a lista não tinha: recarregadas uma vez
  // Recortes: estado só da interface, nunca no doc. elementId → 'working' | 'no_subject' | 'unsupported_os' | 'failed'
  const [cutState, setCutState] = useState({})
  const [waitingCutouts, setWaitingCutouts] = useState(false)
  const cutQueue = useRef({ running: false, failed: new Set(), done: new Set() })
  const cardRef = useRef(null)
  cardRef.current = card

  const lookup = useMemo(() => ({ get: (id) => stylesRef.current.find((s) => s.id === id) }), [])
  const apply = useCallback((d, ops) => applyOps(d, ops, lookup, platformRef.current).doc, [lookup])

  const start = useCallback(
    (initial) => {
      sync.current?.dispose()
      history.current.clear()
      sync.current = createSync({
        initial,
        applyOps: apply,
        send: (ops, baseRev) => unwrap(window.artify.canvaOps(cardId, ops, baseRev)),
        onChange: (d) => setDoc(d),
        onReject: async (e) => {
          toast(e.code === 'conflict' ? e.message : `Essa mudança não foi salva: ${e.message}`, 'error')
          try {
            const r = await unwrap(window.artify.canvaGet(cardId))
            if (r.doc) sync.current?.reset(r.doc)
            setCard(r.card)
          } catch {}
        },
        onStatus: (s, e) => {
          setStatus(s)
          if (s === 'offline' && e?.message) setError(e.message)
          if (s === 'saved') setError(null)
        },
      })
      setDoc(initial)
    },
    [apply, cardId, toast],
  )

  const loadPhotos = useCallback(async () => {
    try {
      const list = await unwrap(window.artify.canvaPhotos())
      photosRef.current = list
      photosLoaded.current = true
      setPhotos(list)
      return Object.fromEntries(list.map((p) => [p.id, p.url]))
    } catch {
      return null
    }
  }, [])
  const loadStyles = useCallback(async () => {
    try {
      setStyles(await unwrap(window.artify.canvaStyles()))
    } catch {}
  }, [])

  // carregar
  useEffect(() => {
    if (!cardId) return
    let alive = true
    setDoc(null)
    setMissing(false)
    setError(null)
    setCutState({})
    cutQueue.current = { running: false, failed: new Set(), done: new Set() }
    askedPhotos.current = new Set()
    ;(async () => {
      try {
        await loadStyles()
        const r = await unwrap(window.artify.canvaGet(cardId))
        if (!alive) return
        setCard(r.card)
        platformRef.current = r.card.platform
        unwrap(window.artify.canvaBrand(r.card.platform)).then((b) => alive && setBrand(b)).catch(() => {})
        loadPhotos()
        if (!r.doc) return setMissing(true)
        setExportedHash(r.export === 'fresh' ? canvasHash(r.doc) : null)
        start(r.doc)
      } catch (e) {
        if (alive) setError(e.message)
      }
    })()
    return () => {
      alive = false
      sync.current?.dispose()
      sync.current = null
    }
  }, [cardId, start, loadPhotos, loadStyles])

  // ao vivo: o que o assistente escreve chega aqui
  useEffect(() => {
    if (!cardId) return
    window.artify.canvaWatch(cardId)
    const off = window.artify.onCanvaActivity(async (a) => {
      if (a.cardId !== cardId || a.origin_detail === 'desktop') return
      try {
        const r = await unwrap(window.artify.canvaGet(cardId))
        if (!r.doc) return
        if (!sync.current) {
          setMissing(false)
          start(r.doc)
        } else sync.current.remote(r.doc)
        if (a.slide_id) {
          setClaude({ pageId: a.slide_id, at: Date.now() })
          setTimeout(() => setClaude((c) => (c && Date.now() - c.at >= CLAUDE_GLOW_MS - 50 ? null : c)), CLAUDE_GLOW_MS)
        }
      } catch {}
    })
    return () => {
      off()
      window.artify.canvaWatch(null)
    }
  }, [cardId, start])

  /** Mudança da pessoa: aparece já, entra no desfazer e vai ao servidor. */
  const change = useCallback((ops, { record = true } = {}) => {
    const s = sync.current
    if (!s || !ops.length) return
    const before = s.doc
    const after = s.apply(ops)
    if (record && after !== before) history.current.push(before, after, ops)
    bump((n) => n + 1)
  }, [])
  const undo = useCallback(() => {
    const ops = history.current.undo()
    if (ops) sync.current?.apply(ops)
    bump((n) => n + 1)
  }, [])
  const redo = useCallback(() => {
    const ops = history.current.redo()
    if (ops) sync.current?.apply(ops)
    bump((n) => n + 1)
  }, [])

  // ---------------------------------------------------------------- recorte automático ("Tirar o fundo")
  const cutKey = (i) => `${i.elementId}:${i.photoId}`
  const cutPlan = useCallback(() => {
    const d = sync.current?.doc
    return d ? planCutouts(d, photosRef.current).filter((i) => !cutQueue.current.failed.has(cutKey(i))) : []
  }, [])

  /** Recorta o que o plano pedir, um por vez; troca a foto sem entrar no desfazer. */
  const pump = useCallback(async () => {
    const q = cutQueue.current
    if (q.running) return
    // publicação agendada ou feita: o carrossel fica só para leitura
    if (['scheduled', 'publishing', 'published'].includes(cardRef.current?.publish_status)) return
    q.running = true
    try {
      for (;;) {
        if (cutQueue.current !== q) break // outro carrossel abriu
        const next = cutPlan()[0]
        if (!next) break
        setCutState((m) => ({ ...m, [next.elementId]: 'working' }))
        let photoId = next.reuse || null
        let reason = null
        if (!photoId) {
          try {
            const r = await unwrap(window.artify.canvaCutout({ photoId: next.photoId }))
            photoId = r.photoId || null
            reason = r.reason || null
          } catch (e) {
            reason = 'failed'
            toast(`Não deu para tirar o fundo: ${e.message}`, 'error')
          }
          if (photoId) await loadPhotos()
        }
        if (cutQueue.current !== q) break
        if (!photoId) {
          q.failed.add(cutKey(next))
          setCutState((m) => ({ ...m, [next.elementId]: reason || 'failed' }))
          continue
        }
        // a pessoa (ou o Claude) pode ter mexido na imagem enquanto recortava
        const cur = sync.current?.doc.pages.find((p) => p.id === next.pageId)?.elements.find((e) => e.id === next.elementId)
        if (cur && cur.cutout && cur.photo_id === next.photoId) {
          // já trocou uma vez e voltou (o servidor recusou a mudança): não insiste
          if (q.done.has(cutKey(next))) q.failed.add(cutKey(next))
          else {
            q.done.add(cutKey(next))
            change([{ op: 'el.set', page: next.pageId, id: next.elementId, patch: { photo_id: photoId } }], { record: false })
          }
        }
        setCutState((m) => {
          const { [next.elementId]: _, ...rest } = m
          return rest
        })
      }
    } finally {
      q.running = false
    }
  }, [change, cutPlan, loadPhotos, toast])

  // roda ao abrir o doc e a cada foto nova que chega (inclusive ao vivo)
  useEffect(() => {
    if (doc) pump()
  }, [doc, photos, pump])

  // foto que o doc usa e a lista ainda não tem (o worker acabou de pôr): recarrega a lista
  useEffect(() => {
    if (!doc || !photosLoaded.current) return
    const known = new Set(photos.map((p) => p.id))
    const ids = doc.pages.flatMap((p) => [p.background.photo_id, ...p.elements.map((e) => (e.kind === 'image' ? e.photo_id : null))])
    const unknown = ids.filter((id) => id && !known.has(id) && !askedPhotos.current.has(id))
    if (!unknown.length) return
    unknown.forEach((id) => askedPhotos.current.add(id))
    loadPhotos()
  }, [doc, photos, loadPhotos])

  /** Liga ou desliga "Tirar o fundo": desligar volta para a foto original do recorte. */
  const setCutout = useCallback(
    (pageId, el, on) => {
      if (on) {
        const q = cutQueue.current
        for (const set of [q.failed, q.done]) for (const k of [...set]) if (k.startsWith(`${el.id}:`)) set.delete(k)
        setCutState((m) => {
          const { [el.id]: _, ...rest } = m
          return rest
        })
        change([{ op: 'el.set', page: pageId, id: el.id, patch: { cutout: true } }])
      } else {
        const cur = photosRef.current.find((p) => p.id === el.photo_id)
        change([{ op: 'el.set', page: pageId, id: el.id, patch: { cutout: false, ...(cur?.cutout_of ? { photo_id: cur.cutout_of } : {}) } }])
      }
    },
    [change],
  )
  const cutting = waitingCutouts || Object.values(cutState).includes('working')

  const photoMap = useMemo(() => Object.fromEntries(photos.map((p) => [p.id, p.url])), [photos])
  const hash = useMemo(() => (doc ? canvasHash(doc) : null), [doc])
  const exportState = !doc ? 'none' : exportedHash && exportedHash === hash ? 'fresh' : exportedHash ? 'stale' : 'none'

  /** Gera as imagens (para o card e/ou numa pasta do Mac). */
  const exportNow = useCallback(
    async ({ toCard = true, toFolder = false, quiet = false } = {}) => {
      const s = sync.current
      if (!s || !card) return
      const empty = missingImage(s.doc)
      if (empty >= 0) {
        if (!quiet) toast(`${empty === 0 ? 'A capa' : `A página ${empty + 1}`} ainda não tem imagem.`, 'error')
        return
      }
      // espera os recortes terminarem: a imagem tem de sair já sem fundo
      if (cutQueue.current.running || cutPlan().length) {
        setWaitingCutouts(true)
        pump()
        const until = Date.now() + CUTOUT_WAIT_MS
        while ((cutQueue.current.running || cutPlan().length) && Date.now() < until) await sleep(250)
        setWaitingCutouts(false)
        if (cutQueue.current.running || cutPlan().length) {
          if (!quiet) toast('Tirar o fundo está demorando. Tente exportar de novo em instantes.', 'error')
          return
        }
      }
      if (sync.current !== s) return
      if (s.busy) await s.flushNow()
      const d = s.doc
      if (missingImage(d) >= 0) return
      const h = canvasHash(d)
      setExporting(true)
      try {
        // URLs assinadas vencem em 1 h: pega as atuais (e as fotos que o assistente usou e o app ainda não tinha).
        const fresh = (await loadPhotos()) || photoMap
        const b = brand || (await unwrap(window.artify.canvaBrand(card.platform)))
        const r = await unwrap(
          window.artify.canvaExport({ cardId, doc: d, hash: h, photos: fresh, brand: b, platform: card.platform, toCard, toFolder, title: card.title }),
        )
        if (toCard) setExportedHash(h)
        failures.current = 0
        if (!quiet) toast(r.folder ? `Imagens salvas em ${r.folder}` : `${r.count} ${card.platform === 'linkedin' ? 'PDF pronto' : 'imagens prontas'} no card.`)
      } catch (e) {
        failures.current += 1
        if (toCard) setExportedHash(null) // a troca de mídia pode ter começado: o card não tem mais exportação válida
        if (e.code === 'stale_export') {
          // o doc do servidor andou (talvez um ao vivo perdido): alinha antes de tentar de novo
          try {
            const g = await unwrap(window.artify.canvaGet(cardId))
            if (g.doc) sync.current?.reset(g.doc)
          } catch {}
        } else if (!quiet || failures.current === 1) toast(e.message, 'error')
      } finally {
        setExporting(false)
      }
    },
    [brand, card, cardId, cutPlan, loadPhotos, photoMap, pump, toast],
  )

  // exportação automática: 3 s depois da última mudança; depois de falhar, espera cada vez mais (até 5 min)
  useEffect(() => {
    if (!active || !doc || exportState === 'fresh' || exporting || cutting || status !== 'saved' || !card || !brand) return
    if (card.publish_status === 'publishing' || card.publish_status === 'published') return
    const wait = failures.current ? Math.min(300_000, AUTO_EXPORT_MS * 2 ** failures.current) : AUTO_EXPORT_MS
    const t = setTimeout(() => exportNow({ quiet: true }), wait)
    return () => clearTimeout(t)
  }, [active, doc, exportState, exporting, cutting, status, card, brand, exportNow])

  const create = useCallback(
    async (opts) => {
      const r = await unwrap(window.artify.canvaCreate(cardId, opts))
      setMissing(false)
      start(r.doc)
    },
    [cardId, start],
  )

  return {
    card,
    doc,
    missing,
    error,
    status,
    styles,
    photos,
    photoMap,
    brand,
    exportState,
    exporting,
    cutting,
    cutState,
    setCutout,
    claude,
    change,
    undo,
    redo,
    canUndo: history.current.canUndo,
    canRedo: history.current.canRedo,
    exportNow,
    create,
    reloadPhotos: loadPhotos,
    reloadStyles: loadStyles,
  }
}
