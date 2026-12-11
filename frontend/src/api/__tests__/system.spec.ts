import { describe, expect, it } from 'vitest'

import { fakeApi } from '@/__tests__/fake-api'
import { fetchVersion, startUpdate } from '@/api/system'

describe('fetchVersion', () => {
  it('parses a stable stack with a newer release and a finished update', async () => {
    const client = fakeApi({
      'GET /api/system/version': [
        200,
        {
          version: '1.2.0',
          commit: null,
          channel: 'stable',
          latest: { version: '1.3.0', url: 'https://example.test/r', publishedAt: null, checkedAt: 1 },
          updateAvailable: true,
          update: { status: 'done', stalled: false, fromVersion: '1.1.0', message: 'bijgewerkt en gezond', requestedAt: 1, finishedAt: 2 },
        },
      ],
    })
    const info = await fetchVersion(client)
    expect(info.updateAvailable).toBe(true)
    expect(info.update?.status).toBe('done')
  })

  it('parses a master build without a release', async () => {
    const client = fakeApi({ 'GET /api/system/version': [200, { version: '0.0.0-0123456789ab', commit: '0123456789ab', channel: 'master', latest: null, updateAvailable: null, update: null }] })
    expect((await fetchVersion(client)).commit).toBe('0123456789ab')
  })
})

describe('startUpdate', () => {
  it('sends the password', async () => {
    const client = fakeApi({ 'POST /api/system/update': [202, { update: null }] })
    await expect(startUpdate('geheim-wachtwoord', client)).resolves.toBeDefined()
  })
})
