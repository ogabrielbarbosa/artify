import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/ui/profile-button', () => ({ mountProfileButton: vi.fn(async () => ({ refresh: vi.fn(async () => {}) })) }))
const { createProfileSlot } = await import('../src/content/watch')

describe('createProfileSlot', () => {
  it('um host por perfil; clear tira o botão da página (extensão recarregada)', () => {
    const slot = createProfileSlot()
    slot.show({ platform: 'instagram', handle: 'maria' })
    slot.show({ platform: 'instagram', handle: 'maria' })
    expect(document.querySelectorAll('autor-ai-button')).toHaveLength(1)
    slot.clear()
    expect(document.querySelectorAll('autor-ai-button')).toHaveLength(0)
  })
})
