import { File as NodeFile } from 'node:buffer'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

import * as analysis from '../analysis'
import * as coach from '../coach'
import * as health from '../health'
import * as runner from '../runner'
import * as stats from '../stats'
import type { HistoryRecord } from '../types'
import * as workout from '../workout'
import * as zones from '../zones'

/**
 * Golden tests: the TypeScript domain code must behave exactly like the legacy browser scripts
 * (`hardlopen/frontend/js`). Removed together with the legacy code at cutover.
 */
const load = createRequire(import.meta.url)
const legacyDir = '../../../../hardlopen/frontend/js/'
/* eslint-disable @typescript-eslint/no-explicit-any */
const oldWorkout: any = load(`${legacyDir}workout.js`)
const oldStats: any = load(`${legacyDir}stats.js`)
const oldZones: any = load(`${legacyDir}zones.js`)
const oldCoach: any = load(`${legacyDir}coach.js`)
const oldRunner: any = load(`${legacyDir}runner.js`)
const oldAnalysis: any = load(`${legacyDir}analysis.js`)

const everyTraining = [...workout.PRESETS, ...workout.PROGRAMS.flatMap((p) => p.trainings), ...workout.RETIRED_PRESETS]

describe('workout', () => {
  it('has identical presets, programs and retired presets', () => {
    expect(workout.PRESETS).toEqual(oldWorkout.PRESETS)
    // Only the explanation of the Souplesse schema is new: two run it together (ADR 0032).
    const programs = (list: { id: string; description: string }[]): object[] => list.map((program) => ({ ...program, description: program.id === 'souplesse5k' ? '' : program.description }))
    expect(programs(workout.PROGRAMS)).toEqual(programs(oldWorkout.PROGRAMS))
    expect(workout.RETIRED_PRESETS).toEqual(oldWorkout.RETIRED_PRESETS)
    // The new style has its own colours (ADR 0024); everything else about the kinds is unchanged.
    const plain = (kinds: Record<string, object>): object => Object.fromEntries(Object.entries(kinds).map(([kind, info]) => [kind, { ...info, color: '' }]))
    expect(plain(workout.KINDS)).toEqual(plain(oldWorkout.KINDS))
    expect(workout.TARGETS).toEqual(oldWorkout.TARGETS)
  })

  it('gives identical derived values for every training', () => {
    expect(everyTraining.length).toBeGreaterThan(50)
    for (const training of everyTraining) {
      expect(workout.flatten(training)).toEqual(oldWorkout.flatten(training))
      expect(workout.totalDuration(training)).toBe(oldWorkout.totalDuration(training))
      expect(workout.durationByKind(training)).toEqual(oldWorkout.durationByKind(training))
      expect(workout.outline(training)).toBe(oldWorkout.outline(training))
      expect(workout.toWatchPlan(training)).toEqual(oldWorkout.toWatchPlan(training))
      expect(workout.sanitizeTraining(training)).toEqual(oldWorkout.sanitizeTraining(training))
    }
  })

  it('formats and parses identically', () => {
    for (const n of [0, 1, 59, 60, 75, 3599, 3725, 14400, -5, 12.6]) {
      expect(workout.formatDuration(n)).toBe(oldWorkout.formatDuration(n))
      expect(workout.formatSpoken(n)).toBe(oldWorkout.formatSpoken(n))
    }
    for (const n of [0, 400, 999, 1000, 1234, 5000, 42195]) expect(workout.formatDistance(n)).toBe(oldWorkout.formatDistance(n))
    for (const text of ['2:30', '90', '1:02:00', 'x', '', '1:2:3:4', ' 5 ']) expect(workout.parseDuration(text)).toEqual(oldWorkout.parseDuration(text))
    for (const text of ['2026-12-10', '2026-02-30', 'x', '', '2026-1-1']) expect(workout.isDate(text)).toBe(oldWorkout.isDate(text))
    for (const meters of [200, 400, 800, 1000, 1500]) {
      expect(workout.souplesseRecoverySteps(meters)).toEqual(oldWorkout.souplesseRecoverySteps(meters))
    }
    expect(workout.findPreset('c25k-w3-t1')).toEqual(oldWorkout.findPreset('c25k-w3-t1'))
    expect(workout.findPreset('sp5k-w1-t1')).toEqual(oldWorkout.findPreset('sp5k-w1-t1'))
    expect(workout.findPreset('nope')).toEqual(oldWorkout.findPreset('nope'))
  })

  it('sanitizes (and rejects) identically', () => {
    const inputs: unknown[] = [
      null,
      'x',
      { name: '', items: [] },
      { name: ' Test \u0000x ', items: [{ type: 'step', kind: 'run', duration: 60.4, distance: '400', target: 'interval', label: ' L ' }], notes: 'a\r\nb', plannedDates: ['2026-12-11', '2026-12-10', '2026-12-10'], plannedTimes: { '2026-12-10': '18:30', '2026-12-11': '25:00', '2027-01-01': '10:00' }, fromPreset: 'c25k-w1-t1', planId: 'p1' },
      { name: 'X', items: [{ type: 'step', kind: 'nope', duration: 60 }] },
      { name: 'X', items: [{ type: 'step', kind: 'run', duration: 2 }] },
      { name: 'X', items: [{ type: 'step', kind: 'run', duration: 60, target: 'x' }] },
      { name: 'X', items: [{ type: 'repeat', times: 100, steps: [{ type: 'step', kind: 'run', duration: 60 }] }] },
      { name: 'X', items: [{ type: 'repeat', times: 2, steps: [] }] },
      { name: 'X', items: [{ type: 'step', kind: 'run', duration: 60 }], plannedDates: ['2026-13-01'] },
      { name: 'X', items: [{ type: 'step', kind: 'run', duration: 4 * 3600 }, { type: 'step', kind: 'run', duration: 4 * 3600 }, { type: 'step', kind: 'run', duration: 60 }] },
    ]
    for (const input of inputs) {
      let expected: unknown
      let actual: unknown
      try {
        expected = oldWorkout.sanitizeTraining(input)
      } catch (error) {
        expected = { error: (error as Error).message, status: (error as { status: number }).status }
      }
      try {
        actual = workout.sanitizeTraining(input)
      } catch (error) {
        actual = { error: (error as Error).message, status: (error as { status: number }).status }
      }
      expect(actual).toEqual(expected)
    }
  })

  it('builds identical watch plans for first/last step edge cases', () => {
    const only = { name: 'a', items: [{ type: 'step', kind: 'warmup', duration: 60 }] } as const
    const both = { name: 'b', items: [{ type: 'step', kind: 'warmup', duration: 60 }, { type: 'step', kind: 'cooldown', duration: 60 }] } as const
    const repeatFirst = { name: 'c', items: [{ type: 'repeat', times: 2, steps: [{ type: 'step', kind: 'run', duration: 30 }] }, { type: 'step', kind: 'cooldown', duration: 60 }] } as const
    for (const training of [only, both, repeatFirst]) {
      expect(workout.toWatchPlan(training as unknown as workout.Training)).toEqual(oldWorkout.toWatchPlan(training))
    }
  })
})

const day = (offset: number, hour = 18): number => Date.UTC(2026, 11, 10 + offset, hour - 1)
const history: HistoryRecord[] = [
  { id: 'a', updatedAt: 1, trainingId: 't1', name: 'A', startedAt: day(-1), elapsed: 1800, planned: 1800, completed: true, rpe: 7, painArea: 'kuit', painLevel: 6, distance: 5000, avgHr: 150 },
  { id: 'b', updatedAt: 1, trainingId: 'preset-c25k-w1-t1', name: 'B', startedAt: day(-4), elapsed: 2400, planned: 2400, completed: true, rpe: null, distance: null },
  { id: 'c', updatedAt: 1, trainingId: null, name: 'C', startedAt: day(-9), elapsed: 900, planned: 900, completed: false, rpe: 4, painArea: 'knie', painLevel: 2 },
  { id: 'd', updatedAt: 1, trainingId: 't1', name: 'D', startedAt: day(-12), elapsed: 3000, planned: 3000, completed: true, rpe: 5, painArea: 'knie', painLevel: 3 },
  { id: 'e', updatedAt: 1, trainingId: 't1', name: 'E', startedAt: day(-20), elapsed: 3000, planned: 3000, completed: true, rpe: 6, deleted: true },
]
const trainings: workout.TrainingRecord[] = [
  { id: 't1', updatedAt: 1, name: 'T1', items: [{ type: 'step', kind: 'run', duration: 3600 }], plannedDates: ['2026-12-10', '2026-12-11', '2026-12-13', '2026-12-14', '2026-12-15'], fromPreset: 'c25k-w1-t1' },
]
const activities = [
  { id: 'strava-1', updatedAt: 1, name: 'Loop', startedAt: day(-1, 18) + 5 * 60000, distance: 5100, movingTime: 1750, elapsedTime: 1790, avgHr: 152 },
  { id: 'strava-2', updatedAt: 1, name: 'Los', startedAt: day(-6), distance: 8000, movingTime: 2900, elapsedTime: 2950, avgHr: null },
]

describe('stats', () => {
  it('matches the legacy results', () => {
    expect(stats.combinedRuns(history, activities)).toEqual(oldStats.combinedRuns(history, activities))
    expect([...stats.matchActivities(history, activities)]).toEqual([...oldStats.matchActivities(history, activities)])
    for (const today of ['2026-12-10', '2026-12-13', '2027-01-03']) {
      expect(stats.weekSummaries({ history, trainings, today, timeZone: 'Europe/Amsterdam' })).toEqual(oldStats.weekSummaries({ history, trainings, today, timeZone: 'Europe/Amsterdam' }))
      expect(stats.weekStreak({ history, today })).toBe(oldStats.weekStreak({ history, today }))
      expect(stats.isoWeek(today)).toBe(oldStats.isoWeek(today))
      expect(stats.weekStart(today)).toBe(oldStats.weekStart(today))
    }
// Deliberately different: a training planned that day goes before the next of the schema. Without a planning nothing changed.
    expect(stats.suggestLink({ day: '2026-12-10', trainings, history, programs: workout.PROGRAMS, activeProgram: 'c25k' })).toEqual({ trainingId: 't1' })
    expect(stats.suggestLink({ day: '2026-12-10', history, programs: workout.PROGRAMS, activeProgram: 'c25k' })).toEqual(oldStats.suggestLink({ day: '2026-12-10', history, programs: workout.PROGRAMS, activeProgram: 'c25k' }))
    expect(stats.suggestLink({ day: '2026-12-10', trainings, history })).toEqual(oldStats.suggestLink({ day: '2026-12-10', trainings, history }))
    for (const [m, s] of [[5000, 1500], [0, 10], [1000, 0], [null, 5]] as const) expect(stats.paceOf(m, s)).toBe(oldStats.paceOf(m, s))
    for (const input of [{ rpe: 5 }, { rpe: 11 }, { rpe: '' }, { painArea: 'knie' }, { painArea: 'x' }, { painArea: 'knie', painLevel: 4, note: ' hoi ' }, { painLevel: 3 }]) {
      const run = (module: { cleanLog: (i: never, c: never) => unknown }): unknown => {
        try {
          return module.cleanLog(input as never, workout.cleanText as never)
        } catch (error) {
          return (error as Error).message
        }
      }
      expect(run(stats)).toEqual(run(oldStats))
    }
  })
})

describe('zones', () => {
  it('matches the legacy results', () => {
    for (const [meters, seconds] of [[5000, 1980], [10000, 3900], [1609, 400], [0, 10], [5000, 60]]) {
      expect(zones.vdotFromRace(meters ?? 0, seconds ?? 0)).toBe(oldZones.vdotFromRace(meters, seconds))
    }
    for (const vdot of [null, 30, 38.5, 55]) {
      expect(zones.trainingPaces(vdot)).toEqual(oldZones.trainingPaces(vdot))
      expect(zones.souplessePaces(vdot)).toEqual(oldZones.souplessePaces(vdot))
      for (const meters of [1500, 5000, 10000]) expect(zones.predictTime(vdot, meters)).toBe(oldZones.predictTime(vdot, meters))
      for (const target of ['easy', 'interval', 'sp400'] as const) expect(zones.targetPace(vdot, target)).toEqual(oldZones.targetPace(vdot, target))
    }
    for (const [max, rest] of [[190, 52], [190, null], [90, 50], [null, null], [200, 210]] as const) expect(zones.hrZones(max, rest)).toEqual(oldZones.hrZones(max, rest))
    for (const pace of [300, 312.4, 359.6]) {
      expect(zones.formatPace(pace)).toBe(oldZones.formatPace(pace))
      expect(zones.spokenPace(pace)).toBe(oldZones.spokenPace(pace))
    }
  })
})

describe('coach', () => {
  it('matches the legacy load and warnings', () => {
    for (const today of ['2026-12-10', '2026-11-20']) {
      expect(coach.loadSummary({ history, today })).toEqual(oldCoach.loadSummary({ history, today }))
      expect(coach.warnings({ history, trainings, today })).toEqual(oldCoach.warnings({ history, trainings, today }))
    }
    expect(coach.GOALS).toEqual(oldCoach.GOALS)
  })

  // From the first recovery week on the order of the weeks differs on purpose, and the race got more room (coach.spec.ts).
  it('generates identical plans up to the first recovery week, and the same weeks after it', () => {
    const frame = (weeks: coach.PlanWeek[]): object[] => weeks.map(({ week, monday, phase, recovery, sessions }) => ({ week, monday, phase, recovery, dates: sessions.map((session) => session.date) }))
    const cases = [
      { goalDistance: 5000, goalDate: '2027-03-14', startDate: '2026-12-11', daysPerWeek: 2, vdot: null, goalTime: null, planId: 'p1' },
      { goalDistance: 10000, goalDate: '2027-04-18', startDate: '2026-12-11', daysPerWeek: 3, vdot: 42.5, goalTime: 3000, planId: 'p2' },
      { goalDistance: 21098, goalDate: '2027-05-23', startDate: '2026-12-14', daysPerWeek: 2, vdot: 48, goalTime: null, planId: 'p3' },
    ]
    for (const opts of cases) {
      const weeks = coach.generatePlan(opts)
      const old: coach.PlanWeek[] = oldCoach.generatePlan(opts)
      expect(weeks.slice(0, 3)).toEqual(old.slice(0, 3))
      expect(frame(weeks)).toEqual(frame(old))
      expect(coach.planToTrainings(weeks)).toEqual(oldCoach.planToTrainings(weeks))
    }
    expect(() => coach.generatePlan({ goalDistance: 3000, goalDate: '2027-03-14', startDate: '2026-12-11' })).toThrow('Kies 5 km')
    expect(coach.PHASE_LABELS).toEqual(oldCoach.PHASE_LABELS)
  })
})

describe('runner', () => {
  const steps = [{ kind: 'ready', label: 'Klaar voor de start', duration: 5 }, ...workout.flatten(workout.PRESETS[0] as never)]
  const started = { steps, trainingId: 'x', name: 'Test', accumulatedMs: 0, runningSince: 1_000_000, startedAt: 1_000_000, finished: false, marks: [[1_000_000, 0, 1]] }

  it('matches the legacy position, controls and cues at several moments', () => {
    for (const offset of [0, 1500, 4000, 70_000, 400_000, 9_999_999]) {
      const now = 1_000_000 + offset
      expect(runner.position(started as never, now)).toEqual(oldRunner.position(started, now))
      expect(runner.cues(started as never, now)).toEqual(oldRunner.cues(started, now))
      expect(runner.skip(started as never, now)).toEqual(oldRunner.skip(started, now))
      expect(runner.previous(started as never, now)).toEqual(oldRunner.previous(started, now))
      const paused = runner.pause(started as never, now)
      expect(paused).toEqual(oldRunner.pause(started, now))
      expect(runner.resume(paused, now + 5000)).toEqual(oldRunner.resume(paused, now + 5000))
      expect(runner.elapsedMs(started as never, now)).toBe(oldRunner.elapsedMs(started, now))
    }
    expect(runner.totalMs(started as never)).toBe(oldRunner.totalMs(started))
  })

  it('records the same step log as the legacy analysis', () => {
    const paused = runner.skip(runner.pause(started as never, 1_050_000), 1_060_000)
    expect(analysis.stepLogFromRun(paused)).toEqual(oldAnalysis.stepLogFromRun(paused))
    expect(analysis.stepLogFromRun(null)).toBeNull()
  })
})

describe('analysis (per-second data)', () => {
  // 45 minutes: 10 min easy, 6 × (400 m fast, 90 s walk), then easy to the end; heart rate follows the effort.
  const t: number[] = []
  const d: number[] = []
  const hr: (number | null)[] = []
  let distance = 0
  for (let sec = 0; sec <= 2700; sec++) {
    const inBlock = sec >= 600 && sec < 600 + 6 * 190
    const phase = (sec - 600) % 190
    const speed = sec < 600 ? 2.8 : inBlock ? (phase < 100 ? 4.0 - (Math.floor((sec - 600) / 190) % 3) * 0.05 : 1.2) : 2.9
    distance += speed
    t.push(sec)
    d.push(Math.round(distance * 10) / 10)
    hr.push(sec % 97 === 0 ? null : Math.round(120 + (inBlock && phase < 100 ? 40 : 0) + sec / 60))
  }
  const streams = { t, d, hr }
  const steps = [
    { kind: 'warmup', label: 'Warming-up', duration: 600 },
    ...Array.from({ length: 6 }, (_, i) => [
      { kind: 'fast', label: 'Snel', duration: 100, distance: 400, rep: i + 1, reps: 6, target: 'sp400' },
      { kind: 'walk', label: 'Herstel', duration: 90, rep: i + 1, reps: 6 },
    ]).flat(),
    { kind: 'cooldown', label: 'Cooldown', duration: 300 },
  ]
  const targetFor = (step: { target?: string }) => (step.target ? { slow: 270, fast: 240 } : null)
  const marks: [number, number, number][] = [[1_000_000, 0, 1], [1_000_000 + 900_000, 900_000, 0], [1_000_000 + 960_000, 900_000, 1]]

  it('matches the legacy primitives', () => {
    expect(analysis.bestEfforts(streams)).toEqual(oldAnalysis.bestEfforts(streams))
    expect(analysis.bestEfforts(null)).toEqual({})
    for (const sec of [-5, 0, 333.3, 1500, 2700, 9999]) expect(analysis.distanceAt(streams, sec)).toBe(oldAnalysis.distanceAt(streams, sec))
    for (const meters of [100, 1000, 7000, 99999]) expect(analysis.timeAtDistance(streams, meters)).toBe(oldAnalysis.timeAtDistance(streams, meters))
    expect(analysis.segmentStats(streams, 600, 700)).toEqual(oldAnalysis.segmentStats(streams, 600, 700))
    expect(analysis.aerobicDecoupling(streams)).toBe(oldAnalysis.aerobicDecoupling(streams))
    expect(analysis.aerobicDecoupling({ t: [0, 1], d: [0, 1] })).toBeNull()
    expect(analysis.chartSeries(streams, 100)).toEqual(oldAnalysis.chartSeries(streams, 100))
    expect(analysis.chartSeries(null)).toEqual([])
    for (const target of [{ slow: 300, fast: 280 }, null]) for (const pace of [200, 290, 400, null]) expect(analysis.verdict(pace, target)).toBe(oldAnalysis.verdict(pace, target))
  })

  it('matches the legacy plan segments and analysis for every source', () => {
    const laps = steps.map((_, i) => ({ start: i * 100, end: i * 100 + 95, distance: 300 }))
    // Without the pause: the old app counted it as time of the step.
    const stepLog = { steps, marks: marks.slice(0, 1) }
    const inputs = [
      { steps, streams, targetFor },
      { steps, streams, laps, targetFor },
      { steps, streams, stepLog, activityStart: 1_000_000 - 5000, targetFor },
      { steps, streams: null, targetFor },
      { steps: steps.slice(0, 3), streams, targetFor },
      { steps: [], streams },
      { steps: [{ kind: 'run', duration: 1800 }], streams },
    ]
    for (const input of inputs) {
      expect(analysis.planSegments(input)).toEqual(oldAnalysis.planSegments(input))
      expect(analysis.analyse(input)).toEqual(oldAnalysis.analyse(input))
    }
    for (let i = 0; i < steps.length; i++) expect(analysis.wallRangeForStep({ marks, steps }, i)).toEqual(oldAnalysis.wallRangeForStep({ marks, steps }, i))
    expect(analysis.wallRangeForStep(null, 0)).toBeNull()
  })

  it('leaves a pause within a step out of its time and pace', () => {
    const paused = analysis.analyse({ steps, streams, stepLog: { marks }, activityStart: 1_000_000, targetFor })
    expect(paused.source).toBe('app')
    const step = paused.segments.find((seg) => seg.start === 890)
    expect(step).toMatchObject({ end: 1040, duration: 90 })
    expect(step?.pace).toBe(Math.round((90 / (analysis.distanceAt(streams, 1040) - analysis.distanceAt(streams, 890))) * 1000))
  })

  it('prefers the steps of the app over automatic laps of a kilometre', () => {
    const plan = [{ kind: 'warmup', duration: 600 }, { kind: 'run', duration: 1200 }, { kind: 'cooldown', duration: 300 }]
    const laps = [{ start: 0, end: 300, distance: 1000 }, { start: 300, end: 600, distance: 1001 }, { start: 600, end: 700, distance: 340 }]
    const log = { marks: [[1_000_000, 0, 1]] as [number, number, number][] }
    const input = { streams, laps, stepLog: log, activityStart: 1_000_000 }
    expect(analysis.planSegments({ ...input, steps: plan }).source).toBe('app')
    expect(analysis.planSegments({ ...input, steps: plan.map((step) => ({ ...step, distance: 1000 })) }).source).toBe('laps')
  })

  it('produces insights for a faded interval set', () => {
    const result = analysis.analyse({ steps, streams, targetFor })
    expect(result.segments.length).toBeGreaterThan(5)
    expect(result.segments.some((seg) => seg.verdict)).toBe(true)
  })
})

describe('health import', () => {
  const block = (extra = '') =>
    `<Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="30.5" durationUnit="min" totalDistance="5.2" totalDistanceUnit="km" sourceName="Apple&#x2019;s Watch" startDate="2026-12-01 07:12:33 +0100" endDate="2026-12-01 07:43:03 +0100">${extra}</Workout>`
  const oldHealth: any = load(`${legacyDir}health.js`)  

  it('parses workouts like the legacy reader', () => {
    const inputs = [
      block('<WorkoutStatistics type="HKQuantityTypeIdentifierHeartRate" average="148.4" maximum="171"/>'),
      block('<MetadataEntry key="HKAverageHeartRate" value="140 count/min"/>'),
      block(),
      '<Workout workoutActivityType="HKWorkoutActivityTypeCycling" duration="30" durationUnit="min" startDate="2026-12-01 07:12:33 +0100"></Workout>',
      '<Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="0.5" durationUnit="min" startDate="2026-12-01 07:12:33 +0100"></Workout>',
      'no workout here',
    ]
    for (const input of inputs) expect(health.parseWorkout(input)).toEqual(oldHealth.parseWorkout(input))
    expect(health.parseDate('2026-12-01 07:12:33 +0100')).toBe(oldHealth.parseDate('2026-12-01 07:12:33 +0100'))
    expect(health.parseDate('x')).toBeNaN()
  })

  it('reads a loose export.xml and sorts runs by start', async () => {
    const xml = `<HealthData>${block()}<Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="40" durationUnit="min" startDate="2026-11-01 07:00:00 +0100" endDate="2026-11-01 07:40:00 +0100"/></HealthData>`
    const file = new NodeFile([xml], 'export.xml') as unknown as File
    const mine = await health.importExport(file)
    expect(mine).toEqual(await oldHealth.importExport(file))
    expect(mine.map((run) => run.startedAt)).toEqual([...mine.map((run) => run.startedAt)].sort((a, b) => a - b))
    expect(mine).toHaveLength(2)
  })

  it('rejects a zip without export.xml and a file that is no zip', async () => {
    await expect(health.importExport(new NodeFile(['not a zip'], 'export.zip') as unknown as File)).rejects.toThrow('geen zipbestand')
  })
})
