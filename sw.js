/* IQRA — service worker. Incrémenter CACHE_VERSION à chaque livraison. */
const CACHE_VERSION = 'iqra-v3-20261209';
const COQUILLE = ['manifest.json', 'icon-192.png', 'icon-512.png', 'icon-maskable-192.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'favicon.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE_VERSION).then(c => c.addAll(COQUILLE)).catch(() => {})); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE_VERSION).map(x => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;           // Firebase, audio, texte du Coran : jamais mis en cache ici
  // Réseau d'abord : toute nouvelle version déployée arrive immédiatement sur l'appareil
  e.respondWith(fetch(req).then(r => { if (r.ok) { const copie = r.clone(); caches.open(CACHE_VERSION).then(c => c.put(req, copie)); } return r; })
    .catch(() => caches.match(req).then(r => r || caches.match('index.html'))));
});
