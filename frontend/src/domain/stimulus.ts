import type { Streams } from './analysis'

/**
 * Whether a training was hard enough to get fitter from, and not harder than needed. Measured against the own maximum heart
 * rate, so two people of a different level can both get a good one out of the same training.
 *
 * Limits and dose are from the American College of Sports Medicine (Garber et al. 2011): moderate from 64% of the maximum heart
 * rate, vigorous from 76%, and per training 30 minutes moderate or 20 minutes vigorous or a mix. A vigorous minute therefore
 * counts for one and a half. Where a training gets too hard is not in there; twenty minutes above 90% is a choice of this app.
 */
export type StimulusLevel = 'light' | 'good' | 'hard'

export interface Stimulus {
  level: StimulusLevel
  /** Seconds below moderate, moderate and vigorous. */
  easy: number
  moderate: number
  vigorous: number
}

export const MODERATE = 0.64
export const VIGOROUS = 0.76
const VERY_HARD = 0.9
const DOSE = 30 * 60
const VIGOROUS_WEIGHT = 1.5
const TOO_LONG_VERY_HARD = 20 * 60
/** The Apple Watch measures every few seconds, up to about twenty; a longer silence is a pause. */
const MAX_GAP = 30
/** With less than this share of the training measured the minutes say too little. */
const MIN_MEASURED = 0.6

/** Null without a maximum heart rate, or with too few heart rates to judge by. */
export function stimulusOf(streams: Streams, heartMax: number | null | undefined): Stimulus | null {
  const { t, hr } = streams
  if (!heartMax || !hr) return null
  let easy = 0
  let moderate = 0
  let vigorous = 0
  let veryHard = 0
  for (let i = 1; i < t.length; i++) {
    const seconds = (t[i] ?? 0) - (t[i - 1] ?? 0)
    const beats = hr[i]
    if (!beats || seconds <= 0 || seconds > MAX_GAP) continue
    const share = beats / heartMax
    if (share >= VIGOROUS) vigorous += seconds
    else if (share >= MODERATE) moderate += seconds
    else easy += seconds
    if (share >= VERY_HARD) veryHard += seconds
  }
  const measured = easy + moderate + vigorous
  if (measured === 0 || measured < ((t[t.length - 1] ?? 0) - (t[0] ?? 0)) * MIN_MEASURED) return null
  const level = veryHard > TOO_LONG_VERY_HARD ? 'hard' : moderate + vigorous * VIGOROUS_WEIGHT >= DOSE ? 'good' : 'light'
  return { level, easy, moderate, vigorous }
}

const WORDS: Record<StimulusLevel, string> = { light: 'een lichte prikkel', good: 'een goede prikkel', hard: 'een zware prikkel' }

/** The answer for both in one sentence; `names` as they stand on the screen. */
export function stimulusTitle(people: { name: string; level: StimulusLevel }[]): string {
  const [first, second] = people
  if (!first) return ''
  if (!second) return `${first.name} kreeg ${WORDS[first.level]}`
  return first.level === second.level ? `Jullie kregen allebei ${WORDS[first.level]}` : `${first.name} kreeg ${WORDS[first.level]}, ${second.name.replace(/^(Jij|De ander)$/, (name) => name.toLowerCase())} ${WORDS[second.level]}`
}

/** What to change next time, or null when nothing needs to change. */
export function stimulusAdvice(level: StimulusLevel, duo: boolean): string | null {
  if (level === 'good') return null
  if (level === 'hard') return duo ? 'Lang boven 90% van het maximum. Loop de vlotte stukken de volgende keer rustiger.' : 'Lang boven 90% van het maximum. Doe het de volgende keer rustiger aan.'
  return duo ? 'Prima als rustige dag. Voor meer effect: loop de vlotte stukken iets sneller of doe er een paar extra.' : 'Prima als rustige dag. Voor meer effect: ga iets langer of iets sneller.'
}
