import type { Metadata } from 'next'
import { ResetForm } from '@/components/auth/ResetForm'

export const metadata: Metadata = { title: 'Redefinir senha · autor.ai' }

export default function ResetPage() {
  return <ResetForm />
}
