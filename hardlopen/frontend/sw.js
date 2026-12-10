// App-shell-cache: de app zelf werkt daarmee volledig offline. /api/* wordt
// nooit gecachet; data en synchronisatie regelt js/storage.js + js/api.js.
// __CACHE_VERSION__ vervangt de server door een hash van de app-shell
// (zie server.js), zodat elke deploy automatisch een nieuwe cache oplevert.
const CACHE_NAME = 'hardlopen-shell-__CACHE_VERSION__';
const SHELL_FILES = [
  './',
  './index.html',
  './css/style.css',
  './js/workout.js',
  './js/stats.js',
  './js/weather.js',
  './js/routeplan.js',
  './js/zones.js',
  './js/coach.js',
  './js/progress.js',
  './js/analysis.js',
  './js/health.js',
  './js/storage.js',
  './js/api.js',
  './js/audio.js',
  './js/runner.js',
  './js/access.js',
  './js/app.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Netwerk eerst (zodat een update meteen doorkomt), cache als terugval
// zodra er geen bereik is.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.includes('/api/')) return;
  event.respondWith(
    // `no-cache`: altijd bij de server navragen (ETag), nooit een verouderd
    // bestand uit de HTTP-cache. Niet bij navigatie: daar mag geen RequestInit
    // bij (die wordt door de server al met max-age=0 gestuurd).
    (event.request.mode === 'navigate' ? fetch(event.request) : fetch(event.request, { cache: 'no-cache' }))
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(event.request, { ignoreSearch: true }).then((hit) => hit || (event.request.mode === 'navigate' ? caches.match('./index.html') : undefined))
      )
  );
});

// Pushmeldingen van de server (herinneringen, weekplanning, belasting).
// De inhoud is JSON: { title, body, url, tag }; `url` is relatief (#/...).
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Hardlopen', {
      body: data.body || '',
      tag: data.tag || undefined,
      icon: './icons/icon-192.png',
      badge: './icons/favicon.png',
      data: { url: data.url || './' },
    })
  );
});

// Tik op een melding: open (of focus) de app op het juiste scherm.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || './', self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url.startsWith(self.registration.scope));
      if (open) return open.focus().then((c) => (c && 'navigate' in c ? c.navigate(target) : c));
      return self.clients.openWindow(target);
    })
  );
});
