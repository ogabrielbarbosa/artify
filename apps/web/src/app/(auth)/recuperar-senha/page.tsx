import type { Metadata } from 'next'
import { RecoverForm } from '@/components/auth/RecoverForm'

export const metadata: Metadata = { title: 'Recuperar senha · autor.ai' }

export default function RecoverPage() {
  return <RecoverForm />
}
