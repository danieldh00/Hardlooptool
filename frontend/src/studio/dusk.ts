import { drawHeath, EVENING } from './heath'

/** The running track on an evening on the heath behind the body on the Dashboard. */
export interface DuskView {
  width: number
  height: number
  /** Pixels per metre of the runner. */
  metre: number
  /** Metres run so far. */
  run: number
  /** Where the feet land, in pixels from the top. */
  ground: number
}

export function drawDusk(c: CanvasRenderingContext2D, view: DuskView): void {
  const { width, height, metre, run, ground } = view
  const track = ground - metre * 0.16
  const near = ground + metre * 0.2
  drawHeath(c, { width, foot: track, metre, run }, EVENING)

  const line = Math.max(1, metre * 0.014)
  c.fillStyle = '#0f2036'
  c.fillRect(0, near, width, height - near)
  c.fillStyle = '#a34a38'
  c.fillRect(0, track, width, near - track)
  c.fillStyle = '#fff2df'
  c.fillRect(0, track, width, line)
  c.fillRect(0, near - line * 2, width, line * 1.6)
  const gap = metre * 0.9
  for (let x = -((run * metre) % gap); x < width; x += gap) c.fillRect(x, ground + metre * 0.04, metre * 0.36, line)
}

/** Soft shadow under the runner; smaller and lighter while both feet are off the ground. */
export function drawShadow(c: CanvasRenderingContext2D, view: DuskView, lift: number): void {
  c.fillStyle = `rgb(46 10 16 / ${String(0.42 - lift * 0.18)})`
  c.beginPath()
  c.ellipse(view.width / 2, view.ground + view.metre * 0.012, view.metre * (0.36 - lift * 0.08), view.metre * 0.03, 0, 0, Math.PI * 2)
  c.fill()
}
