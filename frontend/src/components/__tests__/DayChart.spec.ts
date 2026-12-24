import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import DayChart from '../DayChart.vue'

const points = (values: (number | null)[]) => values.map((value, index) => ({ day: `2026-12-${String(index + 1).padStart(2, '0')}`, value }))

describe('DayChart', () => {
  it('asks for more data when fewer than two days have a value', () => {
    const wrapper = mount(DayChart, { props: { lines: [{ label: 'a', points: points([null, 5, null]) }], label: 'test' } })
    expect(wrapper.text()).toContain('te weinig dagen')
    expect(wrapper.find('svg').exists()).toBe(false)
  })

  it('draws a line per series, breaks the line at gaps and shows the band', () => {
    const wrapper = mount(DayChart, {
      props: {
        lines: [{ label: 'a', points: points([50, 52, null, 49, 48]) }, { label: 'b', points: points([40, 41, 42, 43, 44]), tone: 'alt' }],
        label: 'test',
        unit: ' u',
        band: { low: 45, high: 55 },
      },
    })
    const paths = wrapper.findAll('path.line')
    expect(paths).toHaveLength(2)
    expect(paths[0]?.attributes('d')?.match(/M/g)).toHaveLength(2)
    expect(paths[1]?.classes()).toContain('alt')
    expect(wrapper.find('rect.band').exists()).toBe(true)
    expect(wrapper.text()).toContain('52 u')
    expect(wrapper.text()).toContain('12/01')
  })

  it('copes with a flat series', () => {
    const wrapper = mount(DayChart, { props: { lines: [{ label: 'a', points: points([5, 5, 5]) }], label: 'flat' } })
    expect(wrapper.find('path.line').exists()).toBe(true)
  })
})
