import { describe as describeCode } from './weather'

/** The weather during a finished training, from Open-Meteo: recent days from the forecast service, older ones from its archive. */
export interface PastWeather {
  text: string
  temperature: number
  feels: number
  /** km/h */
  wind: number
  /** mm in the hour */
  rain: number
}

const RECENT_DAYS = 80

export function pastWeatherUrl(at: number, lat: number, lon: number, now = Date.now()): string {
  const day = new Date(at).toISOString().slice(0, 10)
  const host = now - at < RECENT_DAYS * 86_400_000 ? 'https://api.open-meteo.com/v1/forecast' : 'https://archive-api.open-meteo.com/v1/archive'
  // Two decimals is about a kilometre: enough for the weather, and not the exact place.
  const query = new URLSearchParams({
    latitude: lat.toFixed(2),
    longitude: lon.toFixed(2),
    start_date: day,
    end_date: day,
    hourly: 'temperature_2m,apparent_temperature,wind_speed_10m,precipitation,weather_code',
    timezone: 'GMT',
  })
  return `${host}?${query.toString()}`
}

export function parsePastWeather(json: unknown, at: number): PastWeather | null {
  const hourly = (json as { hourly?: Record<string, (number | null)[] | undefined> } | null)?.hourly
  const hour = new Date(at).getUTCHours()
  const read = (key: string): number | null => hourly?.[key]?.[hour] ?? null
  const temperature = read('temperature_2m')
  if (temperature === null) return null
  const code = read('weather_code')
  return {
    text: code === null ? '' : describeCode(code).text,
    temperature: Math.round(temperature),
    feels: Math.round(read('apparent_temperature') ?? temperature),
    wind: Math.round(read('wind_speed_10m') ?? 0),
    rain: read('precipitation') ?? 0,
  }
}

/** The weather halfway the training, or null when it cannot be found. */
export async function pastWeather(at: number, lat: number, lon: number): Promise<PastWeather | null> {
  const response = await fetch(pastWeatherUrl(at, lat, lon), { credentials: 'omit' })
  return response.ok ? parsePastWeather(await response.json(), at) : null
}

export function weatherLine(weather: PastWeather): string {
  const parts = [weather.text ? `${weather.text}, ${String(weather.temperature)} graden` : `${String(weather.temperature)} graden`]
  if (Math.abs(weather.feels - weather.temperature) >= 2) parts.push(`voelde als ${String(weather.feels)}`)
  parts.push(`wind ${String(weather.wind)} km/u`)
  if (weather.rain >= 0.1) parts.push(`${weather.rain.toFixed(1).replace('.', ',')} mm regen`)
  return `${parts.join(', ')}.`
}
