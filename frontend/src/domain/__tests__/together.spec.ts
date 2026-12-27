import { describe, expect, it } from 'vitest'

import { duoSteps, heartAt, heartOnClock, repeatsOf, speedAt, stepAt, trainedTogether } from '../together'
import type { Run } from '../types'
import { findPreset, flatten } from '../workout'

const START = Date.UTC(2026, 11, 28, 18)
const run = (id: string, minutes: number, elapsed: number): Run => ({ id, name: id, startedAt: START + minutes * 60_000, elapsed })
const workout = { startedAt: START, seconds: 1800 }

describe('trainedTogether', () => {
  it('finds the training of the same moment, also when it started a bit later', () => {
    expect(trainedTogether(workout, [run('gisteren', -1440, 1800), run('samen', 4, 2400)])?.id).toBe('samen')
  })
  it('takes the one that overlaps most and leaves out a short overlap', () => {
    expect(trainedTogether(workout, [run('half', 14, 1800), run('heel', 1, 1800)])?.id).toBe('heel')
    expect(trainedTogether(workout, [run('erna', 25, 1800)])).toBeNull()
  })
})

describe('heart rates on one clock', () => {
  it('shifts by the start and reads the nearest beat', () => {
    const points = heartOnClock({ t: [0, 10, 20], d: [0, 1, 2], hr: [100, null, 120] }, START + 60_000, START)
    expect(points).toEqual([{ t: 60, hr: 100 }, { t: 80, hr: 120 }])
    expect(heartAt(points, 72)).toBe(120)
    expect(heartAt(points, 200)).toBeNull()
  })
})

describe('a duo training on one clock', () => {
  // The app started ten seconds after the watch.
  const steps = flatten(findPreset('duo-terug-1') ?? { items: [] })
  const total = steps.reduce((sum, step) => sum + step.duration, 0)
  const log = { steps, marks: [[START + 10_000, 0, 1], [START + 10_000 + total * 1000, total * 1000, 0]] as [number, number, number][] }

  it('gives both runners their own step', () => {
    const list = duoSteps(log, START)
    expect(stepAt(list, 9)).toBeNull()
    expect(stepAt(list, 700)?.labels).toEqual(['Keer om, dribbel terug', 'Herstel: wandel en dribbel door'])
  })
  it('reads peak and recovery of both for every fast part', () => {
    const beats = (peak: number, low: number) => Array.from({ length: total }, (_, t) => ({ t, hr: (t - 610) % 165 < 70 && t >= 610 ? peak : low }))
    const list = repeatsOf(duoSteps(log, START), [beats(170, 130), []])
    expect(list).toHaveLength(8)
    expect(list[0]).toEqual({ start: 610, people: [{ peak: 170, drop: 40 }, { peak: null, drop: null }] })
  })
  it('takes out and back as one and leaves out short strides', () => {
    const repeats = (id: string): number => {
      const own = flatten(findPreset(id) ?? { items: [] })
      return repeatsOf(duoSteps({ steps: own, marks: [[START, 0, 1]] }, START), [[], []]).length
    }
    expect(repeats('duo-heen-terug-1')).toBe(6)
    expect(repeats('duo-duurloop-1')).toBe(0)
  })
  it('knows the speed at a moment, and that someone was not training', () => {
    const t = Array.from({ length: 11 }, (_, index) => index * 10)
    const streams = { t, d: t.map((second) => second * 3) }
    expect(speedAt(streams, START + 60_000, START, 100)).toBeCloseTo(3)
    expect(speedAt(streams, START + 60_000, START, 30)).toBeNull()
    expect(speedAt(streams, START + 60_000, START, 170)).toBeNull()
  })
})
