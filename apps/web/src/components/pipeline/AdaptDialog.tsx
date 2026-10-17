'use client'

import { useState } from 'react'
import { Alert, Button, ModalClose, Modal, Segmented } from '@/components/ui'
import type { ApiError } from '@/lib/api'
import { CARD_FORMATS, LABELS, type CardFormat, type PlatformName } from '@/lib/labels'
import { PLATFORMS } from '@/lib/platform'
import { useAdaptCard, type ApiCard } from '@/lib/queries/pipeline'

/** "Adaptar para outra rede": escolhe a rede (a outra) e o formato dela e cria o card irmão. */
export function AdaptDialog({
  card,
  open,
  onOpenChange,
  onAdapted,
}: {
  card: { id: string; platform: PlatformName }
  open: boolean
  onOpenChange: (open: boolean) => void
  onAdapted: (card: ApiCard) => void
}) {
  const adapt = useAdaptCard()
  const others = PLATFORMS.filter((p) => p !== card.platform)
  const [platform, setPlatform] = useState<PlatformName>(others[0]!)
  const [format, setFormat] = useState<CardFormat>(CARD_FORMATS[platform][0]!)
  const [error, setError] = useState<ApiError | null>(null)

  function changePlatform(next: PlatformName) {
    setPlatform(next)
    setFormat(CARD_FORMATS[next][0]!)
  }

  function submit() {
    setError(null)
    adapt.mutate(
      { id: card.id, platform, format },
      {
        onSuccess: (created) => {
          onOpenChange(false)
          onAdapted(created)
        },
        onError: setError,
      },
    )
  }

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Adaptar para outra rede"
      description="Cria um card irmão em Ideia, com o título e as notas deste."
      footer={
        <>
          <ModalClose asChild>
            <Button variant="outline">Cancelar</Button>
          </ModalClose>
          <Button loading={adapt.isPending} onClick={submit}>
            Adaptar
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <span className="text-body font-medium text-text-primary">Rede</span>
          <Segmented
            label="Rede"
            value={platform}
            onValueChange={changePlatform}
            options={others.map((p) => ({ value: p, label: LABELS.platform[p] }))}
          />
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-body font-medium text-text-primary">Formato</span>
          <Segmented
            label="Formato"
            value={format}
            onValueChange={setFormat}
            options={CARD_FORMATS[platform].map((f) => ({ value: f, label: LABELS.cardFormat[f] }))}
          />
        </div>
        {error && <Alert tone="error" title={error.message} />}
      </div>
    </Modal>
  )
}
