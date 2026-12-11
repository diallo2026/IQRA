/* IQRA — service worker. Incrémenter CACHE_VERSION à chaque livraison. */
const CACHE_VERSION = 'iqra-v7-20261211';
const CACHE_EXT = 'iqra-ext-v1';                         // bibliothèques Firebase et polices : gardées hors connexion
const COQUILLE = ['./', 'index.html', 'manifest.json', 'icon-192.png', 'icon-512.png', 'icon-maskable-192.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'favicon.png'];
// Messages vocaux des rappels (voix off naturelle) : disponibles même sans Internet
const VOIX = ['voix/homme/test.mp3', 'voix/homme/pr_fajr.mp3', 'voix/homme/pr_dhuhr.mp3', 'voix/homme/pr_asr.mp3', 'voix/homme/pr_maghrib.mp3', 'voix/homme/pr_isha.mp3', 'voix/homme/rev.mp3', 'voix/homme/rev_app.mp3', 'voix/homme/rev_res.mp3', 'voix/homme/rev_app_res.mp3', 'voix/homme/adh_matin.mp3', 'voix/homme/adh_soir.mp3', 'voix/homme/emp_cours.mp3', 'voix/homme/emp_restitution.mp3', 'voix/homme/emp_reunion.mp3', 'voix/homme/emp_autre.mp3', 'voix/femme/test.mp3', 'voix/femme/pr_fajr.mp3', 'voix/femme/pr_dhuhr.mp3', 'voix/femme/pr_asr.mp3', 'voix/femme/pr_maghrib.mp3', 'voix/femme/pr_isha.mp3', 'voix/femme/rev.mp3', 'voix/femme/rev_app.mp3', 'voix/femme/rev_res.mp3', 'voix/femme/rev_app_res.mp3', 'voix/femme/adh_matin.mp3', 'voix/femme/adh_soir.mp3', 'voix/femme/emp_cours.mp3', 'voix/femme/emp_restitution.mp3', 'voix/femme/emp_reunion.mp3', 'voix/femme/emp_autre.mp3'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE_VERSION).then(c => c.addAll(COQUILLE).then(() => c.addAll(VOIX))).catch(() => {})); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE_VERSION && x !== CACHE_EXT).map(x => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (/^https:\/\/www\.gstatic\.com\/firebasejs\//.test(req.url) || /^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(req.url)) {
    e.respondWith(caches.open(CACHE_EXT).then(c => c.match(req).then(r => r || fetch(req).then(n => { if (n.ok || n.type === 'opaque') c.put(req, n.clone()); return n; }))));
    return;
  }
  if (url.origin !== location.origin) return;           // base Firebase, audio du Coran, texte : jamais interceptés ici
  if (/\.mp4$/i.test(url.pathname) || url.pathname.includes('/videos/')) return;   // vidéos d'aide : lues directement, jamais stockées
  if (url.pathname.includes('/voix/')) {                 // messages vocaux : cache d'abord
    e.respondWith(caches.match(req, { ignoreSearch: true }).then(r => r || fetch(req).then(n => { if (n.ok) { const c2 = n.clone(); caches.open(CACHE_VERSION).then(c => c.put(req, c2)); } return n; })));
    return;
  }
  e.respondWith(fetch(req).then(r => { if (r.ok && r.status === 200) { const copie = r.clone(); caches.open(CACHE_VERSION).then(c => c.put(req, copie)); } return r; })
    .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
});
self.addEventListener('notificationclick', e => {
  e.notification.close(); const vue = e.notification.data && e.notification.data.vue;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => {
    const c = l.find(x => 'focus' in x); if (c) { c.focus(); if (vue) c.postMessage({ vue }); return; }
    return self.clients.openWindow('./index.html');
  }));
});
