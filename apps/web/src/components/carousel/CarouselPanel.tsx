'use client'

import { useState } from 'react'
import { Button, Input, Modal, Textarea } from '@/components/ui'
import { cn } from '@/lib/cn'
import type { TemplateRow } from '@/lib/queries/carousel-editor'

/** Aba "Carrossel": CTA, legenda, template do card e "Salvar visual como template". */
export function CarouselPanel({
  cta,
  caption,
  templates,
  templateId,
  locked,
  onCta,
  onCaption,
  onTemplate,
  onSaveAs,
}: {
  cta: string
  caption: string
  templates: TemplateRow[]
  templateId: string | undefined
  locked: boolean
  onCta: (v: string) => void
  onCaption: (v: string) => void
  onTemplate: (id: string) => void
  onSaveAs: (name: string) => Promise<void>
}) {
  const [saving, setSaving] = useState(false)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <div className="flex flex-col gap-5">
      <Input label="CTA" value={cta} disabled={locked} onChange={(e) => onCta(e.target.value)} helper="Entra no último slide." />
      <Textarea label="Legenda" value={caption} rows={4} disabled={locked} onChange={(e) => onCaption(e.target.value)} />
      <fieldset className="flex flex-col gap-2" disabled={locked}>
        <legend className="mb-1 text-sm font-medium text-text-primary">Template</legend>
        {templates.map((t) => (
          <label
            key={t.id}
            className={cn('flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm', t.id === templateId ? 'border-brand' : 'border-border')}
          >
            <input type="radio" name="template" checked={t.id === templateId} onChange={() => onTemplate(t.id)} />
            <span className="text-text-primary">{t.name}</span>
            {t.system && <span className="text-caption text-text-tertiary">do sistema</span>}
            {t.is_default && <span className="text-caption text-text-tertiary">padrão</span>}
          </label>
        ))}
      </fieldset>
      <Button variant="secondary" size="sm" disabled={locked} onClick={() => setSaving(true)}>
        Salvar visual como template
      </Button>
      <Modal
        open={saving}
        onOpenChange={setSaving}
        title="Salvar como template"
        description="Copia o visual atual num template seu, para usar em outros carrosséis."
        footer={
          <Button
            loading={busy}
            disabled={!name.trim()}
            onClick={async () => {
              setBusy(true)
              try {
                await onSaveAs(name.trim())
                setSaving(false)
                setName('')
              } finally {
                setBusy(false)
              }
            }}
          >
            Salvar
          </Button>
        }
      >
        <Input label="Nome do template" value={name} onChange={(e) => setName(e.target.value)} />
      </Modal>
    </div>
  )
}
