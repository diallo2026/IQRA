/* IQRA — service worker. Incrémenter CACHE_VERSION à chaque livraison. */
const CACHE_VERSION = 'iqra-v5-20261209';
const CACHE_EXT = 'iqra-ext-v1';                         // bibliothèques Firebase et polices : gardées hors connexion
const COQUILLE = ['./', 'index.html', 'manifest.json', 'icon-192.png', 'icon-512.png', 'icon-maskable-192.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'favicon.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE_VERSION).then(c => c.addAll(COQUILLE)).catch(() => {})); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE_VERSION && x !== CACHE_EXT).map(x => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Bibliothèques Firebase (www.gstatic.com/firebasejs) et polices : cache d'abord, pour ouvrir l'application sans Internet
  if (/^https:\/\/www\.gstatic\.com\/firebasejs\//.test(req.url) || /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(req.url)) {
    e.respondWith(caches.open(CACHE_EXT).then(c => c.match(req).then(r => r || fetch(req).then(n => { if (n.ok || n.type === 'opaque') c.put(req, n.clone()); return n; }))));
    return;
  }
  if (url.origin !== location.origin) return;           // base Firebase, audio, texte du Coran : jamais interceptés ici
  // Réseau d'abord : toute nouvelle version déployée arrive immédiatement sur l'appareil
  e.respondWith(fetch(req).then(r => { if (r.ok) { const copie = r.clone(); caches.open(CACHE_VERSION).then(c => c.put(req, copie)); } return r; })
    .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
// Toucher une notification de rappel : ouvre IQRA sur le bon écran
self.addEventListener('notificationclick', e => {
  e.notification.close(); const vue = e.notification.data && e.notification.data.vue;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => {
    const c = l.find(x => 'focus' in x); if (c) { c.focus(); if (vue) c.postMessage({ vue }); return; }
    return self.clients.openWindow('./index.html');
  }));
});
