'use client'

import type { El } from '@repo/render/layout'
import { memo, type ReactNode } from 'react'
import { elToReact, type DeckEditing, type DeckField } from './elToReact'
import { fontFaceCss } from './fonts.css'

export const SLIDE_W = 1080
export const SLIDE_H = 1350

/** Dica dos campos vazios (só no editor; o nó vazio vem do layout com `placeholders`). */
const PLACEHOLDER_CSS =
  '[data-field][data-empty]::before{opacity:.35;pointer-events:none}' +
  '[data-field="title"][data-empty]::before{content:"Título"}' +
  '[data-field="body"][data-empty]::before{content:"Texto"}' +
  '[data-deck-slide] [contenteditable]:empty::before{content:attr(aria-label);opacity:.35;pointer-events:none}'
const FONT_CSS = `${fontFaceCss()}\n${PLACEHOLDER_CSS}`

/** Um `<style>` só na página: o React 19 deduplica pelo `href` e sobe para o `<head>`. */
export function DeckFonts() {
  return (
    <style href="deck-fonts" precedence="default">
      {FONT_CSS}
    </style>
  )
}

/**
 * Slide desenhado em DOM a partir da árvore `El` da medida: caixa 1080×1350 com
 * `transform: scale`, dentro de um invólucro do tamanho escalado.
 */
function SlideViewImpl({
  el,
  scale,
  editing,
  onFieldClick,
  renderEditor,
  writing,
  className,
}: {
  el: El
  scale: number
  editing?: DeckEditing
  /** Campo que o Claude está escrevendo (índice do slide pelo `data-slide`). */
  writing?: DeckEditing | null
  onFieldClick?: (field: DeckField) => void
  renderEditor?: (field: DeckField, node: El) => ReactNode
  className?: string
}) {
  return (
    <div
      data-deck-slide=""
      className={className}
      style={{ position: 'relative', overflow: 'hidden', width: SLIDE_W * scale, height: SLIDE_H * scale, flexShrink: 0 }}
    >
      <DeckFonts />
      <div style={{ width: SLIDE_W, height: SLIDE_H, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
        {elToReact(el, {
          ...(editing ? { editing } : {}),
          ...(writing ? { writing } : {}),
          ...(renderEditor ? { renderField: renderEditor } : {}),
          ...(onFieldClick ? { onFieldClick: (f: DeckField) => onFieldClick(f) } : {}),
        })}
      </div>
    </div>
  )
}

const sameEditing = (a: DeckEditing | null | undefined, b: DeckEditing | null | undefined) =>
  a === b || (!!a && !!b && a.slide === b.slide && a.field === b.field)

/**
 * Só redesenha quando a árvore (`el`, mesma referência se o slide não foi remedido), a escala ou
 * a digitação do Claude mudam: a 20 quadros/s, os outros slides não reconvertem. Em edição,
 * sempre redesenha (o campo depende do valor atual). Os handlers chamam os do pai, estáveis.
 */
export const SlideView = memo(
  SlideViewImpl,
  (a, b) =>
    !a.editing &&
    !b.editing &&
    a.el === b.el &&
    a.scale === b.scale &&
    a.className === b.className &&
    sameEditing(a.writing, b.writing) &&
    !a.onFieldClick === !b.onFieldClick &&
    !a.renderEditor === !b.renderEditor,
)
