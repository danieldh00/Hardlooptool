import { describe, expect, it } from 'vitest'

import { POSES, WALK_STRIDE } from '../engine.js'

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

describe('walking movement', () => {
  const TH = 0.44
  const SH = 0.43
  /** Ankle of the near leg against the ground below the hips. */
  const ankle = (phase: number) => {
    const [, y = 0, , , thigh = 0, shank = 0] = POSES.walk(phase, 0.5)
    return { x: TH * Math.sin(thigh) + SH * Math.sin(shank), y: -y - TH * Math.cos(thigh) - SH * Math.cos(shank) }
  }

  it('keeps the standing foot in one place on the moving floor', () => {
    for (let phase = 0.12; phase <= 0.3; phase += 0.02) {
      expect(ankle(phase).x + (phase - 0.12) * WALK_STRIDE).toBeCloseTo(ankle(0.12).x, 2)
      expect(ankle(phase).y).toBeCloseTo(0.08, 1)
    }
  })

  it('stands on a nearly straight leg and bends it while swinging', () => {
    const bend = (phase: number): number => {
      const pose = POSES.walk(phase, 0.5)
      return degrees((pose[4] ?? 0) - (pose[5] ?? 0))
    }
    expect(bend(0.32)).toBeLessThan(12)
    expect(bend(0.73)).toBeGreaterThan(50)
  })

  it('repeats without a jump', () => {
    POSES.walk(0, 0.5).forEach((value: number, index: number) => {
      expect(POSES.walk(0.9999, 0.5)[index]).toBeCloseTo(value, 1)
    })
  })
})
