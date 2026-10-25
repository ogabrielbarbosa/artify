'use client'

import { deckStale, DESIGN_PRESETS, diffDesign, mergeDesign, RENDER_LIMITS, type CarouselDesign, type DeckInput } from '@repo/render/hash'
import type { El } from '@repo/render/layout'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Eye, Images, MessageSquareText, Palette, Sparkles, X } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { RenderSection } from '@/components/pipeline/RenderSection'
import { Button, Drawer, EmptyState, Skeleton, useToast } from '@/components/ui'
import { ApiError } from '@/lib/api'
import { activitySentence } from '@/lib/carousel-activity'
import { cn } from '@/lib/cn'
import { LABELS } from '@/lib/labels'
import { renderApi as defaultRenderApi, type RenderApi } from '@/lib/queries/carousel'
import { deckApi, type DeckApi, type DeckCard, type DeckSlide } from '@/lib/queries/carousel-deck'
import { CLAUDE_ACTIVE_MS, type ActivityRow } from '@/lib/queries/carousel-editor'
import { useDeckLayout } from '@/lib/render/useDeckLayout'
import { useWorkspace } from '@/lib/workspace'
import { ActivityDrawer } from '../ActivityDrawer'
import { cardKey, isRemote, useCarouselLive } from '../useCarouselLive'
import { CaptionDrawer } from './CaptionDrawer'
import { CutNotice, cutOf } from './CutNotice'
import { EditableField } from './EditableField'
import { fieldMetrics, type DeckEditing, type DeckField } from './elToReact'
import { EmptyDeck } from './EmptyDeck'
import { SeeExport, type ExportRenderer } from './SeeExport'
import { SlideRail } from './SlideRail'
import { Stage } from './Stage'
import { TopBar, type ImagesState, type SaveState } from './TopBar'
import { diffFields, useTypewriter, type FieldChange } from './useTypewriter'
import { PRESET_KEYS, presetPatch, VisualPanel } from './VisualPanel'

const SAVE_MS = 600
const DESIGN_MS = 400
const LOCKED = new Set(['scheduled', 'publishing', 'published'])
const CTA_MAX = 200
const MAX: Record<DeckField, number> = { title: RENDER_LIMITS.titleMax, body: RENDER_LIMITS.bodyMax, cta: CTA_MAX }
type Draft = { title?: string; body?: string }
type MetaField = 'cta' | 'caption'
/** Ao vivo (I §9): sem mexer por 10 s, a próxima atividade do Claude volta a ser seguida. */
const FOLLOW_IDLE_MS = 10_000
/** Mudança do card até 10 s depois de uma linha remota conta como do Claude (digitação). */
const REMOTE_WINDOW_MS = 10_000
/** Selo "novo" no slide criado. */
const FRESH_MS = 5_000
/** Esqueleto: body vazio até 10 min depois do plano do Claude. */
const OUTLINE_MS = 10 * 60_000
type Conflict = { slideId: string; field: DeckField; text: string }
/** O que as linhas remotas disseram ter mudado: só isso conta como do Claude no card relido. */
type Claims = { keys: Set<string>; titles: boolean; newSlides: boolean; all: boolean; cta: boolean }
const noClaims = (): Claims => ({ keys: new Set(), titles: false, newSlides: false, all: false, cta: false })

const isEmpty = (o: object) => Object.keys(o).length === 0
/** Relógio dos handlers (fora do render). */
const clock = () => Date.now()

function minutesAgo(iso: string, now: number): string {
  const min = Math.max(1, Math.floor((now - Date.parse(iso)) / 60_000))
  return min < 60 ? `há ${min} min` : min < 1440 ? `há ${Math.floor(min / 60)} h` : `há ${Math.floor(min / 1440)} d`
}

/**
 * Editor do carrossel de formato único (I): o slide desenhado em DOM pela mesma árvore
 * do worker, texto editado no próprio slide e o painel Visual. Estrutura (criar, tirar,
 * reordenar) só pelo Claude. Salva texto com 600 ms (e no blur e no `pagehide`), visual com 400 ms.
 */
export function DeckEditor({
  cardId,
  api = deckApi,
  renderApi = defaultRenderApi,
  exportRenderer,
}: {
  cardId: string
  api?: DeckApi
  renderApi?: RenderApi
  exportRenderer?: ExportRenderer
}) {
  const { companyId, userId } = useWorkspace()
  const qc = useQueryClient()
  const { toast } = useToast()
  const key = cardKey(companyId, cardId)
  const card = useQuery({ queryKey: key, queryFn: () => api.loadCard(companyId, cardId) })
  const look = useQuery({ queryKey: ['carousel-look', companyId], queryFn: () => api.loadBrandDesign(companyId) })
  const platform = card.data?.platform
  const brand = useQuery({
    queryKey: ['deck-brand', companyId, platform],
    queryFn: () => api.loadBrand(companyId, platform),
    enabled: Boolean(platform),
    staleTime: 600_000,
  })
  const photos = useQuery({ queryKey: ['carousel-photos', companyId], queryFn: () => api.loadPhotos(companyId), staleTime: 30 * 60_000 })
  const renders = useQuery({ queryKey: ['card-render', companyId, cardId], queryFn: () => renderApi.load(companyId, cardId) })
  const [selected, setSelected] = useState<string | null>(null)
  const [editing, setEditing] = useState<DeckEditing | null>(null)
  const tw = useTypewriter()
  // Seguir o Claude: liga sozinho; clicar, digitar ou trocar de slide desliga.
  const [following, setFollowingState] = useState(true)
  const followingRef = useRef(true)
  const setFollowing = (v: boolean) => {
    followingRef.current = v
    setFollowingState(v)
  }
  const lastLocal = useRef(0)
  const remoteAt = useRef(0)
  const remoteAction = useRef<string | null>(null)
  const claims = useRef<Claims>(noClaims())
  /** Texto no ar (PATCH sem resposta): voltar do banco igual a ele é eco, não o Claude. */
  const inflight = useRef(new Map<string, Draft>())
  const inflightCta = useRef<string | undefined>(undefined)
  const editingRef = useRef<DeckEditing | null>(null)
  const freshTimers = useRef(new Set<ReturnType<typeof setTimeout>>())
  useEffect(() => {
    const ts = freshTimers.current
    return () => {
      for (const t of ts) clearTimeout(t)
      ts.clear()
    }
  }, [])
  /** Para onde pular quando o card relido chegar. */
  const jump = useRef<{ id: string } | { firstEmpty: true } | null>(null)
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set())
  const [conflict, setConflict] = useState<Conflict | null>(null)
  const onRemote = (row: ActivityRow) => {
    const t = Date.now()
    if (t - remoteAt.current > REMOTE_WINDOW_MS) claims.current = noClaims()
    remoteAt.current = t
    remoteAction.current = row.action
    const cl = claims.current
    if (row.action === 'slide_set' && row.slide_id) for (const f of row.fields) cl.keys.add(`${row.slide_id}:${f}`)
    if (row.action === 'slide_added' && row.slide_id) cl.newSlides = true
    if (row.action === 'outline_set') {
      cl.titles = true
      cl.newSlides = true
    }
    if (row.action === 'slides_replaced') cl.all = true
    if (row.action === 'meta_set' && row.fields.includes('cta')) cl.cta = true
    let follow = followingRef.current
    // Campo aberto não é estar parado: o Claude não tira a pessoa dele.
    if (!follow && editingRef.current === null && t - lastLocal.current >= FOLLOW_IDLE_MS) {
      follow = true
      setFollowing(true)
    }
    if (!follow) return
    if (row.action === 'outline_set') jump.current = { firstEmpty: true }
    else if (row.slide_id) {
      const id = row.slide_id
      // Slide que já existe: pula já; slide novo, quando o card relido chegar.
      if ((card.data?.slides ?? []).some((s) => s.id === id)) {
        jump.current = null
        setEditing(null)
        setSelected(id)
      } else jump.current = { id }
    }
  }
  const live = useCarouselLive(api, companyId, cardId, userId, onRemote)
  useEffect(() => {
    editingRef.current = editing
  }, [editing])

  const [panel, setPanel] = useState<'visual' | null>(null)
  const [drawer, setDrawer] = useState<'activity' | 'caption' | 'images' | 'export' | null>(null)
  const [saving, setSaving] = useState(0)
  const [saveError, setSaveError] = useState(false)
  // Relógio do "Claude editou há N min".
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])

  // Rascunhos: o estado desenha; o ref é o que os timers e o `pagehide` leem (sempre o mais novo).
  const [drafts, setDraftsState] = useState<Record<string, Draft>>({})
  const draftsRef = useRef(drafts)
  const setDrafts = (fn: (cur: Record<string, Draft>) => Record<string, Draft>) => {
    draftsRef.current = fn(draftsRef.current)
    setDraftsState(draftsRef.current)
  }
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>())

  const [meta, setMetaState] = useState<Partial<Record<MetaField, string>>>({})
  const metaRef = useRef(meta)
  const setMeta = (fn: (cur: Partial<Record<MetaField, string>>) => Partial<Record<MetaField, string>>) => {
    metaRef.current = fn(metaRef.current)
    setMetaState(metaRef.current)
  }
  const metaTimers = useRef(new Map<MetaField, ReturnType<typeof setTimeout>>())

  const [designDraft, setDesignDraftState] = useState<Partial<CarouselDesign>>({})
  const designRef = useRef(designDraft)
  const setDesignDraft = (next: Partial<CarouselDesign>) => {
    designRef.current = next
    setDesignDraftState(next)
  }
  const designTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const data = card.data
  const locked = data ? LOCKED.has(data.publishStatus) : false
  const slides: DeckSlide[] = useMemo(() => (data?.slides ?? []).map((s) => ({ ...s, ...drafts[s.id] })), [data?.slides, drafts])
  const found = slides.findIndex((s) => s.id === selected)
  const index = found >= 0 ? found : 0
  const current = slides[index]
  const cta = meta.cta ?? data?.cta ?? ''
  const caption = meta.caption ?? data?.caption ?? ''

  const brandDesign = useMemo(() => mergeDesign(look.data), [look.data])
  const design = useMemo(() => mergeDesign(look.data, data?.override, designDraft), [look.data, data?.override, designDraft])
  const own = useMemo(() => !isEmpty(diffDesign(brandDesign, design)), [brandDesign, design])

  const photoMap = useMemo(() => Object.fromEntries((photos.data ?? []).map((p) => [p.id, p.url])), [photos.data])
  const slideInputs = useMemo(() => slides.map((s) => ({ id: s.id, title: s.title, body: s.body, photo_id: s.photo_id })), [slides])
  const ctaInput = cta || null
  // O desenho mostra o texto parcial da digitação do Claude; o hash e o que se salva, o de verdade.
  const { shown } = tw
  const shownInputs = useMemo(
    () => slideInputs.map((s) => ({ ...s, title: shown(s.id, 'title', s.title), body: shown(s.id, 'body', s.body) })),
    [slideInputs, shown],
  )
  const lastId = slides.at(-1)?.id
  const ctaShown = (lastId ? shown(lastId, 'cta', cta) : cta) || null
  const input = useMemo<DeckInput | null>(
    // `placeholders`: campo vazio continua clicável (e o editor não desmonta ao apagar tudo).
    () => (data ? { design, slides: shownInputs, cta: ctaShown, photos: photoMap, placeholders: true, ...(brand.data ? { brand: brand.data } : {}) } : null),
    [data, design, shownInputs, ctaShown, photoMap, brand.data],
  )
  // "Ver como vai sair" mostra o de verdade, não o parcial da digitação.
  const realInput = useMemo<DeckInput | null>(
    () => (data ? { design, slides: slideInputs, cta: ctaInput, photos: photoMap, placeholders: true, ...(brand.data ? { brand: brand.data } : {}) } : null),
    [data, design, slideInputs, ctaInput, photoMap, brand.data],
  )
  const writingIdx = tw.active ? slides.findIndex((s) => s.id === tw.active!.slideId) : -1
  const writing: DeckEditing | null = tw.active && writingIdx >= 0 ? { slide: writingIdx, field: tw.active.field } : null
  // Só os slides em edição ou em digitação são remedidos a cada tecla/quadro; o CTA mexe na medida toda.
  const onlyKey = [editing && editing.field !== 'cta' ? editing.slide : null, writing && writing.field !== 'cta' ? writing.slide : null]
    .filter((i): i is number => i !== null)
    .join(',')
  const anyCta = editing?.field === 'cta' || writing?.field === 'cta'
  const onlyEditing = useMemo(() => (onlyKey && !anyCta ? [...new Set(onlyKey.split(',').map(Number))] : undefined), [onlyKey, anyCta])
  const layout = useDeckLayout(input, onlyEditing)
  const els: (El | null | undefined)[] = slides.map((_, i) => layout.els?.[i])

  // --- Ao vivo: o card relido depois de uma linha remota vira digitação, selo "novo" e pulo ---
  const prevData = useRef<DeckCard | null | undefined>(undefined)
  useLayoutEffect(() => {
    const prev = prevData.current
    prevData.current = data
    if (!prev || !data || prev === data) return
    if (Date.now() - remoteAt.current > REMOTE_WINDOW_MS) {
      // Janela vencida: nada mais é atribuído ao Claude, nem o pulo pendente.
      claims.current = noClaims()
      jump.current = null
      return
    }
    const before = new Set(prev.slides.map((s) => s.id))
    const cl = claims.current
    // Slides vazios do plano viram esqueleto: os títulos deles não entram na fila de digitação.
    const outline = remoteAction.current === 'outline_set'
    const play: FieldChange[] = []
    for (const c of diffFields(prev, data)) {
      const key = `${c.slideId}:${c.field}`
      const isNew = !before.has(c.slideId)
      const claimed = cl.all || (c.field === 'cta' ? cl.cta : cl.keys.has(key) || (cl.newSlides && isNew) || (cl.titles && c.field === 'title'))
      // Mudança que nenhuma linha remota anunciou (ex.: o próprio salvar): só aplica.
      if (!claimed) continue
      cl.keys.delete(key)
      if (outline && isNew) continue
      const sent = c.field === 'cta' ? inflightCta.current : inflight.current.get(c.slideId)?.[c.field]
      if (sent === c.to) continue // eco do PATCH que ainda está no ar
      const local = c.field === 'cta' ? metaRef.current.cta : draftsRef.current[c.slideId]?.[c.field]
      if (local === c.to) continue // o próprio texto voltando do salvar
      if (local !== undefined) {
        // A pessoa tem texto por salvar neste campo: o dela fica, o toast oferece o do Claude.
        setConflict({ slideId: c.slideId, field: c.field, text: c.to })
        continue
      }
      play.push(c)
    }
    if (play.length) tw.start(play)

    const added = data.slides.filter((s) => !before.has(s.id)).map((s) => s.id)
    if (added.length) {
      setFresh((cur) => new Set([...cur, ...added]))
      const t = setTimeout(() => {
        freshTimers.current.delete(t)
        setFresh((cur) => new Set([...cur].filter((id) => !added.includes(id))))
      }, FRESH_MS)
      freshTimers.current.add(t)
    }

    const j = jump.current
    if (j) {
      const target = 'id' in j ? data.slides.find((s) => s.id === j.id) : data.slides.find((s) => s.body === '')
      if (target || !('id' in j)) jump.current = null
      if (target) {
        setEditing(null)
        setSelected(target.id)
      }
    }
  }, [data]) // eslint-disable-line react-hooks/exhaustive-deps

  /** "Usar o do Claude": o rascunho sai (e o salvamento dele); já salvo, grava o do Claude. */
  function takeClaudeText(c: Conflict) {
    setConflict(null)
    if (c.field === 'cta') {
      if (metaRef.current.cta === undefined) return changeMeta('cta', c.text)
      const t = metaTimers.current.get('cta')
      if (t) clearTimeout(t)
      metaTimers.current.delete('cta')
      setMeta((cur) => {
        const next = { ...cur }
        delete next.cta
        return next
      })
      return
    }
    const field = c.field
    const draft = draftsRef.current[c.slideId]
    if (draft?.[field] === undefined) {
      setDrafts((cur) => ({ ...cur, [c.slideId]: { ...cur[c.slideId], [field]: c.text } }))
      void saveSlideNow(c.slideId)
      return
    }
    const rest: Draft = { ...draft }
    delete rest[field]
    setDrafts((cur) => {
      const next = { ...cur }
      if (isEmpty(rest)) delete next[c.slideId]
      else next[c.slideId] = rest
      return next
    })
    if (isEmpty(rest)) {
      const t = timers.current.get(c.slideId)
      if (t) clearTimeout(t)
      timers.current.delete(c.slideId)
    }
  }

  const refresh = () => qc.invalidateQueries({ queryKey: key })
  const fail = (description = 'Tente de novo em instantes.') => {
    setSaveError(true)
    toast({ title: 'Não deu para salvar', description, tone: 'error' })
  }
  async function track<T>(p: Promise<T>): Promise<T> {
    setSaving((n) => n + 1)
    try {
      const r = await p
      setSaveError(false)
      return r
    } finally {
      setSaving((n) => n - 1)
    }
  }

  const goTo = (i: number) => {
    const s = slides[Math.max(0, Math.min(slides.length - 1, i))]
    if (!s) return
    if (s.id !== current?.id) setEditing(null)
    setSelected(s.id)
  }
  /** A pessoa mexeu: para de seguir o Claude. */
  const touch = () => {
    lastLocal.current = clock()
    jump.current = null
    if (followingRef.current) setFollowing(false)
  }
  const userGoTo = (i: number) => {
    touch()
    goTo(i)
  }

  // --- Texto do slide ---
  async function saveSlideNow(slideId: string) {
    const t = timers.current.get(slideId)
    if (t) clearTimeout(t)
    timers.current.delete(slideId)
    const sent = draftsRef.current[slideId]
    if (!sent || isEmpty(sent)) return
    inflight.current.set(slideId, sent)
    try {
      try {
        await track(api.saveSlide(cardId, slideId, sent))
        await refresh()
      } finally {
        if (inflight.current.get(slideId) === sent) inflight.current.delete(slideId)
      }
      // Só sai do rascunho o que não mudou enquanto o PATCH ia.
      setDrafts((cur) => {
        const now = cur[slideId]
        if (!now) return cur
        const rest: Draft = { ...now }
        for (const k of Object.keys(sent) as (keyof Draft)[]) if (rest[k] === sent[k]) delete rest[k]
        const next = { ...cur }
        if (isEmpty(rest)) delete next[slideId]
        else next[slideId] = rest
        return next
      })
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        // O slide sumiu (o Claude refez o plano): o rascunho não tem onde cair.
        setDrafts((cur) => {
          const next = { ...cur }
          delete next[slideId]
          return next
        })
        await refresh()
        toast({ title: 'Os slides mudaram enquanto você editava', description: 'Recarreguei os slides; confira o que você estava escrevendo.', tone: 'info' })
      } else fail()
    }
  }

  function changeText(slide: number, field: DeckField, value: string) {
    touch()
    if (field === 'cta') return changeMeta('cta', value)
    const s = slides[slide]
    if (!s) return
    setDrafts((cur) => ({ ...cur, [s.id]: { ...cur[s.id], [field]: value } }))
    const t = timers.current.get(s.id)
    if (t) clearTimeout(t)
    timers.current.set(s.id, setTimeout(() => void saveSlideNow(s.id), SAVE_MS))
  }

  /** Esc ou blur: sai da edição e salva já o que estava esperando (pode vir duas vezes). */
  function exitField(slide: number, field: DeckField) {
    setEditing((cur) => (cur && cur.slide === slide && cur.field === field ? null : cur))
    if (field === 'cta') {
      if (metaTimers.current.has('cta')) void saveMetaNow('cta')
      return
    }
    const id = slides[slide]?.id
    if (id && timers.current.has(id)) void saveSlideNow(id)
  }

  // --- Legenda e CTA (um timer por campo) ---
  async function saveMetaNow(field: MetaField) {
    const t = metaTimers.current.get(field)
    if (t) clearTimeout(t)
    metaTimers.current.delete(field)
    const value = metaRef.current[field]
    if (value === undefined) return
    if (field === 'cta') inflightCta.current = value
    try {
      try {
        await track(api.saveMeta(cardId, { [field]: value || null }))
        await refresh()
      } finally {
        if (field === 'cta' && inflightCta.current === value) inflightCta.current = undefined
      }
      setMeta((cur) => {
        if (cur[field] !== value) return cur
        const next = { ...cur }
        delete next[field]
        return next
      })
    } catch {
      fail()
    }
  }
  function changeMeta(field: MetaField, value: string) {
    setMeta((cur) => ({ ...cur, [field]: value }))
    const t = metaTimers.current.get(field)
    if (t) clearTimeout(t)
    metaTimers.current.set(field, setTimeout(() => void saveMetaNow(field), SAVE_MS))
  }

  // --- Visual (otimista; só as chaves tocadas) ---
  /** Salva o que está pendente do visual; `false` = falhou (o rascunho fica). */
  async function saveDesignNow(): Promise<boolean> {
    if (designTimer.current) clearTimeout(designTimer.current)
    designTimer.current = null
    const sent = designRef.current
    if (isEmpty(sent)) return true
    try {
      await track(api.saveCardDesign(cardId, { patch: sent }))
      await refresh()
      const rest: Record<string, unknown> = { ...designRef.current }
      for (const [k, v] of Object.entries(sent)) if (rest[k] === v) delete rest[k]
      setDesignDraft(rest as Partial<CarouselDesign>)
      return true
    } catch (err) {
      fail(err instanceof ApiError && err.message !== err.code ? err.message : undefined)
      return false
    }
  }
  function changeDesign(patch: Partial<CarouselDesign>) {
    setDesignDraft({ ...designRef.current, ...patch })
    if (designTimer.current) clearTimeout(designTimer.current)
    designTimer.current = setTimeout(() => void saveDesignNow(), DESIGN_MS)
  }
  async function promote() {
    try {
      // O visual pendente não salvou: promover levaria o da marca sem ele.
      if (!(await saveDesignNow())) return
      await track(api.saveCardDesign(cardId, { promote: true }))
      await Promise.all([qc.invalidateQueries({ queryKey: ['carousel-look', companyId] }), refresh()])
      toast({ title: 'Visual salvo como padrão da marca', tone: 'success' })
    } catch {
      fail()
    }
  }
  async function resetDesign() {
    if (designTimer.current) clearTimeout(designTimer.current)
    designTimer.current = null
    setDesignDraft({})
    try {
      await track(api.saveCardDesign(cardId, { reset: true }))
      await refresh()
    } catch {
      fail()
    }
  }

  // --- Foto ---
  async function setPhoto(slideIds: string[], photoId: string | null) {
    try {
      // Um por vez: cada PATCH grava atividade e relê o card.
      for (const id of slideIds) await track(api.saveSlide(cardId, id, { photoId }))
      await refresh()
    } catch {
      fail()
    }
  }
  async function uploadPhoto(file: File) {
    try {
      const { compressPhoto } = await import('./PhotoPicker')
      const { blob, width, height } = await compressPhoto(file)
      const { id } = await track(api.uploadPhoto(blob, width, height))
      await qc.invalidateQueries({ queryKey: ['carousel-photos', companyId] })
      if (current) await setPhoto([current.id], id)
    } catch {
      toast({ title: 'Não deu para enviar a foto', description: 'Tente uma imagem JPEG ou PNG de até 5 MB.', tone: 'error' })
    }
  }

  // --- Sair da página antes do debounce não perde nada (`pagehide`, token já resolvido) ---
  const tokenRef = useRef<string | null>(null)
  useEffect(() => {
    let alive = true
    const load = () =>
      void api
        .getToken()
        .then((t) => {
          if (alive) tokenRef.current = t
        })
        .catch(() => {})
    load()
    const every = setInterval(load, 4 * 60_000)
    window.addEventListener('focus', load)
    return () => {
      alive = false
      clearInterval(every)
      window.removeEventListener('focus', load)
    }
  }, [api])

  const flushRef = useRef<() => void>(() => {})
  useEffect(() => {
    flushRef.current = () => {
      const token = tokenRef.current
      const enc = encodeURIComponent
      for (const [slideId, t] of timers.current) {
        clearTimeout(t)
        const draft = draftsRef.current[slideId]
        if (!draft || isEmpty(draft)) continue
        if (token) api.sendNow(companyId, `/v1/pipeline/${enc(cardId)}/slides/${enc(slideId)}`, 'PATCH', draft, token)
        else void api.saveSlide(cardId, slideId, draft, { keepalive: true }).catch(() => {})
      }
      timers.current.clear()
      for (const [field, t] of metaTimers.current) {
        clearTimeout(t)
        const v = metaRef.current[field]
        if (v === undefined) continue
        const body = { [field]: v || null }
        if (token) api.sendNow(companyId, `/v1/pipeline/${enc(cardId)}/carousel`, 'PATCH', body, token)
        else void api.saveMeta(cardId, body, { keepalive: true }).catch(() => {})
      }
      metaTimers.current.clear()
      if (designTimer.current) {
        clearTimeout(designTimer.current)
        designTimer.current = null
        const patch = designRef.current
        if (!isEmpty(patch)) {
          if (token) api.sendNow(companyId, `/v1/pipeline/${enc(cardId)}/carousel-design`, 'PATCH', { patch }, token)
          else void api.saveCardDesign(cardId, { patch }, { keepalive: true }).catch(() => {})
        }
      }
    }
  })
  useEffect(() => {
    const onHide = () => flushRef.current()
    window.addEventListener('pagehide', onHide)
    return () => {
      window.removeEventListener('pagehide', onHide)
      flushRef.current()
    }
  }, [])

  // ← → trocam de slide fora da edição.
  const goRef = useRef(goTo)
  const indexRef = useRef(index)
  const drawerRef = useRef(drawer)
  useEffect(() => {
    goRef.current = userGoTo
    indexRef.current = index
    drawerRef.current = drawer
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return
      // Gaveta ou janela aberta: as setas são dela (ou de ninguém), não do Palco.
      if (drawerRef.current !== null) return
      if (e.key === 'ArrowLeft') goRef.current(indexRef.current - 1)
      if (e.key === 'ArrowRight') goRef.current(indexRef.current + 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  if (card.isPending) return <Skeleton className="m-8 h-96" />
  if (!data) {
    return (
      <EmptyState
        className="m-8"
        title="Carrossel não encontrado"
        description="Só carrosséis do Instagram e documentos do LinkedIn abrem no editor."
        action={
          <Button variant="secondary" asChild>
            <Link href="/carrosseis">Voltar para Carrosséis</Link>
          </Button>
        }
      />
    )
  }

  // Imagens: desatualizadas pelo hash do visual e do conteúdo (render sem `design`, sempre).
  const r = renders.data
  const stale = r?.render
    ? deckStale({ contentHash: r.render.content_hash, renderDesign: r.render.design ?? null, current: { design, slides: slideInputs, cta: ctaInput } })
    : false
  const running = r?.job && (r.job.status === 'queued' || r.job.status === 'running')
  const images: ImagesState = running ? 'running' : !r?.render ? 'none' : stale ? 'stale' : 'fresh'

  const cut = cutOf(layout.warnings, index + 1)
  const save: SaveState = saving > 0 ? 'saving' : saveError ? 'error' : 'saved'
  const lastMcp = live.activity.find((a) => a.origin === 'mcp')
  const outline = live.activity.find((a) => a.action === 'outline_set' && isRemote(a, userId))
  const outlineRecent = outline ? now - Date.parse(outline.created_at) < OUTLINE_MS : false
  const skeletons = slides.map((s, i) => outlineRecent && !locked && s.body === '' && editing?.slide !== i)
  const slideNumber = (id: string) => {
    const i = slides.findIndex((s) => s.id === id)
    return i >= 0 ? i + 1 : null
  }
  const presence = live.claudeActive ? (
    <Presence active label="Claude escrevendo agora" />
  ) : lastMcp && now - Date.parse(lastMcp.created_at) > CLAUDE_ACTIVE_MS ? (
    <Presence label={`Claude editou ${minutesAgo(lastMcp.created_at, now)}`} />
  ) : null
  const limit = `até ${RENDER_LIMITS.slides[data.platform]} no ${LABELS.platform[data.platform]}`

  const renderEditor = (field: DeckField, node: El, slide: number) => {
    const m = fieldMetrics(node)
    const s = slides[slide]
    const value = field === 'cta' ? cta : (s?.[field] ?? '')
    return (
      <EditableField
        value={value}
        field={field}
        size={m.size}
        width={m.width}
        font={m.font}
        weight={field === 'title' ? 700 : 400}
        lineHeight={m.lineHeight || design.line_height}
        color={s?.photo_id ? design.photo_text : design.text}
        align={m.align}
        maxChars={MAX[field]}
        onChange={(v) => changeText(slide, field, v)}
        onExit={() => exitField(slide, field)}
      />
    )
  }

  const quick = (
    <>
      <button
        type="button"
        onClick={() => setPanel((p) => (p ? null : 'visual'))}
        aria-expanded={panel === 'visual'}
        className="inline-flex cursor-pointer items-center gap-1.5 text-caption text-text-secondary hover:text-text-primary"
      >
        <Palette aria-hidden className="size-3.5" />
        Visual
      </button>
      <div className="flex items-center gap-2">
        {PRESET_KEYS.map((k) => {
          const p = DESIGN_PRESETS[k]
          const on = design.background === p.background && design.text === p.text
          return (
            <button
              key={k}
              type="button"
              aria-label={`Cores: ${p.label}`}
              title={p.label}
              disabled={locked}
              onClick={() => changeDesign(presetPatch(k))}
              className={cn('size-7 cursor-pointer rounded-full border disabled:cursor-not-allowed', on ? 'border-brand ring-2 ring-brand' : 'border-border-strong')}
              style={{ background: p.background }}
            />
          )
        })}
      </div>
    </>
  )

  return (
    // O `main` do shell tem `pb-28` (indicador de jobs): o editor ocupa a altura toda por cima dele.
    <div className="-mb-28 flex h-[calc(100%+7rem)] min-h-[560px] flex-col bg-bg-deep">
      <TopBar
        cardId={data.id}
        title={data.title}
        platform={data.platform}
        status={data.status}
        save={save}
        presence={presence}
        images={images}
        onActivity={() => setDrawer('activity')}
        onCaption={() => setDrawer('caption')}
        onSeeExport={() => setDrawer('export')}
        onImages={() => setDrawer('images')}
      />
      {locked && (
        <p role="note" className="shrink-0 border-b border-border bg-info-muted px-4 py-2 text-caption text-info">
          A publicação está agendada ou feita: o carrossel fica só para leitura. Cancele na pipeline para editar.
        </p>
      )}

      {slides.length === 0 ? (
        <EmptyDeck title={data.title} />
      ) : (
        <div className="flex min-h-0 flex-1">
          <Stage
            els={els}
            index={index}
            onIndex={userGoTo}
            editing={editing}
            {...(locked
              ? {}
              : {
                  onFieldClick: (slide: number, field: DeckField) => {
                    touch()
                    setEditing({ slide, field })
                  },
                  onSkeletonClick: (slide: number) => {
                    touch()
                    setEditing({ slide, field: 'body' })
                  },
                })}
            renderEditor={renderEditor}
            writing={writing}
            skeletons={skeletons}
            barExtra={following && live.claudeActive ? <Following /> : null}
            cut={cut.fields}
            below={cut.fields.length ? <CutNotice chars={cut.chars} /> : null}
          />
          {panel === 'visual' && (
            <VisualPanel
              design={design}
              own={own}
              locked={locked}
              photos={photos.data ?? []}
              photoId={current?.photo_id ?? null}
              onChange={changeDesign}
              onPromote={() => void promote()}
              onReset={() => void resetDesign()}
              onPickPhoto={(id) => current && void setPhoto([current.id], id)}
              onUploadPhoto={uploadPhoto}
              onUsePhotoInAll={() => current?.photo_id && void setPhoto(slides.map((s) => s.id), current.photo_id)}
              onRemovePhoto={() => current && void setPhoto([current.id], null)}
              onClose={() => setPanel(null)}
            />
          )}
        </div>
      )}

      {slides.length > 0 && (
        <SlideRail
          items={slides.map((s, i) => ({
            id: s.id,
            el: els[i],
            cut: cutOf(layout.warnings, i + 1).fields.length > 0,
            touched: live.touched.has(s.id),
            fresh: fresh.has(s.id),
            creating: skeletons[i],
          }))}
          index={index}
          onIndex={userGoTo}
          limit={limit}
          right={quick}
        />
      )}

      {/* Celular: Visual · Legenda · Gerar imagens. */}
      <div className="flex shrink-0 items-center gap-2 bg-bg px-4 pt-2.5 pb-7 md:hidden">
        <button
          type="button"
          aria-label="Visual"
          onClick={() => setPanel((p) => (p ? null : 'visual'))}
          className="grid size-10 cursor-pointer place-items-center rounded-pill border border-border-strong text-text-primary"
        >
          <Palette aria-hidden className="size-4.5" />
        </button>
        <button
          type="button"
          aria-label="Legenda"
          onClick={() => setDrawer('caption')}
          className="grid size-10 cursor-pointer place-items-center rounded-pill border border-border-strong text-text-primary"
        >
          <MessageSquareText aria-hidden className="size-4.5" />
        </button>
        <button
          type="button"
          onClick={() => setDrawer('images')}
          className="inline-flex h-10 flex-1 cursor-pointer items-center justify-center gap-2 rounded-pill bg-primary text-body font-medium text-primary-foreground"
        >
          <Images aria-hidden className="size-4" />
          Gerar imagens
        </button>
      </div>

      <ActivityDrawer
        open={drawer === 'activity'}
        onOpenChange={(o) => setDrawer(o ? 'activity' : null)}
        activity={live.activity}
        slides={slides}
        userId={userId}
        describe={(r) => activitySentence(r, slideNumber, userId, slides.length)}
        live
      />
      {conflict && <ConflictNotice text={conflict.text} onUse={() => takeClaudeText(conflict)} onClose={() => setConflict(null)} />}
      <CaptionDrawer
        open={drawer === 'caption'}
        onOpenChange={(o) => {
          if (!o) {
            if (metaTimers.current.has('caption')) void saveMetaNow('caption')
            if (metaTimers.current.has('cta')) void saveMetaNow('cta')
          }
          setDrawer(o ? 'caption' : null)
        }}
        caption={caption}
        cta={cta}
        locked={locked}
        onCaption={(v) => changeMeta('caption', v)}
        onCta={(v) => changeMeta('cta', v)}
      />
      <Drawer open={drawer === 'images'} onOpenChange={(o) => setDrawer(o ? 'images' : null)} title="Imagens">
        <RenderSection
          companyId={companyId}
          cardId={data.id}
          platform={data.platform}
          format={data.format}
          content={{ slides, cta: ctaInput }}
          publishStatus={data.publishStatus}
          template={undefined}
          stale={stale}
          onWarningClick={(n) => {
            setDrawer(null)
            userGoTo(n - 1)
          }}
          api={renderApi}
        />
      </Drawer>
      <SeeExport
        open={drawer === 'export'}
        onOpenChange={(o) => setDrawer(o ? 'export' : null)}
        input={realInput}
        index={index}
        {...(exportRenderer ? { renderer: exportRenderer } : {})}
      />
    </div>
  )
}

function Presence({ label, active = false }: { label: string; active?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-2 rounded-pill border pr-3 pl-1.5 text-caption',
        active ? 'border-brand-orange/50 bg-brand-orange-muted text-brand-orange' : 'border-border text-text-secondary',
      )}
    >
      <span className="grid size-5.5 place-items-center rounded-full bg-brand-orange-muted text-brand-orange">
        <Sparkles aria-hidden className={cn('size-3', active && 'animate-pulse')} />
      </span>
      <span className="hidden md:inline">{label}</span>
      {active && <span aria-hidden className="size-2 animate-pulse rounded-full bg-brand-orange ring-2 ring-brand-orange/30" />}
    </span>
  )
}

function Following() {
  return (
    <span className="inline-flex h-7 items-center gap-1.5 border-l border-border px-3 text-caption text-text-secondary">
      <Eye aria-hidden className="size-3.5" />
      Seguindo o Claude
    </span>
  )
}

/** "O Claude mudou este texto": o texto da pessoa fica; "Ver" mostra o do Claude. */
function ConflictNotice({ text, onUse, onClose }: { text: string; onUse(): void; onClose(): void }) {
  const [open, setOpen] = useState(false)
  return (
    <div
      role="status"
      className="fixed bottom-4 left-1/2 z-[60] flex w-80 max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col gap-2 rounded-md border border-border bg-popover px-3.5 py-3 shadow-overlay"
    >
      <div className="flex items-start gap-3">
        <Sparkles aria-hidden className="mt-px size-4 shrink-0 text-brand-orange" />
        <p className="min-w-0 flex-1 text-sm font-medium text-text-primary">O Claude mudou este texto</p>
        <button type="button" aria-label="Fechar" onClick={onClose} className="cursor-pointer text-text-secondary hover:text-text-primary">
          <X aria-hidden className="size-3.5" />
        </button>
      </div>
      {open && <blockquote className="max-h-32 overflow-y-auto border-l-2 border-brand-orange pl-2.5 text-caption whitespace-pre-wrap text-text-secondary">{text}</blockquote>}
      <div className="flex items-center gap-3 pl-7">
        <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="cursor-pointer text-caption font-medium text-text-secondary hover:text-text-primary">
          Ver
        </button>
        <button type="button" onClick={onUse} className="cursor-pointer text-caption font-medium text-brand-orange hover:underline">
          Usar o do Claude
        </button>
      </div>
    </div>
  )
}
