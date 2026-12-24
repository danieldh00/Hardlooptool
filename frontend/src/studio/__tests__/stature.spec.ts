import { describe, expect, it } from 'vitest'

import { newScene } from '../scene'
import { applyStature, AVERAGE, standing } from '../stature'

function build(sex: 'm' | 'f', tall: number | null, inseam: number | null, real = true) {
  const scene = newScene('run', sex)
  applyStature(scene, { tall, inseam }, real)
  return { leg: scene.leg ?? 0, size: scene.size ?? 0 }
}

describe('stature', () => {
  it('draws the average without a height', () => {
    expect(build('m', null, null)).toEqual(build('m', AVERAGE.m, null))
    expect(build('f', null, null)).toEqual(build('f', AVERAGE.f, null))
  })

  it('scales with the height', () => {
    expect(build('m', 2, null).size / build('m', 1.6, null).size).toBeCloseTo(2 / 1.6, 5)
  })

  it('gives long legs a shorter upper body at the same height', () => {
    const usual = build('f', 1.7, 1.7 * 0.465)
    const long = build('f', 1.7, 0.86)
    expect(usual.leg).toBeCloseTo(1, 5)
    expect(long.leg).toBeGreaterThan(1.05)
    // Leg length on screen: the factor sits in the size, because the legs keep their length in pose units.
    expect(long.size).toBeGreaterThan(usual.size)
  })

  it('stays human with impossible numbers', () => {
    expect(build('m', 2.2, 0.5).leg).toBeGreaterThanOrEqual(0.86)
    expect(build('m', 1.2, 1.15).leg).toBeLessThanOrEqual(1.18)
  })

  it('keeps the size in a landscape', () => {
    expect(build('m', 2.1, null, false)).toEqual({ leg: 1, size: 1 })
  })

  it('stands on the ground', () => {
    expect(standing(1, 0)[1]).toBeCloseTo(-0.97, 5)
  })
})
