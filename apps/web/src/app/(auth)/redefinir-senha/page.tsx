import type { Metadata } from 'next'
import { ResetForm } from '@/components/auth/ResetForm'

export const metadata: Metadata = { title: 'Redefinir senha · artify' }

export default function ResetPage() {
  return <ResetForm />
}
