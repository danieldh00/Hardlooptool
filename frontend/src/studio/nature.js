/* Trees, grass and clouds for the landscapes: painted once with many small strokes, then reused as a picture. */
const TAU = Math.PI * 2
const rng = (seed) => {
  let a = seed * 7919 + 13
  return () => {
    a = (a * 16807) % 2147483647
    return a / 2147483647
  }
}
const store = new Map()
/** Paints a picture the first time it is asked for. Returns null where canvas is not available (tests). */
function picture(key, w, h, paint) {
  if (store.has(key)) return store.get(key)
  let el = null
  if (typeof document !== 'undefined') {
    el = document.createElement('canvas')
    el.width = w
    el.height = h
    const c = el.getContext('2d')
    if (c) paint(c, w, h)
    else el = null
  }
  store.set(key, el)
  return el
}

/** A bunch of needles or leaves: strokes that fan out from (x, y), lit from the right. */
function tuft(c, r, x, y, size, tones, down) {
  const n = 78
  for (let i = 0; i < n; i++) {
    const a = r() * TAU,
      d = Math.sqrt(r()) * size,
      px = x + Math.cos(a) * d * 1.35,
      py = y + Math.sin(a) * d * 0.72,
      light = (Math.cos(a) * 0.55 - Math.sin(a) * 0.8) * (d / size) + (r() - 0.5) * 0.7
    c.strokeStyle = tones[light > 0.5 ? 2 : light > -0.05 ? 1 : 0]
    c.lineWidth = 0.8 + r() * 1.1
    c.beginPath()
    c.moveTo(px, py)
    c.lineTo(px + (r() - 0.35) * size * 0.24, py + (down ? r() * 0.24 : -r() * 0.3) * size)
    c.stroke()
  }
}

/** Scots pine of the Dutch heath: bare trunk with a warm upper half, ragged flat crown. */
function pine(c, w, h, r, k) {
  const lean = (r() - 0.5) * 26,
    X = (q) => w / 2 + lean * q * q + Math.sin(q * 5 + r.length) * 3
  c.lineCap = 'round'
  for (let i = 0; i < 60; i++) {
    const q = i / 60
    c.strokeStyle = q > 0.45 ? k.bark2 : k.bark
    c.lineWidth = 13 * (1 - q * 0.72)
    c.beginPath()
    c.moveTo(X(q), h - 4 - q * h * 0.8)
    c.lineTo(X(q + 1 / 60), h - 4 - (q + 1 / 60) * h * 0.8)
    c.stroke()
  }
  const arms = []
  for (let i = 0; i < 9; i++) {
    const q = 0.52 + i * 0.052,
      side = i % 2 ? 1 : -1,
      reach = side * w * (0.34 - i * 0.022) * (0.7 + r() * 0.45)
    arms.push([X(q) + reach, h - 4 - q * h * 0.8 - 14 - r() * 22, X(q), h - 4 - q * h * 0.8])
  }
  c.strokeStyle = k.bark2
  for (const [x, y, x0, y0] of arms) {
    c.lineWidth = 3.4
    c.beginPath()
    c.moveTo(x0, y0)
    c.quadraticCurveTo((x + x0) / 2, y0 - 4, x, y)
    c.stroke()
  }
  for (const [x, y, x0] of arms) {
    for (let j = 0; j < 4; j++) tuft(c, r, x + (x0 - x) * j * 0.24 + (r() - 0.5) * 14, y - 4 + (r() - 0.5) * 16, 17 + r() * 9, k.leaf)
  }
  for (let j = 0; j < 7; j++) tuft(c, r, X(1) + (r() - 0.5) * w * 0.34, h * 0.17 - r() * h * 0.07, 19 + r() * 8, k.leaf)
}

/** Spruce: layers of drooping branches, wide below. */
function spruce(c, w, h, r, k) {
  c.fillStyle = k.bark
  c.fillRect(w / 2 - 4, h * 0.8, 8, h * 0.2)
  for (let i = 0; i < 26; i++) {
    const q = i / 25,
      y = h * 0.93 - q * h * 0.88,
      half = w * 0.42 * (1 - q) ** 0.86 * (0.8 + r() * 0.35) + 3
    for (let j = -3; j <= 3; j++) tuft(c, r, w / 2 + (j / 3) * half, y + Math.abs(j) * 3.4 + r() * 5, 7 + (1 - q) * 9, k.leaf, true)
  }
}

/** Round or tall leafy tree: a crown of many tufts over a short trunk. */
function leafy(c, w, h, r, k, tall) {
  c.strokeStyle = k.bark
  c.lineCap = 'round'
  c.lineWidth = 11
  c.beginPath()
  c.moveTo(w / 2, h - 3)
  c.lineTo(w / 2 + 2, h * 0.5)
  c.stroke()
  c.lineWidth = 4
  for (let i = 0; i < 6; i++) {
    c.beginPath()
    c.moveTo(w / 2 + 1, h * (0.74 - i * 0.05))
    c.lineTo(w / 2 + (i % 2 ? 1 : -1) * w * (tall ? 0.1 : 0.24), h * (0.52 - i * 0.05))
    c.stroke()
  }
  const n = tall ? 95 : 120
  for (let i = 0; i < n; i++) {
    const a = r() * TAU,
      d = Math.sqrt(r()),
      y = h * (tall ? 0.44 : 0.38) + Math.sin(a) * d * h * (tall ? 0.38 : 0.29),
      width = tall ? w * 0.17 * (0.5 + y / h) * 1.2 : w * 0.39
    tuft(c, r, w / 2 + Math.cos(a) * d * width, y, 13 + r() * 8, k.leaf)
  }
}

const KINDS = { pine: [240, 330, pine], spruce: [190, 330, spruce], leafy: [290, 320, leafy], poplar: [190, 400, (c, w, h, r, k) => leafy(c, w, h, r, k, true)] }
/** Draws a tree with its foot at (x, y); `seed` picks one of four shapes. */
export function tree(c, kind, tones, seed, x, y, height) {
  if (height < 2) return
  const [w, h, paint] = KINDS[kind],
    v = (seed * 97) & 3
  const el = picture(`${kind}${v}${tones.leaf[1]}${tones.bark}`, w, h, (k) => paint(k, w, h, rng(v + 3), tones))
  if (!el) return
  const wide = (height * w) / h
  c.save()
  c.translate(x, y)
  if (seed > 0.5) c.scale(-1, 1)
  c.drawImage(el, -wide / 2, -height, wide, height)
  c.restore()
}

/** A strip of tall grass along the bottom of `y`, moving with `shift` (points). */
export function grass(c, W, y, height, shift, tones) {
  const w = 720,
    h = 120
  const el = picture(`grass${tones[1]}`, w, h, (k) => {
    const r = rng(5)
    k.lineCap = 'round'
    for (let i = 0; i < 1500; i++) {
      const x = r() * w,
        tall = (0.16 + r() ** 2.4 * 0.72) * h,
        bend = (r() - 0.3) * tall * 0.55
      k.strokeStyle = tones[(r() * 3) | 0]
      k.lineWidth = 0.8 + r() * 1.5
      for (const o of x > w - 60 ? [0, -w] : [0]) {
        k.beginPath()
        k.moveTo(x + o, h + 2)
        k.quadraticCurveTo(x + o, h - tall * 0.6, x + o + bend, h - tall)
        k.stroke()
      }
    }
  })
  if (!el) return
  const wide = (height * w) / h
  for (let x = -(((shift % wide) + wide) % wide); x < W; x += wide) c.drawImage(el, x, y - height, wide + 1, height)
}

/** A thin bank of cloud: soft, wide, flat underneath. */
export function cloud(c, x, y, width, alpha, seed) {
  const w = 420,
    h = 130,
    v = (seed * 31) % 3 | 0
  const el = picture(`cloud${v}`, w, h, (k) => {
    const r = rng(v + 11)
    for (let i = 0; i < 46; i++) {
      const px = w * (0.5 + (r() - 0.5) * 0.7 * (0.5 + r())),
        up = 1 - Math.abs(px / w - 0.5) * 2,
        py = h * 0.7 - r() * h * 0.42 * up,
        s = 16 + r() * 26 * up
      const g = k.createRadialGradient(px, py, 0, px, py, s)
      g.addColorStop(0, 'rgba(255,253,246,.20)')
      g.addColorStop(1, 'rgba(255,253,246,0)')
      k.fillStyle = g
      k.save()
      k.translate(px, py)
      k.scale(2, 0.8)
      k.translate(-px, -py)
      k.fillRect(px - s, py - s, s * 2, s * 2)
      k.restore()
    }
  })
  if (!el) return
  c.globalAlpha = alpha
  c.drawImage(el, x - width / 2, y - (width * h) / w / 2, width, (width * h) / w)
  c.globalAlpha = 1
}
