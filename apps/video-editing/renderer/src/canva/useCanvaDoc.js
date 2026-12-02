// Estado de um carrossel aberto no Canva: o doc (com a sincronia otimista), desfazer/refazer, o ao vivo
// do assistente e a exportação automática das imagens (3 s depois da última mudança).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { applyOps, canvasHash, SYSTEM_STYLES } from '@canvas'
import { createSync } from './sync.mjs'
import { createHistory } from './history.mjs'
import { unwrap } from '../lib/util'

const AUTO_EXPORT_MS = 3000
const CLAUDE_GLOW_MS = 3500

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

  const photoMap = useMemo(() => Object.fromEntries(photos.map((p) => [p.id, p.url])), [photos])
  const hash = useMemo(() => (doc ? canvasHash(doc) : null), [doc])
  const exportState = !doc ? 'none' : exportedHash && exportedHash === hash ? 'fresh' : exportedHash ? 'stale' : 'none'

  /** Gera as imagens (para o card e/ou numa pasta do Mac). */
  const exportNow = useCallback(
    async ({ toCard = true, toFolder = false, quiet = false } = {}) => {
      const s = sync.current
      if (!s || !card) return
      if (s.busy) await s.flushNow()
      const d = s.doc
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
    [brand, card, cardId, loadPhotos, photoMap, toast],
  )

  // exportação automática: 3 s depois da última mudança; depois de falhar, espera cada vez mais (até 5 min)
  useEffect(() => {
    if (!active || !doc || exportState === 'fresh' || exporting || status !== 'saved' || !card || !brand) return
    if (card.publish_status === 'publishing' || card.publish_status === 'published') return
    const wait = failures.current ? Math.min(300_000, AUTO_EXPORT_MS * 2 ** failures.current) : AUTO_EXPORT_MS
    const t = setTimeout(() => exportNow({ quiet: true }), wait)
    return () => clearTimeout(t)
  }, [active, doc, exportState, exporting, status, card, brand, exportNow])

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
