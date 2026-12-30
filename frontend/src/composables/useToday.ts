import { allWorkouts, formatDay, isoDay, suggestionQueue } from '@/domain/app-data'
import { secondsOf } from '@/domain/sessions'
import { sportOf, type SportKind } from '@/domain/sport'
import { SPORT_SESSIONS } from '@/domain/sport-sessions'
import { dayOf, plannedDone } from '@/domain/stats'
import { Store, track } from '@/domain/storage'
import type { Run } from '@/domain/types'
import { findPreset, PRESETS, type Training, type TrainingRecord } from '@/domain/workout'

export interface TodayChoice {
  training: Training
  /** Part of the start link: a stored id or `preset:<id>`. */
  ref: string
  label: string
}

/** Anything shorter is a false start, not the training of today. */
const MIN_SECONDS = 600

/** What was done today, latest first. */
function doneToday(): Run[] {
  const today = isoDay()
  return allWorkouts()
    .filter((workout) => dayOf(workout.startedAt) === today && secondsOf(workout) >= MIN_SECONDS)
    .sort((a, b) => b.startedAt - a.startedAt)
}

/**
 * Tells whether a planned training needs no doing any more. Today a run that is not linked to a training also counts for
 * the planned run, as in the week below it; a run that belongs to another training planned today does not.
 */
function finished(): (training: TrainingRecord, day: string) => boolean {
  const today = isoDay()
  const done = plannedDone(Store.history.all())
  const others = Store.trainings.all().filter((training) => training.plannedDates?.includes(today) && done(training, today))
  const ids = new Set(others.flatMap((training) => [training.id, `preset-${training.fromPreset ?? ''}`]))
  const loose = new Set(doneToday().filter((workout) => !ids.has(workout.trainingId ?? '')).map((workout) => sportOf(workout)))
  return (training, day) => done(training, day) || (day === today && loose.has(sportOf(training)))
}

/** The training of this sport that was done today, unless another one is still planned for today. */
export function resultOfToday(sport: SportKind): Run | null {
  track()
  const today = isoDay()
  const isFinished = finished()
  const open = Store.trainings.all().some((training) => sportOf(training) === sport && training.plannedDates?.includes(today) && !isFinished(training, today))
  return open ? null : (doneToday().find((workout) => sportOf(workout) === sport) ?? null)
}

/**
 * What to offer for a sport on the start screen, best first: planned trainings from today on, then (running) the next one
 * of the followed schema and the examples, or (other sports) the ready-made sessions.
 */
export function choicesFor(sport: SportKind): TodayChoice[] {
  track()
  const today = isoDay()
  const done = finished()
  const planned = Store.trainings
    .all()
    .filter((training) => sportOf(training) === sport)
    .flatMap((training) => (training.plannedDates ?? []).filter((day) => day >= today && !done(training, day)).map((day) => ({ training, day })))
    .sort((a, b) => a.day.localeCompare(b.day))
    .slice(0, 3)
    .map(({ training, day }) => ({ training, ref: training.id, label: day === today ? 'Vandaag' : formatDay(day) }))
  if (sport !== 'run') {
    return [...planned, ...SPORT_SESSIONS.filter((session) => session.sport === sport).map((session) => ({ training: session, ref: `preset:${session.presetId}`, label: session.summary ?? '' }))]
  }
  const nextId = suggestionQueue()[0]?.replace('preset:', '')
  const next = nextId ? findPreset(nextId) : null
  const fromSchema = next && planned.length === 0 ? [{ training: next, ref: `preset:${next.presetId}`, label: 'Volgende in je schema' }] : []
  const examples = PRESETS.map((preset) => ({ training: preset, ref: `preset:${preset.presetId}`, label: 'Voorbeeld' }))
  return [...planned, ...fromSchema, ...examples]
}

/** The sport of today's planned training, else of what was done today; running when there is neither. */
export function sportOfToday(): SportKind {
  const today = isoDay()
  const done = finished()
  const planned = Store.trainings.all().filter((item) => item.plannedDates?.includes(today))
  const training = planned.find((item) => !done(item, today)) ?? planned[0]
  const latest = training ?? doneToday()[0]
  return latest ? sportOf(latest) : 'run'
}
