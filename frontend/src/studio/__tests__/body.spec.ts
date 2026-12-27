import { describe, expect, it } from 'vitest'

import meta from '../athlete.json'
import { makeBody, type BodyState } from '../body.js'

const state = (sex: number): BodyState => ({ sex, rot: 0, tilt: 0, t: 0, form: 1, asp: 1, dpr: 1, sel: -1, beat: 0, H: 1, off: [0, 0], sc: 1, ph: 0 })
/** Hip, knee and ankle of both legs. */
const LEGS = [
  [10, 11, 12],
  [13, 14, 15],
]

describe('the running body', () => {
  it.each([
    ['man', 0],
    ['woman', 1],
  ])('stands on straight legs, without knock knees (%s)', (_, sex) => {
    const body = makeBody(meta, new ArrayBuffer(0))
    const B = state(sex)
    for (let phase = 0; phase < 1; phase += 0.05) {
      body.pose(B, phase)
      for (const leg of LEGS) {
        const [hip = 0, knee = 0, ankle = 0] = leg.map((bone) => Math.abs(body.bend(B, bone, [0, 0, 0])[0] ?? 0))
        expect(knee).toBeGreaterThanOrEqual((hip + ankle) / 2)
        expect(ankle).toBeLessThanOrEqual(knee)
      }
    }
  })

  it('hangs its head when it is tired, and still walks on the ground', () => {
    const body = makeBody(meta, new ArrayBuffer(0))
    const fresh: BodyState = { ...state(0), mood: { walk: false, effort: 0.8, slump: 0 } }
    const tired: BodyState = { ...state(0), mood: { walk: true, effort: 0.2, slump: 1 } }
    /** How far the face looks up (or down, below zero). */
    const gaze = (B: BodyState): number => {
      body.pose(B, 0.2)
      return (body.bend(B, 3, [0, 0.4, 3])[1] ?? 0) - (body.bend(B, 3, [0, 0.4, 0])[1] ?? 0)
    }
    expect(gaze(fresh)).toBeGreaterThan(gaze(tired) + 0.05)
    body.pose(tired, 0.12)
    expect(Math.abs(body.bend(tired, 15, [0, -1.02, 0.4])[1] ?? 0)).toBeLessThan(0.04)
  })

  it('puts the planted foot on the ground', () => {
    const body = makeBody(meta, new ArrayBuffer(0))
    const B = state(0)
    body.pose(B, 0.12)
    const ankle = body.bend(B, 15, [0, 0, 0])[1] ?? 0
    const sole = body.bend(B, 15, [0, -1.02, 0.4])[1] ?? 0
    expect(ankle).toBeGreaterThan(0.05)
    expect(Math.abs(sole)).toBeLessThan(0.03)
  })
})
