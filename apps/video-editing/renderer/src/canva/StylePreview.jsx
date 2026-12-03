// Miniatura de uma página (de um doc ou de um estilo), na escala que couber na largura dada. Mostra os
// espaços de imagem vazios (pontilhado), como no editor.
import { useMemo } from 'react'
import { buildPage, PAGE_WIDTH, RATIO_HEIGHT } from '@canvas'
import PageView from './PageView'

export function Mini({ doc, page, index = 0, width, photos, brand, className }) {
  const H = RATIO_HEIGHT[doc.ratio]
  const k = width / PAGE_WIDTH
  return (
    <div className={className} style={{ width, height: H * k, overflow: 'hidden', position: 'relative' }}>
      <div style={{ transform: `scale(${k})`, transformOrigin: 'top left', position: 'absolute', top: 0, left: 0 }}>
        <PageView doc={doc} page={page} index={index} photos={photos} brand={brand} slots />
      </div>
    </div>
  )
}

const SAMPLE = { title: 'O título do seu carrossel', body: 'Um texto curto que explica o ponto com uma **palavra** em destaque.', cta: 'Comenta **IA** que eu te mando', kicker: 'Arrasta →' }

/** A capa (ou outro layout) de um estilo, com texto de exemplo. */
export default function StylePreview({ style, layout = 'cover', ratio = '4:5', width = 120, brand, className }) {
  const doc = useMemo(() => {
    const page = buildPage(style, style.layouts[layout] ? layout : Object.keys(style.layouts)[0], ratio, SAMPLE)
    return { v: 1, rev: 0, ratio, style: style.id, theme: style.theme, pages: [page], caption: null, cta: null }
  }, [style, layout, ratio])
  return <Mini doc={doc} page={doc.pages[0]} width={width} brand={brand} className={className} />
}
