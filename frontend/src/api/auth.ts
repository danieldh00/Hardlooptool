import { z } from 'zod'

import { api, type ApiClient } from './http'

/**
 * Client for sign-in and password management.
 * The backend runs Laravel Fortify headless under /api/auth (ADR 0004); /api/me returns the signed-in user.
 */

export const meSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.email(),
})
export type Me = z.infer<typeof meSchema>

const loginResultSchema = z.object({ two_factor: z.boolean() })
export type LoginResult = z.infer<typeof loginResultSchema>

export function fetchMe(client: ApiClient = api): Promise<Me> {
  return client.request('/api/me', { schema: meSchema })
}

/**
 * Sign in. `remember` = "Ingelogd blijven" (ADR 0005): the browser gets a cookie that keeps this device signed in
 * for the configured number of days (90 by default).
 */
export function login(email: string, password: string, remember: boolean, client: ApiClient = api): Promise<LoginResult> {
  return client.request('/api/auth/login', { method: 'POST', body: { email, password, remember }, schema: loginResultSchema })
}

const endedSessionsSchema = z.object({ ended_sessions: z.number().int().nonnegative() })

/** "Overal elders uitloggen" (ADR 0005): withdraws "Ingelogd blijven" everywhere and ends the other sessions. */
export async function endOtherSessions(client: ApiClient = api): Promise<number> {
  const result = await client.request('/api/account/sessions/end-others', { method: 'POST', schema: endedSessionsSchema })
  return result.ended_sessions
}

export function logout(client: ApiClient = api): Promise<void> {
  return client.request('/api/auth/logout', { method: 'POST' })
}

export function updatePassword(
  input: { current_password: string; password: string; password_confirmation: string },
  client: ApiClient = api,
): Promise<void> {
  return client.request('/api/auth/user/password', { method: 'PUT', body: input })
}
