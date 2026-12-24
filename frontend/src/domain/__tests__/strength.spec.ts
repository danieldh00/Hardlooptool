import { describe, expect, it } from 'vitest'

import { exerciseProgress, formatSet, lastSet, oneRep, setIndexAt, volume } from '../strength'
import type { HistoryRecord, StrengthSet } from '../types'

const record = (id: string, startedAt: number, sets: StrengthSet[], deleted = false): HistoryRecord => ({ id, startedAt, sets, deleted }) as unknown as HistoryRecord
const history = [
  record('b', 2000, [{ exercise: 'squat ', reps: 8, kg: 50 }, { exercise: 'Opdrukken', reps: 14, kg: null }]),
  record('a', 1000, [{ exercise: 'Squat', reps: 10, kg: 40 }, { exercise: 'Squat', reps: 1, kg: 55 }]),
  record('c', 3000, [{ exercise: 'Squat', reps: 5, kg: 90 }], true),
]

describe('strength', () => {
  it('asks about the exercise going on, or the one before the rest', () => {
    const steps = (['warmup', 'drill', 'rest', 'drill'] as const).map((kind) => ({ kind }))
    expect([0, 1, 2, 3, 9].map((index) => setIndexAt(steps, index))).toEqual([null, 1, 1, 3, null])
    expect(setIndexAt([{ kind: 'rest' }], 0)).toBeNull()
  })

  it('finds the last set, whatever the capitals, and skips deleted trainings', () => {
    expect(lastSet(history, 'SQUAT')).toEqual({ exercise: 'squat ', reps: 8, kg: 50 })
    expect(lastSet(history, 'Swing')).toBeNull()
  })

  it('estimates one repetition with Epley, up to twelve repetitions', () => {
    expect(oneRep({ exercise: 'x', reps: 1, kg: 55 })).toBe(55)
    expect(oneRep({ exercise: 'x', reps: 6, kg: 50 })).toBeCloseTo(60)
    expect(oneRep({ exercise: 'x', reps: 30, kg: 50 })).toBeCloseTo(70)
    expect(oneRep({ exercise: 'x', reps: 5, kg: null })).toBe(0)
  })

  it('gives per exercise the best set and one point per training', () => {
    const [squat, pushUp] = exerciseProgress(history)
    expect(squat?.weighted).toBe(true)
    expect(squat?.best).toEqual({ set: { exercise: 'squat ', reps: 8, kg: 50 }, at: 2000 })
    expect(squat?.points.map((point) => Math.round(point.value))).toEqual([55, 63])
    expect(pushUp).toMatchObject({ exercise: 'Opdrukken', weighted: false, points: [{ at: 2000, value: 14 }] })
  })

  it('writes sets and the weight moved', () => {
    expect(formatSet({ exercise: 'x', reps: 8, kg: 22.5 })).toBe('8 x 22,5 kg')
    expect(formatSet({ exercise: 'x', reps: 14, kg: null })).toBe('14 keer')
    expect(volume(history[0]?.sets)).toBe(400)
    expect(volume(null)).toBe(0)
  })
})
