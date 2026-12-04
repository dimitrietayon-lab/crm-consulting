import { redirect } from 'next/navigation'

// Veraltete Einzel-Schritt-Seite: leitet auf den geführten Workflow um.
export default function AkquiseStepPage({ params }) {
  const id = params?.id
  if (!id) return null
  redirect(`/akquise/${id}/prozess`)
}
