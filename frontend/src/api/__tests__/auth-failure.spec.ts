import { describe, expect, it, vi } from 'vitest'

import { routeFetcher, type Routes } from '@/__tests__/fake-api'

import { ApiError } from '../errors'
import { createApiClient, type AuthFailure } from '../http'

function clientWith(routes: Routes) {
  const client = createApiClient({ readCookies: () => 'XSRF-TOKEN=test', fetcher: routeFetcher(routes) })
  const handler = vi.fn<(reason: AuthFailure) => void>()
  client.setAuthFailureHandler(handler)
  return { client, handler }
}

describe('auth failure handler', () => {
  it('reports an expired session on a 401 from a normal route, and still throws', async () => {
    const { client, handler } = clientWith({ 'GET /api/projects': [401, { message: 'Unauthenticated.' }] })
    await expect(client.request('/api/projects')).rejects.toBeInstanceOf(ApiError)
    expect(handler).toHaveBeenCalledWith('unauthenticated')
  })

  it('ignores a 401 where it is an expected answer (session check, login, logout)', async () => {
    const { client, handler } = clientWith({
      'GET /api/me': [401, {}],
      'POST /api/auth/login': [401, {}],
      'POST /api/auth/logout': [401, {}],
    })
    await expect(client.request('/api/me')).rejects.toThrow()
    for (const path of ['/api/auth/login', '/api/auth/logout']) {
      await expect(client.request(path, { method: 'POST' })).rejects.toThrow()
    }
    expect(handler).not.toHaveBeenCalled()
  })

  it('recognises an expected 401 regardless of query string, trailing slash or dot segments', async () => {
    const { client, handler } = clientWith({
      'GET /api/me?fresh=1': [401, {}],
      'GET /api/me/': [401, {}],
      'POST /api/auth/./login': [401, {}],
    })
    await expect(client.request('/api/me?fresh=1')).rejects.toThrow()
    await expect(client.request('/api/me/')).rejects.toThrow()
    await expect(client.request('/api/auth/./login', { method: 'POST' })).rejects.toThrow()
    expect(handler).not.toHaveBeenCalled()
  })

  it('reports an expired session on the account routes under /api/auth/user', async () => {
    const { client, handler } = clientWith({ 'GET /api/auth/user/confirmed-password-status': [401, {}] })
    await expect(client.request('/api/auth/user/confirmed-password-status')).rejects.toThrow()
    expect(handler).toHaveBeenCalledWith('unauthenticated')
  })

  it('works without a handler', async () => {
    const client = createApiClient({ readCookies: () => '', fetcher: routeFetcher({ 'GET /api/x': [401, {}] }) })
    await expect(client.request('/api/x')).rejects.toThrow()
  })
})
