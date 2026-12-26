import { isSport, type SportKind } from './sport'
import { DUO_SESSIONS } from './duo'
import { SPORT_SESSIONS } from './sport-sessions'

// Trainingsmodel: gedeeld tussen de browser (als gewoon <script>, zet
// `window.Workout`) en de backend (`require()` vanuit backend/src/store.js).
// Geen afhankelijkheden, geen DOM -- alleen pure functies, zodat de server
// exact dezelfde validatie doet als de editor en de tests beide kanten dekken.

export type Kind = 'warmup' | 'run' | 'fast' | 'easy' | 'walk' | 'rest' | 'cooldown' | 'drill'
export type TargetKey = 'easy' | 'marathon' | 'threshold' | 'interval' | 'repetition' | 'sp200' | 'sp400' | 'sp800'

export interface Step {
  type: 'step'
  kind: Kind
  duration: number
  label?: string
  distance?: number
  target?: TargetKey
}

export interface Repeat {
  type: 'repeat'
  times: number
  steps: Step[]
}

export type Item = Step | Repeat

/** A training as stored (own training, preset or plan copy). */
export interface Training {
  name: string
  items: Item[]
  notes?: string
  fromPreset?: string
  planId?: string
  plannedDates?: string[]
  plannedTimes?: Record<string, string>
  /** Missing means run. */
  sport?: SportKind
}

/** A stored record: training plus sync metadata. */
export interface TrainingRecord extends Training {
  id: string
  updatedAt: number
  dirty?: boolean
  deleted?: boolean
}

export interface Preset extends Training {
  presetId: string
  week?: number
  session?: number
  summary?: string
}

export interface Program {
  id: string
  name: string
  description: string
  trainings: (Preset & { week: number; session: number })[]
}

/** A flattened step as played by the runner. */
export interface FlatStep {
  kind: Kind
  label: string
  duration: number
  rep?: number
  reps?: number
  target?: TargetKey
  distance?: number
}

export interface WatchGoal {
  meters?: number
  seconds?: number
}
export interface WatchStep {
  purpose: 'work' | 'recovery'
  goal: WatchGoal
}
export interface WatchPlan {
  name: string
  warmup?: WatchGoal
  cooldown?: WatchGoal
  blocks: { times: number; steps: WatchStep[] }[]
}

class InvalidTrainingError extends Error {
  status = 400
  code = 'invalid_training'
}

// Volgorde = volgorde in de keuzelijst van de editor.
const KINDS: Record<Kind, { label: string; color: string }> = {
  warmup: { label: 'Warming-up', color: '#7fc0c7' },
  run: { label: 'Hardlopen', color: '#3ddc84' },
  fast: { label: 'Snel', color: '#ffd23f' },
  easy: { label: 'Rustig dribbelen', color: '#4fa58f' },
  walk: { label: 'Wandelen', color: '#5aa9e6' },
  rest: { label: 'Rust', color: '#6b84a3' },
  cooldown: { label: 'Cooling-down', color: '#8fb3cf' },
  // Loopscholing, kracht en mobiliteit: geen hardlopen, wel een timer.
  drill: { label: 'Oefening', color: '#ff9a5c' },
};

// Optioneel doeltempo per stap, als trainingszone naar Jack Daniels. De
// tempo's zelf volgen uit je VDOT (zones.js en je profiel); in de training
// staat alleen de zone, zodat hij meeschaalt als je fitter wordt.
// Sleutels nooit hernoemen: ze staan in opgeslagen trainingen.
const TARGETS: Record<TargetKey, { label: string; short: string }> = {
  easy: { label: 'Rustig (E)', short: 'E' },
  marathon: { label: 'Marathontempo (M)', short: 'M' },
  threshold: { label: 'Drempeltempo (T)', short: 'T' },
  interval: { label: 'Intervaltempo (I)', short: 'I' },
  repetition: { label: 'Snelheid (R)', short: 'R' },
  sp200: { label: 'Souplesse ~200 m', short: 'S200' },
  sp400: { label: 'Souplesse ~400 m', short: 'S400' },
  sp800: { label: 'Souplesse ~800 m', short: 'S800' },
};

const LIMITS = {
  nameLength: 80,
  labelLength: 40,
  notesLength: 1000,
  maxItems: 50, // stappen + blokken op het hoogste niveau
  maxInnerSteps: 20, // stappen binnen één herhaalblok
  maxRepeat: 99,
  minStep: 5, // seconden
  maxStep: 4 * 3600,
  maxTotal: 8 * 3600,
  minDistance: 10, // meter
  maxDistance: 100000,
  maxPlannedDates: 60,
};

function invalid(message: string): InvalidTrainingError {
  return new InvalidTrainingError(message)
}

// Stuurtekens (o.a. NUL) eruit: PostgreSQL weigert \u0000 in tekst en
// jsonb, en dan zou de hele sync-batch van een toestel blijven falen.
// \x7f (DEL) en C1-tekens horen er ook niet in.
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/g;
const CONTROL_EXCEPT_NEWLINE_TAB_RE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g;

function cleanText(value: unknown, max: number): string {
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- legacy behaviour: arbitrary client input is stringified
  return String(value == null ? '' : value).replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

// Voor meerregelige tekst (notities): regeleinden en tabs blijven staan.
function cleanMultiline(value: unknown, max: number): string {
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- legacy behaviour: arbitrary client input is stringified
  return String(value == null ? '' : value)
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL_EXCEPT_NEWLINE_TAB_RE, '')
    .trim()
    .slice(0, max);
}

type Loose = Record<string, unknown>

const isKind = (value: unknown): value is Kind => typeof value === 'string' && Object.prototype.hasOwnProperty.call(KINDS, value)
const isTarget = (value: unknown): value is TargetKey => typeof value === 'string' && Object.prototype.hasOwnProperty.call(TARGETS, value)

function cleanStep(raw: unknown): Step {
  if (!raw || typeof raw !== 'object') throw invalid('Ongeldige stap')
  const step = raw as Loose
  const kind = isKind(step.kind) ? step.kind : null
  if (!kind) throw invalid(`Onbekend soort stap: ${String(step.kind)}`)
  const duration = Math.round(Number(step.duration));
  if (!Number.isFinite(duration) || duration < LIMITS.minStep || duration > LIMITS.maxStep) {
    throw invalid(`Een stap duurt minimaal ${LIMITS.minStep} seconden en maximaal ${LIMITS.maxStep / 3600} uur`);
  }
  const out: Step = { type: 'step', kind, duration }
  // Optioneel doel in meters. De app zelf loopt altijd op tijd (`duration`);
  // de afstand is voor de export naar de Workout-app op de Apple Watch,
  // die de stap dan op GPS-afstand afsluit.
  if (step.distance != null && step.distance !== '') {
    const distance = Math.round(Number(step.distance));
    if (!Number.isFinite(distance) || distance < LIMITS.minDistance || distance > LIMITS.maxDistance) {
      throw invalid(`Een afstand is minimaal ${LIMITS.minDistance} m en maximaal ${LIMITS.maxDistance / 1000} km`);
    }
    out.distance = distance;
  }
  if (step.target != null && step.target !== '') {
    if (!isTarget(step.target)) throw invalid(`Onbekend doeltempo: ${typeof step.target === 'string' ? step.target : JSON.stringify(step.target)}`);
    out.target = step.target;
  }
  const label = cleanText(step.label, LIMITS.labelLength);
  if (label) out.label = label;
  return out;
}

function cleanItem(raw: unknown): Item {
  const item = (raw ?? {}) as Loose
  if (item.type === 'repeat') {
    const times = Math.round(Number(item.times));
    if (!Number.isFinite(times) || times < 1 || times > LIMITS.maxRepeat) {
      throw invalid(`Herhalen kan 1 tot ${LIMITS.maxRepeat} keer`);
    }
    if (!Array.isArray(item.steps) || item.steps.length === 0) throw invalid('Een herhaalblok heeft minstens één stap nodig');
    if (item.steps.length > LIMITS.maxInnerSteps) throw invalid(`Maximaal ${LIMITS.maxInnerSteps} stappen per herhaalblok`);
    // Bewust één niveau diep: blokken in blokken maken de editor en het
    // loopscherm onleesbaar en komen in schema's nauwelijks voor.
    return { type: 'repeat', times, steps: item.steps.map(cleanStep) };
  }
  return cleanStep(item);
}

// 'JJJJ-MM-DD' en een bestaande kalenderdag.
function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

// Dagen waarop de training gepland staat: uniek en oplopend.
function cleanDates(input: unknown): string[] {
  if (input == null) return [];
  if (!Array.isArray(input)) throw invalid('Ongeldige planning');
  const dates = [...new Set(input as unknown[])];
  if (!dates.every(isDate)) throw invalid('Ongeldige datum in de planning');
  if (dates.length > LIMITS.maxPlannedDates) throw invalid(`Maximaal ${LIMITS.maxPlannedDates} geplande dagen per training`);
  return dates.sort();
}

// Optioneel tijdstip per geplande dag ({ 'JJJJ-MM-DD': 'UU:MM' }), voor de
// afspraak in de gedeelde agenda. Tijden van dagen die niet (meer) gepland
// staan vallen weg; ongeldige tijden ook (geen fout: het is bijzaak).
function cleanTimes(input: unknown, dates: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const day of dates) {
    const time = (input as Loose)[day];
    if (typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)) out[day] = time;
  }
  return out;
}

// Maakt van willekeurige (client-)invoer een geldige training of gooit een
// Error met status 400. Laat id/updatedAt/deleted ongemoeid: dat is de
// taak van de opslaglaag.
function sanitizeTraining(raw: unknown): Training {
  if (!raw || typeof raw !== 'object') throw invalid('Ongeldige training');
  const input = raw as Loose;
  const name = cleanText(input.name, LIMITS.nameLength);
  if (!name) throw invalid('Geef de training een naam');
  if (!Array.isArray(input.items) || input.items.length === 0) throw invalid('Een training heeft minstens één stap nodig');
  if (input.items.length > LIMITS.maxItems) throw invalid(`Maximaal ${LIMITS.maxItems} onderdelen per training`);
  const items = input.items.map(cleanItem);
  const training: Training = { name, items };
  const notes = cleanMultiline(input.notes, LIMITS.notesLength);
  if (notes) training.notes = notes;
  // Kopie van een voorbeeld-/schematraining (gemaakt bij het inplannen):
  // zo krijgt hetzelfde voorbeeld niet bij elke geplande dag een nieuwe kopie.
  if (typeof input.fromPreset === 'string' && /^[A-Za-z0-9-]{1,40}$/.test(input.fromPreset)) training.fromPreset = input.fromPreset;
  // Hoort bij een gegenereerd schema op maat (coach.js): zo kan het schema
  // als geheel worden getoond en verwijderd.
  if (typeof input.planId === 'string' && /^[A-Za-z0-9-]{1,40}$/.test(input.planId)) training.planId = input.planId;
  if (isSport(input.sport)) training.sport = input.sport;
  const plannedDates = cleanDates(input.plannedDates);
  if (plannedDates.length) training.plannedDates = plannedDates;
  const plannedTimes = cleanTimes(input.plannedTimes, plannedDates);
  if (Object.keys(plannedTimes).length) training.plannedTimes = plannedTimes;
  if (totalDuration(training) > LIMITS.maxTotal) throw invalid(`Een training duurt maximaal ${LIMITS.maxTotal / 3600} uur`);
  return training;
}

function stepLabel(step: { kind: Kind; label?: string }): string {
  return step.label || KINDS[step.kind].label;
}

// Doeltempo en afstand alleen meenemen als ze er zijn.
function withExtras(out: FlatStep, step: Step): FlatStep {
  if (step.target) out.target = step.target;
  if (step.distance) out.distance = step.distance;
  return out;
}

// De platte lijst die het loopscherm afspeelt. `rep`/`reps` zijn alleen
// gezet voor stappen uit een herhaalblok ("ronde 3 van 8").
function flatten(training: Pick<Training, 'items'>): FlatStep[] {
  const out: FlatStep[] = [];
  for (const item of training.items) {
    if (item.type === 'repeat') {
      for (let rep = 1; rep <= item.times; rep++) {
        for (const step of item.steps) {
          out.push(withExtras({ kind: step.kind, label: stepLabel(step), duration: step.duration, rep, reps: item.times }, step));
        }
      }
    } else {
      out.push(withExtras({ kind: item.kind, label: stepLabel(item), duration: item.duration }, item));
    }
  }
  return out;
}

function totalDuration(training: Pick<Training, 'items'>): number {
  let total = 0;
  for (const item of training.items) {
    if (item.type === 'repeat') total += item.times * item.steps.reduce((sum, s) => sum + s.duration, 0);
    else total += item.duration;
  }
  return total;
}

// Tijd per soort, voor het overzicht ("20:00 hardlopen, 12:00 wandelen").
function durationByKind(training: Pick<Training, 'items'>): Partial<Record<Kind, number>> {
  const totals: Partial<Record<Kind, number>> = {};
  for (const step of flatten(training)) totals[step.kind] = (totals[step.kind] ?? 0) + step.duration;
  return totals;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

// 75 -> "1:15", 3725 -> "1:02:05"
function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = s % 60;
  return h ? `${h}:${pad(m)}:${pad(rest)}` : `${m}:${pad(rest)}`;
}

// Voor de spraakaankondiging: 90 -> "1 minuut en 30 seconden".
function formatSpoken(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = s % 60;
  const parts: string[] = [];
  if (h) parts.push(`${h} uur`);
  if (m) parts.push(m === 1 ? '1 minuut' : `${m} minuten`);
  if (rest) parts.push(rest === 1 ? '1 seconde' : `${rest} seconden`);
  if (parts.length === 0) return '0 seconden';
  return parts.length === 1 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} en ${parts[parts.length - 1] ?? ''}`;
}

// "2:30" -> 150, "90" -> 90 (seconden), "1:02:00" -> 3720. NaN bij onzin.
function parseDuration(text: string): number {
  const parts = text.trim().split(':');
  if (parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) return NaN;
  return parts.reduce((acc, p) => acc * 60 + Number(p), 0);
}

// "400 m", "1,2 km"
function formatDistance(meters: number): string {
  if (meters < 1000) return `${meters} m`;
  return `${String(Math.round(meters / 10) / 100).replace('.', ',')} km`;
}

// Vertaalt een training naar de opbouw van een Apple Watch-workout (zie
// backend/src/workoutFile.js). Een stap met `distance` wordt een doel op
// afstand, anders op tijd. De Watch kent alleen warming-up, inspanning,
// herstel en cooling-down: warming-up/cooling-down kan alleen als eerste
// en laatste losse stap, elders tellen ze als herstel.
const WATCH_WORK: Partial<Record<Kind, boolean>> = { run: true, fast: true }

function watchGoal(s: Step): WatchGoal {
  return s.distance ? { meters: s.distance } : { seconds: s.duration };
}

function watchStep(s: Step): WatchStep {
  return { purpose: WATCH_WORK[s.kind] ? 'work' : 'recovery', goal: watchGoal(s) };
}

function toWatchPlan(training: Training): WatchPlan {
  const items = training.items.slice();
  const plan: WatchPlan = { name: training.name, blocks: [] };
  const first = items[0];
  if (items.length > 1 && first?.type === 'step' && first.kind === 'warmup') plan.warmup = watchGoal(first);
  if (plan.warmup) items.shift();
  const last = items[items.length - 1];
  if (items.length > 1 && last?.type === 'step' && last.kind === 'cooldown') {
    plan.cooldown = watchGoal(last);
    items.pop();
  }
  for (const item of items) {
    if (item.type === 'repeat') plan.blocks.push({ times: item.times, steps: item.steps.map(watchStep) });
    else plan.blocks.push({ times: 1, steps: [watchStep(item)] });
  }
  return plan;
}

// Korte opbouw zoals de Watch hem krijgt: "10:00 · 8 × (200 m + 1:00) · 5:00".
function outline(training: Pick<Training, 'items'>): string {
  const goal = (s: Step): string => (s.distance ? formatDistance(s.distance) : formatDuration(s.duration));
  return training.items
    .map((item) => (item.type === 'repeat' ? `${item.times} × (${item.steps.map(goal).join(' + ')})` : goal(item)))
    .join(' · ');
}

const min = (m: number): number => m * 60
const step = (kind: Kind, duration: number, label?: string): Step => (label ? { type: 'step', kind, duration, label } : { type: 'step', kind, duration })
const repeat = (times: number, steps: Step[]): Repeat => ({ type: 'repeat', times, steps })

// Voorbeeldschema's: in de app te kopiëren naar een eigen, bewerkbare training.
const PRESETS: Preset[] = [
  {
    presetId: 'start-to-run-1',
    name: 'Start to Run – week 1',
    notes: 'Opbouwschema voor beginners: afwisselend 1 minuut hardlopen en 1,5 minuut wandelen.',
    items: [step('warmup', min(5), 'Stevig wandelen'), repeat(8, [step('run', min(1)), step('walk', 90)]), step('cooldown', min(5), 'Uitwandelen')],
  },
  {
    presetId: 'start-to-run-4',
    name: 'Start to Run – week 4',
    notes: 'Langere loopblokken: 3 minuten hardlopen, 1,5 minuut wandelen.',
    items: [step('warmup', min(5), 'Stevig wandelen'), repeat(5, [step('run', min(3)), step('walk', 90)]), step('cooldown', min(5), 'Uitwandelen')],
  },
  {
    presetId: 'intervals-400',
    name: 'Intervallen 6 × 2 minuten',
    notes: 'Snelheidstraining: 2 minuten op 5 km-tempo of iets sneller, rustig herstellen.',
    items: [step('warmup', min(10), 'Inlopen'), repeat(6, [step('fast', min(2)), step('easy', 90, 'Herstel')]), step('cooldown', min(10), 'Uitlopen')],
  },
  {
    presetId: 'pyramid',
    name: 'Piramide 1-2-3-2-1',
    items: [
      step('warmup', min(10), 'Inlopen'),
      step('fast', min(1)), step('easy', min(1), 'Herstel'),
      step('fast', min(2)), step('easy', min(1), 'Herstel'),
      step('fast', min(3)), step('easy', min(2), 'Herstel'),
      step('fast', min(2)), step('easy', min(1), 'Herstel'),
      step('fast', min(1)),
      step('cooldown', min(10), 'Uitlopen'),
    ],
  },
  {
    presetId: 'tempo',
    name: 'Tempoloop 20 minuten',
    notes: 'Tempo: comfortabel zwaar, je kunt nog korte zinnen zeggen.',
    items: [step('warmup', min(10), 'Rustig inlopen'), step('run', min(20), 'Tempo'), step('cooldown', min(10), 'Rustig uitlopen')],
  },
  {
    presetId: 'loopscholing-abc',
    name: 'Loopscholing (ABC)',
    notes:
      'Techniekoefeningen voor een soepelere, efficiëntere pas, ook goed tegen blessures. Doe ze over 20 à 30 meter op een vlak stuk en wandel rustig terug. ' +
      'Skippings: kleine, snelle pasjes op de voorvoet. Hakken billen: hielen richting billen, knieën wijzen naar beneden. Huppelpas: elke pas een sprongetje met kniehef en armzwaai. ' +
      'Kniehef-loop: knieën tot heuphoogte, rechtop blijven. Kruispas: zijwaarts, been afwisselend voor en achter langs. Sluit af met versnellingen: in 20 seconden opbouwen tot hard maar ontspannen. ' +
      'Twee keer per week voor een rustige loop of als losse training.',
    items: [
      step('warmup', min(5), 'Rustig inlopen'),
      repeat(2, [
        step('drill', 30, 'Skippings'),
        step('walk', 30, 'Teruglopen'),
        step('drill', 30, 'Hakken billen'),
        step('walk', 30, 'Teruglopen'),
        step('drill', 30, 'Huppelpas'),
        step('walk', 30, 'Teruglopen'),
        step('drill', 30, 'Kniehef-loop'),
        step('walk', 30, 'Teruglopen'),
        step('drill', 30, 'Kruispas'),
        step('walk', 30, 'Teruglopen'),
      ]),
      repeat(4, [step('fast', 20, 'Versnelling'), step('walk', 40, 'Teruglopen')]),
      step('cooldown', min(3), 'Uitwandelen'),
    ],
  },
  {
    presetId: 'kracht-lopers',
    name: 'Kracht voor lopers',
    notes:
      'Drie rondes kracht zonder materiaal, voor sterkere kuiten, heupen en romp: dat vangt de belasting van het lopen op en verkleint de kans op blessures. ' +
      'Kuitheffen: op een traptree, langzaam omhoog en omlaag. Squat: billen naar achteren, knieën boven de tenen. Lunges: afwisselend links en rechts, voorste knie boven de enkel. ' +
      'Bruggetje: op je rug, heupen omhoog tot een rechte lijn. Plank en zijplank: lichaam recht, buik aangespannen. Rustig ademen, techniek gaat voor tempo. ' +
      'Twee keer per week, niet op de dag voor een zware training.',
    items: [
      step('warmup', min(3), 'Losmaken'),
      repeat(3, [
        step('drill', 40, 'Kuitheffen'),
        step('rest', 20),
        step('drill', 40, 'Squat'),
        step('rest', 20),
        step('drill', 40, 'Lunges'),
        step('rest', 20),
        step('drill', 40, 'Bruggetje'),
        step('rest', 20),
        step('drill', 40, 'Plank'),
        step('rest', 20),
        step('drill', 30, 'Zijplank links'),
        step('drill', 30, 'Zijplank rechts'),
        step('rest', 30),
      ]),
      step('cooldown', min(2), 'Uitrekken'),
    ],
  },
  {
    presetId: 'mobiliteit-na',
    name: 'Mobiliteit na het lopen',
    notes:
      'Tien minuten rustig rekken na een training. Houd elke houding vast zonder te veren en adem rustig door; rekken mag voelen, geen pijn doen. ' +
      'Kuit: tegen een muur, achterste hiel aan de grond. Hamstring: hiel op een verhoging, rechte rug naar voren buigen. Heupbuiger: uitvalspas met de achterste knie op de grond. ' +
      'Bil: op je rug, enkel over de andere knie (figuur 4).',
    items: [
      step('drill', min(1), 'Kuit links'),
      step('drill', min(1), 'Kuit rechts'),
      step('drill', min(1), 'Hamstring links'),
      step('drill', min(1), 'Hamstring rechts'),
      step('drill', min(1), 'Heupbuiger links'),
      step('drill', min(1), 'Heupbuiger rechts'),
      step('drill', min(1), 'Bil links'),
      step('drill', min(1), 'Bil rechts'),
      step('drill', min(1), 'Kat en koe'),
      step('rest', min(1), 'Ontspannen ademen'),
    ],
  },
];

// Opbouwschema "Van 0 naar 5 km": 10 weken, 2 trainingen per week. Elke
// training begint met 5 minuten stevig wandelen en eindigt met 5 minuten
// rustig uitwandelen.
type C25kSpec = [number, number, number] | [number] | [number, string] | 'finale'
const C25K_WEEKS: C25kSpec[][] = [
  // [lopen (s), wandelen (s), herhalingen] of [doorlopend lopen (s)]
  [[60, 120, 8], [90, 120, 7]],
  [[120, 120, 7], [180, 120, 6]],
  [[240, 120, 5], [300, 120, 4]],
  [[360, 120, 4], [480, 120, 3]],
  [[600, 120, 3], [720, 120, 3]],
  [[min(15)], [min(20)]],
  [[min(20)], [min(25)]],
  [[min(25)], [min(30)]],
  [[min(30)], [min(35)]],
  [[min(25), 'Heel rustig lopen'], 'finale'],
];

const minText = (sec: number): string => `${String(sec / 60).replace('.', ',')} min`;

function c25kTraining(week: number, session: number, spec: C25kSpec): Preset & { week: number; session: number } {
  const warmup = step('warmup', min(5), 'Stevig wandelen');
  const cooldown = step('cooldown', min(5), 'Rustig wandelen');
  const base = { presetId: `c25k-w${week}-t${session}`, week, session };
  if (spec === 'finale') {
    return {
      ...base,
      name: 'Week 10 – Training 2: 5 km',
      notes: '🎉 5 km rustig proberen. Het blok duurt 40 minuten; ben je eerder bij 5 km, tik dan op ⏭ voor de cooling-down.',
      items: [warmup, step('run', min(40), '5 km rustig'), cooldown],
    };
  }
  if (spec.length === 3) {
    const [run, walk, times] = spec;
    return {
      ...base,
      name: `Week ${week} – Training ${session}`,
      notes: `${minText(run)} lopen / ${minText(walk)} wandelen × ${times}`,
      items: [warmup, repeat(times, [step('run', run), step('walk', walk)]), cooldown],
    };
  }
  const [run, label = 'Rustig lopen'] = spec;
  return {
    ...base,
    name: `Week ${week} – Training ${session}`,
    notes: `${run / 60} min ${label.toLowerCase()}`,
    items: [warmup, step('run', run, label), cooldown],
  };
}

// "5 km sneller" volgens de Souplessemethode van Klaas Lok (boek "Het
// duurloopmisverstand"): geen lange langzame duurlopen, maar extensieve
// intervallen over ~200, ~400 en ~800/1000 m, snel maar ontspannen (op
// souplesse, onder de anaerobe drempel), met een herstel over dezelfde
// afstand als het interval (200 m snel, 200 m herstel): ~20 s wandelen aan
// het begin en eind, daartussen heel rustig dribbelen. De tweede training
// wisselt tussen ~800 m-intervallen (Lok adviseert 800 i.p.v. 1000 m bij een
// lagere snelheid) en een wisselduurloop (rustige duurloop met korte
// versnellingen).
//
// De app werkt met tijd, dus de afstanden zijn omgezet naar duur voor een
// loper rond 35 min op de 5 km: 200 m ≈ 1 min, 400 m ≈ 2 min, 800 m ≈ 4 min.
// Het herstel rekent met gemiddeld 8:45 min/km (dribbelen met de
// wandelstukjes erbij): 200 m ≈ 1:45, 400 m ≈ 3:30, 800 m ≈ 7:00.
const SP_FAST = 'Snel & ontspannen';
const SP_RECOVERY_PACE = 525; // seconden per km, dribbelen + wandelen

// Lok's tabel: bij 1000 m-intervallen 800 m herstel; tot en met 800 m is het
// herstel even ver als het interval.
const SP_MAX_RECOVERY_METERS = 800;

// Herstelafstand na een interval van `meters`.
function souplesseRecoveryMeters(meters: number): number {
  return Math.min(meters, SP_MAX_RECOVERY_METERS);
}

// Duur van het herstel na een interval van `meters` (afgerond op 5 s).
function souplesseRecoverySeconds(meters: number): number {
  return Math.round((souplesseRecoveryMeters(meters) * SP_RECOVERY_PACE) / 1000 / 5) * 5;
}

// Herstelstappen na een interval van `meters`: dezelfde afstand, eerst
// ~20 s wandelen, dan dribbelen. De dribbelstap krijgt de afstand mee voor
// de Watch (het wandelstukje komt daar bovenop). Bij 200 m is het één
// stap, anders krijg je bij elke herhaling drie wissels met piepjes.
function souplesseRecoverySteps(meters: number): Step[] {
  const sec = souplesseRecoverySeconds(meters);
  const distance = souplesseRecoveryMeters(meters);
  if (distance <= 200) return [{ ...step('easy', sec, 'Herstel: eerst wandelen, dan dribbelen'), distance }];
  return [step('walk', 20, 'Wandelen'), { ...step('easy', sec - 20, 'Dribbelen'), distance }];
}

// Herstel tot en met 0.9.0: even lang in tijd als het interval. Alleen nog
// voor de oude trainingen (RETIRED_PRESETS), die hun inhoud houden.
function legacyRecovery(sec: number): Step[] {
  if (sec <= 60) return [step('easy', sec, 'Herstel: eerst wandelen, dan dribbelen')];
  return [step('walk', 20, 'Wandelen'), step('easy', sec - 20, 'Dribbelen')];
}

interface Built {
  items: Item[]
  title: string
  summary: string
  notes: string
}

function souplesseIntervals(times: number, sec: number, meters: number, legacy = false): Built {
  const recovery = legacy ? legacyRecovery(sec) : souplesseRecoverySteps(meters);
  const recoveryText = legacy ? `${sec / 60} min herstel` : `${meters} m herstel`;
  return {
    items: [
      step('warmup', min(10), 'Rustig inlopen'),
      repeat(times, [{ ...step('fast', sec, `${SP_FAST} (~${meters} m)`), distance: meters }, ...recovery]),
      step('cooldown', min(5), 'Rustig uitlopen'),
    ],
    title: `${times} × ${meters} m`,
    summary: `${times} × ~${meters} m snel & ontspannen, ${recoveryText}`,
    notes: legacy
      ? `${times} × ~${meters} m (${sec / 60} min) snel maar ontspannen, ${meters === 200 ? 'rond je 3 km-tempo' : meters === 400 ? 'tussen je 5 en 10 km-tempo' : 'rond je 10 km-tempo of iets rustiger'}. Herstel even lang: eerst ~20 s wandelen, dan dribbelen. Ontspannen schouders, losse armen, soepele pas.`
      : `${times} × ~${meters} m (${sec / 60} min) snel maar ontspannen, ${meters === 200 ? 'rond je 3 km-tempo' : meters === 400 ? 'tussen je 5 en 10 km-tempo' : 'rond je 10 km-tempo of iets rustiger'}. Herstel over dezelfde afstand (~${souplesseRecoveryMeters(meters)} m, ${formatDuration(souplesseRecoverySeconds(meters))}): eerst ~20 s wandelen, dan heel rustig dribbelen. Ontspannen schouders, losse armen, soepele pas.`,
  };
}

function souplesseWisselduurloop(minutes: number): Built {
  const blocks = Math.round((minutes - 15) / 5);
  return {
    items: [
      step('warmup', min(10), 'Rustig inlopen'),
      repeat(blocks, [step('easy', 280, 'Rustig lopen'), step('fast', 20, 'Versnelling (geen sprint)')]),
      step('cooldown', min(5), 'Rustig uitlopen'),
    ],
    title: `Wisselduurloop ${minutes} min`,
    summary: `${minutes} min rustig met elke 5 min een versnelling`,
    notes: `Rustige duurloop met elke 5 minuten een korte versnelling van 20 s (geen sprint, ontspannen blijven). Vervangt de lange langzame duurloop.`,
  };
}

// Twee trainingen per week (sinds 0.5.1): training 1 = korte intervallen,
// om de week ~200 m en ~400 m; training 2 = om de week een wisselduurloop
// en ~800 m-intervallen. Week 8 sluit af met een 5 km-test.
type LongSpec = ['wissel', number] | ['800', number] | ['test']
const SP_WEEKS: [[number, number], LongSpec][] = [
  // [korte intervallen [aantal, meter], lange training]
  [[8, 200], ['wissel', 30]],
  [[6, 400], ['800', 4]],
  [[10, 200], ['wissel', 35]],
  [[8, 400], ['800', 5]],
  [[12, 200], ['wissel', 40]],
  [[9, 400], ['800', 6]],
  [[14, 200], ['wissel', 40]],
  [[10, 200], ['test']],
];

function souplesseTraining(week: number, session: number, built: Built, prefix = 'sp5k2'): Preset & { week: number; session: number } {
  return {
    presetId: `${prefix}-w${week}-t${session}`,
    week,
    session,
    name: `Week ${week} – Training ${session}: ${built.title}`,
    summary: built.summary,
    notes: built.notes,
    items: built.items,
  };
}

function souplesseLong(spec: LongSpec, legacy = false): Built {
  if (spec[0] === 'wissel') return souplesseWisselduurloop(spec[1]);
  if (spec[0] === '800') return souplesseIntervals(spec[1], 240, 800, legacy);
  return {
    items: [step('warmup', min(10), 'Rustig inlopen'), step('run', min(40), '5 km testloop'), step('cooldown', min(5), 'Rustig uitlopen')],
    title: '5 km testloop',
    summary: '5 km zo snel als ontspannen lukt',
    notes: 'Loop 5 km zo snel als je ontspannen kunt volhouden en vergelijk je tijd met vóór het schema. Het blok duurt 40 minuten; ben je eerder bij 5 km, tik dan op ⏭.',
  };
}

const SOUPLESSE_TRAININGS = SP_WEEKS.flatMap(([[times, meters], long], w) => {
  const week = w + 1;
  return [souplesseIntervals(times, meters / 200 * 60, meters), souplesseLong(long)].map((built, t) => souplesseTraining(week, t + 1, built));
});

// Indeling tot en met 0.5.1: drie trainingen per week, id's sp5k-w<week>-t<n>.
// Nieuwe indeling heeft eigen id's (sp5k2-…): een bestaande presetId mag
// nooit naar een andere training gaan wijzen, anders klopt de voortgang
// niet meer. De oude trainingen blijven met hun oude inhoud vindbaar.
const OLD_SP_WEEKS: [number, number, LongSpec][] = [
  [8, 6, ['wissel', 30]],
  [10, 7, ['800', 4]],
  [10, 8, ['wissel', 35]],
  [12, 8, ['800', 5]],
  [12, 9, ['wissel', 40]],
  [14, 10, ['800', 6]],
  [15, 10, ['wissel', 40]],
  [10, 6, ['test']],
];
const RETIRED_PRESETS = OLD_SP_WEEKS.flatMap(([n200, n400, third], w) =>
  [souplesseIntervals(n200, 60, 200, true), souplesseIntervals(n400, 120, 400, true), souplesseLong(third, true)].map((built, t) => souplesseTraining(w + 1, t + 1, built, 'sp5k'))
);

const PROGRAMS: Program[] = [
  {
    id: 'c25k',
    name: 'Van 0 naar 5 km',
    description: '10 weken, 2 trainingen per week: van 1 minuut lopen naar 5 km rustig. Elke training begint met 5 minuten stevig wandelen en eindigt met 5 minuten rustig wandelen.',
    trainings: C25K_WEEKS.flatMap((sessions, w) => sessions.map((spec, t) => c25kTraining(w + 1, t + 1, spec))),
  },
  {
    id: 'souplesse5k',
    name: '5 km sneller (Souplessemethode)',
    description: '8 weken, 2 trainingen per week, naar de Souplessemethode van Klaas Lok (Het duurloopmisverstand): korte intervallen snel maar ontspannen met herstel over dezelfde afstand (200 m snel, 200 m wandelen en dribbelen), in plaats van lange langzame duurlopen. Duur van de intervallen is afgestemd op ongeveer 35 minuten op de 5 km; kopieer en pas aan (✎) als je sneller of langzamer bent. Houd minstens één rustdag tussen de trainingen.',
    trainings: SOUPLESSE_TRAININGS,
  },
];

// Voorbeeld of schematraining opzoeken op presetId.
function findPreset(presetId: string): Preset | null {
  return PRESETS.find((p) => p.presetId === presetId) || PROGRAMS.flatMap((p) => p.trainings).find((p) => p.presetId === presetId) || RETIRED_PRESETS.find((p) => p.presetId === presetId) || SPORT_SESSIONS.find((p) => p.presetId === presetId) || DUO_SESSIONS.find((p) => p.presetId === presetId) || null;
}


export type { Kind as StepKind }
export { KINDS, TARGETS, LIMITS, PRESETS, PROGRAMS, souplesseRecoveryMeters, souplesseRecoverySeconds, souplesseRecoverySteps, RETIRED_PRESETS, findPreset, sanitizeTraining, cleanText, flatten, totalDuration, durationByKind, formatDuration, formatSpoken, parseDuration, formatDistance, isDate, toWatchPlan, stepLabel, outline }
