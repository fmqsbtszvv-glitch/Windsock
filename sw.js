// Lets the app open without a connection. Weather is never stored here.
// Bump VERSION whenever a file changes, so phones pick up the new copy.
const VERSION = 'windsock-v2.0';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/main.js', 'js/world.js', 'js/sock.js', 'js/airfield.js', 'js/look.js', 'js/shaders.js',
  'js/wind.js', 'js/weather.js', 'js/sun.js', 'js/compass.js', 'js/haptics.js', 'js/settings.js', 'js/ui.js',
  'vendor/three.min.js', 'vendor/declination.js',
  'fonts/b612-latin-400-normal.woff2', 'fonts/b612-latin-700-normal.woff2',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(VERSION)
      .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  // Other apps on this github.io address have caches too. Only clear our own.
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('windsock-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  e.respondWith(
    caches.open(VERSION).then((c) => c.match(e.request, { ignoreSearch: true })).then((hit) => hit ?? fetch(e.request)),
  );
});
