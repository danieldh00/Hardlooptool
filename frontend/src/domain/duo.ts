import type { FlatStep, Item, Kind, Preset, Step, TargetKey, Training } from './workout'

/**
 * Running together at a different level. Every training of the Souplesse schemas is one, and so are the older loose duo
 * trainings (`DUO_SESSIONS`), which are no longer offered. Every step lasts equally long for both, so the phones stay in step
 * without a connection; only what you do in a step differs. The training holds the steps of the fastest runner
 * (`fast`), the other (`steady`) gets their own version of some steps, see `OWN_STEPS`.
 *
 * Why the runners meet again: after a fast part of T seconds the gap is T x (difference in speed). At 4:00 against
 * 5:30 per km that is some 70 m after one minute. The fast runner jogs back while the other keeps moving forward, which
 * closes it in about 20 seconds. Recovery follows the Souplesse method (same distance as the interval, 8:45 per km), so
 * it is always long enough. Out and back needs no meeting point: whoever is ahead at the turn is behind by as much.
 */
export type DuoRole = 'fast' | 'steady'

const DUO_PREFIX = 'duo-'

// The base labels are stored in planned copies and are the key to the other runner's version: never change one,
// add a new label next to it. A label the user rewrote is simply the same for both.
const BACK = 'Keer om, dribbel terug'
const OUT_AND_BACK = 'Keer om, vlot terug'
const ALONE_OUT = 'In je eigen tempo heen'
const ALONE_BACK = 'Keer om, eigen tempo terug'

// The trainings of the Souplesse schemas are stored as one runner does them. When two run together, `STEP_VERSIONS` and
// `stepsForRole` give the steps below; their labels are in the log of a finished run, so they never change either.
const WALK_BACK = 'Keer om en wandel terug'
const JOG_BACK = 'Dribbel terug, dan samen verder'
const FETCH = 'Keer om naar de ander, dan samen rustig'
const TOGETHER_EASY = 'Samen rustig, praten lukt'

/** Steps where the other runner does something else. */
const OWN_STEPS: Record<string, { kind: Kind; label: string }> = {
  [BACK]: { kind: 'easy', label: 'Herstel: wandel en dribbel door' },
  [ALONE_OUT]: { kind: 'cooldown', label: 'Rustig uitlopen' },
  [ALONE_BACK]: { kind: 'walk', label: 'Wandelen of rekken' },
  [WALK_BACK]: { kind: 'walk', label: 'Herstel: wandel rustig door' },
  [JOG_BACK]: { kind: 'easy', label: 'Herstel: dribbel rustig door' },
  [FETCH]: { kind: 'easy', label: TOGETHER_EASY },
}
const TURNS: Record<DuoRole, string[]> = { fast: [BACK, OUT_AND_BACK, ALONE_BACK, WALK_BACK, FETCH], steady: [OUT_AND_BACK] }

/** Stored label of a Souplesse step => what the fastest runner does when running together. */
const STEP_VERSIONS: Record<string, string> = {
  'Rustig inlopen': 'Samen inlopen',
  'Rustig uitlopen': 'Samen uitlopen',
  'Herstel: eerst wandelen, dan dribbelen': BACK,
  Wandelen: WALK_BACK,
  Dribbelen: JOG_BACK,
  'Rustig lopen': TOGETHER_EASY,
}
const INTERVAL = /^Snel & ontspannen \(~(\d+) m\)$/
const SHORT_BURST = 'Versnelling (geen sprint)'
/** The race of the Coach's own plan. Everyone runs that for themselves. */
export const RACE_LABEL = 'Wedstrijd'
const intervalTarget = (meters: number): TargetKey => (meters <= 200 ? 'sp200' : meters <= 400 ? 'sp400' : 'sp800')

/** The pace a step asks for. The fixed Souplesse schema stores only distance and time, so there it follows from the label. */
export function targetOf(step: { label?: string; target?: string }): TargetKey | undefined {
  const interval = INTERVAL.exec(step.label ?? '')?.[1]
  return (step.target as TargetKey | undefined) ?? (interval ? intervalTarget(Number(interval)) : undefined)
}

/** The training without distances. The Watch ends a step on its distance, while the phones of two runners go by the time. */
export function byTime<T extends Pick<Training, 'items'>>(training: T): T {
  const timed = ({ distance: _distance, ...rest }: Step): Step => rest
  return { ...training, items: training.items.map((item) => (item.type === 'repeat' ? { ...item, steps: item.steps.map(timed) } : timed(item))) }
}

/**
 * A Souplesse step as the fastest runner does it next to the other. Distances go: the step lasts equally long for both, so
 * they cover a different distance. A quiet part has no target for the fastest: the other sets the pace.
 */
function together(step: FlatStep, previous: FlatStep | undefined): FlatStep {
  const interval = INTERVAL.exec(step.label)?.[1]
  const { distance: _distance, target, ...rest } = step
  if (interval) return { ...rest, label: 'Snel & ontspannen, eigen tempo', target: targetOf(step) }
  if (step.label === SHORT_BURST) return { ...rest, target: 'sp200' }
  // After a fast part there is a gap to close; without one (race day) it is a plain walk.
  const afterFast = previous?.kind === 'fast' || previous?.label === 'Wandelen'
  if ((step.label === 'Wandelen' || step.label === 'Dribbelen') && !afterFast) return step
  if (step.label === 'Rustig lopen' && afterFast) return { ...rest, label: FETCH }
  const label = STEP_VERSIONS[step.label]
  return label ? { ...rest, label } : step
}

const step = (kind: Kind, duration: number, label: string, target?: TargetKey): Step => ({ type: 'step', kind, duration, label, ...(target ? { target } : {}) })
const repeat = (times: number, ...steps: Step[]): Item => ({ type: 'repeat', times, steps })
const warmup = step('warmup', 600, 'Samen inlopen')
const cooldown = step('cooldown', 300, 'Samen uitlopen')

const BACK_NOTES =
  'Loop het vlotte stuk allebei in je eigen tempo, snel maar ontspannen. Daarna keert de snelste om en dribbelt terug, terwijl de ander rustig doorloopt. Zodra jullie elkaar tegenkomen gaan jullie samen verder. Kies een recht en rustig pad en blijf binnen zicht.'
const OUT_NOTES =
  'Loop allebei in je eigen tempo heen en keer om op het signaal. Loop even snel terug, dan komen jullie ongeveer tegelijk weer bij het begin aan. Wie het laatst terug is begon te snel. Daarna herstellen jullie samen.'

/** Never rename a presetId: finished trainings refer to it. No distances: the Apple Watch would end a step on them, and the runners would drift apart. */
export const DUO_SESSIONS: Preset[] = [
  {
    presetId: 'duo-terug-1',
    name: 'Samen 8 × 1 minuut',
    summary: 'De snelste dribbelt steeds terug',
    notes: BACK_NOTES,
    items: [warmup, repeat(8, step('fast', 60, 'Vlot, ieder je eigen tempo', 'sp200'), step('easy', 105, BACK)), cooldown],
  },
  {
    presetId: 'duo-terug-2',
    name: 'Samen 6 × 2 minuten',
    summary: 'De snelste dribbelt steeds terug',
    notes: BACK_NOTES,
    items: [warmup, repeat(6, step('fast', 120, 'Vlot, ieder je eigen tempo', 'sp400'), step('easy', 210, BACK)), cooldown],
  },
  {
    presetId: 'duo-heen-terug-1',
    name: 'Samen 6 × heen en terug, kort',
    summary: 'Een minuut heen, een minuut terug',
    notes: OUT_NOTES,
    items: [warmup, repeat(6, step('fast', 60, 'Vlot heen', 'sp400'), step('fast', 60, OUT_AND_BACK, 'sp400'), step('easy', 210, 'Samen wandelen en dribbelen')), cooldown],
  },
  {
    presetId: 'duo-heen-terug-2',
    name: 'Samen 4 × heen en terug, lang',
    summary: 'Twee minuten heen, twee minuten terug',
    notes: OUT_NOTES,
    items: [warmup, repeat(4, step('fast', 120, 'Vlot heen', 'sp800'), step('fast', 120, OUT_AND_BACK, 'sp800'), step('easy', 420, 'Samen wandelen en dribbelen')), cooldown],
  },
  {
    presetId: 'duo-duurloop-1',
    name: 'Samen rustig, daarna een extra stuk',
    summary: 'Voor de snelste 12 minuten extra',
    notes:
      'Loop samen in het tempo van de rustigste loper. Praten moet voor jullie allebei makkelijk gaan. Elke 5 minuten komt er een versnelling van 20 seconden, geen sprint. Daarna loopt de snelste nog 6 minuten heen en 6 minuten terug, terwijl de ander uitloopt en rekt.',
    items: [
      warmup,
      repeat(4, step('easy', 280, 'Samen rustig, praten lukt', 'easy'), step('fast', 20, 'Versnelling, geen sprint', 'sp200')),
      step('run', 360, ALONE_OUT, 'easy'),
      step('run', 360, ALONE_BACK, 'easy'),
      step('cooldown', 180, 'Samen uitwandelen'),
    ],
  },
]

type Origin = Pick<Training, 'fromPreset' | 'planId'> & { presetId?: string }

/** One of the older loose duo trainings, or an own copy of one. */
export const isLooseDuo = (training: Origin): boolean => (training.presetId ?? training.fromPreset ?? '').startsWith(DUO_PREFIX)

/** True for a training that two run together: all of the Souplesse schemas, the Coach's own plan and the loose ones. */
export const isDuo = (training: Origin): boolean =>
  isLooseDuo(training) || /^sp5k2?-/.test(training.presetId ?? training.fromPreset ?? '') || training.planId !== undefined

/** The steps as this runner does them; `turn` marks a turn, which gets its own signal. */
export function stepsForRole(steps: FlatStep[], role: DuoRole): (FlatStep & { turn?: true })[] {
  if (steps.some((item) => item.label === RACE_LABEL)) return steps
  return steps.map((stored, index) => {
    const item = together(stored, steps[index - 1])
    const turn = TURNS[role].includes(item.label) ? { turn: true as const } : {}
    const own = role === 'steady' ? OWN_STEPS[item.label] : undefined
    // The quiet parts go at the pace of this runner.
    if (role === 'steady' && (item.label === TOGETHER_EASY || item.label === FETCH)) return { ...item, ...own, target: 'easy' }
    if (!own) return { ...item, ...turn }
    const { target: _target, ...rest } = item
    return { ...rest, ...own, ...turn }
  })
}

const HALF_MINUTE = 30_000
/** Time to put the phone away. */
const MIN_LEAD = 10_000

/**
 * Both phones start on the next half minute of the clock. Phones keep their clock right by themselves, so two taps
 * shortly after each other give the same start, also without reception.
 */
export function sharedStart(now: number): number {
  return Math.ceil((now + MIN_LEAD) / HALF_MINUTE) * HALF_MINUTE
}
