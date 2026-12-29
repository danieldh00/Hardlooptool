import { describe, expect, it } from 'vitest'

import { ROUTES } from '@/journey/routes'

import { journeyProgress, trips, weeklyPace } from '../journey'
import type { Activity, HistoryRecord } from '../types'

const at = (day: string, time = '10:00'): number => Date.parse(`${day}T${time}:00+01:00`)
const activity = (id: string, day: string, km: number, sport = 'Run'): Activity => ({ id, updatedAt: 1, name: id, sport, startedAt: at(day), distance: km * 1000, movingTime: 1, elapsedTime: 1 })
const record = (id: string, day: string, over: Partial<HistoryRecord> = {}): HistoryRecord => ({ id, updatedAt: 1, trainingId: null, name: id, startedAt: at(day), elapsed: 1, planned: 1, completed: true, ...over })

describe('trips', () => {
  it('counts a training and its Strava activity once and keeps to the chosen sports', () => {
    const activities = [activity('b', '2026-03-02', 8), activity('a', '2026-03-01', 5, 'Walk'), activity('c', '2026-03-03', 40, 'Ride'), activity('d', '2026-03-05', 8)]
    const history = [
      record('same-time', '2026-03-02', { distance: 7900 }),
      record('linked', '2026-03-05', { startedAt: at('2026-03-05', '18:00'), distance: 8000, activityId: 'd' }),
      record('by-hand', '2026-03-06', { distance: 3000, sport: 'walk' }),
      record('no-distance', '2026-03-07'),
      record('gone', '2026-03-08', { distance: 9000, deleted: true }),
    ]
    expect(trips(history, activities, ['walk', 'run'])).toEqual([
      { day: '2026-03-01', km: 5 },
      { day: '2026-03-02', km: 7.9 },
      { day: '2026-03-05', km: 8 },
      { day: '2026-03-06', km: 3 },
    ])
  })
})

describe('journeyProgress', () => {
  const all = [
    { day: '2025-12-31', km: 50 },
    { day: '2026-01-05', km: 10 },
    { day: '2026-01-12', km: 20 },
  ]
  const goal = { route: 'x', sports: ['run' as const], start: '2026-01-01' }

  it('starts counting on the start day and expects an arrival at the current pace', () => {
    const progress = journeyProgress(all, goal, 90, '2026-01-14')
    expect(progress).toMatchObject({ km: 30, before: 10, finished: false, last: { day: '2026-01-12' } })
    expect(progress.perWeek).toBeCloseTo(15)
    expect(progress.arrival).toBe('2026-02-11')
  })

  it('knows the day of arrival, and does not guess without kilometres', () => {
    expect(journeyProgress(all, goal, 25, '2026-01-14')).toMatchObject({ finished: true, arrival: '2026-01-12' })
    expect(journeyProgress([], goal, 25, '2026-01-14')).toMatchObject({ km: 0, before: 0, last: null, arrival: null, finished: false })
  })

  it('measures the pace over eight weeks at most', () => {
    expect(weeklyPace([{ day: '2025-01-01', km: 500 }, { day: '2026-01-10', km: 16 }], '2026-01-14')).toBeCloseTo(2)
  })
})

describe('routes', () => {
  it('have an id the server accepts, a length and a line on the globe', () => {
    expect(new Set(ROUTES.map((route) => route.id)).size).toBe(ROUTES.length)
    for (const route of ROUTES) {
      expect(route.id).toMatch(/^[a-z0-9-]{1,40}$/)
      expect(route.km).toBeGreaterThan(0)
      expect(route.globe.length).toBeGreaterThan(10)
      for (const [f] of route.places) expect(f >= 0 && f <= 1).toBe(true)
    }
  })
})
