// Offline cache. Bump VERSION on every deploy so phones pick up the new files.
const VERSION = 'v5';
const CACHE = `sudoku-${VERSION}`;
const FILES = [
  './', 'index.html', 'css/app.css', 'js/app.js', 'js/engine.js', 'js/profiles.js', 'js/kitchen.js', 'js/boot.js', 'js/config.js', 'js/merge.js',
  'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
// Network first (so updates arrive when online), cache fallback (offline).
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});
