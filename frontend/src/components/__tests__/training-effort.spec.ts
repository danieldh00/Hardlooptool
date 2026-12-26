import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { toast } from '@/composables/useAppState'
import type { Streams } from '@/domain/analysis'
import { profile, saveProfile } from '@/domain/app-data'
import { sportFromProvider } from '@/domain/sport'
import { Store } from '@/domain/storage'
import type { Activity, Run } from '@/domain/types'

import HeartZones from '../HeartZones.vue'
import KmSplits from '../KmSplits.vue'
import TrainingEffort from '../TrainingEffort.vue'
import ZoneTimes from '../ZoneTimes.vue'

const page = { template: '<div />' }
const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: page }, { path: '/coach', component: page }] })
const fetched = vi.fn()

beforeEach(() => {
  localStorage.clear()
  document.body.innerHTML = ''
  fetched.mockReset().mockImplementation(() => Promise.resolve(new Response('{}', { status: 404 })))
  vi.stubGlobal('fetch', fetched)
})

/** Forty minutes at a steady speed, slowly uphill. */
function streams(speed = 2.8, over: Partial<Streams> = {}): Streams {
  const t = Array.from({ length: 2401 }, (_, i) => i)
  return { t, d: t.map((s) => s * speed), hr: t.map((s) => 125 + Math.floor(s / 40)), alt: t.map((s) => 30 + s * speed * 0.03), ll: null, ...over }
}
const START = Date.now() - 86_400_000
function training(id: string, sport: string, over: Partial<Activity> = {}): Run {
  const activity = { id, updatedAt: 1, name: 'Training', sport, source: 'strava', startedAt: START, distance: 6720, movingTime: 2400, elapsedTime: 2400, avgHr: 150, ...over } as Activity
  Store.activities.applyServer([activity])
  return { id, name: 'Training', sport: sportFromProvider(sport), startedAt: START, elapsed: 2400, activity }
}
const titles = (wrapper: VueWrapper): string[] => wrapper.findAll('h2, h3').map((title) => title.text())
const open = (run: Run, data: Streams | null): VueWrapper => mount(TrainingEffort, { props: { run, streams: data }, global: { plugins: [router] } })

describe('TrainingEffort', () => {
  it('shows load, heart rate, pace and kilometres of a run', () => {
    saveProfile({ maxHr: 190, restHr: 50, raceDistance: 5000, raceTime: 1500 })
    const wrapper = open(training('a', 'Run'), streams())
    expect(wrapper.text()).toMatch(/Belasting \d+/)
    expect(titles(wrapper)).toEqual(['Tijd per hartslagzone', 'Tijd per tempozone', 'Per kilometer'])
    expect(wrapper.text()).toContain('Op vlak terrein was dit')
    expect(wrapper.findAll('.km-splits tbody tr')).toHaveLength(7)
    expect(fetched).not.toHaveBeenCalled()
  })

  it('shows a ride per five kilometres with a speed, and no running pace', () => {
    saveProfile({ maxHr: 190, restHr: 50, raceDistance: 5000, raceTime: 1500 })
    const wrapper = open(training('b', 'Ride', { distance: 19_200 }), streams(8))
    expect(titles(wrapper)).toEqual(['Tijd per hartslagzone', 'Per 5 kilometer'])
    expect(wrapper.find('.km-splits').text()).toContain('Snelheid')
    expect(wrapper.text()).not.toContain('Op vlak terrein')
  })

  it('asks for the maximum heart rate when no zones can be made', () => {
    const wrapper = open(training('c', 'Run'), streams())
    expect(wrapper.text()).toMatch(/Vul bij\s+Coach\s+je maximale hartslag in/)
    expect(titles(wrapper)).not.toContain('Tijd per hartslagzone')
  })

  it('shows only the load without samples, and nothing for an unknown training', () => {
    const wrapper = open(training('d', 'Swim'), null)
    expect(wrapper.text()).toContain('Belasting')
    expect(titles(wrapper)).toEqual([])
    const unknown = { id: 'x', name: 'x', startedAt: 5, elapsed: 60, activity: null } as unknown as Run
    expect(open(unknown, null).text()).toBe('')
  })

  it('adds the weather of the place, and does without when the service is away', async () => {
    const hours = (value: number): number[] => Array.from({ length: 24 }, () => value)
    fetched.mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ hourly: { temperature_2m: hours(6), apparent_temperature: hours(3), wind_speed_10m: hours(14), precipitation: hours(0), weather_code: hours(3) } }))))
    const place = { ll: Array.from({ length: 2401 }, (): [number, number] => [52.4, 5.8]) }
    const wrapper = open(training('e', 'Run'), streams(2.8, place))
    await flushPromises()
    expect(wrapper.text()).toContain('6 graden, voelde als 3, wind 14 km/u.')
    fetched.mockImplementation(() => Promise.reject(new TypeError('offline')))
    const away = open(training('f', 'Run'), streams(2.8, place))
    await flushPromises()
    expect(away.text()).not.toContain('graden')
    expect(away.text()).toContain('Belasting')
  })
})

describe('ZoneTimes', () => {
  const zones = [{ label: 'Rustig', low: null, high: 140, seconds: 600 }, { label: 'Tempo', low: 140, high: 160, seconds: 200 }, { label: 'Snel', low: 160, high: null, seconds: 0 }]
  it('names the open sides, the other way round for a pace', () => {
    const heart = mount(ZoneTimes, { props: { zones, format: String, unit: 'bpm', tone: 'heart' } }).findAll('li').map((li) => li.text())
    expect(heart[0]).toContain('tot 140 bpm')
    expect(heart[0]).toContain('75%')
    expect(heart[1]).toContain('140 tot 160 bpm')
    expect(heart[2]).toContain('vanaf 160 bpm')
    const pace = mount(ZoneTimes, { props: { zones, format: String, unit: '/km', tone: 'pace' } })
    expect(pace.text()).toContain('langzamer dan 140 /km')
    expect(pace.text()).toContain('sneller dan 160 /km')
  })
  it('stays at zero without any time', () => {
    expect(mount(ZoneTimes, { props: { zones: zones.map((zone) => ({ ...zone, seconds: 0 })), format: String, unit: 'bpm', tone: 'heart' } }).text()).toContain('0%')
  })
})

describe('KmSplits', () => {
  const split = (until: number, over = {}) => ({ until, seconds: 300, pace: 300, flatPace: 300, hr: null, climb: 0, ...over })
  const show = (list: ReturnType<typeof split>[]) => mount(KmSplits, { props: { splits: list as InstanceType<typeof KmSplits>['$props']['splits'], paceText: (pace: number) => `${String(pace)} /km`, speedLabel: 'Tempo' } })
  it('leaves out the columns that have nothing to tell', () => {
    expect(show([split(1000), split(2000)]).findAll('th').map((th) => th.text())).toEqual(['Km', 'Tempo'])
  })
  it('shows hills and heart rate, and a last part of a kilometre', () => {
    const table = show([split(1000, { flatPace: 280, hr: 150, climb: 12 }), split(1500, { climb: -4 })])
    expect(table.findAll('th').map((th) => th.text())).toEqual(['Km', 'Tempo', 'Vlak', 'Hoogte', 'Hartslag'])
    expect(table.findAll('tbody tr')[0]?.text()).toContain('150')
    expect(table.findAll('tbody tr')[1]?.find('td').text()).toBe('1,5')
  })
})

describe('HeartZones', () => {
  const fill = async (wrapper: VueWrapper, values: number[]): Promise<void> => {
    const inputs = wrapper.findAll('input')
    for (const [i, value] of values.entries()) await inputs[i]?.setValue(String(value))
    await wrapper.find('form').trigger('submit')
  }
  it('stores own zones, refuses a wrong order and goes back to calculated', async () => {
    saveProfile({ maxHr: 190, restHr: 50 })
    const wrapper = mount(HeartZones, { global: { stubs: { teleport: true } } })
    expect(wrapper.text()).toContain('Berekend uit')
    expect(wrapper.find('.hr-zones').text()).toContain('vanaf 177')
    await wrapper.find('section > button').trigger('click')
    await fill(wrapper, [150, 140, 170, 180])
    expect(toast.text.value).toContain('hoger eindigen')
    expect(profile().hrZones ?? null).toBeNull()
    await fill(wrapper, [130, 145, 160, 175])
    expect(profile().hrZones).toEqual([130, 145, 160, 175])
    expect(wrapper.text()).toContain('Zelf ingesteld.')
    expect(wrapper.find('.hr-zones').text()).toContain('131–145')
    await wrapper.find('section > button').trigger('click')
    await wrapper.findAll('button').find((button) => button.text() === 'Weer berekenen')?.trigger('click')
    expect(profile().hrZones ?? null).toBeNull()
  })
  it('starts empty without a maximum heart rate', async () => {
    const wrapper = mount(HeartZones, { global: { stubs: { teleport: true } } })
    expect(wrapper.find('.hr-zones').exists()).toBe(false)
    expect(wrapper.text()).toContain('Vul bij je niveau')
    await wrapper.find('section > button').trigger('click')
    expect(wrapper.findAll('input').map((input) => input.element.value)).toEqual(['', '', '', ''])
  })
})
