import { stepsForRole, type DuoRole } from './duo'
import type { Runners } from './types'
import { flatten, formatDuration, type FlatStep, type Training } from './workout'
import * as Zones from './zones'

/** Whose phone this is, going by the name of the account. Null as long as nobody filled in who the steadier one is. */
export function roleOf(name: string | undefined, runners: Runners | null | undefined): DuoRole | null {
  if (!runners || !name) return null
  const same = (other: string): boolean => name.trim().toLocaleLowerCase('nl') === other.trim().toLocaleLowerCase('nl')
  return same(runners.steady) ? 'steady' : 'fast'
}

/** A burst this short is a loosener, not an interval. */
const MIN_INTERVAL = 30

const lengthText = (seconds: number): string => (seconds < 60 ? `${String(seconds)} s` : `${seconds % 60 ? formatDuration(seconds) : String(seconds / 60)} min`)

const paceText = (step: FlatStep, vdot: number | null): string => {
  const range = vdot && step.target ? Zones.trainingPaces(vdot)?.[step.target] : undefined
  return range ? ` op ${Zones.formatRange(range)}` : ' in je eigen tempo'
}

/** What this runner does in a training that two run together, with the own pace when it is known, and what follows a fast part. */
export function lineFor(training: Pick<Training, 'items'>, role: DuoRole, vdot: number | null): { does: string; then: string } {
  const steps = stepsForRole(flatten(training), role)
  const fast = steps.filter((step) => step.kind === 'fast' && step.duration >= MIN_INTERVAL)
  const first = fast[0]
  if (first) {
    const same = fast.every((step) => step.duration === first.duration)
    const parts = same ? `${String(fast.length)} × ${lengthText(first.duration)}` : `${String(fast.length)} vlotte stukken`
    return { does: `${parts}${paceText(first, vdot)}`, then: role === 'fast' && steps.some((step) => step.turn) ? 'Daarna terug naar de ander' : 'Daarna rustig door' }
  }
  if (steps.some((step) => step.kind === 'run')) return { does: 'De hele afstand in je eigen tempo', then: '' }
  const bursts = steps.filter((step) => step.kind === 'fast').length
  const times = `${String(bursts)} ${bursts === 1 ? 'versnelling' : 'versnellingen'}`
  const easy = steps.find((step) => step.target === 'easy' && step.kind === 'easy')
  if (role === 'steady') return { does: `Rustig${easy ? paceText(easy, vdot) : ' in je eigen tempo'}`, then: `Met ${times}` }
  return { does: 'Rustig mee met de ander', then: `Met ${times}, daarna terug naar de ander` }
}
