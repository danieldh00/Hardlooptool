import { beforeEach, describe, expect, it } from 'vitest'

import { fakeApi } from '@/__tests__/fake-api'
import { Store } from '@/domain/storage'

import { pendingChanges, sync } from '../sync'

describe('sync', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('sends local changes and takes over the server state', async () => {
    const saved = Store.trainings.put({ name: 'Rondje', items: [{ type: 'step', kind: 'run', duration: 600 }] })
    expect(pendingChanges()).toBe(1)
    const client = fakeApi({
      'POST /api/sync': [200, { trainings: [{ ...saved, dirty: undefined }], history: [], profile: [], activities: [] }],
    })
    await sync(client)
    expect(pendingChanges()).toBe(0)
    expect(Store.trainings.get(saved.id)?.name).toBe('Rondje')
    expect(Store.lastSync()).toBeGreaterThan(0)
  })

  it('keeps local changes when the server cannot be reached', async () => {
    Store.trainings.put({ name: 'Offline', items: [{ type: 'step', kind: 'run', duration: 60 }] })
    await expect(sync(fakeApi({ 'POST /api/sync': [500, { message: 'kapot' }] }))).rejects.toThrow()
    expect(pendingChanges()).toBe(1)
  })

  it('shares one request between parallel calls', async () => {
    const calls: string[] = []
    const client = fakeApi({ 'POST /api/sync': [200, { trainings: [], history: [] }] })
    const original = client.request.bind(client)
    client.request = ((...args: Parameters<typeof original>) => {
      calls.push('x')
      return original(...args)
    }) as typeof client.request
    await Promise.all([sync(client), sync(client)])
    expect(calls).toHaveLength(1)
  })
})
