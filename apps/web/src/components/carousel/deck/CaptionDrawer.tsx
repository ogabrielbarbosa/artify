'use client'

import { Drawer, Textarea } from '@/components/ui'

const CAPTION_MAX = 2200

/** Legenda e CTA do carrossel (gaveta). Salvos pelo editor com debounce. */
export function CaptionDrawer({
  open,
  onOpenChange,
  caption,
  cta,
  locked,
  onCaption,
  onCta,
}: {
  open: boolean
  onOpenChange(o: boolean): void
  caption: string
  cta: string
  locked: boolean
  onCaption(v: string): void
  onCta(v: string): void
}) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange} title="Legenda">
      <div className="flex flex-col gap-5">
        <Textarea
          label="Legenda"
          helper={`${[...caption].length}/${CAPTION_MAX} · uma linha forte, o CTA repetido e até 3 hashtags`}
          value={caption}
          rows={8}
          readOnly={locked}
          onChange={(e) => onCaption(e.target.value)}
        />
        <Textarea
          label="CTA do último slide"
          helper="Uma pergunta e “Comenta **PALAVRA**”. O trecho entre ** sai na cor de destaque."
          value={cta}
          rows={3}
          readOnly={locked}
          onChange={(e) => onCta(e.target.value)}
        />
      </div>
    </Drawer>
  )
}
