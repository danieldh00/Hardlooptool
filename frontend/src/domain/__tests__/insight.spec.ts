import { describe, expect, it } from 'vitest'

import { formAhead, formState, goalProgress, logWeeks, nextPeriod, periodStart, runningTotals, weekLoad } from '../insight'
import type { LoggedSession } from '../sessions'
import type { TrainingGoal } from '../types'

const TODAY = '2026-12-23' // a Wednesday
function session(day: string, over: Partial<LoggedSession> = {}): LoggedSession {
  return { id: `s-${day}`, name: 'Loop', activityId: null, at: Date.parse(`${day}T10:00:00Z`), day, sport: 'run', km: 5, minutes: 30, climb: 20, rpe: null, avgHr: null, ...over }
}

describe('periods', () => {
  it('starts on Monday, the first and New Year, also across the end of a year', () => {
    expect(periodStart(TODAY, 'week')).toBe('2026-12-21')
    expect(periodStart(TODAY, 'month')).toBe('2026-12-01')
    expect(periodStart(TODAY, 'year')).toBe('2026-01-01')
    expect(nextPeriod('2026-12-01', 'month')).toBe('2027-01-01')
    expect(nextPeriod('2026-02-01', 'month')).toBe('2026-03-01')
    expect(nextPeriod('2024-01-01', 'year')).toBe('2025-01-01')
    expect(nextPeriod('2025-01-01', 'year')).toBe('2026-01-01')
  })
})

describe('training log', () => {
  it('has every week back to the first training, the empty ones too', () => {
    const weeks = logWeeks([session('2026-12-02'), session('2026-12-22'), session('2026-12-22', { id: 'b', km: 0, minutes: 20, sport: 'strength' })], TODAY)
    expect(weeks.map((week) => [week.start, week.count, week.km, week.minutes])).toEqual([
      ['2026-12-21', 2, 5, 50],
      ['2026-12-14', 0, 0, 0],
      ['2026-12-07', 0, 0, 0],
      ['2026-11-30', 1, 5, 30],
    ])
    expect(weeks[0]?.days[1]?.items).toHaveLength(2)
    expect(logWeeks([], TODAY)).toHaveLength(1)
  })
})

describe('goals', () => {
  const goal: TrainingGoal = { period: 'week', sport: 'run', measure: 'km', target: 10 }
  it('counts only its own sport and period, and knows what fits today', () => {
    const progress = goalProgress(goal, [session('2026-12-20'), session('2026-12-21'), session('2026-12-22', { sport: 'ride', km: 40 })], TODAY)
    expect(progress.done).toBe(5)
    expect(progress.part).toBe(0.5)
    expect(progress.pace).toBeCloseTo(3 / 7)
    expect(progress.daysLeft).toBe(4)
    expect(goalProgress({ ...goal, sport: null, measure: 'count' }, [session('2026-12-21'), session('2026-12-22', { sport: 'ride' })], TODAY).done).toBe(2)
    expect(goalProgress({ ...goal, measure: 'hours' }, [session('2026-12-21')], TODAY).done).toBe(0.5)
  })
  it('counts periods in a row, without breaking on the one that still runs', () => {
    const met = (day: string): LoggedSession => session(day, { km: 12 })
    const all = [met('2026-11-24'), session('2026-12-01'), met('2026-12-08'), met('2026-12-15')]
    const open = goalProgress(goal, all, TODAY)
    expect(open.streak).toBe(2)
    expect(open.past.map((past) => past.met)).toEqual([true, false, true, true])
    expect(goalProgress(goal, [...all, met('2026-12-22')], TODAY).streak).toBe(3)
    expect(goalProgress(goal, [], TODAY)).toMatchObject({ done: 0, streak: 0, past: [] })
  })
  it('does not list a period from before the first training', () => {
    expect(goalProgress(goal, [session('2026-12-14')], TODAY).past).toHaveLength(1)
    expect(goalProgress(goal, [session('2026-12-21')], TODAY).past).toHaveLength(0)
  })
})

describe('against earlier periods', () => {
  it('compares up to the same day', () => {
    const [now, before] = runningTotals([session('2026-12-02'), session('2026-11-10'), session('2026-11-28')], 'month', 'km', TODAY)
    expect(now).toMatchObject({ start: '2026-12-01', sameDay: 5, total: 5 })
    expect(now?.values).toHaveLength(23)
    expect(before).toMatchObject({ start: '2026-11-01', sameDay: 5, total: 10 })
    expect(before?.values).toHaveLength(30)
  })
  it('leaves out empty earlier periods and copes with a shorter one', () => {
    const totals = runningTotals([session('2026-02-28')], 'month', 'climb', '2026-03-31')
    expect(totals.map((total) => [total.start, total.sameDay])).toEqual([['2026-03-01', 0], ['2026-02-01', 20]])
  })
})

describe('form ahead', () => {
  const all = Array.from({ length: 28 }, (_, i) => session(`2026-11-${String(i + 1).padStart(2, '0')}`))
  it('carries planned trainings on and rests without', () => {
    const rest = formAhead(all, [], '2026-11-28', 10, 7)
    const planned = formAhead(all, [{ day: '2026-11-30', sport: 'run', minutes: 60 }, { day: '2026-11-28', sport: 'run', minutes: 600 }], '2026-11-28', 10, 7)
    expect(rest).toHaveLength(17)
    // A plan for today is not counted: only what was done today is.
    expect(planned.slice(0, 11)).toEqual(rest.slice(0, 11))
    expect(planned[16]?.fatigue).toBeGreaterThan(rest[16]?.fatigue ?? Infinity)
  })
  it('names the form as a share of fitness', () => {
    const day = (fitness: number, fatigue: number) => formState({ day: TODAY, fitness, fatigue, settled: true })
    expect([day(40, 20), day(40, 34), day(40, 40), day(40, 50), day(40, 60), day(2, 9)]).toEqual(['rested', 'fresh', 'even', 'building', 'strained', null])
  })
  it('adds up the load of one week', () => {
    expect(weekLoad(all, '2026-11-02')).toBe(weekLoad(all, '2026-11-09'))
    expect(weekLoad(all, '2026-12-07')).toBe(0)
  })
})
