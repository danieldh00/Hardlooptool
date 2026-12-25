/** Types of the WebGL athlete (body.js). */
export interface BodyMeta { n: number; points: number; i: number; parts: (string | number)[][] }
/** What to draw: turn, size and place of the figure, and which muscle group is selected (-1 = all). */
export interface BodyState {
  sex: number
  rot: number
  tilt: number
  t: number
  /** 0..1: the figure builds itself from light, from the feet up. */
  form: number
  asp: number
  dpr: number
  sel: number
  /** 0..1 within one heartbeat. */
  beat: number
  H: number
  off: [number, number]
  sc: number
  ph: number
  /** Hands closed (or relaxed, see `init`) instead of flat. */
  fist?: boolean
  /** Colours of shirt, shorts, shoes and shoe accent. */
  kit?: string[]
  /** Linear colours of the key light, the light from behind and the surroundings. */
  light?: Record<'k' | 'r' | 'a', [number, number, number]>
}
export interface Body {
  ok: boolean
  /** `relaxed`: hands half open, for a body without anything to hold. */
  init: (canvas: HTMLCanvasElement, relaxed?: boolean) => void
  /** Running on the spot; `phase` is 0..1 within a stride (two steps). */
  pose: (state: BodyState, phase: number) => void
  /** Point beside a bone in the current pose, and its place on screen. */
  bend: (state: BodyState, bone: number, offset: number[]) => number[]
  project: (state: BodyState, point: number[], width: number, height: number) => [number, number, number]
  /** Colours (0..255) and strength (0..1) of the glow per zone: head, shoulders, heart, core, thighs, calves. */
  draw: (canvas: HTMLCanvasElement, state: BodyState, colors: [number, number, number][], load: number[]) => void
}
export function makeBody(meta: BodyMeta, mesh: ArrayBuffer): Body
