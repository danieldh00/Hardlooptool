import { athlete, clamp, hash, hex, lerp, one, palette, POSES, smooth, TAU, walkReach, type SceneState } from './engine.js'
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

export function createStride(first: StrideGoal): Stride {
  const scene = newScene('run', 'm', 0)
  scene.scroll = 0
  scene.yaw = 0.26
  scene.nopack = true
  scene.pal = { ...palette(one(0)), s1: hex('#ff9d7a'), s2: hex('#7ab4ff'), sun: hex('#ffd9a8') }
  const reachOf = (goal: StrideGoal): number => (goal.walking ? 0.3 : goal.overstride ? 0.34 : 0.27)
  const now = { cadence: first.cadence, length: first.length, reach: reachOf(first) }
  let prints: Print[] = []
  /** The athlete is seen slightly from the front, so on screen the near foot lands a bit behind the exact spot and the far foot ahead. */
  const shift = { near: 0, far: 0 }
  const stride: Stride = { now, pulse: 0, scene, draw, stature: { tall: null, inseam: null } }

  function stadium(c: CanvasRenderingContext2D, width: number, height: number, gy: number, u: number, still: boolean): void {
    const sky = c.createLinearGradient(0, 0, 0, gy)
    sky.addColorStop(0, '#0b1d3f')
    sky.addColorStop(0.55, '#2d5a94')
    sky.addColorStop(0.86, '#f2a187')
    sky.addColorStop(1, '#ffd3a1')
    c.fillStyle = sky
    c.fillRect(0, 0, width, gy)
    const horizon = gy - 0.34 * u
    c.fillStyle = '#13264c'
    c.fillRect(0, horizon - 0.62 * u, width, 0.66 * u)
    // The crowd: rows of heads that hop now and then.
    const far = scene.scroll * 0.3 * u
    const gap = 0.15 * u
    for (let row = 0; row < 4; row += 1) {
      for (let i = Math.floor(far / gap) - 1; i * gap - far < width + gap; i += 1) {
        const z = hash(i * 7 + row * 131)
        if (z < 0.3) continue
        const hop = still ? 0 : Math.max(0, Math.sin(scene.t * 5 + z * 40)) * (z > 0.8 ? 0.03 : 0.008) * u
        c.fillStyle = z > 0.86 ? '#ff6b4a' : z > 0.74 ? '#ffd23f' : z > 0.6 ? '#8fb8e8' : '#33538a'
        c.beginPath()
        c.arc(i * gap - far + ((row % 2) * gap) / 2, horizon - 0.53 * u + row * 0.15 * u - hop, 0.042 * u, 0, TAU)
        c.fill()
      }
    }
    // The numbers stand on the left: keep the crowd quiet there.
    const calm = c.createLinearGradient(0, 0, width * 0.62, 0)
    calm.addColorStop(0, '#0f2248')
    calm.addColorStop(0.62, '#0f2248e0')
    calm.addColorStop(1, '#0f224800')
    c.fillStyle = calm
    c.fillRect(0, horizon - 0.62 * u, width * 0.62, 0.66 * u)
    c.fillStyle = '#0a1630'
    c.fillRect(0, horizon + 0.02 * u, width, 0.34 * u)
    const board = 2.6 * u
    const near = scene.scroll * u * 0.8
    for (let i = Math.floor(near / board) - 1; i * board - near < width + board; i += 1) {
      c.fillStyle = ['#1f7a63', '#e9a23b', '#255c9e'][((i % 3) + 3) % 3] ?? '#1f7a63'
      c.fillRect(i * board - near, horizon + 0.1 * u, board - 0.04 * u, 0.2 * u)
    }
    const top = gy - 0.1 * u
    const track = c.createLinearGradient(0, top, 0, height)
    track.addColorStop(0, '#c94532')
    track.addColorStop(0.3, '#e0523a')
    track.addColorStop(1, '#8c2526')
    c.fillStyle = track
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
        c.strokeStyle = `rgba(255,226,140,${(1 - age / 0.7) * 0.9})`
        c.lineWidth = 0.02 * u
        c.beginPath()
        c.ellipse(x, y, (0.1 + age * 0.5) * u, (0.03 + age * 0.15) * u, 0, 0, TAU)
        c.stroke()
      }
      c.fillStyle = print.near ? '#ffd23f' : '#ffe9ad'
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
      c.font = `800 ${0.1 * u}px Anybody,sans-serif`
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
      c.font = `900 ${0.17 * u}px Anybody,sans-serif`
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
    // Poses are in body units, the track in metres.
    const size = scene.size ?? 1
    const long = clamp((now.length / size - 0.85) / 0.35)
    const ground = lerp(0.36, 0.28, long)
    const pose = goal.walking
      ? POSES.walk(scene.phase % 1, 0.5, { stride: clamp(cycle / size, 0.8, 1.6) })
      : POSES.run(scene.phase % 1, 0.4, { T: ground, span: Math.min(0.72, (cycle * ground) / size), reach: now.reach, osc: 0.026, A: lerp(0.66, 1, long) })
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
    stadium(c, width, height, gy, u, still)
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
