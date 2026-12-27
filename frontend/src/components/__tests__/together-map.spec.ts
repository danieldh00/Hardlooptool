import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { stubFetch } from '@/__tests__/fake-api'
import type { Run } from '@/domain/types'

import TogetherLink from '../TogetherLink.vue'
import TogetherMap from '../TogetherMap.vue'
import TogetherStimulus from '../TogetherStimulus.vue'

const ZERO = Date.UTC(2026, 11, 28, 18)
const person = (name: string, where: (t: number) => number, seconds = 300) => {
  const t = Array.from({ length: seconds / 5 + 1 }, (_, index) => index * 5)
  return { name, startedAt: ZERO, streams: { t, d: t, ll: t.map((second): [number, number] => [52.4 + where(second) / 111_195, 5.8]) } }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('TogetherMap', () => {
  const map = (at: number, other = person('Partner', (t) => (t >= 100 && t <= 150 ? 60 : 0))) =>
    mount(TogetherMap, { props: { people: [person('Jij', () => 0), other], zero: ZERO, end: 300, at } })

  it('shows both by name, how far they are apart now, and jumps to the furthest moment', async () => {
    const view = map(0)
    expect(view.findAll('.route-runner text').map((name) => name.text())).toEqual(['Jij', 'Partner'])
    expect(view.find('.apart-now').text()).toContain('Bij elkaar')
    expect(view.text()).toContain('82% van de tijd')
    await view.findAll('button').find((button) => button.text() === 'op 1:40')?.trigger('click')
    expect(view.emitted('update:at')).toEqual([[100]])
    expect(map(120).find('.apart-now').text()).toContain('60 m uit elkaar')
  })
  it('leaves out who was not training at that moment, and the furthest when they stayed together', () => {
    const view = map(250, person('Partner', () => 0, 150))
    expect(view.findAll('.route-runner')).toHaveLength(1)
    expect(view.find('.apart-now').text()).toContain('Afstand onbekend')
    expect(view.text()).not.toContain('Het verst')
  })
})

describe('TogetherLink', () => {
  const workout = { id: 'w1', own: false, person: 'Partner', sport: 'run', startedAt: ZERO, seconds: 1800, distance: 4200, avgHr: 156, maxHr: 178 }
  const run = (startedAt: number): Run => ({ id: 'r', name: 'Loop', startedAt, elapsed: 1800 })
  const link = async (startedAt: number, status = 200) => {
    stubFetch({ 'GET /api/people/workouts': [status, status === 200 ? { workouts: [workout] } : {}] })
    const view = mount(TogetherLink, { props: { run: run(startedAt) }, global: { stubs: { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } } } })
    await flushPromises()
    return view.find('a')
  }
  it('is only there when someone trained along, and stays away when fetching fails', async () => {
    expect((await link(ZERO)).attributes('href')).toBe('/samen/w1')
    expect((await link(ZERO - 86_400_000)).exists()).toBe(false)
    expect((await link(ZERO, 500)).exists()).toBe(false)
  })
})

describe('TogetherStimulus', () => {
  it('advises who had too little, and says what is missing without a judgement', () => {
    const people = [
      { name: 'Jij', heartMax: 190, stimulus: { level: 'light' as const, easy: 1200, moderate: 600, vigorous: 0 }, missing: '' },
      { name: 'Partner', heartMax: null, stimulus: null, missing: 'Nog geen geboortejaar.' },
    ]
    const view = mount(TogetherStimulus, { props: { people, duo: false } })
    expect(view.find('h2').text()).toBe('Jij kreeg een lichte prikkel')
    expect(view.text()).toContain('ga iets langer of iets sneller')
    expect(view.text()).toContain('Nog geen geboortejaar.')
    expect(mount(TogetherStimulus, { props: { people: people.slice(1), duo: true } }).find('h2').text()).toBe('Prikkel nog niet te bepalen')
  })
})
