import { nodeSources } from './node-sources.js'
import { setSources } from './sources.js'

// Entrada Node: fontes e Twemoji do disco.
setSources(nodeSources)

export { renderDeckSvgs, renderDeckSvgsAt, renderSlideSvgs, renderSlideSvgsAt } from './renderer.js'
