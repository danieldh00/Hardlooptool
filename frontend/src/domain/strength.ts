import type { HistoryRecord, StrengthSet } from './types'
import type { FlatStep } from './workout'

/** Sets and repetitions: what you lifted last time, and whether you get stronger. */

/** The set a live training is asking about: the exercise going on, or the one just finished while you rest. */
export function setIndexAt(steps: { kind: FlatStep['kind'] | 'ready' }[], index: number): number | null {
  const step = steps[index]
  if (!step) return null
  if (step.kind === 'drill') return index
  if (step.kind !== 'rest') return null
  for (let i = index - 1; i >= 0; i--) if (steps[i]?.kind === 'drill') return i
  return null
}

const key = (exercise: string): string => exercise.trim().toLowerCase()
const strengthRecords = (history: HistoryRecord[]): HistoryRecord[] => history.filter((record) => !record.deleted && record.sets?.length).sort((a, b) => a.startedAt - b.startedAt)

/** The latest set of an exercise, to start the next one with. */
export function lastSet(history: HistoryRecord[], exercise: string): StrengthSet | null {
  const all = strengthRecords(history).flatMap((record) => record.sets ?? [])
  return all.reverse().find((set) => key(set.exercise) === key(exercise)) ?? null
}

/** Estimated weight you could lift once (Epley). Above twelve repetitions the formula says little, so it stops counting there. */
export const oneRep = (set: StrengthSet): number => (set.kg === null ? 0 : set.reps === 1 ? set.kg : set.kg * (1 + Math.min(set.reps, 12) / 30))

export const formatKg = (kg: number): string => `${String(Math.round(kg * 100) / 100).replace('.', ',')} kg`
export const formatSet = (set: StrengthSet): string => (set.kg === null ? `${String(set.reps)} keer` : `${String(set.reps)} x ${formatKg(set.kg)}`)

export interface ExerciseProgress {
  exercise: string
  /** Weighted exercises count in estimated kg for one repetition, others in repetitions. */
  weighted: boolean
  best: { set: StrengthSet; at: number }
  /** One point per training: the best set of that day. */
  points: { at: number; value: number }[]
  last: { sets: StrengthSet[]; at: number }
}

/** Per exercise the best set and the line through time; the most trained exercise first. */
export function exerciseProgress(history: HistoryRecord[]): ExerciseProgress[] {
  const found = new Map<string, { at: number; sets: StrengthSet[] }[]>()
  for (const record of strengthRecords(history)) {
    const today = new Map<string, StrengthSet[]>()
    for (const set of record.sets ?? []) today.set(key(set.exercise), [...(today.get(key(set.exercise)) ?? []), set])
    for (const [name, sets] of today) found.set(name, [...(found.get(name) ?? []), { at: record.startedAt, sets }])
  }
  const out: ExerciseProgress[] = []
  for (const days of found.values()) {
    const last = days[days.length - 1]
    if (!last) continue
    const weighted = days.some((day) => day.sets.some((set) => set.kg !== null))
    const value = (set: StrengthSet): number => (weighted ? oneRep(set) : set.reps)
    const top = (sets: StrengthSet[]): StrengthSet => sets.reduce((a, b) => (value(b) > value(a) ? b : a))
    const best = days.map((day) => ({ set: top(day.sets), at: day.at })).reduce((a, b) => (value(b.set) > value(a.set) ? b : a))
    out.push({ exercise: last.sets[0]?.exercise ?? '', weighted, best, points: days.map((day) => ({ at: day.at, value: value(top(day.sets)) })).filter((point) => point.value > 0), last })
  }
  return out.sort((a, b) => b.points.length - a.points.length || a.exercise.localeCompare(b.exercise, 'nl'))
}

/** Weight moved in total: repetitions times kg. */
export const volume = (sets: StrengthSet[] | null | undefined): number => (sets ?? []).reduce((sum, set) => sum + set.reps * (set.kg ?? 0), 0)
