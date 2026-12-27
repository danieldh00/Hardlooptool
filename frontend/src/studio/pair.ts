import { athlete, clamp, hash, lerp, one, TAU, type SceneState } from './engine.js'
import { drawHeath, MORNING } from './heath'
import { newScene } from './scene'
import { applyStature, standing } from './stature'
import { runPose, walkPose } from './stride'

/**
 * Two runners in one picture, each on a strip of path of their own. The strips are on purpose not one path: only the pace of
 * both is measured, not how far they were apart, and this way the ground moves exactly as fast as each of them ran.
 */
export interface Runner {
  sex: 'm' | 'f'
  /** Metres per second; null = not training at this moment. */
  speed: number | null
}
export interface Pair {
  draw: (c: CanvasRenderingContext2D, width: number, height: number, runners: Runner[], dt: number, still: boolean) => void
}

/** Slower than this is standing still, faster than `RUN` is running (metres per second). */
const STILL = 0.35
const RUN = 1.9
/** Usual steps per minute at a pace: a measured cadence is not known for both. */
const cadenceAt = (speed: number, walking: boolean): number => (walking ? 95 + clamp((speed - 0.8) / 1.1) * 30 : 158 + clamp((speed - RUN) / 3) * 24)

/** Between two poses: places in a line, limbs along the shortest arc. */
function mix(a: number[], b: number[], t: number): number[] {
  if (t <= 0) return a
  if (t >= 1) return b
  return a.map((from, index) => {
    const to = b[index] ?? from
    if (index < 2) return lerp(from, to, t)
    return from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * t
  })
}

interface Lane {
  scene: SceneState
  speed: number
  /** 0 = standing, 1 = moving; and 0 = walking, 1 = running. */
  moving: number
  running: number
}

function newLane(index: number): Lane {
  const scene = newScene('run', 'm', index * 0.37)
  // Another piece of the same heath, so the two strips do not look copied.
  scene.scroll = index * 310
  scene.yaw = 0.3
  scene.nopack = true
  return { scene, speed: 0, moving: 0, running: 0 }
}

function path(c: CanvasRenderingContext2D, width: number, top: number, bottom: number, u: number, run: number): void {
  const sand = c.createLinearGradient(0, top, 0, bottom)
  sand.addColorStop(0, '#9c8259')
  sand.addColorStop(0.35, '#bd9f70')
  sand.addColorStop(1, '#7d6643')
  c.fillStyle = sand
  c.fillRect(0, top, width, bottom - top)
  // Pebbles and dents pass by at the speed of the runner.
  for (let i = Math.floor(run * 5) - 1; i / 5 - run < width / u + 0.4; i += 1) {
    const chance = hash(i)
    const depth = hash(i + 0.5)
    c.fillStyle = chance > 0.5 ? '#6f5a3b70' : '#e2cba070'
    c.beginPath()
    c.ellipse((i / 5 - run) * u, top + (0.12 + depth * 0.8) * (bottom - top), (0.018 + chance * 0.05) * u, (0.007 + depth * 0.012) * u, 0, 0, TAU)
    c.fill()
  }
}

export function createPair(): Pair {
  const lanes = [newLane(0), newLane(1)]

  function strip(c: CanvasRenderingContext2D, width: number, height: number, lane: Lane, runner: Runner, dt: number, still: boolean): void {
    const { scene } = lane
    const ease = still ? 1 : 1 - Math.exp(-dt * 4)
    lane.speed = lerp(lane.speed, runner.speed ?? 0, ease)
    lane.moving = lerp(lane.moving, lane.speed > STILL ? 1 : 0, ease)
    lane.running = lerp(lane.running, lane.speed > RUN ? 1 : 0, ease)
    const walking = lane.running < 0.5
    scene.sex = runner.sex
    applyStature(scene, { tall: null, inseam: null })
    const size = scene.size ?? 1
    const cadence = cadenceAt(lane.speed, walking)
    const length = clamp((lane.speed * 60) / cadence, 0.4, 1.7)
    const passed = still ? 0 : dt
    scene.t += passed
    scene.phase += (cadence / 120) * passed * lane.moving
    scene.scroll += lane.speed * passed
    const u = Math.min(height * 0.4, width * 0.34)
    const gy = height * 0.88
    const top = gy - 0.12 * u
    const cx = width * 0.68
    drawHeath(c, { width, foot: top, metre: u, run: scene.scroll }, MORNING)
    path(c, width, top, height, u, scene.scroll)
    c.fillStyle = '#2a1c0e59'
    c.beginPath()
    c.ellipse(cx + 0.02 * u, gy + 0.01 * u, 0.36 * u, 0.04 * u, 0, 0, TAU)
    c.fill()
    const step = mix(walkPose(scene.phase, length, size), runPose(scene.phase, length, 0.27, size), lane.running)
    scene.w = one(0)
    athlete(c, cx, gy, u, mix(standing(scene.leg ?? 1, scene.t), step, lane.moving), scene.w, scene.pal, scene)
    // The name and the numbers stand on the left: a little darker there keeps them readable.
    const shade = c.createLinearGradient(0, 0, width * 0.62, 0)
    shade.addColorStop(0, '#0b1a2ce0')
    shade.addColorStop(0.55, '#0b1a2c8c')
    shade.addColorStop(1, '#0b1a2c00')
    c.fillStyle = shade
    c.fillRect(0, 0, width * 0.62, height)
  }

  return {
    draw(c, width, height, runners, dt, still) {
      const gap = 2
      const each = (height - gap) / 2
      c.clearRect(0, 0, width, height)
      lanes.forEach((lane, index) => {
        const runner = runners[index]
        if (!runner) return
        c.save()
        c.translate(0, index * (each + gap))
        c.beginPath()
        c.rect(0, 0, width, each)
        c.clip()
        strip(c, width, each, lane, runner, dt, still)
        c.restore()
      })
    },
  }
}
