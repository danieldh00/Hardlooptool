// Import of runs from an Apple Health export (export.zip from the Health app). Everything happens in the browser:
// the zip is often hundreds of MB, so only a summary per run (start, duration, distance, heart rate) is sent.

const RUNNING = 'HKWorkoutActivityTypeRunning'

export interface HealthRun {
  startedAt: number
  elapsedTime: number
  movingTime: number
  distance: number | null
  avgHr: number | null
  maxHr: number | null
  name: string
}

interface ZipEntry {
  name: string
  method: number
  compSize: number
  size: number
  dataStart: number
}

async function bytes(blob: Blob, start: number, end: number): Promise<Uint8Array> {
  return new Uint8Array(await blob.slice(start, end).arrayBuffer())
}

const byteAt = (b: Uint8Array, o: number): number => b[o] ?? 0
const u16 = (b: Uint8Array, o: number): number => byteAt(b, o) | (byteAt(b, o + 1) << 8)
const u32 = (b: Uint8Array, o: number): number => (byteAt(b, o) | (byteAt(b, o + 1) << 8) | (byteAt(b, o + 2) << 16) | (byteAt(b, o + 3) << 24)) >>> 0
const u64 = (b: Uint8Array, o: number): number => u32(b, o) + u32(b, o + 4) * 2 ** 32

/** Finds a file in the central directory of the zip. Supports ZIP64 (exports > 4 GB or with many files). */
export async function findEntry(blob: Blob, match: (name: string) => boolean): Promise<ZipEntry | null> {
  const tailSize = Math.min(blob.size, 65557)
  const tail = await bytes(blob, blob.size - tailSize, blob.size)
  let eocd = -1
  for (let i = tail.length - 22; i >= 0; i--) {
    if (u32(tail, i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new Error('Dit is geen zipbestand')
  let cdSize = u32(tail, eocd + 12)
  let cdOffset = u32(tail, eocd + 16)
  if (cdOffset === 0xffffffff || cdSize === 0xffffffff) {
    const locator = eocd - 20
    if (locator < 0 || u32(tail, locator) !== 0x07064b50) throw new Error('Kapot ZIP64-bestand')
    const z64 = u64(tail, locator + 8)
    const rec = await bytes(blob, z64, z64 + 56)
    cdSize = u64(rec, 40)
    cdOffset = u64(rec, 48)
  }
  const cd = await bytes(blob, cdOffset, cdOffset + cdSize)
  const decoder = new TextDecoder()
  for (let p = 0; p + 46 <= cd.length && u32(cd, p) === 0x02014b50; ) {
    const method = u16(cd, p + 10)
    let compSize = u32(cd, p + 20)
    let size = u32(cd, p + 24)
    const nameLen = u16(cd, p + 28)
    const extraLen = u16(cd, p + 30)
    const commentLen = u16(cd, p + 32)
    let local = u32(cd, p + 42)
    const name = decoder.decode(cd.subarray(p + 46, p + 46 + nameLen))
    if (match(name)) {
      // ZIP64 extra: replaces the fields that are 0xffffffff, in a fixed order.
      let e = p + 46 + nameLen
      const end = e + extraLen
      while (e + 4 <= end) {
        const id = u16(cd, e)
        const len = u16(cd, e + 2)
        if (id === 0x0001) {
          let q = e + 4
          if (size === 0xffffffff) {
            size = u64(cd, q)
            q += 8
          }
          if (compSize === 0xffffffff) {
            compSize = u64(cd, q)
            q += 8
          }
          if (local === 0xffffffff) {
            local = u64(cd, q)
            q += 8
          }
        }
        e += 4 + len
      }
      const head = await bytes(blob, local, local + 30)
      if (u32(head, 0) !== 0x04034b50) throw new Error('Kapot zipbestand')
      const dataStart = local + 30 + u16(head, 26) + u16(head, 28)
      return { name, method, compSize, size, dataStart }
    }
    p += 46 + nameLen + extraLen + commentLen
  }
  return null
}

const decodeText = (stream: ReadableStream<Uint8Array>): ReadableStream<string> => stream.pipeThrough(new TextDecoderStream() as unknown as ReadableWritablePair<string, Uint8Array>)

/** Text stream of one file in the zip. */
function entryText(blob: Blob, entry: ZipEntry): ReadableStream<string> {
  let stream: ReadableStream<Uint8Array> = blob.slice(entry.dataStart, entry.dataStart + entry.compSize).stream()
  if (entry.method === 8) stream = stream.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>)
  else if (entry.method !== 0) throw new Error('Onbekende compressie in zipbestand')
  return decodeText(stream)
}

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {}
  const re = /([A-Za-z_:][\w:.-]*)="([^"]*)"/g
  let m: RegExpExecArray | null
  while ((m = re.exec(tag))) {
    out[m[1] as string] = (m[2] as string)
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
      .replace(/&amp;/g, '&')
  }
  return out
}

/** "2024-05-01 07:12:33 +0200" -> epoch ms. */
export function parseDate(text: string | undefined): number {
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-])(\d{2})(\d{2})$/.exec((text ?? '').trim())
  if (!m) return NaN
  return Date.parse(`${m[1] as string}T${m[2] as string}${m[3] as string}${m[4] as string}:${m[5] as string}`)
}

const toMeters = (value: string | undefined, unit: string | undefined): number | null => {
  const v = Number(value)
  if (!Number.isFinite(v)) return null
  if (unit === 'km') return v * 1000
  if (unit === 'mi') return v * 1609.344
  if (unit === 'm') return v
  return null
}

const toSeconds = (value: string | undefined, unit: string | undefined): number | null => {
  const v = Number(value)
  if (!Number.isFinite(v)) return null
  if (unit === 'min') return v * 60
  if (unit === 'hr' || unit === 'h') return v * 3600
  if (unit === 's') return v
  return null
}

/** One `<Workout>...</Workout>` block -> summary, or null when it is not a running workout. */
export function parseWorkout(block: string): HealthRun | null {
  const open = /<Workout\b[^>]*>/.exec(block)
  if (!open) return null
  const a = attrs(open[0])
  if (a.workoutActivityType !== RUNNING) return null
  const startedAt = parseDate(a.startDate)
  const endedAt = parseDate(a.endDate)
  if (!Number.isFinite(startedAt)) return null
  let distance = toMeters(a.totalDistance, a.totalDistanceUnit)
  let avgHr: number | null = null
  let maxHr: number | null = null
  // Since iOS 16 distance and heart rate are in WorkoutStatistics.
  const statRe = /<WorkoutStatistics\b[^>]*\/?>/g
  let m: RegExpExecArray | null
  while ((m = statRe.exec(block))) {
    const s = attrs(m[0])
    if (s.type === 'HKQuantityTypeIdentifierDistanceWalkingRunning' && distance == null) distance = toMeters(s.sum, s.unit)
    if (s.type === 'HKQuantityTypeIdentifierHeartRate') {
      if (Number(s.average) > 0) avgHr = Math.round(Number(s.average))
      if (Number(s.maximum) > 0) maxHr = Math.round(Number(s.maximum))
    }
  }
  // Older exports: heart rate as metadata.
  const metaRe = /<MetadataEntry\b[^>]*\/?>/g
  while ((m = metaRe.exec(block))) {
    const s = attrs(m[0])
    if (s.key === 'HKAverageHeartRate' && avgHr == null) avgHr = Math.round(parseFloat(s.value ?? '')) || null
  }
  const duration = toSeconds(a.duration, a.durationUnit) ?? (Number.isFinite(endedAt) ? (endedAt - startedAt) / 1000 : null)
  if (!duration || duration < 60) return null
  const source = (a.sourceName ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)
  return {
    startedAt,
    elapsedTime: Math.round(Number.isFinite(endedAt) ? (endedAt - startedAt) / 1000 : duration),
    movingTime: Math.round(duration),
    distance: distance != null ? Math.round(distance) : null,
    avgHr: avgHr && avgHr >= 60 && avgHr <= 230 ? avgHr : null,
    maxHr: maxHr && maxHr >= 60 && maxHr <= 240 ? maxHr : null,
    name: source ? `Hardlopen (${source})` : 'Hardlopen (Apple Health)',
  }
}

/** Reads the text stream in chunks and hands every `<Workout>` block on. Keeps only a small buffer. */
export async function scanWorkouts(textStream: ReadableStream<string>, onWorkout: (block: string) => void, onProgress?: (chars: number) => void): Promise<void> {
  const reader = textStream.getReader()
  let buf = ''
  let seen = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (value) {
      buf += value
      seen += value.length
      onProgress?.(seen)
    }
    for (;;) {
      const start = buf.indexOf('<Workout ')
      if (start < 0) {
        // Keep only the tail: a '<Workout ' can span two chunks.
        buf = buf.slice(-16)
        break
      }
      const selfClose = /^<Workout\b[^>]*\/>/.exec(buf.slice(start, start + 4096))
      const end = selfClose ? start + selfClose[0].length : buf.indexOf('</Workout>', start)
      if (end < 0) {
        buf = buf.slice(start)
        if (buf.length > 20_000_000) buf = '' // broken block, do not buffer forever
        break
      }
      const stop = selfClose ? end : end + '</Workout>'.length
      onWorkout(buf.slice(start, stop))
      buf = buf.slice(stop)
    }
    if (done) break
  }
}

/** The whole export: zip (or a loose export.xml) -> list of running summaries. */
export async function importExport(file: File, { onProgress }: { onProgress?: (fraction: number) => void } = {}): Promise<HealthRun[]> {
  const runs: HealthRun[] = []
  const zipMagic = [0x50, 0x4b, 0x03, 0x04]
  const isZip = /\.zip$/i.test(file.name) || (await bytes(file, 0, 4)).every((b, i) => b === zipMagic[i])
  let stream: ReadableStream<string>
  let total = file.size
  if (isZip) {
    const entry = await findEntry(file, (n) => /(^|\/)export\.xml$/i.test(n))
    if (!entry) throw new Error('Geen export.xml gevonden in dit zipbestand')
    stream = entryText(file, entry)
    total = entry.size
  } else {
    stream = decodeText(file.stream())
  }
  await scanWorkouts(
    stream,
    (block) => {
      const run = parseWorkout(block)
      if (run) runs.push(run)
    },
    onProgress ? (n) => { onProgress(Math.min(1, n / (total || 1))) } : undefined,
  )
  return runs.sort((a, b) => a.startedAt - b.startedAt)
}
