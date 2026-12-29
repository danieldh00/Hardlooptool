import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Cue } from '../runner'
import { Store } from '../storage'

/** Stand-in for Web Audio: its clock only moves when the test says so, like a phone that stops it during a call. */
class FakeContext extends EventTarget {
  static last: FakeContext
  currentTime = 0
  state = 'suspended'
  destination = {}
  tones: { at: number; stopped: boolean }[] = []

  constructor() {
    super()
    FakeContext.last = this
  }

  createGain() {
    return { gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() }, connect: vi.fn() }
  }

  createOscillator() {
    const tone = { at: -1, stopped: false }
    this.tones.push(tone)
    return {
      frequency: { value: 0 },
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: (at: number) => { tone.at = at },
      stop: (at?: number) => { if (at === undefined) tone.stopped = true },
    }
  }

  change(state: string): void {
    this.state = state
    this.dispatchEvent(new Event('statechange'))
  }

  resume = vi.fn(() => {
    this.change('running')
    return Promise.resolve()
  })

  /** Moments of the tones still to be heard, without the one that unlocks the output. */
  get planned(): number[] {
    return this.tones.slice(1).filter((tone) => !tone.stopped).map((tone) => tone.at)
  }
}

const START = Date.UTC(2026, 11, 28, 18)
const tickAt = (seconds: number): Cue => ({ at: START + seconds * 1000, type: 'tick' })
const files: Blob[] = []

let audio: typeof import('../audio')

beforeEach(async () => {
  vi.useFakeTimers({ now: START })
  localStorage.clear()
  files.length = 0
  vi.stubGlobal('AudioContext', FakeContext)
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (file: Blob) => { files.push(file); return 'blob:test' } }))
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined)
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockReturnValue(undefined)
  vi.resetModules()
  audio = await import('../audio')
  audio.unlock(Store.settings())
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

/** Lets time pass; `audible` false means that the audio clock stands still. */
function pass(seconds: number, audible = true): void {
  if (audible) FakeContext.last.currentTime += seconds
  vi.advanceTimersByTime(seconds * 1000)
}

describe('the beeps', () => {
  it('are scheduled ahead and replaced as a whole', () => {
    audio.schedule([tickAt(10), tickAt(20)])
    expect(FakeContext.last.planned).toEqual([10, 20])
    audio.schedule([tickAt(30)])
    expect(FakeContext.last.planned).toEqual([30])
    audio.cancelAll()
    expect(FakeContext.last.planned).toEqual([])
  })

  it('get their right moment again after a phone call', () => {
    audio.whenRunning(() => { audio.schedule([tickAt(60)]) })
    audio.schedule([tickAt(60)])
    FakeContext.last.state = 'interrupted'
    pass(30, false)
    expect(audio.isBehind()).toBe(false)
    FakeContext.last.change('running')
    expect(FakeContext.last.planned).toEqual([30])
    expect(audio.isBehind()).toBe(false)
  })

  it('are noticed as late when the clock stood still without a word', () => {
    audio.schedule([tickAt(60)])
    pass(20)
    expect(audio.isBehind()).toBe(false)
    pass(2, false)
    expect(audio.isBehind()).toBe(true)
  })

  it('try to get a stopped clock going, but not all the time', () => {
    const { resume } = FakeContext.last
    resume.mockClear()
    resume.mockImplementation(() => Promise.reject(new Error('in a call')))
    FakeContext.last.state = 'interrupted'
    for (let count = 0; count < 40; count++) {
      audio.retryClock()
      pass(0.25, false)
    }
    expect(resume).toHaveBeenCalledTimes(2)
  })
})

describe('the end of a training', () => {
  it('leaves the end signal its time', () => {
    audio.schedule([{ at: START, type: 'done' }])
    audio.releaseAfter(4000)
    pass(3)
    expect(FakeContext.last.planned).toHaveLength(3)
    pass(2)
    expect(FakeContext.last.planned).toEqual([])
  })

  it('does not take the beeps of a training that starts right after it', () => {
    audio.releaseAfter(4000)
    audio.unlock(Store.settings())
    audio.schedule([tickAt(10)])
    pass(5)
    expect(FakeContext.last.planned).toContain(10)
  })
})

it('keeps the page awake with sound that is too soft to hear but not silent, and long enough for the lock screen', async () => {
  const file = files[0]
  if (!file) throw new Error('no file')
  vi.useRealTimers()
  const reader = new FileReader()
  await new Promise((resolve) => {
    reader.onload = resolve
    reader.readAsArrayBuffer(file)
  })
  const view = new DataView(reader.result as ArrayBuffer)
  const samples = Array.from({ length: (view.byteLength - 44) / 2 }, (_, index) => view.getInt16(44 + index * 2, true) / 32768)
  const decibel = 20 * Math.log10(Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length))
  expect(samples.length / view.getUint32(24, true)).toBeGreaterThan(5)
  expect(decibel).toBeGreaterThan(-65)
  expect(decibel).toBeLessThan(-55)
})
