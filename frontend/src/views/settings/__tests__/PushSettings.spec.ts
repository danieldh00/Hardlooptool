import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { owner, stubFetch } from '@/__tests__/fake-api'
import { refreshSession, resetSessionForTests } from '@/session'

const KEY = 'AQID' // bytes 1, 2, 3
const unsubscribe = vi.fn(() => Promise.resolve(true))

async function mountWith(key: number[] | null) {
  const subscription = key === null ? null : { endpoint: 'https://push.example.test/1', options: { applicationServerKey: new Uint8Array(key).buffer }, toJSON: () => ({ endpoint: 'https://push.example.test/1' }), unsubscribe }
  vi.stubGlobal('PushManager', vi.fn())
  vi.stubGlobal('Notification', vi.fn())
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: () => Promise.resolve({ pushManager: { getSubscription: () => Promise.resolve(subscription) } }) } })
  const calls = stubFetch({
    'GET /api/me': [200, owner],
    'GET /api/push/config': [200, { publicKey: KEY, devices: 0, prefs: {} }],
    'POST /api/push/subscribe': [200, { ok: true, devices: 1 }],
    'POST /api/push/unsubscribe': [200, { ok: true, devices: 0 }],
  })
  await refreshSession()
  // Loaded here: the component looks at the browser's abilities when it is set up.
  const { default: PushSettings } = await import('../PushSettings.vue')
  const wrapper = mount(PushSettings)
  await flushPromises()
  return { wrapper, calls }
}

describe('PushSettings', () => {
  beforeEach(() => {
    resetSessionForTests()
    unsubscribe.mockClear()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(navigator, 'serviceWorker')
  })

  it('tells the server about a subscription it may not know', async () => {
    const { wrapper, calls } = await mountWith([1, 2, 3])
    expect(calls).toContain('POST /api/push/subscribe')
    expect(wrapper.text()).toContain('Meldingen staan aan')
    expect(wrapper.text()).toContain('1 toestel ontvangt')
  })

  it('drops a subscription made with an older key and shows that it is off', async () => {
    const { wrapper, calls } = await mountWith([9, 9, 9])
    expect(calls).toContain('POST /api/push/unsubscribe')
    expect(calls).not.toContain('POST /api/push/subscribe')
    expect(unsubscribe).toHaveBeenCalledOnce()
    expect(wrapper.text()).toContain('Meldingen staan uit')
  })
})
