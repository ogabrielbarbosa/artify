import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  RefreshCw, Search, ExternalLink, CalendarDays, Film, Images, FileText, Image as ImageIcon, File,
  Video, X, Mic, Clapperboard, AlertTriangle, LayoutGrid, Sparkles, Eye, Heart, MessageCircle, ChevronDown, LayoutTemplate } from 'lucide-react'
import { Badge, Button, Empty, PageHeader, Segmented, Select, useToast } from '../components/ui'
import { Instagram, Linkedin } from '../components/icons'
import { LABELS, STATUSES, STATUS_COLOR, bus, cn, fmtDate, fmtDateLong, fmtNum, narrationFromCard, unwrap } from '../lib/util'

const FORMAT_ICON = { reel: Film, carousel: Images, text: FileText, image: ImageIcon, document: File, video: Video }
const PlatformIcon = ({ p, className }) => (p === 'linkedin' ? <Linkedin className={className} /> : <Instagram className={className} />)

export default function Content({ user, active }) {
  const toast = useToast()
  const [cards, setCards] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const [q, setQ] = useState('')
  const [platform, setPlatform] = useState('all')
  const [format, setFormat] = useState('')
  const [openId, setOpenId] = useState(null)

  const load = useCallback(async (quiet) => {
    if (!quiet) setLoading(true)
    setError(null)
    try {
      setCards(await unwrap(window.artify.contentBoard()))
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => { load() }, [load])
  // Atualiza ao voltar para a aba e ao focar a janela (o site e o Claude mexem na pipeline).
  useEffect(() => { if (active && cards) load(true) }, [active]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const f = () => active && load(true)
    window.addEventListener('focus', f)
    return () => window.removeEventListener('focus', f)
  }, [active, load])

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase()
    return (cards || []).filter((c) =>
      (platform === 'all' || c.platform === platform) && (!format || c.format === format) && (!term || c.title.toLowerCase().includes(term)))
  }, [cards, q, platform, format])
  const columns = useMemo(() => Object.fromEntries(STATUSES.map((s) => [s, filtered.filter((c) => c.status === s)])), [filtered])
  const formats = useMemo(() => [...new Set((cards || []).map((c) => c.format))], [cards])
  const planned = useMemo(() => (cards || []).filter((c) => c.planned_for && c.status !== 'published' && new Date(`${c.planned_for}T23:59:59`) >= new Date()).length, [cards])

  return (
    <>
      <PageHeader title="Meus conteúdos" subtitle={user.company?.name ? `Pipeline de ${user.company.name}` : 'Sua pipeline'}>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-tertiary" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar card…"
            className="h-9 w-56 rounded-sm border border-border bg-input pr-3 pl-9 text-sm outline-none placeholder:text-text-tertiary focus:border-brand focus:ring-2 focus:ring-brand-border" />
        </div>
        <Segmented value={platform} onChange={setPlatform} options={[
          { value: 'all', label: 'Todas' },
          { value: 'instagram', label: 'Instagram', icon: <Instagram /> },
          { value: 'linkedin', label: 'LinkedIn', icon: <Linkedin /> },
        ]} />
        <Select className="h-9 w-40 text-sm" value={format} onChange={(e) => setFormat(e.target.value)}>
          <option value="">Todos os formatos</option>
          {formats.map((f) => <option key={f} value={f}>{LABELS.format[f] || f}</option>)}
        </Select>
        <Button size="icon" variant="ghost" title="Atualizar" onClick={() => load()}><RefreshCw className={cn(loading && 'animate-spin')} /></Button>
        <Button size="sm" variant="outline" onClick={() => window.artify.openWeb('/pipeline')}><ExternalLink />Abrir no site</Button>
      </PageHeader>

      {error && !cards ? (
        <Empty icon={<AlertTriangle />} title="Não consegui carregar a pipeline" text={error} className="flex-1">
          <Button variant="brand" onClick={() => load()}>Tentar de novo</Button>
        </Empty>
      ) : !cards ? (
        <BoardSkeleton />
      ) : cards.length === 0 ? (
        <Empty icon={<LayoutGrid />} title="Sua pipeline está vazia" text="Crie ideias no site do artify ou peça ao seu assistente (Claude ou ChatGPT) pelo conector do artify. Elas aparecem aqui." className="flex-1">
          <Button variant="brand" onClick={() => window.artify.openWeb('/pipeline')}><ExternalLink />Abrir a pipeline no site</Button>
        </Empty>
      ) : (
        <>
          <Stats cards={cards} planned={planned} />
          <div className="flex min-h-0 flex-1 gap-4 overflow-x-auto px-6 pt-1 pb-6">
            {STATUSES.map((s) => <Column key={s} status={s} cards={columns[s]} onOpen={setOpenId} />)}
          </div>
        </>
      )}

      {openId && (
        <CardDrawer id={openId} onClose={() => setOpenId(null)} onError={(m) => toast(m, 'error')} />
      )}
    </>
  )
}

function Stats({ cards, planned }) {
  const count = (s) => cards.filter((c) => c.status === s).length
  const items = [
    ['Ideias', count('idea'), STATUS_COLOR.idea],
    ['Roteiros', count('script'), STATUS_COLOR.script],
    ['Prontos para gravar', count('ready'), STATUS_COLOR.ready],
    ['Publicados', count('published'), STATUS_COLOR.published],
    ['Agendados à frente', planned, '#9f9fa9'],
  ]
  return (
    <div className="grid shrink-0 grid-cols-5 gap-3 px-6 pt-5 pb-4 stagger">
      {items.map(([label, n, color]) => (
        <div key={label} className="relative overflow-hidden rounded-md border border-border bg-surface px-4 py-3.5">
          <span className="absolute inset-x-0 top-0 h-px" style={{ background: `linear-gradient(90deg, ${color}99, transparent)` }} />
          <p className="text-caption text-text-tertiary">{label}</p>
          <p className="mt-1 font-display text-kpi font-semibold">{n}</p>
        </div>
      ))}
    </div>
  )
}

function Column({ status, cards, onOpen }) {
  return (
    <section className="flex min-w-[272px] flex-1 flex-col rounded-md border border-border bg-[#0d0d0f]">
      <header className="flex h-11 shrink-0 items-center gap-2.5 border-b border-border px-3.5">
        <span className="size-2 rounded-full" style={{ background: STATUS_COLOR[status], boxShadow: `0 0 10px ${STATUS_COLOR[status]}88` }} />
        <h2 className="text-sm font-medium">{LABELS.status[status]}</h2>
        <span className="ml-auto rounded-pill bg-muted px-2 py-0.5 text-micro text-text-secondary">{cards.length}</span>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2.5 stagger">
        {cards.length === 0 && <p className="px-2 py-6 text-center text-caption text-text-tertiary">Nada aqui</p>}
        {cards.map((c) => <CardTile key={c.id} card={c} onOpen={() => onOpen(c.id)} />)}
      </div>
    </section>
  )
}

function CardTile({ card, onOpen }) {
  const Icon = FORMAT_ICON[card.format] || FileText
  const thumb = card.published_post?.thumbnail_url || card.source_post?.thumbnail_url
  const handle = card.source_post?.account?.handle
  return (
    <button onClick={onOpen} className="group flex w-full cursor-pointer flex-col gap-2.5 rounded-sm border border-border bg-surface p-3 text-left transition-[border-color,transform,box-shadow] duration-200 hover:-translate-y-px hover:border-border-strong hover:shadow-raised">
      <div className="flex items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-xs bg-muted px-1.5 py-0.5 text-micro text-text-secondary"><PlatformIcon p={card.platform} className="size-3" />{LABELS.platform[card.platform]}</span>
        <span className="inline-flex items-center gap-1 rounded-xs bg-muted px-1.5 py-0.5 text-micro text-text-secondary"><Icon className="size-3" />{LABELS.format[card.format] || card.format}</span>
        {card.publish_status && card.publish_status !== 'none' && card.publish_status !== 'published' && (
          <Badge tone={card.publish_status === 'failed' ? 'error' : 'blue'} className="ml-auto">{LABELS.publish[card.publish_status]}</Badge>
        )}
      </div>
      <div className="flex gap-3">
        <p className="line-clamp-3 flex-1 text-sm leading-[19px] font-medium text-text-primary">{card.title}</p>
        {thumb && <img src={thumb} alt="" className="h-14 w-11 shrink-0 rounded-xs border border-border object-cover" loading="lazy" onError={(e) => { e.currentTarget.style.display = 'none' }} />}
      </div>
      {(card.planned_for || handle || card.published_post) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-micro text-text-tertiary">
          {card.planned_for && <span className="inline-flex items-center gap-1"><CalendarDays className="size-3" />{fmtDate(card.planned_for)}</span>}
          {handle && <span className="truncate">Inspiração · @{handle}</span>}
          {card.published_post?.views != null && <span className="inline-flex items-center gap-1"><Eye className="size-3" />{fmtNum(card.published_post.views)}</span>}
          {card.published_post?.outlier_score != null && <span className="font-medium text-brand">{Number(card.published_post.outlier_score).toFixed(1).replace('.', ',')}×</span>}
        </div>
      )}
    </button>
  )
}

function BoardSkeleton() {
  return (
    <div className="flex flex-1 gap-4 px-6 pt-5">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="flex w-[300px] flex-col gap-2.5 rounded-md border border-border p-2.5">
          <div className="skeleton h-6 w-32 rounded-xs" />
          {[0, 1, 2].map((j) => <div key={j} className="skeleton h-24 rounded-sm" />)}
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- painel do card
function CardDrawer({ id, onClose, onError }) {
  const [card, setCard] = useState(null)
  const [researchOpen, setResearchOpen] = useState(false)
  useEffect(() => {
    let alive = true
    unwrap(window.artify.contentCard(id)).then((c) => alive && setCard(c)).catch((e) => { onError(e.message); onClose() })
    const k = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => { alive = false; window.removeEventListener('keydown', k) }
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  const narration = card ? narrationFromCard(card) : ''
  const Icon = card ? FORMAT_ICON[card.format] || FileText : FileText

  return (
    <div className="absolute inset-0 z-30 flex justify-end bg-scrim/60 animate-fade-in" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="flex h-full w-[560px] flex-col border-l border-border-strong bg-popover shadow-overlay animate-drawer-in">
        <div className="drag flex h-16 shrink-0 items-center gap-2 border-b border-border px-6">
          {card && (
            <>
              <Badge dot={STATUS_COLOR[card.status]}>{LABELS.status[card.status]}</Badge>
              <Badge><PlatformIcon p={card.platform} className="size-3" />{LABELS.platform[card.platform]}</Badge>
              <Badge><Icon className="size-3" />{LABELS.format[card.format] || card.format}</Badge>
            </>
          )}
          <Button size="icon" className="ml-auto" onClick={onClose} title="Fechar (Esc)"><X /></Button>
        </div>
        {!card ? (
          <div className="flex flex-col gap-3 p-6"><div className="skeleton h-8 w-4/5 rounded-xs" /><div className="skeleton h-4 w-1/2 rounded-xs" /><div className="skeleton mt-4 h-40 rounded-md" /></div>
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
              <h2 className="font-display text-h2 font-semibold select-text">{card.title}</h2>
              <dl className="mt-5 grid grid-cols-2 gap-3">
                <Meta label="Publicar em" value={card.planned_for ? fmtDateLong(card.planned_for) : 'Sem data'} />
                <Meta label="Origem" value={card.source_post?.account?.handle ? `Inspiração · @${card.source_post.account.handle}` : LABELS.source[card.source_type] || 'Livre'} />
                {card.published_post && (
                  <div className="col-span-2 flex items-center gap-5 rounded-md border border-brand-border bg-brand-muted px-4 py-3 text-sm">
                    <span className="font-medium text-brand">Resultado</span>
                    {card.published_post.views != null && <span className="inline-flex items-center gap-1.5"><Eye className="size-4 text-text-tertiary" />{fmtNum(card.published_post.views)}</span>}
                    {card.published_post.likes != null && <span className="inline-flex items-center gap-1.5"><Heart className="size-4 text-text-tertiary" />{fmtNum(card.published_post.likes)}</span>}
                    {card.published_post.comments != null && <span className="inline-flex items-center gap-1.5"><MessageCircle className="size-4 text-text-tertiary" />{fmtNum(card.published_post.comments)}</span>}
                    {card.published_post.outlier_score != null && <span className="ml-auto font-display text-section font-semibold text-brand">{Number(card.published_post.outlier_score).toFixed(1).replace('.', ',')}×</span>}
                  </div>
                )}
              </dl>
              <CardBody card={card} />
              {card.research && (
                <div className="mt-6 rounded-md border border-border">
                  <button onClick={() => setResearchOpen((o) => !o)} className="flex w-full cursor-pointer items-center gap-2 px-4 py-3 text-sm font-medium">
                    <Sparkles className="size-4 text-accent-blue" />Pesquisa do card
                    <ChevronDown className={cn('ml-auto size-4 text-text-tertiary transition-transform', researchOpen && 'rotate-180')} />
                  </button>
                  {researchOpen && <pre className="border-t border-border px-4 py-3 font-sans text-sm leading-relaxed whitespace-pre-wrap text-text-secondary select-text">{card.research}</pre>}
                </div>
              )}
            </div>
            <footer className="flex shrink-0 items-center gap-2 border-t border-border bg-surface px-6 py-4">
              <Button variant="brand" disabled={!narration} title={narration ? '' : 'Esse card ainda não tem texto'}
                onClick={() => { bus.emit('voice:prefill', { text: narration, cardTitle: card.title }); bus.emit('go', 'voice') }}>
                <Mic />Gerar narração
              </Button>
              {(card.format === 'carousel' && card.platform === 'instagram') || (card.format === 'document' && card.platform === 'linkedin') ? (
                <Button variant="outline" onClick={() => { bus.emit('canva:open', { cardId: card.id }); onClose() }}>
                  <LayoutTemplate />Abrir no Canva
                </Button>
              ) : (
                <Button variant="outline" onClick={() => { bus.emit('editor:new', { name: card.title, card: { id: card.id, title: card.title } }); bus.emit('go', 'editor'); onClose() }}>
                  <Clapperboard />Criar vídeo
                </Button>
              )}
              <Button variant="ghost" className="ml-auto" onClick={() => window.artify.openWeb(`/pipeline?card=${card.id}`)}><ExternalLink />Abrir no site</Button>
            </footer>
          </>
        )}
      </aside>
    </div>
  )
}

const Meta = ({ label, value }) => (
  <div className="rounded-sm border border-border bg-surface px-3.5 py-2.5">
    <dt className="text-micro text-text-tertiary">{label}</dt>
    <dd className="mt-0.5 truncate text-sm">{value}</dd>
  </div>
)

function Block({ label, children, accent }) {
  if (!children || (Array.isArray(children) && !children.length)) return null
  return (
    <section className="mt-6">
      <h3 className={cn('mb-2 text-overline font-medium tracking-[0.8px] uppercase', accent ? 'text-brand' : 'text-text-tertiary')}>{label}</h3>
      <div className="text-body leading-relaxed text-text-primary select-text">{children}</div>
    </section>
  )
}

function CardBody({ card }) {
  const c = card.content || {}
  if (card.format === 'reel' || card.format === 'video') {
    const beats = Array.isArray(c.beats) ? c.beats.filter(Boolean) : []
    const empty = !c.spoken_hook && !c.on_screen_hook && !beats.length && !c.cta
    if (empty) return <NoScript />
    return (
      <>
        <Block label="Gancho falado" accent>{c.spoken_hook && <p className="font-display text-h3 font-medium">“{c.spoken_hook}”</p>}</Block>
        <Block label="Gancho na tela">{c.on_screen_hook && <p className="inline-block rounded-sm bg-muted px-3 py-1.5 font-medium">{c.on_screen_hook}</p>}</Block>
        <Block label="Roteiro">{beats.length > 0 && (
          <ol className="flex flex-col gap-2.5">
            {beats.map((b, i) => (
              <li key={i} className="flex gap-3"><span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-muted text-micro font-medium text-text-secondary">{i + 1}</span><span>{b}</span></li>
            ))}
          </ol>
        )}</Block>
        <Block label="Chamada (CTA)">{c.cta}</Block>
        <Block label="Notas de gravação">{c.recording_notes && <p className="text-text-secondary">{c.recording_notes}</p>}</Block>
        <Block label="Legenda">{c.caption && <p className="whitespace-pre-wrap text-text-secondary">{c.caption}</p>}</Block>
      </>
    )
  }
  if (Array.isArray(c.slides)) {
    if (!c.slides.length) return <NoScript />
    return (
      <>
        <Block label={`Slides (${c.slides.length})`}>
          <div className="flex flex-col gap-2">
            {c.slides.map((s, i) => (
              <div key={i} className="rounded-sm border border-border bg-surface p-3.5">
                <p className="text-micro text-text-tertiary">Slide {i + 1}</p>
                {s.title && <p className="mt-1 font-medium">{s.title}</p>}
                {s.body && <p className="mt-1 text-sm text-text-secondary">{s.body}</p>}
              </div>
            ))}
          </div>
        </Block>
        <Block label="Chamada (CTA)">{c.cta}</Block>
        <Block label="Legenda">{c.caption && <p className="whitespace-pre-wrap text-text-secondary">{c.caption}</p>}</Block>
      </>
    )
  }
  if (!c.hook && !c.body) return <NoScript />
  return (
    <>
      <Block label="Gancho" accent>{c.hook && <p className="font-display text-h3 font-medium">{c.hook}</p>}</Block>
      <Block label="Texto">{c.body && <p className="whitespace-pre-wrap">{c.body}</p>}</Block>
      <Block label="Chamada (CTA)">{c.cta}</Block>
      <Block label="Briefing da imagem">{c.image_brief}</Block>
      <Block label="Hashtags">{Array.isArray(c.hashtags) && c.hashtags.length > 0 && <p className="text-accent-blue">{c.hashtags.map((h) => `#${String(h).replace(/^#/, '')}`).join(' ')}</p>}</Block>
    </>
  )
}

const NoScript = () => (
  <div className="mt-6 rounded-md border border-dashed border-border-strong p-6 text-center">
    <p className="text-sm font-medium">Ainda sem roteiro</p>
    <p className="mt-1 text-caption text-text-tertiary">Peça ao seu assistente: “escreve o roteiro do card …”. Ele aparece aqui.</p>
  </div>
)
