import { workoutLine } from './app-data'
import { SPORT_NAMES, sportOf } from './sport'
import type { Run } from './types'

const day = new Intl.DateTimeFormat('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Amsterdam' })
/** Lower case and without accents, so "Fôret" is found with "foret". */
const plain = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

/**
 * The trainings that match every word: in the name, note, sport, date or numbers. A word that starts with a digit has to
 * start a number, so "10" finds 10 km and 10 december but not 2010 or 6:10.
 */
export function findWorkouts(runs: Run[], query: string): Run[] {
  const words = plain(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return runs
  return runs.filter((run) => {
    const text = plain([run.name, run.note ?? '', SPORT_NAMES[sportOf(run)], day.format(run.startedAt), workoutLine(run)].join(' '))
    const parts = text.split(/[\s,]+(?!\d)|\s+/)
    return words.every((word) => (/^\d/.test(word) ? parts.some((part) => part.startsWith(word)) : text.includes(word)))
  })
}
