import { stepLogFromRun } from './analysis'
import * as Runner from './runner'
import { Store } from './storage'
import type { HistoryRecord } from './types'

/** Shorter runs are a mistake or a try-out and do not go into the history. */
const MIN_SECONDS = 30

export interface FinishedRun {
  elapsed: number
  planned: number
  /** Null when it was too short to keep, or when it could not be stored. */
  saved: HistoryRecord | null
  /** The storage of this device is full: the run stays in the running slot, so it can be finished later. */
  lost: boolean
}

/** Ends the run in progress: puts it in the history when it is long enough and frees the running slot. */
export function finishRun(run: Runner.RunState, completed: boolean): FinishedRun {
  const final = Runner.pause(run)
  // The lead-in ('Klaar voor de start') does not count as running time.
  const lead = run.steps[0]?.kind === 'ready' ? run.steps[0].duration : 0
  const elapsed = Math.max(0, Math.round(Runner.elapsedMs(final) / 1000 - lead))
  const planned = run.steps.filter((step) => step.kind !== 'ready').reduce((sum, step) => sum + step.duration, 0)
  const sets = Object.entries(run.sets ?? {}).sort(([a], [b]) => Number(a) - Number(b)).map(([, set]) => set)
  const record =
    elapsed >= MIN_SECONDS
      ? Store.history.put({ trainingId: run.trainingId, name: run.name, startedAt: run.startedAt, elapsed, planned, completed, stepLog: stepLogFromRun(final), ...(run.sport ? { sport: run.sport } : {}), ...(sets.length > 0 ? { sets } : {}), ...(run.duo ? { duo: run.duo } : {}) })
      : null
  const lost = record !== null && Store.history.get(record.id) === null
  Store.saveActiveRun(lost ? final : null)
  return { elapsed, planned, saved: lost ? null : record, lost }
}

/** Ends a run that another training replaces. It may have reached its end while the app was closed. */
export function finishReplacedRun(run: Runner.RunState): FinishedRun {
  return finishRun(run, Runner.position(run).step === null)
}
