import { nodeSources } from '../src/node-sources.js'
import { setSources } from '../src/sources.js'

// Testes que importam módulos internos (layout, fonts) sem passar pela entrada Node.
setSources(nodeSources)
