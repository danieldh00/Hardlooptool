import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'

import LineChart from '../LineChart.vue'

const format = (value: number): string => `${value}!`

describe('LineChart', () => {
  it('shows a hint with fewer than two data points', () => {
    const wrapper = mount(LineChart, { props: { points: [{ month: '2026-12', value: 5 }], format, label: 'x' } })
    expect(wrapper.text()).toContain('Nog te weinig maanden')
    expect(wrapper.find('svg').exists()).toBe(false)
  })

  it('draws a line, dots and month labels, skipping empty months', () => {
    const points = [
      { month: '2026-10', value: 300 },
      { month: '2026-11', value: null },
      { month: '2026-12', value: 280 },
    ]
    const wrapper = mount(LineChart, { props: { points, format, label: 'Tempo', invert: true } })
    expect(wrapper.find('svg').attributes('aria-label')).toBe('Tempo')
    expect(wrapper.findAll('circle')).toHaveLength(2)
    expect(wrapper.text()).toContain('okt')
    expect(wrapper.text()).toContain('dec')
    expect(wrapper.text()).toContain('280!')
    expect(wrapper.find('path').attributes('d')).toMatch(/^M.*L/)
  })

  it('handles a flat series and the non-inverted axis', () => {
    const points = [
      { month: '2026-11', value: 10 },
      { month: '2026-12', value: 10 },
    ]
    const wrapper = mount(LineChart, { props: { points, format, label: 'Vlak' } })
    expect(wrapper.findAll('circle')).toHaveLength(2)
  })
})
