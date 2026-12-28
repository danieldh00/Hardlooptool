/**
 * Keeps an app that stays open for days up to date. An installed PWA on a phone is resumed, not reopened,
 * so without this it keeps running the build it was started with.
 */

const ENTRY = /\/assets\/index-[\w-]+\.js/
const RELOADED_FOR = 'hl:reloadedFor'

/** Screens without unsaved input or a running workout: only there is a reload invisible to the user. */
const SAFE_SCREENS = new Set(['home', 'dashboard', 'plan', 'pas', 'jaar', 'history', 'progress'])

/** The entry script named in a page, or null when there is none (dev server, error page). */
export function entryOf(html: string): string | null {
  return ENTRY.exec(html)?.[0] ?? null
}

/** The build that runs right now. */
function runningEntry(): string | null {
  const script = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')
  return script === null ? null : entryOf(script.src)
}

function busy(): boolean {
  const focused = document.activeElement
  return (
    document.querySelector('dialog[open], [role="dialog"]') !== null ||
    focused instanceof HTMLInputElement ||
    focused instanceof HTMLTextAreaElement ||
    focused instanceof HTMLSelectElement
  )
}

/**
 * With a service worker the page comes from the phone first, so a reload only helps once the new files are in. Until then the
 * worker is asked to fetch them; when it takes over, the app shell checks again.
 */
async function pageReady(latest: string): Promise<boolean> {
  if (!('serviceWorker' in navigator) || navigator.serviceWorker.controller === null) return true
  const kept = await caches.match('/')
  if (kept === undefined || entryOf(await kept.text()) === latest) return true
  void navigator.serviceWorker.getRegistration().then((registration) => registration?.update()).catch(() => undefined)
  return false
}

/**
 * Reloads when the server has a newer build and the user is on a safe screen. `screen` is read again after
 * the request, because the user can navigate in the meantime. Returns whether a reload was started.
 */
export async function refreshWhenOutdated(
  screen: () => unknown,
  reload: () => void = () => {
    window.location.reload()
  },
): Promise<boolean> {
  const safe = (): boolean => {
    const name = screen()
    return typeof name === 'string' && SAFE_SCREENS.has(name) && !busy()
  }
  const running = runningEntry()
  if (running === null || !safe()) return false

  let latest: string | null
  try {
    const response = await fetch('./', { cache: 'no-store' })
    if (!response.ok) return false
    latest = entryOf(await response.text())
  } catch {
    return false // offline: try again at the next check
  }
  if (latest === null || latest === running || !(await pageReady(latest)) || !safe()) return false

  // One reload per build: a cache that keeps serving the old page must not cause a reload loop.
  if (sessionStorage.getItem(RELOADED_FOR) === latest) return false
  sessionStorage.setItem(RELOADED_FOR, latest)
  reload()
  return true
}
