/**
 * Lets the app start without internet and shows push messages. The build fills in the two constants below and
 * writes this to /sw.js (vite.config.ts), so every build has its own cache. Data is not its business: /api is never touched, that is up to
 * localStorage and the sync.
 */
const FILES = __FILES__
const CACHE = 'app-__VERSION__'
/** With one bar of signal a request can hang for a minute; the app on the phone is then the better answer. */
const PATIENCE = 4000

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
      .then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  )
})

/** The page comes from the server whenever that answers, so an update is never held back. */
async function page(request) {
  const own = await caches.match('/', { cacheName: CACHE })
  if (!own) return fetch(request)
  const answer = fetch(request).catch(() => null)
  const first = await Promise.race([answer, new Promise((resolve) => setTimeout(resolve, PATIENCE, null))])
  return first && first.status < 500 ? first : own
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
  if (request.mode === 'navigate' && url.pathname === '/') event.respondWith(page(request))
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
