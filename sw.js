/* IQRA — service worker. Incrémenter CACHE_VERSION à chaque livraison. */
const CACHE_VERSION = 'iqra-v23-20261224';
const CACHE_EXT = 'iqra-ext-v1';                         // bibliothèques Firebase et polices : gardées hors connexion
const COQUILLE = ['./', 'index.html', 'manifest.json', 'icon-192.png', 'icon-512.png', 'icon-maskable-192.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'favicon.png'];
// Messages vocaux des rappels (voix off naturelle) : disponibles même sans Internet
const VOIX = ['voix/homme/test.mp3', 'voix/homme/pr_fajr.mp3', 'voix/homme/pr_dhuhr.mp3', 'voix/homme/pr_asr.mp3', 'voix/homme/pr_maghrib.mp3', 'voix/homme/pr_isha.mp3', 'voix/homme/rev.mp3', 'voix/homme/rev_app.mp3', 'voix/homme/rev_res.mp3', 'voix/homme/rev_app_res.mp3', 'voix/homme/adh_matin.mp3', 'voix/homme/adh_soir.mp3', 'voix/homme/emp_cours.mp3', 'voix/homme/emp_restitution.mp3', 'voix/homme/emp_reunion.mp3', 'voix/homme/emp_autre.mp3', 'voix/femme/test.mp3', 'voix/femme/pr_fajr.mp3', 'voix/femme/pr_dhuhr.mp3', 'voix/femme/pr_asr.mp3', 'voix/femme/pr_maghrib.mp3', 'voix/femme/pr_isha.mp3', 'voix/femme/rev.mp3', 'voix/femme/rev_app.mp3', 'voix/femme/rev_res.mp3', 'voix/femme/rev_app_res.mp3', 'voix/femme/adh_matin.mp3', 'voix/femme/adh_soir.mp3', 'voix/femme/emp_cours.mp3', 'voix/femme/emp_restitution.mp3', 'voix/femme/emp_reunion.mp3', 'voix/femme/emp_autre.mp3', 'voix/homme/adh_matin_lu.mp3', 'voix/homme/adh_soir_lu.mp3', 'voix/femme/adh_matin_lu.mp3', 'voix/femme/adh_soir_lu.mp3'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE_VERSION).then(c => c.addAll(COQUILLE).then(() => Promise.all(VOIX.map(v => c.add(v).catch(() => { }))))).catch(() => {})); });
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
/* ---------- Rappels application fermée (notifications web) ----------
   Le service « Rappels IQRA » envoie un signal à l'heure du rappel ; le texte du rappel est lu ici,
   dans la liste enregistrée par IQRA sur l'appareil (rien de personnel ne passe par le service). */
function kv(cle, valeur) {               // lecture (valeur absente) ou écriture d'une clé de la mémoire locale d'IQRA
  return new Promise(res => {
    let o; try { o = indexedDB.open('iqra', 2); } catch (e) { return res(null); }
    o.onupgradeneeded = () => { const db = o.result; if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv'); if (!db.objectStoreNames.contains('audio')) db.createObjectStore('audio'); };
    o.onerror = () => res(null);
    o.onsuccess = () => {
      const db = o.result;
      try {
        const lire = valeur === undefined, t = db.transaction('kv', lire ? 'readonly' : 'readwrite'), st = t.objectStore('kv');
        let r = null;
        if (lire) { const q = st.get(cle); q.onsuccess = () => { r = q.result; }; } else { st.put(valeur, cle); r = true; }
        t.oncomplete = () => { db.close(); res(r); };
        t.onerror = t.onabort = () => { db.close(); res(null); };
      } catch (e) { db.close(); res(null); }
    };
  });
}
async function rappelsDus() {
  const now = Date.now(), plan = await kv('rappels_push'), vus = (await kv('rappels_vus')) || [];
  const dus = ((plan && plan.evts) || []).filter(x => x.at <= now + 35000 && x.at >= now - 20 * 60000 && !vus.includes(x.id + '@' + x.at));
  const ouverts = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const c of ouverts) { try { c.postMessage({ verifierRappels: true }); } catch (e) { } }   // IQRA ouverte (même en arrière-plan) exécute aussitôt ses rappels
  const visible = ouverts.some(c => c.visibilityState === 'visible');
  if (visible && dus.length) {               // IQRA est à l'écran : elle affiche et dit elle-même le rappel
    await kv('rappels_vus', vus.concat(dus.map(x => x.id + '@' + x.at)).slice(-300)); return;
  }
  if (!dus.length) {
    if (visible) return;
    return self.registration.showNotification('IQRA', { body: 'Vous avez un rappel : ouvrez IQRA.', icon: 'icon-192.png', tag: 'iqra-rappel', data: {} });
  }
  for (const x of dus.slice(0, 3)) {
    const ecoute = x.type === 'adhkar' || x.type === 'revision';   // invocations, leçon : « Écouter » ouvre IQRA et lance la lecture
    await self.registration.showNotification(x.titre, { body: x.texte, icon: 'icon-192.png', badge: 'icon-192.png', tag: x.id + '@' + x.at, renotify: true, requireInteraction: true, silent: false, vibrate: [600, 300, 600, 300, 600, 300, 1200], actions: ecoute ? [{ action: 'ecouter', title: '▶️ Écouter' }] : [], data: { vue: x.vue, rappel: x } });
  }
  await kv('rappels_vus', vus.concat(dus.map(x => x.id + '@' + x.at)).slice(-300));
}
/* Appel ou leçon vocale qui arrive : le service envoie un signal vide ; on lit ici le signal de l'élève
   dans la base (iqra_centres/<centre>/signaux/<élève>), puis on montre la sonnerie ou la nouvelle leçon. */
async function signalRecu() {
  let p = await kv('rappels_push'); if (!p || !p.db || !p.cid || !p.eid) { const a = await kv('appels_push'); p = a && a.db && a.cid && a.cle ? { db: a.db, cid: a.cid, eid: a.cle } : null; }
  if (!p) return false;
  let s = null;
  for (let i = 0; i < 3 && !s; i++) {   // le réseau d'un téléphone qui se réveille met parfois une seconde à revenir
    try { const r = await fetch(`${p.db}/iqra_centres/${encodeURIComponent(p.cid)}/signaux/${encodeURIComponent(p.eid)}.json`, { cache: 'no-store' }); if (r.ok) { s = await r.json(); break; } } catch (e) { }
    await new Promise(r => setTimeout(r, 1200));
  }
  if (s === null) return false;
  if (!s || !s.type) return false;
  const ouverts = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  if (ouverts.some(c => c.visibilityState === 'visible')) return true;     // IQRA est à l'écran : elle sonne elle-même
  if (s.type === 'appel') {
    const tag = 'iqra-appel-' + s.id, ouvertes = await self.registration.getNotifications({ tag });
    if (s.repondu || s.refuse) { ouvertes.forEach(n => n.close()); return true; }          // réponse (ou refus) sur un appareil
    if (s.fini || s.manque || Date.now() - s.at > 5 * 60000) {                             // l'appelant a raccroché : l'appareil arrête de sonner (horloges tolérées)
      if (Date.now() - s.at > 6 * 3600e3) { ouvertes.forEach(n => n.close()); return true; }
      await self.registration.showNotification(`📞 Appel manqué de ${s.de}`, { body: (s.media === 'video' ? 'Appel vidéo' : 'Appel audio') + (s.titre ? ' · ' + s.titre : ''), icon: 'icon-192.png', badge: 'icon-192.png', tag, renotify: false, silent: true, requireInteraction: false, data: { vue: p.eid === 'f' || String(p.eid).startsWith('p_') ? 'appels' : 'e_appeler' } });
      return true;
    }
    /* il sonne : chaque nouveau signal du service (toutes les 6 s) refait sonner et vibrer, comme WhatsApp */
    await self.registration.showNotification(`📞 ${s.de} vous appelle`, { body: (s.media === 'video' ? '🎥 Appel vidéo' : '🎧 Appel audio') + (s.titre ? ' · ' + s.titre : ''), icon: 'icon-192.png', badge: 'icon-192.png', tag, renotify: true, requireInteraction: true, silent: false,
      vibrate: [1000, 500, 1000, 500, 1000, 500, 1000], actions: [{ action: 'repondre', title: '📞 Répondre' }, { action: 'refuser', title: '✕ Refuser' }], data: { appel: s.id, video: s.media === 'video', cid: p.cid, db: p.db, cle: p.eid } });
    return true;
  }
  if (s.type === 'message' && Date.now() - s.at < 24 * 3600e3) {
    await self.registration.showNotification(s.titre || 'IQRA', { body: s.texte || '', icon: 'icon-192.png', badge: 'icon-192.png', tag: 'iqra-msg-' + s.id, data: { vue: s.vue || 'e_paiements' } });
    return true;
  }
  if (s.type === 'lecon' && Date.now() - s.at < 6 * 3600e3) {
    await self.registration.showNotification(`🎙️ Nouvelle leçon de ${s.de}`, { body: s.titre || 'Une leçon vocale vous attend dans IQRA.', icon: 'icon-192.png', badge: 'icon-192.png', tag: 'iqra-lecon-' + s.id, data: { vue: 'e_lecon' } });
    return true;
  }
  return false;
}
self.addEventListener('message', e => {
  const id = e.data && e.data.fermerAppel; if (id === undefined) return;
  e.waitUntil(self.registration.getNotifications().then(l => l.filter(n => n.tag && n.tag.startsWith('iqra-appel-') && (!id || n.tag === 'iqra-appel-' + id) && n.data && n.data.appel).forEach(n => n.close())));
});
/* « Refuser » depuis la notification : écrit le refus dans la base sans ouvrir IQRA */
async function refuserDepuisNotification(d) {
  if (!d || !d.db || !d.cid || !d.appel) return;
  const base = d.db.replace(/\/+$/, ''), le = new Date().toISOString();
  try {
    await fetch(`${base}/iqra_centres/${encodeURIComponent(d.cid)}/signaux/${encodeURIComponent(d.cle)}.json`, { method: 'PATCH', body: JSON.stringify({ refuse: true }) });
    await fetch(`${base}/iqra_audio/${encodeURIComponent(d.cid)}/_appels/${encodeURIComponent(d.appel)}/refus/sw_${encodeURIComponent(d.cle)}.json`, { method: 'PUT', body: JSON.stringify({ cle: d.cle, le }) });
  } catch (e) { }
}
/* l'appel arrive DANS la notification (chiffré par le service « Rappels IQRA ») : le téléphone sonne aussitôt, sans lire la base */
async function sonneriePush(d) {
  const ouverts = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const c of ouverts) { try { c.postMessage({ appelPush: d }); } catch (e) { } }   // IQRA ouverte en arrière-plan : elle relit l'appel
  const tag = 'iqra-appel-' + d.id, p = (await kv('appels_push')) || {}, cle = String(d.ident || '').split(':')[1] || p.cle || '';
  if (d.t === 'test') return self.registration.showNotification('📞 Essai IQRA réussi', { body: 'Cet appareil sonnera pour les appels, même quand IQRA est fermée.', icon: 'icon-192.png', badge: 'icon-192.png', tag: 'iqra-essai', renotify: true, requireInteraction: true, silent: false, vibrate: [1000, 500, 1000, 500, 1000], data: { vue: 'appels' } });
  if (d.t === 'fin') {
    const l = await self.registration.getNotifications({ tag });
    if (!l.length && ouverts.some(c => c.visibilityState === 'visible')) return;
    return self.registration.showNotification(`📞 Appel manqué de ${d.de || 'IQRA'}`, { body: (d.media === 'video' ? 'Appel vidéo' : 'Appel audio') + (d.titre ? ' · ' + d.titre : ''), icon: 'icon-192.png', badge: 'icon-192.png', tag, renotify: false, silent: true, data: { vue: cle === 'f' || cle.startsWith('p_') ? 'appels' : 'e_appeler' } });
  }
  if (ouverts.some(c => c.visibilityState === 'visible')) return;   // IQRA est à l'écran : elle sonne elle-même
  /* déjà décroché, refusé ou terminé ? (lecture rapide de la base, sans bloquer la sonnerie si le réseau tarde) */
  if (p.db && d.cid && cle) {
    try {
      const ac = new AbortController(), t = setTimeout(() => ac.abort(), 2500);
      const r = await fetch(`${p.db}/iqra_centres/${encodeURIComponent(d.cid)}/signaux/${encodeURIComponent(cle)}.json`, { cache: 'no-store', signal: ac.signal }); clearTimeout(t);
      const s = r.ok ? await r.json() : null;
      if (s && s.id === d.id && (s.repondu || s.refuse)) { (await self.registration.getNotifications({ tag })).forEach(n => n.close()); return self.registration.showNotification('IQRA', { body: 'Appel pris sur un autre appareil.', tag, silent: true, icon: 'icon-192.png' }); }
      if (s && s.id === d.id && (s.fini || s.manque)) return self.registration.showNotification(`📞 Appel manqué de ${d.de || 'IQRA'}`, { body: d.titre || '', icon: 'icon-192.png', badge: 'icon-192.png', tag, silent: true, data: { vue: 'e_appeler' } });
    } catch (e) { }
  }
  return self.registration.showNotification(`📞 ${d.de || 'IQRA'} vous appelle`, { body: (d.media === 'video' ? '🎥 Appel vidéo' : '🎧 Appel audio') + (d.titre ? ' · ' + d.titre : ''), icon: 'icon-192.png', badge: 'icon-192.png', tag, renotify: true, requireInteraction: true, silent: false,
    vibrate: [1000, 500, 1000, 500, 1000, 500, 1000], actions: [{ action: 'repondre', title: '📞 Répondre' }, { action: 'refuser', title: '✕ Refuser' }], data: { appel: d.id, video: d.media === 'video', cid: d.cid, db: p.db, cle } });
}
self.addEventListener('push', e => {
  let d = null; try { d = e.data ? e.data.json() : null; } catch (er) { d = null; }
  if (d && d.t && d.id) { e.waitUntil(sonneriePush(d).catch(() => self.registration.showNotification('📞 Appel IQRA', { body: 'Touchez pour ouvrir IQRA.', icon: 'icon-192.png', tag: 'iqra-appel', requireInteraction: true }))); return; }
  e.waitUntil(signalRecu().then(vu => vu ? null : rappelsDus()).catch(() => rappelsDus()));
});
/* le serveur de notifications a changé l'abonnement : l'appareil se réabonne seul et reste joignable */
self.addEventListener('pushsubscriptionchange', e => {
  e.waitUntil((async () => {
    const ps = await kv('push_service'), ap = await kv('appels_push'); if (!ps || !ps.svc || !ps.cle) return;
    const k = Uint8Array.from(atob(ps.cle.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - ps.cle.length % 4) % 4)), c => c.charCodeAt(0));
    const sub = e.newSubscription || await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k });
    if (ap && ap.cid && ap.cle) await fetch(ps.svc + '/joignable', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ abonnement: sub.toJSON(), ident: ap.cid + ':' + ap.cle }) });
  })().catch(() => { }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close(); const d = e.notification.data || {}, vue = d.vue, rappel = d.rappel, appel = d.appel;
  if (e.action === 'refuser' && appel) { e.waitUntil(refuserDepuisNotification(d)); return; }
  const video = !!(appel && d.video && e.action !== 'audio');
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => {
    const c = l.find(x => 'focus' in x);
    if (c) { c.focus(); c.postMessage(appel ? { appel, video } : rappel ? { rappel, lire: e.action === 'ecouter' } : { vue }); return; }
    return self.clients.openWindow('./index.html' + (appel ? '#appel=' + encodeURIComponent(appel) + (video ? ':v' : '') : rappel ? '#rappel=' + encodeURIComponent(JSON.stringify({ id: rappel.id, at: rappel.at, type: rappel.type, moment: rappel.moment, vue: rappel.vue })) : ''));
  }));
});
