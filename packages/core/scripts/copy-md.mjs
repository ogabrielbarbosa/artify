// O `tsc` não copia os `.md` dos prompts e recursos do MCP: este passo os põe no `dist`
// com o mesmo caminho relativo de `src`. O código lê o texto embutido
// (`markdown.generated.js`); os `.md` vão junto para quem consome o pacote ler o original.
import { cpSync, rmSync } from 'node:fs'

for (const dir of ['mcp/prompts', 'mcp/resources']) {
  const to = new URL(`../dist/${dir}`, import.meta.url)
  rmSync(to, { recursive: true, force: true })
  cpSync(new URL(`../src/${dir}`, import.meta.url), to, { recursive: true })
}
