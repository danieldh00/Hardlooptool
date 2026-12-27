import { describe, expect, it } from 'vitest'

import { workoutGpx } from '../gpx'

const START = Date.UTC(2026, 11, 28, 18)

describe('workoutGpx', () => {
  it('writes place, time, height and heart rate per point', () => {
    const gpx = workoutGpx({ t: [0, 5], d: [0, 15], hr: [120, null], alt: [12.34, null], ll: [[52.4, 5.8], [52.4001, 5.8]] }, START, 'Rondje <bos>') ?? ''
    const file = new DOMParser().parseFromString(gpx, 'application/xml')
    expect(file.querySelector('parsererror')).toBeNull()
    expect(file.querySelector('name')?.textContent).toBe('Rondje <bos>')
    const points = [...file.querySelectorAll('trkpt')]
    expect(points[0]?.textContent).toBe('12.32026-12-28T18:00:00.000Z120')
    expect(points[1]?.textContent).toBe('2026-12-28T18:00:05.000Z')
    expect(points[1]?.getAttribute('lat')).toBe('52.400100')
  })
  it('gives nothing without a route', () => {
    expect(workoutGpx({ t: [0], d: [0], hr: [100] }, START, 'x')).toBeNull()
  })
})
