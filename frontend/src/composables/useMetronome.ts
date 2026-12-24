import { onBeforeUnmount, ref } from 'vue'

/** Clicks at a given number of steps per minute, planned ahead on the audio clock so the beat never wavers. */
export function useMetronome() {
  const playing = ref(false)
  let context: AudioContext | undefined
  let timer: ReturnType<typeof setInterval> | undefined

  function stop(): void {
    clearInterval(timer)
    timer = undefined
    playing.value = false
    void context?.close().catch(() => undefined)
    context = undefined
  }

  /** Must run inside a tap: phones only unlock sound then. */
  function start(perMinute: number): void {
    stop()
    const audio = new AudioContext()
    context = audio
    void audio.resume()
    let at = audio.currentTime + 0.1
    let count = 0
    const plan = (): void => {
      // After a pause in the background: go on from now instead of catching up with a burst of clicks.
      at = Math.max(at, audio.currentTime + 0.02)
      while (at < audio.currentTime + 1.2) {
        const tone = audio.createOscillator()
        const gain = audio.createGain()
        tone.frequency.value = count % 2 ? 620 : 880
        gain.gain.setValueAtTime(0.0001, at)
        gain.gain.exponentialRampToValueAtTime(0.35, at + 0.004)
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.07)
        tone.connect(gain).connect(audio.destination)
        tone.start(at)
        tone.stop(at + 0.08)
        at += 60 / perMinute
        count += 1
      }
    }
    plan()
    timer = setInterval(plan, 300)
    playing.value = true
  }

  onBeforeUnmount(stop)
  return { playing, start, stop }
}
