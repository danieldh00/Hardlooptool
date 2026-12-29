import { beforeEach, describe, expect, it, vi } from 'vitest'

import { owner, stubFetch } from '@/__tests__/fake-api'
import { Store } from '@/domain/storage'
import { refreshSession, resetSessionForTests } from '@/session'

import router from '../index'

const training = { id: 'training-1', updatedAt: 1, name: 'Duurloop', items: [{ type: 'step', kind: 'run', duration: 600 }] }

describe('a link to a training this device does not have', () => {
  beforeEach(async () => {
    localStorage.clear()
    resetSessionForTests()
    vi.stubGlobal('scrollTo', vi.fn())
    stubFetch({ 'GET /api/me': [200, owner] })
    await refreshSession()
  })

  it.each(['run', 'edit'])('gets it before the screen %s opens', async (screen) => {
    const calls = stubFetch({ 'GET /api/me': [200, owner], 'POST /api/sync': [200, { trainings: [training], history: [] }] })
    await router.push(`/${screen}/training-1`)
    expect(Store.trainings.get('training-1')?.name).toBe('Duurloop')
    expect(calls).toContain('POST /api/sync')
    await router.push('/settings')
  })

  it('does not wait for a training that is here, an example or a new one', async () => {
    Store.trainings.applyServer([training as never])
    const calls = stubFetch({ 'GET /api/me': [200, owner] })
    for (const path of ['/edit/training-1', '/edit/new', '/edit', '/run/preset:c25k-w1-t1', '/run/active']) await router.push(path)
    expect(calls).not.toContain('POST /api/sync')
  })
})
