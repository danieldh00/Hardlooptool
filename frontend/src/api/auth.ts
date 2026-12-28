import { isRecord, type Validator } from './errors'
import { api, type ApiClient } from './http'

/**
 * Client for sign-in and password management.
 * The backend runs Laravel Fortify headless under /api/auth (ADR 0004); /api/me returns the signed-in user.
 */

export type Athlete = 'male' | 'female'

export interface Me {
  id: string
  name: string
  email: string
  /** The athlete the app draws; null = not asked yet, missing = a backend from before the choice existed. */
  athlete?: Athlete | null
  /** Build of the person; null = not filled in, missing = a backend from before these fields. */
  heightCm?: number | null
  inseamCm?: number | null
  birthYear?: number | null
  weightKg?: number | null
}
export type Physique = Required<Pick<Me, 'heightCm' | 'inseamCm' | 'birthYear' | 'weightKg'>>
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

const isAthlete = (value: unknown): value is Athlete => value === 'male' || value === 'female'
const isAmount = (value: unknown): boolean => value === undefined || value === null || typeof value === 'number'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const meSchema = guard<Me>('a user', (v) => typeof v.id === 'string' && UUID.test(v.id) && typeof v.name === 'string' && typeof v.email === 'string' && v.email.includes('@') && (v.athlete === undefined || v.athlete === null || isAthlete(v.athlete)) && [v.heightCm, v.inseamCm, v.birthYear, v.weightKg].every(isAmount))
const loginResultSchema = guard<LoginResult>('a login result', (v) => typeof v.two_factor === 'boolean')

const ME_TIMEOUT = 6000

export function fetchMe(client: ApiClient = api): Promise<Me> {
  // With one bar of signal a request can hang for a minute; not knowing is then the better answer.
  return client.request('/api/me', { schema: meSchema, signal: AbortSignal.timeout(ME_TIMEOUT) })
}

/** Remembers which athlete (man or woman) the app draws for this account. */
export async function saveAthlete(athlete: Athlete, client: ApiClient = api): Promise<void> {
  await client.request('/api/me/athlete', { method: 'PUT', body: { athlete } })
}

/** Stores height, inseam, year of birth and weight; null clears a field. */
export async function savePhysique(physique: Physique, client: ApiClient = api): Promise<void> {
  await client.request('/api/me/physique', { method: 'PUT', body: physique })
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
