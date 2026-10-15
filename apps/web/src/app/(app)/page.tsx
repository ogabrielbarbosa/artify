'use client'

import { useState } from 'react'
import { PageHeader } from '@/components/shell/PageHeader'
import { PeriodSelect } from '@/components/shell/PeriodSelect'
import { DEFAULT_PERIOD, type PeriodValue } from '@/lib/period'

// Placeholder até o Dashboard (Task 12).
export default function DashboardPage() {
  const [period, setPeriod] = useState<PeriodValue>(DEFAULT_PERIOD)
  return <PageHeader title="Dashboard" actions={<PeriodSelect value={period} onChange={setPeriod} />} />
}
