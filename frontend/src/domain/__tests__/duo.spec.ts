import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { DUO_SESSIONS, isDuo, sharedStart, stepsForRole } from '../duo'
import * as Runner from '../runner'
import { combinedRuns } from '../stats'
import { findPreset, flatten, LIMITS, sanitizeTraining, totalDuration } from '../workout'

const presets = (JSON.parse(readFileSync('../backend/app/Domains/Strava/presets.json', 'utf8')) as { presets: Record<string, unknown> }).presets

describe('duo trainings', () => {
  it('keeps the ids that finished trainings refer to', () => {
    expect(DUO_SESSIONS.map((session) => session.presetId)).toEqual(['duo-terug-1', 'duo-terug-2', 'duo-heen-terug-1', 'duo-heen-terug-2', 'duo-duurloop-1'])
  })

  it.each(DUO_SESSIONS)('$presetId keeps both runners on the same clock', (session) => {
    const steps = flatten(session)
    const fast = stepsForRole(steps, 'fast')
    const steady = stepsForRole(steps, 'steady')
    expect(steady.map((step) => step.duration)).toEqual(fast.map((step) => step.duration))
    expect([...fast, ...steady].every((step) => step.label.length <= LIMITS.labelLength && step.distance === undefined)).toBe(true)
    expect(fast.some((step) => step.turn)).toBe(true)
    expect(findPreset(session.presetId)).toBe(session)
    expect(sanitizeTraining(session).items).toEqual(session.items)
    expect(presets[session.presetId]).toEqual({ name: session.name, duration: totalDuration(session) })
  })

  it('sends only the fastest runner back, and both on an out and back', () => {
    const turns = (id: string, role: 'fast' | 'steady'): number => stepsForRole(flatten(findPreset(id) ?? { items: [] }), role).filter((step) => step.turn).length
    expect([turns('duo-terug-1', 'fast'), turns('duo-terug-1', 'steady')]).toEqual([8, 0])
    expect([turns('duo-heen-terug-1', 'fast'), turns('duo-heen-terug-1', 'steady')]).toEqual([6, 6])
  })

  it('knows an own copy', () => {
    expect(isDuo({ fromPreset: 'duo-terug-1' })).toBe(true)
    expect(isDuo({ fromPreset: 'tempo' })).toBe(false)
    expect(isDuo({})).toBe(false)
  })

  it('starts on a shared half minute with time to put the phone away', () => {
    const minute = Date.UTC(2026, 11, 27, 10, 0, 0)
    expect(sharedStart(minute + 2_000)).toBe(minute + 30_000)
    expect(sharedStart(minute + 9_500)).toBe(minute + 30_000)
    expect(sharedStart(minute + 20_000)).toBe(minute + 30_000)
    expect(sharedStart(minute + 20_001)).toBe(minute + 60_000)
  })

  it('gives a turn its own signal', () => {
    const run = Runner.create({ steps: [{ kind: 'fast', label: 'a', duration: 60 }, { kind: 'easy', label: 'b', duration: 60, turn: true }], trainingId: 'x', name: 'x' })
    expect(Runner.cues(run, run.startedAt).filter((cue) => cue.type === 'turn')).toEqual([{ at: run.startedAt + 60_000, type: 'turn' }])
  })
})

describe('the second runner', () => {
  const at = Date.UTC(2026, 11, 27, 10)
  const record = (id: string, duo: 'fast' | 'steady', startedAt: number) => ({ id, duo, startedAt, updatedAt: 1, trainingId: 'preset-duo-terug-1', name: 'Samen', elapsed: 2220, planned: 2220, completed: true })
  const activity = { id: 'strava-1', updatedAt: 1, name: 'Loop', sport: 'Run', startedAt: at, distance: 7000, movingTime: 2200, elapsedTime: 2220 }

  it('never counts and never takes the Strava activity', () => {
    // The steady record is the closest in time, so without the role it would win the match.
    const runs = combinedRuns([record('hers', 'steady', at), record('his', 'fast', at + 1000)], [activity])
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatchObject({ id: 'his', activity: { id: 'strava-1' } })
  })
})
