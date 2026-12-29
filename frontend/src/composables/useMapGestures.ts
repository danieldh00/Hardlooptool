import { computed, ref, type ComputedRef } from 'vue'

import { panCenter, zoomCenter, type MapView, type ViewState } from '@/domain/routeplan'

interface Point { x: number; y: number }
interface Options {
  /** The map as it is drawn now. */
  shown: () => Pick<MapView, 'center' | 'zoom'>
  size: () => { width: number; height: number }
  minZoom: number
  maxZoom: () => number
  /** Called once per gesture, with the view it ends in. */
  change: (view: ViewState) => void
}

/** Drag with one finger, pinch with two, or scroll. While the fingers move only `moving` changes; the map is drawn again afterwards. */
export function useMapGestures(options: Options): {
  moving: ComputedRef<{ transformOrigin: string; transform: string }>
  handlers: Record<'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel', (event: PointerEvent) => void> & { wheel: (event: WheelEvent) => void }
  zoomBy: (step: number) => void
} {
  const fingers = new Map<number, Point>()
  const move = ref({ x: 0, y: 0, scale: 1, cx: 0, cy: 0 })
  const moving = computed(() => {
    const { x, y, scale, cx, cy } = move.value
    return { transformOrigin: `${String(cx)}px ${String(cy)}px`, transform: `translate(${String(x)}px,${String(y)}px) scale(${String(scale)})` }
  })
  let start: (Point & { spread: number }) | null = null

  function grip(): Point & { spread: number } {
    const list = [...fingers.values()]
    const x = list.reduce((sum, finger) => sum + finger.x, 0) / list.length
    const y = list.reduce((sum, finger) => sum + finger.y, 0) / list.length
    return { x, y, spread: list.length > 1 ? Math.hypot((list[0]?.x ?? 0) - (list[1]?.x ?? 0), (list[0]?.y ?? 0) - (list[1]?.y ?? 0)) : 0 }
  }
  function place(event: MouseEvent): Point {
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }
  /** `from` is where the map is now, which a drag in the same gesture may have moved already. */
  function zoomed(from: Required<ViewState>, step: number, focus?: Point): ViewState {
    const { width, height } = options.size()
    const zoom = Math.min(options.maxZoom(), Math.max(options.minZoom, from.zoom + step))
    return { zoom, center: zoomCenter(from.center, from.zoom, zoom, focus?.x ?? width / 2, focus?.y ?? height / 2, width, height) }
  }
  /** Turns the gesture so far into a new view of the map. */
  function settle(): void {
    const { x, y, scale, cx, cy } = move.value
    move.value = { x: 0, y: 0, scale: 1, cx: 0, cy: 0 }
    if (Math.abs(x) + Math.abs(y) < 3 && Math.abs(scale - 1) < 0.05) return
    const { center, zoom } = options.shown()
    options.change(zoomed({ zoom, center: panCenter(center, zoom, x, y) }, Math.round(Math.log2(scale)), { x: cx + x, y: cy + y }))
  }
  function up(event: PointerEvent): void {
    if (!fingers.delete(event.pointerId)) return
    settle()
    start = fingers.size > 0 ? grip() : null
  }
  function zoomBy(step: number, focus?: Point): void {
    const { center, zoom } = options.shown()
    options.change(zoomed({ center, zoom }, step, focus))
  }
  let wheeled = 0

  return {
    moving,
    zoomBy: (step) => { zoomBy(step) },
    handlers: {
      pointerdown(event) {
        if ((event.target as HTMLElement).closest('button')) return
        if (fingers.size > 0) settle()
        fingers.set(event.pointerId, place(event))
        ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
        start = grip()
      },
      pointermove(event) {
        if (!start || !fingers.has(event.pointerId)) return
        fingers.set(event.pointerId, place(event))
        const now = grip()
        move.value = { x: now.x - start.x, y: now.y - start.y, scale: start.spread > 0 ? now.spread / start.spread : 1, cx: start.x, cy: start.y }
      },
      pointerup: up,
      pointercancel: up,
      wheel(event) {
        event.preventDefault()
        // A trackpad sends a stream of small steps: one zoom level at a time.
        if (event.timeStamp - wheeled < 180) return
        wheeled = event.timeStamp
        zoomBy(event.deltaY < 0 ? 1 : -1, place(event))
      },
    },
  }
}
