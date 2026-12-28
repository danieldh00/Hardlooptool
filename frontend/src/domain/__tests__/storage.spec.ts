import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { storageFull, Store, storeVersion } from '../storage'
import type { Activity } from '../types'

const items = [{ type: 'step' as const, kind: 'run' as const, duration: 600 }]
const run = { name: 'Rondje', trainingId: null, startedAt: 1, elapsed: 600, planned: 600, completed: true }

beforeEach(() => {
  localStorage.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('version of a change', () => {
  it('is newer than the version it replaces, also when the clock of the phone runs behind', () => {
    const ahead = Date.now() + 3_600_000
    Store.trainings.applyServer([{ id: 'training-1', updatedAt: ahead, name: 'Van de server', items }])
    expect(Store.trainings.put({ id: 'training-1', name: 'Aangepast', items }).updatedAt).toBe(ahead + 1)
    Store.trainings.remove('training-1')
    expect(Store.trainings.dirty()[0]?.updatedAt).toBe(ahead + 2)
  })
})

describe('sync without news', () => {
  it('leaves every open screen as it is', () => {
    const activity = { id: 'strava-1', updatedAt: 1, name: 'Rondje', startedAt: 1, distance: 1, movingTime: 1, elapsedTime: 1 } satisfies Activity
    Store.activities.applyServer([activity])
    const version = storeVersion.value
    Store.activities.applyServer([{ ...activity }])
    Store.setLastSync(5)
    expect(storeVersion.value).toBe(version)
    expect(Store.lastSync()).toBe(5)
    Store.activities.applyServer([{ ...activity, name: 'Bosloop', updatedAt: 2 }])
    expect(storeVersion.value).toBe(version + 1)
  })
})

describe('full storage', () => {
  /** Like the browser: refuses a write that takes the total over the limit. */
  function limitStorage(limit: number): void {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called with the right `this` below
    const original = Storage.prototype.setItem
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      const others = Object.keys(this).filter((other) => other !== key).reduce((sum, other) => sum + (this.getItem(other)?.length ?? 0), 0)
      if (others + value.length > limit) throw new DOMException('full', 'QuotaExceededError')
      original.call(this, key, value)
    })
  }

  it('drops the copy of the Strava activities to keep a finished training', () => {
    Store.activities.applyServer([{ id: 'strava-1', updatedAt: 1, name: 'x'.repeat(900), startedAt: 1, distance: 1, movingTime: 1, elapsedTime: 1 } satisfies Activity])
    limitStorage(1000)
    Store.history.put(run)
    expect(Store.history.all()).toHaveLength(1)
    expect(Store.activities.all()).toHaveLength(0)
    expect(storageFull.value).toBe(false)
  })

  it('reports it when there is no room at all', () => {
    limitStorage(10)
    Store.history.put(run)
    expect(storageFull.value).toBe(true)
  })
})
