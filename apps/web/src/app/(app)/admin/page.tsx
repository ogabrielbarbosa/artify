'use client'

import { Shield } from 'lucide-react'
import { notFound } from 'next/navigation'
import { AdminView } from '@/components/admin/AdminView'
import { PageHeader } from '@/components/shell/PageHeader'
import { Badge } from '@/components/ui'
import { useWorkspace } from '@/lib/workspace'

/** Admin (mapa §9): só superadmin; os demais recebem 404. */
export default function AdminPage() {
  const { isPlatformAdmin } = useWorkspace()
  if (!isPlatformAdmin) notFound()
  return (
    <>
      <PageHeader
        title="Admin"
        actions={
          <Badge tone="warning" dot={false} className="gap-1.5">
            <Shield aria-hidden className="size-3" />
            Superadmin
          </Badge>
        }
      />
      <AdminView />
    </>
  )
}
