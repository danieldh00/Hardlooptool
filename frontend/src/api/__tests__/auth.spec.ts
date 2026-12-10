import { describe, expect, it } from 'vitest'

import { fakeApi, owner } from '@/__tests__/fake-api'

import { endOtherSessions, fetchMe, login, logout, updatePassword } from '../auth'
import { ApiContractError } from '../errors'

describe('auth client', () => {
  it('reads the signed-in user', async () => {
    await expect(fetchMe(fakeApi({ 'GET /api/me': [200, owner] }))).resolves.toEqual(owner)
  })

  it('rejects a /me answer without an id', async () => {
    await expect(fetchMe(fakeApi({ 'GET /api/me': [200, { name: 'x', email: 'x@example.com' }] }))).rejects.toBeInstanceOf(ApiContractError)
  })

  it('signs in with the remember choice', async () => {
    await expect(login('a@example.com', 'x', true, fakeApi({ 'POST /api/auth/login': [200, { two_factor: false }] }))).resolves.toEqual({ two_factor: false })
  })

  it('signs out, changes the password and ends other sessions', async () => {
    const client = fakeApi({
      'POST /api/auth/logout': [204],
      'PUT /api/auth/user/password': [200, {}],
      'POST /api/account/sessions/end-others': [200, { ended_sessions: 2 }],
    })
    await logout(client)
    await updatePassword({ current_password: 'a', password: 'b', password_confirmation: 'b' }, client)
    await expect(endOtherSessions(client)).resolves.toBe(2)
  })
})
