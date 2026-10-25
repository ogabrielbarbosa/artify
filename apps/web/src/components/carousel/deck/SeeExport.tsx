'use client'

import type { BrowserRenderer } from '@repo/render/browser'
import type { DeckInput } from '@repo/render/hash'
import { useEffect, useState } from 'react'
import { Modal, Skeleton } from '@/components/ui'
import { browserLoaders, svgDataUri } from '@/lib/render/loaders'

export type ExportRenderer = Pick<BrowserRenderer, 'prepareDeck' | 'renderDeckSvgsAt'>

let instance: Promise<ExportRenderer> | null = null
/** O satori no navegador, só quando a pessoa pede: `import()` (no SSR, o harfbuzz tentaria o `hb.wasm`). */
function getExportRenderer(): Promise<ExportRenderer> {
  instance ??= import('@repo/render/browser').then(({ createBrowserRenderer }) => createBrowserRenderer(browserLoaders))
  return instance
}

type Shot = { key: number; svg: string | null; error: boolean }
let shots = 0

/** "Ver como vai sair": o slide atual desenhado pelo satori, igual à imagem gerada. */
export function SeeExport({
  open,
  onOpenChange,
  input,
  index,
  renderer,
}: {
  open: boolean
  onOpenChange(o: boolean): void
  input: DeckInput | null
  index: number
  renderer?: ExportRenderer
}) {
  const [shot, setShot] = useState<Shot | null>(null)
  // Fotografa o slide ao abrir; mudanças com a janela aberta não redesenham.
  const [frozen, setFrozen] = useState<{ input: DeckInput; index: number; key: number } | null>(null)
  // A exportação nunca leva os nós vazios do editor (`placeholders`).
  if (open && input && !frozen) setFrozen({ input: { ...input, placeholders: false }, index, key: ++shots })
  if (!open && frozen) setFrozen(null)

  useEffect(() => {
    if (!frozen) return
    let alive = true
    void (async () => {
      try {
        const r = renderer ?? (await getExportRenderer())
        await r.prepareDeck(frozen.input)
        const { svgs } = await r.renderDeckSvgsAt(frozen.input, [frozen.index])
        const svg = svgs[frozen.index] ?? null
        if (alive) setShot({ key: frozen.key, svg, error: !svg })
      } catch (err) {
        console.error('carrossel: ver como vai sair', err)
        if (alive) setShot({ key: frozen.key, svg: null, error: true })
      }
    })()
    return () => {
      alive = false
    }
  }, [frozen, renderer])

  const now = shot && frozen && shot.key === frozen.key ? shot : null
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={`Como vai sair · slide ${(frozen?.index ?? index) + 1}`} description="O mesmo desenho da imagem gerada.">
      <div className="mx-auto aspect-[4/5] w-full max-w-90 overflow-hidden rounded-sm bg-muted">
        {now?.svg ? (
          <img src={svgDataUri(now.svg)} alt={`Slide ${(frozen?.index ?? index) + 1} como vai sair`} className="size-full" />
        ) : now?.error ? (
          <p className="grid size-full place-items-center p-6 text-center text-sm text-text-secondary">Não deu para desenhar agora. Tente de novo.</p>
        ) : (
          <Skeleton className="size-full" />
        )}
      </div>
    </Modal>
  )
}
