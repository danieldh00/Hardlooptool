import { isOnline, showToast, syncNow } from '@/composables/useAppState'
import { session } from '@/session'

/** Downloads the Excel export; first syncs so the server has everything. */
export async function exportExcel(): Promise<void> {
  if (!session.user) {
    showToast('Log eerst in om te exporteren')
    return
  }
  if (!isOnline()) {
    showToast('Geen verbinding met de server')
    return
  }
  await syncNow()
  if (!isOnline()) {
    showToast('Synchroniseren mislukt, probeer het opnieuw')
    return
  }
  location.href = '/api/export.xlsx'
}
