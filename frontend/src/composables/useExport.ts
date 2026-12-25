import { fetchActivityDetail } from '@/api/activities'
import { isOnline, showToast, syncNow } from '@/composables/useAppState'
import type { ExportInput } from '@/domain/export/sheets'
import { dayOf, isRunActivity } from '@/domain/stats'
import { Store } from '@/domain/storage'
import { session } from '@/session'

/** Per-second data (only used for runs) is fetched for the most recent ones, to keep the export quick. */
const MAX_DETAILED_ACTIVITIES = 25

async function loadStreams(activities: ExportInput['activities']): Promise<NonNullable<ExportInput['streams']>> {
  const streams: NonNullable<ExportInput['streams']> = new Map()
  const recent = activities
    .filter((a) => a.detail === 'ok' && isRunActivity(a))
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, MAX_DETAILED_ACTIVITIES)
  await Promise.all(
    recent.map(async (activity) => {
      try {
        const detail = await fetchActivityDetail(activity.id)
        if (detail.streams) streams.set(activity.id, { streams: detail.streams, laps: detail.activity?.laps ?? null })
      } catch {
        // A missing detail only leaves that run out of the sheet "Intervallen".
      }
    }),
  )
  return streams
}

/** Builds the Excel file in the browser from the local data (synced first) and downloads it. */
export async function exportExcel(): Promise<void> {
  if (!session.user) {
    showToast('Log eerst in om te exporteren')
    return
  }
  if (isOnline()) await syncNow()
  const activities = Store.activities.all()
  const streams = isOnline() ? await loadStreams(activities) : new Map()
  // Loaded on demand: the export code is not needed to start the app (bundle budget, docs/PRESTATIE.md).
  const [{ buildExportSheets, DEFAULT_TIME_ZONE }, { writeXlsx }] = await Promise.all([import('@/domain/export/sheets'), import('@/domain/export/xlsx')])
  const blob = await writeXlsx(
    buildExportSheets({
      trainings: Store.trainings.all(),
      history: Store.history.all(),
      activities,
      profile: Store.profile.all()[0] ?? null,
      streams,
    }),
  )
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `trainingen-${dayOf(Date.now(), DEFAULT_TIME_ZONE)}.xlsx`
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 10_000)
}
