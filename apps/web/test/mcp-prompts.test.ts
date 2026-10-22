// A tela /conectar mostra os prompts do MCP como texto copiável: o web importa o
// subpath `@repo/core/mcp-prompts`, que é só dado (sem banco) e lê os `.md` do `dist`.
import { describe, expect, it } from 'vitest'
import { PROMPTS, type PromptDef } from '@repo/core/mcp-prompts'

describe('@repo/core/mcp-prompts no web', () => {
  it('traz os 10 prompts com nome, título, descrição, argumentos e o texto com placeholders', () => {
    expect(PROMPTS).toHaveLength(10)
    const reel = PROMPTS.find((p: PromptDef) => p.name === 'escrever_roteiro_reel')!
    expect(reel.title).toBeTruthy()
    expect(reel.arguments).toEqual([expect.objectContaining({ name: 'card_id', required: true })])
    const text = reel.render()
    expect(text).toContain('`<card_id>`')
    expect(text).toMatch(/^# /)
    expect(text).toMatch(/`get_workspace`/)
  })

  it('inclui escrever_post_linkedin e os prompts por rede aceitam plataforma', () => {
    expect(PROMPTS.map((p: PromptDef) => p.name)).toContain('escrever_post_linkedin')
    expect(PROMPTS.map((p: PromptDef) => p.name)).toContain('desenvolver_ideia')
    for (const p of PROMPTS) expect(p.whenToUse, p.name).toMatch(/^Use quando /)
    const ideias = PROMPTS.find((p: PromptDef) => p.name === 'gerar_ideias')!
    expect(ideias.arguments).toContainEqual(expect.objectContaining({ name: 'plataforma', required: false }))
    expect(ideias.render({ plataforma: 'linkedin' })).toContain('platform: "linkedin"')
  })
})
