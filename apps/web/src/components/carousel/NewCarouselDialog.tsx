'use client'

import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Button, Input, Modal, SearchInput, Segmented, useToast } from '@/components/ui'
import type { PlatformName } from '@/lib/labels'
import { LABELS } from '@/lib/labels'
import type { CarouselEditorApi } from '@/lib/queries/carousel-editor'

const PLATFORMS: { value: PlatformName; label: string }[] = [
  { value: 'instagram', label: 'Instagram' },
  { value: 'linkedin', label: 'LinkedIn' },
]

/** "Novo carrossel": card vazio de carrossel (Instagram) ou documento (LinkedIn), direto no editor. */
export function NewBlankDialog({ api, companyId, open, onOpenChange }: { api: CarouselEditorApi; companyId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter()
  const { toast } = useToast()
  const [platform, setPlatform] = useState<PlatformName>('instagram')
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  async function create() {
    setBusy(true)
    try {
      const { cardId } = await api.createBlank(companyId, { platform, title: title.trim() })
      router.push(`/carrosseis/${cardId}`)
    } catch {
      toast({ title: 'Não deu para criar o carrossel', description: 'Tente de novo em instantes.', tone: 'error' })
      setBusy(false)
    }
  }
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Novo carrossel"
      description="Cria o card na pipeline e abre o editor. No LinkedIn, vira um documento (PDF)."
      footer={
        <Button onClick={() => void create()} loading={busy} disabled={!title.trim()}>
          Criar e abrir
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <Segmented label="Rede" options={PLATFORMS} value={platform} onValueChange={setPlatform} />
        <Input label="Título" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Do que é o carrossel" />
      </div>
    </Modal>
  )
}

/** "A partir de um conteúdo": escolhe um card pronto (qualquer formato) e cria o carrossel ligado a ele. */
export function FromContentDialog({ api, companyId, open, onOpenChange }: { api: CarouselEditorApi; companyId: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter()
  const { toast } = useToast()
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const sources = useQuery({ queryKey: ['carousel-sources', companyId, query], queryFn: () => api.searchSources(companyId, query), enabled: open })
  async function pick(id: string) {
    setBusy(id)
    try {
      const { cardId } = await api.createFrom(companyId, id)
      router.push(`/carrosseis/${cardId}?origem=1`)
    } catch {
      toast({ title: 'Não deu para criar o carrossel', description: 'Tente de novo em instantes.', tone: 'error' })
      setBusy(null)
    }
  }
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Carrossel a partir de um conteúdo"
      description="Escolha um conteúdo pronto da pipeline. O carrossel nasce ligado a ele, com a mesma pesquisa; os slides o seu assistente escreve."
    >
      <div className="flex flex-col gap-3">
        <SearchInput placeholder="Buscar pelo título" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Buscar conteúdo" />
        <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto">
          {(sources.data ?? []).map((s) => (
            <li key={s.id}>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void pick(s.id)}
                className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-sm hover:bg-surface-hover disabled:opacity-60"
              >
                <span className="truncate text-text-primary">{s.title}</span>
                <span className="shrink-0 text-caption text-text-tertiary">
                  {LABELS.platform[s.platform]} · {LABELS.cardFormat[s.format as keyof typeof LABELS.cardFormat] ?? s.format}
                </span>
              </button>
            </li>
          ))}
          {sources.data?.length === 0 && <li className="px-3 py-2 text-sm text-text-tertiary">Nada encontrado.</li>}
        </ul>
      </div>
    </Modal>
  )
}
