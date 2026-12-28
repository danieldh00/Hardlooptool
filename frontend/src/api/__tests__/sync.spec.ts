import { beforeEach, describe, expect, it } from 'vitest'

import { fakeApi } from '@/__tests__/fake-api'
import { Store } from '@/domain/storage'

import { createApiClient } from '../http'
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

  /** A server that refuses a batch with a run longer than a day, like the real one. */
  function strictServer(bodies: { history: { id: string; elapsed: number }[] }[]) {
    return createApiClient({
      readCookies: () => 'XSRF-TOKEN=test',
      fetcher: (_input, init) => {
        const body = JSON.parse(init?.body as string) as (typeof bodies)[number]
        bodies.push(body)
        const bad = body.history.some((run) => run.elapsed > 86_400)
        const accepted = bodies.flatMap((sent) => (sent.history.some((run) => run.elapsed > 86_400) ? [] : sent.history))
        return Promise.resolve(
          bad
            ? new Response(JSON.stringify({ error: 'invalid_request', message: 'Ongeldige duur' }), { status: 400 })
            : new Response(JSON.stringify({ trainings: [], history: accepted }), { status: 200 }),
        )
      },
    })
  }
  const run = (name: string, elapsed: number) => Store.history.put({ name, elapsed, planned: elapsed, trainingId: null, startedAt: 1, completed: true })

  it('sends the other changes when the server refuses one record, and reports it once', async () => {
    const good = [run('A', 600), run('B', 700)]
    const bad = run('Te lang', 90_000)
    const last = run('C', 800)
    const bodies: Parameters<typeof strictServer>[0] = []
    const client = strictServer(bodies)
    expect(await sync(client)).toEqual([{ name: 'Te lang', reason: 'Ongeldige duur' }])
    expect(Store.history.dirty().map((record) => record.id)).toEqual([bad.id])
    expect([...good, last].every((record) => Store.history.get(record.id)?.dirty === false)).toBe(true)

    const before = bodies.length
    expect(await sync(client)).toEqual([])
    expect(bodies).toHaveLength(before + 1)

    Store.history.put({ ...bad, elapsed: 3600 })
    await sync(client)
    expect(pendingChanges()).toBe(0)
  })

  it('also sends what changed while the request was on its way', async () => {
    const bodies: Parameters<typeof strictServer>[0] = []
    const client = strictServer(bodies)
    const first = sync(client)
    run('Net klaar', 600)
    await first
    expect(bodies).toHaveLength(2)
    expect(pendingChanges()).toBe(0)
  })

  type Stored = Record<string, { id: string; updatedAt: number; name?: string }>
  /** A server that keeps the newest version of every training. `during` runs while the request is on its way. */
  function keepingServer(rows: Stored, during: () => void = () => undefined) {
    return createApiClient({
      readCookies: () => 'XSRF-TOKEN=test',
      fetcher: (_input, init) => {
        const body = JSON.parse(init?.body as string) as { trainings: Stored[string][] }
        for (const record of body.trainings) if ((rows[record.id]?.updatedAt ?? 0) < record.updatedAt) rows[record.id] = record
        const answer = JSON.stringify({ trainings: Object.values(rows), history: [] })
        during()
        return Promise.resolve(new Response(answer, { status: 200 }))
      },
    })
  }
  const items = [{ type: 'step' as const, kind: 'run' as const, duration: 600 }]

  it('keeps a second change of the same training while the first is on its way', async () => {
    const { id } = Store.trainings.put({ name: 'Eerste', items })
    const rows: Stored = {}
    let changed = false
    await sync(
      keepingServer(rows, () => {
        if (!changed) Store.trainings.put({ id, name: 'Tweede', items })
        changed = true
      }),
    )
    expect(Store.trainings.get(id)?.name).toBe('Tweede')
    expect(rows[id]?.name).toBe('Tweede')
    expect(pendingChanges()).toBe(0)
  })

  it('gives the server back what it lost when it returned to a backup', async () => {
    const rows: Stored = {}
    const client = keepingServer(rows)
    const edited = Store.trainings.put({ name: 'Oud', items })
    const removed = Store.trainings.put({ name: 'Weg', items })
    await sync(client)
    const backup = structuredClone(rows)

    Store.trainings.put({ id: edited.id, name: 'Nieuw', items })
    Store.trainings.remove(removed.id)
    const added = Store.trainings.put({ name: 'Erbij', items })
    await sync(client)
    for (const id of Object.keys(rows)) Reflect.deleteProperty(rows, id)
    Object.assign(rows, backup)

    await sync(client)
    expect(rows).toMatchObject({ [edited.id]: { name: 'Nieuw' }, [removed.id]: { deleted: true }, [added.id]: { name: 'Erbij' } })
    expect(Store.trainings.all().map((training) => training.name).sort()).toEqual(['Erbij', 'Nieuw'])
    expect(pendingChanges()).toBe(0)
  })
})
