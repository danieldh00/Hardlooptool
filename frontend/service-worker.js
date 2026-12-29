/**
 * Lets the app start without internet and shows push messages. The build fills in the two constants below and
 * writes this to /sw.js (vite.config.ts), so every build has its own cache. Data is not its business: /api is never touched, that is up to
 * localStorage and the sync.
 */
const FILES = __FILES__
const CACHE = 'app-__VERSION__'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(['/', ...FILES]))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((name) => name.startsWith('app-') && name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  )
})

/**
 * The page on the phone goes first: all its files are here too, so it opens at once, whatever the signal. A new version comes in
 * as a new worker with its own files, and the app then reloads by itself (useFreshBuild.ts).
 */
async function page(event) {
  const own = await caches.match('/', { cacheName: CACHE })
  if (!own) return fetch(event.request)
  event.waitUntil(renew(event.request, own.clone()).catch(() => undefined))
  return own
}

const filesOf = (html) => (html.match(/\/assets\/[\w.-]+/g) ?? []).sort().join()

/** Same files but another page (its headers, or a picture inside it): kept for the next start. */
async function renew(request, own) {
  const fresh = await fetch(request)
  if (fresh.status !== 200) return
  const copy = fresh.clone()
  if (filesOf(await fresh.text()) !== filesOf(await own.text())) return
  await (await caches.open(CACHE)).put('/', copy)
}

/** Files with a hash in their name never change: once here, they stay good. */
async function asset(request) {
  const known = await caches.match(request.url)
  if (known) return known
  const response = await fetch(request)
  if (response.status === 200) {
    const copy = response.clone()
    void caches.open(CACHE).then((cache) => cache.put(request.url, copy)).catch(() => undefined)
  }
  return response
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (request.mode === 'navigate' && url.pathname === '/') event.respondWith(page(event))
  else if (url.pathname.startsWith('/assets/')) event.respondWith(asset(request))
})

/** The server sends { title, body, url, tag }; `url` is a screen of the app (#/plan). */
self.addEventListener('push', (event) => {
  let message = {}
  try {
    message = event.data?.json() ?? {}
  } catch {
    message = { body: event.data?.text() }
  }
  event.waitUntil(
    self.registration.showNotification(message.title || 'Workout tracker', {
      body: message.body || '',
      tag: message.tag || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/favicon.png',
      data: { url: message.url || '#/' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL(event.notification.data?.url || '#/', self.registration.scope)
  if (target.origin !== self.location.origin) return
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
      const open = windows[0]
      if (!open) return self.clients.openWindow(target.href)
      await open.focus()
      return open.navigate(target.href)
    }),
  )
})
