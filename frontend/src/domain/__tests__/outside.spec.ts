import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { outsideNow, outsideUrl, parseOutside } from '../outside'

const answer = { current: { temperature_2m: -1.6, apparent_temperature: -5.2, weather_code: 71, wind_speed_10m: 14.4, snow_depth: 0.03 } }
const place = { lat: 52.41234, lon: 5.83456 }
const find = (): Promise<typeof place> => Promise.resolve(place)

describe('the weather outside', () => {
  beforeEach(() => { localStorage.clear() })
  afterEach(() => { vi.unstubAllGlobals() })

  it('asks for a rounded place and reads the answer', () => {
    expect(outsideUrl(place)).toContain('latitude=52.41&longitude=5.83')
    expect(parseOutside(answer)).toEqual({ temperature: -2, feels: -5, code: 71, wind: 14, snow: true })
    expect(parseOutside({})).toBeNull()
  })

  it('keeps the answer for half an hour, and longer without a connection', async () => {
    const get = vi.fn(() => Promise.resolve(new Response(JSON.stringify(answer))))
    vi.stubGlobal('fetch', get)
    const first = await outsideNow(find, 1_000_000)
    await outsideNow(find, 1_000_000 + 20 * 60_000)
    expect(get).toHaveBeenCalledTimes(1)
    get.mockRejectedValue(new Error('offline'))
    expect(await outsideNow(find, 1_000_000 + 2 * 3_600_000)).toEqual(first)
    expect(await outsideNow(find, 1_000_000 + 4 * 3_600_000)).toBeNull()
  })

  it('is unknown without a place', async () => {
    expect(await outsideNow(() => Promise.resolve(null))).toBeNull()
  })
})
