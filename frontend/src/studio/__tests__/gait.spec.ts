import { describe, expect, it } from 'vitest'

import { POSES } from '../engine.js'

const degrees = (radians: number): number => (radians * 180) / Math.PI
/** Knee bend of the near leg; pose = [hip x, hip y, torso, head, thigh, shank, foot, ...]. */
const knee = (phase: number, effort: number): number => {
  const pose = POSES.run(phase, effort)
  return degrees((pose[4] ?? 0) - (pose[5] ?? 0))
}

describe('running movement', () => {
  it.each([0.2, 0.5, 0.95])('runs upright at effort %s: the standing knee never sinks into a squat', (effort) => {
    for (let phase = 0; phase <= 0.2; phase += 0.02) expect(knee(phase, effort)).toBeLessThan(50)
  })

  it('stretches the leg at push-off and folds it while swinging', () => {
    expect(Math.min(knee(0.26, 0.5), knee(0.28, 0.5), knee(0.3, 0.5))).toBeLessThan(28)
    expect(knee(0.55, 0.5)).toBeGreaterThan(85)
  })

  it('repeats without a jump', () => {
    POSES.run(0, 0.5).forEach((value: number, index: number) => {
      expect(POSES.run(0.9999, 0.5)[index]).toBeCloseTo(value, 1)
    })
  })
})
