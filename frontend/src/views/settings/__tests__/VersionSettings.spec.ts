import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { owner, stubFetch, type Routes } from '@/__tests__/fake-api'
import { refreshSession, resetSessionForTests } from '@/session'

import VersionSettings from '../VersionSettings.vue'

const base = { commit: null, channel: 'stable', latest: { version: '1.3.0', url: 'https://example.test/r', publishedAt: null, checkedAt: 1 } }

async function mountWith(version: Record<string, unknown>, extra: Routes = {}) {
  const calls = stubFetch({ 'GET /api/me': [200, owner], 'GET /api/system/version': [200, version], ...extra })
  await refreshSession()
  const wrapper = mount(VersionSettings, { attachTo: document.body })
  await flushPromises()
  return { wrapper, calls }
}

describe('VersionSettings', () => {
  beforeEach(() => {
    resetSessionForTests()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('shows the running version and a newer release', async () => {
    const { wrapper } = await mountWith({ ...base, version: '1.2.0', updateAvailable: true, update: null })
    expect(wrapper.text()).toContain('1.2.0')
    expect(wrapper.text()).toContain('nieuwe versie beschikbaar')
    wrapper.unmount()
  })

  it('tells when the server did not pick up a request', async () => {
    const update = { status: 'pending', stalled: true, fromVersion: '1.2.0', message: null, requestedAt: 1_765_000_000_000, finishedAt: null }
    const { wrapper } = await mountWith({ ...base, version: '1.2.0', updateAvailable: true, update })
    expect(wrapper.text()).toContain('nog niet opgepakt')
    wrapper.unmount()
  })

  it('shows the outcome of a failed update', async () => {
    const update = { status: 'failed', stalled: false, fromVersion: '1.2.0', message: 'update mislukt, vorige versie draait weer', requestedAt: 1_765_000_000_000, finishedAt: 1_765_000_100_000 }
    const { wrapper } = await mountWith({ ...base, version: '1.2.0', updateAvailable: true, update })
    expect(wrapper.text()).toContain('Mislukt')
    expect(wrapper.text()).toContain('vorige versie draait weer')
    wrapper.unmount()
  })
})
