import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createSql, type Sql } from '@repo/db'
import { adminSql, createTestUser, databaseUrl, deleteTestUsers } from '@repo/db/testing'
import type { ActionDeps, JobsPort } from '../../src/index.js'
import { readWorkspaceResource, RESOURCES, readFramework, TOOLS, type ToolContext } from '../../src/mcp/index.js'
import { PromptArgumentError, PROMPTS, getPrompt, splitRivals } from '../../src/mcp/prompts.js'

/**
 * Tools citadas em cada prompt, na ordem da 1ª menção: o roteiro do spec §4 (todos começam por
 * `get_workspace`) mais as leituras de apoio (`get_post` nas análises, `get_job`/`list_accounts`
 * para avisar o `not_found` em `descobrir_rivais`).
 */
// `update_business_profile` logo depois do perfil vem da regra comum (`_regras.md`): pedir campos vazios.
const ROTEIROS: Record<string, string[]> = {
  gerar_ideias: ['get_workspace', 'get_business_profile', 'update_business_profile', 'get_content_brief', 'search_knowledge', 'get_knowledge_item', 'top_outliers', 'get_daily_research', 'list_audience_questions', 'update_audience_question', 'get_post', 'search_hooks', 'create_pipeline_cards', 'adapt_pipeline_card'],
  desenvolver_ideia: ['get_workspace', 'get_business_profile', 'update_business_profile', 'get_content_brief', 'search_knowledge', 'get_knowledge_item', 'list_pipeline', 'get_pipeline_card', 'get_post', 'list_audience_questions', 'search_posts', 'top_outliers', 'search_hooks', 'create_pipeline_cards', 'update_pipeline_card'],
  escrever_roteiro_reel: ['get_workspace', 'get_business_profile', 'update_business_profile', 'get_content_brief', 'search_knowledge', 'get_knowledge_item', 'get_pipeline_card', 'get_post', 'top_outliers', 'search_posts', 'search_hooks', 'update_pipeline_card', 'create_pipeline_cards'],
  escrever_carrossel: ['get_workspace', 'get_business_profile', 'update_business_profile', 'get_content_brief', 'search_knowledge', 'get_knowledge_item', 'get_carousel_kit', 'get_pipeline_card', 'get_post', 'top_outliers', 'search_posts', 'search_hooks', 'set_carousel_outline', 'set_carousel_slide', 'remove_carousel_slide', 'reorder_carousel_slides', 'update_pipeline_card', 'create_pipeline_cards', 'set_carousel_design', 'render_carousel', 'get_job', 'get_canvas_kit', 'create_canvas', 'set_canvas_page', 'remove_canvas_page', 'reorder_canvas_pages', 'edit_canvas', 'set_canvas_image', 'schedule_publication', 'publish_now'],
  escrever_post_linkedin: ['get_workspace', 'get_business_profile', 'update_business_profile', 'get_content_brief', 'search_knowledge', 'get_knowledge_item', 'get_pipeline_card', 'get_post', 'adapt_pipeline_card', 'top_outliers', 'search_posts', 'search_hooks', 'create_pipeline_card', 'update_pipeline_card', 'get_carousel_kit', 'set_carousel_outline', 'set_carousel_slide', 'remove_carousel_slide', 'set_carousel_design', 'render_carousel', 'get_job'],
  analisar_meu_conteudo: ['get_workspace', 'get_business_profile', 'update_business_profile', 'get_account_overview', 'list_posts', 'get_post', 'posting_time_performance', 'get_pipeline_results', 'update_pipeline_card', 'save_content_brief'],
  analisar_rivais: ['get_workspace', 'get_business_profile', 'update_business_profile', 'list_accounts', 'top_outliers', 'get_post', 'list_posts', 'search_posts'],
  pesquisa_do_dia: ['get_workspace', 'get_business_profile', 'update_business_profile', 'get_daily_research', 'run_daily_research', 'get_job', 'list_audience_questions', 'create_pipeline_cards'],
  planejar_semana: ['get_workspace', 'get_business_profile', 'update_business_profile', 'get_content_brief', 'posting_time_performance', 'list_pipeline', 'update_pipeline_card', 'list_card_media', 'schedule_publication'],
  descobrir_rivais: ['get_workspace', 'get_business_profile', 'update_business_profile', 'add_account', 'list_creators', 'get_job', 'list_accounts', 'remove_account'],
}

const TOOL_NAMES = TOOLS.map((t) => t.name)
/** Tools citadas no texto (entre crases), na ordem em que aparecem pela primeira vez. */
const toolsInOrder = (text: string) => {
  const seen: string[] = []
  for (const m of text.matchAll(/`([a-z_]+)[`(]/g)) {
    if (TOOL_NAMES.includes(m[1]!) && !seen.includes(m[1]!)) seen.push(m[1]!)
  }
  return seen
}

describe('prompts do MCP', () => {
  it('prompts/list traz os 10 prompts com argumentos declarados', () => {
    expect(PROMPTS.map((p) => p.name)).toEqual(Object.keys(ROTEIROS))
    const args = Object.fromEntries(PROMPTS.map((p) => [p.name, p.arguments.map((a) => [a.name, a.required])]))
    expect(args).toEqual({
      gerar_ideias: [
        ['fonte', false],
        ['quantidade', false],
        ['formato', false],
        ['plataforma', false],
      ],
      desenvolver_ideia: [
        ['card_id', false],
        ['variacoes', false],
        ['plataforma', false],
      ],
      escrever_roteiro_reel: [['card_id', true]],
      escrever_carrossel: [
        ['card_id', true],
        ['slides', false],
      ],
      escrever_post_linkedin: [
        ['tema', false],
        ['card_id', false],
        ['formato', false],
      ],
      analisar_meu_conteudo: [
        ['periodo_dias', false],
        ['plataforma', false],
      ],
      analisar_rivais: [
        ['rival', false],
        ['periodo_dias', false],
        ['plataforma', false],
      ],
      pesquisa_do_dia: [],
      planejar_semana: [
        ['dias', false],
        ['plataforma', false],
      ],
      descobrir_rivais: [
        ['quantidade', false],
        ['plataforma', false],
      ],
    })
    expect(PROMPTS).toHaveLength(10)
    for (const p of PROMPTS) {
      expect(p.title.length).toBeGreaterThan(0)
      expect(p.description.length).toBeGreaterThan(20)
      expect(p.whenToUse, p.name).toMatch(/^Use quando .{15,}\.$/)
      for (const a of p.arguments) expect(a.description.length).toBeGreaterThan(5)
    }
  })

  // A — ciclo de aprendizado
  it('analisar_meu_conteudo lê os resultados da pipeline e avisa do brief automático', () => {
    const text = getPrompt('analisar_meu_conteudo')!.render({})
    expect(text).toContain('Chame `get_pipeline_results`')
    expect(text).toContain('**De onde vêm os acertos:**')
    expect(text).toContain('O artify também atualiza este brief sozinho toda segunda; o que você guardar agora vale até a segunda seguinte.')
    expect(text).toMatch(/\n6\. Entregue o diagnóstico/)
    expect(text).toMatch(/\n8\. Ofereça transformar/)
  })

  it('escrever_roteiro_reel com card_id rende o texto com o id e a fórmula de hook embutida', () => {
    const text = getPrompt('escrever_roteiro_reel')!.render({ card_id: 'card-123' })
    expect(text).toContain('`card-123`')
    expect(text).not.toContain('{{')
    // Fórmula de hook em 3 passos, os 4 erros, as 3 batidas, rehook e os 6 checkpoints, embutidos.
    expect(text).toContain(readFramework('hook'))
    expect(text).toContain(readFramework('roteiro'))
    expect(text).toContain(readFramework('checklist'))
    expect(text).toMatch(/Contexto que puxa/)
    expect(text).toMatch(/Interrupção/)
    expect(text).toMatch(/Virada contrária/)
    expect(text).toMatch(/Demora/)
    expect(text).toMatch(/Rehook/)
    expect(text).toMatch(/Aceitação da dor/)
    // Status e chaves do content de reel.
    expect(text).toContain('`script`')
    for (const key of ['spoken_hook', 'on_screen_hook', 'beats', 'cta', 'recording_notes']) expect(text).toContain(key)

    const carrossel = getPrompt('escrever_carrossel')!.render({ card_id: 'card-9' })
    expect(carrossel).toContain('`card-9`')
    expect(carrossel).toContain(readFramework('carrossel'))
    expect(carrossel).toMatch(/\b7 slides\b/)
    // O carrossel não embute o framework de roteiro, então carrega os 6 checkpoints no próprio passo.
    expect(carrossel).toMatch(/6 checkpoints/)
    expect(carrossel).toMatch(/aceitação da dor/i)
    expect(getPrompt('escrever_carrossel')!.render({ card_id: 'c', slides: '5' })).toMatch(/\b5 slides\b/)
  })

  it('carrossel pelo método do Noe: formatos, 3 capas e pare, plano, slide a slide, PALAVRA; sem templates', () => {
    const car = getPrompt('escrever_carrossel')!.render({ card_id: 'c-1' })
    for (const s of ['Listicle', 'Workflow', 'Resource Reveal', 'Comparison', '**Pare aqui**', '`set_carousel_outline`', 'Comenta **PALAVRA**', 'editor_url', '`rules`', '`photos`']) {
      expect(car).toContain(s)
    }
    expect(car).toMatch(/até 10 palavras/)
    expect(car).toMatch(/10 a 15 palavras/)
    expect(car).toMatch(/nunca mais de 8/)
    expect(readFramework('carrossel')).toMatch(/5 a 7 slides/)
    for (const p of PROMPTS) {
      for (const formato of [undefined, 'document']) {
        const text = p.render(formato && p.name === 'escrever_post_linkedin' ? { formato } : {})
        expect(text, p.name).not.toMatch(/template|fit_hints|Clássico|apply_carousel/i)
      }
    }
  })

  it('Impacto no playbook: título curto com destaque, kicker de apoio (sempre no end), quota_exceeded do próprio set_canvas_image', () => {
    const car = getPrompt('escrever_carrossel')!.render({ card_id: 'c-1' })
    expect(car).toMatch(/`texts\.kicker`/)
    expect(car).toMatch(/`end`[^.]*sempre[^.]*`texts\.kicker`/)
    expect(car).toMatch(/`cover_lead`/)
    expect(car).toMatch(/`quota_exceeded`[^.]*resposta do próprio `set_canvas_image`/)
    expect(car).not.toMatch(/`generation_refused` ou `quota_exceeded`/)
  })

  it('nenhum prompt repete um título de seção', () => {
    for (const p of PROMPTS) {
      const headings = p.render({}).split('\n').filter((l) => /^#{1,6} /.test(l))
      const repeated = headings.filter((h, i) => headings.indexOf(h) !== i)
      expect(repeated, p.name).toEqual([])
    }
    expect(getPrompt('gerar_ideias')!.render({})).not.toMatch(/Fórmula de hook \(resumo\)/)
  })

  it('todo prompt começa pedindo get_workspace e proíbe criar sem aprovação', () => {
    for (const p of PROMPTS) {
      const text = p.render({})
      expect(toolsInOrder(text), p.name).toEqual(ROTEIROS[p.name])
      expect(text, p.name).toMatch(/Nunca crie nem apague nada sem a aprovação/)
      expect(text, p.name).toMatch(/evidência/)
      expect(text, p.name).not.toMatch(/airtable|whisper|supabase|apify|execute_sql/i)
    }
  })

  it('sem argumento obrigatório rende o placeholder; opcionais caem no padrão', () => {
    expect(getPrompt('escrever_roteiro_reel')!.render({})).toContain('<card_id>')
    const ideias = getPrompt('gerar_ideias')!.render({})
    expect(ideias).toMatch(/\b5 ideias\b/)
    expect(getPrompt('gerar_ideias')!.render({ quantidade: '3', fonte: 'rivais', formato: 'carousel' })).toMatch(
      /\b3 ideias\b/,
    )
    expect(getPrompt('analisar_meu_conteudo')!.render({})).toMatch(/\b30 dias\b/)
    expect(getPrompt('analisar_rivais')!.render({ rival: '@fulano', periodo_dias: '60' })).toMatch(/@fulano[\s\S]*60 dias/)
    expect(getPrompt('descobrir_rivais')!.render({ quantidade: '8' })).toMatch(/\b8 perfis\b/)
  })

  it('as análises comparam pela curva, não pelo total', () => {
    for (const name of ['analisar_meu_conteudo', 'analisar_rivais']) {
      const text = getPrompt(name)!.render({})
      expect(text).toMatch(/`at_day`: 7/)
      expect(text).toMatch(/get_post\.growth/)
    }
  })

  it('argumento fora do formato → PromptArgumentError com o nome do argumento', () => {
    expect(() => getPrompt('gerar_ideias')!.render({ quantidade: 'muitas' })).toThrow(PromptArgumentError)
    expect(() => getPrompt('gerar_ideias')!.render({ fonte: 'tiktok' })).toThrow(/fonte/)
    expect(() => getPrompt('escrever_carrossel')!.render({ card_id: 'x', slides: '40' })).toThrow(/slides/)
    expect(getPrompt('nao_existe')).toBeUndefined()
  })
})

describe('desenvolver_ideia e pesquisa nos roteiros', () => {
  const p = () => getPrompt('desenvolver_ideia')!

  it('sem card_id lista os cards `idea` e espera a escolha; com card_id usa o card e não chama list_pipeline', () => {
    const sem = p().render({})
    expect(sem).toMatch(/`list_pipeline` com `status` `idea`/)
    expect(sem).toMatch(/[Ee]spere/)
    const com = p().render({ card_id: 'card-42' })
    expect(com).toContain('use o card `card-42`')
    expect(com).not.toContain('list_pipeline')
    expect(toolsInOrder(com)).toEqual([
      'get_workspace', 'get_business_profile', 'update_business_profile', 'get_pipeline_card', 'get_content_brief', 'search_knowledge', 'get_knowledge_item', 'get_post', 'list_audience_questions',
      'search_posts', 'top_outliers', 'search_hooks', 'create_pipeline_cards', 'update_pipeline_card',
    ])
  })

  it('com card_id e sem plataforma, a rede é a do card: não pergunta e cria as variações no platform do original', () => {
    const text = p().render({ card_id: 'card-42' })
    expect(text).toMatch(/A rede é a do card `card-42`: leia o `platform` dele/)
    expect(text).not.toMatch(/Instagram ou LinkedIn\?/)
    expect(text).not.toMatch(/pergunte "Instagram/)
    expect(text).toContain('o mesmo `platform` do card original')
    expect(text).not.toContain('platform: "')
    const comRede = p().render({ card_id: 'card-42', plataforma: 'linkedin' })
    expect(comRede).toContain('platform: "linkedin"')
    expect(comRede).not.toMatch(/A rede é a do card/)
    const semCard = p().render({})
    expect(semCard).toMatch(/Instagram ou LinkedIn\?/)
    expect(semCard).not.toMatch(/A rede é a do card/)
  })

  it('o exemplo de evidência segue a rede', () => {
    expect(p().render({ plataforma: 'linkedin' })).toMatch(/mediana de engajamento/)
    expect(p().render({ plataforma: 'linkedin' })).not.toMatch(/tutorial com tela/)
    expect(p().render({ plataforma: 'instagram' })).toMatch(/mediana de views/)
  })

  it('reel e carrossel: cards extras herdam a platform do card e o aviso de placeholder aparece uma vez', () => {
    for (const name of ['escrever_roteiro_reel', 'escrever_carrossel']) {
      const text = getPrompt(name)!.render({ card_id: 'c-1' })
      expect(text, name).toContain('a mesma `platform` deste card')
      expect(text, name).not.toContain('`platform` `instagram`')
      expect(text.match(/nunca placeholders genéricos/g), name).toHaveLength(1)
    }
  })

  it('variacoes: padrão 5, aceita de 3 a 5; fora disso → PromptArgumentError', () => {
    expect(p().render({})).toMatch(/\b5 variações\b/)
    expect(p().render({ variacoes: '3' })).toMatch(/\b3 variações\b/)
    expect(() => p().render({ variacoes: '6' })).toThrow(PromptArgumentError)
    expect(() => p().render({ variacoes: '6' })).toThrow(/variacoes/)
    expect(() => p().render({ variacoes: '2' })).toThrow(/variacoes/)
  })

  it('cita parent_card_id, append_research, busca na web e não sobra placeholder em nenhuma combinação', () => {
    for (const card_id of [undefined, 'c-1']) {
      for (const variacoes of [undefined, '3', '4']) {
        for (const plataforma of [undefined, 'instagram', 'linkedin']) {
          const text = p().render({ card_id, variacoes, plataforma })
          expect(text).not.toMatch(/\{\{|\}\}/)
          expect(text).toContain('parent_card_id')
          expect(text).toContain('append_research')
          expect(text).toMatch(/busca na web/)
          expect(text).toMatch(/[Nn]unca invente/)
        }
      }
    }
    expect(p().render({ plataforma: 'linkedin' })).toContain('platform: "linkedin"')
    expect(p().render({ plataforma: 'linkedin' })).toContain('escrever_post_linkedin')
    expect(p().render({ plataforma: 'instagram' })).toContain('escrever_roteiro_reel')
    expect(() => p().render({ plataforma: 'tiktok' })).toThrow(/plataforma/)
  })

  it('vem logo depois de gerar_ideias, e gerar_ideias guarda research e sugere desenvolver_ideia', () => {
    expect(PROMPTS.map((x) => x.name).slice(0, 2)).toEqual(['gerar_ideias', 'desenvolver_ideia'])
    const ideias = getPrompt('gerar_ideias')!.render({})
    expect(ideias).toContain('`research`')
    expect(ideias).toContain('desenvolver_ideia')
  })

  it('escrever_roteiro_reel: 6 hooks (2 contrários), lê research do card e do pai, busca evidência na biblioteca', () => {
    const reel = getPrompt('escrever_roteiro_reel')!.render({ card_id: 'c-7' })
    expect(reel).toMatch(/6 opções de hook/)
    expect(reel).toMatch(/2 contrárias/)
    for (const s of ['`research`', '`top_outliers`', '`search_posts`', '`parent_card_id`', 'palpite']) expect(reel).toContain(s)
    expect(reel).not.toMatch(/4 opções de hook/)
  })

  it('escrever_carrossel mantém 3 ganchos e lê research; escrever_post_linkedin com card lê research', () => {
    const car = getPrompt('escrever_carrossel')!.render({ card_id: 'c-8' })
    expect(car).toMatch(/3 opções para o slide 1/)
    for (const s of ['`research`', '`top_outliers`', '`search_posts`', '`parent_card_id`']) expect(car).toContain(s)
    expect(getPrompt('escrever_post_linkedin')!.render({ card_id: 'c-9' })).toContain('`research`')
  })
})

describe('prompts por rede', () => {
  const PLATAFORMAS = ['gerar_ideias', 'analisar_meu_conteudo', 'analisar_rivais', 'descobrir_rivais']

  it('plataforma: linkedin traz a seção da rede, a regra do ver mais e manda passar platform', () => {
    for (const name of PLATAFORMAS) {
      const text = getPrompt(name)!.render({ plataforma: 'linkedin' })
      expect(text, name).toContain('platform: "linkedin"')
      expect(text, name).toContain("antes do 'ver mais'")
      expect(text, name).toMatch(/210 caracteres/)
      expect(text, name).not.toContain('platform: "instagram"')
      expect(text, name).not.toMatch(/Rede: Instagram/)
    }
    const insta = getPrompt('gerar_ideias')!.render({ plataforma: 'instagram' })
    expect(insta).toContain('platform: "instagram"')
    expect(insta).not.toContain("antes do 'ver mais'")
  })

  it('sem plataforma, manda ler platforms no get_workspace e perguntar quando há duas redes', () => {
    for (const name of PLATAFORMAS) {
      const text = getPrompt(name)!.render({})
      expect(text, name).toMatch(/`platforms`/)
      expect(text, name).toMatch(/duas redes[\s\S]*pergunte/)
      expect(text, name).toMatch(/Instagram ou LinkedIn\?/)
    }
  })

  it('plataforma fora do formato → PromptArgumentError; formato incompatível com a rede também', () => {
    expect(() => getPrompt('gerar_ideias')!.render({ plataforma: 'tiktok' })).toThrow(/plataforma/)
    expect(() => getPrompt('gerar_ideias')!.render({ plataforma: 'instagram', formato: 'document' })).toThrow(PromptArgumentError)
    expect(getPrompt('gerar_ideias')!.render({ plataforma: 'linkedin', formato: 'document' })).toMatch(/só documentos/)
  })

  it('nenhum prompt cita own_account nem o argumento handle', () => {
    for (const p of PROMPTS) expect(p.render({}), p.name).not.toMatch(/own_account|`handle`/)
  })

  it('gerar_ideias no LinkedIn não embute o framework de hook de vídeo nem os enquadramentos de tela', () => {
    const li = getPrompt('gerar_ideias')!.render({ plataforma: 'linkedin' })
    expect(li).not.toMatch(/15 palavras/)
    expect(li).not.toMatch(/2 primeiros segundos/)
    expect(li).not.toMatch(/em 30 segundos/)
    expect(li).not.toMatch(/na tela/)
    expect(li).toMatch(/Hook no LinkedIn/)
    expect(li).toMatch(/210 caracteres ou 3 quebras de linha/)
    const insta = getPrompt('gerar_ideias')!.render({ plataforma: 'instagram' })
    expect(insta).toMatch(/15 palavras/)
    expect(insta).toMatch(/em 30 segundos/)
    expect(insta).toMatch(/na tela/)
    expect(insta).not.toMatch(/Hook no LinkedIn/)
    const ambas = getPrompt('gerar_ideias')!.render({})
    expect(ambas).toMatch(/15 palavras/)
    expect(ambas).toMatch(/Hook no LinkedIn/)
    for (const t of [li, insta, ambas]) expect(t).not.toContain('{{')
  })

  it("a regra do 'ver mais' usa sempre aspas simples", () => {
    for (const p of PROMPTS) expect(p.render({ plataforma: 'linkedin' }), p.name).not.toContain('"ver mais"')
    expect(getPrompt('escrever_post_linkedin')!.description).not.toContain('"ver mais"')
  })

  it('escrever_post_linkedin com card_id manda usar as chaves do formato do card', () => {
    const text = getPrompt('escrever_post_linkedin')!.render({ card_id: 'card-9' })
    expect(text).toMatch(/leia o `format` dele/)
    expect(text).toContain('`image` → `hook`, `body`, `cta`, `hashtags`, `image_brief`')
    expect(text).toContain('`document` → `slides` (lista de `{ title, body }`), `cta`, `caption`')
    for (const k of ['spoken_hook', 'on_screen_hook', 'beats', 'recording_notes', 'escrever_roteiro_reel']) expect(text).toContain(k)
    expect(getPrompt('escrever_post_linkedin')!.render({ tema: 'x' })).not.toContain('image_brief')
  })

  it('escrever_post_linkedin: gancho antes do ver mais, perfil como autoridade e salvamento com platform linkedin', () => {
    const p = getPrompt('escrever_post_linkedin')!
    const text = p.render({ tema: 'delegar sem perder qualidade' })
    expect(text).toContain('delegar sem perder qualidade')
    expect(text).toContain("antes do 'ver mais'")
    expect(text).toContain('me.profiles')
    expect(text).toContain('platform: "linkedin"')
    for (const key of ['hook', 'body', 'cta', 'hashtags']) expect(text).toContain(key)
    expect(text).not.toContain('{{')
    const doc = p.render({ card_id: 'card-7', formato: 'document' })
    expect(doc).toContain('`card-7`')
    for (const key of ['slides', 'caption', 'title']) expect(doc).toContain(key)
    expect(doc).toMatch(/nunca mais de 8/)
    expect(doc).toContain('sem palavra-gatilho')
    expect(() => p.render({ formato: 'video' })).toThrow(PromptArgumentError)
  })
})

describe('recursos do MCP', () => {
  let sql: Sql
  let deps: ActionDeps
  const created: string[] = []
  const extraCompanies: string[] = []
  const noJobs = new Proxy({} as JobsPort, { get: () => () => Promise.reject(new Error('recurso não enfileira')) })

  beforeAll(() => {
    sql = createSql(databaseUrl)
    deps = { sql, jobs: noJobs }
  })

  afterAll(async () => {
    if (extraCompanies.length) await adminSql`delete from public.company where id in ${adminSql(extraCompanies)}`
    await deleteTestUsers(created)
    await sql.end()
    await adminSql.end()
  })

  const tc = (userId: string): ToolContext => ({
    deps,
    userId,
    isPlatformAdmin: false,
    clientName: 'Claude',
    clientId: randomUUID(),
  })

  it('resources/list traz os 5 recursos e autor://workspace devolve JSON do workspace', async () => {
    expect(RESOURCES.map((r) => r.uri)).toEqual([
      'autor://workspace',
      'autor://frameworks/hook',
      'autor://frameworks/roteiro',
      'autor://frameworks/carrossel',
      'autor://frameworks/checklist',
    ])
    for (const r of RESOURCES.slice(1)) expect(r.mimeType).toBe('text/markdown')
    expect(RESOURCES[0]!.mimeType).toBe('application/json')

    const u = await createTestUser({ companyName: 'Estúdio dos Recursos' })
    created.push(u.userId)
    const res = await readWorkspaceResource(tc(u.userId))
    expect(res.mimeType).toBe('application/json')
    expect(JSON.parse(res.text)).toMatchObject({
      company: { id: u.companyId, name: 'Estúdio dos Recursos' },
      pipeline: { idea: 0, script: 0, ready: 0, published: 0 },
    })
  })

  it('autor://workspace com várias companies pede para usar a tool com company', async () => {
    const u = await createTestUser({ companyName: 'Estúdio Um' })
    created.push(u.userId)
    const [c] = await adminSql<{ id: string }[]>`insert into public.company (name) values ('Estúdio Dois') returning id`
    extraCompanies.push(c!.id)
    await adminSql`insert into public.company_user (company_id, profile_id, role) values (${c!.id}, ${u.userId}, 'owner')`

    const res = await readWorkspaceResource(tc(u.userId))
    expect(res.mimeType).toBe('text/plain')
    expect(res.text).toMatch(/`get_workspace`/)
    expect(res.text).toMatch(/`company`/)
    expect(res.text).toContain('Estúdio Um')
    expect(res.text).toContain('Estúdio Dois')
  })

  it('frameworks: os 4 textos em português, com o conteúdo do framework', () => {
    expect(readFramework('hook')).toMatch(/3 passos/)
    expect(readFramework('hook')).toMatch(/4 erros/)
    expect(readFramework('roteiro')).toMatch(/3 batidas/)
    expect(readFramework('roteiro')).toMatch(/6 checkpoints/)
    expect(readFramework('carrossel')).toMatch(/slide/i)
    expect(readFramework('checklist')).toMatch(/CTA/)
  })
})

describe('@repo/core/mcp-prompts', () => {
  it('é só dado: prompts.ts e resources.ts não importam banco, fs nem outros módulos do core', async () => {
    const { readFile } = await import('node:fs/promises')
    for (const file of ['prompts.ts', 'resources.ts']) {
      const src = await readFile(new URL(`../../src/mcp/${file}`, import.meta.url), 'utf8')
      const specifiers = [...src.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1])
      expect(specifiers.every((s) => s === './markdown.generated.js' || s === './resources.js'), file).toBe(true)
    }
  })
})

describe('markdown embutido', () => {
  it('markdown.generated.ts tem exatamente o texto dos .md (rode `pnpm --filter @repo/core gen:md`)', async () => {
    const { readdir, readFile } = await import('node:fs/promises')
    const { MARKDOWN } = await import('../../src/mcp/markdown.generated.js')
    const expected: Record<string, string> = {}
    for (const dir of ['prompts', 'resources']) {
      const base = new URL(`../../src/mcp/${dir}/`, import.meta.url)
      for (const f of (await readdir(base)).filter((f) => f.endsWith('.md'))) {
        expected[`${dir}/${f.slice(0, -3)}`] = (await readFile(new URL(f, base), 'utf8')).trim()
      }
    }
    expect(MARKDOWN).toEqual(expected)
  })
})

describe('B — configurar uma vez nos playbooks', () => {
  it('splitRivals: piso de 50/30/20% e sobra em micro → macro → outlier', () => {
    expect(splitRivals(1)).toEqual({ micro: 1, macro: 0, outlier: 0 })
    expect(splitRivals(3)).toEqual({ micro: 2, macro: 1, outlier: 0 })
    expect(splitRivals(5)).toEqual({ micro: 3, macro: 1, outlier: 1 })
    expect(splitRivals(10)).toEqual({ micro: 5, macro: 3, outlier: 2 })
    expect(splitRivals(20)).toEqual({ micro: 10, macro: 6, outlier: 4 })
  })

  it('descobrir_rivais: 10 por padrão em 5/3/2 e o mínimo de seguidores por rede', () => {
    const text = getPrompt('descobrir_rivais')!.render({})
    expect(text).toMatch(/\b10 perfis\b/)
    expect(text).toContain('5 **micro**')
    expect(text).toContain('3 **macro**')
    expect(text).toContain('2 **outliers**')
    expect(text).toContain('25 mil no Instagram, 10 mil no LinkedIn')
    expect(getPrompt('descobrir_rivais')!.render({ plataforma: 'instagram' })).toContain('pelo menos 25 mil seguidores')
    expect(getPrompt('descobrir_rivais')!.render({ plataforma: 'linkedin' })).toContain('pelo menos 10 mil seguidores')
    expect(getPrompt('descobrir_rivais')!.render({ quantidade: '8' })).toMatch(/\b8 perfis\b/)
    expect(text).toContain('`outliers_3x`')
    expect(text).toContain('`scored_posts`')
  })

  it('roteiro, carrossel e LinkedIn usam o voice_guide; planejar_semana usa a cota', () => {
    const reel = getPrompt('escrever_roteiro_reel')!.render({ card_id: 'c-1' })
    expect(reel).toContain('`voice_guide`')
    expect(reel).toContain('`top_outliers`')
    expect(getPrompt('escrever_carrossel')!.render({ card_id: 'c-1' })).toContain('`voice_guide`')
    expect(getPrompt('escrever_post_linkedin')!.render({ card_id: 'c-1' })).toContain('seção LinkedIn do `voice_guide`')
    const semana = getPrompt('planejar_semana')!.render({})
    expect(semana).toContain('`week_quota`')
    expect(semana).toContain('`remaining`')
    expect(semana).toContain('Respeite a cota (`remaining` desta semana e `target` das próximas)')
  })
})
