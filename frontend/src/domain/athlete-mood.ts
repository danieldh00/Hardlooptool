import type { Freshness } from './condition'
import type { Outside } from './outside'

/** How the athlete on the Dashboard feels, moves and dresses: read from the trainings, last night and the weather. */
export interface AthleteMood {
  walk: boolean
  /** Speed and spring of the movement, 0..1. */
  effort: number
  /** How much body and head hang, 0..1. */
  slump: number
  /** Heavy eyelids, 0..1. */
  sleepy: number
  /** Corners of the mouth, -1..1. */
  smile: number
}
export interface Outfit {
  hat: boolean
  gloves: boolean
  sleeves: boolean
  tights: boolean
}
/** He always runs in his black cap, also in the frost; she wears a knitted hat when it freezes. */
export function headwear(sex: 'm' | 'f', outfit: Outfit): 'cap' | 'knit' | null {
  if (sex === 'm') return 'cap'
  return outfit.hat ? 'knit' : null
}

export interface Sky {
  /** Clouds in front of the sun, 0..1. */
  cover: number
  falling: 'rain' | 'snow' | null
  /** How hard it falls, 0..1. */
  heavy: number
  /** km/h */
  wind: number
  ground: 'green' | 'frost' | 'snow'
  /** Breath shows in the cold. */
  breath: boolean
}

const clamp = (value: number, low = 0, high = 1): number => Math.max(low, Math.min(high, value))
/** Under this score the advice is a day of rest, and the athlete walks. The same border as in `freshness`. */
const WORN_OUT = 28
const RESTED = 75
const SHORT_NIGHT = 6.5

/** `sleep` is last night in hours, when a watch knows it. Without any training history the athlete runs at ease. */
export function moodOf(fresh: Freshness | null, sleep: number | null = null): AthleteMood {
  const sleepy = sleep === null ? 0 : clamp((SHORT_NIGHT - sleep) / 2.5)
  if (!fresh) return { walk: false, effort: 0.55, slump: 0, sleepy, smile: 0 }
  const energy = clamp((fresh.score - WORN_OUT) / (85 - WORN_OUT))
  const walk = fresh.score < WORN_OUT
  return {
    walk,
    effort: 0.2 + 0.6 * energy,
    slump: walk ? clamp(0.7 + (WORN_OUT - fresh.score) / 60) : clamp(0.75 - energy * 1.5),
    sleepy: Math.max(sleepy, walk ? 0.6 : clamp(0.45 - energy)),
    smile: clamp(energy * 2 - 1, -1, 1) - sleepy * 0.5,
  }
}

/** Running clothes for how cold it feels, with the same borders as the advice on Plan (`clothing` in weather.ts). */
export function outfitFor(outside: Outside | null): Outfit {
  if (!outside) return { hat: false, gloves: false, sleeves: false, tights: false }
  const { temperature, feels } = outside
  return { hat: feels < 0 || temperature <= 0, gloves: feels < 6, sleeves: feels < 14, tights: feels < 11 }
}

const SNOW = [71, 73, 75, 77, 85, 86]
const HARD = [65, 67, 75, 82, 86, 95, 96, 99]
const LIGHT = [51, 53, 56, 61, 66, 71, 77, 80, 85]

export function skyOf(outside: Outside | null): Sky {
  if (!outside) return { cover: 0, falling: null, heavy: 0, wind: 0, ground: 'green', breath: false }
  const { code, temperature, wind, snow } = outside
  const falling = SNOW.includes(code) ? 'snow' : code >= 51 ? 'rain' : null
  return {
    cover: falling ? 0.9 : code >= 45 ? 0.95 : [0, 0.15, 0.4, 0.8][code] ?? 0.4,
    falling,
    heavy: !falling ? 0 : HARD.includes(code) ? 1 : LIGHT.includes(code) ? 0.35 : 0.65,
    wind,
    ground: snow ? 'snow' : temperature <= 0 ? 'frost' : 'green',
    breath: temperature <= 7,
  }
}

const degrees = (value: number): string => `${value < 0 ? 'min ' : ''}${String(Math.abs(value))} ${Math.abs(value) === 1 ? 'graad' : 'graden'}`
const clock = (hours: number): string => `${String(Math.floor(Math.round(hours * 60) / 60))}:${String(Math.round(hours * 60) % 60).padStart(2, '0')}`

/** Why the athlete looks like this, in one or two short sentences; empty when there is nothing to tell. */
export function moodText(mood: AthleteMood, fresh: Freshness | null, outside: Outside | null, sleep: number | null = null, sex: 'm' | 'f' = 'f'): string {
  const lines: string[] = []
  if (sleep !== null && mood.sleepy > 0 && sleep < SHORT_NIGHT) lines.push(`Je sliep maar ${clock(sleep)} uur en dat zie je.`)
  else if (fresh && mood.walk) lines.push('Je atleet is moe en wandelt.')
  else if (fresh && mood.slump > 0.25) lines.push('Je atleet voelt de laatste trainingen nog.')
  else if (fresh && fresh.score >= RESTED) lines.push('Je atleet is uitgerust en loopt vlot.')
  if (outside) {
    const outfit = outfitFor(outside)
    const { gloves, sleeves, tights } = outfit
    const wear = headwear(sex, outfit) === 'knit' ? 'muts en handschoenen' : gloves ? 'handschoenen en lange tight' : tights ? 'lange tight' : sleeves ? 'lange mouwen' : 'korte broek en shirt'
    lines.push(`Het voelt als ${degrees(outside.feels)}: ${wear}.`)
  }
  return lines.join(' ')
}
