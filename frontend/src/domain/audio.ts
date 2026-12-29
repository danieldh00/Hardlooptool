import type { Cue, CueType } from './runner'
import type { Settings } from './storage'

// Sound signals during the run.
//
// The hard part: a phone in your pocket turns the screen off, and then the browser slows JavaScript
// timers down (iOS even pauses them). Therefore:
//  - All beeps are scheduled ahead in the Web Audio clock (`osc.start(when)`); it keeps running as
//    long as the audio session is active, even when no JavaScript runs.
//  - In 'background' mode a very soft <audio> file loops (see `keepAliveUrl`) and the audio session is 'playback'. That keeps
//    the audio session (and with it the page) awake with the screen off. Downside on iOS: other music pauses.
//  - In 'mix' mode the signals play over your music, but the screen must stay on (a wake lock is requested).
//  - Spoken announcements (speechSynthesis) cannot be scheduled ahead; they come when the page gets a tick again.
type AudioSessionNavigator = Navigator & { audioSession?: { type: string } }
type WebkitWindow = Window & { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }

let context: AudioContext | null = null
let master: GainNode | null = null
let keepAlive: HTMLAudioElement | null = null
let scheduled: OscillatorNode[] = []
let settings: Settings | null = null
/** Difference between the wall clock and the audio clock (s) when the beeps were scheduled. */
let offset = 0
let onRunning: (() => void) | null = null
let releaseTimer: ReturnType<typeof setTimeout> | undefined

const KEEP_ALIVE_SECONDS = 10
/** Peak of the noise in 16-bit samples: about -60 dB, far below what you hear outside. */
const NOISE_PEAK = 57

/**
 * The sound that keeps the page awake. Chrome on Android freezes a hidden page that plays nothing, and full silence
 * (below -72 dB) counts as nothing; a file of 5 s or less gets no buttons on the lock screen. So: ten seconds of noise
 * you cannot hear.
 */
function keepAliveUrl(seconds = KEEP_ALIVE_SECONDS): string {
  const rate = 8000
  const samples = rate * seconds
  const buffer = new ArrayBuffer(44 + samples * 2)
  const view = new DataView(buffer)
  const write = (offset: number, text: string): void => {
    for (let index = 0; index < text.length; index++) view.setUint8(offset + index, text.charCodeAt(index))
  }
  write(0, 'RIFF')
  view.setUint32(4, 36 + samples * 2, true)
  write(8, 'WAVE')
  write(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  write(36, 'data')
  view.setUint32(40, samples * 2, true)
  for (let index = 0; index < samples; index++) view.setInt16(44 + index * 2, Math.round((Math.random() * 2 - 1) * NOISE_PEAK), true)
  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }))
}

function setSessionType(type: string): void {
  try {
    const session = (navigator as AudioSessionNavigator).audioSession
    if (session) session.type = type
  } catch {
    /* not supported */
  }
}

function beep(frequency: number, duration: number, when = 0, gain = 1): OscillatorNode | null {
  if (!context || !master) return null
  const start = Math.max(context.currentTime, context.currentTime + when)
  const oscillator = context.createOscillator()
  const envelope = context.createGain()
  oscillator.type = 'sine'
  oscillator.frequency.value = frequency
  // Short on/off edge against clicks.
  envelope.gain.setValueAtTime(0, start)
  envelope.gain.linearRampToValueAtTime(gain, start + 0.01)
  envelope.gain.setValueAtTime(gain, start + Math.max(0.01, duration - 0.03))
  envelope.gain.linearRampToValueAtTime(0, start + duration)
  oscillator.connect(envelope)
  envelope.connect(master)
  oscillator.start(start)
  oscillator.stop(start + duration + 0.02)
  return oscillator
}

function playKeepAlive(): void {
  keepAlive?.play().catch((error: unknown) => {
    console.warn('Geluid op de achtergrond start niet', error)
  })
}

/** Must be called from a tap of the user (autoplay rules). */
export function unlock(currentSettings: Settings): void {
  settings = currentSettings
  clearTimeout(releaseTimer)
  const background = settings.audioMode === 'background'
  setSessionType(background ? 'playback' : 'transient')
  if (!context) {
    const Context = (window as Partial<WebkitWindow>).AudioContext ?? (window as WebkitWindow).webkitAudioContext
    if (!Context) return
    context = new Context()
    master = context.createGain()
    master.connect(context.destination)
    // A phone call or an alarm stops the audio clock; everything scheduled is late by the time it runs again.
    context.addEventListener('statechange', () => {
      if (context?.state === 'running') onRunning?.()
    })
  }
  if (master) master.gain.value = settings.volume
  if (context.state !== 'running') void context.resume().catch(() => undefined)
  // Inaudible beep: unlocks the output on iOS within the same tap.
  beep(440, 0.01, 0, 0.0001)
  if (background) {
    keepAlive ??= new Audio(keepAliveUrl())
    keepAlive.loop = true
    keepAlive.setAttribute('playsinline', '')
    playKeepAlive()
  } else if (keepAlive) {
    keepAlive.pause()
  }
  if ('speechSynthesis' in window) {
    // An empty utterance within the tap unlocks speech on iOS.
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(''))
  }
}

export function cancelAll(): void {
  for (const oscillator of scheduled) {
    try {
      oscillator.stop()
      oscillator.disconnect()
    } catch {
      /* already stopped */
    }
  }
  scheduled = []
}

/** Frees the audio after the end signal had its time, unless another training starts first (`unlock`). */
export function releaseAfter(ms: number): void {
  clearTimeout(releaseTimer)
  releaseTimer = setTimeout(release, ms)
}

export function release(): void {
  clearTimeout(releaseTimer)
  cancelAll()
  if (keepAlive) keepAlive.pause()
  if ('speechSynthesis' in window) window.speechSynthesis.cancel()
  setSessionType('auto')
}

/** Called every time the audio clock starts (again): the moment to schedule the beeps anew. */
export function whenRunning(handler: (() => void) | null): void {
  onRunning = handler
}

/** False as long as a tap is needed before there is any sound, for instance after a reload. */
export const isUnlocked = (): boolean => context?.state === 'running'

const clockOffset = (): number => Date.now() / 1000 - (context?.currentTime ?? 0)

/** True when the audio clock stood still for a while since the beeps were scheduled, so they would all be late. */
export const isBehind = (): boolean => isUnlocked() && Math.abs(clockOffset() - offset) > 0.5

const RETRY_MS = 5000
let lastTry = 0

/** Not every phone starts the audio clock by itself after a call, so this tries now and then. The call keeps its own sound. */
export function retryClock(): void {
  if (!context || context.state === 'running' || Date.now() - lastTry < RETRY_MS) return
  lastTry = Date.now()
  void context.resume().catch(() => undefined)
}

export function resumeIfNeeded(): void {
  if (context && context.state !== 'running') void context.resume().catch(() => undefined)
  if (keepAlive && settings?.audioMode === 'background' && keepAlive.paused) playKeepAlive()
}

// Signal types: 'tick' (countdown), 'go' (new step), 'turn' (new step, turn around), 'half' (halfway), 'done' (training finished).
function sound(type: CueType, when: number): OscillatorNode[] {
  const nodes: (OscillatorNode | null)[] = []
  if (type === 'tick') nodes.push(beep(880, 0.12, when, 0.6))
  else if (type === 'half') nodes.push(beep(660, 0.1, when, 0.5), beep(660, 0.1, when + 0.18, 0.5))
  else if (type === 'turn') nodes.push(...[0, 0.24, 0.48].flatMap((delay) => [beep(1320, 0.11, when + delay, 0.9), beep(880, 0.11, when + delay + 0.12, 0.9)]))
  else if (type === 'go') nodes.push(beep(1320, 0.45, when, 0.9))
  else nodes.push(beep(988, 0.18, when, 0.9), beep(1175, 0.18, when + 0.22, 0.9), beep(1568, 0.6, when + 0.44, 0.9))
  return nodes.filter((node): node is OscillatorNode => node !== null)
}

/** Replaces everything scheduled earlier with these cues (`at` = epoch ms). */
export function schedule(cues: Cue[]): void {
  cancelAll()
  offset = clockOffset()
  if (!context || !settings?.beeps) return
  const now = Date.now()
  for (const cue of cues) {
    if (cue.type === 'tick' && !settings.countdown) continue
    if (cue.type === 'half' && !settings.halfway) continue
    const when = (cue.at - now) / 1000
    if (when < -0.05) continue
    scheduled.push(...sound(cue.type, Math.max(0, when)))
  }
}

/** Dutch voices of this device. */
export function voices(): SpeechSynthesisVoice[] {
  if (!('speechSynthesis' in window)) return []
  return window.speechSynthesis.getVoices().filter((voice) => /^nl/i.test(voice.lang))
}

export function speak(text: string): void {
  if (!settings?.speech || !('speechSynthesis' in window)) return
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.lang = 'nl-NL'
  const voice = voices().find((candidate) => candidate.voiceURI === settings?.voiceURI) ?? voices()[0]
  if (voice) utterance.voice = voice
  utterance.volume = settings.volume
  window.speechSynthesis.cancel()
  window.speechSynthesis.speak(utterance)
}

export function vibrate(pattern: number[]): void {
  if (settings?.vibrate && 'vibrate' in navigator) navigator.vibrate(pattern)
}

/** Plays a short test: two ticks, a go and a spoken line. */
export function test(currentSettings: Settings): void {
  unlock(currentSettings)
  if (!settings) return
  const saved = settings.beeps
  settings.beeps = true
  sound('tick', 0.1)
  sound('tick', 1.1)
  sound('go', 2.1)
  settings.beeps = saved
  setTimeout(() => {
    speak('Volgende stap, 2 minuten')
  }, 2800)
  vibrate([200, 100, 200])
}
