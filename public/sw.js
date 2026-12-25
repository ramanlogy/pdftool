// Offline cache. Bump VERSION on every release so users get the new files.
const VERSION = 'coffee-with-tools-v7';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'more.js', 'extra/images.js', 'extra/media.js', 'extra/data.js', 'icons.js', 'sound.js', 'icon.svg', 'fonts/anybody.woff2', 'fonts/anybody-ext.woff2', 'fonts/familjen.woff2', 'fonts/familjen-ext.woff2', 'manifest.webmanifest',
  'vendor/pdf-lib.min.js', 'vendor/pdf.min.mjs', 'vendor/pdf.worker.min.mjs', 'vendor/fflate.mjs',
  'vendor/marked.mjs', 'vendor/purify.mjs', 'vendor/gifenc.mjs', 'vendor/qrcode.mjs', 'vendor/barcode.js'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // network first, so updates show at once; cache when offline
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
