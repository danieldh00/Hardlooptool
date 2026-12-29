import { RACE_LABEL } from './duo'
import { sportOf } from './sport'
import * as Stats from './stats'
import * as Workout from './workout'
import * as Zones from './zones'
import type { HistoryRecord, Run } from './types'
import type { TrainingRecord } from './workout'

// Belasting, blessuresignalen en het schema op maat. Gedeeld tussen browser
// (`window.Coach`) en backend (require). Hangt af van workout.js, stats.js en
// zones.js; in de browser staan die als globals, in Node via require.

// ---------- belasting (sessie-RPE) ----------

// Belasting van een loopje = RPE × minuten (Foster, sessie-RPE). Zonder
// ingevulde RPE rekenen we met 5 ("iets zwaar") en melden dat.
const DEFAULT_RPE = 5;

type Rated = Pick<HistoryRecord, 'rpe' | 'elapsed'>

function runLoad(h: Rated): number {
  return (Number.isInteger(h.rpe) ? (h.rpe as number) : DEFAULT_RPE) * ((h.elapsed || 0) / 60);
}

// Acute belasting = laatste 7 dagen; chronisch = gemiddelde week over de
// laatste 28 dagen. ACWR = acuut / chronisch (Gabbett). Pas zinvol met
// minstens 3 weken historie.
type LoadStatus = 'laag' | 'goed' | 'opletten' | 'hoog'

interface LoadSummary {
  acute: number
  chronic: number
  ratio: number | null
  status: LoadStatus | null
  unrated: number
}

interface Warning {
  code: 'load' | 'pain' | 'planned'
  level: 'hoog' | 'opletten'
  text: string
}

type Loose = Pick<Run, 'startedAt' | 'elapsed' | 'rpe' | 'painArea' | 'painLevel'> & { deleted?: boolean }

function loadSummary({ history = [], today, timeZone }: { history?: Loose[]; today?: string; timeZone?: string } = {}): LoadSummary {
  const day = today || Stats.dayOf(Date.now(), timeZone);
  const runs = history.filter((h) => !h.deleted).map((h) => ({ ...h, day: Stats.dayOf(h.startedAt, timeZone) }));
  const since = (n: number): string => Stats.addDays(day, -(n - 1));
  const inLast = (n: number) => runs.filter((h) => h.day >= since(n) && h.day <= day);
  const acute = inLast(7).reduce((s, h) => s + runLoad(h), 0);
  const chronic = inLast(28).reduce((s, h) => s + runLoad(h), 0) / 4;
  const first = runs.reduce((min, h) => (h.day < min ? h.day : min), day);
  const enoughHistory = first <= Stats.addDays(day, -21);
  const ratio = enoughHistory && chronic > 0 ? Math.round((acute / chronic) * 100) / 100 : null;
  let status: LoadStatus | null = null;
  if (ratio !== null) status = ratio < 0.8 ? 'laag' : ratio <= 1.3 ? 'goed' : ratio <= 1.5 ? 'opletten' : 'hoog';
  return {
    acute: Math.round(acute),
    chronic: Math.round(chronic),
    ratio,
    status,
    unrated: inLast(28).filter((h) => !Number.isInteger(h.rpe)).length,
  };
}

// Signalen om gas terug te nemen. Bewust voorzichtig en zonder diagnose.
function warnings({ history = [], trainings = [], today, timeZone }: { history?: Loose[]; trainings?: TrainingRecord[]; today?: string; timeZone?: string } = {}): Warning[] {
  const day = today || Stats.dayOf(Date.now(), timeZone);
  const out: Warning[] = [];
  const load = loadSummary({ history, today: day, timeZone });
  if (load.status === 'hoog') out.push({ code: 'load', level: 'hoog', text: `Je belasting van de afgelopen week is ${String(load.ratio).replace('.', ',')}× je gemiddelde: een grote sprong vergroot de kans op blessures. Plan een paar rustige dagen.` });
  else if (load.status === 'opletten') out.push({ code: 'load', level: 'opletten', text: `Je bouwt snel op (belasting ${String(load.ratio).replace('.', ',')}× je gemiddelde). Houd de komende dagen rustig.` });

  const runs = history.filter((h) => !h.deleted).map((h) => ({ ...h, day: Stats.dayOf(h.startedAt, timeZone) }));
  const recentPain = runs.filter((h) => h.painArea && h.day >= Stats.addDays(day, -13));
  const severe = recentPain.filter((h) => (h.painLevel ?? 0) >= 5 && h.day >= Stats.addDays(day, -6));
  if (severe.length) out.push({ code: 'pain', level: 'hoog', text: `Je meldde flinke pijn (${Stats.painLabel(severe[0]?.painArea).toLowerCase()}, ${String(severe[0]?.painLevel)}/10). Niet doorlopen op pijn: rust, en ga bij aanhoudende klachten naar een fysiotherapeut.` });
  else {
    const byArea: Record<string, number> = {};
    for (const h of recentPain) byArea[h.painArea as string] = (byArea[h.painArea as string] ?? 0) + 1;
    const repeated = Object.entries(byArea).find(([, n]) => n >= 2);
    if (repeated) out.push({ code: 'pain', level: 'opletten', text: `${Stats.painLabel(repeated[0])}: ${repeated[1]}× pijn in twee weken. Loop rustiger of korter en houd het in de gaten.` });
  }

  // Geplande looptijd komende 7 dagen vs. gemiddelde van de vorige 3 weken.
  const past = runs.filter((h) => h.day >= Stats.addDays(day, -21) && h.day < day).reduce((s, h) => s + (h.elapsed || 0), 0) / 3;
  // Schema's wisselen een lichte met een zware week af. Is de week erna ook
  // gepland, dan telt daarom het gemiddelde van die twee.
  const plannedBetween = (from: number, to: number): number => trainings
    .filter((t) => !t.deleted && sportOf(t) === 'run') // de geschiedenis hier bevat alleen loopjes
    .reduce((s, t) => s + (t.plannedDates || []).filter((d) => d >= Stats.addDays(day, from) && d <= Stats.addDays(day, to)).length * Workout.totalDuration(t), 0);
  const [first, second] = [plannedBetween(0, 6), plannedBetween(7, 13)];
  const ahead = second > 0 ? (first + second) / 2 : first;
  if (past >= 30 * 60 && ahead > past * 1.3) {
    out.push({ code: 'planned', level: 'opletten', text: `${second > 0 ? `De komende twee weken staat gemiddeld ${Math.round(ahead / 60)} min per week gepland` : `De komende 7 dagen staat ${Math.round(ahead / 60)} min gepland`}, ${Math.round((ahead / past - 1) * 100)}% meer dan je gemiddelde week. Meer dan 10-30% erbij per week is riskant.` });
  }
  return out;
}

// ---------- schema op maat ----------

const GOALS: Record<number, { label: string; long: [number, number]; weekCap: number }> = {
  5000: { label: '5 km', long: [35, 60], weekCap: 240 },
  10000: { label: '10 km', long: [45, 80], weekCap: 300 },
  21098: { label: 'Halve marathon', long: [60, 110], weekCap: 380 },
};

// Vaste loopdagen per aantal dagen (0 = maandag).
const DEFAULT_DAYS: Record<number, number[]> = { 2: [1, 5], 3: [1, 3, 6], 4: [1, 3, 5, 6], 5: [0, 1, 3, 5, 6], 6: [0, 1, 2, 3, 5, 6] };

type Step = Workout.Step
type Item = Workout.Item
type TargetKey = Workout.TargetKey

const min = (m: number): number => Math.round(m) * 60;
const step = (kind: Workout.Kind, seconds: number, label?: string, target?: TargetKey): Step => {
  const s: Step = { type: 'step', kind, duration: Math.max(Workout.LIMITS.minStep, Math.round(seconds)) };
  if (label) s.label = label;
  if (target) s.target = target;
  return s;
};
const repeat = (times: number, steps: Step[]): Item => ({ type: 'repeat', times, steps });

const warmup = (m = 10): Step => step('warmup', min(m), 'Rustig inlopen', 'easy');
const cooldown = (m = 5): Step => step('cooldown', min(m), 'Rustig uitlopen', 'easy');

interface Built {
  name: string
  notes: string
  items: Item[]
}

// Het blok moet lang genoeg zijn voor wie er langer over doet dan gedacht,
// ook voor de rustigste loper: anders zegt de telefoon voor de finish al
// 'Uitwandelen'. Wie eerder klaar is tikt door, en die tijd telt niet mee.
const RACE_MARGIN = 1.2;

function raceSession(goal: number, raceSeconds: number, slowestSeconds: number): Built {
  const block = Math.min(Workout.LIMITS.maxStep, Math.ceil((Math.max(raceSeconds, slowestSeconds) * RACE_MARGIN) / 60) * 60);

  return {
    name: `Wedstrijd: ${GOALS[goal]?.label ?? ''}`,
    notes: 'Wedstrijddag! Rustig inlopen met een paar versnellingen, start beheerst en versnel in de tweede helft. De app loopt op tijd: tik op ⏭ als je over de finish bent.',
    items: [warmup(10), repeat(3, [step('fast', 15, 'Versnelling', 'repetition'), step('walk', 45, 'Wandelen')]), step('run', block, RACE_LABEL), step('cooldown', min(10), 'Uitwandelen')],
  };
}

// Schema op maat volgens de Souplessemethode (Klaas Lok, Het duurloopmisverstand): geen lange langzame
// duurlopen maar extensieve intervallen over ~200, ~400 en ~800/1000 m, snel maar ontspannen, herstel over
// dezelfde afstand, plus een wisselduurloop. Max ~1,5 uur per keer.
interface SouplesseBuild { r200: [number, number]; r400: [number, number]; long: number; rLong: [number, number]; wissel: [number, number] }
const SOUPLESSE: Record<number, SouplesseBuild> = {
  5000: { r200: [8, 16], r400: [6, 10], long: 800, rLong: [4, 7], wissel: [30, 45] },
  10000: { r200: [8, 16], r400: [6, 12], long: 1000, rLong: [4, 7], wissel: [35, 60] },
  21098: { r200: [8, 14], r400: [6, 12], long: 1000, rLong: [5, 8], wissel: [40, 80] },
};
const SP_TARGET: Record<number, TargetKey> = { 200: 'sp200', 400: 'sp400', 800: 'sp800', 1000: 'sp800' };
// Zonder wedstrijdtijd: afgestemd op ~35 min op de 5 km (zoals het vaste schema).
const SP_DEFAULT_PACE: Record<number, number> = { 200: 300, 400: 300, 800: 300, 1000: 300 };

function intervalSeconds(meters: number, vdot: number | null): number {
  const paces = vdot ? Zones.souplessePaces(vdot) : null;
  const range = paces?.[SP_TARGET[meters] as keyof typeof paces];
  const pace = range ? (range[0] + range[1]) / 2 : (SP_DEFAULT_PACE[meters] ?? 300);
  return Math.max(30, Math.round((pace * meters) / 1000 / 5) * 5);
}

// Lok: hooguit ~1,5 uur per training (inclusief 15 min in- en uitlopen).
const SP_MAX_SECONDS = 90 * 60;

function spIntervals(wanted: number, meters: number, vdot: number | null): Built {
  const sec = intervalSeconds(meters, vdot);
  const perRep = sec + Workout.souplesseRecoverySeconds(meters);
  const times = Math.max(3, Math.min(wanted, Math.floor((SP_MAX_SECONDS - min(15)) / perRep)));
  const tempo = meters === 200 ? 'rond je 3 km-tempo' : meters === 400 ? 'tussen je 5 en 10 km-tempo' : 'rond je 10 km-tempo of iets rustiger';
  return {
    name: `${times} × ${meters} m souplesse`,
    notes: `${times} × ~${meters} m snel maar ontspannen, ${tempo}. Herstel ~${Workout.souplesseRecoveryMeters(meters)} m (${meters === 1000 ? 'bij 1000 m 800 m, zoals Lok' : 'even ver als het interval'}, ${Workout.formatDuration(Workout.souplesseRecoverySeconds(meters))}): eerst ~20 s wandelen, dan heel rustig dribbelen. Ontspannen schouders, losse armen, soepele pas; verzuren is niet de bedoeling.`,
    items: [warmup(10), repeat(times, [{ ...step('fast', sec, `Snel & ontspannen (~${meters} m)`, SP_TARGET[meters]), distance: meters }, ...Workout.souplesseRecoverySteps(meters)]), cooldown(5)],
  };
}

function spWissel(minutes: number): Built {
  const blocks = Math.max(2, Math.round((minutes - 15) / 5));
  return {
    name: `Wisselduurloop ${15 + blocks * 5} min`,
    notes: 'Rustige duurloop met elke 5 minuten een versnelling van 20 s (geen sprint, ontspannen blijven). Vervangt de lange langzame duurloop.',
    items: [warmup(10), repeat(blocks, [step('easy', 280, 'Rustig lopen', 'easy'), step('fast', 20, 'Versnelling (geen sprint)', 'sp200')]), cooldown(5)],
  };
}

const lerp = ([a, b]: [number, number], t: number): number => Math.round(a + (b - a) * t);

type Phase = 'base' | 'build' | 'peak' | 'taper'

interface PlanSession extends Built {
  date: string
  type: 'souplesse' | 'race'
  planId?: string
}

interface PlanWeek {
  week: number
  monday: string
  phase: Phase
  recovery: boolean
  minutes: number
  sessions: PlanSession[]
}

interface PlanOptions {
  goalDistance: number | string
  goalDate: string
  startDate: string
  daysPerWeek?: number
  weekdays?: number[]
  vdot?: number | null
  goalTime?: number | null
  planId?: string
  /** Niveau van de rustigste loper, als er twee lopen. */
  steadyVdot?: number | null
}

// Bouwt een schema van startDate tot de wedstrijd op goalDate.
function generatePlan({ goalDistance, goalDate, startDate, daysPerWeek = 2, weekdays, vdot = null, goalTime = null, planId, steadyVdot = null }: PlanOptions): PlanWeek[] {
  const goal = Number(goalDistance);
  const g = GOALS[goal];
  const sp = SOUPLESSE[goal];
  if (!g || !sp) throw new Error('Kies 5 km, 10 km of halve marathon');
  if (!Workout.isDate(goalDate) || !Workout.isDate(startDate)) throw new Error('Ongeldige datum');
  const days = Math.max(2, Math.min(3, Math.round(daysPerWeek) || 2));
  const runDays = (weekdays?.length === days ? weekdays : (DEFAULT_DAYS[days] ?? [])).slice().sort((a, b) => a - b);
  const firstMonday = Stats.weekStart(startDate);
  const raceMonday = Stats.weekStart(goalDate);
  const weeks = Math.round((Date.parse(raceMonday) - Date.parse(firstMonday)) / (7 * 86400000)) + 1;
  if (weeks < 4) throw new Error('Kies een wedstrijd minstens 4 weken vooruit');
  if (weeks > 24) throw new Error('Kies een wedstrijd binnen 24 weken');

  const taperWeeks = goal === 21098 ? 2 : 1;
  const buildWeeks = weeks - taperWeeks;
  const raceSeconds = goalTime || (vdot ? Zones.predictTime(vdot, goal) : null) || ({ 5000: 30, 10000: 60, 21098: 130 }[goal] ?? 30) * 60;

  const out: PlanWeek[] = [];
  for (let w = 0; w < weeks; w++) {
    const isTaper = w >= buildWeeks;
    const isRaceWeek = w === weeks - 1;
    const recovery = !isTaper && w > 0 && (w + 1) % 4 === 0;
    const phase: Phase = isTaper ? 'taper' : w < Math.ceil(buildWeeks / 3) ? 'base' : w < Math.ceil((buildWeeks * 2) / 3) ? 'build' : 'peak';
    const progress = buildWeeks > 1 ? Math.min(1, w / (buildWeeks - 1)) : 1;
    const scale = isTaper ? 0.6 : recovery ? 0.7 : 1;
    const reps = (range: [number, number]): number => Math.max(3, Math.round(lerp(range, progress) * scale));
    // Lichte en zware weken wisselen elkaar af. De herstelweek is altijd licht en
    // telt niet mee in die afwisseling.
    const odd = recovery || (w - Math.floor(w / 4)) % 2 === 0;

    const short200 = (): Built => spIntervals(reps(sp.r200), 200, vdot);
    const short400 = (): Built => spIntervals(reps(sp.r400), 400, vdot);
    const long = (): Built => (odd ? spWissel(Math.round(lerp(sp.wissel, progress) * (isTaper ? 0.7 : recovery ? 0.8 : 1))) : spIntervals(reps(sp.rLong), sp.long, vdot));
    let builders: (() => Built)[];
    if (isRaceWeek) builders = [() => spIntervals(6, 200, vdot)];
    else if (days === 3) builders = [short200, short400, long];
    else builders = [odd ? short200 : short400, long];

    const monday = Stats.addDays(firstMonday, 7 * w);
    const sessions: PlanSession[] = [];
    builders.forEach((build, i) => {
      const date = Stats.addDays(monday, runDays[i] ?? 0);
      if (date < startDate) return;
      // Niet op of vlak voor de wedstrijd: tot en met twee dagen ervoor.
      if (date >= Stats.addDays(goalDate, -1)) return;
      sessions.push({ date, type: 'souplesse', ...build() });
    });
    if (isRaceWeek) sessions.push({ date: goalDate, type: 'race', ...raceSession(goal, raceSeconds, (steadyVdot ? Zones.predictTime(steadyVdot, goal) : null) ?? 0) });

    out.push({
      week: w + 1,
      monday,
      phase,
      recovery,
      minutes: Math.round(sessions.reduce((s, x) => s + Workout.totalDuration(x) / 60, 0)),
      sessions: sessions.map((x) => ({
        ...x,
        name: `${g.label} wk ${String(w + 1)}: ${x.name}`.slice(0, Workout.LIMITS.nameLength),
        planId,
      })),
    });
  }
  return out;
}

// Trainingsrecords (voor Store.trainings.put) uit een gegenereerd schema.
function planToTrainings(weeks: PlanWeek[]): Workout.Training[] {
  return weeks.flatMap((w) =>
    w.sessions.map((s) => Workout.sanitizeTraining({ name: s.name, notes: s.notes, items: s.items, plannedDates: [s.date], planId: s.planId })),
  );
}

const PHASE_LABELS: Record<Phase, string> = { base: 'Basis', build: 'Opbouw', peak: 'Wedstrijdspecifiek', taper: 'Afbouw (taper)' };

export { loadSummary, warnings, runLoad, generatePlan, planToTrainings, GOALS, DEFAULT_DAYS, PHASE_LABELS, DEFAULT_RPE }
export type { PlanWeek, PlanSession, PlanOptions }
