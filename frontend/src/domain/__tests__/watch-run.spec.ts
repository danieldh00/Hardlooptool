import { beforeEach, describe, expect, it } from 'vitest'

import { removeRun } from '../app-data'
import { suggestLink } from '../stats'
import { Store } from '../storage'
import type { HistoryRecord } from '../types'
import { PROGRAMS } from '../workout'

const at = Date.UTC(2026, 11, 29, 17)
const partner: HistoryRecord = { id: 'hers', updatedAt: 1, duo: 'steady', trainingId: 'preset-sp5k2-w1-t1', name: 'Week 1', startedAt: at, elapsed: 2055, planned: 2055, completed: true }
const suggest = (startedAt: number) => suggestLink({ day: '2026-12-29', startedAt, history: [partner], programs: PROGRAMS, activeProgram: 'souplesse5k' })

describe('a run that only the watch recorded', () => {
  it('is the training of the second runner when both started together', () => {
    expect(suggest(at + 60_000)).toEqual({ presetId: 'sp5k2-w1-t1' })
    expect(suggest(at + 3 * 3_600_000)).toEqual({ presetId: 'sp5k2-w1-t2' })
  })
})

describe('removing a run', () => {
  beforeEach(() => { localStorage.clear() })
  const activity = { id: 'garmin-1', updatedAt: 1, name: 'Loop', startedAt: at, distance: 5000, movingTime: 1800, elapsedTime: 1800 }
  const removed = (): string[] => Store.history.dirty().filter((record) => record.deleted).map((record) => record.id).sort()

  it('also keeps the server from linking the recording of the watch again', () => {
    removeRun({ ...partner, id: 'mine', activity })
    expect(removed()).toEqual(['auto-garmin-1', 'mine'])
  })

  it('leaves the rest alone without a watch', () => {
    removeRun({ ...partner, id: 'mine' })
    expect(removed()).toEqual(['mine'])
  })
})
