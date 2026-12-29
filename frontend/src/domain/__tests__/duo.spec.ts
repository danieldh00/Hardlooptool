import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { byTime, DUO_SESSIONS, isDuo, sharedStart, stepsForRole, targetOf } from '../duo'
import { generatePlan, planToTrainings } from '../coach'
import { lineFor, roleOf } from '../duo-plan'
import * as Runner from '../runner'
import { combinedRuns } from '../stats'
import { findPreset, flatten, LIMITS, PROGRAMS, RETIRED_PRESETS, sanitizeTraining, totalDuration, toWatchPlan, type Preset } from '../workout'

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
    expect(isDuo({ presetId: 'c25k-w1-t1' })).toBe(false)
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

describe('the Souplesse schema, run together', () => {
  const schema = PROGRAMS.find((program) => program.id === 'souplesse5k')?.trainings ?? []
  const coach = planToTrainings(generatePlan({ goalDistance: 10000, goalDate: '2027-03-28', startDate: '2027-01-04', vdot: 45, planId: 'plan-1' }))
  const labels = (id: string, role: 'fast' | 'steady') => stepsForRole(flatten(findPreset(id) as Preset), role).slice(1, 5).map((step) => step.label)

  it.each([...schema, ...RETIRED_PRESETS, ...coach])('$name keeps both runners on the same clock', (training) => {
    expect(isDuo(training)).toBe(true)
    const steps = flatten(training)
    const fast = stepsForRole(steps, 'fast')
    const steady = stepsForRole(steps, 'steady')
    for (const own of [fast, steady]) {
      expect(own.map((step) => step.duration)).toEqual(steps.map((step) => step.duration))
      expect(own.every((step) => step.label.length <= LIMITS.labelLength && step.distance === undefined)).toBe(true)
      expect(own.filter((step) => step.kind === 'fast' && step.duration >= 30).every((step) => step.target)).toBe(true)
    }
    expect(steady.some((step) => step.turn)).toBe(false)
    // The picture of a finished training makes the other's steps from the log of the fastest.
    expect(stepsForRole(fast, 'steady').map((step) => step.label)).toEqual(steady.map((step) => step.label))
  })

  it('sends the fastest back after every fast part', () => {
    expect(labels('sp5k2-w1-t1', 'fast')).toEqual(['Snel & ontspannen, eigen tempo', 'Keer om, dribbel terug', 'Snel & ontspannen, eigen tempo', 'Keer om, dribbel terug'])
    expect(labels('sp5k2-w2-t1', 'fast').slice(1, 3)).toEqual(['Keer om en wandel terug', 'Dribbel terug, dan samen verder'])
    expect(labels('sp5k2-w2-t1', 'steady').slice(1, 3)).toEqual(['Herstel: wandel rustig door', 'Herstel: dribbel rustig door'])
    expect(labels('sp5k2-w1-t2', 'fast')).toEqual(['Samen rustig, praten lukt', 'Versnelling (geen sprint)', 'Keer om naar de ander, dan samen rustig', 'Versnelling (geen sprint)'])
  })

  it('leaves the race itself to each runner', () => {
    const race = coach.at(-1)
    const steps = flatten(race ?? { items: [] })
    expect(steps.some((step) => step.label === 'Wedstrijd')).toBe(true)
    // No turns in the warming-up either.
    expect([stepsForRole(steps, 'fast'), stepsForRole(steps, 'steady')]).toEqual([steps, steps])
  })

  it('goes by the time on the Watch as well', () => {
    const training = findPreset('sp5k2-w1-t1') as Preset
    expect(JSON.stringify(toWatchPlan(training))).toContain('meters')
    const plan = JSON.stringify(toWatchPlan(byTime(training)))
    expect(plan).not.toContain('meters')
    expect(plan).toContain('"seconds":60')
    expect(totalDuration(byTime(training))).toBe(totalDuration(training))
  })

  it('knows the pace of an interval that is stored without one', () => {
    expect([200, 400, 800, 1000].map((meters) => targetOf({ label: `Snel & ontspannen (~${String(meters)} m)` }))).toEqual(['sp200', 'sp400', 'sp800', 'sp800'])
    expect(targetOf({ label: 'Snel & ontspannen (~200 m)', target: 'easy' })).toBe('easy')
    expect(targetOf({ label: 'Rustig inlopen' })).toBeUndefined()
  })

  it('says in one line what each does', () => {
    const line = (id: string, role: 'fast' | 'steady', vdot: number | null) => lineFor(findPreset(id) as Preset, role, vdot)
    expect(line('sp5k2-w2-t1', 'fast', null)).toEqual({ does: '6 × 2 min in je eigen tempo', then: 'Daarna terug naar de ander' })
    expect(line('sp5k2-w2-t1', 'steady', 30).does).toMatch(/^6 × 2 min op \d:\d\d–\d:\d\d \/km$/)
    expect(line('sp5k2-w1-t2', 'fast', 45)).toEqual({ does: 'Rustig mee met de ander', then: 'Met 3 versnellingen, daarna terug naar de ander' })
    expect(line('sp5k2-w1-t2', 'steady', 30).does).toMatch(/^Rustig op/)
    expect(line('sp5k2-w8-t2', 'fast', 45).does).toBe('De hele afstand in je eigen tempo')
  })

  it('knows whose phone it is by the name of the account', () => {
    const runners = { fast: 'Loper', steady: 'Partner', steadyTime: null }
    expect([roleOf('partner ', runners), roleOf('Loper', runners), roleOf('Loper', null), roleOf(undefined, runners)]).toEqual(['steady', 'fast', null, null])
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
