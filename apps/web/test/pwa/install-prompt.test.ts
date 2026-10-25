import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useInstallPrompt } from '../../src/lib/use-install-prompt'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36'

function setEnv({ ua, standalone = false }: { ua: string; standalone?: boolean }) {
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(ua)
  window.matchMedia = vi.fn().mockImplementation((q: string) => ({
    matches: standalone && q.includes('standalone'),
    media: q,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia
}

beforeEach(() => setEnv({ ua: DESKTOP }))
afterEach(() => vi.restoreAllMocks())

describe('useInstallPrompt', () => {
  it('sem evento nem iPhone: não oferece nada', () => {
    const { result } = renderHook(() => useInstallPrompt())
    expect(result.current.mode).toBeNull()
  })

  it('Chrome/Android: guarda o beforeinstallprompt e chama prompt() no install', async () => {
    const { result } = renderHook(() => useInstallPrompt())
    const prompt = vi.fn().mockResolvedValue(undefined)
    const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      prompt,
      userChoice: Promise.resolve({ outcome: 'accepted' }),
    })
    act(() => void window.dispatchEvent(event))
    expect(event.defaultPrevented).toBe(true)
    expect(result.current.mode).toBe('prompt')
    await act(() => result.current.install())
    expect(prompt).toHaveBeenCalledOnce()
    expect(result.current.mode).toBeNull()
  })

  it('Safari do iPhone: passo a passo', () => {
    setEnv({ ua: IPHONE })
    const { result } = renderHook(() => useInstallPrompt())
    expect(result.current.mode).toBe('ios')
  })

  it('já instalado: não oferece', () => {
    setEnv({ ua: IPHONE, standalone: true })
    const { result } = renderHook(() => useInstallPrompt())
    expect(result.current.mode).toBeNull()
  })
})
