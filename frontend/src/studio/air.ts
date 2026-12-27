import type { Sky } from '@/domain/athlete-mood'

/** What is in the air around the runner on the Dashboard: snow, rain and breath in the cold. */
const TAU = Math.PI * 2
const chance = (index: number, seed: number): number => {
  const value = Math.sin(index * 127.1 + seed * 311.7) * 43758.5453
  return value - Math.floor(value)
}
const wrap = (value: number, size: number): number => ((value % size) + size) % size

export interface AirView {
  width: number
  height: number
  /** Nothing falls below this line: the text starts there. */
  floor: number
  metre: number
  /** Metres run so far: what falls stays behind. */
  run: number
  /** Seconds. */
  time: number
}

/** Snow or rain; `near` is the thin layer in front of the runner, otherwise the full one behind. */
export function drawFall(c: CanvasRenderingContext2D, view: AirView, sky: Sky, near: boolean): void {
  if (!sky.falling) return
  const { width, height, floor, metre, run, time } = view
  const snow = sky.falling === 'snow'
  const count = Math.round((near ? 16 : 130) * (0.4 + sky.heavy) * Math.min(2, width / 390))
  const lean = Math.min(1, sky.wind / 45)
  const wide = width + 80
  c.save()
  c.beginPath()
  c.rect(0, 0, width, floor)
  c.clip()
  for (let i = 0; i < count; i += 1) {
    const depth = near ? 1.3 + chance(i, 1) * 0.8 : 0.35 + chance(i, 1) * 0.65
    // Slow motion, like the runner.
    const fall = metre * depth * (snow ? 0.34 : 2.6)
    const y = wrap(chance(i, 2) * height + time * fall, height + 40) - 20
    const sway = snow ? Math.sin(time * (0.5 + chance(i, 4)) + i) * metre * 0.05 : 0
    const x = wrap(chance(i, 3) * wide - run * metre * depth * 0.5 - time * fall * lean * 0.8 + sway, wide) - 40
    if (snow) {
      c.fillStyle = `rgb(244 248 252 / ${String(near ? 0.5 : 0.35 + depth * 0.5)})`
      c.beginPath()
      c.arc(x, y, metre * 0.0085 * depth * (0.7 + chance(i, 5) * 0.7), 0, TAU)
      c.fill()
    } else {
      const long = metre * 0.13 * depth
      c.strokeStyle = `rgb(206 224 240 / ${String(near ? 0.28 : 0.14 + depth * 0.2)})`
      c.lineWidth = Math.max(0.7, metre * 0.0045 * depth)
      c.beginPath()
      c.moveTo(x, y)
      c.lineTo(x + long * (0.12 + lean * 0.8), y - long)
      c.stroke()
    }
  }
  c.restore()
}

interface Puff {
  x: number
  y: number
  vx: number
  vy: number
  age: number
  life: number
  size: number
}

/** Clouds of breath that leave the mouth, grow and stay behind. */
export class Breath {
  private puffs: Puff[] = []
  private due = 0

  /** `out` = breathing out; `aim` is the direction of the face on the screen, `moved` the metres run since the last call. */
  step(dt: number, moved: number, out: boolean, mouth: [number, number], aim: [number, number], metre: number): void {
    for (const puff of this.puffs) {
      puff.age += dt
      const drag = Math.exp(-dt * 1.6)
      puff.vx *= drag
      puff.vy *= drag
      // The air takes the runner's speed at first and lets go of it.
      puff.x += puff.vx * dt - moved * metre * Math.min(0.85, puff.age * 0.7)
      puff.y += puff.vy * dt - metre * 0.035 * dt
    }
    this.puffs = this.puffs.filter((puff) => puff.age < puff.life)
    this.due -= dt
    if (!out || this.due > 0) return
    this.due = 0.045
    const spread = Math.random() - 0.5
    this.puffs.push({ x: mouth[0], y: mouth[1], vx: metre * (aim[0] * 0.62 + spread * 0.08), vy: metre * (aim[1] * 0.62 + spread * 0.14), age: 0, life: 1.1 + Math.random() * 0.7, size: 0.7 + Math.random() * 0.6 })
  }

  draw(c: CanvasRenderingContext2D, metre: number): void {
    for (const { x, y, age, life, size } of this.puffs) {
      const part = age / life
      const radius = metre * size * (0.022 + 0.11 * Math.sqrt(part))
      const alpha = 0.3 * Math.min(1, age * 14) * (1 - part) ** 1.6
      const cloud = c.createRadialGradient(x, y, 0, x, y, radius)
      cloud.addColorStop(0, `rgb(236 243 248 / ${String(alpha)})`)
      cloud.addColorStop(0.5, `rgb(236 243 248 / ${String(alpha * 0.45)})`)
      cloud.addColorStop(1, 'rgb(236 243 248 / 0)')
      c.fillStyle = cloud
      c.fillRect(x - radius, y - radius, radius * 2, radius * 2)
    }
  }
}
