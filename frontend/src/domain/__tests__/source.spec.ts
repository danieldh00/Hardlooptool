import { describe, expect, it } from 'vitest'

import { sourceName } from '../source'

describe('sourceName', () => {
  it('names every source, and Strava for the oldest data', () => {
    expect(sourceName({ source: 'garmin' })).toBe('Garmin')
    expect(sourceName({ source: 'health' })).toBe('Apple Health')
    expect(sourceName({ source: 'strava' })).toBe('Strava')
    expect(sourceName({})).toBe('Strava')
  })
})
