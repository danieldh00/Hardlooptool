import { formatDay, isoDay, suggestionQueue } from '@/domain/app-data'
import { sportOf, type SportKind } from '@/domain/sport'
import { SPORT_SESSIONS } from '@/domain/sport-sessions'
import { plannedDone } from '@/domain/stats'
import { Store, track } from '@/domain/storage'
import { findPreset, PRESETS, type Training } from '@/domain/workout'

export interface TodayChoice {
  training: Training
  /** Part of the start link: a stored id or `preset:<id>`. */
  ref: string
  label: string
}

/**
 * What to offer for a sport on the start screen, best first: planned trainings from today on, then (running) the next one
 * of the followed schema and the examples, or (other sports) the ready-made sessions.
 */
export function choicesFor(sport: SportKind): TodayChoice[] {
  track()
  const today = isoDay()
  const done = plannedDone(Store.history.all())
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

/** The sport of today's planned training; running when nothing is planned today. */
export function sportOfToday(): SportKind {
  const today = isoDay()
  const done = plannedDone(Store.history.all())
  const planned = Store.trainings.all().filter((item) => item.plannedDates?.includes(today))
  const training = planned.find((item) => !done(item, today)) ?? planned[0]
  return training ? sportOf(training) : 'run'
}
