// Utilitários da interface: classes, eventos entre áreas, rótulos e formatos (pt-BR).

export const cn = (...a) => a.flat().filter(Boolean).join(' ')

/** Eventos entre as áreas do app (ex.: o card manda o roteiro para a Voz). */
export const bus = {
  emit: (name, detail) => window.dispatchEvent(new CustomEvent(`artify:${name}`, { detail })),
  on: (name, fn) => {
    const h = (e) => fn(e.detail)
    window.addEventListener(`artify:${name}`, h)
    return () => window.removeEventListener(`artify:${name}`, h)
  },
}

/** As respostas do processo principal vêm como { ok, data } ou { ok:false, error }. */
export async function unwrap(p) {
  const r = await p
  if (r && r.ok === false) throw Object.assign(new Error(r.error || 'Algo deu errado.'), { code: r.code || null, status: r.status || null })
  return r && 'data' in r ? r.data : r
}

export const LABELS = {
  status: { idea: 'Ideia', script: 'Roteiro', ready: 'Pronto para gravar', published: 'Publicado' },
  platform: { instagram: 'Instagram', linkedin: 'LinkedIn' },
  format: { reel: 'Reel', carousel: 'Carrossel', text: 'Texto', image: 'Imagem', document: 'Documento', video: 'Vídeo' },
  source: { own: 'Meu post', rival: 'Inspiração', reference: 'Inspiração', reddit: 'Reddit', research: 'Pesquisa do dia', free: 'Livre', manual: 'Livre' },
  publish: { scheduled: 'Agendado', publishing: 'Publicando', published: 'Publicado', failed: 'Falhou' },
}
export const STATUSES = ['idea', 'script', 'ready', 'published']
export const STATUS_COLOR = { idea: '#93b4ff', script: '#d97757', ready: '#e4ff57', published: '#22c55e' }

const DATE = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' })
const DATE_LONG = new Intl.DateTimeFormat('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })
export const fmtDate = (s) => (s ? DATE.format(new Date(s.length === 10 ? `${s}T12:00:00` : s)).replace('.', '') : '')
export const fmtDateLong = (s) => (s ? DATE_LONG.format(new Date(s.length === 10 ? `${s}T12:00:00` : s)) : '')
export const fmtNum = (n) => (n == null ? '–' : new Intl.NumberFormat('pt-BR', { notation: n >= 10000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(n))
export const fmtSec = (s) => `${(Math.round((s || 0) * 10) / 10).toString().replace('.', ',')} s`
export function timeAgo(s) {
  const d = (Date.now() - new Date(s).getTime()) / 1000
  if (d < 60) return 'agora'
  if (d < 3600) return `há ${Math.floor(d / 60)} min`
  if (d < 86400) return `há ${Math.floor(d / 3600)} h`
  if (d < 86400 * 7) return `há ${Math.floor(d / 86400)} d`
  return fmtDate(s)
}
export const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()

/** Texto falado de um card (o que vira narração). */
export function narrationFromCard(card) {
  const c = card?.content || {}
  if (card?.format === 'reel' || card?.format === 'video') {
    return [c.spoken_hook, ...(Array.isArray(c.beats) ? c.beats : []), c.cta].filter(Boolean).join('\n\n')
  }
  if (Array.isArray(c.slides)) return c.slides.map((s) => [s.title, s.body].filter(Boolean).join('. ')).join('\n\n')
  return [c.hook, c.body, c.cta].filter(Boolean).join('\n\n')
}
