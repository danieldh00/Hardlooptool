import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RouteLocationNormalizedLoaded } from 'vue-router'

import { owner } from '@/__tests__/fake-api'
import { fakeApi, stubFetch } from '@/__tests__/fake-api'
import { refreshSession, resetSessionForTests, restoreUser, session } from '@/session'

import { authGuard, onAuthFailure } from '../guard'

type Target = Parameters<typeof authGuard>[0]
const target = (name: string, fullPath: string, isPublic = false): Target =>
  ({ name, fullPath, meta: isPublic ? { public: true } : {} }) as unknown as Target

describe('authGuard', () => {
  beforeEach(() => {
    resetSessionForTests()
  })

  it('sends guests to the sign-in page with a return path', async () => {
    await refreshSession(fakeApi({ 'GET /api/me': [401, {}] }))
    expect(await authGuard(target('home', '/'))).toEqual({ name: 'login', query: { terug: '/' } })
  })

  it('lets guests open public pages', async () => {
    await refreshSession(fakeApi({ 'GET /api/me': [401, {}] }))
    expect(await authGuard(target('login', '/login', true))).toBe(true)
  })

  it('sends a signed-in user away from the sign-in page', async () => {
    await refreshSession(fakeApi({ 'GET /api/me': [200, owner] }))
    expect(await authGuard(target('login', '/login', true))).toEqual({ name: 'home' })
  })

  it('lets a signed-in user through', async () => {
    await refreshSession(fakeApi({ 'GET /api/me': [200, owner] }))
    expect(await authGuard(target('home', '/'))).toBe(true)
  })

  it('does not wait for the server when the device knows who was signed in', async () => {
    localStorage.setItem('hl:me', JSON.stringify(owner))
    restoreUser()
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => undefined)))
    const onExpired = vi.fn()
    expect(await authGuard(target('home', '/'), onExpired)).toBe(true)
    expect(onExpired).not.toHaveBeenCalled()
    resetSessionForTests()

    localStorage.setItem('hl:me', JSON.stringify(owner))
    restoreUser()
    stubFetch({ 'GET /api/me': [401, {}] })
    expect(await authGuard(target('home', '/'), onExpired)).toBe(true)
    await vi.waitFor(() => { expect(onExpired).toHaveBeenCalledOnce() })
    expect(session.user).toBeNull()
    vi.unstubAllGlobals()
  })
})

describe('onAuthFailure', () => {
  const current = (name: string, fullPath: string) => ({ name, fullPath, params: name === 'run' ? { id: fullPath.slice(5) } : {} }) as unknown as RouteLocationNormalizedLoaded

  it('forgets the user and returns to the current page after signing in again', () => {
    const session = { forget: vi.fn() }
    expect(onAuthFailure('unauthenticated', current('home', '/'), session)).toEqual({ name: 'login', query: { terug: '/' } })
    expect(session.forget).toHaveBeenCalledOnce()
  })

  it('stays on a running training, not on one that still has to start', () => {
    const session = { forget: vi.fn() }
    expect(onAuthFailure('unauthenticated', current('run', '/run/active'), session)).toBeNull()
    expect(session.forget).toHaveBeenCalledOnce()
    expect(onAuthFailure('unauthenticated', current('run', '/run/abc'), session)).toEqual({ name: 'login', query: { terug: '/run/abc' } })
  })

  it('keeps the first return path when more requests fail on the login page', () => {
    expect(onAuthFailure('unauthenticated', current('login', '/login?terug=/plan'), { forget: vi.fn() })).toBeNull()
  })
})
