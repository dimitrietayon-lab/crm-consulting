import { redirect } from 'next/navigation'

// Die Planungs-/Kapazitätsseite wurde entfernt.
export default function SprintCapacityPage() {
  redirect('/akquise')
}
