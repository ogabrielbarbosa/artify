import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { MoveToMenu, planMoveTo } from '../../src/components/pipeline/MoveToMenu'
import type { PipelineCardItem, PipelineColumns } from '../../src/lib/queries/pipeline'

const card = (id: string, over: Partial<PipelineCardItem> = {}) => ({ id, published_post_id: null, ...over }) as PipelineCardItem

const columns: PipelineColumns = {
  idea: [card('a'), card('b')],
  script: [card('s1'), card('s2')],
  ready: [],
  published: [card('p1', { published_post_id: 'post-1' })],
}

describe('planMoveTo', () => {
  it('vai para o topo da coluna de destino', () => {
    expect(planMoveTo(columns, 'b', 'script')).toEqual({
      kind: 'move',
      input: { id: 'b', status: 'script', beforeCardId: null, afterCardId: 's1' },
    })
  })

  it('coluna vazia: sem vizinhos', () => {
    expect(planMoveTo(columns, 'a', 'ready')).toEqual({
      kind: 'move',
      input: { id: 'a', status: 'ready', beforeCardId: null, afterCardId: null },
    })
  })

  it('Publicado sem post ligado: pede o post, não move', () => {
    expect(planMoveTo(columns, 'a', 'published')).toEqual({ kind: 'needs_post' })
  })

  it('Publicado com post ligado: move', () => {
    const cols = { ...columns, idea: [card('a', { published_post_id: 'x' })] }
    expect(planMoveTo(cols, 'a', 'published')).toMatchObject({ kind: 'move' })
  })

  it('mesma coluna ou card que não existe: nada', () => {
    expect(planMoveTo(columns, 'a', 'idea')).toBeNull()
    expect(planMoveTo(columns, 'zz', 'script')).toBeNull()
  })
})

describe('MoveToMenu', () => {
  it('lista os outros status e devolve o escolhido, sem abrir o card', async () => {
    const onSelect = vi.fn()
    const onParentClick = vi.fn()
    render(
      <div onClick={onParentClick}>
        <MoveToMenu current="idea" title="Meu card" onSelect={onSelect} />
      </div>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Mover Meu card' }))
    const items = screen.getAllByRole('menuitem').map((i) => i.textContent)
    expect(items).toEqual(['Roteiro', 'Pronto para gravar', 'Publicado'])
    await userEvent.click(screen.getByRole('menuitem', { name: 'Roteiro' }))
    expect(onSelect).toHaveBeenCalledWith('script')
    expect(onParentClick).not.toHaveBeenCalled()
  })
})
