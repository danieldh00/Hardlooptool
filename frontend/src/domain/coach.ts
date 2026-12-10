import * as Stats from './stats'
import * as Workout from './workout'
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
  const ahead = trainings
    .filter((t) => !t.deleted)
    .reduce((s, t) => s + (t.plannedDates || []).filter((d) => d >= day && d <= Stats.addDays(day, 6)).length * Workout.totalDuration(t), 0);
  if (past >= 30 * 60 && ahead > past * 1.3) {
    out.push({ code: 'planned', level: 'opletten', text: `De komende 7 dagen staat ${Math.round(ahead / 60)} min gepland, ${Math.round((ahead / past - 1) * 100)}% meer dan je gemiddelde week. Meer dan 10-30% erbij per week is riskant.` });
  }
  return out;
}

// ---------- schema op maat ----------
// (Generator, sessies en planToTrainings volgen met het Coach-scherm.)

const GOALS: Record<number, { label: string; long: [number, number]; weekCap: number }> = {
  5000: { label: '5 km', long: [35, 60], weekCap: 240 },
  10000: { label: '10 km', long: [45, 80], weekCap: 300 },
  21098: { label: 'Halve marathon', long: [60, 110], weekCap: 380 },
};


export { loadSummary, warnings, runLoad, GOALS, DEFAULT_RPE }
