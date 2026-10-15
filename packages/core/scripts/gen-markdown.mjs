// Embute os `.md` dos prompts e recursos do MCP em `src/mcp/markdown.generated.ts`, para
// que o `@repo/core/mcp-prompts` seja só dado: sem `fs` em tempo de execução, funciona no
// Node, no Vite e no bundle do Next. Os `.md` continuam a fonte da verdade (edite-os e
// rode `pnpm --filter @repo/core gen:md`; `build` e `test` já rodam).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'

const root = new URL('../src/mcp/', import.meta.url)
const entries = []
for (const dir of ['prompts', 'resources']) {
  for (const file of readdirSync(new URL(`${dir}/`, root)).filter((f) => f.endsWith('.md')).sort()) {
    const text = readFileSync(new URL(`${dir}/${file}`, root), 'utf8').trim()
    entries.push(`  ${JSON.stringify(`${dir}/${file.slice(0, -3)}`)}: ${JSON.stringify(text)},`)
  }
}
const out = [
  '// Gerado por scripts/gen-markdown.mjs a partir de src/mcp/{prompts,resources}/*.md. Não edite à mão.',
  'export const MARKDOWN: Record<string, string> = {',
  ...entries,
  '}',
  '',
].join('\n')
writeFileSync(new URL('markdown.generated.ts', root), out)
