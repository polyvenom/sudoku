// Offline cache. Bump VERSION on every deploy so phones pick up the new files.
const VERSION = 'v19'; // keep in step with APP_VERSION in js/config.js
// Live and dev share one origin, so cache names carry the scope and each only clears its own.
const SCOPE = self.registration.scope;
const CACHE = `sudoku-${VERSION}-${SCOPE}`;
const FILES = [
  './', 'index.html', 'css/app.css', 'js/app.js', 'js/engine.js', 'js/profiles.js', 'js/kitchen.js', 'js/boot.js', 'js/config.js', 'js/merge.js', 'js/kitchen-core.js', 'js/hints.js', 'js/diag.js', 'js/kitchen2.js', 'js/kitchen2-core.js', 'js/buraco.js', 'js/buraco-core.js', 'css/buraco.css', 'assets/kitchen2/chars/chef_m_a.webp',
  'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'assets/kitchen/apple.webp', 'assets/kitchen/broccoli.webp', 'assets/kitchen/burger.webp', 'assets/kitchen/caterpillar.webp', 'assets/kitchen/chef.webp', 'assets/kitchen/cherry.webp', 'assets/kitchen/chick.webp', 'assets/kitchen/crab.webp', 'assets/kitchen/croc.webp', 'assets/kitchen/egg.webp', 'assets/kitchen/explorer.webp', 'assets/kitchen/frog.webp', 'assets/kitchen/kitty.webp', 'assets/kitchen/mangosteen.webp', 'assets/kitchen/nachos.webp', 'assets/kitchen/pie.webp', 'assets/kitchen/piglet.webp', 'assets/kitchen/popcorn.webp', 'assets/kitchen/sloth.webp', 'assets/kitchen/snocone.webp', 'assets/kitchen/squid.webp', 'assets/kitchen/taco.webp', 'assets/kitchen/waffle.webp', 'assets/kitchen/yogafrog.webp', 'assets/kitchen/sign-open.webp', 'assets/kitchen/plant.webp', 'assets/kitchen/stool.webp', 'assets/fonts/fredoka.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && (k.endsWith(`-${SCOPE}`) || /^sudoku-v\d+$/.test(k))).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
// Network first (so updates arrive when online), cache fallback (offline).
// Only the app's own files. Save-server calls must always go to the network, never the cache.
// cache: 'no-cache' makes the browser check GitHub for a newer file every time (cheap 304 if unchanged).
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  const fresh = e.request.mode === 'navigate'
    ? new Request(url.href, { cache: 'no-cache', credentials: 'same-origin' })
    : new Request(e.request, { cache: 'no-cache' });
  e.respondWith(
    fetch(fresh)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true })),
  );
});
