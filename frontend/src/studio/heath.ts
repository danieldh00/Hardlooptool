import { cloud, grass, tree } from './nature.js'

/** The heath behind the running track on the Dashboard and Pas: sky, low sun, ridges, Scots pines and tall grass. */
export interface HeathView {
  width: number
  /** Where the land meets the track, in points from the top. */
  foot: number
  /** Points per metre of the runner. */
  metre: number
  /** Metres run so far. */
  run: number
}
export interface Mood {
  sky: [string, string, string]
  sun: string
  ridges: [string, string, string]
  mist: string
  clouds: number
  /** Strength of the low sun, 1 = clear sky. */
  glow?: number
  far: { bark: string; bark2: string; leaf: string[] }
  near: { bark: string; bark2: string; leaf: string[] }
  grass: string[]
}
export const EVENING: Mood = {
  sky: ['#0f2036', '#24507a', '#d9a87c'],
  sun: '255,226,176',
  ridges: ['#466a7c', '#2c5262', '#1b3e48'],
  mist: '#5f8088',
  clouds: 0.18,
  far: { bark: '#43605f', bark2: '#4a6865', leaf: ['#3a5a5c', '#4a6d6a', '#66847a'] },
  near: { bark: '#1e2f33', bark2: '#5d4838', leaf: ['#143235', '#1f4644', '#3d6857'] },
  grass: ['#173a36', '#24504a', '#4f7254'],
}
/** The same evening with hoar frost, and with snow on the ground. */
export const FROST: Mood = {
  ...EVENING,
  sky: ['#10243c', '#2f5f88', '#dcb693'],
  ridges: ['#5b7f92', '#4f7684', '#46697a'],
  mist: '#8aa7b3',
  far: { bark: '#4f6b70', bark2: '#58757b', leaf: ['#4a6b72', '#64858a', '#9db7bb'] },
  near: { bark: '#22343a', bark2: '#5f5047', leaf: ['#1d3f45', '#3f676c', '#a5c0c4'] },
  grass: ['#3a5f68', '#6d919a', '#c3d6da'],
}
export const SNOW: Mood = {
  ...EVENING,
  sky: ['#14273f', '#3d6788', '#d8bfa8'],
  ridges: ['#8ba6b8', '#a7bfcd', '#c3d5df'],
  mist: '#dbe6ec',
  far: { bark: '#566e78', bark2: '#5f7782', leaf: ['#4c6a75', '#8aa5b0', '#dce8ee'] },
  near: { bark: '#26363e', bark2: '#5d5049', leaf: ['#20424a', '#7e9ca6', '#eef5f8'] },
  grass: ['#7f9caa', '#b9ced9', '#e8f1f5'],
}
export const MORNING: Mood = {
  sky: ['#26496b', '#6d95ab', '#e3d6b8'],
  sun: '255,244,216',
  ridges: ['#7f9d9b', '#527c60', '#2f5d49'],
  mist: '#c3ccb6',
  clouds: 0.6,
  far: { bark: '#5f7b79', bark2: '#6c857e', leaf: ['#5b807b', '#6c9184', '#86a690'] },
  near: { bark: '#3f3a33', bark2: '#94603c', leaf: ['#1c4136', '#2f5d47', '#62895a'] },
  grass: ['#2a563d', '#406f48', '#80995c'],
}

const spread = (index: number, seed: number): number => {
  const value = Math.sin(index * 127.1 + seed * 31.7) * 43758.5453
  return value - Math.floor(value)
}

/** Calls `place` for everything that stands about every `gap` metres in a layer that moves at `speed` against the runner. */
function row(view: HeathView, gap: number, speed: number, seed: number, place: (x: number, chance: number) => void): void {
  const shift = view.run * speed
  const reach = view.width / view.metre
  for (let i = Math.floor(shift / gap) - 2; i * gap - shift < reach + 2 * gap; i += 1) {
    const chance = spread(i, seed)
    place((i * gap + (chance - 0.5) * gap * 0.7 - shift) * view.metre, chance)
  }
}

export function drawHeath(c: CanvasRenderingContext2D, view: HeathView, mood: Mood): void {
  const { width, foot, metre, run } = view
  const sky = c.createLinearGradient(0, 0, 0, foot)
  sky.addColorStop(0, mood.sky[0])
  sky.addColorStop(0.5, mood.sky[1])
  sky.addColorStop(0.9, mood.sky[2])
  c.fillStyle = sky
  c.fillRect(0, 0, width, foot)
  const sun = { x: width * 0.72, y: foot - metre * 0.95 }
  const glow = c.createRadialGradient(sun.x, sun.y, 0, sun.x, sun.y, metre * 1.9)
  for (const [at, alpha] of [[0, 0.95], [0.07, 0.75], [0.13, 0.36], [0.45, 0.12], [1, 0]] as const) glow.addColorStop(at, `rgba(${mood.sun},${String(alpha * (mood.glow ?? 1))})`)
  c.fillStyle = glow
  c.fillRect(0, 0, width, foot)
  row(view, 2.2, 0.01, 4, (x, chance) => {
    cloud(c, x, foot - metre * (1.5 + chance * 0.6), metre * (1.2 + chance), mood.clouds, chance)
  })

  const ridge = (index: 0 | 1 | 2, up: number, high: number, speed: number): void => {
    const top = foot - metre * (up + high)
    const fill = c.createLinearGradient(0, top, 0, foot)
    fill.addColorStop(0, mood.ridges[index])
    fill.addColorStop(1, index === 2 ? mood.ridges[2] : mood.mist)
    c.fillStyle = fill
    c.beginPath()
    c.moveTo(0, foot)
    for (let x = 0; x <= width + 6; x += 6) {
      const at = x / metre + run * speed
      c.lineTo(x, foot - metre * (up + high * (Math.sin(at * (1.3 + index * 0.4) + index * 2) * 0.6 + Math.sin(at * (3.1 + index) + index) * 0.4)))
    }
    c.lineTo(width, foot)
    c.fill()
  }
  ridge(0, 0.5, 0.12, 0.03)
  row(view, 0.24, 0.06, 27, (x, chance) => {
    tree(c, 'pine', mood.far, chance, x, foot - metre * 0.22, metre * (0.3 + chance * 0.2))
  })
  ridge(1, 0.24, 0.07, 0.1)
  row(view, 0.8, 0.16, 9, (x, chance) => {
    tree(c, 'pine', mood.near, chance, x, foot - metre * 0.06, metre * (0.5 + chance * 0.32))
  })
  ridge(2, 0.08, 0.03, 0.22)
  grass(c, width, foot + 1, metre * 0.24, run * metre * 0.5, mood.grass)
}
