'use client'

import { Trash2 } from 'lucide-react'
import { ConfirmDialog, useToast } from '@/components/ui'
import { formatCompact } from '@/lib/format'
import { useDeletePosts } from '@/lib/queries/posts'

export const postsLabel = (n: number) => (n === 1 ? '1 post' : `${formatCompact(n)} posts`)

/** Confirmação de apagar posts (barra de seleção e menu ⋯ do card), com a contagem e o toast. */
export function DeletePostsDialog({
  postIds,
  open,
  onOpenChange,
  onDeleted,
}: {
  postIds: string[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onDeleted?: () => void
}) {
  const { toast } = useToast()
  const del = useDeletePosts()
  const count = postIds.length

  async function confirmDelete() {
    try {
      const { deleted } = await del.mutateAsync({ postIds })
      onOpenChange(false)
      onDeleted?.()
      toast({ title: deleted === 1 ? 'Post apagado' : `${formatCompact(deleted)} posts apagados`, tone: 'success' })
    } catch {
      onOpenChange(false)
      toast({ title: 'Não deu para apagar agora', description: 'Tente de novo em instantes.', tone: 'error' })
    }
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={count === 1 ? 'Apagar 1 post?' : `Apagar ${postsLabel(count)}?`}
      description={`${count === 1 ? 'O post selecionado será apagado' : `Os ${postsLabel(count)} selecionados serão apagados`}, junto com as análises e métricas. Cards da pipeline que usam esses posts como fonte perdem o link. Não é possível desfazer.`}
      confirmLabel={count === 1 ? 'Apagar post' : `Apagar ${postsLabel(count)}`}
      confirmIcon={Trash2}
      destructive
      loading={del.isPending}
      onConfirm={() => void confirmDelete()}
    />
  )
}
