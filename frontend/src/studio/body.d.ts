/** Types of the WebGL athlete (body.js). */
export interface BodyMeta { n: number; i: number; parts: (string | number)[][] }
export interface Body {
  ok: boolean
  init: (canvas: HTMLCanvasElement) => void
}
export function makeBody(meta: BodyMeta, mesh: ArrayBuffer): Body
