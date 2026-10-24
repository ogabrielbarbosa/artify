'use client'

import { useEffect, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react'
import type { DeckField } from './elToReact'

const LABEL: Record<DeckField, string> = { title: 'Título', body: 'Texto', cta: 'CTA' }

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }) : null
/** Caracteres como a pessoa vê (emoji com modificador conta 1). */
export const graphemeCount = (s: string): number => (segmenter ? [...segmenter.segment(s)].length : [...s].length)

const normalize = (s: string) => s.replace(/\r\n?/g, '\n')
/** `innerText` respeita as quebras do navegador; o jsdom só tem `textContent`. */
const readText = (el: HTMLElement) => normalize(typeof el.innerText === 'string' ? el.innerText : (el.textContent ?? ''))

/** Texto puro na seleção (dentro do campo) ou no fim. */
function insertAtCaret(el: HTMLElement, text: string) {
  const sel = typeof window !== 'undefined' ? window.getSelection() : null
  const range = sel && sel.rangeCount ? sel.getRangeAt(0) : null
  const node = document.createTextNode(text)
  if (range && el.contains(range.commonAncestorContainer)) {
    range.deleteContents()
    range.insertNode(node)
    range.setStartAfter(node)
    range.collapse(true)
    sel!.removeAllRanges()
    sel!.addRange(range)
  } else {
    el.appendChild(node)
  }
}

/**
 * Campo de texto no lugar do nó do slide: mesma fonte, tamanho, cor, largura e entrelinha
 * do degrau atual. Controlado por ref: não reescreve o texto enquanto a pessoa digita, só se
 * o valor mudar de fora (ex.: o Claude). Esc ou sair do campo chama `onExit`.
 */
export function EditableField({
  value,
  field,
  size,
  width,
  font,
  weight,
  lineHeight,
  color,
  align,
  maxChars,
  onChange,
  onExit,
}: {
  value: string
  field: DeckField
  size: number
  width: number
  font: string
  weight: 400 | 700
  lineHeight: number
  color: string
  align: 'left' | 'center'
  maxChars: number
  onChange(text: string): void
  onExit(): void
}) {
  const ref = useRef<HTMLDivElement>(null)
  /** Último texto que saiu daqui: igual ao `value` = eco da própria digitação. */
  const emitted = useRef<string | null>(null)
  const [count, setCount] = useState(() => graphemeCount(value))

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || value === emitted.current) return
    if (readText(el) !== value) el.textContent = value
    emitted.current = value
    setCount(graphemeCount(value))
  }, [value])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    // Cursor no fim ao entrar.
    const sel = window.getSelection()
    if (sel) {
      const r = document.createRange()
      r.selectNodeContents(el)
      r.collapse(false)
      sel.removeAllRanges()
      sel.addRange(r)
    }
  }, [])

  const emit = () => {
    const el = ref.current
    if (!el) return
    const text = readText(el)
    emitted.current = text
    setCount(graphemeCount(text))
    onChange(text)
  }

  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault()
    const text = normalize(e.clipboardData?.getData('text/plain') ?? '')
    if (!text || !ref.current) return
    insertAtCaret(ref.current, text)
    emit()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault()
      onExit()
    }
  }

  const over = count > maxChars
  return (
    <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', width }}>
      <div
        aria-hidden
        style={{
          position: 'absolute',
          bottom: '100%',
          left: 0,
          marginBottom: 8,
          padding: '4px 12px',
          borderRadius: 8,
          fontFamily: 'Inter, system-ui, sans-serif',
          fontSize: 22,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          background: over ? '#DC2626' : '#1D9BF0',
          color: '#FFFFFF',
        }}
      >
        {`${LABEL[field]} · ${count}/${maxChars}`}
      </div>
      <div
        ref={ref}
        role="textbox"
        aria-multiline
        aria-label={LABEL[field]}
        contentEditable="plaintext-only"
        suppressContentEditableWarning
        spellCheck
        onInput={emit}
        onPaste={onPaste}
        onKeyDown={onKeyDown}
        onBlur={onExit}
        style={{
          width,
          fontFamily: font,
          fontSize: size,
          fontWeight: weight,
          lineHeight,
          color,
          textAlign: align,
          whiteSpace: 'pre-wrap',
          overflowWrap: 'break-word',
          outline: '3px solid rgba(29,155,240,0.6)',
          outlineOffset: 8,
          caretColor: color,
          minHeight: size * lineHeight,
        }}
      />
    </div>
  )
}
