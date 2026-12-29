import { describe, expect, it } from 'vitest'

import { fitnessChange, formCurve, freshness, loadOf, muscleLoad } from '../condition'
import { sessions, type Session } from '../sessions'
import { addDays } from '../stats'
import type { Activity, HistoryRecord } from '../types'

const NOW = Date.parse('2026-06-10T12:00:00+02:00')
const HOUR = 3_600_000
const session = (over: Partial<Session> = {}): Session => ({ at: NOW - 2 * HOUR, day: '2026-06-10', sport: 'run', km: 5, minutes: 40, rpe: null, avgHr: null, ...over })

describe('sessions', () => {
  it('joins a training with its Strava activity: measured time, own rating', () => {
    const activity = { id: 'strava-1', updatedAt: 1, name: 'a', sport: 'Ride', startedAt: NOW, distance: 20_000, movingTime: 3000, elapsedTime: 3300, avgHr: 130 } satisfies Activity
    const record = { id: 'r', updatedAt: 1, trainingId: null, name: 'r', startedAt: NOW + 60_000, elapsed: 2900, planned: 1, completed: true, sport: 'ride' as const, rpe: 7 } satisfies HistoryRecord
    const own = { ...record, id: 's', startedAt: NOW - 5 * HOUR, sport: 'strength' as const, rpe: null }
    expect(sessions([record, own], [activity])).toMatchObject([
      { sport: 'strength', km: 0, rpe: null },
      { sport: 'ride', km: 20, minutes: 50, rpe: 7, avgHr: 130 },
    ])
  })

  it('takes a distance that was filled in by hand', () => {
    const activity = { id: 'garmin-1', updatedAt: 1, name: 'a', sport: 'Run', startedAt: NOW, distance: 4600, movingTime: 1500, elapsedTime: 1600 } satisfies Activity
    const record = { id: 'r', updatedAt: 1, trainingId: null, name: 'r', startedAt: NOW, elapsed: 1700, planned: 1, completed: true, distance: 5000 } satisfies HistoryRecord
    expect(sessions([record], [activity])).toMatchObject([{ km: 5, minutes: 25 }])
  })

  it('keeps the ride to the track apart from the run itself', () => {
    const ride = { id: 'strava-1', updatedAt: 1, name: 'a', sport: 'Ride', startedAt: NOW, distance: 4000, movingTime: 900, elapsedTime: 960 } satisfies Activity
    const run = { id: 'r', updatedAt: 1, trainingId: null, name: 'r', startedAt: NOW + 16 * 60_000, elapsed: 1800, planned: 1, completed: true, distance: 5000 } satisfies HistoryRecord
    expect(sessions([run], [ride])).toMatchObject([{ sport: 'ride', km: 4 }, { sport: 'run', km: 5, minutes: 30 }])
  })
})

describe('load', () => {
  it('uses the rating first, then the heart rate, then the sport', () => {
    const heart = { rest: 50, max: 190 }
    expect(loadOf(session({ rpe: 8, avgHr: 100 }), heart)).toBe(320)
    expect(loadOf(session({ avgHr: 176 }), heart)).toBeGreaterThan(loadOf(session({ avgHr: 120 }), heart))
    expect(loadOf(session())).toBe(200)
  })

  it('puts a run in the calves and a swim in the shoulders, and fades with time', () => {
    const run = muscleLoad([session()], NOW)
    expect(run.calves).toBeGreaterThan(run.shoulders)
    const swim = muscleLoad([session({ sport: 'swim' })], NOW)
    expect(swim.shoulders).toBeGreaterThan(swim.calves)
    expect(muscleLoad([session({ at: NOW - 60 * HOUR })], NOW).calves).toBeLessThan(run.calves / 2)
    expect(muscleLoad([], NOW)).toEqual({ shoulders: 0, core: 0, thighs: 0, calves: 0 })
  })
})

describe('form', () => {
  const steady = Array.from({ length: 60 }, (_, i) => session({ day: addDays('2026-06-10', -2 * i - 3) }))

  it('is fresh after rest and tired after a heavy week', () => {
    const rested = freshness(formCurve(steady, '2026-06-10'))
    const heavy = freshness(formCurve([...steady, ...[0, 1, 2, 3].map((i) => session({ day: addDays('2026-06-10', -i), minutes: 90, rpe: 8 }))], '2026-06-10'))
    expect(rested?.score).toBeGreaterThan(60)
    expect(heavy?.score).toBeLessThan(30)
    expect(heavy?.title).not.toBe(rested?.title)
  })

  it('calls the same training week after week stable, whatever the weekday', () => {
    const twice = Array.from({ length: 80 }, (_, week) => [0, 3].map((day) => session({ day: addDays('2026-06-08', -7 * week + day) }))).flat()
    for (let i = 0; i < 7; i += 1) {
      const today = addDays('2026-06-08', i)
      const past = twice.filter((item) => item.day <= today)
      expect(Math.abs(fitnessChange(formCurve(past, today)) ?? 99)).toBeLessThanOrEqual(4)
    }
    expect(fitnessChange(formCurve([session()], '2026-06-10'))).toBeNull()
  })

  it('gives no advice in the first three weeks', () => {
    const hard = session({ minutes: 60, rpe: 8 })
    expect(freshness(formCurve([hard], '2026-06-10'))).toBeNull()
    expect(freshness(formCurve([hard, session({ day: '2026-05-20' })], '2026-06-10'))).not.toBeNull()
  })

  it('counts a short night, and a long one a little', () => {
    const curve = formCurve(steady.map((item) => ({ ...item })), '2026-06-10')
    const usual = freshness(curve)?.score ?? 0
    expect(freshness(curve, null, { hours: 5, usual: 7.5 })?.score).toBe(usual - 10)
    expect(freshness(curve, null, { hours: 10, usual: 7.5 })?.score).toBeLessThanOrEqual(usual + 4)
  })

  it('lets a low heart rate variability lower the score, and stays silent without history', () => {
    const curve = formCurve(steady, '2026-06-10')
    expect(freshness(curve, { hrv: 50, usualHrv: 62 })?.score).toBeLessThan(freshness(curve)?.score ?? 0)
    expect(curve).toHaveLength(84)
    expect(freshness(formCurve([], '2026-06-10'))).toBeNull()
  })
})
