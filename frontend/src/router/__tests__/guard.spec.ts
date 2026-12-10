import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RouteLocationNormalizedLoaded } from 'vue-router'

import { owner } from '@/__tests__/fake-api'
import { fakeApi } from '@/__tests__/fake-api'
import { refreshSession, resetSessionForTests } from '@/session'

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
})

describe('onAuthFailure', () => {
  const current = (name: string, fullPath: string) => ({ name, fullPath }) as unknown as RouteLocationNormalizedLoaded

  it('forgets the user and returns to the current page after signing in again', () => {
    const session = { forget: vi.fn() }
    expect(onAuthFailure('unauthenticated', current('home', '/'), session)).toEqual({ name: 'login', query: { terug: '/' } })
    expect(session.forget).toHaveBeenCalledOnce()
  })

  it('keeps the first return path when more requests fail on the login page', () => {
    expect(onAuthFailure('unauthenticated', current('login', '/login?terug=/plan'), { forget: vi.fn() })).toBeNull()
  })
})
