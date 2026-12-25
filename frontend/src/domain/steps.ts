/**
 * Steps per minute and step length from the watch, with advice.
 * No fixed 180 for everybody: only a low cadence at a running pace gets a small raise of 5 percent, which takes load off
 * hip and knee (Heiderscheit et al. 2011, PMID 20581720). What counts as low depends on height: tall runners take fewer
 * steps (Burns et al. 2019, PMID 30543498: 1.2 steps per minute less per cm among 20 elite runners). That group is
 * small and far from everyday running, so half of it is used.
 */
export interface StepStreams {
  t: number[]
  d: number[]
  cad?: (number | null)[] | null
}

export interface StepStats {
  /** Steps per minute, both feet. */
  cadence: number
  /** Metres per step. */
  length: number
  /** Metres per second while stepping. */
  speed: number
  /** Steps per minute per kilometre; a last part shorter than 300 m is left out. */
  perKm: number[]
}

export interface StepAdvice {
  cadence: number
  length: number
  title: string
  text: string
}

const LOW_RUNNING_CADENCE = 168
const REFERENCE_HEIGHT = 1.75
const PER_METRE = 60
const WALKING_GOAL = 120

/** Null when the watch recorded no usable cadence. */
export function stepStats(streams: StepStreams, walking: boolean): StepStats | null {
  const { t, d, cad } = streams
  if (!cad) return null
  let steps = 0
  let seconds = 0
  let metres = 0
  const parts: { steps: number; seconds: number; metres: number }[] = []
  // Strava counts one leg. A figure below this cannot be both feet.
  const known = cad.filter((value): value is number => typeof value === 'number' && value > 20)
  if (known.length < 30) return null
  const mean = known.reduce((sum, value) => sum + value, 0) / known.length
  const factor = mean < (walking ? 80 : 120) ? 2 : 1
  for (let index = 1; index < t.length; index += 1) {
    const value = cad[index]
    const dt = (t[index] ?? 0) - (t[index - 1] ?? 0)
    const dd = (d[index] ?? 0) - (d[index - 1] ?? 0)
    // Standing still and gaps say nothing about the stride.
    if (typeof value !== 'number' || value <= 20 || dt <= 0 || dt > 15 || dd / dt < 0.5) continue
    // Walking breaks in a run would drag the running cadence down.
    if (!walking && value * factor < 130) continue
    const taken = (value * factor * dt) / 60
    steps += taken
    seconds += dt
    metres += dd
    const km = Math.floor((d[index] ?? 0) / 1000)
    const part = (parts[km] ??= { steps: 0, seconds: 0, metres: 0 })
    part.steps += taken
    part.seconds += dt
    part.metres += dd
  }
  if (seconds < 60 || steps === 0) return null
  return {
    cadence: Math.round((steps / seconds) * 60),
    length: metres / steps,
    speed: metres / seconds,
    perKm: parts.filter((part) => part.metres >= 300).map((part) => Math.round((part.steps / part.seconds) * 60)),
  }
}

/** Below this a running cadence is low for somebody of this height (metres, null = unknown). */
export function lowCadence(tall: number | null): number {
  if (tall === null) return LOW_RUNNING_CADENCE
  return Math.round(Math.min(176, Math.max(158, LOW_RUNNING_CADENCE - (tall - REFERENCE_HEIGHT) * PER_METRE)))
}

export function stepAdvice(stats: StepStats, walking: boolean, tall: number | null = null): StepAdvice {
  const { cadence, length, speed, perKm } = stats
  if (walking) {
    if (cadence >= WALKING_GOAL) return { cadence, length, title: 'Stevig doorgewandeld', text: `Met ${String(cadence)} stappen per minuut wandel je stevig door. Houd dit vast.` }
    // Same step, quicker: that is how walking gets faster.
    const goal = Math.min(WALKING_GOAL, cadence + 8)
    return { cadence: goal, length, title: 'Het kan iets vlugger', text: `Je zet ${String(cadence)} stappen per minuut. Ga naar ${String(goal)} en houd je pas even lang. Je armen geven het ritme aan.` }
  }
  if (cadence >= lowCadence(tall)) {
    return { cadence, length, title: `${String(cadence)} is een goede maat`, text: `${String(cadence)} stappen per minuut past bij dit tempo${tall === null ? '' : ' en je lengte'}. Sneller worden komt nu uit kracht in je afzet; je pas wordt dan vanzelf langer.` }
  }
  const goal = Math.round(cadence * 1.05)
  const shorter = Math.round((length - (speed * 60) / goal) * 100)
  const first = perKm[0] ?? cadence
  const last = perKm[perKm.length - 1] ?? cadence
  const fade = first - last > 5 ? ` In de laatste kilometer zakte je naar ${String(last)}; let daar het eerst op.` : ''
  return {
    cadence: goal,
    length: (speed * 60) / goal,
    title: 'Iets vlugger, iets korter',
    text: `Ga naar ${String(goal)} stappen per minuut in hetzelfde tempo. Je pas wordt ${String(shorter)} cm korter en je voet landt dichter onder je lichaam. Dat scheelt belasting op je knieën en heupen.${fade}`,
  }
}
