import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { findFollowingDialog, readFollowing, scrollContainer } from '../src/lib/following'

const html = readFileSync(resolve(import.meta.dirname, 'fixtures/ig-following.html'), 'utf8')

beforeEach(() => {
  document.body.innerHTML = `<main><a href="/outro/">fora do modal</a></main>${html}`
})

describe('modal Seguindo', () => {
  it('acha o dialog', () => {
    expect(findFollowingDialog(document)?.getAttribute('role')).toBe('dialog')
  })

  it('sem dialog → null', () => {
    document.body.innerHTML = '<main></main>'
    expect(findFollowingDialog(document)).toBeNull()
  })

  it('lê os perfis na ordem, sem repetir, sem hashtag nem o dono', () => {
    const rows = readFollowing(findFollowingDialog(document)!, 'dono')
    expect(rows.map(({ handle, name, avatar }) => ({ handle, name, avatar }))).toEqual([
      { handle: 'maria.dev', name: 'Maria Dev', avatar: 'https://cdn.example/maria.jpg' },
      { handle: 'joao_ai', name: null, avatar: 'https://cdn.example/joao.jpg' },
      { handle: 'ana.codes', name: 'Ana', avatar: 'https://cdn.example/ana.jpg' },
    ])
    // A linha é o elemento que contém a foto e o @ (onde a caixa entra).
    expect(rows[0]!.el.classList.contains('row')).toBe(true)
  })

  it('acha o contêiner que rola', () => {
    expect(scrollContainer(findFollowingDialog(document)!)?.classList.contains('scroll')).toBe(true)
  })
})
