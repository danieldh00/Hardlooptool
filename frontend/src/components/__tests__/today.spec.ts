import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import { fakeApi, owner, stubFetch } from '@/__tests__/fake-api'
import { athleteSex, athleteStature, athleteUnknown, estimatedMaxHr, heightUnknown } from '@/composables/useAthlete'
import { isoDay } from '@/domain/app-data'
import { Store } from '@/domain/storage'
import { forgetUser, refreshSession } from '@/session'
import SceneStage from '@/studio/SceneStage.vue'
import AthleteSettings from '@/views/settings/AthleteSettings.vue'

import AthleteChoice from '../AthleteChoice.vue'
import HeightPrompt from '../HeightPrompt.vue'
import TodayStage from '../TodayStage.vue'

const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { template: '<div />' } }, { path: '/run/:id', component: { template: '<div />' } }] })

/** Canvas context that accepts every call and remembers numbers that a browser would refuse. */
function fakeContext(bad: string[]): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => undefined }
  const memory: Record<string, unknown> = {}
  return new Proxy(memory, {
    get: (own, name: string) =>
      own[name] ??
      ((...args: unknown[]) => {
        if (args.some((arg) => typeof arg === 'number' && !Number.isFinite(arg))) bad.push(name)
        return name.startsWith('create') ? gradient : name === 'measureText' ? { width: 10 } : undefined
      }),
    set: (own, name: string, value: unknown) => {
      own[name] = value
      return true
    },
  }) as unknown as CanvasRenderingContext2D
}

let frames: FrameRequestCallback[] = []
let clock = 0
let bad: string[] = []
let wrapper: VueWrapper | undefined

/** Runs animation frames, 20 ms apart. */
function play(count: number): void {
  for (let i = 0; i < count; i++) {
    clock += 20
    for (const frame of frames.splice(0)) frame(clock)
  }
}

beforeEach(() => {
  localStorage.clear()
  frames = []
  bad = []
  clock = performance.now() + 1000
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame))
  vi.stubGlobal('cancelAnimationFrame', () => {
    frames = []
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => fakeContext(bad))
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(390)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(780)
})

afterEach(() => {
  wrapper?.unmount()
  forgetUser()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('AthleteChoice', () => {
  it('stores the choice with the account and stops asking', async () => {
    await refreshSession(fakeApi({ 'GET /api/me': [200, { ...owner, athlete: null }] }))
    const calls = stubFetch({ 'PUT /api/me/athlete': [200, { athlete: 'female' }] })
    expect(athleteUnknown.value).toBe(true)
    wrapper = mount(AthleteChoice)
    play(3)
    await wrapper.findAll('button')[1]?.trigger('click')
    await flushPromises()
    expect(calls).toContain('PUT /api/me/athlete')
    expect(athleteUnknown.value).toBe(false)
    expect(athleteSex.value).toBe('f')
    expect(wrapper.emitted('done')).toHaveLength(1)
    expect(bad).toEqual([])
  })

  it('shows the error and keeps asking when saving fails', async () => {
    await refreshSession(fakeApi({ 'GET /api/me': [200, { ...owner, athlete: null }] }))
    stubFetch({ 'PUT /api/me/athlete': [500, { message: 'Server Error' }] })
    wrapper = mount(AthleteChoice)
    await wrapper.findAll('button')[0]?.trigger('click')
    await flushPromises()
    expect(wrapper.text()).not.toContain('Eén keer kiezen')
    expect(athleteUnknown.value).toBe(true)
  })
})

describe('height', () => {
  const nobody = { heightCm: null, inseamCm: null, birthYear: null, weightKg: null }
  const signIn = (details: object): Promise<unknown> => refreshSession(fakeApi({ 'GET /api/me': [200, { ...owner, athlete: 'male', ...details }] }))

  it('is asked once, stored with the account and drawn next to the rod', async () => {
    await signIn(nobody)
    const calls = stubFetch({ 'PUT /api/me/physique': [200, {}] })
    expect(heightUnknown.value).toBe(true)
    wrapper = mount(HeightPrompt)
    play(3)
    const canvas = wrapper.find('.height-wall canvas').element as HTMLCanvasElement
    canvas.setPointerCapture = () => undefined
    // 780 px high and 2.42 m in view: 30 px up is 10 cm.
    for (const [name, y] of [['pointerdown', 400], ['pointermove', 370], ['pointerup', 370], ['pointermove', 100]] as const) canvas.dispatchEvent(new MouseEvent(name, { clientY: y }))
    await flushPromises()
    expect(wrapper.find('.height-wall strong').text()).toBe('1,91')
    await wrapper.find('.btn.primary').trigger('click')
    await flushPromises()
    expect(calls).toContain('PUT /api/me/physique')
    expect(heightUnknown.value).toBe(false)
    expect(athleteStature.value).toEqual({ tall: 1.91, inseam: null })
    expect(bad).toEqual([])
  })

  it('can be put off', async () => {
    await signIn(nobody)
    wrapper = mount(HeightPrompt)
    await wrapper.findAll('.actions button')[1]?.trigger('click')
    expect(Store.settings().heightAsked).toBe(true)
  })

  it('is not asked of a backend without the field', async () => {
    await signIn({})
    expect(heightUnknown.value).toBe(false)
  })

  it('is changed in the settings, with inseam and year of birth', async () => {
    await signIn({ ...nobody, heightCm: 184 })
    stubFetch({ 'PUT /api/me/physique': [200, {}] })
    wrapper = mount(AthleteSettings)
    await wrapper.find('input[name=inseam]').setValue('88')
    await wrapper.find('input[name=birthYear]').setValue('1986')
    await wrapper.find('form').trigger('submit')
    await flushPromises()
    expect(athleteStature.value).toEqual({ tall: 1.84, inseam: 0.88 })
    expect(estimatedMaxHr(2026)).toBe(180)
  })
})

describe('TodayStage', () => {
  const start = (): string | undefined => wrapper?.find('.today-go').attributes('href')

  it('offers a training, another one, and one that fits the chosen sport', async () => {
    wrapper = mount(TodayStage, { global: { plugins: [router] } })
    const first = start()
    expect(first).toMatch(/^\/run\/preset/)
    await wrapper.find('.today-plan p button').trigger('click')
    expect(start()).not.toBe(first)
    await wrapper.find('.sport-pick button[aria-pressed="false"]').trigger('click')
    expect(wrapper.find('.scene-title').attributes('aria-label')).not.toBe('Hardlopen')
  })

  it('opens with the planned training of today in its own sport', () => {
    Store.trainings.put({ id: 'kracht', name: 'Krachtrondje', sport: 'strength', items: [{ type: 'step', kind: 'fast', duration: 60 }], plannedDates: [isoDay()] } as never)
    wrapper = mount(TodayStage, { global: { plugins: [router] } })
    expect(wrapper.find('.today-label').text()).toBe('Vandaag')
    expect(wrapper.find('h2').text()).toBe('Krachtrondje')
    expect(start()).toBe('/run/kracht')
  })

  it('goes back to the training that is still running', () => {
    vi.spyOn(Store, 'activeRun').mockReturnValue({ name: 'Interval', finished: false } as never)
    wrapper = mount(TodayStage, { global: { plugins: [router] } })
    expect(wrapper.find('.today-go').text()).toBe('Verder met Interval')
    expect(start()).toBe('/run/active')
  })
})

describe('SceneStage', () => {
  it.each(['run', 'ride', 'swim', 'walk', 'hike', 'strength', 'mobility'] as const)('draws %s with valid coordinates, in every state', async (sport) => {
    wrapper = mount(SceneStage, { props: { sport, title: 'Test', effort: 0.9 } })
    play(12)
    await wrapper.setProps({ walking: true, progress: 0.5 })
    play(6)
    await wrapper.setProps({ paused: true, cheering: true, live: true, title: '1:00' })
    play(12)
    expect(bad).toEqual([])
    expect(frames).toHaveLength(1)
  })
})
