import { round } from './weather'

/** The weather at this moment, for the athlete on the Dashboard: what to wear, and what the sky looks like. */
export interface Outside {
  /** Degrees, measured and as it feels in the wind. */
  temperature: number
  feels: number
  /** WMO weather code. */
  code: number
  /** km/h */
  wind: number
  /** Snow on the ground. */
  snow: boolean
}
export interface Spot {
  lat: number
  lon: number
}

const CACHE_KEY = 'hl:outside'
const FRESH_MS = 30 * 60_000
/** Without a connection the last weather still counts for a while. */
const USABLE_MS = 3 * 3_600_000

export function outsideUrl(spot: Spot): string {
  // Two decimals is about a kilometre: enough for the weather, and not the exact place.
  const query = new URLSearchParams({
    latitude: String(round(spot.lat)),
    longitude: String(round(spot.lon)),
    current: 'temperature_2m,apparent_temperature,weather_code,wind_speed_10m,snow_depth',
    timezone: 'auto',
  })
  return `https://api.open-meteo.com/v1/forecast?${query.toString()}`
}

export function parseOutside(json: unknown): Outside | null {
  const current = (json as { current?: Record<string, unknown> } | null)?.current
  const read = (key: string): number | null => {
    const value = current?.[key]
    return typeof value === 'number' && Number.isFinite(value) ? value : null
  }
  const temperature = read('temperature_2m')
  if (temperature === null) return null
  return {
    temperature: Math.round(temperature),
    feels: Math.round(read('apparent_temperature') ?? temperature),
    code: read('weather_code') ?? 0,
    wind: Math.round(read('wind_speed_10m') ?? 0),
    snow: (read('snow_depth') ?? 0) >= 0.01,
  }
}

interface Kept {
  at: number
  spot: Spot
  outside: Outside
}
function kept(): Kept | null {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as Kept | null
  } catch {
    return null
  }
}

/** The weather now, or null when it is not known. `find` is only asked for the place when the answer has to be fetched. */
export async function outsideNow(find: () => Promise<Spot | null>, now = Date.now()): Promise<Outside | null> {
  const last = kept()
  const age = last ? now - last.at : Infinity
  const spot = await find().catch(() => null)
  const same = Boolean(last && spot && round(spot.lat) === last.spot.lat && round(spot.lon) === last.spot.lon)
  if (last && same && age >= 0 && age < FRESH_MS) return last.outside
  try {
    if (!spot) return null
    const response = await fetch(outsideUrl(spot), { credentials: 'omit' })
    const outside = response.ok ? parseOutside(await response.json()) : null
    if (outside) {
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify({ at: now, spot: { lat: round(spot.lat), lon: round(spot.lon) }, outside } satisfies Kept))
      } catch {
        // Full: then without a copy.
      }
      return outside
    }
  } catch {
    // No connection: the last weather below.
  }
  return last && same && age >= 0 && age < USABLE_MS ? last.outside : null
}
