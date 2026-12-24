import { describe, expect, it } from 'vitest'

import { sportProgress } from '../sport-progress'
import type { Run } from '../types'

const workout = (day: string, sport: string, distance: number | null, elapsed: number, elevation?: number): Run =>
  ({ id: day, name: day, sport, startedAt: new Date(`${day}T10:00:00`).getTime(), distance, elapsed, activity: elevation === undefined ? undefined : { elevation } }) as unknown as Run

const list = [
  workout('2025-03-01', 'ride', 20_000, 3600),
  workout('2025-12-30', 'ride', 90_000, 12_000),
  workout('2026-11-02', 'ride', 40_000, 6000, 320),
  workout('2026-12-01', 'ride', 2_000, 200, 20),
  workout('2026-12-02', 'run', 10_000, 3000),
  workout('2026-12-03', 'strength', null, 1800),
]

describe('sportProgress', () => {
  it('counts months, and this year against the same days of last year', () => {
    const { months, year, before } = sportProgress(list, 'ride', '2026-12-24', 3)
    expect(months.map((month) => [month.month, month.km, month.count])).toEqual([['2026-10', 0, 0], ['2026-11', 40, 1], ['2026-12', 2, 1]])
    expect(months[0]?.speed).toBeNull()
    expect(year).toMatchObject({ km: 42, count: 2 })
    expect(before).toMatchObject({ km: 20, count: 1 })
  })

  it('does not call a short trip the fastest', () => {
    const bests = Object.fromEntries(sportProgress(list, 'ride', '2026-12-24').bests.map((best) => [best.kind, best.workout.id]))
    expect(bests).toEqual({ far: '2025-12-30', fast: '2025-12-30', long: '2025-12-30', high: '2026-11-02' })
  })

  it('knows only time for strength', () => {
    const { bests, before } = sportProgress(list, 'strength', '2026-12-24')
    expect(bests.map((best) => [best.kind, best.value])).toEqual([['long', 1800]])
    expect(before).toBeNull()
  })
})
