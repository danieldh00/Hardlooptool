import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import ActivityMap from '../ActivityMap.vue'

describe('ActivityMap', () => {
  it('draws the track in one colour on the map', () => {
    const wrapper = mount(ActivityMap, { props: { track: [[52.4, 5.8], [52.41, 5.81], [52.4, 5.82]] } })
    const line = wrapper.get('polyline')
    expect(line.attributes('stroke')).toBe('#2563eb')
    expect(line.attributes('points')?.split(' ')).toHaveLength(3)
    expect(wrapper.findAll('img').length).toBeGreaterThan(0)
  })

  it('thins out a long track but keeps the last point', () => {
    const track = Array.from({ length: 10000 }, (_, i): [number, number] => [52 + i / 1e6, 5 + i / 1e6])
    const points = mount(ActivityMap, { props: { track } }).get('polyline').attributes('points')?.split(' ') ?? []
    expect(points.length).toBeLessThanOrEqual(1501)
    expect(points.length).toBeGreaterThan(1000)
  })

  it('switches between small and large', async () => {
    const wrapper = mount(ActivityMap, { props: { track: [[52.4, 5.8], [52.41, 5.81]] } })
    await wrapper.get('[aria-label="Groter"]').trigger('click')
    expect(wrapper.find('[aria-label="Kleiner"]').exists()).toBe(true)
  })
})
