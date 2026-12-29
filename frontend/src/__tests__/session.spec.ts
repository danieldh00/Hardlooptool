import { beforeEach, describe, expect, it, vi } from 'vitest'

import { forgetUser, patchUser, refreshSession, resetSessionForTests, restoreUser, resyncSession, safeRedirect, session, signOut } from '../session'
import { createApiClient } from '../api/http'
import { fakeApi, owner, routeFetcher } from './fake-api'

describe('session', () => {
  beforeEach(() => {
    resetSessionForTests()
  })

  it('loads the signed-in user', async () => {
    await refreshSession(fakeApi({ 'GET /api/me': [200, owner] }))
    expect(session.user).toEqual(owner)
    expect(session.loaded).toBe(true)
  })

  it('treats 401 as signed out', async () => {
    await expect(refreshSession(fakeApi({ 'GET /api/me': [401, { message: 'Unauthenticated.' }] }))).resolves.toBeNull()
    expect(session.user).toBeNull()
    expect(session.loaded).toBe(true)
  })

  it('propagates other errors and leaves the session unloaded, so the guard retries', async () => {
    await expect(refreshSession(fakeApi({ 'GET /api/me': [500, {}] }))).rejects.toThrow('HTTP 500')
    expect(session.loaded).toBe(false)
  })

  it('clears the user after the server confirmed the sign-out', async () => {
    await refreshSession(fakeApi({ 'GET /api/me': [200, owner] }))
    await signOut(fakeApi({ 'POST /api/auth/logout': [204] }))
    expect(session.user).toBeNull()
  })

  it('treats a 401 on sign-out as already signed out', async () => {
    await refreshSession(fakeApi({ 'GET /api/me': [200, owner] }))
    await signOut(fakeApi({ 'POST /api/auth/logout': [401, {}] }))
    expect(session.user).toBeNull()
  })

  it('keeps the user when the sign-out fails, so the UI does not pretend', async () => {
    await refreshSession(fakeApi({ 'GET /api/me': [200, owner] }))
    await expect(signOut(fakeApi({ 'POST /api/auth/logout': [500, {}] }))).rejects.toThrow()
    expect(session.user).toEqual(owner)
  })
})

describe('who was signed in last', () => {
  beforeEach(() => {
    resetSessionForTests()
  })
  const kept = () => localStorage.getItem('hl:me')

  it('is known at the next start, before the server answers', async () => {
    await refreshSession(fakeApi({ 'GET /api/me': [200, owner] }))
    patchUser({ weightKg: 70 })
    const stored = kept() ?? ''
    resetSessionForTests()
    localStorage.setItem('hl:me', stored)
    restoreUser()
    expect(session.user).toEqual({ ...owner, weightKg: 70 })
    expect(session.loaded).toBe(false)
    await expect(refreshSession(fakeApi({ 'GET /api/me': [502, {}] }))).rejects.toThrow()
    expect(session.user?.weightKg).toBe(70)
  })

  it('is forgotten after a 401, a sign-out and an expired session', async () => {
    for (const end of [
      () => refreshSession(fakeApi({ 'GET /api/me': [401, {}] })),
      () => signOut(fakeApi({ 'POST /api/auth/logout': [204] })),
      async () => {
        await Promise.resolve()
        forgetUser()
      },
    ]) {
      await refreshSession(fakeApi({ 'GET /api/me': [200, owner] }))
      expect(kept()).not.toBeNull()
      await end()
      expect(kept()).toBeNull()
      expect(session.user).toBeNull()
    }
  })

  it('ignores something unreadable', () => {
    for (const text of ['{', '{"id":1}']) {
      localStorage.setItem('hl:me', text)
      restoreUser()
      expect(session.user).toBeNull()
    }
  })
})

describe('refreshSession after a sign-out', () => {
  beforeEach(() => {
    resetSessionForTests()
  })

  it('ignores a reload answer that arrives after the owner signed out', async () => {
    await refreshSession(fakeApi({ 'GET /api/me': [200, owner] }))
    let answer: (response: Response) => void = () => undefined
    const slow = createApiClient({ readCookies: () => 'XSRF-TOKEN=test', fetcher: () => new Promise<Response>((resolve) => (answer = resolve)) })
    const reload = refreshSession(slow)
    await signOut(fakeApi({ 'POST /api/auth/logout': [204] }))
    answer(new Response(JSON.stringify(owner), { status: 200 }))
    await reload
    expect(session.user).toBeNull()
  })
})

describe('overlapping reloads', () => {
  beforeEach(() => {
    resetSessionForTests()
  })

  it('keeps the newer answer when an older reload arrives first', async () => {
    let answerOld: (response: Response) => void = () => undefined
    const slow = createApiClient({ readCookies: () => 'XSRF-TOKEN=test', fetcher: () => new Promise<Response>((resolve) => (answerOld = resolve)) })
    const older = refreshSession(slow)
    let answerNew: (response: Response) => void = () => undefined
    const later = createApiClient({ readCookies: () => 'XSRF-TOKEN=test', fetcher: () => new Promise<Response>((resolve) => (answerNew = resolve)) })
    const newer = refreshSession(later)

    answerOld(new Response(JSON.stringify({ ...owner, name: 'Oud' }), { status: 200 }))
    await older
    answerNew(new Response(JSON.stringify(owner), { status: 200 }))
    await expect(newer).resolves.toEqual(owner)
    expect(session.user?.name).toBe('Daniël')
  })

  it('keeps the newer answer when an older reload arrives last', async () => {
    let answerOld: (response: Response) => void = () => undefined
    const slow = createApiClient({ readCookies: () => 'XSRF-TOKEN=test', fetcher: () => new Promise<Response>((resolve) => (answerOld = resolve)) })
    const older = refreshSession(slow)
    let answerNew: (response: Response) => void = () => undefined
    const later = createApiClient({ readCookies: () => 'XSRF-TOKEN=test', fetcher: () => new Promise<Response>((resolve) => (answerNew = resolve)) })
    const newer = refreshSession(later)

    answerNew(new Response(JSON.stringify(owner), { status: 200 }))
    await newer
    answerOld(new Response(JSON.stringify({ ...owner, name: 'Oud' }), { status: 200 }))
    await expect(older).resolves.toEqual(owner)
    expect(session.user?.name).toBe('Daniël')
  })
})

describe('resyncSession', () => {
  beforeEach(() => {
    resetSessionForTests()
  })

  it('reloads the user from the server and shares one request between parallel calls', async () => {
    const calls: string[] = []
    const client = createApiClient({ readCookies: () => 'XSRF-TOKEN=test', fetcher: routeFetcher({ 'GET /api/me': [200, { ...owner, name: 'Oud' }] }, calls) })
    await Promise.all([resyncSession(client), resyncSession(client)])
    expect(calls).toEqual(['GET /api/me'])
    expect(session.user?.name).toBe('Oud')
  })

  it('ignores an answer that arrives after the owner signed out', async () => {
    await refreshSession(fakeApi({ 'GET /api/me': [200, owner] }))
    let answer: (response: Response) => void = () => undefined
    const slow = createApiClient({ readCookies: () => 'XSRF-TOKEN=test', fetcher: () => new Promise<Response>((resolve) => (answer = resolve)) })
    const resync = resyncSession(slow)
    await signOut(fakeApi({ 'POST /api/auth/logout': [204] }))
    answer(new Response(JSON.stringify(owner), { status: 200 }))
    await resync
    expect(session.user).toBeNull()
  })

  it('lets a newer reload win over a resync that is still on its way', async () => {
    let answer: (response: Response) => void = () => undefined
    const slow = createApiClient({ readCookies: () => 'XSRF-TOKEN=test', fetcher: () => new Promise<Response>((resolve) => (answer = resolve)) })
    const resync = resyncSession(slow)
    await refreshSession(fakeApi({ 'GET /api/me': [200, owner] }))
    answer(new Response(JSON.stringify({ ...owner, name: 'Oud' }), { status: 200 }))
    await resync
    expect(session.user?.name).toBe('Daniël')
  })

  it('keeps a resync valid when a newer reload fails without an answer', async () => {
    let answer: (response: Response) => void = () => undefined
    const slow = createApiClient({ readCookies: () => 'XSRF-TOKEN=test', fetcher: () => new Promise<Response>((resolve) => (answer = resolve)) })
    const resync = resyncSession(slow)
    await expect(refreshSession(fakeApi({ 'GET /api/me': [500, {}] }))).rejects.toThrow()
    answer(new Response(JSON.stringify(owner), { status: 200 }))
    await resync
    expect(session.user).toEqual(owner)
  })

  it('does not join a resync from before a sign-out', async () => {
    await refreshSession(fakeApi({ 'GET /api/me': [200, owner] }))
    const slow = createApiClient({ readCookies: () => 'XSRF-TOKEN=test', fetcher: () => new Promise<Response>(() => undefined) })
    void resyncSession(slow)
    forgetUser()
    await resyncSession(fakeApi({ 'GET /api/me': [200, { ...owner, name: 'Oud' }] }))
    expect(session.user?.name).toBe('Oud')
  })

  it('reports a session that expired meanwhile to the caller', async () => {
    await refreshSession(fakeApi({ 'GET /api/me': [200, owner] }))
    const onExpired = vi.fn()
    await resyncSession(fakeApi({ 'GET /api/me': [401, {}] }), onExpired)
    expect(onExpired).toHaveBeenCalledOnce()
    await resyncSession(fakeApi({ 'GET /api/me': [401, {}] }))
    expect(session.user).toBeNull()
  })

  it('swallows errors, and frees the shared request so a later 403 resyncs again', async () => {
    const calls: string[] = []
    const client = createApiClient({ readCookies: () => 'XSRF-TOKEN=test', fetcher: routeFetcher({ 'GET /api/me': [500, {}] }, calls) })
    await expect(resyncSession(client)).resolves.toBeUndefined()
    await resyncSession(client)
    expect(calls).toEqual(['GET /api/me', 'GET /api/me'])
  })
})

describe('safeRedirect', () => {
  it.each([
    ['/beveiliging', '/beveiliging'],
    ['/?a=1', '/?a=1'],
    ['https://evil.example', '/'],
    ['//evil.example', '/'],
    ['/\\evil.example', '/'],
    [undefined, '/'],
    [['/x'], '/'],
  ])('maps %j to %s', (input, expected) => {
    expect(safeRedirect(input)).toBe(expected)
  })
})
