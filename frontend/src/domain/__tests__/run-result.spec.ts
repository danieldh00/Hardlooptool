import { describe, expect, it } from 'vitest'

import { analyse, type PlanStep, type Streams } from '../analysis'
import { newRecords, runResult } from '../run-result'

const REPS = 6
const steps: PlanStep[] = [
  { kind: 'warmup', duration: 600 },
  ...Array.from({ length: REPS }, (_, i): PlanStep[] => [{ kind: 'fast', duration: 120, distance: 400, rep: i + 1, reps: REPS }, { kind: 'easy', duration: 120, rep: i + 1, reps: REPS }]).flat(),
  { kind: 'cooldown', duration: 300 },
]
/** Easy, the repetitions in these times over 400 m with two minutes in between, easy. */
function streams(times: number[]): Streams {
  const speeds = [...Array<number>(600).fill(2.8), ...times.flatMap((time) => [...Array<number>(time).fill(400 / time), ...Array<number>(120).fill(1.9)]), ...Array<number>(300).fill(2.3)]
  let d = 0
  return { t: [0, ...speeds.map((_, i) => i + 1)], d: [0, ...speeds.map((speed) => (d += speed))] }
}
const judge = (times: number[], more: { target?: number; elapsed?: number } = {}) => {
  const s = streams(times)
  const pace = (more.target ?? 115) * 2.5
  return runResult({ analysis: analyse({ steps, streams: s, targetFor: () => ({ slow: pace, fast: pace }) }), streams: s, elapsed: more.elapsed ?? 2300, planned: 2340 })
}

describe('how a run went', () => {
  it('names the repetitions, against their target', () => {
    const result = judge([116, 115, 112, 115, 116, 114])
    expect(result.title).toBe('Heel gelijkmatig gelopen')
    expect(result.line).toMatch(/^Gemiddeld 1:5[45] per 400 m, doel 1:55$/)
    expect(result.bars).toHaveLength(REPS)
    expect(result.barsLabel).toBe('Tijd per 400 m')
    expect(Math.max(...result.bars.map((bar) => bar.share))).toBe(1)
    expect(judge([116, 115, 112, 115, 116, 114], { target: 125 }).title).toBe('Snel en heel gelijkmatig')
  })

  it('says so when it got harder, slower or shorter', () => {
    expect(judge([105, 106, 112, 118, 124, 126]).title).toBe('Zwaar op het eind')
    expect(judge([125, 126, 125, 125, 126, 125], { target: 110 }).title).toBe('Trager dan de bedoeling')
    const s = streams([115, 115, 115])
    const until = 600 + 3 * 235
    const cut = { t: s.t.slice(0, until), d: s.d.slice(0, until) }
    const short = runResult({ analysis: analyse({ steps, streams: cut }), streams: cut, elapsed: until, planned: 2340 })
    expect(short.title).toBe('Eerder gestopt dan gepland')
    expect(short.line).toMatch(/^3 van 6, gemiddeld/)
  })

  it('has the totals without per-second data, and kilometres without repetitions', () => {
    expect(runResult({ analysis: null, streams: null, elapsed: 1800, planned: 1860 })).toMatchObject({ title: 'Training gedaan', line: '30:00 van 31:00 gepland', bars: [], notes: [] })
    const s: Streams = { t: Array.from({ length: 1801 }, (_, i) => i), d: Array.from({ length: 1801 }, (_, i) => i * 2.8) }
    const loose = runResult({ analysis: analyse({ streams: s }), streams: s, elapsed: 1800, planned: 0 })
    expect(loose.line).toBe('')
    expect(loose.barsLabel).toBe('Tempo per kilometer')
    expect(loose.bars.map((bar) => bar.text)).toEqual(Array(5).fill('5:57'))
  })
})

describe('new records', () => {
  const run = (id: string, startedAt: number, seconds: number) => ({ id, name: id, startedAt, elapsed: 1800, distance: 5000, avgHr: null, activity: { id, updatedAt: 1, name: id, startedAt, distance: 5000, movingTime: 1800, elapsedTime: 1800, bestEfforts: { 400: seconds } } })
  it('counts only a distance that was run before, and only earlier runs', () => {
    const now = run('now', 3, 113)
    expect(newRecords(now, [now])).toEqual([])
    expect(newRecords(now, [run('old', 1, 118), now, run('later', 5, 100)])).toEqual([{ label: '400 m', time: 113, before: 118 }])
    expect(newRecords(now, [run('old', 1, 110), now])).toEqual([])
  })
})
