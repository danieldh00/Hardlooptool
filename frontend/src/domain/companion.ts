import type { HistoryRecord } from './types'

/**
 * The second runner of a duo training: the same training once more, so it never counts and never takes the Strava activity.
 * A file of its own, because the start of the app uses this and should not load all statistics for it.
 */
export const isCompanion = (run: Pick<HistoryRecord, 'duo'>): boolean => run.duo === 'steady'
