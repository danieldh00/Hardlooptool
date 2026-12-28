// Weersverwachting bij geplande trainingen, via Open-Meteo (gratis, geen
// account of sleutel). De browser haalt het zelf op: zo werkt het in de
// add-on en standalone gelijk en hoeft de server niet naar buiten. De plaats
// staat in de instellingen van dit toestel. Ook te require()'en voor tests.

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_DAYS = 16; // maximum van Open-Meteo
const CACHE_MS = 60 * 60 * 1000;
const CACHE_KEY = 'hl:weather';

// WMO-weercodes (zoals Open-Meteo ze geeft) naar icoon en omschrijving.
const CODES: [number[], string, string][] = [
  [[0], '☀️', 'Zonnig'],
  [[1], '🌤️', 'Licht bewolkt'],
  [[2], '⛅', 'Half bewolkt'],
  [[3], '☁️', 'Bewolkt'],
  [[45, 48], '🌫️', 'Mist'],
  [[51, 53, 55, 56, 57], '🌦️', 'Motregen'],
  [[61, 63, 80, 81], '🌧️', 'Regen'],
  [[65, 82], '🌧️', 'Zware regen'],
  [[66, 67], '🌧️', 'IJzel'],
  [[71, 73, 75, 77, 85, 86], '🌨️', 'Sneeuw'],
  [[95, 96, 99], '⛈️', 'Onweer'],
];

export interface Place { name?: string; lat: number; lon: number }
export interface Day { code: number; tMax: number; tMin: number; rain: number | null; wind: number | null }

function describe(code: number): { icon: string; text: string } {
  const hit = CODES.find(([codes]) => codes.includes(code));
  return hit ? { icon: hit[1], text: hit[2] } : { icon: '🌡️', text: 'Onbekend' };
}

// Kledingadvies op gevoelstemperatuur tijdens het lopen (je warmt ~10
// graden op). Bewust grof: een hint, geen voorschrift.
function clothing(day: Day): string {
  const t = day.tMax;
  const tips: string[] = [];
  if (t < 0) tips.push('lange tight, thermoshirt, jasje, muts en handschoenen');
  else if (t < 6) tips.push('lange tight, lange mouw, handschoenen');
  else if (t < 11) tips.push('lange tight of 3/4, lange mouw');
  else if (t < 17) tips.push('korte broek, lange of korte mouw');
  else if (t < 23) tips.push('korte broek en shirt');
  else tips.push('zo luchtig mogelijk, drinken mee en liefst vroeg of laat lopen');
  if ((day.rain ?? 0) >= 60) tips.push('regenjasje of pet');
  if ((day.wind ?? 0) >= 30) tips.push('veel wind: begin met wind tegen');
  if ([66, 67, 71, 73, 75, 77, 85, 86].includes(day.code) || day.tMin <= 0) tips.push('kans op gladheid');
  return tips.join('; ');
}

// Zet het antwoord van Open-Meteo om naar { 'JJJJ-MM-DD': dag }.
function parseForecast(json: unknown): Record<string, Day> {
  const out: Record<string, Day> = {};
  const daily = (json as { daily?: Record<string, (number | null)[] | undefined> } | null)?.daily;
  const time = daily?.time as unknown as string[] | undefined;
  if (!daily || !Array.isArray(time)) return out;
  const at = (key: string, i: number): number | null => daily[key]?.[i] ?? null;
  time.forEach((day, i) => {
    const code = at('weather_code', i);
    const tMax = at('temperature_2m_max', i);
    const tMin = at('temperature_2m_min', i);
    // The last days of the forecast are sometimes empty; zero degrees and sunny would be made up.
    if (code === null || tMax === null || tMin === null) return;
    const wind = at('wind_speed_10m_max', i);
    out[day] = { code, tMax: Math.round(tMax), tMin: Math.round(tMin), rain: at('precipitation_probability_max', i), wind: wind === null ? null : Math.round(wind) };
  });
  return out;
}

function forecastUrl(place: Place): string {
  const q = new URLSearchParams({
    latitude: String(place.lat),
    longitude: String(place.lon),
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max',
    timezone: 'auto',
    forecast_days: String(FORECAST_DAYS),
  });
  return `${FORECAST_URL}?${q}`;
}

// Verwachting per dag, een uur gecachet in localStorage (per plaats).
async function forecast(place: Place | null): Promise<Record<string, Day>> {
  if (!place) return {};
  const key = `${place.lat},${place.lon}`;
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as { key: string; at: number; days: Record<string, Day> } | null;
    if (cached?.key === key && Date.now() - cached.at < CACHE_MS) return cached.days;
  } catch {
    /* geen of kapotte cache */
  }
  const res = await fetch(forecastUrl(place), { credentials: 'omit' });
  if (!res.ok) throw new Error(`Weer ophalen mislukt (${res.status})`);
  const days = parseForecast(await res.json());
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ key, at: Date.now(), days }));
  } catch {
    /* vol: dan zonder cache */
  }
  return days;
}

// Plaatsnaam zoeken. Coördinaten afgerond op 2 decimalen (~1 km): genoeg
// voor het weer en niet je exacte adres.
async function geocode(name: string): Promise<{ name: string; lat: number; lon: number } | null> {
  const q = new URLSearchParams({ name, count: '1', language: 'nl', format: 'json' });
  const res = await fetch(`${GEOCODE_URL}?${q}`, { credentials: 'omit' });
  if (!res.ok) throw new Error('Zoeken mislukt');
  const found = (await res.json()) as { results?: { name: string; admin1?: string; country: string; latitude: number; longitude: number }[] };
  const hit = found.results?.[0];
  if (!hit) return null;
  const region = hit.admin1 && hit.admin1 !== hit.name ? hit.admin1 : hit.country;
  return { name: [hit.name, region].filter(Boolean).join(', '), lat: round(hit.latitude), lon: round(hit.longitude) };
}

const round = (n: number): number => Math.round(n * 100) / 100;

function clearCache(): void {
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {
    /* niets */
  }
}


export { describe, clothing, parseForecast, forecastUrl, forecast, geocode, round, clearCache, FORECAST_DAYS }
