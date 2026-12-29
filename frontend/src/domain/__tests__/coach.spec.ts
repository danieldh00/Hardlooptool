import { describe, expect, it } from 'vitest'

import { generatePlan, planToTrainings, warnings, type PlanOptions } from '../coach'
import { addDays } from '../stats'
import type { HistoryRecord } from '../types'
import type { TrainingRecord } from '../workout'
import { predictTime } from '../zones'

const plan = (options: Partial<PlanOptions> = {}) => generatePlan({ goalDistance: 5000, goalDate: '2027-03-28', startDate: '2027-01-04', vdot: 45, ...options })

describe('the plan of the Coach', () => {
  it('has a recovery week that is lighter than the weeks around it', () => {
    const wrong: string[] = []
    let checked = 0
    for (const goalDistance of [5000, 10000, 21098]) {
      for (const daysPerWeek of [2, 3]) {
        for (const vdot of [null, 30, 40, 50]) {
          for (let weeks = 5; weeks <= 24; weeks++) {
            const list = plan({ goalDistance, daysPerWeek, vdot, goalDate: addDays('2027-01-10', 7 * (weeks - 1)) })
            for (const [index, week] of list.entries()) {
              if (!week.recovery) continue
              checked += 1
              const around = [list[index - 1], list[index + 1]].filter((other) => other && other.phase !== 'taper').map((other) => other?.minutes ?? 0)
              if (week.minutes >= Math.min(...around)) wrong.push(`${String(goalDistance)} m, ${String(daysPerWeek)} days, week ${String(week.week)} of ${String(weeks)}`)
            }
          }
        }
      }
    }
    expect(wrong).toEqual([])
    expect(checked).toBeGreaterThan(300)
  })

  it('gives the race room for whoever takes the longest', () => {
    const block = (options: Partial<PlanOptions>): number => {
      const race = plan(options).at(-1)?.sessions.at(-1)?.items.find((item) => item.type === 'step' && item.label === 'Wedstrijd')
      return race?.type === 'step' ? race.duration : 0
    }
    expect(block({ goalTime: 1500 })).toBe(1800)
    expect(block({ goalTime: 1500, steadyVdot: 25 })).toBeGreaterThan(predictTime(25, 5000) ?? Infinity)
    expect(() => planToTrainings(plan({ goalDistance: 21098, steadyVdot: 20 }))).not.toThrow()
  })
})

describe('the warning about the planning', () => {
  const today = '2027-01-04'
  const history = [2, 9, 16].map((back): HistoryRecord => ({ id: `r${String(back)}`, updatedAt: 1, trainingId: null, name: 'x', startedAt: Date.parse(`${addDays(today, -back)}T10:00:00Z`), elapsed: 6000, planned: 6000, completed: true, rpe: 3 }))
  const planned = (offset: number, minutes: number): TrainingRecord => ({ id: `t${String(offset)}`, updatedAt: 1, name: 'x', items: [{ type: 'step', kind: 'run', duration: minutes * 60 }], plannedDates: [addDays(today, offset)] })
  const texts = (...trainings: TrainingRecord[]) => warnings({ history, trainings, today }).filter((warning) => warning.code === 'planned').map((warning) => warning.text)

  it('takes a heavy week and the light one after it together', () => {
    expect(texts(planned(1, 140), planned(8, 80))).toEqual([])
    expect(texts(planned(1, 140))[0]).toMatch(/^De komende 7 dagen staat 140 min gepland, 40% meer/)
    expect(texts(planned(1, 140), planned(8, 160))[0]).toMatch(/^De komende twee weken staat gemiddeld 150 min per week gepland, 50% meer/)
  })
})
