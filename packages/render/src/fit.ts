import { nodeSources } from './node-sources.js'
import { setSources } from './sources.js'

// `@repo/render/fit` (Node, sem satori nem sharp): o `core` mede o texto para avisar do corte na hora.
setSources(nodeSources)

export { fitSlides } from './layout-slides.js'
export { fitDeck, layoutDeck } from './deck.js'
export * from './hash.js'
