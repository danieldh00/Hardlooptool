import { describe, expect, it } from 'vitest'

import { clothing, parseForecast } from '../weather'

describe('parseForecast', () => {
  it('leaves out days without a forecast and keeps an unknown chance of rain unknown', () => {
    const days = parseForecast({
      daily: {
        time: ['2026-12-28', '2026-12-29', '2026-12-30'],
        weather_code: [3, 3, null],
        temperature_2m_max: [6.4, null, 5],
        temperature_2m_min: [1.6, 1, 0],
        precipitation_probability_max: [null, 10, 10],
        wind_speed_10m_max: [null, 10, 10],
      },
    })
    expect(days).toEqual({ '2026-12-28': { code: 3, tMax: 6, tMin: 2, rain: null, wind: null } })
    expect(clothing(days['2026-12-28'] ?? { code: 0, tMax: 0, tMin: 0, rain: 0, wind: 0 })).not.toContain('regenjasje')
  })
})
