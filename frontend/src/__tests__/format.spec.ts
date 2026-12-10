import { describe, expect, it } from 'vitest'

import { formatDateTime, formatLongDate, greeting } from '../format'

describe('formatDateTime', () => {
  it('shows UTC times in Europe/Amsterdam', () => {
    // 11:40 UTC is 12:40 in winter (CET) and 13:40 in summer (CEST).
    expect(formatDateTime('2026-12-06T11:40:00Z')).toMatch(/6 dec\.? 2026.*12:40/)
    expect(formatDateTime('2026-07-01T11:40:00Z')).toMatch(/13:40/)
  })
})

describe('greeting and long date', () => {
  it('greets by the hour in Europe/Amsterdam, not UTC', () => {
    expect(greeting(new Date('2026-12-06T05:30:00Z'))).toBe('Goedemorgen') // 06:30 CET
    expect(greeting(new Date('2026-12-06T10:59:00Z'))).toBe('Goedemorgen') // 11:59
    expect(greeting(new Date('2026-12-06T11:00:00Z'))).toBe('Goedemiddag') // 12:00
    expect(greeting(new Date('2026-12-06T17:00:00Z'))).toBe('Goedenavond') // 18:00
    expect(greeting(new Date('2026-12-06T02:00:00Z'))).toBe('Goedenavond') // 03:00
  })

  it('writes the weekday and date with a capital', () => {
    expect(formatLongDate(new Date('2026-12-06T23:30:00Z'))).toBe('Maandag 7 december')
  })
})
