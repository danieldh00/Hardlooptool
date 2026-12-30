import type { ProfileRecord, Run } from './types'
import type { Item, Training, TrainingRecord } from './workout'
import * as Zones from './zones'

// Progressie: persoonlijke records, tempo bij gelijke hartslag en de
// voorspelde 5 km-tijd. Gedeeld tussen browser (`window.Progress`) en backend
// (require vanuit exportXlsx.js). Geen DOM, alleen pure functies.
//
// Werkt op "runs" zoals Stats.combinedRuns ze geeft: per loopje afstand (m),
// tijd (s) en eventueel gemiddelde hartslag. Die komen nu uit het
// loopdagboek (handmatig) of een Strava-activiteit; komt er later een
// koppeling met per-seconde data (streams), dan kan `bestEfforts` hier echte
// snelste stukken binnen een loop gaan gebruiken zonder dat de schermen
// veranderen.

interface RecordDistance {
  meters: number
  label: string
  effortsOnly?: boolean
  /** The clock counts, breaks included: a marathon with an hour of rest is not a faster marathon. */
  onTheClock?: boolean
}

/** Distance, time and heart rate of a run that counts for the progress (see `metrics`). */
export interface Metrics {
  id: string
  name: string
  startedAt: number
  meters: number
  seconds: number
  pace: number
  avgHr: number | null
  /** The fastest stretch within the run instead of the whole run. */
  stretch?: true
}

interface RecordRun {
  id: string
  name: string
  startedAt: number
  meters: number | null
}

export interface PersonalRecord {
  meters: number
  label: string
  time: number
  pace: number
  exact: boolean
  recent: boolean
  run: RecordRun
  effort?: true
}

export type RunInput = Pick<Run, 'id' | 'name' | 'startedAt' | 'elapsed' | 'distance' | 'avgHr' | 'activity'> & { deleted?: boolean; trainingId?: string | null }
type ProfileInput = Partial<Pick<ProfileRecord, 'maxHr' | 'restHr' | 'raceDistance' | 'raceTime' | 'raceDate'>>

const RECORD_DISTANCES: RecordDistance[] = [
  // 400 m alleen uit per-seconde data (best efforts), nooit uit een heel loopje.
  { meters: 400, label: '400 m', effortsOnly: true },
  { meters: 1000, label: '1 km' },
  { meters: 3000, label: '3 km' },
  { meters: 5000, label: '5 km' },
  { meters: 10000, label: '10 km' },
  { meters: 21098, label: 'Halve marathon' },
  { meters: 42195, label: 'Marathon', onTheClock: true },
];

// GPS en handmatige afstanden zijn nooit exact: 4,9 km telt als 5 km.
const DISTANCE_TOLERANCE = 0.02;
// Hoe lang een loop meetelt voor de voorspelling.
const PREDICTION_WEEKS = 12;
const MIN_RUN_METERS = 1000;
const MIN_RUN_SECONDS = 4 * 60;

// Afstand, tijd en hartslag van een loopje; null als er geen afstand is.
// Bij een Strava-activiteit telt de beweegtijd (stilstaan bij een
// stoplicht is geen trager tempo).
function metrics(run: RunInput | null | undefined): Metrics | null {
  if (!run || run.deleted) return null;
  const meters = Number(run.distance) || 0;
  const seconds = (run.activity?.movingTime ?? 0) || run.elapsed || 0;
  if (meters < MIN_RUN_METERS || seconds < MIN_RUN_SECONDS) return null;
  const pace = (seconds / meters) * 1000;
  if (pace < 150 || pace > 1200) return null; // 2:30 tot 20:00 /km, anders een tikfout
  const hr = Number(run.avgHr ?? run.activity?.avgHr) || null;
  return { id: run.id, name: run.name, startedAt: run.startedAt, meters, seconds, pace, avgHr: hr && hr >= 60 && hr <= 230 ? hr : null };
}

// Beste prestatie per recordafstand: het snelste gemiddelde tempo over een
// loop van minstens die afstand, omgerekend naar de tijd op die afstand.
// `exact` = de loop was (bijna) precies die afstand; anders is het een
// ondergrens (je liep minstens zo snel). `recent` = binnen 14 dagen.
function records(runs: RunInput[] = [], { now = Date.now() }: { now?: number } = {}): PersonalRecord[] {
  const list = runs.map(metrics).filter((entry): entry is Metrics => entry !== null);
  const clock = new Map(runs.map((run) => [run.id, Math.max(run.activity?.elapsedTime ?? 0, run.activity?.movingTime ?? 0, run.activity ? 0 : run.elapsed)]));
  // Snelste stukken binnen een loopje (sinds 0.9, uit de streams): echte
  // tijden op precies die afstand, ook als het loopje langer was.
  const efforts: { meters: number; seconds: number; run: RecordRun }[] = [];
  for (const run of runs) {
    const be = !run.deleted && run.activity?.bestEfforts;
    if (!be) continue;
    for (const [k, sec] of Object.entries(be)) efforts.push({ meters: Number(k), seconds: sec, run: { id: run.id, name: run.name, startedAt: run.startedAt, meters: Number(run.distance) || null } });
  }
  const out: PersonalRecord[] = [];
  for (const d of RECORD_DISTANCES) {
    let best: { time: number; pace: number; exact: boolean; run: RecordRun; effort?: true } | null = null;
    if (!d.effortsOnly) {
      for (const m of list) {
        if (m.meters < d.meters * (1 - DISTANCE_TOLERANCE)) continue;
        const pace = d.onTheClock ? ((clock.get(m.id) ?? m.seconds) / m.meters) * 1000 : m.pace;
        const time = (pace * d.meters) / 1000;
        if (!best || time < best.time || (time === best.time && m.startedAt < best.run.startedAt)) {
          best = { time, pace, exact: Math.abs(m.meters - d.meters) <= d.meters * DISTANCE_TOLERANCE, run: m };
        }
      }
    }
    for (const e of efforts) {
      if (e.meters !== d.meters) continue;
      // Een echte tijd op de afstand wint van een gemiddelde bij gelijke tijd.
      if (!best || e.seconds < best.time || (e.seconds === Math.round(best.time) && !best.exact)) {
        best = { time: e.seconds, pace: (e.seconds / d.meters) * 1000, exact: true, run: e.run, effort: true };
      }
    }
    if (!best) continue;
    const { effortsOnly: _effortsOnly, onTheClock: _onTheClock, ...rest } = d;
    out.push({
      ...rest,
      time: Math.round(best.time),
      pace: Math.round(best.pace),
      exact: best.exact,
      recent: now - best.run.startedAt <= 14 * 86400000,
      run: best.run,
      ...(best.effort ? { effort: true } : {}),
    });
  }
  return out;
}

// Referentiehartslag voor "tempo bij gelijke hartslag": 70% van je
// hartslagreserve (bovenkant zone 2, Karvonen), of 145 zonder profiel.
function referenceHr(profile: ProfileInput = {}): number {
  const max = profile.maxHr ?? 0;
  const restHr = profile.restHr ?? 0;
  const rest = restHr > 25 && restHr < 110 ? restHr : 60;
  if (max > 120 && max > rest) return Math.round(rest + 0.7 * (max - rest));
  return 145;
}

// Tempo omgerekend naar de referentiehartslag. Aanname: binnen het
// aerobe bereik loopt je snelheid ongeveer recht evenredig op met je
// hartslag boven rust. Een benadering, bedoeld voor de trend, niet als
// absoluut getal.
function paceAtHr(m: Metrics | null, refHr: number, restHr?: number | null): number | null {
  if (!m?.avgHr) return null;
  const rest = restHr !== undefined && restHr !== null && restHr > 25 && restHr < 110 ? restHr : 60;
  if (m.avgHr - rest < 20 || refHr - rest < 20) return null;
  const speed = m.meters / m.seconds; // m/s
  const speedAtRef = speed * ((refHr - rest) / (m.avgHr - rest));
  return 1000 / speedAtRef;
}

const median = (xs: number[]): number => {
  const s = xs.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] ?? 0) : ((s[mid - 1] ?? 0) + (s[mid] ?? 0)) / 2;
};

// 'JJJJ-MM' van een tijdstip in een tijdzone (standaard die van het toestel).
function monthOf(ms: number, timeZone?: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit' }).formatToParts(new Date(ms));
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}`;
}

function lastMonths(count: number, now: number, timeZone?: string): string[] {
  const [y = 0, m = 1] = monthOf(now, timeZone).split('-').map(Number);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}

// Trend van het tempo bij de referentiehartslag, per maand (mediaan).
// Alleen rustige, gelijkmatige loopjes: `isSteady(run)` bepaalt dat
// (intervallen met wandelpauzes geven een vertekend gemiddelde).
// `change` = verschil in s/km tussen de eerste en laatste maand met
// gegevens; negatief = sneller bij dezelfde hartslag.
export interface EfficiencyTrend {
  refHr: number
  series: { month: string; pace: number | null; runs: number }[]
  points: { startedAt: number; pace: number; avgHr: number | null; actualPace: number }[]
  change: number | null
}

export interface SummaryOptions {
  profile?: ProfileInput
  months?: number
  now?: number
  meters?: number
  timeZone?: string
  isSteady?: (run: RunInput) => boolean
}

function efficiencyTrend(runs: RunInput[] = [], { profile = {}, months = 6, now = Date.now(), timeZone, isSteady = () => true }: SummaryOptions = {}): EfficiencyTrend {
  const refHr = referenceHr(profile);
  const keys = lastMonths(months, now, timeZone);
  const buckets = new Map<string, number[]>(keys.map((key) => [key, []]));
  const points: EfficiencyTrend['points'] = [];
  for (const run of runs) {
    if (!isSteady(run)) continue;
    const m = metrics(run);
    const pace = paceAtHr(m, refHr, profile.restHr);
    if (!m || !pace) continue;
    const key = monthOf(m.startedAt, timeZone);
    const bucket = buckets.get(key);
    if (!bucket) continue;
    bucket.push(pace);
    points.push({ startedAt: m.startedAt, pace: Math.round(pace), avgHr: m.avgHr, actualPace: Math.round(m.pace) });
  }
  const series = keys.map((month) => {
    const xs = buckets.get(month) ?? [];
    return { month, pace: xs.length ? Math.round(median(xs)) : null, runs: xs.length };
  });
  const filled = series.filter((entry): entry is { month: string; pace: number; runs: number } => entry.pace !== null);
  const first = filled[0];
  const last = filled[filled.length - 1];
  const change = filled.length >= 2 && first && last ? last.pace - first.pace : null;
  return { refHr, series, points: points.sort((a, b) => a.startedAt - b.startedAt), change };
}

// VDOT van een loopje. Een training is geen wedstrijd, dus dit is een
// ondergrens: de beste van de afgelopen weken zegt het meest.
function runVdot(m: Metrics | null): number | null {
  return m && m.meters >= 1500 ? Zones.vdotFromRace(m.meters, m.seconds) : null;
}

/** The whole run, or its fastest stretch when that says more: the average of an interval training includes every recovery. */
function bestPart(run: RunInput): { vdot: number; part: Metrics } | null {
  const whole = metrics(run);
  if (!whole) return null;
  const stretches = Object.entries(run.activity?.bestEfforts ?? {})
    .map(([meters, seconds]): Metrics => ({ ...whole, meters: Number(meters), seconds, pace: (seconds / Number(meters)) * 1000, stretch: true }))
    // Faster than 2:30 per km is a GPS jump, as in `metrics`.
    .filter((stretch) => stretch.pace >= 150);
  let best: { vdot: number; part: Metrics } | null = null;
  for (const part of [whole, ...stretches]) {
    const vdot = runVdot(part);
    if (vdot && (!best || vdot > best.vdot)) best = { vdot, part };
  }
  return best;
}

// Voorspelde 5 km-tijd (en andere afstanden) uit de beste prestatie van
// de laatste 12 weken: een loopje met afstand, of de wedstrijdtijd uit het
// profiel als die recent genoeg is (zonder datum telt hij altijd mee).
export type Prediction = { vdot: number; meters: number; time: number | null } & (
  | { source: 'run'; run: Metrics }
  | { source: 'profile'; race: { meters: number; seconds: number; date: string | null } }
)

type BestSource = { vdot: number; source: 'run'; run: Metrics } | { vdot: number; source: 'profile'; race: { meters: number; seconds: number; date: string | null } }

function prediction(runs: RunInput[] = [], { profile = {}, now = Date.now(), meters = 5000 }: SummaryOptions = {}): Prediction | null {
  const since = now - PREDICTION_WEEKS * 7 * 86400000;
  let best: BestSource | null = null;
  for (const run of runs) {
    if (run.startedAt < since) continue;
    const own = bestPart(run);
    if (own && (!best || own.vdot > best.vdot)) best = { vdot: own.vdot, source: 'run', run: own.part };
  }
  if (profile.raceDistance && profile.raceTime) {
    const raceMs = profile.raceDate ? Date.parse(`${profile.raceDate}T12:00:00Z`) : null;
    const vdot = Zones.vdotFromRace(profile.raceDistance, profile.raceTime);
    if (vdot && (!raceMs || raceMs >= since) && (!best || vdot > best.vdot)) best = { vdot, source: 'profile', race: { meters: profile.raceDistance, seconds: profile.raceTime, date: profile.raceDate || null } };
  }
  if (!best) return null;
  // A stretch of exactly this distance is a measured time; VDOT is rounded, so it would come out a few seconds off.
  const measured = best.source === 'run' && best.run.stretch && best.run.meters === meters ? best.run.seconds : null;
  return { ...best, meters, time: measured ?? Zones.predictTime(best.vdot, meters) };
}

// Beste VDOT per maand: laat zien of je fitter wordt.
export interface VdotMonth {
  month: string
  vdot: number | null
  time5k: number | null
}

function vdotTrend(runs: RunInput[] = [], { months = 6, now = Date.now(), timeZone }: SummaryOptions = {}): VdotMonth[] {
  const keys = lastMonths(months, now, timeZone);
  const best = new Map<string, number | null>(keys.map((key) => [key, null]));
  for (const run of runs) {
    const own = bestPart(run);
    if (!own) continue;
    const { vdot } = own;
    const key = monthOf(run.startedAt, timeZone);
    const current = best.get(key);
    if (current !== undefined && (current === null || vdot > current)) best.set(key, vdot);
  }
  return keys.map((month) => {
    const vdot = best.get(month) ?? null;
    return { month, vdot, time5k: vdot ? Zones.predictTime(vdot, 5000) : null };
  });
}

// Was dit een gelijkmatige loop? Intervallen (herhalingen, snelle stukken,
// wandel- of rustpauzes, oefeningen) niet: dan zegt het gemiddelde tempo
// bij de gemiddelde hartslag weinig. Loopjes zonder bekende training
// (handmatig, Strava) tellen als gelijkmatig.
const UNSTEADY_KINDS = new Set<string>(['fast', 'walk', 'rest', 'drill']);

function isSteadyTraining(training: Pick<Training, 'items'> | null | undefined): boolean {
  if (!Array.isArray(training?.items)) return true;
  return training.items.every((item: Item) => item.type !== 'repeat' && !UNSTEADY_KINDS.has(item.kind));
}

// Geeft isSteady(run) voor efficiencyTrend. `findPreset` = Workout.findPreset.
function steadyFilter(trainings: (TrainingRecord & { deleted?: boolean })[] = [], findPreset: (presetId: string) => Pick<Training, 'items'> | null = () => null): (run: RunInput) => boolean {
  const byId = new Map(trainings.filter((training) => !training.deleted).map((training) => [training.id, training]));
  return (run) => {
    const id = run.trainingId;
    if (!id) return true;
    const training = id.startsWith('preset-') ? findPreset(id.slice(7)) : byId.get(id);
    return isSteadyTraining(training);
  };
}

// Alles in één keer voor het scherm en de export.
function summary(runs: RunInput[] = [], opts: SummaryOptions = {}) {
  return {
    records: records(runs, opts),
    trend: efficiencyTrend(runs, opts),
    prediction: prediction(runs, opts),
    vdotTrend: vdotTrend(runs, opts),
    counted: runs.map(metrics).filter(Boolean).length,
    withHr: runs.map(metrics).filter((entry) => entry?.avgHr).length,
  };
}


export { RECORD_DISTANCES, DISTANCE_TOLERANCE, PREDICTION_WEEKS, metrics, records, referenceHr, paceAtHr, efficiencyTrend, prediction, vdotTrend, summary, monthOf, isSteadyTraining, steadyFilter }
