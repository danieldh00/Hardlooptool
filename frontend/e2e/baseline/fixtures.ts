/**
 * Fixed fixtures for the visual baseline. The same data is served to the old app and to the new SPA,
 * so differences in a screenshot can only come from the code.
 */

/** Frozen "now": Thursday 10 December 2026, 12:00 Europe/Amsterdam. */
export const FIXED_NOW = new Date('2026-12-10T12:00:00+01:00')

const DAY = 24 * 3600 * 1000
const at = (daysAgo: number, hour: number, minute = 0): number => {
  const day = new Date(FIXED_NOW.getTime() - daysAgo * DAY)
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(day)
  return new Date(`${ymd}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+01:00`).getTime()
}
const ymdOffset = (days: number): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date(FIXED_NOW.getTime() + days * DAY))

const base = (id: string, updatedAt: number) => ({ id, updatedAt, dirty: false })

export const trainings = [
  {
    ...base('t-interval-400', 1_780_000_000_000),
    name: '6 x 400 m',
    notes: 'Snel maar ontspannen.',
    items: [
      { type: 'step', kind: 'warmup', duration: 600 },
      {
        type: 'repeat',
        times: 6,
        steps: [
          { kind: 'run', duration: 100, distance: 400 },
          { kind: 'walk', duration: 90 },
        ],
      },
      { type: 'step', kind: 'cooldown', duration: 300 },
    ],
    plannedDates: [ymdOffset(0), ymdOffset(3)],
    plannedTimes: { [ymdOffset(0)]: '18:30' },
  },
  {
    ...base('t-duurloop', 1_780_000_001_000),
    name: 'Rustige duurloop',
    items: [{ type: 'step', kind: 'run', duration: 2400 }],
    plannedDates: [ymdOffset(2)],
  },
  {
    ...base('t-wissel', 1_780_000_002_000),
    name: 'Wisselduurloop',
    items: [
      { type: 'step', kind: 'warmup', duration: 300 },
      {
        type: 'repeat',
        times: 4,
        steps: [
          { kind: 'run', duration: 300 },
          { kind: 'walk', duration: 60 },
        ],
      },
    ],
  },
]

export const history = [
  {
    ...base('h-1', at(1, 18)),
    trainingId: 't-interval-400',
    name: '6 x 400 m',
    startedAt: at(1, 18),
    elapsed: 1790,
    planned: 1800,
    completed: true,
    rpe: 7,
    note: 'Benen voelden zwaar.',
    painArea: 'kuit',
    painLevel: 2,
    distance: 5200,
    avgHr: 158,
  },
  {
    ...base('h-2', at(4, 7, 30)),
    trainingId: 't-duurloop',
    name: 'Rustige duurloop',
    startedAt: at(4, 7, 30),
    elapsed: 2400,
    planned: 2400,
    completed: true,
    rpe: 4,
    note: null,
    painArea: null,
    painLevel: null,
    distance: 6100,
    avgHr: 142,
  },
  {
    ...base('h-3', at(8, 19)),
    trainingId: null,
    name: 'Training',
    startedAt: at(8, 19),
    elapsed: 900,
    planned: 1800,
    completed: false,
    rpe: null,
    note: null,
    painArea: null,
    painLevel: null,
    distance: null,
    avgHr: null,
  },
]

export const profile = [
  {
    ...base('athlete', 1_780_000_003_000),
    raceDistance: 5000,
    raceTime: 1980,
    maxHr: 190,
    restHr: 52,
    goalDistance: 5000,
    goalTime: 1800,
    goalName: 'Eerste 5 km onder 30 min',
    goalDate: ymdOffset(60),
    raceDate: ymdOffset(-30),
    daysPerWeek: 2,
    activeProgram: null,
  },
]

export const activities = [
  {
    id: 'strava-1001',
    updatedAt: 1_780_000_004_000,
    name: 'Ochtendloop',
    sport: 'Run',
    source: 'strava',
    startedAt: at(4, 7, 28),
    distance: 6120,
    movingTime: 2395,
    elapsedTime: 2410,
    elevation: 14,
    avgHr: 143,
    maxHr: 161,
    gearId: null,
    laps: null,
    bestEfforts: null,
    detail: null,
  },
]

export const snapshot = { trainings, history, profile, activities }
