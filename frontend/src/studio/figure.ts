import meta from './athlete.json'
import { makeBody } from './body.js'
import { Fig } from './engine.js'

let loading: Promise<boolean> | null = null

/**
 * Loads the 3D athlete once (1.5 MB, cached by the browser) and hands it to the drawing engine. Until then, and on
 * devices without WebGL, the engine draws its flat athlete, so a scene never waits for this.
 */
export function loadFigure(): Promise<boolean> {
  loading ??= load().catch(() => {
    loading = null
    return false
  })
  return loading
}

async function load(): Promise<boolean> {
  const canvas = document.createElement('canvas')
  if (typeof WebGLRenderingContext === 'undefined') return false
  const response = await fetch(new URL('./athlete.bin', import.meta.url))
  if (!response.ok) throw new Error(`Athlete model: ${response.status}`)
  canvas.width = canvas.height = window.innerWidth <= 860 ? 1100 : 1400
  // Without this the figure would silently stay blank after iOS drops the graphics context in the background.
  canvas.addEventListener('webglcontextlost', () => {
    Fig.on = false
    loading = null
  })
  const body = makeBody(meta, await response.arrayBuffer())
  body.init(canvas)
  Fig.cv = canvas
  Fig.body = body
  Fig.on = body.ok
  return body.ok
}
