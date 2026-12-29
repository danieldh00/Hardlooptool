import { ApiContractError, ApiError, errorFromResponse, type Validator } from './errors'

/**
 * Small JSON client for the Laravel API on the same origin.
 *
 * - Every response body is validated with a schema (Zod mini, or a small guard on the startup path); a mismatch throws `ApiContractError`.
 * - Mutating requests carry Sanctum's CSRF token: the `XSRF-TOKEN` cookie is fetched from
 *   `/sanctum/csrf-cookie` when missing and sent back as the `X-XSRF-TOKEN` header.
 *   On HTTP 419 (token expired) the cookie is refreshed once and the request retried.
 * - Cookies stay same-origin; no tokens are kept in JavaScript-readable storage.
 */

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

interface BaseRequestOptions {
  method?: HttpMethod
  /** JSON-serialisable request body. */
  body?: unknown
  signal?: AbortSignal
}

/** With a schema the result is the validated, typed body. */
export interface RequestOptions<T> extends BaseRequestOptions {
  schema: Validator<T>
}

/** Without a schema (204 No Content) the result is `void`, so no unvalidated typed data exists. */
export interface NoContentRequestOptions extends BaseRequestOptions {
  schema?: undefined
}

/**
 * Why the API refused a request for session reasons:
 * - `unauthenticated`: 401 outside `/api/me`, login and logout (session expired). Room for more reasons
 *   (for example a required second factor) when 2FA is added later (ADR 0004).
 */
export type AuthFailure = 'unauthenticated'

export interface ApiClientDeps {
  fetcher?: typeof fetch
  /** Returns the raw `document.cookie` string; injectable for tests. */
  readCookies?: () => string
}

const CSRF_COOKIE = 'XSRF-TOKEN'
const CSRF_ENDPOINT = '/sanctum/csrf-cookie'

export function readCookie(cookies: string, name: string): string | null {
  for (const part of cookies.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) {
      try {
        return decodeURIComponent(rest.join('='))
      } catch {
        return null // malformed encoding: treat as absent so a fresh cookie is fetched
      }
    }
  }
  return null
}

/**
 * The route part of a same-origin path, for matching against fixed route lists: without query string or
 * fragment, with dot segments resolved and without a trailing slash (`/api/me/?x=1` → `/api/me`).
 */
export function normalizePath(path: string): string {
  const pathname = new URL(path, 'http://localhost').pathname
  return pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
}

/** Network failures (backend down, DNS, offline, a time limit) become an ApiError; other aborts pass through untouched. */
function guardNetwork(rawFetch: typeof fetch): typeof fetch {
  return async (input, init) => {
    try {
      return await rawFetch(input, init)
    } catch (error) {
      const timedOut = error instanceof Error && error.name === 'TimeoutError'
      if (timedOut) throw new ApiError('Network error: timeout', 0, 'De server is niet bereikbaar.')
      if (init?.signal?.aborted === true || (error instanceof DOMException && error.name === 'AbortError')) {
        throw error
      }
      const reason = error instanceof Error ? error.message : 'unknown error'
      throw new ApiError(`Network error: ${reason}`, 0, 'De server is niet bereikbaar.')
    }
  }
}

export function createApiClient(deps: ApiClientDeps = {}) {
  const fetcher = guardNetwork(deps.fetcher ?? ((input, init) => fetch(input, init)))
  const readCookies = deps.readCookies ?? (() => document.cookie)

  let onAuthFailure: ((reason: AuthFailure) => void) | null = null

  /** Registers one app-wide handler (router + session) for session-level refusals. The error still propagates. */
  function setAuthFailureHandler(handler: ((reason: AuthFailure) => void) | null): void {
    onAuthFailure = handler
  }

  /** Routes where a 401 is an expected answer (wrong password/code, already signed out), not an expired session. */
  const expected401 = new Set(['/api/me', '/api/auth/login', '/api/auth/logout'])

  function authFailureOf(path: string, status: number): AuthFailure | null {
    if (status === 401 && !expected401.has(normalizePath(path))) {
      return 'unauthenticated'
    }
    return null
  }

  // Concurrent requests share one in-flight cookie refresh, so Laravel does not rotate the token repeatedly.
  let pendingRefresh: Promise<string> | null = null

  async function refreshCsrfToken(): Promise<string> {
    const response = await fetcher(CSRF_ENDPOINT, { credentials: 'same-origin' })
    let token = readCookie(readCookies(), CSRF_COOKIE)
    // Safari stores cookies in another process: a busy phone may show the new one a moment after the response.
    for (let tries = 0; response.ok && token === null && tries < 20; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 50))
      token = readCookie(readCookies(), CSRF_COOKIE)
    }
    if (!response.ok || token === null) {
      throw new ApiError('Could not obtain a CSRF token', response.status, 'De server is niet bereikbaar.')
    }
    return token
  }

  function ensureCsrfToken(forceRefresh: boolean): Promise<string> {
    const existing = readCookie(readCookies(), CSRF_COOKIE)
    if (existing !== null && !forceRefresh) {
      return Promise.resolve(existing)
    }
    pendingRefresh ??= refreshCsrfToken().finally(() => {
      pendingRefresh = null
    })
    return pendingRefresh
  }

  async function send(path: string, method: HttpMethod, body: unknown, signal: AbortSignal | undefined, refreshCsrf: boolean): Promise<Response> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    }
    if (method !== 'GET') {
      headers['X-XSRF-TOKEN'] = await ensureCsrfToken(refreshCsrf)
    }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json'
    }
    return fetcher(path, {
      method,
      headers,
      credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    })
  }

  function request(path: string, options?: NoContentRequestOptions): Promise<void>
  function request<T>(path: string, options: RequestOptions<T>): Promise<T>
  async function request<T>(path: string, options: RequestOptions<T> | NoContentRequestOptions = {}): Promise<T | undefined> {
    // Same-origin paths only: the CSRF header and session cookie must never reach another origin.
    if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) {
      throw new Error(`API path must be a same-origin absolute path, got "${path}"`)
    }
    const method = options.method ?? 'GET'
    let response = await send(path, method, options.body, options.signal, false)
    if (response.status === 419 && method !== 'GET') {
      response = await send(path, method, options.body, options.signal, true)
    }

    const payload: unknown = response.status === 204 ? undefined : await response.json().catch(() => undefined)
    if (!response.ok) {
      const failure = authFailureOf(path, response.status)
      if (failure !== null) onAuthFailure?.(failure)
      throw errorFromResponse(path, response.status, payload)
    }
    if (options.schema === undefined) {
      return undefined
    }
    const parsed = options.schema.safeParse(payload)
    if (!parsed.success) {
      throw new ApiContractError(path, response.status, parsed.error.issues)
    }
    return parsed.data
  }

  return { request, setAuthFailureHandler }
}

export type ApiClient = ReturnType<typeof createApiClient>

/** Shared client for the app. Domain modules in `src/api/<onderwerp>.ts` build on this. */
export const api = createApiClient()
