import type { SportKind } from '@/domain/sport'
import type { StepKind } from '@/domain/workout'

import { one, palette, SPORTS, type SceneState } from './engine.js'

/** Index of the scene for a sport; hiking shares the walking scene, anything unknown the running one. */
export function sceneIndex(sport: SportKind): number {
  const id = sport === 'hike' ? 'walk' : sport
  return Math.max(0, SPORTS.findIndex((item) => item.id === id))
}

export function newScene(sport: SportKind, sex: 'm' | 'f', phase = 0.1): SceneState {
  const w = one(sceneIndex(sport))
  return { w, all: [...w, 0], gait: null, pal: palette(w), t: phase * 9, phase, scroll: 40, I: 0.35, cheer: 0, lift: 0, sex, trails: { wr: [], an: [] }, parts: [], pose: [] }
}

/** Effort of a step for the movement and the height of its bar. */
export function effortOf(kind: StepKind | 'ready'): number {
  return { ready: 0.05, warmup: 0.2, run: 0.5, fast: 0.95, easy: 0.25, walk: 0.3, rest: 0, cooldown: 0.12, drill: 0.7 }[kind]
}

/** Colours of a scene as CSS variables, for the texts and buttons on top of it. */
export function sceneVars(sport: SportKind): Record<string, string> {
  const pal = (SPORTS[sceneIndex(sport)] ?? SPORTS[0])?.pal
  if (!pal) return {}
  return { '--sc-ink': pal.ink, '--sc-title': pal.title, '--sc-accent': pal.acc, '--sc-on': pal.on, '--sc-ground': pal.g, '--sc-deep': pal.d, '--sc-sky': pal.s1 }
}

/** Scales a canvas to its CSS size (at most 2 device pixels per point) and returns a context in CSS pixels. */
export function fitCanvas(canvas: HTMLCanvasElement, quality = 1): CanvasRenderingContext2D | null {
  const scale = Math.min(window.devicePixelRatio || 1, 2) * quality
  const width = Math.max(1, Math.round(canvas.clientWidth * scale))
  const height = Math.max(1, Math.round(canvas.clientHeight * scale))
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height
  const context = canvas.getContext('2d')
  context?.setTransform(scale, 0, 0, scale, 0, 0)
  return context
}

export const reducedMotion = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Calls `draw(dt)` for every frame while the page is visible; `quality` drops when the device cannot keep up.
 * With reduced motion it draws a still picture twice a second (so a new sport or the loaded model still shows).
 */
export function runLoop(draw: (dt: number, quality: number, still: boolean) => void, maxFps = 60): () => void {
  let handle = 0
  let last = performance.now()
  let quality = 1
  let slow = 0
  let rest = 0
  const still = reducedMotion()
  const gap = still ? 500 : 1000 / maxFps - 4
  const frame = (now: number): void => {
    handle = requestAnimationFrame(frame)
    const passed = now - last
    if (passed < Math.max(gap, rest)) return
    last = now
    // A very slow frame weighs more, so a weak device sharpens down within a second or two; a hidden page does not count.
    if (!still && passed > 45 && passed < 3000) slow += Math.min(15, passed / 45)
    else slow = Math.max(0, slow - 1)
    if (slow > 45 && quality > (passed > 150 ? 0.3 : 0.55)) {
      quality *= passed > 150 ? 0.6 : 0.8
      slow = 0
    }
    draw(Math.min(0.05, passed / 1000), quality, still)
    // A device that needs long for a frame gets half that time off, so taps and scrolling still come through.
    const cost = performance.now() - now
    rest = cost > 60 ? cost * 1.5 : 0
  }
  handle = requestAnimationFrame(frame)
  return () => {
    cancelAnimationFrame(handle)
  }
}
