'use client'

import { RefreshCw, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button, Checkbox, ConfirmDialog, useToast } from '@/components/ui'
import { formatCompact } from '@/lib/format'
import { useDeletePosts, useReanalyzePosts } from '@/lib/queries/posts'

const posts = (n: number) => (n === 1 ? '1 post' : `${formatCompact(n)} posts`)

/**
 * Barra da seleção múltipla (mapa §4.1): apagar (com confirmação e a contagem) e reanalisar.
 * Some sem seleção.
 */
export function BulkActions({
  selected,
  total,
  allLoadedSelected,
  onSelectAll,
  onClear,
}: {
  selected: string[]
  /** Total que casa com os filtros (o "de 128 posts"). */
  total: number | null
  allLoadedSelected: boolean
  onSelectAll: () => void
  onClear: () => void
}) {
  const { toast } = useToast()
  const del = useDeletePosts()
  const reanalyze = useReanalyzePosts()
  const [confirming, setConfirming] = useState(false)
  const count = selected.length
  if (count === 0) return null

  async function confirmDelete() {
    try {
      const { deleted } = await del.mutateAsync({ postIds: selected })
      setConfirming(false)
      onClear()
      toast({ title: deleted === 1 ? 'Post apagado' : `${formatCompact(deleted)} posts apagados`, tone: 'success' })
    } catch {
      setConfirming(false)
      toast({ title: 'Não deu para apagar agora', description: 'Tente de novo em instantes.', tone: 'error' })
    }
  }

  async function runReanalyze() {
    try {
      await reanalyze.mutateAsync({ postIds: selected })
      onClear()
      toast({ title: count === 1 ? 'Reanálise iniciada' : `Reanálise de ${posts(count)} iniciada`, tone: 'success' })
    } catch {
      toast({ title: 'Não deu para reanalisar agora', description: 'Tente de novo em instantes.', tone: 'error' })
    }
  }

  return (
    <div
      role="region"
      aria-label="Seleção"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-brand-lime/20 bg-brand-lime/4 px-4 py-2"
    >
      <Checkbox checked="indeterminate" onCheckedChange={onClear} aria-label="Limpar seleção" />
      <span className="text-body font-medium text-text-primary">
        {count === 1 ? '1 selecionado' : `${formatCompact(count)} selecionados`}
      </span>
      {total !== null && (
        <span className="text-sm text-text-tertiary">
          de {posts(total)}
          {!allLoadedSelected && (
            <>
              {' · '}
              <button
                type="button"
                onClick={onSelectAll}
                className="cursor-pointer rounded-xs underline-offset-2 outline-none hover:text-text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring"
              >
                selecionar todos
              </button>
            </>
          )}
        </span>
      )}
      <div className="ml-auto flex items-center gap-2">
        <Button variant="ghost" size="sm" onClick={onClear}>
          Limpar seleção
        </Button>
        <Button variant="outline" size="sm" icon={RefreshCw} loading={reanalyze.isPending} onClick={() => void runReanalyze()}>
          Reanalisar
        </Button>
        <Button variant="destructive" size="sm" icon={Trash2} onClick={() => setConfirming(true)}>
          Apagar
        </Button>
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={count === 1 ? 'Apagar 1 post?' : `Apagar ${posts(count)}?`}
        description={`${count === 1 ? 'O post selecionado será apagado' : `Os ${posts(count)} selecionados serão apagados`}, junto com as análises e métricas. Cards da pipeline que usam esses posts como fonte perdem o link. Não é possível desfazer.`}
        confirmLabel={count === 1 ? 'Apagar post' : `Apagar ${posts(count)}`}
        confirmIcon={Trash2}
        destructive
        loading={del.isPending}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  )
}
