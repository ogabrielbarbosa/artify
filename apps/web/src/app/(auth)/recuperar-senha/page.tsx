import type { Metadata } from 'next'
import { RecoverForm } from '@/components/auth/RecoverForm'

export const metadata: Metadata = { title: 'Recuperar senha · artify' }

export default function RecoverPage() {
  return <RecoverForm />
}
