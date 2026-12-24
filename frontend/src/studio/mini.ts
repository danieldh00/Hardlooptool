import { athleteSex, athleteStature } from '@/composables/useAthlete'
import type { SportKind } from '@/domain/sport'

import { advance, athlete, blend, css, SPORTS, TAU, type Rgb } from './engine.js'
import { fitCanvas, newScene } from './scene'
import { applyStature } from './stature'

/** A small living scene for a button: sky, sun, ground and the athlete doing one sport. */
export interface MiniScene {
  id: SportKind
  scene: ReturnType<typeof newScene>
  background: string
  ink: string
}

export function miniScene(sport: SportKind, start = 0): MiniScene {
  const pal = (SPORTS.find((item) => item.id === sport) ?? SPORTS[0])?.pal
  return { id: sport, scene: newScene(sport, 'm', start), background: pal?.s1 ?? '', ink: pal?.ink ?? '' }
}

/** `side` = where the athlete stands, 0..1 from the left; `head` = room for text above the athlete. */
export function drawMini(canvas: HTMLCanvasElement, item: MiniScene, dt: number, still: boolean, side = 0.6, head = 42): void {
  const c = fitCanvas(canvas)
  if (!c) return
  const { scene } = item
  const colour = (key: string, alpha = 1): string => css(scene.pal[key] as Rgb, alpha)
  const swim = item.id === 'swim'
  const w = canvas.clientWidth
  const h = canvas.clientHeight
  const at = { gy: h - 9, u: ((h - head) / 1.85) * (swim ? 0.95 : item.id === 'mobility' ? 0.86 : 1), cx: w * (swim ? side - 0.08 : side) }
  scene.sex = athleteSex.value
  applyStature(scene, athleteStature.value)
  if (!still) advance(scene, dt)
  c.fillStyle = colour('s1')
  c.fillRect(0, 0, w, h)
  c.fillStyle = colour('sun', 0.5)
  c.beginPath()
  c.arc(w * Math.min(0.9, side + 0.14), h * 0.74, h * 0.42, 0, TAU)
  c.fill()
  c.fillStyle = colour('g')
  c.fillRect(0, at.gy, w, 20)
  scene.fx = at.cx
  athlete(c, at.cx, at.gy - (swim ? 5 : 0), at.u, blend([...scene.w, 0], scene.phase, scene.I), scene.w, scene.pal, scene)
  if (!swim) return
  c.fillStyle = colour('path', 0.8)
  c.beginPath()
  c.moveTo(0, h)
  for (let x = 0; x <= w + 4; x += 4) c.lineTo(x, at.gy - 2 + Math.sin(x * 0.16 + scene.t * 5) * 1.6)
  c.lineTo(w + 4, h)
  c.fill()
}
