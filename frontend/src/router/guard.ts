import type { RouteLocationNormalizedLoaded, RouteLocationNormalized, RouteLocationRaw } from 'vue-router'

import type { AuthFailure } from '@/api/http'

import { refreshSession, session } from '@/session'

/**
 * Navigation guard (ADR 0004):
 * - routes are private unless `meta.public`; guests go to the sign-in page with a return path;
 * - a signed-in user who opens the sign-in page goes home.
 * 2FA is not used (yet); when it is added, the redirect to its setup page belongs here.
 * The backend enforces the same rules; this guard only keeps the UI consistent.
 */
export async function authGuard(to: RouteLocationNormalized): Promise<true | RouteLocationRaw> {
  if (!session.loaded) {
    try {
      await refreshSession()
    } catch {
      // API unreachable: show the requested page; its own API calls will report the error.
      return true
    }
  }
  if (session.user === null) {
    return to.meta.public === true ? true : { name: 'login', query: { terug: to.fullPath } }
  }
  if (to.meta.public === true) {
    return { name: 'home' }
  }
  return true
}

/**
 * Where to go when the API refuses a request mid-session (expired session).
 * Keeps the UI consistent with the server. Returns null when the current page is already right.
 */
export function onAuthFailure(
  _reason: AuthFailure,
  current: RouteLocationNormalizedLoaded,
  session: { forget: () => void },
): RouteLocationRaw | null {
  session.forget()
  // Several parallel requests can fail; once on the login page, keep the first return path.
  return current.name === 'login' ? null : { name: 'login', query: { terug: current.fullPath } }
}

declare module 'vue-router' {
  interface RouteMeta {
    /** Reachable without signing in. */
    public?: boolean
  }
}
