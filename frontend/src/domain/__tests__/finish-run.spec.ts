import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { finishRun } from '../finish-run'
import * as Runner from '../runner'

const START = Date.UTC(2026, 11, 28, 18)

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers({ now: START })
})
afterEach(() => { vi.useRealTimers() })

const pass = (seconds: number): void => { vi.advanceTimersByTime(seconds * 1000) }
/** The 5 km test: ten minutes easy, forty for the test itself, five easy. */
const create = (lead = 5): Runner.RunState => {
  const step = (kind: 'ready' | 'run', duration: number): Runner.RunStep => ({ kind, label: kind, duration })
  return Runner.create({ steps: [...(lead ? [step('ready', lead)] : []), step('run', 600), step('run', 2400), step('run', 300)], trainingId: 'x', name: 'Test' })
}

it('counts the time that was run, not the rest of a step that was skipped', () => {
  let run = create()
  pass(5 + 600 + 1290)
  run = Runner.skip(run)
  pass(300)
  expect(finishRun(run, true).saved?.elapsed).toBe(36 * 60 + 30)
})

it('counts a step that was done twice twice, and a pause not at all', () => {
  let run = create()
  pass(5 + 100)
  run = Runner.pause(run)
  pass(500)
  run = Runner.resume(run)
  pass(100)
  run = Runner.previous(run)
  pass(60)
  expect(finishRun(run, false).elapsed).toBe(260)
})

it('leaves out only the lead-in that was waited for', () => {
  let run = create(30)
  pass(4)
  run = Runner.skip(run)
  pass(120)
  expect(finishRun(run, false).elapsed).toBe(120)
})

it('stops at the end of the training when the app was closed', () => {
  const run = create()
  pass(10_000)
  expect(finishRun(run, true).elapsed).toBe(3300)
})

it('keeps the sets of a strength training, however short it took', () => {
  const run = { ...create(0), sets: { 0: { exercise: 'Squat', reps: 10, kg: 40 } } }
  pass(3)
  expect(finishRun(run, false).saved).toMatchObject({ elapsed: 3, sets: [{ exercise: 'Squat' }] })
  expect(finishRun(create(0), false).saved).toBeNull()
})
