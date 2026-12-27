import { athlete, clamp, lerp, one, palette, POSES, smooth, TAU, walkReach, type SceneState } from './engine.js'
import { drawHeath, MORNING } from './heath'
import { newScene } from './scene'
import { applyStature, type Stature } from './stature'

/** Scene of the stride screen: the athlete runs over a measured track with exactly the given cadence and step length. */
export interface StrideGoal {
  cadence: number
  length: number
  walking: boolean
  /** Foot lands far in front of the body: what a low cadence often looks like. */
  overstride: boolean
}

interface Print {
  x: number
  near: boolean
  t: number
}

export interface Stride {
  now: { cadence: number; length: number; reach: number }
  /** 1 at every landing, fading out: for the beat next to the number. */
  pulse: number
  draw: (c: CanvasRenderingContext2D, width: number, height: number, goal: StrideGoal, dt: number, slow: boolean, still: boolean) => void
  scene: SceneState
  /** The person who runs: the track is in metres, so the athlete is drawn at real size. */
  stature: Stature
}

const number = (value: number): string => value.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Poses are in body units (`size` metres each), steps in metres.
export const walkPose = (phase: number, length: number, size: number): number[] => POSES.walk(phase % 1, 0.5, { stride: clamp((2 * length) / size, 0.8, 1.6) })

export function runPose(phase: number, length: number, reach: number, size: number): number[] {
  const long = clamp((length / size - 0.85) / 0.35)
  const ground = lerp(0.36, 0.28, long)
  return POSES.run(phase % 1, 0.4, { T: ground, span: Math.min(0.72, (2 * length * ground) / size), reach, osc: 0.026, A: lerp(0.66, 1, long) })
}

export function createStride(first: StrideGoal): Stride {
  const scene = newScene('run', 'm', 0)
  scene.scroll = 0
  scene.yaw = 0.26
  scene.nopack = true
  scene.pal = palette(one(0))
  const reachOf = (goal: StrideGoal): number => (goal.walking ? 0.3 : goal.overstride ? 0.34 : 0.27)
  const now = { cadence: first.cadence, length: first.length, reach: reachOf(first) }
  let prints: Print[] = []
  /** The athlete is seen slightly from the front, so on screen the near foot lands a bit behind the exact spot and the far foot ahead. */
  const shift = { near: 0, far: 0 }
  const stride: Stride = { now, pulse: 0, scene, draw, stature: { tall: null, inseam: null } }

  function track(c: CanvasRenderingContext2D, width: number, height: number, gy: number, u: number): void {
    drawHeath(c, { width, foot: gy - 0.1 * u, metre: u, run: scene.scroll }, MORNING)
    const top = gy - 0.1 * u
    const lanes = c.createLinearGradient(0, top, 0, height)
    lanes.addColorStop(0, '#a34a38')
    lanes.addColorStop(0.3, '#b45742')
    lanes.addColorStop(1, '#7c3229')
    c.fillStyle = lanes
    c.fillRect(0, top, width, height - top)
    c.fillStyle = '#fff2df'
    for (const [y, h] of [
      [-0.1, 0.012],
      [0.2, 0.024],
      [0.8, 0.04],
    ] as const)
      c.fillRect(0, gy + y * u, width, h * u)
  }

  function footprints(c: CanvasRenderingContext2D, X: (x: number) => number, gy: number, u: number): void {
    for (const print of prints) {
      const x = X(print.x + (print.near ? shift.near : shift.far))
      const y = gy + (print.near ? 0.04 : -0.035) * u
      const age = scene.t - print.t
      if (age >= 0 && age < 0.7) {
        c.strokeStyle = `rgba(244,234,210,${(1 - age / 0.7) * 0.9})`
        c.lineWidth = 0.02 * u
        c.beginPath()
        c.ellipse(x, y, (0.1 + age * 0.5) * u, (0.03 + age * 0.15) * u, 0, 0, TAU)
        c.stroke()
      }
      c.fillStyle = print.near ? '#f4ead2' : '#e2cfb0'
      c.beginPath()
      c.ellipse(x + 0.045 * u, y, 0.085 * u, 0.026 * u, 0, 0, TAU)
      c.fill()
      c.beginPath()
      c.ellipse(x - 0.085 * u, y, 0.045 * u, 0.021 * u, 0, 0, TAU)
      c.fill()
    }
  }

  /** Metre marks on the lane, and a measuring line between the last two landings. */
  function measure(c: CanvasRenderingContext2D, X: (x: number) => number, width: number, cx: number, gy: number, u: number): void {
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    for (let i = Math.floor((scene.scroll - cx / u) * 10); X(i / 10) < width + 40; i += 1) {
      const metre = i % 10 === 0
      const x = X(i / 10)
      c.fillStyle = metre ? '#fff' : '#ffffff80'
      c.fillRect(x - (metre ? 0.009 : 0.004) * u, gy + 0.224 * u, (metre ? 0.018 : 0.008) * u, (metre ? 0.07 : 0.035) * u)
      if (!metre) continue
      c.font = `600 ${0.1 * u}px Archivo,sans-serif`
      c.fillText(`${(((i / 10) % 100) + 100) % 100} m`, x, gy + 0.36 * u)
    }
    const last = prints[prints.length - 1]
    if (!last) return
    // The line of the newest step takes over from the one before.
    const fresh = smooth((scene.t - last.t) / 0.15)
    for (const [index, alpha] of [[prints.length - 2, 1 - fresh], [prints.length - 1, fresh]] as const) {
      const a = prints[index - 1]
      const b = prints[index]
      if (!a || !b || alpha === 0) continue
      const from = X(a.x)
      const to = X(b.x)
      const y = gy + 0.5 * u
      c.globalAlpha = alpha
      c.strokeStyle = '#fff'
      c.lineWidth = 0.016 * u
      c.beginPath()
      c.moveTo(from, y - 0.05 * u)
      c.lineTo(from, y + 0.05 * u)
      c.moveTo(from, y)
      c.lineTo(to, y)
      c.moveTo(to, y - 0.05 * u)
      c.lineTo(to, y + 0.05 * u)
      c.stroke()
      c.font = `640 ${0.17 * u}px Archivo,sans-serif`
      c.fillStyle = '#fff'
      c.fillText(`${number(now.length)} m`, (from + to) / 2, y + 0.165 * u)
    }
    c.globalAlpha = 1
  }

  function draw(c: CanvasRenderingContext2D, width: number, height: number, goal: StrideGoal, dt: number, slow: boolean, still: boolean): void {
    const ease = still ? 1 : 1 - Math.exp(-dt * 3)
    now.cadence = lerp(now.cadence, goal.cadence, ease)
    now.length = lerp(now.length, goal.length, ease)
    now.reach = lerp(now.reach, reachOf(goal), ease)
    const phone = width <= 860
    const u = phone ? Math.min(height * 0.3, width * 0.42) : Math.min(height * 0.36, width * 0.25)
    const gy = height * (phone ? 0.74 : 0.72)
    const cx = width * (phone ? 0.72 : 0.5)
    const step = (slow ? 0.28 : 1) * (still ? 0 : dt)
    const rate = now.cadence / 120
    const cycle = 2 * now.length
    const before = scene.phase
    scene.t += dt
    scene.phase += rate * step
    scene.scroll += rate * cycle * step
    applyStature(scene, stride.stature, true)
    const size = scene.size ?? 1
    const pose = goal.walking ? walkPose(scene.phase, now.length, size) : runPose(scene.phase, now.length, now.reach, size)
    // The middle of the foot at touchdown: where the planted ball of the foot is, minus the way back to the arch.
    const planted = goal.walking ? walkReach(cycle / size) : now.reach
    const landing = (planted + 0.04 - 0.06) * size
    const landed = Math.floor(scene.phase * 2) !== Math.floor(before * 2)
    if (landed) {
      prints = [...prints, { x: scene.scroll + landing, near: Math.floor(scene.phase * 2) % 2 === 0, t: scene.t }].slice(-9)
      stride.pulse = 1
    }
    if (still) prints = [-2, -1, 0].map((i) => ({ x: scene.scroll + landing + i * now.length, near: i % 2 === 0, t: -9 }))
    stride.pulse *= Math.exp(-dt * 7)
    const X = (x: number): number => cx + (x - scene.scroll) * u
    track(c, width, height, gy, u)
    measure(c, X, width, cx, gy, u)
    footprints(c, X, gy, u)
    c.fillStyle = '#4a0f1a55'
    c.beginPath()
    c.ellipse(cx + 0.02 * u, gy + 0.01 * u, 0.36 * u, 0.04 * u, 0, 0, TAU)
    c.fill()
    scene.w = one(goal.walking ? 3 : 0)
    scene.fx = width / 2
    const joints = athlete(c, cx, gy, u, pose, scene.w, scene.pal, scene)
    const print = prints[prints.length - 1]
    const ankle = print?.near ? joints.an : joints.fan
    // The middle of the foot is a little in front of the ankle.
    if (landed && print && ankle) shift[print.near ? 'near' : 'far'] = clamp((ankle[0] - cx) / u + 0.055 * size + scene.scroll - print.x, -0.12, 0.12)
  }
  return stride
}
