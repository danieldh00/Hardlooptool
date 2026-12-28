import type { RouteLocationNormalizedLoaded, RouteLocationNormalized, RouteLocationRaw } from 'vue-router'

import type { AuthFailure } from '@/api/http'

import { loadSession, session } from '@/session'

/**
 * Navigation guard (ADR 0004):
 * - routes are private unless `meta.public`; guests go to the sign-in page with a return path;
 * - a signed-in user who opens the sign-in page goes home.
 * - who was signed in on this device last sees the screen right away; the check runs on and `onExpired` hears a 401;
 * 2FA is not used (yet); when it is added, the redirect to its setup page belongs here.
 * The backend enforces the same rules; this guard only keeps the UI consistent.
 */
export async function authGuard(to: RouteLocationNormalized, onExpired?: () => void): Promise<true | RouteLocationRaw> {
  if (!session.loaded && session.user !== null) {
    confirmSession(onExpired)
  } else if (!session.loaded) {
    try {
      await loadSession()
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

/** Asks the server again who is signed in, as long as it has not answered yet. */
export function confirmSession(onExpired?: () => void): void {
  if (session.loaded) return
  loadSession().then(
    (user) => {
      if (user === null) onExpired?.()
    },
    () => undefined, // still unreachable: the next screen or the next minute tries again
  )
}

/** A training that runs, or its last screen: leaving it would cancel the signals that are planned ahead. */
const inTraining = (route: RouteLocationNormalizedLoaded): boolean => route.name === 'run' && route.params.id === 'active'

/**
 * Where to go when the API refuses a request mid-session (expired session).
 * Keeps the UI consistent with the server. Returns null when the current page is already right, and during a training: that screen
 * says it itself, and the guard asks to sign in at the next one.
 */
export function onAuthFailure(
  _reason: AuthFailure,
  current: RouteLocationNormalizedLoaded,
  session: { forget: () => void },
): RouteLocationRaw | null {
  session.forget()
  // Several parallel requests can fail; once on the login page, keep the first return path.
  return current.name === 'login' || inTraining(current) ? null : { name: 'login', query: { terug: current.fullPath } }
}

declare module 'vue-router' {
  interface RouteMeta {
    /** Reachable without signing in. */
    public?: boolean
  }
}
