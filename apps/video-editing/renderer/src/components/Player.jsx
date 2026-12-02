import { useEffect, useRef, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { cn, fmtSec } from '../lib/util'

const BARS = 72

async function peaksOf(src) {
  const buf = await (await fetch(src)).arrayBuffer()
  const ctx = new AudioContext()
  try {
    const audio = await ctx.decodeAudioData(buf)
    const data = audio.getChannelData(0)
    const step = Math.max(1, Math.floor(data.length / BARS))
    const peaks = []
    for (let i = 0; i < BARS; i++) {
      let sum = 0, n = 0
      for (let j = i * step; j < Math.min(data.length, (i + 1) * step); j += 4) { sum += data[j] * data[j]; n++ }
      peaks.push(Math.sqrt(sum / Math.max(1, n)))
    }
    const top = Math.max(...peaks, 0.001)
    return peaks.map((p) => Math.max(0.08, Math.pow(p / top, 0.8)))
  } finally {
    ctx.close()
  }
}

/** Player com forma de onda: clique na onda para pular. `autoPlay` toca assim que carrega. */
export default function Player({ src, autoPlay, compact, className }) {
  const audio = useRef(null)
  const [peaks, setPeaks] = useState(null)
  const [playing, setPlaying] = useState(false)
  const [t, setT] = useState(0)
  const [dur, setDur] = useState(0)

  useEffect(() => {
    let alive = true
    setPeaks(null)
    setT(0)
    if (src) peaksOf(src).then((p) => alive && setPeaks(p)).catch(() => alive && setPeaks(Array(BARS).fill(0.3)))
    return () => { alive = false }
  }, [src])
  useEffect(() => {
    if (src && autoPlay && audio.current) audio.current.play().catch(() => {})
  }, [src, autoPlay])
  // Só um player tocando por vez no app.
  useEffect(() => {
    const stopOthers = (e) => { if (e.target !== audio.current && e.target.tagName === 'AUDIO' && audio.current) audio.current.pause() }
    document.addEventListener('play', stopOthers, true)
    return () => document.removeEventListener('play', stopOthers, true)
  }, [])

  const toggle = () => { const a = audio.current; if (!a) return; if (a.paused) a.play().catch(() => {}); else a.pause() }
  const pct = dur ? t / dur : 0

  return (
    <div className={cn('flex items-center gap-3', className)}>
      <audio ref={audio} src={src || undefined} preload="auto"
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setT(0) }}
        onTimeUpdate={(e) => setT(e.currentTarget.currentTime)} onLoadedMetadata={(e) => setDur(e.currentTarget.duration)} />
      <button onClick={toggle} disabled={!src}
        className={cn('grid shrink-0 cursor-pointer place-items-center rounded-full bg-brand text-brand-foreground transition-transform hover:scale-105 active:scale-95 disabled:opacity-40',
          compact ? 'size-8' : 'size-11')}>
        {playing ? <Pause className={compact ? 'size-3.5' : 'size-4'} fill="currentColor" /> : <Play className={cn(compact ? 'size-3.5' : 'size-4', 'translate-x-px')} fill="currentColor" />}
      </button>
      <div className="relative flex flex-1 cursor-pointer items-center gap-[2px]" style={{ height: compact ? 28 : 44 }}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect()
          if (audio.current && dur) { audio.current.currentTime = ((e.clientX - r.left) / r.width) * dur; audio.current.play().catch(() => {}) }
        }}>
        {(peaks || Array(BARS).fill(0.12)).map((p, i) => (
          <span key={i} className={cn('flex-1 rounded-full transition-colors', i / BARS < pct ? 'bg-brand' : 'bg-[#ffffff2e]', !peaks && 'animate-pulse')}
            style={{ height: `${Math.round(p * 100)}%` }} />
        ))}
      </div>
      {!compact && <span className="w-14 shrink-0 text-right font-mono text-caption text-text-tertiary tabular-nums">{fmtSec(playing || t ? t : dur)}</span>}
    </div>
  )
}
