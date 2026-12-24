import { clamp, type SceneState } from './engine.js'

/** Height and inseam of the person in metres; null = not filled in. */
export interface Stature {
  tall: number | null
  inseam: number | null
}

/**
 * The model measured in pose units (thigh and shin together are LEG): what is above the hips, and the height of the
 * ankle. Pose units are close to metres, but the man and the woman differ, so real sizes always go through here.
 */
const LEG = 0.87
const FOOT = 0.1
const REST = { m: 0.92, f: 0.99 }
/** Drawn when nothing is filled in: about the average Dutch adult. */
export const AVERAGE = { m: 1.81, f: 1.68 }
/** Usual inseam as part of the height. */
export const INSEAM = 0.465

const unitsTall = (sex: 'm' | 'f', leg: number): number => LEG + REST[sex] / leg

/** Longer legs with the same height means a shorter upper body: solved from the height of the hips. */
function legFactor(sex: 'm' | 'f', { tall, inseam }: Stature): number {
  if (!tall || !inseam) return 1
  const hips = clamp((((LEG + FOOT) / unitsTall(sex, 1)) * (inseam / tall)) / INSEAM, 0.4, 0.65)
  return clamp((REST[sex] * hips - FOOT) / (LEG * (1 - hips)), 0.86, 1.18)
}

/**
 * Gives the athlete the build of the person. `real`: one pose unit of the scene is a metre, so the athlete gets the real
 * height as well; elsewhere only the proportions follow and the athlete keeps its size in the landscape.
 */
export function applyStature(scene: SceneState, stature: Stature, real = false): void {
  scene.leg = legFactor(scene.sex, stature)
  scene.size = (real ? (stature.tall ?? AVERAGE[scene.sex]) : unitsTall(scene.sex, 1)) / unitsTall(scene.sex, scene.leg)
}

/** Upright on both feet, arms relaxed; breathing moves the arms a little. */
export function standing(leg: number, t: number): number[] {
  const flat = Math.PI / 2
  const sway = Math.sin(t * 1.5) * 0.02
  return [0, -(LEG + FOOT / leg), 0, 0, 0, 0, flat, 0, 0, flat, -0.04 + sway, 0.14 + sway, 0.02 + sway, 0.18 + sway]
}
