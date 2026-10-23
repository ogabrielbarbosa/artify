import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render as rtlRender, screen, waitFor } from '@testing-library/react'
import type { ReactElement } from 'react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { MediaSection } from '../../src/components/pipeline/MediaSection'
import { ApiError } from '../../src/lib/api'
import type { CardMediaItem, MediaApi } from '../../src/lib/queries/card-media'

const render = (ui: ReactElement) =>
  rtlRender(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>)

vi.mock('../../src/lib/supabase-browser', () => ({ getSupabaseBrowser: () => ({}) }))

const item = (o: Partial<CardMediaItem> = {}): CardMediaItem => ({
  id: 'm1',
  kind: 'image',
  mime: 'image/jpeg',
  bytes: 1024 * 1024,
  width: 1080,
  height: 1350,
  duration_seconds: null,
  position: 0,
  status: 'ready',
  path: 'c/k/m1.jpg',
  ...o,
})

function fakeApi(initial: CardMediaItem[] = [], over: Partial<MediaApi> = {}) {
  const order: string[] = []
  let items = initial
  const api: MediaApi = {
    list: vi.fn(async () => items),
    thumbUrl: vi.fn(async (p: string) => `https://thumb/${p}`),
    create: vi.fn(async () => {
      order.push('create')
      return { media: { id: 'new' }, upload: { url: 'https://s/u', token: 't', path: 'c/k/new.jpg', expiresAt: '' } }
    }),
    upload: vi.fn(async () => void order.push('upload')),
    complete: vi.fn(async () => {
      order.push('complete')
      items = [...items, item({ id: 'new', position: items.length })]
    }),
    remove: vi.fn(async () => void order.push('remove')),
    reorder: vi.fn(async () => {}),
    ...over,
  }
  return { api, order }
}

const ready = async (f: File) => ({ file: f, kind: 'image' as const, width: 10, height: 10, durationSeconds: null })
const jpg = () => new File(['x'], 'a.jpg', { type: 'image/jpeg' })
const props = { companyId: 'c', cardId: 'k', platform: 'instagram' as const, format: 'carousel' as const }

describe('MediaSection', () => {
  it('mostra a regra do formato e as miniaturas', async () => {
    const { api } = fakeApi([item()])
    render(<MediaSection {...props} api={api} prepare={ready} />)
    expect(screen.getByText('Carrossel: 2 a 20 imagens JPEG até 8 MB (PNG vira JPEG)')).toBeInTheDocument()
    expect(await screen.findByAltText('Mídia 1')).toHaveAttribute('src', 'https://thumb/c/k/m1.jpg')
  })

  it('regra do reel', () => {
    render(<MediaSection {...props} format="reel" api={fakeApi().api} prepare={ready} />)
    expect(screen.getByText('Reel: 1 vídeo mp4 ou mov até 50 MB, 3 s a 15 min; capa JPEG opcional')).toBeInTheDocument()
  })

  it('upload chama create, upload e complete nessa ordem', async () => {
    const { api, order } = fakeApi()
    render(<MediaSection {...props} api={api} prepare={ready} />)
    await userEvent.upload(screen.getByLabelText('Arquivos de mídia'), jpg())
    await waitFor(() => expect(order).toEqual(['create', 'upload', 'complete']))
    expect(api.create).toHaveBeenCalledWith('k', { kind: 'image', mime: 'image/jpeg', bytes: 1, width: 10, height: 10 })
    expect(await screen.findAllByTestId('media-item')).toHaveLength(1)
  })

  it('erro do complete aparece no arquivo', async () => {
    const { api } = fakeApi([], {
      complete: vi.fn(async () => {
        throw new ApiError(400, 'invalid_body', 'o arquivo enviado não bate com o declarado (tamanho ou tipo); envie de novo')
      }),
    })
    render(<MediaSection {...props} api={api} prepare={ready} />)
    await userEvent.upload(screen.getByLabelText('Arquivos de mídia'), jpg())
    expect(await screen.findByRole('alert')).toHaveTextContent('O arquivo enviado não bate com o declarado')
  })

  it('Review Focus 5: PUT falhou → apaga a linha pending e avisa', async () => {
    const { api, order } = fakeApi([], {
      upload: vi.fn(async () => {
        throw new Error('rede')
      }),
    })
    render(<MediaSection {...props} api={api} prepare={ready} />)
    await userEvent.upload(screen.getByLabelText('Arquivos de mídia'), jpg())
    expect(await screen.findByRole('alert')).toHaveTextContent('O envio falhou; tente de novo')
    expect(api.remove).toHaveBeenCalledWith('k', 'new')
    expect(order).not.toContain('complete')
  })

  it('prepare com erro não chama a api', async () => {
    const { api } = fakeApi()
    render(<MediaSection {...props} api={api} prepare={async () => ({ error: 'Não deu para converter esta imagem para JPEG' })} />)
    await userEvent.upload(screen.getByLabelText('Arquivos de mídia'), jpg())
    expect(await screen.findByRole('alert')).toHaveTextContent('Não deu para converter')
    expect(api.create).not.toHaveBeenCalled()
  })

  it('setas reordenam', async () => {
    const { api } = fakeApi([item(), item({ id: 'm2', position: 1, path: 'c/k/m2.jpg' })])
    render(<MediaSection {...props} api={api} prepare={ready} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Descer mídia 1' }))
    expect(api.reorder).toHaveBeenCalledWith('k', ['m2', 'm1'])
  })

  it('travada em publishing/published', async () => {
    const { api } = fakeApi([item()])
    render(<MediaSection {...props} locked api={api} prepare={ready} />)
    await screen.findByAltText('Mídia 1')
    expect(screen.queryByLabelText('Arquivos de mídia')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Apagar mídia 1' })).not.toBeInTheDocument()
    expect(screen.getByText('A mídia não muda depois que a publicação começa.')).toBeInTheDocument()
  })

  it('texto do LinkedIn não mostra a seção', () => {
    render(<MediaSection {...props} platform="linkedin" format="text" api={fakeApi().api} prepare={ready} />)
    expect(screen.queryByRole('region', { name: 'Mídia' })).not.toBeInTheDocument()
  })
})
