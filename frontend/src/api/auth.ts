import { isRecord, type Validator } from './errors'
import { api, type ApiClient } from './http'

/**
 * Client for sign-in and password management.
 * The backend runs Laravel Fortify headless under /api/auth (ADR 0004); /api/me returns the signed-in user.
 */

export interface Me {
  id: string
  name: string
  email: string
}
export interface LoginResult {
  two_factor: boolean
}

/**
 * Hand-written guards instead of Zod: these run on every start, so the validation library stays out of the main bundle.
 * `guard` builds a validator from a type predicate.
 */
function guard<T>(description: string, is: (value: Record<string, unknown>) => boolean): Validator<T> {
  return {
    safeParse: (input) => (isRecord(input) && is(input) ? { success: true, data: input as T } : { success: false, error: { issues: [{ message: `Expected ${description}` }] } }),
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const meSchema = guard<Me>('a user', (v) => typeof v.id === 'string' && UUID.test(v.id) && typeof v.name === 'string' && typeof v.email === 'string' && v.email.includes('@'))
const loginResultSchema = guard<LoginResult>('a login result', (v) => typeof v.two_factor === 'boolean')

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

const endedSessionsSchema = guard<{ ended_sessions: number }>('a session count', (v) => typeof v.ended_sessions === 'number' && Number.isInteger(v.ended_sessions) && v.ended_sessions >= 0)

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
