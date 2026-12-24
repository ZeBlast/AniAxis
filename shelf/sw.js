// Keeps the app itself openable offline. Data from AniList and TMDB is never cached here.
const CACHE = 'shelf-shell-v1';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'api.js', 'model.js', 'store.js', 'sky.js', 'icon.svg', 'tmdb.svg',
  'manifest.webmanifest', '../fonts/manrope-latin-wght-normal.woff2', '../fonts/cormorant-latin-wght-italic.woff2'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('fetch', e => {
  const { request } = e;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  // Network first, so an update shows on the next visit.
  e.respondWith(fetch(request.url, { cache: 'no-cache' }).then(response => {
    if (response.ok) { const copy = response.clone(); caches.open(CACHE).then(c => c.put(request, copy)); }
    return response;
  }).catch(() => caches.match(request, { ignoreSearch: true }).then(hit => hit || Response.error())));
});
