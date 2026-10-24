import { createLayoutEngine } from '@repo/render/layout'
import type { LayoutRequest, LayoutResponse } from './useDeckLayout'

/**
 * Medida do carrossel fora da thread da página: uma engine por Worker (as fontes
 * baixadas ficam nela). Cada pedido leva um `id`; quem pediu fica só com a última resposta.
 */
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<LayoutRequest>) => void) | null
  postMessage(m: LayoutResponse): void
}

const engine = createLayoutEngine({
  loadFont: async (file) => {
    const res = await fetch(`/render/fonts/${file}`)
    if (!res.ok) throw new Error(`fonte ${file}: ${res.status}`)
    return res.arrayBuffer()
  },
})

scope.onmessage = async (e) => {
  const { id, input, only } = e.data
  try {
    await engine.prepare(input.design)
    const { els, warnings } = engine.layout(input, only)
    scope.postMessage({ id, els, warnings })
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) })
  }
}
