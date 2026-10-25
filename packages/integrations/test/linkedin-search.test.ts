import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import type { RunActor } from '../src/apify/client.js'
import { createLinkedInProfileSearch, linkedinImageId } from '../src/apify/linkedin-search.js'

const fixture = JSON.parse(readFileSync(new URL('../fixtures/linkedin-search-by-name.json', import.meta.url), 'utf8')) as unknown[]

describe('createLinkedInProfileSearch', () => {
  it('busca por nome no actor e normaliza os candidatos', async () => {
    const runActor = vi.fn<RunActor>(async () => fixture)
    const found = await createLinkedInProfileSearch('tok', { runActor }).searchByName({ firstName: 'Gabriel', lastName: 'Barbosa' })
    expect(runActor).toHaveBeenCalledWith('tok', 'harvestapi/linkedin-profile-search-by-name', {
      profileScraperMode: 'Short',
      firstName: 'Gabriel',
      lastName: 'Barbosa',
      strictSearch: true,
      maxPages: 3,
      maxItems: 30,
    })
    expect(found).toEqual([
      {
        handle: 'gabriel-barbosa-dev',
        name: 'Gabriel Barbosa',
        headline: 'Criador de conteúdo sobre IA',
        location: 'São José dos Campos, São Paulo, Brasil',
        photo: expect.stringContaining('D4D03AQGabriel1'),
      },
      expect.objectContaining({ handle: 'gabriel-barbosa-42' }),
      { handle: 'gbarbosa', name: 'Gabriel Barbosa', headline: null, location: null, photo: null },
    ])
  })

  it('modo Short: lê `name` e `position` (não vem firstName nem headline)', async () => {
    const runActor = vi.fn<RunActor>(async () => [
      {
        id: 'ACoAAB',
        name: 'Gabriel Barbosa',
        position: 'CTO & Cofounder @ Tupi Fintech',
        linkedinUrl: 'https://www.linkedin.com/in/bielversallini',
        publicIdentifier: 'bielversallini',
        location: { linkedinText: 'Curitiba, PR' },
      },
    ])
    const [c] = await createLinkedInProfileSearch('tok', { runActor }).searchByName({ firstName: 'Gabriel', lastName: 'Barbosa' })
    expect(c).toEqual({
      handle: 'bielversallini',
      name: 'Gabriel Barbosa',
      headline: 'CTO & Cofounder @ Tupi Fintech',
      location: 'Curitiba, PR',
      photo: null,
    })
  })

  it('nome de uma palavra: sobrenome vazio e busca sem strict', async () => {
    const runActor = vi.fn<RunActor>(async () => [])
    await createLinkedInProfileSearch('tok', { runActor }).searchByName({ firstName: 'Xuxa', lastName: '' })
    expect(runActor.mock.calls[0]![2]).toMatchObject({ firstName: 'Xuxa', lastName: '', strictSearch: false })
  })
})

describe('linkedinImageId', () => {
  it('o id da imagem é o mesmo em qualquer tamanho', () => {
    const small = 'https://media.licdn.com/dms/image/v2/D4D03AQH1/profile-displayphoto-shrink_100_100/0/1?e=1'
    const big = 'https://media.licdn.com/dms/image/v2/D4D03AQH1/profile-displayphoto-shrink_800_800/profile-displayphoto-shrink_800_800/0/1?e=2'
    expect(linkedinImageId(small)).toBe('D4D03AQH1')
    expect(linkedinImageId(big)).toBe('D4D03AQH1')
    expect(linkedinImageId('https://media.licdn.com/dms/image/C4E03AQX/profile/0/1')).toBe('C4E03AQX')
  })

  it('fora do licdn, sem foto ou URL estranha → null', () => {
    expect(linkedinImageId('https://example.com/dms/image/v2/X/p')).toBeNull()
    expect(linkedinImageId(null)).toBeNull()
    expect(linkedinImageId('não é url')).toBeNull()
    expect(linkedinImageId('https://media.licdn.com/outra/coisa')).toBeNull()
  })
})
