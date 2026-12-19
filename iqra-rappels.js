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
    env.DB.prepare('CREATE INDEX IF NOT EXISTS appelables_ident ON appelables(ident)')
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
async function sonner(env, idents) {
  const l = Array.from(new Set((idents || []).map(String).filter(x => /^[\w-]{1,80}:[\w-]{1,80}$/.test(x)))).slice(0, 60);
  if (!l.length) return 0;
  const { results } = await env.DB.prepare(`SELECT endpoint FROM appelables WHERE ident IN (${l.map(() => '?').join(',')}) LIMIT 200`).bind(...l).all();
  if (!results || !results.length) return 0;
  const cles = await clesVapid(env), cache = {}, sup = []; let n = 0;
  for (const r of results) {
    try {
      const t = await jeton(env, cles, new URL(r.endpoint).origin, cache);
      const rep = await fetch(r.endpoint, { method: 'POST', headers: { TTL: '60', Urgency: 'high', Authorization: `vapid t=${t}, k=${cles.pub}` }, body: '' });
      if (rep.status === 404 || rep.status === 410) sup.push(env.DB.prepare('DELETE FROM appelables WHERE endpoint = ?').bind(r.endpoint)); else if (rep.ok) n++;
    } catch (e) { }
  }
  if (sup.length) await env.DB.batch(sup);
  return n;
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
    if (req.method === 'POST' && url.pathname === '/turn') { try { return json(await relaisAppels(env)); } catch (e) { return json({ iceServers: [] }); } }
    try {
      await preparer(env);
      if (url.pathname === '/' || url.pathname === '') return json({ service: 'Rappels IQRA', ok: true, abonnes: (await env.DB.prepare('SELECT COUNT(*) AS n FROM abonnes').first()).n });
      if (url.pathname === '/cle') return json({ cle: (await clesVapid(env)).pub });
      if (req.method === 'POST' && url.pathname === '/abonner') {
        const d = await req.json(), ab = d.abonnement || {}, now = Date.now();
        if (!adresseValide(ab.endpoint)) return json({ erreur: 'abonnement invalide' }, 400);
        const quand = Array.from(new Set((Array.isArray(d.quand) ? d.quand : []).map(Number).filter(t => Number.isFinite(t) && t > now - 60000 && t < now + 16 * 864e5))).sort((a, b) => a - b).slice(0, 300);
        await env.DB.prepare('INSERT INTO abonnes (endpoint, quand, prochain, maj) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(endpoint) DO UPDATE SET quand = ?2, prochain = ?3, maj = ?4')
          .bind(ab.endpoint, JSON.stringify(quand), quand.length ? quand[0] : null, now).run();
        const ident = String(d.ident || '');   // élève joignable pour les appels : « centre:élève »
        if (/^[\w-]{1,80}:[\w-]{1,80}$/.test(ident)) await env.DB.prepare('INSERT OR REPLACE INTO appelables (endpoint, ident, maj) VALUES (?, ?, ?)').bind(ab.endpoint, ident, now).run();
        else await env.DB.prepare('DELETE FROM appelables WHERE endpoint = ?').bind(ab.endpoint).run();
        return json({ ok: true, rappels: quand.length });
      }
      if (req.method === 'POST' && url.pathname === '/desabonner') {
        const d = await req.json();
        if (adresseValide(d.endpoint)) await env.DB.batch([env.DB.prepare('DELETE FROM abonnes WHERE endpoint = ?').bind(d.endpoint), env.DB.prepare('DELETE FROM appelables WHERE endpoint = ?').bind(d.endpoint)]);
        return json({ ok: true });
      }
      if (req.method === 'POST' && url.pathname === '/sonner') { const d = await req.json(); return json({ ok: true, envoyes: await sonner(env, d.idents) }); }
      return json({ erreur: 'introuvable' }, 404);
    } catch (e) {
      return json({ erreur: e.message === 'BASE' ? 'Base D1 non reliée : ajoutez la liaison « DB » dans les réglages du Worker.' : 'Service momentanément indisponible.' }, 500);
    }
  },
  async scheduled(evenement, env, ctx) {
    ctx.waitUntil(envoyer(env));
  }
};
