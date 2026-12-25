/** Types of the drawing engine (engine.js): scenes, poses and the athlete on a 2D canvas. */
export type Rgb = [number, number, number]
export type Palette = Record<string, Rgb>
export interface Joints { [name: string]: [number, number] }

/** Everything that moves in one scene; mutated every frame. */
export interface SceneState {
  /** Weight per sport (sums to 1): more than one while morphing. */
  w: number[]
  /** Weights for the movement, plus the cheer pose. */
  all: number[]
  gait?: number[] | null
  pal: Palette
  t: number
  phase: number
  scroll: number
  /** Effort 0..1. */
  I: number
  cheer: number
  lift: number
  sex: 'm' | 'f'
  trails: { wr: number[][]; an: number[][] }
  parts: unknown[]
  pose: number[]
  J?: Joints
  fx?: number
  yaw?: number
  nopack?: boolean
  /** Length of the legs against the rest of the body; 1 = the model itself. */
  leg?: number
  /** Size of the athlete against the scene, from the ground up. */
  size?: number
}
export interface Layout { gy: number; u: number; cx: number; low?: boolean }
export interface Sport {
  id: string
  name: string
  zoom: number
  rate: [number, number]
  stride: number
  /** Metres per movement cycle at an effort of 0..1, where that differs from `stride`. */
  speed?: (effort: number) => number
  pal: Record<'s0' | 's1' | 's2' | 'sun' | 'g' | 'd' | 'path' | 'acc' | 'on' | 'ink' | 'title', string>
}
export interface GaitOptions { T?: number; reach?: number; span?: number; A?: number; osc?: number; base?: number; stride?: number }

export const TAU: number
/** Metres the ground moves per walking cycle (two steps). */
export const WALK_STRIDE: number
export function walkReach(stride: number): number
export const SPORTS: Sport[]
export const POSES: Record<string, (phase: number, effort: number, options?: GaitOptions) => number[]> & {
  run: (phase: number, effort: number, options?: GaitOptions) => number[]
  walk: (phase: number, effort: number, options?: { stride: number }) => number[]
}
/** Shared 3D figure: once `on`, `athlete` draws the 3D model instead of the flat one. */
export const Fig: { on: boolean; cv: HTMLCanvasElement | null; max: number; body: unknown }

export function clamp(v: number, a?: number, b?: number): number
export function lerp(a: number, b: number, t: number): number
export function smooth(t: number): number
export function hash(n: number): number
export function hex(h: string): Rgb
export function css(c: Rgb, a?: number): string
export function palette(w: number[]): Palette
export function one(i: number): number[]
export function blend(w: number[], phase: number, effort: number): number[]
export function advance(S: SceneState, dt: number): void
export function athlete(c: CanvasRenderingContext2D, x: number, y: number, u: number, pose: number[], w: number[], pal: Palette, S: SceneState): Joints
export function drawBack(c: CanvasRenderingContext2D, W: number, H: number, S: SceneState, L: Layout): void
export function drawFront(c: CanvasRenderingContext2D, W: number, H: number, S: SceneState, L: Layout): void
export function keepTrail(S: SceneState, L: Layout): void
export function spawn(S: SceneState, L: Layout, dt: number, W: number): void
export function burst(S: SceneState): void
