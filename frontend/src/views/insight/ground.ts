import type { LatLon } from '@/domain/routeplan'

/** Where the map is now, for a drawing on top of it. */
export interface Ground {
  project: (point: LatLon) => { x: number; y: number }
  zoom: number
  width: number
  height: number
}
export type Paint = (context: CanvasRenderingContext2D, ground: Ground) => void

/** Adds a line to the current path, without the points that fall on the same spot. False when it is out of view. */
export function traceLine(context: CanvasRenderingContext2D, ground: Ground, count: number, pointAt: (index: number) => LatLon): boolean {
  const points: { x: number; y: number }[] = []
  let inside = false
  for (let i = 0; i < count; i++) {
    const point = ground.project(pointAt(i))
    const last = points[points.length - 1]
    if (last && i < count - 1 && Math.abs(point.x - last.x) + Math.abs(point.y - last.y) < 2) continue
    points.push(point)
    inside ||= point.x > -50 && point.y > -50 && point.x < ground.width + 50 && point.y < ground.height + 50
  }
  if (inside) points.forEach((point, i) => { if (i === 0) context.moveTo(point.x, point.y); else context.lineTo(point.x, point.y) })
  return inside
}
