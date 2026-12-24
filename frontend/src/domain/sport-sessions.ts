import type { SportKind } from './sport'
import type { Item, Kind, Preset, Step } from './workout'

/** Ready-made sessions for the sports besides running. Never rename a presetId: finished sessions refer to it. */
const step = (kind: Kind, minutes: number, label: string): Step => ({ type: 'step', kind, duration: Math.round(minutes * 60), label })
const repeat = (times: number, ...steps: Step[]): Item => ({ type: 'repeat', times, steps })

export const SPORT_SESSIONS: (Preset & { sport: SportKind })[] = [
  {
    presetId: 'ride-tempo-1',
    sport: 'ride',
    name: 'Tempoblokken',
    summary: 'Drie keer acht minuten stevig',
    notes: 'Fiets de blokken stevig, maar zo dat je ze alle drie even hard kunt rijden. Tussendoor licht verzet, benen los.',
    items: [step('warmup', 12, 'Inrijden'), repeat(3, step('fast', 8, 'Tempo'), step('easy', 4, 'Uitbollen')), step('cooldown', 8, 'Uitrijden')],
  },
  {
    presetId: 'ride-rustig-1',
    sport: 'ride',
    name: 'Rustige rit',
    summary: 'Een uur ontspannen fietsen',
    notes: 'Praten moet de hele rit lukken. Liever licht trappen dan hard duwen.',
    items: [step('warmup', 10, 'Inrijden'), step('run', 42, 'Rustig doorfietsen'), step('cooldown', 8, 'Uitrijden')],
  },
  {
    presetId: 'swim-blokken-1',
    sport: 'swim',
    name: 'Vlotte blokken',
    summary: 'Zes keer twee minuten vlot',
    notes: 'Zwem de blokken vlot en blijf lang in het water liggen. Leg je telefoon op de kant met het geluid aan, of volg de klok van het bad.',
    items: [step('warmup', 8, 'Inzwemmen'), repeat(6, step('fast', 2, 'Vlot'), step('rest', 1, 'Rust aan de kant')), step('cooldown', 6, 'Uitzwemmen')],
  },
  {
    presetId: 'swim-techniek-1',
    sport: 'swim',
    name: 'Rustig en lang',
    summary: 'Techniek en adem',
    notes: 'Tel je slagen per baan en probeer het met één minder. Adem onder water helemaal uit.',
    items: [step('warmup', 6, 'Inzwemmen'), repeat(3, step('drill', 4, 'Techniek'), step('run', 4, 'Rustig zwemmen')), step('cooldown', 5, 'Uitzwemmen')],
  },
  {
    presetId: 'walk-stevig-1',
    sport: 'walk',
    name: 'Stevig doorstappen',
    summary: 'Drie vlotte stukken',
    notes: 'In de vlotte stukken mag je iets gaan hijgen. Neem kleinere passen en gebruik je armen.',
    items: [step('warmup', 8, 'Rustig begin'), repeat(3, step('fast', 8, 'Stevig doorstappen'), step('walk', 4, 'Rustig wandelen')), step('cooldown', 6, 'Uitwandelen')],
  },
  {
    presetId: 'walk-lang-1',
    sport: 'walk',
    name: 'Lange wandeling',
    summary: 'Anderhalf uur op pad',
    notes: 'Kies een tempo dat je uren volhoudt. Neem water mee.',
    items: [step('warmup', 10, 'Rustig begin'), step('walk', 72, 'Wandelen'), step('cooldown', 8, 'Rustig uitlopen')],
  },
  {
    presetId: 'strength-kettlebell-1',
    sport: 'strength',
    name: 'Kettlebell-basis',
    summary: 'Vijf ronden met drie oefeningen',
    notes: 'Kies een gewicht waarmee je de hele minuut netjes blijft bewegen. Bij de swing komt de kracht uit je heupen, niet uit je armen. Stop bij pijn in je rug.',
    items: [
      step('warmup', 5, 'Losmaken'),
      repeat(5, step('drill', 0.75, 'Swings'), step('rest', 0.5, 'Rust'), step('drill', 0.75, 'Squat'), step('rest', 0.5, 'Rust'), step('drill', 0.75, 'Roeien'), step('rest', 1.5, 'Rust')),
      step('cooldown', 5, 'Uitademen'),
    ],
  },
  {
    presetId: 'strength-lopers-1',
    sport: 'strength',
    name: 'Kracht voor benen',
    summary: 'Zonder gewicht, voor lopers en fietsers',
    notes: 'Rustig zakken, vlot omhoog. Doe links en rechts evenveel.',
    items: [
      step('warmup', 4, 'Losmaken'),
      repeat(4, step('drill', 0.75, 'Uitvalspas'), step('rest', 0.5, 'Rust'), step('drill', 0.75, 'Kuiten heffen'), step('rest', 0.5, 'Rust'), step('drill', 0.75, 'Bruggetje'), step('rest', 1, 'Rust')),
      step('cooldown', 4, 'Rekken'),
    ],
  },
  {
    presetId: 'mobility-avond-1',
    sport: 'mobility',
    name: 'Avondflow',
    summary: 'Twintig minuten losser worden',
    notes: 'Beweeg op je adem en forceer niets. Rekken mag trekken, nooit pijn doen.',
    items: [step('warmup', 3, 'Aankomen'), step('drill', 3, 'Kat en koe'), step('drill', 4, 'Uitvalspas links en rechts'), step('drill', 4, 'Krijger drie'), step('drill', 3, 'Heupen openen'), step('cooldown', 3, 'Loslaten')],
  },
  {
    presetId: 'mobility-heupen-1',
    sport: 'mobility',
    name: 'Heupen en enkels',
    summary: 'Tien minuten na het lopen',
    notes: 'Fijn na een duurloop. Blijf doorademen en neem de tijd per kant.',
    items: [step('warmup', 1, 'Aankomen'), step('drill', 2, 'Heupbuigers'), step('drill', 2, 'Diepe hurkzit'), step('drill', 2, 'Kuiten en enkels'), step('drill', 2, 'Bilspieren'), step('cooldown', 1, 'Loslaten')],
  },
]
