/* =====================================================================================
   IQRA — service « Rappels IQRA » (Cloudflare Worker, offre gratuite)
   Envoie aux téléphones abonnés une notification (Web Push) à l'heure de chaque rappel :
   prières, invocations, révision, restitution, cours… programmés dans « Mon compagnon ».
   Le service garde seulement, pour chaque appareil, son adresse de notification et la liste des HEURES
   de ses rappels. Le texte du rappel (avec le nom de la personne) reste sur le téléphone.
   Installation : voir le guide fourni avec ce fichier (base D1 reliée sous le nom DB, déclencheur * * * * *).
   Il sert aussi à lire DANS IQRA les cours des savants (adresses /source et /fichier, plus bas).
   ===================================================================================== */
const ORIGINES = ['https://diallo2026.github.io'];   // site d'IQRA autorisé à s'abonner
const SUJET = 'https://diallo2026.github.io/IQRA/'; // identité du service auprès des serveurs de notification
const LOT = 40;                                      // notifications envoyées au plus par minute (offre gratuite)
const AVANCE = 30 * 1000;                            // un rappel part au plus 30 s avant son heure
const RETARD_MAX = 10 * 60 * 1000;                   // un rappel en retard de plus de 10 min n'est plus envoyé

const b64u = buf => { let s = ''; for (const o of new Uint8Array(buf)) s += String.fromCharCode(o); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const octets = s => new TextEncoder().encode(s);
let basePrete = false;

async function preparer(env) {
  if (!env.DB) throw new Error('BASE');
  if (basePrete) return;
  await env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS abonnes (endpoint TEXT PRIMARY KEY, quand TEXT NOT NULL, prochain INTEGER, maj INTEGER)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS abonnes_prochain ON abonnes(prochain)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS reglages (cle TEXT PRIMARY KEY, valeur TEXT)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS appelables (endpoint TEXT PRIMARY KEY, ident TEXT NOT NULL, maj INTEGER)'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS appelables_ident ON appelables(ident)'),
    /* nouvelle table (2026.12.20) : un appareil peut être joignable pour plusieurs comptes, avec les clés de chiffrement
       de son abonnement, pour envoyer l'appel DANS la notification (le téléphone sonne sans rien télécharger d'abord) */
    env.DB.prepare('CREATE TABLE IF NOT EXISTS joignables (endpoint TEXT NOT NULL, ident TEXT NOT NULL, p256dh TEXT, auth TEXT, maj INTEGER, PRIMARY KEY (endpoint, ident))'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS joignables_ident ON joignables(ident)')
  ]);
  basePrete = true;
}

/* clés VAPID du service : créées automatiquement au premier usage, puis gardées dans la base */
async function clesVapid(env) {
  let r = await env.DB.prepare("SELECT valeur FROM reglages WHERE cle = 'vapid'").first();
  if (!r) {
    const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const jwk = await crypto.subtle.exportKey('jwk', k.privateKey), pub = b64u(await crypto.subtle.exportKey('raw', k.publicKey));
    await env.DB.prepare("INSERT OR IGNORE INTO reglages (cle, valeur) VALUES ('vapid', ?)").bind(JSON.stringify({ jwk, pub })).run();
    r = await env.DB.prepare("SELECT valeur FROM reglages WHERE cle = 'vapid'").first();
  }
  return JSON.parse(r.valeur);
}

/* jeton signé pour un serveur de notification (Google, Mozilla, Apple…) : réutilisé pendant des heures */
async function jeton(env, cles, aud, cache) {
  if (cache[aud]) return cache[aud];
  const now = Math.floor(Date.now() / 1000);
  const lig = await env.DB.prepare('SELECT valeur FROM reglages WHERE cle = ?').bind('jwt:' + aud).first();
  if (lig) { const j = JSON.parse(lig.valeur); if (j.exp - now > 3600) return (cache[aud] = j.t); }
  const exp = now + 12 * 3600;
  const tete = b64u(octets(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))), corps = b64u(octets(JSON.stringify({ aud, exp, sub: SUJET })));
  const cle = await crypto.subtle.importKey('jwk', cles.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, cle, octets(tete + '.' + corps));
  const t = tete + '.' + corps + '.' + b64u(sig);
  await env.DB.prepare('INSERT OR REPLACE INTO reglages (cle, valeur) VALUES (?, ?)').bind('jwt:' + aud, JSON.stringify({ t, exp })).run();
  return (cache[aud] = t);
}

/* chaque minute : envoie les rappels arrivés à leur heure */
async function envoyer(env) {
  await preparer(env);
  const now = Date.now();
  const { results } = await env.DB.prepare('SELECT endpoint, quand FROM abonnes WHERE prochain IS NOT NULL AND prochain <= ? ORDER BY prochain LIMIT ?').bind(now + AVANCE, LOT).all();
  if (!results || !results.length) return 0;
  const cles = await clesVapid(env), cache = {}, maj = [];
  let n = 0;
  for (const r of results) {
    let liste = []; try { liste = JSON.parse(r.quand); } catch (e) { }
    const dus = liste.filter(t => t <= now + AVANCE && t >= now - RETARD_MAX), reste = liste.filter(t => t > now + AVANCE);
    let garder = true;
    if (dus.length) {
      try {
        const t = await jeton(env, cles, new URL(r.endpoint).origin, cache);
        const rep = await fetch(r.endpoint, { method: 'POST', headers: { TTL: '900', Urgency: 'high', Authorization: `vapid t=${t}, k=${cles.pub}` }, body: '' });
        if (rep.status === 404 || rep.status === 410) garder = false;     // appareil désabonné ou application désinstallée
        else if (rep.ok) n++;
      } catch (e) { }
    }
    maj.push(garder
      ? env.DB.prepare('UPDATE abonnes SET quand = ?, prochain = ? WHERE endpoint = ?').bind(JSON.stringify(reste), reste.length ? Math.min(...reste) : null, r.endpoint)
      : env.DB.prepare('DELETE FROM abonnes WHERE endpoint = ?').bind(r.endpoint));
  }
  if (maj.length) await env.DB.batch(maj);
  return n;
}

/* ---------- Cours des savants lus DANS IQRA ----------
   /source?url=…[&serie=…] : lit la page d'une série de cours et renvoie la liste des leçons (titre + adresse de l'audio),
                             pour que l'élève les écoute dans IQRA sans jamais quitter l'application.
   /fichier?url=…          : relaie un fichier audio ou un livre PDF d'un site de cours, quand le téléphone ne peut pas le lire directement.
   Seuls les sites de cours ci-dessous sont acceptés (rien d'autre ne passe par le service). */
const SITES_COURS = ['mouhsin.com', 'archive.org', 'islamweb.net', 'binbaz.org.sa', 'zadapps.info', 'midad.com', 'doudhediinatv.com', 'binothaimeen.net', 'alfawzan.af.org.sa'];
const siteCours = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) && SITES_COURS.some(s => x.hostname === s || x.hostname.endsWith('.' + s)); } catch (e) { return false; } };
const NAV = { 'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Mobile Safari/537.36', 'Accept-Language': 'ar,fr;q=0.8,en;q=0.6' };
const MAX_PAGES = 45;   // offre gratuite : 50 requêtes au plus par appel
async function lirePage(u, json) {
  const r = await fetch(u, { headers: NAV, cf: { cacheTtl: 21600, cacheEverything: true } });
  if (!r.ok) throw new Error('page ' + r.status);
  return json ? r.json() : r.text();
}
const absolu = (h, base) => { try { return new URL(h.replace(/&amp;/g, '&'), base).href; } catch (e) { return ''; } };
const texteHtml = s => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/\s+/g, ' ').trim();
const sansVoyelles = s => String(s || '').replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, '');
const nomFichier = u => { try { return decodeURIComponent(u.split('?')[0].split('/').pop()).replace(/\.\w+$/, '').replace(/[-_]+/g, ' ').trim(); } catch (e) { return ''; } };
function liensAudio(html, base) {
  const vus = new Set(), l = [];
  for (const m of html.matchAll(/["'(]((?:https?:)?\/\/[^"'()\s<>]+?\.(?:mp3|m4a|ogg|opus|aac)(?:\?[^"'()\s<>]*)?|\/[^"'()\s<>]+?\.(?:mp3|m4a|ogg|opus|aac)(?:\?[^"'()\s<>]*)?)["')]/gi)) {
    const u = absolu(m[1], base); if (u && !vus.has(u)) { vus.add(u); l.push({ t: nomFichier(u), u }); }
  }
  return l;
}
async function sourceMouhsin(u) {
  const slug = (u.match(/\/station\/([^/?#]+)/) || [])[1]; if (!slug) return null;
  const a = (await lirePage(`https://mouhsin.com/wp-json/wp/v2/station?slug=${slug}&_fields=id,title,meta`, true))[0]; if (!a) return null;
  const ids = String((a.meta || {}).post || '').split(',').map(x => x.trim()).filter(Boolean), pistes = {};
  for (let i = 0; i < ids.length; i += 100) {
    for (const p of await lirePage(`https://mouhsin.com/wp-json/wp/v2/station?include=${ids.slice(i, i + 100).join(',')}&per_page=100&_fields=id,title,meta`, true))
      pistes[p.id] = { t: texteHtml((p.title || {}).rendered), u: (p.meta || {}).stream, d: Math.round(((p.meta || {}).duration || 0) / 1000) };
  }
  return { titre: texteHtml((a.title || {}).rendered), pistes: ids.map(id => pistes[id]).filter(p => p && p.u) };
}
async function sourceArchive(u) {
  const id = (u.match(/archive\.org\/(?:details|download|embed)\/([^/?#]+)/) || [])[1]; if (!id) return null;
  const m = await lirePage('https://archive.org/metadata/' + id, true), f = (m.files || []).filter(x => /\.mp3$/i.test(x.name));
  const orig = f.filter(x => x.source === 'original'), l = (orig.length ? orig : f).sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }));
  const duree = x => { const v = String(x.length || ''); if (v.includes(':')) return v.split(':').reduce((s, k) => s * 60 + (+k || 0), 0); return Math.round(+v || 0); };
  return { titre: (m.metadata || {}).title || id, pistes: l.map(x => ({ t: x.title || x.name.replace(/\.mp3$/i, ''), u: `https://archive.org/download/${id}/${x.name.split('/').map(encodeURIComponent).join('/')}`, d: duree(x) })) };
}
async function sourceIslamweb(u, serie) {
  let html = await lirePage(u), base = u;
  if (!/[?&]lg=\d+/.test(u)) {               // page du savant : on cherche la série par son titre
    const cible = sansVoyelles(serie); let lien = '';
    for (const m of html.matchAll(/<a[^>]+href="([^"]*\?lg=\d+[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) { const t = sansVoyelles(texteHtml(m[2])); if (t && cible && (t === cible || t.includes(cible) || cible.includes(t))) { lien = absolu(m[1], u); break; } }
    if (!lien) return null;
    base = lien; html = await lirePage(lien);
  }
  const lg = (base.match(/[?&]lg=(\d+)/) || [])[1], ids = [], vus = new Set();
  const prendre = h => { for (const m of h.matchAll(/audio\/download\/(\d+)/g)) if (!vus.has(m[1])) { vus.add(m[1]); ids.push(m[1]); } };
  prendre(html);
  const suites = new Set();
  for (const m of html.matchAll(/href="([^"]*lg=(\d+)[^"]*)"/gi)) { const h = absolu(m[1], base); if (m[2] === lg && h && h !== base && /[?&](page|pg|p|start|offset)=\d+/i.test(h)) suites.add(h); }
  for (const h of [...suites].slice(0, 8)) { try { prendre(await lirePage(h)); } catch (e) { } }
  const titre = texteHtml((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1]) || serie || '';
  return { titre, pistes: ids.map((id, i) => ({ t: `${titre || 'Leçon'} ${i + 1}`, u: 'https://audio.islamweb.net/audio/download/' + id })) };
}
async function sourceBinbaz(u) {
  const html = await lirePage(u), vus = new Set(), pages = [];
  for (const m of html.matchAll(/href="((?:https:\/\/binbaz\.org\.sa)?\/audios\/(\d+)[^"]*)"/gi)) if (!vus.has(m[2])) { vus.add(m[2]); pages.push({ u: absolu(m[1], u), t: '' }); }
  const titre = texteHtml((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1]);
  const pistes = [], liste = pages.slice(0, MAX_PAGES - 1);
  for (let i = 0; i < liste.length; i += 6) {
    const lot = await Promise.all(liste.slice(i, i + 6).map(async p => { try { const h = await lirePage(p.u), a = liensAudio(h, p.u)[0]; return a ? { t: texteHtml((h.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1]) || a.t, u: a.u } : null; } catch (e) { return null; } }));
    pistes.push(...lot.filter(Boolean));
  }
  return { titre, pistes };
}
async function sourceCours(u, serie) {
  const h = new URL(u).hostname;
  if (h.endsWith('mouhsin.com') && u.includes('/station/')) return sourceMouhsin(u);
  if (h.endsWith('archive.org')) return sourceArchive(u);
  if (h.endsWith('islamweb.net')) return sourceIslamweb(u, serie);
  if (h.endsWith('binbaz.org.sa') && u.includes('/series/')) return sourceBinbaz(u);
  const html = await lirePage(u);
  return { titre: texteHtml((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]), pistes: liensAudio(html, u) };
}
async function reponseSource(req, url, cors, ctx) {
  const u = url.searchParams.get('url') || '', serie = url.searchParams.get('serie') || '';
  const json = (d, s = 200, garder) => new Response(JSON.stringify(d), { status: s, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': garder ? 'public, max-age=86400' : 'no-store' } });
  if (!siteCours(u)) return json({ erreur: 'site non autorisé' }, 400);
  const cle = new Request('https://cache.iqra/source?' + new URLSearchParams({ u, serie }).toString()), cache = caches.default;
  const vu = await cache.match(cle); if (vu) { const r = new Response(vu.body, vu); for (const [k, v] of Object.entries(cors)) r.headers.set(k, v); return r; }
  try {
    const d = await sourceCours(u, serie);
    if (!d || !d.pistes || !d.pistes.length) return json({ erreur: 'aucune leçon trouvée' }, 404);
    const r = json(d, 200, true); ctx.waitUntil(cache.put(cle, r.clone())); return r;
  } catch (e) { return json({ erreur: 'source indisponible' }, 502); }
}
async function relaisFichier(req, url, cors) {
  const u = url.searchParams.get('url') || '';
  if (!siteCours(u)) return new Response('site non autorisé', { status: 400, headers: cors });
  const h = { ...NAV }, plage = req.headers.get('Range'); if (plage) h.Range = plage;
  const r = await fetch(u, { headers: h, redirect: 'follow' });
  const s = new Headers(cors);
  for (const k of ['Content-Type', 'Content-Length', 'Content-Range', 'Accept-Ranges', 'Last-Modified', 'ETag']) { const v = r.headers.get(k); if (v) s.set(k, v); }
  s.set('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges'); s.set('Cache-Control', 'public, max-age=86400');
  return new Response(r.body, { status: r.status, headers: s });
}

/* ---------- Appels et leçons vocales ----------
   /sonner : fait sonner les téléphones des élèves appelés (signal vide : le téléphone lit l'appel dans IQRA).
   /turn   : relais d'appels (TURN) de Cloudflare, pour les réseaux mobiles qui bloquent les appels directs.
             À activer une fois : Cloudflare → Realtime → TURN Server → Create, puis dans ce Worker :
             Settings → Variables and Secrets : TURN_KEY_ID et TURN_KEY_API_TOKEN (Secret). */
const VERSION_SERVICE = '2026.12.20-2';
const deB64u = t => Uint8Array.from(atob(String(t).replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - String(t).length % 4) % 4)), c => c.charCodeAt(0));
const joindre = (...l) => { const n = l.reduce((a, x) => a + x.length, 0), o = new Uint8Array(n); let k = 0; for (const x of l) { o.set(x, k); k += x.length; } return o; };
async function hkdf(sel, ikm, info, n) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: sel, info }, k, n * 8));
}
/* chiffre le contenu d'une notification pour l'abonnement (p256dh, auth) de l'appareil — RFC 8291 / RFC 8188 */
async function chiffrerPush(texte, p256dh, auth) {
  const ua = deB64u(p256dh), secret = deB64u(auth), sel = crypto.getRandomValues(new Uint8Array(16));
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const uaCle = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const partage = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaCle }, eph.privateKey, 256));
  const ikm = await hkdf(secret, partage, joindre(octets('WebPush: info\0'), ua, asPub), 32);
  const cek = await hkdf(sel, ikm, octets('Content-Encoding: aes128gcm\0'), 16), nonce = await hkdf(sel, ikm, octets('Content-Encoding: nonce\0'), 12);
  const cle = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const chiffre = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, cle, joindre(octets(texte), new Uint8Array([2]))));
  const entete = new Uint8Array(21); entete.set(sel, 0); new DataView(entete.buffer).setUint32(16, 4096); entete[20] = 65;
  return joindre(entete, asPub, chiffre);
}
/* fait sonner les appareils des personnes appelées. appel = { t: 'appel'|'fin'|'test', id, de, media, titre } : envoyé chiffré
   dans la notification quand l'appareil a donné ses clés ; sinon signal vide (le téléphone lit l'appel dans la base). */
async function sonner(env, idents, appel) {
  const l = Array.from(new Set((idents || []).map(String).filter(x => /^[\w-]{1,80}:[\w-]{1,80}$/.test(x)))).slice(0, 60);
  const appareils = Object.fromEntries(l.map(x => [x, 0])), statuts = [];
  if (!l.length) return { envoyes: 0, appareils, statuts };
  const q = l.map(() => '?').join(',');
  const a = (await env.DB.prepare(`SELECT endpoint, ident, p256dh, auth FROM joignables WHERE ident IN (${q}) LIMIT 200`).bind(...l).all()).results || [];
  const b = (await env.DB.prepare(`SELECT endpoint, ident FROM appelables WHERE ident IN (${q}) LIMIT 200`).bind(...l).all()).results || [];
  const vus = new Set(a.map(x => x.endpoint + '|' + x.ident)), cibles = a.concat(b.filter(x => !vus.has(x.endpoint + '|' + x.ident)));
  const parAppareil = new Map(); for (const c of cibles) if (!parAppareil.has(c.endpoint + '|' + c.ident)) parAppareil.set(c.endpoint + '|' + c.ident, c);
  const cles = await clesVapid(env), cache = {}, sup = []; let n = 0;
  for (const c of parAppareil.values()) {
    appareils[c.ident] = (appareils[c.ident] || 0) + 1;
    try {
      const t = await jeton(env, cles, new URL(c.endpoint).origin, cache);
      const h = { TTL: appel && appel.t === 'fin' ? '600' : '60', Urgency: 'high', Topic: 'iqraappel', Authorization: `vapid t=${t}, k=${cles.pub}` };
      let corps = '';
      if (appel && c.p256dh && c.auth) { corps = await chiffrerPush(JSON.stringify(Object.assign({}, appel, { ident: c.ident })), c.p256dh, c.auth); h['Content-Encoding'] = 'aes128gcm'; h['Content-Type'] = 'application/octet-stream'; }
      const rep = await fetch(c.endpoint, { method: 'POST', headers: h, body: corps });
      statuts.push(rep.status);
      if (rep.status === 404 || rep.status === 410 || rep.status === 403) {   // abonnement expiré, ou créé avec d'anciennes clés : l'appareil se réinscrit à sa prochaine ouverture
        sup.push(env.DB.prepare('DELETE FROM appelables WHERE endpoint = ?').bind(c.endpoint), env.DB.prepare('DELETE FROM joignables WHERE endpoint = ?').bind(c.endpoint));
        appareils[c.ident]--;
      } else if (rep.ok) n++;
    } catch (e) { statuts.push(0); }
  }
  if (sup.length) await env.DB.batch(sup);
  return { envoyes: n, appareils, statuts };
}
async function relaisAppels(env) {
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return { iceServers: [] };
  const base = `https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/`, h = { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' }, corps = JSON.stringify({ ttl: 43200 });
  let r = await fetch(base + 'generate-ice-servers', { method: 'POST', headers: h, body: corps });
  if (r.ok) { const d = await r.json(); return { iceServers: Array.isArray(d.iceServers) ? d.iceServers : [d.iceServers] }; }
  r = await fetch(base + 'generate', { method: 'POST', headers: h, body: corps });
  if (r.ok) { const d = await r.json(); return { iceServers: Array.isArray(d.iceServers) ? d.iceServers : [d.iceServers] }; }
  return { iceServers: [] };
}

/* ---------- voix arabe, traduction des vers, dictée (atelier de poésie, invocations) ----------
   /voix?t=…&l=ar   : lit un texte (mp3). Google Cloud Text-to-Speech si la clé TTS_GOOGLE_KEY est fournie
                      (voix TTS_VOIX, par défaut ar-XA-Wavenet-B), sinon la voix de Google Traduction.
                      Chaque texte lu est gardé 30 jours dans le cache de Cloudflare.
   /traduire        : traduction mot à mot + traduction + sens d'un vers (Workers AI, liaison « AI »),
                      sinon Google Traduction ; gardée dans la base (table traductions).
   /dictee          : écrit le vers récité (Workers AI : Whisper). */
function morceauxTexte(t, max = 180) {
  const mots = t.split(/\s+/).filter(Boolean), l = []; let c = '';
  for (const m of mots) { if ((c + ' ' + m).trim().length > max) { if (c) l.push(c); c = m; } else c = (c + ' ' + m).trim(); }
  if (c) l.push(c); return l;
}
async function voix(url, env, ctx, cors) {
  const t = (url.searchParams.get('t') || '').trim().slice(0, 600), l = (url.searchParams.get('l') || 'ar').replace(/[^a-zA-Z-]/g, '').slice(0, 8) || 'ar';
  if (!t) return new Response('texte vide', { status: 400, headers: cors });
  const cleCache = new Request('https://voix.iqra.local/' + l + '/' + encodeURIComponent(t) + '/' + (env.TTS_GOOGLE_KEY ? 'g' : 'w'));
  const cache = caches.default, deja = await cache.match(cleCache);
  const repondre = r => new Response(r.body, { headers: { ...cors, 'Content-Type': 'audio/mpeg', 'Cache-Control': 'public, max-age=2592000' } });
  if (deja) return repondre(deja);
  let mp3 = null;
  if (env.TTS_GOOGLE_KEY) {
    try {
      const g = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize?key=' + env.TTS_GOOGLE_KEY, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ input: { text: t }, voice: { languageCode: l === 'ar' ? 'ar-XA' : l, name: l === 'ar' ? (env.TTS_VOIX || 'ar-XA-Wavenet-B') : undefined }, audioConfig: { audioEncoding: 'MP3', speakingRate: 0.9 } }) });
      if (g.ok) { const j = await g.json(); mp3 = Uint8Array.from(atob(j.audioContent), c => c.charCodeAt(0)); }
    } catch (e) { }
  }
  if (!mp3) {
    const parts = [];
    for (const m of morceauxTexte(t)) {
      const r = await fetch(`https://translate.google.com/translate_tts?ie=UTF-8&tl=${l}&client=tw-ob&q=${encodeURIComponent(m)}`, { headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36', Referer: 'https://translate.google.com/' } });
      if (!r.ok) return new Response('voix indisponible', { status: 502, headers: cors });
      parts.push(new Uint8Array(await r.arrayBuffer()));
    }
    const n = parts.reduce((x, p) => x + p.length, 0); mp3 = new Uint8Array(n); let o = 0; for (const p of parts) { mp3.set(p, o); o += p.length; }
  }
  const rep = new Response(mp3, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'public, max-age=2592000' } });
  ctx.waitUntil(cache.put(cleCache, rep.clone()));
  return repondre(rep);
}
async function gtx(q, de, vers) {
  const r = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=${de}&tl=${vers}&dt=t&q=${encodeURIComponent(q)}`);
  if (!r.ok) return ''; const j = await r.json(); return (j[0] || []).map(x => x[0]).join('');
}
async function traduire(req, env) {
  const d = await req.json(), t = String(d.t || '').trim().slice(0, 400), de = 'ar', vers = /^(fr|en)$/.test(d.vers) ? d.vers : 'fr';
  if (!t) return { erreur: 'texte vide' };
  const cle = vers + ':' + t.replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/\s+/g, ' ');
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS traductions (cle TEXT PRIMARY KEY, json TEXT NOT NULL, maj INTEGER)').run();
  const deja = await env.DB.prepare('SELECT json FROM traductions WHERE cle = ?').bind(cle).first();
  if (deja) return JSON.parse(deja.json);
  const mots = t.replace(/\*/g, ' ').split(/\s+/).filter(Boolean);
  let res = null;
  if (env.AI) {
    try {
      const q = `Vers de poésie arabe classique : « ${t} » (les deux hémistiches sont séparés par *).
Réponds UNIQUEMENT avec un objet JSON, sans texte autour : {"mots":[["mot arabe","traduction française du mot dans ce vers"]], "traduction":"traduction française fidèle du vers", "sens":"explication simple du sens du vers en français, 2 phrases au plus"}.
Mets dans "mots" chacun de ces ${mots.length} mots, dans cet ordre exact, sans en ajouter ni en retirer : ${mots.join(' | ')}`;
      const r = await env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', { messages: [{ role: 'system', content: 'Tu es un professeur de langue et de poésie arabes qui enseigne en français à des élèves africains. Tu réponds en JSON valide.' }, { role: 'user', content: q }], max_tokens: 1200, temperature: 0.2 });
      const txt = String((r && (r.response || r.result || '')) || ''), a = txt.indexOf('{'), b = txt.lastIndexOf('}');
      const o = JSON.parse(txt.slice(a, b + 1));
      if (o && Array.isArray(o.mots) && o.mots.length) res = { mots: o.mots.slice(0, 40).map(x => [String(x[0] || ''), String(x[1] || '')]), traduction: String(o.traduction || ''), sens: String(o.sens || ''), par: 'ia' };
    } catch (e) { }
  }
  if (!res) {
    try {
      const [tr, ...ms] = await Promise.all([gtx(t.replace(/\*/g, '،'), de, vers)].concat(mots.map(m => gtx(m, de, vers))));
      res = { mots: mots.map((m, i) => [m, ms[i] || '']), traduction: tr, sens: '', par: 'google' };
    } catch (e) { return { erreur: 'traduction indisponible' }; }
  }
  await env.DB.prepare('INSERT OR REPLACE INTO traductions (cle, json, maj) VALUES (?, ?, ?)').bind(cle, JSON.stringify(res), Date.now()).run();
  return res;
}
async function dictee(req, env, url) {
  if (!env.AI) return { erreur: 'Dictée non installée (liaison Workers AI « AI »).' };
  const buf = await req.arrayBuffer(); if (!buf.byteLength || buf.byteLength > 6 * 1024 * 1024) return { erreur: 'audio invalide' };
  const langue = (url.searchParams.get('l') || 'ar').slice(0, 5);
  let s = ''; const o = new Uint8Array(buf); for (let i = 0; i < o.length; i += 0x8000) s += String.fromCharCode.apply(null, o.subarray(i, i + 0x8000));
  try { const r = await env.AI.run('@cf/openai/whisper-large-v3-turbo', { audio: btoa(s), language: langue }); if (r && r.text) return { texte: String(r.text).trim() }; } catch (e) { }
  try { const r = await env.AI.run('@cf/openai/whisper', { audio: [...o] }); if (r && r.text) return { texte: String(r.text).trim() }; } catch (e) { }
  return { erreur: 'dictée impossible' };
}

/* ---------- Le livre de chaque programme : IQRA trouve un PDF sur archive.org ----------
   /livre?q=<titre arabe>&a=<auteur> (ou &id=<élément archive.org>) → { url, titre, id, fichier, taille }
   Le PDF est ensuite lu et téléchargé DANS IQRA par /fichier (l'élève ne quitte pas l'application). */
const normAr = t => String(t || '').replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\u0621-\u064Aa-z0-9\s]/gi, ' ').toLowerCase().replace(/\s+/g, ' ').trim();
const VIDES = new Set(['في', 'من', 'على', 'الى', 'الي', 'عن', 'و', 'ال', 'متن', 'كتاب', 'pdf']);
const motsAr = t => normAr(t).split(' ').map(w => w.replace(/^و(?=ال)/, '')).filter(w => w.length > 1 && !VIDES.has(w));
function noteTitre(q, titre) {
  const m = motsAr(q), t = ' ' + normAr(titre) + ' '; if (!m.length) return 0;
  let ok = 0; for (const w of m) if (t.includes(w) || t.includes(w.replace(/^ال/, ''))) ok++;
  let n = ok / m.length; if (/شرح|حاشيه|تعليق/.test(t) && !/شرح/.test(normAr(q))) n -= 0.25;
  return n;
}
async function pdfDansElement(id, q) {
  const m = await lirePage('https://archive.org/metadata/' + encodeURIComponent(id), true);
  const fs = (m.files || []).filter(f => /\.pdf$/i.test(f.name) && !/_text\.pdf$/i.test(f.name) && +f.size < 80e6);
  if (!fs.length) return null;
  fs.sort((x, y) => (noteTitre(q, y.name) - noteTitre(q, x.name)) || ((x.source === 'original' ? 0 : 1) - (y.source === 'original' ? 0 : 1)) || (+x.size - +y.size));
  const f = fs[0];
  return { id, fichier: f.name, taille: +f.size || 0, titre: (m.metadata || {}).title || id, url: `https://archive.org/download/${id}/${f.name.split('/').map(encodeURIComponent).join('/')}` };
}
async function trouverLivre(url, ctx, cors) {
  const q = String(url.searchParams.get('q') || '').slice(0, 150), a = String(url.searchParams.get('a') || '').slice(0, 80), id = String(url.searchParams.get('id') || '').replace(/[^\w.\-]/g, '').slice(0, 100);
  const json = (d, st = 200) => new Response(JSON.stringify(d), { status: st, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': st === 200 ? 'public, max-age=604800' : 'no-store' } });
  if (!q && !id) return json({ erreur: 'titre manquant' }, 400);
  const cle = new Request('https://cache.iqra/livre?' + new URLSearchParams({ q, a, id }).toString()), cache = caches.default;
  const vu = await cache.match(cle); if (vu) { const r = new Response(vu.body, vu); for (const [k, v] of Object.entries(cors)) r.headers.set(k, v); return r; }
  let res = null;
  try {
    if (id) res = await pdfDansElement(id, q);
    else {
      const essais = [motsAr(q).join(' '), motsAr(q).slice(0, 3).join(' ')].concat(a ? [motsAr(q).slice(0, 2).concat(motsAr(a).slice(0, 2)).join(' ')] : []);
      const vus = new Set(), candidats = [];
      for (const e of essais) {
        if (!e) continue;
        const r = await lirePage(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(`title:(${e}) AND mediatype:(texts)`)}&fl[]=identifier&fl[]=title&fl[]=downloads&rows=15&output=json&sort[]=downloads+desc`, true);
        for (const d of ((r.response || {}).docs || [])) if (!vus.has(d.identifier)) { vus.add(d.identifier); candidats.push(Object.assign({ note: noteTitre(q, [].concat(d.title || '').join(' ')) }, d)); }
        if (candidats.filter(c => c.note >= 0.75).length >= 3) break;
      }
      candidats.sort((x, y) => (y.note - x.note) || ((+y.downloads || 0) - (+x.downloads || 0)));
      for (const c of candidats.filter(c => c.note >= 0.6).slice(0, 6)) { try { res = await pdfDansElement(c.identifier, q); } catch (e) { } if (res) break; }
    }
  } catch (e) { return json({ erreur: 'recherche indisponible' }, 502); }
  if (!res) return json({ erreur: 'livre introuvable' }, 404);
  const r = json(res); ctx.waitUntil(cache.put(cle, r.clone())); return r;
}

/* aide à l'écriture : l'élève demande des vers sur un thème, un mètre et une rime ; IQRA (Workers AI) propose,
   le moteur métrique de l'application vérifie chaque vers, puis l'élève corrige. */
async function composer(req, env) {
  if (!env.AI) return { erreur: 'Aide non installée (liaison Workers AI « AI »).' };
  const d = await req.json(), n = Math.max(1, Math.min(4, +d.n || 2));
  const nettoie = (x, m) => String(x || '').replace(/[<>{}]/g, '').slice(0, m);
  const theme = nettoie(d.theme, 120), bahr = nettoie(d.bahr, 30), pieds = nettoie(d.pieds, 120), rawi = nettoie(d.rawi, 2), idee = nettoie(d.idee, 200), suite = nettoie(d.suite, 400);
  const q = `اكتب ${n * 2} أبيات من الشعر العربي الفصيح الموزون على بحر ${bahr}${pieds ? ' (تفعيلات الشطر: ' + pieds + ')' : ''}، في موضوع: ${theme || 'الحكمة'}.${rawi ? ` القافية رويّها حرف «${rawi}».` : ''}${idee ? ` الفكرة: ${idee}.` : ''}${suite ? `\nأبيات الطالب السابقة (أكمل على وزنها وقافيتها):\n${suite}` : ''}
الشروط: شعر يليق بطلاب العلم في مركز لتحفيظ القرآن (حكمة، أخلاق، علم، إيمان، طبيعة)، لا غزل ولا خمر ولا هجاء، ولا توسل بغير الله. اشكل كل الكلمات شكلاً تاماً. اكتب كل بيت في سطر واحد: الشطر الأول * الشطر الثاني. لا تكتب أي شيء غير الأبيات.`;
  let txt = '';
  try {
    const r = await env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', { messages: [{ role: 'system', content: 'أنت شاعر عربي متمكن من العروض والقوافي، تكتب أبياتاً موزونة مشكولة.' }, { role: 'user', content: q }], max_tokens: 900, temperature: 0.8 });
    txt = String((r && (r.response || r.result || '')) || '');
  } catch (e) { return { erreur: 'aide indisponible' }; }
  const vers = txt.split(/\n+/).map(l => l.replace(/^[\s\d\-–.)•]+/, '').trim()).filter(l => /[\u0600-\u06FF]/.test(l))
    .map(l => l.includes('*') ? l : l.replace(/\s{2,}|\s[…\.]{2,}\s|\s[-–]\s/, ' * ')).filter(l => l.includes('*')).slice(0, n * 2 + 2);
  return { vers };
}

function entetes(req) {
  const o = req.headers.get('Origin') || '';
  const ok = ORIGINES.includes(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
  return { 'Access-Control-Allow-Origin': ok ? o : ORIGINES[0], 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Range', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
}
const adresseValide = e => typeof e === 'string' && e.length < 1200 && (/^https:\/\//.test(e) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(e));

export default {
  async fetch(req, env, ctx) {
    const cors = entetes(req), url = new URL(req.url);
    const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    /* cours des savants : n'utilisent pas la base des rappels */
    if (req.method === 'GET' && url.pathname === '/source') return reponseSource(req, url, cors, ctx);
    if (req.method === 'GET' && url.pathname === '/fichier') { try { return await relaisFichier(req, url, cors); } catch (e) { return new Response('fichier indisponible', { status: 502, headers: cors }); } }
    if (req.method === 'GET' && url.pathname === '/livre') { try { return await trouverLivre(url, ctx, cors); } catch (e) { return new Response(JSON.stringify({ erreur: 'livre indisponible' }), { status: 502, headers: { ...cors, 'Content-Type': 'application/json' } }); } }
    if (req.method === 'GET' && url.pathname === '/voix') { try { return await voix(url, env, ctx, cors); } catch (e) { return new Response('voix indisponible', { status: 502, headers: cors }); } }
    if (req.method === 'POST' && url.pathname === '/dictee') { try { return json(await dictee(req, env, url)); } catch (e) { return json({ erreur: 'dictée impossible' }, 502); } }
    if (req.method === 'POST' && url.pathname === '/turn') { try { return json(await relaisAppels(env)); } catch (e) { return json({ iceServers: [] }); } }
    try {
      await preparer(env);
      if (url.pathname === '/' || url.pathname === '') return json({ service: 'Rappels IQRA', version: VERSION_SERVICE, ok: true, abonnes: (await env.DB.prepare('SELECT COUNT(*) AS n FROM abonnes').first()).n });
      if (url.pathname === '/cle') return json({ cle: (await clesVapid(env)).pub });
      if (req.method === 'POST' && url.pathname === '/composer') { const r = await composer(req, env); return json(r, r.erreur ? 502 : 200); }
      if (req.method === 'POST' && url.pathname === '/traduire') { const r = await traduire(req, env); return json(r, r.erreur ? 502 : 200); }
      if (req.method === 'POST' && url.pathname === '/abonner') {
        const d = await req.json(), ab = d.abonnement || {}, now = Date.now();
        if (!adresseValide(ab.endpoint)) return json({ erreur: 'abonnement invalide' }, 400);
        const quand = Array.from(new Set((Array.isArray(d.quand) ? d.quand : []).map(Number).filter(t => Number.isFinite(t) && t > now - 60000 && t < now + 16 * 864e5))).sort((a, b) => a - b).slice(0, 300);
        await env.DB.prepare('INSERT INTO abonnes (endpoint, quand, prochain, maj) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(endpoint) DO UPDATE SET quand = ?2, prochain = ?3, maj = ?4')
          .bind(ab.endpoint, JSON.stringify(quand), quand.length ? quand[0] : null, now).run();
        const ident = String(d.ident || '');   // personne joignable pour les appels : « centre:clé »
        if (/^[\w-]{1,80}:[\w-]{1,80}$/.test(ident)) await env.DB.batch([env.DB.prepare('INSERT OR REPLACE INTO appelables (endpoint, ident, maj) VALUES (?, ?, ?)').bind(ab.endpoint, ident, now),
          env.DB.prepare('INSERT OR REPLACE INTO joignables (endpoint, ident, p256dh, auth, maj) VALUES (?, ?, ?, ?, ?)').bind(ab.endpoint, ident, (ab.keys || {}).p256dh || null, (ab.keys || {}).auth || null, now)]);
        return json({ ok: true, rappels: quand.length });
      }
      if (req.method === 'POST' && url.pathname === '/joignable') {   // appareil joignable pour les appels (élève ou personnel), sans toucher aux rappels
        const d = await req.json(), ab = d.abonnement || {}, ident = String(d.ident || '');
        if (!adresseValide(ab.endpoint) || !/^[\w-]{1,80}:[\w-]{1,80}$/.test(ident)) return json({ erreur: 'abonnement invalide' }, 400);
        await env.DB.batch([env.DB.prepare('INSERT OR REPLACE INTO appelables (endpoint, ident, maj) VALUES (?, ?, ?)').bind(ab.endpoint, ident, Date.now()),
          env.DB.prepare('INSERT OR REPLACE INTO joignables (endpoint, ident, p256dh, auth, maj) VALUES (?, ?, ?, ?, ?)').bind(ab.endpoint, ident, (ab.keys || {}).p256dh || null, (ab.keys || {}).auth || null, Date.now())]);
        return json({ ok: true, version: VERSION_SERVICE });
      }
      if (req.method === 'POST' && url.pathname === '/desabonner') {
        const d = await req.json();
        const id2 = String(d.ident || '');   // déconnexion d'un compte : seul ce compte n'est plus joignable sur cet appareil
        if (adresseValide(d.endpoint)) await env.DB.batch(/^[\w-]{1,80}:[\w-]{1,80}$/.test(id2)
          ? [env.DB.prepare('DELETE FROM abonnes WHERE endpoint = ?').bind(d.endpoint), env.DB.prepare('DELETE FROM appelables WHERE endpoint = ? AND ident = ?').bind(d.endpoint, id2), env.DB.prepare('DELETE FROM joignables WHERE endpoint = ? AND ident = ?').bind(d.endpoint, id2)]
          : [env.DB.prepare('DELETE FROM abonnes WHERE endpoint = ?').bind(d.endpoint), env.DB.prepare('DELETE FROM appelables WHERE endpoint = ?').bind(d.endpoint), env.DB.prepare('DELETE FROM joignables WHERE endpoint = ?').bind(d.endpoint)]);
        return json({ ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/sonner') {
        const d = await req.json(), appel = d.appel && typeof d.appel === 'object' ? Object.fromEntries(Object.entries(d.appel).filter(([k]) => /^(t|id|de|media|titre|cid|at)$/.test(k)).map(([k, v]) => [k, String(v).slice(0, 120)])) : null;
        const delai = Math.max(0, Math.min(20, +d.delai || 0));
        if (delai) {   // essai : l'appareil sonne dans quelques secondes (le temps de fermer IQRA)
          const ids = Array.from(new Set((d.idents || []).map(String))).filter(x => /^[\w-]{1,80}:[\w-]{1,80}$/.test(x)).slice(0, 5);
          const n = ids.length ? ((await env.DB.prepare(`SELECT COUNT(*) AS n FROM (SELECT endpoint FROM joignables WHERE ident IN (${ids.map(() => '?').join(',')}) UNION SELECT endpoint FROM appelables WHERE ident IN (${ids.map(() => '?').join(',')}))`).bind(...ids, ...ids).first()) || {}).n || 0 : 0;
          ctx.waitUntil(new Promise(r => setTimeout(r, delai * 1000)).then(() => sonner(env, ids, appel)).catch(() => { }));
          return json({ ok: true, version: VERSION_SERVICE, appareils: n, differe: delai });
        }
        return json(Object.assign({ ok: true, version: VERSION_SERVICE }, await sonner(env, d.idents, appel)));
      }
      return json({ erreur: 'introuvable' }, 404);
    } catch (e) {
      return json({ erreur: e.message === 'BASE' ? 'Base D1 non reliée : ajoutez la liaison « DB » dans les réglages du Worker.' : 'Service momentanément indisponible.' }, 500);
    }
  },
  async scheduled(evenement, env, ctx) {
    ctx.waitUntil(envoyer(env));
  }
};
