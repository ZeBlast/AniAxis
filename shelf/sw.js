// Orrery moved to https://zeblast.github.io/Orrery/. This replaces the old offline worker:
// it clears the old app's cache and removes itself. Saved libraries are not touched.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('shelf-shell')) await caches.delete(key);
  await self.registration.unregister();
  for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url);
})()));
