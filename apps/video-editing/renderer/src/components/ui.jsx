import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { CheckCircle2, AlertTriangle, X, Loader2 } from 'lucide-react'
import GLYPH from '../lib/glyph.txt?raw'
import { cn } from '../lib/util'

export function Logo({ size = 28, word = true, className }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <span className="grid place-items-center rounded-[6px] bg-brand" style={{ width: size, height: size }}>
        <svg viewBox="0 0 476.924 537.93" style={{ width: size * 0.46, height: size * 0.54 }} className="fill-brand-foreground">
          <path fillRule="evenodd" d={GLYPH.trim()} />
        </svg>
      </span>
      {word && <span className="font-display font-semibold tracking-[-0.4px]" style={{ fontSize: size * 0.68 }}>artify</span>}
    </span>
  )
}

const VARIANTS = {
  brand: 'bg-brand text-brand-foreground hover:bg-brand-hover shadow-[0_0_0_1px_#e4ff5726,0_6px_20px_-8px_#e4ff5766]',
  primary: 'bg-text-primary text-bg hover:bg-white',
  outline: 'border border-border-strong text-text-primary hover:bg-muted',
  ghost: 'text-text-secondary hover:text-text-primary hover:bg-muted',
  subtle: 'bg-muted text-text-primary hover:bg-accent-surface border border-border',
  danger: 'text-error hover:bg-error-muted',
}
const SIZES = {
  xs: 'h-7 px-2.5 text-caption gap-1.5 rounded-xs',
  sm: 'h-8 px-3 text-sm gap-1.5 rounded-sm',
  md: 'h-9 px-4 text-sm gap-2 rounded-sm',
  lg: 'h-11 px-5 text-body gap-2 rounded-md',
  icon: 'h-8 w-8 rounded-sm',
}
export function Button({ variant = 'ghost', size = 'md', loading, className, children, disabled, ...p }) {
  return (
    <button
      className={cn(
        'inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap transition-[background,color,border-color,opacity,transform] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand no-drag cursor-pointer [&_svg]:size-4 [&_svg]:shrink-0',
        VARIANTS[variant], SIZES[size], className,
      )}
      disabled={disabled || loading}
      {...p}
    >
      {loading ? <Loader2 className="animate-spin" /> : null}
      {children}
    </button>
  )
}

export function Badge({ tone = 'neutral', className, children, dot }) {
  const tones = {
    neutral: 'bg-muted text-text-secondary border-border',
    brand: 'bg-brand-muted text-brand border-brand-border',
    orange: 'bg-brand-orange-muted text-brand-orange border-[#d9775740]',
    blue: 'bg-[#93b4ff1a] text-accent-blue border-[#93b4ff33]',
    success: 'bg-success-muted text-success border-[#22c55e40]',
    warning: 'bg-warning-muted text-warning border-[#f59e0b40]',
    error: 'bg-error-muted text-error border-[#ef444440]',
  }
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-pill border px-2 py-0.5 text-micro font-medium whitespace-nowrap', tones[tone], className)}>
      {dot && <span className="size-1.5 rounded-full" style={{ background: dot }} />}
      {children}
    </span>
  )
}

export function Field({ label, hint, right, children, className }) {
  return (
    <label className={cn('flex flex-col gap-1.5', className)}>
      {(label || right) && (
        <span className="flex items-center justify-between text-caption font-medium text-text-secondary">
          {label}<span className="font-normal text-text-tertiary">{right}</span>
        </span>
      )}
      {children}
      {hint && <span className="text-caption text-text-tertiary">{hint}</span>}
    </label>
  )
}
const inputCls = 'w-full rounded-sm border border-input-border bg-input px-3 text-body text-text-primary placeholder:text-text-tertiary outline-none transition-colors focus:border-brand focus:ring-2 focus:ring-brand-border'
export const Input = ({ className, ...p }) => <input className={cn(inputCls, 'h-10', className)} {...p} />
export const Textarea = ({ className, ...p }) => <textarea className={cn(inputCls, 'resize-none py-2.5 leading-relaxed', className)} {...p} />
export const Select = ({ className, children, ...p }) => (
  <select className={cn(inputCls, 'h-10 cursor-pointer appearance-none bg-[url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2712%27 height=%2712%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27%239f9fa9%27 stroke-width=%272%27%3E%3Cpath d=%27m6 9 6 6 6-6%27/%3E%3C/svg%3E")] bg-[position:right_12px_center] bg-no-repeat pr-9', className)} {...p}>{children}</select>
)

export function Segmented({ value, onChange, options, className }) {
  return (
    <div className={cn('inline-flex rounded-sm border border-border bg-input p-0.5 no-drag', className)}>
      {options.map((o) => (
        <button key={o.value} onClick={() => onChange(o.value)}
          className={cn('flex h-7 cursor-pointer items-center gap-1.5 rounded-xs px-2.5 text-caption font-medium transition-colors [&_svg]:size-3.5',
            value === o.value ? 'bg-accent-surface text-text-primary shadow-raised' : 'text-text-secondary hover:text-text-primary')}>
          {o.icon}{o.label}
        </button>
      ))}
    </div>
  )
}

export function Spinner({ className }) {
  return <Loader2 className={cn('size-4 animate-spin text-text-tertiary', className)} />
}

export function Empty({ icon, title, text, children, className }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 p-10 text-center animate-page-in', className)}>
      {icon && <div className="mb-1 grid size-14 place-items-center rounded-md border border-brand-border bg-brand-muted text-brand [&_svg]:size-6">{icon}</div>}
      <h3 className="font-display text-h3 font-semibold">{title}</h3>
      {text && <p className="max-w-md text-body text-text-secondary">{text}</p>}
      {children && <div className="mt-2 flex items-center gap-2.5">{children}</div>}
    </div>
  )
}

export function Dialog({ open, onClose, title, children, footer, width = 440 }) {
  useEffect(() => {
    if (!open) return
    const k = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-scrim backdrop-blur-sm animate-fade-in" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="rounded-lg border border-border bg-popover p-6 shadow-overlay animate-dialog-in" style={{ width }}>
        {title && <h3 className="mb-2 font-display text-h3 font-semibold">{title}</h3>}
        <div className="text-body text-text-secondary">{children}</div>
        {footer && <div className="mt-6 flex justify-end gap-2">{footer}</div>}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- avisos (toasts)
const ToastCtx = createContext(() => {})
export const useToast = () => useContext(ToastCtx)
export function ToastProvider({ children }) {
  const [items, setItems] = useState([])
  const seq = useRef(0)
  const push = useCallback((text, kind = 'ok', ms = 4500) => {
    const id = ++seq.current
    setItems((l) => [...l.slice(-3), { id, text, kind }])
    setTimeout(() => setItems((l) => l.filter((t) => t.id !== id)), ms)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed right-5 bottom-5 z-[60] flex w-[380px] flex-col gap-2">
        {items.map((t) => (
          <div key={t.id} className="pointer-events-auto flex items-start gap-3 rounded-md border border-border-strong bg-popover/95 p-3.5 shadow-overlay backdrop-blur animate-toast-in">
            {t.kind === 'error' ? <AlertTriangle className="mt-0.5 size-4 shrink-0 text-error" /> : <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-brand" />}
            <p className="flex-1 text-sm leading-5 whitespace-pre-line select-text">{t.text}</p>
            <button className="cursor-pointer text-text-tertiary hover:text-text-primary" onClick={() => setItems((l) => l.filter((x) => x.id !== t.id))}><X className="size-3.5" /></button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

/** Cabeçalho de cada área: arrasta a janela, com título à esquerda e ações à direita. */
export function PageHeader({ title, subtitle, children, left }) {
  return (
    <header className="drag flex h-16 shrink-0 items-center gap-4 border-b border-border px-6">
      {left}
      <div className="min-w-0">
        <h1 className="truncate font-display text-h3 font-semibold">{title}</h1>
        {subtitle && <p className="truncate text-caption text-text-tertiary">{subtitle}</p>}
      </div>
      <div className="ml-auto flex items-center gap-2 no-drag">{children}</div>
    </header>
  )
}
