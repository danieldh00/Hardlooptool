// Loopdagboek: gevoel (RPE), pijn en het weekoverzicht. Gedeeld tussen de
// browser (als gewoon <script>, zet `window.Stats`) en de backend
// (`require()` vanuit store.js voor validatie en exportXlsx.js). Geen DOM,
// alleen pure functies.

import { isCompanion } from './companion'
import { SPORTS, sportFromProvider, sportOf } from './sport'
import type { Activity, HistoryRecord, Run } from './types'
import type { Program, TrainingRecord } from './workout'

// Ervaren inspanning (RPE, schaal 1-10) na een loopje.
const RPE_LABELS: Record<number, string> = {
  1: 'Heel licht',
  2: 'Licht',
  3: 'Rustig',
  4: 'Comfortabel',
  5: 'Iets zwaar',
  6: 'Pittig',
  7: 'Zwaar',
  8: 'Heel zwaar',
  9: 'Bijna maximaal',
  10: 'Maximaal',
};

// Volgorde = volgorde in de keuzelijst. Waarden nooit hernoemen: ze staan
// in de geschiedenis en in de admin-API (enum).
const PAIN_AREAS = [
  { value: 'voet', label: 'Voet' },
  { value: 'enkel', label: 'Enkel' },
  { value: 'achilles', label: 'Achillespees' },
  { value: 'kuit', label: 'Kuit' },
  { value: 'scheen', label: 'Scheenbeen' },
  { value: 'knie', label: 'Knie' },
  { value: 'hamstring', label: 'Hamstring' },
  { value: 'bovenbeen', label: 'Bovenbeen (voorkant)' },
  { value: 'heup', label: 'Heup of lies' },
  { value: 'rug', label: 'Onderrug' },
  { value: 'anders', label: 'Anders' },
];

const NOTE_LENGTH = 500;

function painLabel(value: string | null | undefined): string {
  const area = PAIN_AREAS.find((a) => a.value === value);
  return area ? area.label : '';
}

function intIn(value: unknown, min: number, max: number): number | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
}

// Valideert de dagboekvelden van een history-record. Geeft { rpe, note,
// painArea, painLevel } terug (null = niet ingevuld) of gooit bij onzin.
// `cleanText` komt uit workout.js (gedeelde tekstopschoning).
interface LogInput {
  rpe?: unknown
  note?: unknown
  painArea?: unknown
  painLevel?: unknown
}

interface Log {
  rpe: number | null
  note: string | null
  painArea: string | null
  painLevel: number | null
}

function cleanLog(input: LogInput, cleanText: (value: unknown, max: number) => string): Log {
  const rpe = intIn(input.rpe, 1, 10);
  if (rpe === undefined) throw new Error('Ongeldige RPE (1-10)');
  const painArea = typeof input.painArea === 'string' && input.painArea ? input.painArea : null;
  if (painArea && !PAIN_AREAS.some((a) => a.value === painArea)) throw new Error('Onbekende pijnplek');
  let painLevel = intIn(input.painLevel, 1, 10);
  if (painLevel === undefined) throw new Error('Ongeldige pijnscore (1-10)');
  if (!painArea) painLevel = null;
  else if (painLevel === null) painLevel = 1;
  const note = input.note ? cleanText(input.note, NOTE_LENGTH) : '';
  return { rpe, note: note || null, painArea, painLevel };
}

// ---------- datums (lokale kalenderdagen als 'JJJJ-MM-DD') ----------

const pad = (n: number): string => String(n).padStart(2, '0');

// Kalenderdag in een tijdzone (standaard die van het toestel). De server
// draait vaak in UTC, dus daar altijd een zone meegeven.
function dayOf(ms: number, timeZone?: string): string {
  if (!timeZone) {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
  const get = (t: string): string => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

// Rekenen met kalenderdagen via UTC-middernacht: geen gedoe met zomertijd.
function toUtc(iso: string): number {
  const [y = 0, m = 1, d = 1] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUtc(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function addDays(iso: string, n: number): string {
  return fromUtc(toUtc(iso) + n * 86400000);
}

// Maandag van de week waarin `iso` valt.
function weekStart(iso: string): string {
  const dow = (new Date(toUtc(iso)).getUTCDay() + 6) % 7; // ma = 0
  return addDays(iso, -dow);
}

// ISO-weeknummer (week 1 = de week met de eerste donderdag).
function isoWeek(iso: string): number {
  const thursday = addDays(weekStart(iso), 3);
  const yearStart = Date.UTC(Number(thursday.slice(0, 4)), 0, 1);
  return Math.floor((toUtc(thursday) - yearStart) / (7 * 86400000)) + 1;
}

// ---------- Strava-activiteiten ----------

// Koppelt loopjes uit de app aan Strava-activiteiten. Eerst de vaste
// koppelingen (`activityId`, sinds 0.11: een Strava-loopje dat je met de
// hand aan een training koppelde), daarna automatisch: dezelfde loop als
// de start binnen 20 minuten ligt (de Watch start meestal iets eerder of
// later dan de timer). Geeft Map historyId -> activiteit.
const MATCH_MS = 20 * 60 * 1000;

const RUN_SPORTS = ['Run', 'TrailRun', 'VirtualRun'];

function isRunActivity(a: Activity): boolean {
  return !a.sport || RUN_SPORTS.includes(a.sport);
}

function matchActivities(history: HistoryRecord[] = [], activities: Activity[] = []): Map<string, Activity> {
  return pairUp(history, activities.filter(isRunActivity));
}

function pairUp(history: HistoryRecord[], activities: Activity[]): Map<string, Activity> {
  const free = activities.filter((a) => !a.deleted).slice().sort((a, b) => a.startedAt - b.startedAt);
  const byId = new Map(free.map((a) => [a.id, a]));
  const used = new Set();
  const out = new Map<string, Activity>();
  const live = history.filter((x) => !x.deleted && !isCompanion(x));
  for (const h of live) {
    const a = h.activityId ? byId.get(h.activityId) : null;
    if (a && !used.has(a.id)) {
      used.add(a.id);
      out.set(h.id, a);
    }
  }
  for (const h of live.slice().sort((a, b) => a.startedAt - b.startedAt)) {
    if (out.has(h.id)) continue;
    let best: Activity | null = null;
    for (const a of free) {
      if (used.has(a.id)) continue;
      const diff = Math.abs(a.startedAt - h.startedAt);
      if (diff <= MATCH_MS && (!best || diff < Math.abs(best.startedAt - h.startedAt))) best = a;
    }
    if (best) {
      used.add(best.id);
      out.set(h.id, best);
    }
  }
  return out;
}

// Alle loopjes voor statistiek en belasting: loopjes uit de app (met de
// Strava-gegevens erbij) plus Strava-loopjes die niet via de app gingen.
function combinedRuns(history: HistoryRecord[] = [], allActivities: Activity[] = []): Run[] {
  // Andere sporten (fietsen, wandelen, ...) staan wel opgeslagen, maar tellen niet mee als loopje.
  return join(history.filter((h) => sportOf(h) === 'run'), allActivities.filter(isRunActivity));
}

/** Every training of every sport, joined per sport so that a ride to the track never merges with the run itself. */
function combinedWorkouts(history: HistoryRecord[] = [], activities: Activity[] = []): Run[] {
  return SPORTS.flatMap((sport) => join(
    history.filter((h) => sportOf(h) === sport),
    activities.filter((a) => sportFromProvider(a.sport || 'Run') === sport),
  ).map((workout) => ({ ...workout, sport })));
}

function join(allHistory: HistoryRecord[], activities: Activity[]): Run[] {
  const history = allHistory.filter((h) => !isCompanion(h));
  const matches = pairUp(history, activities);
  const usedIds = new Set([...matches.values()].map((a) => a.id));
  const runs: Run[] = history.filter((h) => !h.deleted).map((h) => {
    const a = matches.get(h.id);
    // Handmatig ingevulde afstand/hartslag gaat voor: die is bewust gezet.
    return a ? { ...h, distance: h.distance || a.distance, avgHr: h.avgHr || a.avgHr || null, activity: a } : h;
  });
  for (const a of activities) {
    if (a.deleted || usedIds.has(a.id)) continue;
    runs.push({ id: a.id, name: a.name, startedAt: a.startedAt, elapsed: a.movingTime || a.elapsedTime || 0, distance: a.distance, avgHr: a.avgHr || null, activity: a, fromStrava: true, completed: true });
  }
  return runs;
}

// Welke training hoort bij een los loopje op `day` ('JJJJ-MM-DD')? Zelfde
// regel voor het voorstel in het analysescherm en het automatisch
// koppelen (sinds 0.12): eerst een ingeplande kopie van het gevolgde
// schema, dan de eerstvolgende niet-gedane training van dat schema, dan
// een training die die dag gepland stond en nog niet gedaan is.
// Liep de tweede loper van een duotraining toen al mee (`startedAt`), dan
// is het diezelfde training. Geeft { presetId } of { trainingId } of null.
interface SuggestInput {
  day: string
  startedAt?: number
  trainings?: TrainingRecord[]
  history?: HistoryRecord[]
  programs?: Program[]
  activeProgram?: string | null
  timeZone?: string
}

function suggestLink({ day, startedAt, trainings = [], history = [], programs = [], activeProgram = null, timeZone }: SuggestInput): { presetId: string } | { trainingId: string } | null {
  const live = history.filter((h) => !h.deleted);
  const partner = startedAt === undefined ? undefined : live
    .filter((h) => isCompanion(h) && h.trainingId && Math.abs(h.startedAt - startedAt) <= MATCH_MS)
    .sort((a, b) => Math.abs(a.startedAt - startedAt) - Math.abs(b.startedAt - startedAt))[0]?.trainingId;
  if (partner?.startsWith('preset-')) return { presetId: partner.slice(7) };
  if (partner && trainings.some((t) => t.id === partner && !t.deleted)) return { trainingId: partner };
  const done = new Set(live.filter((h) => h.completed && h.trainingId).map((h) => h.trainingId));
  const doneThatDay = new Set(live.filter((h) => h.trainingId && dayOf(h.startedAt, timeZone) === day).map((h) => h.trainingId));
  const plannedThatDay = trainings.filter((t) => !t.deleted && sportOf(t) === 'run' && (t.plannedDates || []).includes(day));
  const program = programs.find((p) => p.id === activeProgram);
  if (program) {
    const inProgram = new Set(program.trainings.map((t) => t.presetId));
    const copy = plannedThatDay.find((t) => t.fromPreset && inProgram.has(t.fromPreset) && !done.has(`preset-${t.fromPreset}`));
    if (copy?.fromPreset) return { presetId: copy.fromPreset };
    const next = program.trainings.find((t) => !done.has(`preset-${t.presetId}`));
    if (next) return { presetId: next.presetId };
  }
  const planned = plannedThatDay.find((t) => !doneThatDay.has(t.id) && !(t.fromPreset && doneThatDay.has(`preset-${t.fromPreset}`)));
  return planned ? { trainingId: planned.id } : null;
}

// Tempo in s/km uit afstand (m) en tijd (s).
const paceOf = (meters: number | null | undefined, seconds: number | null | undefined): number | null => (meters && seconds && meters > 0 && seconds > 0 ? (seconds / meters) * 1000 : null);

// ---------- weekoverzicht ----------

// Per week (nieuwste eerst): geplande trainingen, hoeveel daarvan gedaan
// (een loopje van díe training op díe dag), alle loopjes, looptijd,
// gemiddelde RPE en het aantal keer pijn. `today` is 'JJJJ-MM-DD'.
interface WeekSummary {
  start: string
  week: number
  current: boolean
  planned: number
  plannedDone: number
  runs: number
  seconds: number
  km: number | null
  avgRpe: number | null
  pain: number
}

/**
 * Tells whether a planned training was done on that day. A planned copy of an example (`fromPreset`) is stored in the
 * history as the example itself ('preset-<id>'), so both ids count.
 */
function plannedDone(history: Pick<Run, 'trainingId' | 'startedAt' | 'deleted'>[], timeZone?: string): (training: Pick<TrainingRecord, 'id' | 'fromPreset'>, day: string) => boolean {
  const done = new Set(history.filter((h) => !h.deleted).map((h) => `${h.trainingId}|${dayOf(h.startedAt, timeZone)}`));
  return (training, day) => done.has(`${training.id}|${day}`) || Boolean(training.fromPreset && done.has(`preset-${training.fromPreset}|${day}`));
}

function weekSummaries({ history = [], logged = history, trainings = [], weeks = 6, today, timeZone }: { history?: Run[]; logged?: Run[]; trainings?: TrainingRecord[]; weeks?: number; today?: string; timeZone?: string } = {}): WeekSummary[] {
  const current = weekStart(today || dayOf(Date.now(), timeZone));
  const runs = history.filter((h) => !h.deleted).map((h) => ({ ...h, day: dayOf(h.startedAt, timeZone) }));
  // `logged` = alles uit de app, ook andere sporten: een geplande krachttraining telt dan als gedaan.
  const isDone = plannedDone(logged, timeZone);
  const planned = trainings.filter((t) => !t.deleted).flatMap((t) => (t.plannedDates || []).map((day) => ({ day, done: isDone(t, day) })));

  const out: WeekSummary[] = [];
  for (let i = 0; i < weeks; i++) {
    const start = addDays(current, -7 * i);
    const end = addDays(start, 7);
    const inWeek = (day: string): boolean => day >= start && day < end;
    const weekRuns = runs.filter((h) => inWeek(h.day));
    const weekPlanned = planned.filter((p) => inWeek(p.day));
    const rpes = weekRuns.map((h) => h.rpe).filter((r): r is number => Number.isInteger(r));
    const meters = weekRuns.reduce((s, h) => s + (h.distance || 0), 0);
    out.push({
      start,
      week: isoWeek(start),
      current: i === 0,
      planned: weekPlanned.length,
      plannedDone: weekPlanned.filter((p) => p.done).length,
      runs: weekRuns.length,
      seconds: weekRuns.reduce((s, h) => s + (h.elapsed || 0), 0),
      km: meters ? Math.round(meters / 100) / 10 : null,
      avgRpe: rpes.length ? Math.round((rpes.reduce((a, b) => a + b, 0) / rpes.length) * 10) / 10 : null,
      pain: weekRuns.filter((h) => h.painArea).length,
    });
  }
  return out;
}

// Aantal weken op rij met minstens één loopje, tot en met deze week. Een
// week zonder loopje die nog bezig is breekt de reeks niet.
function weekStreak({ history = [], today, timeZone }: { history?: Run[]; today?: string; timeZone?: string } = {}): number {
  const weeksWithRuns = new Set(history.filter((h) => !h.deleted).map((h) => weekStart(dayOf(h.startedAt, timeZone))));
  let week = weekStart(today || dayOf(Date.now(), timeZone));
  if (!weeksWithRuns.has(week)) week = addDays(week, -7);
  let streak = 0;
  while (weeksWithRuns.has(week)) {
    streak++;
    week = addDays(week, -7);
  }
  return streak;
}


export type { WeekSummary }
export { RPE_LABELS, PAIN_AREAS, NOTE_LENGTH, painLabel, cleanLog, matchActivities, combinedRuns, combinedWorkouts, suggestLink, paceOf, dayOf, addDays, weekStart, isoWeek, weekSummaries, weekStreak, plannedDone, isRunActivity, isCompanion }
