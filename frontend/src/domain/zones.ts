import type { TargetKey } from './workout'

/** Pace range [slow, fast] in seconds per km. */
export type PaceRange = [number, number]
export type PaceZoneKey = 'easy' | 'marathon' | 'threshold' | 'interval' | 'repetition'
export type SouplesseKey = 'sp200' | 'sp400' | 'sp800'
export type TrainingPaces = Record<PaceZoneKey, PaceRange> & Record<SouplesseKey, PaceRange>

// Trainingszones en voorspellingen. Gedeeld tussen browser (`window.Zones`)
// en backend (require). Geen DOM, alleen pure functies.
//
// VDOT volgens Jack Daniels & Jimmy Gilbert (Oxygen Power, 1979): uit één
// recente wedstrijdtijd volgt een "effectieve VO2max", en daaruit de
// tempo's per zone en voorspelde tijden op andere afstanden. De
// zonegrenzen (percentage van VDOT) zijn een benadering van de tabellen uit
// Daniels' Running Formula; hartslagzones via Karvonen (hartslagreserve).

// Zelfde sleutels als Workout.TARGETS. [traag, snel] als fractie van VDOT.
const PACE_ZONES: Record<PaceZoneKey, { range: [number, number]; label: string; use: string }> = {
  easy: { range: [0.59, 0.68], label: 'Rustig (E)', use: 'Duurlopen, warming-up, herstel: je kunt praten.' },
  marathon: { range: [0.78, 0.82], label: 'Marathontempo (M)', use: 'Stevig maar lang vol te houden.' },
  threshold: { range: [0.86, 0.89], label: 'Drempeltempo (T)', use: 'Comfortabel zwaar, ~1 uur vol te houden; blokken van 5-20 min.' },
  interval: { range: [0.96, 1.0], label: 'Intervaltempo (I)', use: 'Zwaar, ~3-5 km-wedstrijdtempo; blokken van 2-5 min.' },
  repetition: { range: [1.04, 1.1], label: 'Snelheid (R)', use: 'Snel en ontspannen, ~1500 m-tempo; 200-400 m met ruim herstel.' },
};

const RACE_DISTANCES: { meters: number; label: string }[] = [
  { meters: 1609, label: '1 mijl' },
  { meters: 5000, label: '5 km' },
  { meters: 10000, label: '10 km' },
  { meters: 15000, label: '15 km' },
  { meters: 21098, label: 'Halve marathon' },
  { meters: 42195, label: 'Marathon' },
];

// Zuurstofkosten bij snelheid v (m/min).
const vo2AtSpeed = (v: number): number => -4.6 + 0.182258 * v + 0.000104 * v * v;

// Fractie van VO2max die je t minuten kunt volhouden.
const fractionForMinutes = (t: number): number => 0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t);

// VDOT uit een wedstrijd: afstand in meters, tijd in seconden.
function vdotFromRace(meters: number, seconds: number): number | null {
  if (!(meters > 0 && seconds > 0)) return null;
  const t = seconds / 60;
  const v = meters / t;
  const vdot = vo2AtSpeed(v) / fractionForMinutes(t);
  return Number.isFinite(vdot) && vdot > 10 && vdot < 90 ? Math.round(vdot * 10) / 10 : null;
}

// Snelheid (m/min) waarbij je zuurstofverbruik `vo2` is (inverse van vo2AtSpeed).
function speedForVo2(vo2: number): number {
  const a = 0.000104;
  const b = 0.182258;
  const c = -4.6 - vo2;
  return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a);
}

// Tempo in seconden per km bij een fractie van VDOT.
const paceAt = (vdot: number, fraction: number): number => 60000 / speedForVo2(vdot * fraction);

// Per zone [traagste, snelste] tempo in s/km.
// Souplessemethode (Klaas Lok): tempo's afgeleid van wedstrijdtempo's.
// [afstand traag, factor traag, afstand snel, factor snel]; tempo = voorspelde
// wedstrijdtijd per km op die afstand × factor.
const SOUPLESSE_ZONES: Record<SouplesseKey, { label: string; basis: [number, number, number, number]; use: string }> = {
  sp200: { label: 'Souplesse ~200 m', basis: [3000, 1.02, 3000, 0.99], use: 'Rond je 3 km-wedstrijdtempo: snel maar ontspannen, herstel over dezelfde afstand.' },
  sp400: { label: 'Souplesse ~400 m', basis: [10000, 1.0, 5000, 1.0], use: 'Tussen je 10 en 5 km-wedstrijdtempo, ontspannen blijven.' },
  sp800: { label: 'Souplesse ~800-1000 m', basis: [10000, 1.04, 10000, 1.0], use: 'Rond je 10 km-wedstrijdtempo of iets rustiger.' },
};

function souplessePaces(vdot: number | null): Record<SouplesseKey, PaceRange> | null {
  if (!vdot) return null;
  const pace = (meters: number, factor: number): number => Math.round(((predictTime(vdot, meters) ?? 0) / meters) * 1000 * factor);
  const out = {} as Record<SouplesseKey, PaceRange>;
  for (const key of Object.keys(SOUPLESSE_ZONES) as SouplesseKey[]) {
    const z = SOUPLESSE_ZONES[key];
    out[key] = [pace(z.basis[0], z.basis[1]), pace(z.basis[2], z.basis[3])];
  }
  return out;
}

function trainingPaces(vdot: number | null): TrainingPaces | null {
  if (!vdot) return null;
  const out = {} as Record<PaceZoneKey, PaceRange>;
  for (const key of Object.keys(PACE_ZONES) as PaceZoneKey[]) {
    const z = PACE_ZONES[key];
    out[key] = [Math.round(paceAt(vdot, z.range[0])), Math.round(paceAt(vdot, z.range[1]))];
  }
  return { ...out, ...souplessePaces(vdot) } as TrainingPaces;
}

// Voorspelde tijd (s) op een afstand bij een VDOT (bisectie op vdotFromRace).
function predictTime(vdot: number | null, meters: number): number | null {
  if (!vdot || !(meters > 0)) return null;
  let lo = meters / 10; // 10 m/s: sneller dan het wereldrecord
  let hi = meters * 2; // 0,5 m/s: wandelen
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const v = vo2AtSpeed(meters / (mid / 60)) / fractionForMinutes(mid / 60);
    if (v > vdot) lo = mid;
    else hi = mid;
  }
  return Math.round((lo + hi) / 2);
}

// Hartslagzones (Karvonen): [onder, boven] in slagen per minuut.
const HR_ZONES: { key: string; label: string; range: [number, number] }[] = [
  { key: 'z1', label: 'Zone 1 – herstel', range: [0.5, 0.6] },
  { key: 'z2', label: 'Zone 2 – rustig', range: [0.6, 0.7] },
  { key: 'z3', label: 'Zone 3 – tempo', range: [0.7, 0.8] },
  { key: 'z4', label: 'Zone 4 – drempel', range: [0.8, 0.9] },
  { key: 'z5', label: 'Zone 5 – maximaal', range: [0.9, 1.0] },
];

function hrZones(maxHr: number | null | undefined, restHr: number | null | undefined): (typeof HR_ZONES[number] & { bpm: [number, number] })[] | null {
  if (!maxHr || !(maxHr > 100 && maxHr < 230)) return null;
  const rest = restHr && restHr > 25 && restHr < maxHr ? restHr : 60;
  const reserve = maxHr - rest;
  return HR_ZONES.map((z) => ({ ...z, bpm: [Math.round(rest + reserve * z.range[0]), Math.round(rest + reserve * z.range[1])] }));
}

// 312 -> "5:12"
function formatPace(secPerKm: number): string {
  const s = Math.round(secPerKm);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// "5:05–5:40 /km" (traag–snel omgedraaid naar snel–traag leest prettiger)
function formatRange([slow, fast]: PaceRange): string {
  return `${formatPace(fast)}–${formatPace(slow)} /km`;
}

// Voor de spraak: 312 -> "5 minuut 12 per kilometer"
function spokenPace(secPerKm: number): string {
  const s = Math.round(secPerKm);
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return rest ? `${m} ${rest < 10 ? 'nul ' : ''}${rest} per kilometer` : `${m} minuten per kilometer`;
}

// Doeltempo van een stap: midden van de zone, of null zonder profiel.
function targetPace(vdot: number | null, target: TargetKey): { slow: number; fast: number; mid: number } | null {
  const paces = trainingPaces(vdot);
  const range = paces?.[target];
  if (!range) return null;
  const [slow, fast] = range;
  return { slow, fast, mid: Math.round((slow + fast) / 2) };
}


export { paceAt, PACE_ZONES, SOUPLESSE_ZONES, souplessePaces, RACE_DISTANCES, HR_ZONES, vdotFromRace, trainingPaces, predictTime, hrZones, formatPace, formatRange, spokenPace, targetPace }
