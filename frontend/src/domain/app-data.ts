import { isoDay } from './day'
import { hasDistance, sportOf, type SportKind } from './sport'
import { Store } from './storage'
import * as Stats from './stats'
import type { ProfileRecord, Run } from './types'
import { volume } from './strength'
import * as Workout from './workout'
import type { FlatStep, Program, Step, StepKind, TrainingRecord } from './workout'
import * as Zones from './zones'

export { isoDay }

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

/** A planned copy of a schema training: that one shows in the schema and the planning, so the lists stay short. */
export const isSchemaCopy = (training: Pick<TrainingRecord, 'fromPreset'>): boolean =>
  Workout.PROGRAMS.some((program) => program.trainings.some((item) => item.presetId === training.fromPreset))

/** "Week 2 – Training 1: 6 × 400 m" is too long to read at a glance: what you do, and apart from that where it belongs. */
export function nameParts(name: string): { what: string; where: string } {
  const [, where = '', what = ''] = /^((?:Week \d+ – Training \d+)|(?:.+ wk \d+)): (.+)$/.exec(name) ?? []
  return what ? { what, where: where.replace(' – T', ', t') } : { what: name.replace(/^Week \d+ – (?=Training \d+$)/, ''), where: '' }
}

/** Runs from the app plus Strava runs (see `Stats.combinedRuns`). */
export const allRuns = (): Run[] => Stats.combinedRuns(Store.history.all(), Store.activities.all())

/** Every training of every sport, own and imported. */
export const allWorkouts = (): Run[] => Stats.combinedWorkouts(Store.history.all(), Store.activities.all())

/** What the second runner of a duo training logged: shown in the history, never counted. */
export const companionRuns = (): Run[] => Store.history.all().filter(Stats.isCompanion).map((run) => ({ ...run, sport: sportOf(run) }))

/** Removes a run from the history. When a watch recorded it too, the server must not link that recording to a training again. */
export function removeRun(run: Run): void {
  Store.history.remove(run.id)
  const automatic = `auto-${run.activity?.id ?? ''}`.slice(0, 64)
  if (run.activity && automatic !== run.id) Store.history.remove(automatic)
}

/** Days that count as trained in the planning: a run, or any training started from the app. A loose walk does not tick off a planned run. */
export const trainedDays = (): Set<string> =>
  new Set([...allRuns(), ...Store.history.all().filter((record) => record.trainingId)].map((run) => Stats.dayOf(run.startedAt)))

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
  // On any day: every training of a plan is there once, also when it was done a day later.
  const done = new Set(Store.history.all().map((run) => run.trainingId))
  return Object.entries(groups).map(([id, list]) => {
    const dates = list.flatMap((training) => (training.plannedDates ?? []).map((d) => ({ d, t: training }))).sort((a, b) => a.d.localeCompare(b.d))
    const finished = dates.filter(({ t }) => done.has(t.id)).length
    const next = dates.find(({ d, t }) => d >= isoDay() && !done.has(t.id))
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
  return range ? `${Workout.TARGETS[target].short}, ${Zones.formatRange(range)}` : Workout.TARGETS[target].label
}

export type { Program }

/** Copies a preset or programme training to an own, editable training. Returns the new id, or null for an unknown preset. */
export function copyPreset(presetId: string): string | null {
  const found = Workout.findPreset(presetId)
  if (!found) return null
  const { presetId: _presetId, week: _week, session: _session, ...rest } = found
  return Store.trainings.put(JSON.parse(JSON.stringify(rest)) as Workout.Training).id
}

/** Programmes for the pickers: only the followed one (none = all), plus the programme of an already chosen training. */
export function visiblePrograms(selected?: string): Program[] {
  if (!Store.settings().showSchemas) return []
  const active = activeProgramId()
  if (!active) return Workout.PROGRAMS
  return Workout.PROGRAMS.filter((program) => program.id === active || (selected !== undefined && program.trainings.some((training) => `preset:${training.presetId}` === selected)))
}

/** Planned days stay this long after they passed, for the week overview (planned vs. done). */
export const PLANNED_DAYS_KEPT = 56

/**
 * Plans a training (own id, or `preset:<presetId>` which first becomes an own copy) on a day, optionally with a time.
 * Returns the saved record, or null when the training is unknown.
 */
export function planTraining(ref: string, date: string, time?: string): TrainingRecord | null {
  let record: TrainingRecord | null | undefined
  if (ref.startsWith('preset:')) {
    const presetId = ref.slice(7)
    record = Store.trainings.all().find((training) => training.fromPreset === presetId)
    if (!record) {
      const preset = Workout.findPreset(presetId)
      if (!preset) return null
      const { presetId: _presetId, week: _week, session: _session, summary: _summary, ...rest } = preset
      record = { ...(JSON.parse(JSON.stringify(rest)) as Workout.Training), fromPreset: presetId } as TrainingRecord
    }
  } else record = Store.trainings.get(ref)
  if (!record) return null
  const keepFrom = Stats.addDays(isoDay(), -PLANNED_DAYS_KEPT)
  const dates = [...new Set([...(record.plannedDates ?? []).filter((day) => day >= keepFrom), date])].sort()
  // The time (for the shared calendar) only stays for the days that stay.
  const times = Object.fromEntries(Object.entries(record.plannedTimes ?? {}).filter(([day]) => dates.includes(day) && day !== date))
  if (time) times[date] = time
  else if (time === undefined && record.plannedTimes?.[date]) times[date] = record.plannedTimes[date]
  const { dirty: _dirty, plannedTimes: _times, ...clean } = record as TrainingRecord & { dirty?: boolean }
  return Store.trainings.put({ ...clean, plannedDates: dates, ...(Object.keys(times).length ? { plannedTimes: times } : {}) })
}

/** Removes a training from the planning on one day (with its time). */
export function unplanTraining(id: string, date: string): TrainingRecord | null {
  const record = Store.trainings.get(id)
  if (!record) return null
  const times = Object.fromEntries(Object.entries(record.plannedTimes ?? {}).filter(([day]) => day !== date))
  const { dirty: _dirty, plannedTimes: _times, ...clean } = record as TrainingRecord & { dirty?: boolean }
  return Store.trainings.put({ ...clean, plannedDates: (record.plannedDates ?? []).filter((day) => day !== date), ...(Object.keys(times).length ? { plannedTimes: times } : {}) })
}

export interface MissedTraining {
  id: string
  name: string
  day: string
}

/** Planned days in the past (max 28 days back) without any run that day, oldest first. */
export function missedTrainings(today: string = isoDay()): MissedTraining[] {
  const from = Stats.addDays(today, -28)
  const ran = trainedDays()
  return Store.trainings
    .all()
    .flatMap((record) => (record.plannedDates ?? []).filter((day) => day >= from && day < today && !ran.has(day)).map((day) => ({ id: record.id, name: record.name, day })))
    .sort((a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name, 'nl'))
}

/** Whole weeks needed to move the oldest missed day to today or later (keeps the weekday pattern). */
export function shiftWeeksNeeded(missed: MissedTraining[], today: string = isoDay()): number {
  const first = missed[0]
  if (!first) return 0
  const days = Math.round((Date.parse(today) - Date.parse(first.day)) / 86400000)
  return Math.max(1, Math.ceil(days / 7))
}

/**
 * Moves every planned day from the oldest missed day on (missed and upcoming) `weeks` weeks later, with its time.
 * Days in the past that were run stay. The shared calendar follows from the synced `plannedDates`.
 */
export function shiftPlanning(weeks: number, today: string = isoDay()): number {
  const missed = missedTrainings(today)
  const first = missed[0]
  if (!first || weeks < 1) return 0
  const missedKeys = new Set(missed.map((item) => `${item.id}|${item.day}`))
  let moved = 0
  for (const record of Store.trainings.all()) {
    const days = record.plannedDates ?? []
    const shifts = (day: string): boolean => day >= today || missedKeys.has(`${record.id}|${day}`)
    if (!days.some(shifts)) continue
    const times: Record<string, string> = {}
    const result = new Set<string>()
    for (const day of days) {
      const target = shifts(day) ? Stats.addDays(day, weeks * 7) : day
      if (shifts(day)) moved++
      result.add(target)
      const time = record.plannedTimes?.[day]
      if (time) times[target] = time
    }
    const { dirty: _dirty, plannedTimes: _times, ...clean } = record as TrainingRecord & { dirty?: boolean }
    Store.trainings.put({ ...clean, plannedDates: [...result].sort(), ...(Object.keys(times).length ? { plannedTimes: times } : {}) })
  }
  return moved
}

/** Skips the missed trainings: removes those planned days, the rest of the planning stays. */
export function skipMissed(today: string = isoDay()): number {
  const missed = missedTrainings(today)
  for (const item of missed) unplanTraining(item.id, item.day)
  return missed.length
}

/** "5,2 km, 5:31 /km, 152 bpm" from a matched or imported activity. */
export function activityLine(activity: { distance: number; movingTime: number; avgHr?: number | null; elevation?: number | null }): string {
  const parts: string[] = []
  if (activity.distance) parts.push(Workout.formatDistance(Math.round(activity.distance)))
  const pace = Stats.paceOf(activity.distance, activity.movingTime)
  if (pace) parts.push(`${Zones.formatPace(pace)} /km`)
  if (activity.avgHr) parts.push(`${String(Math.round(activity.avgHr))} bpm`)
  if (activity.elevation && activity.elevation >= 20) parts.push(`${String(Math.round(activity.elevation))} m omhoog`)
  return parts.join(', ')
}

/** "5,2 km, 5:31 /km, 148 bpm" from the manually entered data of a run. */
export function runLine(run: { distance?: number | null; elapsed: number; avgHr?: number | null }): string {
  const parts: string[] = []
  if (run.distance) parts.push(Workout.formatDistance(run.distance))
  const pace = Stats.paceOf(run.distance, run.elapsed)
  if (pace) parts.push(`${Zones.formatPace(pace)} /km`)
  if (run.avgHr) parts.push(`${String(run.avgHr)} bpm`)
  return parts.join(', ')
}

/** Speed in the unit of the sport, from metres per second. */
export function speedText(sport: SportKind, speed: number): string {
  if (sport === 'ride') return `${(speed * 3.6).toFixed(1).replace('.', ',')} km/u`
  if (sport === 'swim') return `${Zones.formatPace(100 / speed)} /100 m`
  return `${Zones.formatPace(1000 / speed)} /km`
}

/** What a training of any sport amounted to; speed is in the unit of the sport. */
export function workoutLine(run: Run): string {
  const sport = sportOf(run)
  if (sport === 'run') return run.activity ? activityLine({ ...run.activity, distance: run.distance ?? 0, avgHr: run.avgHr ?? null }) : runLine(run)
  const parts: string[] = []
  const seconds = run.activity?.movingTime || run.elapsed
  if (run.distance && hasDistance(sport)) {
    parts.push(Workout.formatDistance(Math.round(run.distance)))
    if (seconds > 0) parts.push(speedText(sport, run.distance / seconds))
  }
  if (run.sets?.length) {
    const kg = volume(run.sets)
    parts.push(`${String(run.sets.length)} set${run.sets.length === 1 ? '' : 's'}${kg > 0 ? `, ${Math.round(kg).toLocaleString('nl-NL')} kg verzet` : ''}`)
  }
  if (run.avgHr) parts.push(`${String(Math.round(run.avgHr))} bpm`)
  if (run.activity?.elevation && run.activity.elevation >= 20) parts.push(`${String(Math.round(run.activity.elevation))} m omhoog`)
  return parts.join(', ')
}

/** Week to plan: the coming week on Sunday, otherwise the current one. */
export function planningWeekStart(today: string = isoDay()): string {
  const weekday = new Date(`${today}T00:00:00Z`).getUTCDay()
  return weekday === 0 ? Stats.addDays(today, 1) : Stats.weekStart(today)
}

/**
 * Next trainings to suggest: from the followed programme (without a choice: the one in progress, else Souplesse),
 * without what is done or already planned ahead. The Coach plan is already on dates.
 */
export function suggestionQueue(): string[] {
  if (!Store.settings().showSchemas) return []
  const followed = activeProgramId()
  if (followed === CUSTOM_PROGRAM) return []
  const done = completedPresetIds()
  const plannedPresets = new Set(Store.trainings.all().filter((training) => training.fromPreset && upcoming(training).length).map((training) => training.fromPreset))
  const started = Workout.PROGRAMS.filter((program) => program.trainings.some((training) => done.has(presetTrainingId(training.presetId))) && program.trainings.some((training) => !done.has(presetTrainingId(training.presetId))))
  const program = Workout.PROGRAMS.find((candidate) => candidate.id === followed) ?? started[started.length - 1] ?? Workout.PROGRAMS.find((candidate) => candidate.id === 'souplesse5k') ?? Workout.PROGRAMS[0]
  if (!program) return []
  return program.trainings.filter((training) => !done.has(presetTrainingId(training.presetId)) && !plannedPresets.has(training.presetId)).map((training) => `preset:${training.presetId}`)
}

/** Picker reference of a training: a copy of a preset counts as that preset. */
export const refOf = (training: Pick<TrainingRecord, 'id' | 'fromPreset'>): string => (training.fromPreset ? `preset:${training.fromPreset}` : training.id)

/** "5,2" → 5200 m; empty → null; nonsense → undefined. */
export function parseKm(value: string): number | null | undefined {
  const text = value.trim().replace(',', '.')
  if (!text) return null
  const km = Number(text)
  return Number.isFinite(km) && km >= 0.1 && km <= 200 ? Math.round(km * 1000) : undefined
}

/** Average heart rate 60-230; empty → null; nonsense → undefined. */
export function parseHr(value: string | number): number | null | undefined {
  // A number input bound with v-model gives a number once it holds a value.
  const text = String(value).trim()
  if (!text) return null
  const bpm = Number(text)
  return Number.isInteger(bpm) && bpm >= 60 && bpm <= 230 ? bpm : undefined
}

const KIND_SHORT: Record<StepKind, string> = {
  warmup: 'warming-up', run: 'hardlopen', fast: 'snel', easy: 'dribbel', walk: 'wandelen', rest: 'rust', cooldown: 'cooldown', drill: 'oefening',
}

/** Readable build-up for lists: "6 × (400 m snel + 0:20 rust + 1:40 dribbel), 37 min". Warm-up and cool-down are left out (the total covers them). */
export function describeTraining(training: Pick<Workout.Training, 'items'>): string {
  const amount = (step: Workout.Step): string => (step.distance ? Workout.formatDistance(step.distance) : Workout.formatDuration(step.duration))
  const parts: string[] = []
  for (const item of training.items) {
    if (item.type === 'repeat') parts.push(`${String(item.times)} × (${item.steps.map((step) => `${amount(step)} ${KIND_SHORT[step.kind]}`).join(' + ')})`)
    else if (item.kind !== 'warmup' && item.kind !== 'cooldown') parts.push(`${amount(item)} ${KIND_SHORT[item.kind]}`)
  }
  parts.push(`${String(Math.round(Workout.totalDuration(training) / 60))} min`)
  return parts.join(', ')
}

/** Runs, kilometres and time of the current week (Monday up to and including today). */
export function weekTotals(): { runs: number; km: string; time: string } {
  const start = Stats.weekStart(isoDay())
  const runs = allRuns().filter((run) => Stats.dayOf(run.startedAt) >= start)
  const meters = runs.reduce((sum, run) => sum + (run.distance ?? 0), 0)
  const seconds = runs.reduce((sum, run) => sum + (run.elapsed || 0), 0)
  return { runs: runs.length, km: String(Math.round(meters / 100) / 10).replace('.', ','), time: Workout.formatDuration(seconds) }
}
