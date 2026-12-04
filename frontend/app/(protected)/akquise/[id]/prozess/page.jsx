'use client'

import { useParams } from 'next/navigation'
import WorkflowProcess from '@/components/acquisition/WorkflowProcess'

// Geführter 7-Stufen-Akquise-Workflow (Ein-Seiten-Ansicht).
export default function AcquisitionProcessPage() {
  const { id } = useParams()
  return <WorkflowProcess targetId={id} />
}
