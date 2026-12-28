import { readonly, ref } from 'vue'

import { fetchMe, logout as apiLogout, meSchema, type Me } from './api/auth'
import { ApiError } from './api/errors'
import type { ApiClient } from './api/http'

/**
 * The signed-in user, shared app-wide. `loaded` turns true once /api/me gave an answer (the user or
 * a 401), so the router guard fetches it once; after a failure (5xx, network) it retries next time.
 * Until then `user` is who was signed in on this device last, so the app starts and knows whose phone it is without reception.
 */
const user = ref<Me | null>(null)
const loaded = ref(false)
/** Bumped on every authoritative change (reload, sign-out, expiry), so an older background answer is ignored. */
let generation = 0
/** Bumped only when the session ends locally (sign-out, expiry): a reload sent before that must not undo it. */
let sessionEnds = 0
/** Sequence numbers of reloads: the most recently *sent* reload wins, whatever order the answers arrive in. */
let reloadsSent = 0
let reloadApplied = 0

export const session = readonly({ user, loaded })

const KEPT = 'hl:me'

function setUser(next: Me | null): void {
  user.value = next
  try {
    if (next === null) localStorage.removeItem(KEPT)
    else localStorage.setItem(KEPT, JSON.stringify(next))
  } catch {
    // Storage full or blocked: only a start without reception misses it.
  }
}

/** Takes over who was signed in on this device last; the session check that follows confirms or clears it. */
export function restoreUser(): void {
  try {
    const kept = meSchema.safeParse(JSON.parse(localStorage.getItem(KEPT) ?? 'null'))
    if (kept.success) user.value = kept.data
  } catch {
    // Unreadable: start as before the first sign-in.
  }
}

let initialLoad: Promise<Me | null> | null = null

/**
 * The first session check of the page. `main.ts` starts it before the router exists, in parallel with the screen
 * code; the navigation guard awaits the same request instead of sending a second one.
 */
export function loadSession(client?: ApiClient): Promise<Me | null> {
  initialLoad ??= refreshSession(client).finally(() => {
    initialLoad = null
  })
  return initialLoad
}

/** Reloads the user from the API. A 401 means "not signed in"; other errors propagate. */
export async function refreshSession(client?: ApiClient): Promise<Me | null> {
  const endsAtStart = sessionEnds
  const sequence = ++reloadsSent
  let fresh: Me | null
  try {
    fresh = await fetchMe(client)
  } catch (error) {
    if (!isUnauthenticated(error)) {
      throw error // nothing newer is known, so a resync still on its way stays valid
    }
    fresh = null
  }
  loaded.value = true
  // A sign-out or expiry finished meanwhile, or a reload sent later already answered: both are newer.
  if (sessionEnds !== endsAtStart || sequence < reloadApplied) return user.value
  reloadApplied = sequence
  // This answer is newer than any background resync still on its way: those are now ignored.
  generation += 1
  setUser(fresh)
  return user.value
}

/**
 * Ends the session on the server. The user is only cleared locally once the server confirmed it
 * (or answers 401: already signed out); otherwise the error propagates and the session stays, so
 * the UI never claims a sign-out that did not happen.
 */
export async function signOut(client?: ApiClient): Promise<void> {
  try {
    await apiLogout(client)
  } catch (error) {
    if (!isUnauthenticated(error)) {
      throw error
    }
  }
  generation += 1
  sessionEnds += 1
  setUser(null)
}

/** The API reported the session as gone (expired elsewhere): forget the user without a request. */
export function forgetUser(): void {
  loaded.value = true
  generation += 1
  sessionEnds += 1
  setUser(null)
}

/** These details of the user were saved on the server: show them right away. */
export function patchUser(changes: Partial<Me>): void {
  if (user.value) setUser({ ...user.value, ...changes })
}

let pendingResync: { generation: number; promise: Promise<void> } | null = null

/**
 * Reloads the user in the background after the API contradicted the local session. Parallel failures share one request; errors are swallowed, because the
 * request that failed already reports its own error. An answer that arrives after a sign-out (or an
 * expired session) is dropped, so it cannot bring the signed-out user back. A 401 here means the
 * session expired meanwhile: `/api/me` is an expected 401 for the client, so `onExpired` lets the
 * caller (the router) handle it like any expired session.
 */
export function resyncSession(client?: ApiClient, onExpired?: () => void): Promise<void> {
  const started = generation
  // Only join a request from the same session; one from before a sign-out would be discarded.
  if (pendingResync?.generation === started) return pendingResync.promise
  const promise = fetchMe(client)
    .then(
      (me) => {
        if (generation === started) setUser(me)
      },
      (error: unknown) => {
        if (generation !== started || !isUnauthenticated(error)) return
        if (onExpired) onExpired()
        else forgetUser()
      },
    )
    .finally(() => {
      if (pendingResync?.promise === promise) pendingResync = null
    })
  pendingResync = { generation: started, promise }
  return promise
}

function isUnauthenticated(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401
}

/** Only same-origin app paths are accepted as a post-login destination (no open redirect). */
export function safeRedirect(target: unknown): string {
  if (typeof target !== 'string' || !target.startsWith('/') || target.startsWith('//') || target.includes('\\')) {
    return '/'
  }
  return target
}

/** Test helper: reset the module state between tests. */
export function resetSessionForTests(): void {
  initialLoad = null
  pendingResync = null
  generation = 0
  sessionEnds = 0
  reloadsSent = 0
  reloadApplied = 0
  setUser(null)
  loaded.value = false
}
