import { describe, expect, it } from 'vitest'

import type { Streams } from '../analysis'
import { loadCompared } from '../condition'
import { flatDistance, flatPace, hrEdges, slopeCost, splits, timeInHrZones, timeInPaceZones, validEdges } from '../effort'
import { parsePastWeather, pastWeatherUrl, weatherLine } from '../past-weather'
import type { Session } from '../sessions'

/** `seconds` at a steady speed on a steady slope. */
function run(seconds: number, speed: number, slope = 0, hr: number | null = 140): Streams {
  const t = Array.from({ length: seconds + 1 }, (_, i) => i)
  return { t, d: t.map((i) => i * speed), hr: t.map(() => hr), alt: t.map((i) => 10 + i * speed * slope) }
}

describe('pace without the hills', () => {
  it('costs more uphill, less on a gentle descent, and more again on a steep one', () => {
    expect(slopeCost(0)).toBe(1)
    expect(slopeCost(0.1)).toBeGreaterThan(1.5)
    expect(slopeCost(-0.1)).toBeLessThan(0.7)
    expect(slopeCost(-0.3)).toBeGreaterThan(slopeCost(-0.18))
    expect(slopeCost(5)).toBe(slopeCost(0.3))
  })
  it('is faster than the real pace uphill, and absent when flat or without altitude', () => {
    const up = flatPace(run(1200, 2.5, 0.05))
    expect(up).toBeLessThan(400)
    expect(up).toBeCloseTo(400 / slopeCost(0.05), 0)
    expect(flatPace(run(1200, 2.5))).toBeNull()
    const none = { ...run(1200, 2.5), alt: null }
    expect(flatPace(none)).toBeNull()
    expect(flatDistance(none)).toBe(none.d)
  })
})

describe('time in zones', () => {
  it('uses the own edges before the calculated ones', () => {
    expect(hrEdges({ hrZones: [130, 145, 160, 175], maxHr: 190, restHr: 50 })).toEqual([130, 145, 160, 175])
    expect(hrEdges({ maxHr: 190, restHr: 50 })).toEqual([134, 148, 162, 176])
    expect(hrEdges({})).toBeNull()
    expect(validEdges([130, 145, 160, 175])).toBe(true)
    expect(validEdges([130, 145, 145, 175])).toBe(false)
    expect(validEdges([130, NaN, 150, 175])).toBe(false)
  })
  it('puts an edge in the lower zone and leaves pauses out', () => {
    const s: Streams = { t: [0, 10, 20, 320, 330], d: [0, 30, 60, 60, 90], hr: [130, 130, 131, 131, 180] }
    expect(timeInHrZones(s, [130, 145, 160, 175])?.map((zone) => zone.seconds)).toEqual([10, 10, 0, 0, 10])
    expect(timeInHrZones({ ...s, hr: [null, null, null, null, null] }, [130, 145, 160, 175])).toBeNull()
  })
  it('sorts the pace into the training zones and skips standing still', () => {
    // VDOT 40: easy is slower than about 5:45 /km.
    const easy = timeInPaceZones(run(600, 1000 / 400), 40)
    expect(easy?.[0]?.seconds).toBe(600)
    const sprint = timeInPaceZones(run(600, 1000 / 200), 40)
    expect(sprint?.[4]?.seconds).toBe(600)
    expect(timeInPaceZones(run(600, 0.2), 40)).toBeNull()
  })
})

describe('splits', () => {
  it('cuts at the exact kilometre and keeps a last piece of at least a tenth', () => {
    const list = splits(run(1000, 2.5))
    expect(list.map((split) => split.until)).toEqual([1000, 2000, 2500])
    expect(list[0]?.seconds).toBeCloseTo(400)
    expect(list[2]?.pace).toBeCloseTo(400)
    expect(list[1]?.hr).toBe(140)
    expect(splits(run(420, 2.5)).map((split) => split.until)).toEqual([1000])
    expect(splits(run(100, 2.5))).toEqual([])
  })
  it('shows the climb, and does not count a pause', () => {
    const up = splits(run(900, 2.5, 0.02))
    expect(up[0]?.climb).toBeGreaterThanOrEqual(19)
    const paused = run(800, 2.5)
    paused.t = paused.t.map((at) => (at > 100 ? at + 600 : at))
    expect(splits(paused)[0]?.seconds).toBeLessThan(410)
  })
})

describe('load against the usual one', () => {
  const session = (day: number, minutes: number): Session => ({ at: Date.UTC(2026, 5, day, 10), day: `2026-06-${String(day).padStart(2, '0')}`, sport: 'run', km: 5, minutes, rpe: 5, avgHr: null })
  it('compares with the six weeks before', () => {
    const before = [1, 3, 5, 7].map((day) => session(day, 30))
    const compare = (minutes: number) => loadCompared(session(10, minutes), [...before, session(10, minutes), session(12, 300)])
    expect([90, 45, 30, 15].map(compare)).toEqual(['much', 'more', 'usual', 'less'])
    expect(loadCompared(session(10, 30), before.slice(1))).toBeNull()
  })
})

describe('the weather back then', () => {
  const at = Date.UTC(2026, 11, 12, 15, 40)
  it('asks the archive for older days and never sends the exact place', () => {
    const recent = pastWeatherUrl(at, 52.123456, 5.987654, at + 86_400_000)
    expect(recent).toContain('https://api.open-meteo.com/v1/forecast?latitude=52.12&longitude=5.99&start_date=2026-12-12')
    expect(pastWeatherUrl(at, 52, 5, at + 200 * 86_400_000)).toContain('https://archive-api.open-meteo.com/')
  })
  it('reads the hour of the training', () => {
    const hour = (value: number) => Array.from({ length: 24 }, (_, i) => (i === 15 ? value : 0))
    const found = parsePastWeather({ hourly: { temperature_2m: hour(6.2), apparent_temperature: hour(2.8), wind_speed_10m: hour(13), precipitation: hour(0.4), weather_code: hour(61) } }, at)
    expect(found && weatherLine(found)).toBe('Regen, 6 graden, voelde als 3, wind 13 km/u, 0,4 mm regen.')
    expect(parsePastWeather({}, at)).toBeNull()
  })
})
