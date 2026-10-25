// Prova do pacote da Vercel (H): rastreia com o @vercel/nft (o do next) os arquivos que a função
// `api/index.js` leva, copia só esses para uma pasta temporária e importa de lá o app do MCP e a medida
// do texto do carrossel (`@repo/render/fit`, que o core usa no `set_carousel_slide`). Falha se algum
// módulo ou arquivo de que o MCP precisa não entrar no pacote.
// Uso: pnpm --filter @repo/mcp test:bundle   (depois do `pnpm build`)
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const app = resolve(here, '..')
const root = resolve(app, '..', '..')
const { nodeFileTrace } = createRequire(join(root, 'apps', 'web', 'package.json'))('next/dist/compiled/@vercel/nft')

// `includeFiles` do vercel.json entra como a Vercel faz: soma ao que o nft achou.
const vercel = JSON.parse(readFileSync(join(app, 'vercel.json'), 'utf8'))
const include = vercel.functions?.['api/index.js']?.includeFiles

const { fileList } = await nodeFileTrace([join(app, 'api', 'index.js')], { base: root, processCwd: app })
const files = new Set(fileList)
if (include) {
  const out = execFileSync('node', ['-e', `const g=require('node:fs').globSync;console.log(JSON.stringify(g(${JSON.stringify(include)},{cwd:${JSON.stringify(app)}})))`], { encoding: 'utf8' })
  for (const f of JSON.parse(out)) files.add(join('apps', 'mcp', f))
}

const out = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), 'mcp-bundle-'))
try {
  for (const f of files) {
    const src = join(root, f)
    const dst = join(out, f)
    mkdirSync(dirname(dst), { recursive: true })
    const st = lstatSync(src)
    if (st.isSymbolicLink()) {
      if (!existsSync(dst)) symlinkSync(readlinkSync(src), dst)
    } else if (st.isFile()) cpSync(src, dst)
  }
  const probe = `
    await import(${JSON.stringify(join(out, 'apps/mcp/dist/app.js'))})
    const core = await import(${JSON.stringify(join(out, 'packages/core/dist/mcp/index.js'))})
    if (!core.TOOLS.some((t) => t.name === 'set_carousel_slide')) throw new Error('tools do carrossel ausentes')
    const { fitDeck, DEFAULT_DESIGN } = await import(${JSON.stringify(join(out, 'packages/render/dist/fit.js'))})
    // Poppins (WOFF) no título e Merriweather no texto: as fontes novas têm de estar no pacote.
    const design = { ...DEFAULT_DESIGN, title_font: 'poppins', body_font: 'merriweather' }
    const w = fitDeck({ design, slides: [{ title: 'Capa 🚀', body: 'x' }, { title: 'Meio', body: 'palavra '.repeat(600).trim() }], cta: null })
    if (!w.some((x) => x.code === 'body_truncated')) throw new Error('fitDeck sem as fontes: ' + JSON.stringify(w))
    console.log('ok: ' + ${files.size} + ' arquivos; app e fit importam do pacote')
  `
  execFileSync('node', ['--input-type=module', '-e', probe], { stdio: 'inherit', cwd: out, env: { ...process.env, NODE_PATH: '' } })
} finally {
  rmSync(out, { recursive: true, force: true })
}
