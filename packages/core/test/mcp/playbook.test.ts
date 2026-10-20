import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import { getPrompt, PROMPTS, TOOLS } from '../../src/mcp/index.js'
import { makeCaller, type U } from './helpers.js'

let sql: Sql
let call: ReturnType<typeof makeCaller>
let u: U
const created: string[] = []
const extra: string[] = []

beforeAll(async () => {
  sql = createSql(databaseUrl)
  call = makeCaller(sql)
  u = await createTestUser({ companyName: 'Playbook Co' })
  created.push(u.userId)
})

afterAll(async () => {
  if (extra.length) await adminSql`delete from public.company where id in ${adminSql(extra)}`
  await deleteTestUsers(created)
  await sql.end()
  await adminSql.end()
})

describe('get_playbook', () => {
  it('devolve o texto do prompt', async () => {
    const res = await call('get_playbook', { name: 'gerar_ideias' }, u)
    const text = getPrompt('gerar_ideias')!.render({})
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent.text).toBe(text)
    expect(res.structuredContent.name).toBe('gerar_ideias')
    expect(res.content[0].text).toBe(text)
  })

  it('nome inexistente → invalid_body', async () => {
    const res = await call('get_playbook', { name: 'nao_existe' }, u)
    expect(res.isError).toBe(true)
    expect(res.content[0].text).toContain('[invalid_body]')
  })

  it('argumento obrigatório ausente → missing_argument', async () => {
    const res = await call('get_playbook', { name: 'escrever_roteiro_reel' }, u)
    expect(res.isError).toBe(true)
    expect(res._meta.code).toBe('missing_argument')
    expect(res.content[0].text).toContain('args.card_id')
  })

  it('argumento com formato errado → invalid_args citando o argumento', async () => {
    const res = await call('get_playbook', { name: 'gerar_ideias', args: { quantidade: '99' } }, u)
    expect(res.isError).toBe(true)
    expect(res._meta.code).toBe('invalid_args')
    expect(res._meta.detail).toContain('quantidade')
  })

  it('args numérico é aceito e convertido para texto', async () => {
    const res = await call('get_playbook', { name: 'desenvolver_ideia', args: { variacoes: 4 } as never }, u)
    expect(res.isError).toBeUndefined()
    expect(res.structuredContent.text).toBe(getPrompt('desenvolver_ideia')!.render({ variacoes: '4' }))
  })

  it('chave desconhecida em args → invalid_args com o nome e as válidas', async () => {
    const res = await call('get_playbook', { name: 'gerar_ideias', args: { platform: 'linkedin' } }, u)
    expect(res.isError).toBe(true)
    expect(res._meta.code).toBe('invalid_args')
    expect(res._meta.detail).toContain('platform')
    expect(res._meta.detail).toContain('plataforma')
  })

  it('chave em args para playbook sem argumentos → invalid_args', async () => {
    const none = PROMPTS.find((p) => p.arguments.length === 0)
    if (!none) return
    const res = await call('get_playbook', { name: none.name, args: { x: '1' } }, u)
    expect(res._meta.code).toBe('invalid_args')
    expect(res._meta.detail).toContain('nenhum argumento')
  })

  it('usuário com duas companies, sem company → sucesso', async () => {
    const two = await createTestUser({ companyName: 'Playbook A' })
    created.push(two.userId)
    const [c] = await adminSql<{ id: string }[]>`insert into public.company (name) values ('Playbook B') returning id`
    await adminSql`insert into public.company_user (company_id, profile_id, role) values (${c!.id}, ${two.userId}, 'owner')`
    extra.push(c!.id)
    const res = await call('get_playbook', { name: 'gerar_ideias' }, two)
    expect(res.isError).toBeUndefined()
    expect(res.companyId).toBeNull()
  })

  it('a descrição lista todos os playbooks', () => {
    const def = TOOLS.find((t) => t.name === 'get_playbook')!
    for (const p of PROMPTS) expect(def.description).toContain(`\`${p.name}\``)
  })
})
