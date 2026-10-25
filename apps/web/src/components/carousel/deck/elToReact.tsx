import type { El } from '@repo/render/layout'
'use client'

import { createElement, useState, type CSSProperties, type ReactNode } from 'react'

export type DeckField = 'title' | 'body' | 'cta'
export type DeckEditing = { slide: number; field: DeckField }

export type ElToReactOptions = {
  /** Campo em edição: o nó dele vira `renderField(field, node)`. */
  editing?: DeckEditing
  renderField?: (field: DeckField, node: El) => ReactNode
  /** Clique num nó `data-field` (entra em edição). */
  onFieldClick?: (field: DeckField, slide: number) => void
}

const isEl = (v: unknown): v is El => typeof v === 'object' && v !== null && 'type' in v && 'props' in v
const isField = (v: unknown): v is DeckField => v === 'title' || v === 'body' || v === 'cta'

function convert(node: unknown, o: ElToReactOptions, slide: number, key?: number): ReactNode {
  if (node === null || node === undefined || node === false) return null
  if (typeof node === 'string' || typeof node === 'number') return node
  if (Array.isArray(node)) return node.map((c, i) => convert(c, o, slide, i))
  if (!isEl(node)) return null

  const p = node.props
  const here = typeof p['data-slide'] === 'number' ? (p['data-slide'] as number) : slide
  const field = isField(p['data-field']) ? p['data-field'] : null
  if (field && o.editing && o.renderField && o.editing.field === field && o.editing.slide === here) {
    return <span key={key} style={{ display: 'contents' }}>{o.renderField(field, node)}</span>
  }

  // O satori usa o `style` do React (camelCase, números em px): passa como está.
  const props: Record<string, unknown> = { key, style: p.style as CSSProperties | undefined }
  for (const [k, v] of Object.entries(p)) if (k.startsWith('data-')) props[k] = v
  if (node.type === 'img' && typeof p['data-avatar'] === 'string') {
    return <AvatarImg key={key} src={String(p.src)} size={Number(p.width) || 96} style={p.style as CSSProperties | undefined} initials={p['data-avatar']} accent={String(p['data-accent'] ?? '#1D9BF0')} onAccent={String(p['data-on-accent'] ?? '#FFFFFF')} />
  }
  if (node.type === 'img') {
    props.src = p.src
    props.width = p.width
    props.height = p.height
    props.alt = ''
    return createElement('img', props)
  }
  if (field && o.onFieldClick) {
    const onFieldClick = o.onFieldClick
    props.onClick = () => onFieldClick(field, here)
    props.style = { ...(p.style as CSSProperties | undefined), cursor: 'text' }
  }
  return createElement(node.type, props, convert(p.children, o, here))
}

/**
 * Foto do cabeçalho: se a URL falhar (objeto que sumiu, 400), cai nas iniciais no destaque,
 * como o desenho faz sem foto (`templates/common.ts`).
 */
function AvatarImg({ src, size, style, initials, accent, onAccent }: { src: string; size: number; style: CSSProperties | undefined; initials: string; accent: string; onAccent: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  if (failed === src) {
    return (
      <div
        data-avatar-fallback=""
        style={{
          display: 'flex',
          width: size,
          height: size,
          borderRadius: size / 2,
          background: accent,
          color: onAccent,
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: Math.round(size * 0.4),
          fontWeight: 700,
        }}
      >
        {initials}
      </div>
    )
  }
  return <img src={src} width={size} height={size} alt="" style={style} onError={() => setFailed(src)} />
}

/** Árvore `El` (a mesma do satori) → React no DOM. Mantém os `data-*` (o editor acha os campos por eles). */
export function elToReact(el: El, o: ElToReactOptions = {}): ReactNode {
  return convert(el, o, -1)
}

/** Medidas do campo no degrau atual, lidas do nó (para o `EditableField` ficar igual ao desenho). */
export function fieldMetrics(node: El): { size: number; width: number; font: string; align: 'left' | 'center'; lineHeight: number } {
  const style = (node.props.style ?? {}) as Record<string, unknown>
  const size = Number(node.props['data-size']) || 48
  const first = Array.isArray(node.props.children) ? (node.props.children as unknown[]).find(isEl) : undefined
  // Linha da primeira linha desenhada; o nó vazio (`data-empty`) traz a entrelinha no próprio style.
  const lh = Number.parseFloat(String((first ? (first.props.style as Record<string, unknown> | undefined)?.lineHeight : style.lineHeight) ?? ''))
  return {
    size,
    width: Number(node.props['data-width']) || 920,
    font: String(style.fontFamily ?? 'Inter'),
    align: style.textAlign === 'center' ? 'center' : 'left',
    lineHeight: Number.isFinite(lh) && lh > 0 ? Math.round((lh / size) * 100) / 100 : 1.3,
  }
}
