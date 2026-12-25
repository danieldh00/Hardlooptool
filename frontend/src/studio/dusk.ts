/** The running track at sunset behind the body on the Dashboard. */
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

/** Colour, height above the track, height of the hills and speed against the runner; all but the last as part of the space above the track. */
const HILLS = [
  { color: '#2a5570', up: 0.23, high: 0.075, speed: 0.03 },
  { color: '#18384f', up: 0.14, high: 0.08, speed: 0.08 },
  { color: '#0f2638', up: 0.05, high: 0.05, speed: 0.18 },
]

export function drawDusk(c: CanvasRenderingContext2D, view: DuskView): void {
  const { width, height, metre, run, ground } = view
  const track = ground - metre * 0.16
  const near = ground + metre * 0.2
  const sky = c.createLinearGradient(0, 0, 0, track)
  sky.addColorStop(0, '#0b1424')
  sky.addColorStop(0.55, '#1c4468')
  sky.addColorStop(1, '#e58a5e')
  c.fillStyle = sky
  c.fillRect(0, 0, width, height)

  c.fillStyle = '#ffc98a'
  c.beginPath()
  c.arc(width / 2, track * 0.74, metre * 0.42, 0, Math.PI * 2)
  c.fill()

  HILLS.forEach((hill, index) => {
    c.fillStyle = hill.color
    c.beginPath()
    c.moveTo(0, track)
    for (let x = 0; x <= width + 6; x += 6) {
      const at = x / metre + run * hill.speed
      const wave = Math.sin(at * (1.9 + index * 0.5) + index * 2) * 0.6 + Math.sin(at * (4.3 + index) + index) * 0.4
      c.lineTo(x, track * (1 - hill.up - hill.high * wave))
    }
    c.lineTo(width, track)
    c.fill()
  })

  const line = Math.max(1, metre * 0.014)
  c.fillStyle = '#0b1424'
  c.fillRect(0, near, width, height - near)
  c.fillStyle = '#b8412f'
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
