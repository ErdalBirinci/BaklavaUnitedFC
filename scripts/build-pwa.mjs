import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'dist', 'pwa');
const base = '/BaklavaUnitedFC/app';
const theme = '#0B110D';

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

console.log('Exporting Expo web build for GitHub Pages...');
run('npx', ['expo', 'export', '--platform', 'web', '--output-dir', 'dist/pwa']);

const indexPath = path.join(outDir, 'index.html');
if (!fs.existsSync(indexPath)) {
  throw new Error('Expo web export did not create index.html');
}

// Generate PWA icons from the existing app icon.
const iconsDir = path.join(outDir, 'icons');
fs.mkdirSync(iconsDir, { recursive: true });
const sourceIcon = path.join(root, 'assets', 'icon.png');
for (const [size, name] of [
  [180, 'apple-touch-icon.png'],
  [192, 'icon-192.png'],
  [512, 'icon-512.png'],
]) {
  await sharp(sourceIcon).resize(size, size, { fit: 'cover' }).png().toFile(path.join(iconsDir, name));
}

let html = fs.readFileSync(indexPath, 'utf8');

html = html.replace('<html lang="en">', '<html lang="tr">');
html = html.replace(
  '<meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />',
  '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />\n    <meta name="description" content="Baklava United FC — özel davetli fantasy futbol ligi." />',
);
html = html.replace(
  '<meta name="theme-color" content="#0B110D">',
  `<meta name="theme-color" content="${theme}">
    <meta name="application-name" content="Baklava United FC" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-title" content="Baklava United" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="format-detection" content="telephone=no" />
    <link rel="manifest" href="${base}/manifest.webmanifest" />
    <link rel="apple-touch-icon" sizes="180x180" href="${base}/icons/apple-touch-icon.png" />`,
);

const pwaStyles = `
    <style id="baklava-pwa">
      html, body { background: ${theme}; overscroll-behavior-y: none; -webkit-tap-highlight-color: transparent; }
      body { margin: 0; }
      #root { width: 100%; max-width: 100%; margin: 0 auto; min-height: 100%; min-height: 100dvh; }
      @media (min-width: 720px) {
        body { background: radial-gradient(circle at 50% 0%, #172418 0%, #070b08 58%, #040604 100%); }
        #root {
          max-width: 560px;
          box-shadow: 0 0 0 1px rgba(216, 180, 90, 0.14), 0 24px 80px rgba(0, 0, 0, 0.55);
        }
      }
      @media (min-width: 1100px) {
        #root { max-width: 640px; }
      }
    </style>`;

html = html.replace('</head>', `${pwaStyles}\n  </head>`);

// GitHub Pages returns 404.html for deep links. The 404 page saves the requested
// path and returns to the app base; restore that path before Expo Router starts.
const deepLinkScript = `
    <script id="baklava-deeplink">
      (function () {
        try {
          var raw = sessionStorage.getItem('baklava-deeplink');
          if (!raw) return;
          sessionStorage.removeItem('baklava-deeplink');
          var entry = JSON.parse(raw);
          var path = typeof entry === 'string' ? entry : entry.path;
          var at = typeof entry === 'string' ? Date.now() : entry.at;
          var base = '${base}';
          var onBase = location.pathname === base || location.pathname === base + '/';
          if (typeof path !== 'string' || path.indexOf(base + '/') !== 0) return;
          if (Math.abs(Date.now() - at) > 30000 || !onBase) return;
          history.replaceState(null, '', path);
        } catch (error) {}
      })();
    </script>`;
html = html.replace('</head>', `${deepLinkScript}\n  </head>`);
html = html.replace(
  '</body>',
  `  <script>
    if ('serviceWorker' in navigator) {
      var hadController = Boolean(navigator.serviceWorker.controller);
      var reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (!hadController || reloading) return;
        reloading = true;
        window.location.reload();
      });
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('${base}/sw.js', { scope: '${base}/', updateViaCache: 'none' }).then(function (registration) {
          registration.update().catch(function () {});
        }).catch(function () {});
      });
    }
  </script>
</body>`,
);
fs.writeFileSync(indexPath, html);

const manifest = {
  name: 'Baklava United FC',
  short_name: 'Baklava United',
  description: 'Baklava United FC — özel davetli fantasy futbol ligi.',
  lang: 'tr',
  dir: 'ltr',
  start_url: `${base}/`,
  scope: `${base}/`,
  display: 'standalone',
  orientation: 'portrait-primary',
  background_color: theme,
  theme_color: theme,
  icons: [
    { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};
fs.writeFileSync(path.join(outDir, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2));

// Precache the app shell and initial JS bundles; route chunks and assets are cached at runtime.
const scriptSources = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map((match) => match[1]);
const prerender = [...html.matchAll(/<link[^>]+href="([^"]+\.(?:css|ico|png))"/g)]
  .map((match) => match[1])
  .filter((href) => href.startsWith('/'));
const precache = [
  ...new Set([
    `${base}/`,
    `${base}/index.html`,
    `${base}/manifest.webmanifest`,
    `${base}/icons/icon-192.png`,
    `${base}/icons/icon-512.png`,
    `${base}/icons/apple-touch-icon.png`,
    ...scriptSources,
    ...prerender,
  ]),
];

const version = `baklava-pwa-${Date.now()}`;
const sw = `/* Baklava United FC PWA service worker */
const VERSION = '${version}';
const BASE = '${base}';
const INDEX = self.location.origin + BASE + '/index.html';
const PRECACHE = ${JSON.stringify(precache, null, 2)};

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
`;
fs.writeFileSync(path.join(outDir, 'sw.js'), sw);

console.log(`PWA ready at dist/pwa (base ${base}/, ${precache.length} precached files, ${version}).`);
