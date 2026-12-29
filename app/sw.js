/* Baklava United FC PWA service worker */
const VERSION = 'baklava-pwa-1798546629652';
const BASE = '/BaklavaUnitedFC/app';
const INDEX = self.location.origin + BASE + '/index.html';
const PRECACHE = [
  "/BaklavaUnitedFC/app/",
  "/BaklavaUnitedFC/app/index.html",
  "/BaklavaUnitedFC/app/manifest.webmanifest",
  "/BaklavaUnitedFC/app/icons/icon-192.png",
  "/BaklavaUnitedFC/app/icons/icon-512.png",
  "/BaklavaUnitedFC/app/icons/apple-touch-icon.png",
  "/BaklavaUnitedFC/app/_expo/static/js/web/__expo-metro-runtime-a75cbb0a3bb0b930e7b6db73a09a7b53.js",
  "/BaklavaUnitedFC/app/_expo/static/js/web/__common-ac4bbdaba307fe28e41b5e41d5901e87.js",
  "/BaklavaUnitedFC/app/_expo/static/js/web/entry-a191bc471e468a81294e5d74ccbcbfae.js",
  "/BaklavaUnitedFC/app/favicon.ico"
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('baklava-pwa-') && key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname !== BASE && !url.pathname.startsWith(BASE + '/')) return;

  // Let the browser load navigations from the network; the asset cache handles static files.
  if (request.mode === 'navigate') return;

  const networkFirst = request.destination === 'script' || request.destination === 'style';
  if (networkFirst) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request)),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
