import { computed, shallowReactive, watch, type ComputedRef } from 'vue'

import { fetchActivityDetail, type ActivityDetail } from '@/api/activities'
import { allRuns, currentVdot } from '@/domain/app-data'
import { analyse } from '@/domain/analysis'
import { paceTargetFor, plannedStepsFor } from '@/domain/planned-steps'
import { newRecords, runResult, type RunResult } from '@/domain/run-result'
import { secondsOf } from '@/domain/sessions'
import { sportOf } from '@/domain/sport'
import { track } from '@/domain/storage'
import type { Run } from '@/domain/types'
import { formatDuration } from '@/domain/workout'

/** Per-second data that was already fetched, by activity; null while it is on its way. */
const details = shallowReactive(new Map<string, ActivityDetail | null>())

async function load(id: string): Promise<void> {
  if (details.has(id)) return
  details.set(id, null)
  try {
    details.set(id, await fetchActivityDetail(id))
  } catch {
    // Offline or not there yet: the totals are shown, and the next visit tries again.
    details.delete(id)
  }
}

/** How this run went. Without per-second data only what the totals say; null for another sport. */
export function useRunResult(run: () => Run | null): ComputedRef<RunResult | null> {
  // A new version of the activity can be the one that got its details.
  watch(() => [run()?.activity?.id, run()?.activity?.updatedAt] as const, ([id], before) => {
    if (!id) return
    if (before?.[0] === id && !details.get(id)?.streams) details.delete(id)
    void load(id)
  }, { immediate: true })

  return computed(() => {
    track()
    const current = run()
    if (!current || sportOf(current) !== 'run') return null
    const detail = details.get(current.activity?.id ?? '')
    const streams = detail?.streams ?? null
    const plan = plannedStepsFor(current)
    const vdot = currentVdot()
    const analysis = streams && streams.t.length > 1
      ? analyse({ steps: plan?.steps ?? [], streams, laps: detail?.activity?.laps, stepLog: plan?.stepLog, activityStart: current.activity?.startedAt, targetFor: (step) => paceTargetFor(step, vdot) })
      : null
    const result = runResult({ analysis, streams, elapsed: secondsOf(current), planned: current.planned ?? 0 })
    const best = newRecords(current, allRuns()).map((record) => `${record.label} in ${formatDuration(record.time)} (was ${formatDuration(record.before)})`)
    return { ...result, notes: [...(best.length > 0 ? [`Sneller dan ooit: ${best.join(', ')}.`] : []), ...result.notes] }
  })
}
