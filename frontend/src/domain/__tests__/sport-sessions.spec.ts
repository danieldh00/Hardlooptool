import { describe, expect, it } from 'vitest'

import { SPORT_SESSIONS } from '../sport-sessions'
import { findPreset, flatten, totalDuration } from '../workout'

describe('sessions for other sports', () => {
  it('keeps the ids that finished sessions refer to', () => {
    expect(SPORT_SESSIONS.map((session) => session.presetId)).toEqual([
      'ride-tempo-1', 'ride-rustig-1', 'swim-blokken-1', 'swim-techniek-1', 'walk-stevig-1', 'walk-lang-1',
      'strength-kettlebell-1', 'strength-lopers-1', 'mobility-avond-1', 'mobility-heupen-1',
    ])
  })

  it.each(SPORT_SESSIONS)('$presetId can be found and played', (session) => {
    expect(findPreset(session.presetId)?.sport).toBe(session.sport)
    expect(flatten(session).every((step) => step.duration > 0)).toBe(true)
    expect(totalDuration(session)).toBeGreaterThan(5 * 60)
  })
})
