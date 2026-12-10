import { Store } from './storage'
import * as Stats from './stats'
import type { ProfileRecord, Run } from './types'
import * as Workout from './workout'
import type { FlatStep, Program, Step, StepKind, TrainingRecord } from './workout'
import * as Zones from './zones'

/**
 * Derived data and formatting shared by the screens (the helpers that sat at the top of the legacy
 * `app.js`). Every function reads the store, so call them inside a computed or render function.
 */
export const PROFILE_ID = 'athlete'
export const CUSTOM_PROGRAM = 'custom'
export const READY = { label: 'Klaar voor de start', color: '#475569' }

export function kindInfo(kind: StepKind | 'ready'): { label: string; color: string } {
  return kind === 'ready' ? READY : Workout.KINDS[kind]
}

export function profile(): ProfileRecord | Partial<ProfileRecord> {
  return Store.profile.get(PROFILE_ID) ?? {}
}

export function saveProfile(patch: Partial<ProfileRecord>): void {
  const { dirty: _dirty, ...current } = profile() as ProfileRecord
  Store.profile.put({ ...current, ...patch, id: PROFILE_ID })
}

/** The programme being followed: an id from PROGRAMS, 'custom' (plan made by the Coach) or null. */
export function activeProgramId(): string | null {
  const id = profile().activeProgram
  return id === CUSTOM_PROGRAM || Workout.PROGRAMS.some((program) => program.id === id) ? (id ?? null) : null
}

export function currentVdot(): number | null {
  const p = profile()
  return p.raceDistance && p.raceTime ? Zones.vdotFromRace(p.raceDistance, p.raceTime) : null
}

/** Own trainings: plan copies of the Coach are not listed under "Mijn trainingen". */
export const ownTrainings = (): TrainingRecord[] => Store.trainings.all().filter((training) => !training.planId)

/** Runs from the app plus Strava runs (see `Stats.combinedRuns`). */
export const allRuns = (): Run[] => Stats.combinedRuns(Store.history.all(), Store.activities.all())

/** Local calendar day as 'YYYY-MM-DD' (not UTC: late in the evening it would already be "tomorrow"). */
export function isoDay(date: Date = new Date()): string {
  return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function formatDay(iso: string): string {
  const [year = 0, month = 1, day = 1] = iso.split('-').map(Number)
  return new Date(year, month - 1, day).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' })
}

export function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}

export function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
}

/** Segments of the timeline strip: every step a coloured block proportional to its duration. */
export function stripSegments(steps: Pick<FlatStep, 'kind' | 'duration'>[]): { flex: number; color: string }[] {
  const total = steps.reduce((sum, step) => sum + step.duration, 0) || 1
  return steps.map((step) => ({ flex: step.duration / total, color: kindInfo(step.kind).color }))
}

/** The "chips" under a training: time per kind. */
export function summaryChips(training: Pick<Workout.Training, 'items'>): { kind: StepKind; label: string; color: string; duration: string }[] {
  const byKind = Workout.durationByKind(training)
  return (Object.keys(Workout.KINDS) as StepKind[])
    .filter((kind) => byKind[kind])
    .map((kind) => ({ kind, label: Workout.KINDS[kind].label, color: Workout.KINDS[kind].color, duration: Workout.formatDuration(byKind[kind] ?? 0) }))
}

/** Planned days from today on. */
export function upcoming(training: Pick<TrainingRecord, 'plannedDates'>): string[] {
  const today = isoDay()
  return (training.plannedDates ?? []).filter((day) => day >= today)
}

/** Runs of a preset/programme get trainingId 'preset-<presetId>' in the history. */
export const presetTrainingId = (presetId: string): string => `preset-${presetId}`

export function completedPresetIds(): Set<string> {
  return new Set(
    Store.history
      .all()
      .filter((run) => run.completed && run.trainingId)
      .map((run) => run.trainingId as string),
  )
}

export interface PlanSummary {
  id: string
  name: string
  count: number
  finished: number
  first: string | undefined
  last: string | undefined
  next: { d: string; t: TrainingRecord } | undefined
}

/** Custom plans made by the Coach (trainings with a `planId`), grouped per plan. */
export function plansList(): PlanSummary[] {
  const groups: Record<string, TrainingRecord[]> = {}
  for (const training of Store.trainings.all().filter((candidate) => candidate.planId)) {
    const planId = training.planId as string
    ;(groups[planId] ??= []).push(training)
  }
  const done = new Set(Store.history.all().map((run) => `${String(run.trainingId)}|${Stats.dayOf(run.startedAt)}`))
  return Object.entries(groups).map(([id, list]) => {
    const dates = list.flatMap((training) => (training.plannedDates ?? []).map((d) => ({ d, t: training }))).sort((a, b) => a.d.localeCompare(b.d))
    const finished = dates.filter(({ d, t }) => done.has(`${t.id}|${d}`)).length
    const next = dates.find(({ d }) => d >= isoDay())
    return { id, name: (list[0]?.name ?? '').split(':')[0]?.replace(/ wk \d+$/, '') ?? '', count: dates.length, finished, first: dates[0]?.d, last: dates[dates.length - 1]?.d, next }
  })
}

export function daysUntil(iso: string): number {
  return Math.round((Date.parse(iso) - Date.parse(isoDay())) / 86400000)
}

/** "I 4:45–4:55 /km", or only the zone when there is no race time yet. */
export function targetText(target: Step['target'], vdot: number | null): string {
  if (!target || !(target in Workout.TARGETS)) return ''
  const range = vdot ? Zones.trainingPaces(vdot)?.[target] : undefined
  return range ? `${Workout.TARGETS[target].short} · ${Zones.formatRange(range)}` : Workout.TARGETS[target].label
}

export type { Program }

/** Copies a preset or programme training to an own, editable training. Returns the new id, or null for an unknown preset. */
export function copyPreset(presetId: string): string | null {
  const found = Workout.findPreset(presetId)
  if (!found) return null
  const { presetId: _presetId, week: _week, session: _session, ...rest } = found
  return Store.trainings.put(JSON.parse(JSON.stringify(rest)) as Workout.Training).id
}
