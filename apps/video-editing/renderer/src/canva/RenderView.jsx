// Modo `#render` (janela escondida da exportação): desenha a página pedida no tamanho real, espera as
// fontes e as imagens e avisa o processo principal, que fotografa.
import { useEffect, useRef, useState } from 'react'
import PageView from './PageView'
import { fontsReady, injectFonts } from './fonts'

const frames = (n) => new Promise((r) => { const step = (k) => (k ? requestAnimationFrame(() => step(k - 1)) : r()); step(n) })

export default function RenderView() {
  const [job, setJob] = useState(null)
  const [index, setIndex] = useState(null)
  const box = useRef(null)
  useEffect(() => {
    injectFonts()
    document.documentElement.style.overflow = 'hidden'
    document.body.style.background = 'transparent'
    window.artify.renderJob().then(setJob)
    window.artify.onRenderPage(setIndex)
  }, [])
  useEffect(() => {
    if (!job || index == null) return
    let alive = true
    ;(async () => {
      await fontsReady(job.doc)
      await frames(2)
      const imgs = [...(box.current?.querySelectorAll('img') || [])]
      await Promise.all(imgs.map((im) => (im.complete ? null : im.decode().catch(() => null))))
      await frames(3)
      const broken = imgs.some((im) => !im.complete || im.naturalWidth === 0)
      // Imagem que não carregou não pode sair "pronta": a exportação falha e tenta de novo depois.
      if (alive) window.artify.renderReady(index, broken ? 'Uma imagem do carrossel não carregou. Tento de novo em instantes.' : null)
    })()
    return () => { alive = false }
  }, [job, index])
  if (!job || index == null) return null
  return (
    <div ref={box} style={{ position: 'fixed', left: 0, top: 0 }}>
      <PageView key={index} doc={job.doc} page={job.doc.pages[index]} index={index} photos={job.photos} brand={job.brand} />
    </div>
  )
}
