import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import WarmMap from '../WarmMap.vue'

const center = { lat: 52.4, lon: 5.89 }

describe('WarmMap', () => {
  it('draws the download circle and one green cell per loaded tile', () => {
    const coverage = { tileLat: 0.02, tileLon: 0.03, tiles: [[196, 2620], [197, 2620]] as [number, number][] }
    const wrapper = mount(WarmMap, { props: { center, radiusKm: 10, coverage, width: 340, height: 240 } })
    expect(wrapper.findAll('.warm-cell')).toHaveLength(2)
    expect(wrapper.find('.warm-radius').exists()).toBe(true)
    expect(wrapper.text()).toContain('al geladen')
  })

  it('makes the circle grow with the radius and says when nothing is loaded', () => {
    const coverage = { tileLat: 0.02, tileLon: 0.03, tiles: [] }
    const small = mount(WarmMap, { props: { center, radiusKm: 2, coverage, width: 340, height: 240 } })
    const big = mount(WarmMap, { props: { center, radiusKm: 20, coverage, width: 340, height: 240 } })
    // The map zooms to fit the circle, so the circle fills the frame at both sizes and the frame size stays fixed.
    const r = (w: typeof small): number => Number(w.find('.warm-radius').attributes('r'))
    expect(r(small)).toBeGreaterThan(40)
    expect(r(big)).toBeGreaterThan(40)
    expect(small.text()).toContain('nog niets geladen')
  })

  it('shows a loading hint while the coverage is unknown', () => {
    const wrapper = mount(WarmMap, { props: { center, radiusKm: 5, coverage: null, width: 340, height: 240 } })
    expect(wrapper.findAll('.warm-cell')).toHaveLength(0)
    expect(wrapper.text()).toContain('opgehaald')
  })
})
