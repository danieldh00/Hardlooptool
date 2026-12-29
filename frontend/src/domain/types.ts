import type { DuoRole } from './duo'
import type { SportKind } from './sport'
import type { TrainingRecord } from './workout'

/** Sync metadata shared by all stored records. */
export interface SyncMeta {
  id: string
  updatedAt: number
  dirty?: boolean
  deleted?: boolean
}

/** One step of the recorded run (see `stepLog` in the sync contract). */
export interface StepLog {
  steps: { kind: string; label?: string; duration: number; distance?: number; target?: string; rep?: number; reps?: number }[]
  /** [wall clock ms, elapsed ms, 1 = running / 0 = stopped] */
  marks: [number, number, number][]
}

/** A finished (or abandoned) run from the app. */
export interface HistoryRecord extends SyncMeta {
  trainingId: string | null
  name: string
  startedAt: number
  elapsed: number
  planned: number
  completed: boolean
  rpe?: number | null
  note?: string | null
  painArea?: string | null
  painLevel?: number | null
  distance?: number | null
  avgHr?: number | null
  stepLog?: StepLog | null
  activityId?: string | null
  /** Missing means run. */
  sport?: SportKind
  /** Strength only: the sets in the order they were done. */
  sets?: StrengthSet[] | null
  /** Duo training: whose phone logged it. A 'steady' record is the second runner of the same training and stays out of all totals (ADR 0027). */
  duo?: DuoRole
}

export interface StrengthSet {
  exercise: string
  reps: number
  /** Null without weight. */
  kg: number | null
}

/** What only the watch knows about an activity (`ActivityMetrics` on the server); a missing key was not measured. */
export interface ActivityMetrics {
  trainingLoad?: number
  /** Garmin's training effect, 0 to 5. */
  aerobicEffect?: number
  anaerobicEffect?: number
  effectLabel?: string
  /** Watts. */
  power?: number
  maxPower?: number
  /** Centimetres. */
  strideLength?: number
  /** Milliseconds. */
  groundContact?: number
  /** Centimetres, and the same as a percentage of the step length. */
  verticalOscillation?: number
  verticalRatio?: number
  /** Points of Body Battery between start and end. */
  batteryChange?: number
}

/** A server-only activity (Garmin, Strava or Apple Health). */
export interface Activity extends SyncMeta {
  name: string
  sport?: string
  source?: 'strava' | 'garmin' | 'health'
  startedAt: number
  distance: number
  movingTime: number
  elapsedTime: number
  elevation?: number | null
  avgHr?: number | null
  maxHr?: number | null
  gearId?: string | null
  laps?: unknown[] | null
  /** Fastest time in seconds per distance in metres (keys are strings), from the per-second streams. */
  bestEfforts?: Record<string, number> | null
  detail?: 'ok' | 'none' | null
  /** As Strava counts, also for Garmin: one leg per minute for runs and walks. Missing when the watch sent no steps. */
  avgCadence?: number | null
  /** Free text written in Strava or Garmin Connect. */
  description?: string | null
  /** As the source shows them; 0 = it has none, missing = not looked up yet. */
  calories?: number | null
  metrics?: ActivityMetrics | null
}

/** App run joined with its matched activity, or an activity without an app run. */
export interface Run extends Partial<HistoryRecord> {
  id: string
  name: string
  startedAt: number
  elapsed: number
  distance?: number | null
  avgHr?: number | null
  activity?: Activity
  fromStrava?: boolean
  completed?: boolean
}

export interface ProfileRecord extends SyncMeta {
  raceDistance?: number | null
  raceTime?: number | null
  maxHr?: number | null
  restHr?: number | null
  goalDistance?: number | null
  goalTime?: number | null
  goalName?: string | null
  goalDate?: string | null
  raceDate?: string | null
  daysPerWeek?: number | null
  activeProgram?: string | null
  /** The year goal: a real route, travelled with the kilometres of these sports since the start day. */
  journey?: JourneyGoal | null
  goals?: TrainingGoal[] | null
  /** Upper edges (bpm) of heart-rate zones 1 to 4; missing = from maximum and resting heart rate. */
  hrZones?: number[] | null
  /** Who run the schema together; the race time above is the one of the fastest. */
  runners?: Runners | null
}

export interface Runners {
  fast: string | null
  steady: string
  /** 5 km time in seconds. */
  steadyTime: number | null
}

export interface TrainingGoal {
  period: 'week' | 'month' | 'year'
  /** Null = all sports together. */
  sport: SportKind | null
  measure: 'km' | 'hours' | 'count'
  target: number
}

export interface JourneyGoal {
  route: string
  sports: SportKind[]
  /** 'YYYY-MM-DD' */
  start: string
}

export type { TrainingRecord }
