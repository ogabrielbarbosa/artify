'use client'

import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Pencil, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Badge, Button, ConfirmDialog, Skeleton, useToast } from '@/components/ui'
import { carouselEditorApi, type CarouselEditorApi, type TemplateRow } from '@/lib/queries/carousel-editor'
import { useWorkspace } from '@/lib/workspace'
import { ACCENTS, BACKGROUNDS, FONTS } from '@repo/render/hash'

const look = (t: TemplateRow) =>
  `${t.base === 'tweet' ? 'Tweet' : 'Clássico'} · fundo ${BACKGROUNDS[t.style.background].label.toLowerCase()} · ${ACCENTS[t.style.accent].label.toLowerCase()} · ${FONTS[t.style.font].label}`

/** Templates (H): Clássico e Tweet do sistema (duplicar) e os da company (editar, padrão, apagar). */
export function TemplateList({ api = carouselEditorApi }: { api?: CarouselEditorApi }) {
  const { companyId } = useWorkspace()
  const router = useRouter()
  const qc = useQueryClient()
  const { toast } = useToast()
  const key = ['carousel-templates', companyId]
  const list = useQuery({ queryKey: key, queryFn: () => api.loadTemplates(companyId) })
  const [removing, setRemoving] = useState<TemplateRow | null>(null)
  const count = useQuery({
    queryKey: ['carousel-template-cards', companyId, removing?.id],
    queryFn: () => api.countTemplateCards(companyId, removing!.id),
    enabled: Boolean(removing),
  })

  async function duplicate(t: TemplateRow) {
    try {
      const { template } = await api.createTemplate(companyId, { name: `${t.name} (cópia)`, fromTemplateId: t.id })
      await qc.invalidateQueries({ queryKey: key })
      router.push(`/carrosseis/templates/${template.id}`)
    } catch {
      toast({ title: 'Não deu para duplicar', description: 'Já existe um template com esse nome?', tone: 'error' })
    }
  }

  if (list.isPending) return <Skeleton className="mx-4 mt-5 h-48 md:mx-8" />
  const n = count.data ?? 0
  return (
    <div className="flex flex-col gap-3 px-4 pt-5 pb-12 md:px-8">
      <p className="text-sm text-text-secondary">
        O template é o visual fixo dos slides: a base, o fundo, o destaque, a fonte e o que aparece em cada slide. O texto muda; o visual, não.
      </p>
      <ul className="flex flex-col gap-2">
        {(list.data ?? []).map((t) => (
          <li key={t.id} aria-label={t.name} className="flex flex-wrap items-center gap-3 rounded-md border border-border bg-surface p-3">
            <span className="size-8 shrink-0 rounded-sm border border-border-strong" style={{ background: BACKGROUNDS[t.style.background].hex }}>
              <span className="m-2 block size-4 rounded-full" style={{ background: ACCENTS[t.style.accent].hex }} />
            </span>
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium text-text-primary">{t.name}</span>
              <span className="text-caption text-text-tertiary">{look(t)}</span>
            </div>
            {t.is_default && <Badge tone="brand">Padrão</Badge>}
            {t.system && <Badge>Do sistema</Badge>}
            <Button size="sm" variant="ghost" icon={Copy} onClick={() => void duplicate(t)}>
              {t.system ? 'Duplicar para editar' : 'Duplicar'}
            </Button>
            {!t.system && (
              <>
                <Button size="sm" variant="ghost" icon={Pencil} asChild>
                  <Link href={`/carrosseis/templates/${t.id}`}>Editar</Link>
                </Button>
                <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setRemoving(t)}>
                  Apagar
                </Button>
              </>
            )}
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Apagar ${removing?.name ?? ''}?`}
        description={
          count.isPending
            ? 'Conferindo os carrosséis que usam este template…'
            : n === 0
              ? 'Nenhum carrossel usa este template.'
              : `${n} ${n === 1 ? 'carrossel usa' : 'carrosséis usam'} este template e passam para o padrão.`
        }
        confirmLabel="Apagar template"
        destructive
        onConfirm={async () => {
          const t = removing
          setRemoving(null)
          if (!t) return
          try {
            await api.deleteTemplate(companyId, t.id)
            await qc.invalidateQueries({ queryKey: key })
          } catch {
            toast({ title: 'Não deu para apagar', tone: 'error' })
          }
        }}
      />
    </div>
  )
}
