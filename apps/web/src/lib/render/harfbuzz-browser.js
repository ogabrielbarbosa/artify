// Turbopack (navegador): o harfbuzzjs acharia o `hb.wasm` pelo diretório do script; aqui ele vem de /render/hb.wasm
// (copiado pelo scripts/copy-render-assets.mjs).
import createHarfBuzz from 'harfbuzzjs/hb.js'
import hbjs from 'harfbuzzjs/hbjs.js'

export default createHarfBuzz({ locateFile: () => '/render/hb.wasm' }).then((instance) => hbjs(instance))
