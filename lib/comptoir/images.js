// Les images des boutiques : rangées dans l'espace privé « comptoir » du stockage Supabase de la tour
// (b/<boutique>/<sha1>.<ext>), lues par liens signés pour l'aperçu et par octets pour la publication. Leur taille est
// lue dans leur en-tête (JPEG, PNG, WebP) sans rien décoder.
'use strict';
const crypto = require('crypto');
const ST = require('../studio/stockage');
const { SUPABASE_URL, SUPABASE_KEY } = require('../config');

const ESPACE = 'comptoir';
const MAX_OCTETS = 8 * 1024 * 1024;
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
let FORCE = null;                 // tests : stockage en mémoire
function forcer(f) { FORCE = f; }

const sha1 = (b) => crypto.createHash('sha1').update(b).digest('hex');
function typeDe(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  if (buf[0] === 0x89 && buf.slice(1, 4).toString() === 'PNG') return 'image/png';
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'image/webp';
  return null;
}
// largeur et hauteur lues dans l'en-tête
function dimensions(buf) {
  const type = typeDe(buf);
  try {
    if (type === 'image/png') return { largeur: buf.readUInt32BE(16), hauteur: buf.readUInt32BE(20) };
    if (type === 'image/webp') {
      const f = buf.slice(12, 16).toString();
      if (f === 'VP8X') return { largeur: 1 + buf.readUIntLE(24, 3), hauteur: 1 + buf.readUIntLE(27, 3) };
      if (f === 'VP8 ') return { largeur: buf.readUInt16LE(26) & 0x3fff, hauteur: buf.readUInt16LE(28) & 0x3fff };
      if (f === 'VP8L') { const b0 = buf[21], b1 = buf[22], b2 = buf[23], b3 = buf[24]; return { largeur: 1 + (((b1 & 0x3f) << 8) | b0), hauteur: 1 + (((b3 & 0xf) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)) }; }
    }
    if (type === 'image/jpeg') {
      let i = 2;
      while (i < buf.length - 9) {
        if (buf[i] !== 0xff) { i++; continue; }
        const m = buf[i + 1];
        if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
        const lg = buf.readUInt16BE(i + 2);
        if ((m >= 0xc0 && m <= 0xc3) || (m >= 0xc5 && m <= 0xc7) || (m >= 0xc9 && m <= 0xcb) || (m >= 0xcd && m <= 0xcf)) return { largeur: buf.readUInt16BE(i + 7), hauteur: buf.readUInt16BE(i + 5) };
        i += 2 + lg;
      }
    }
  } catch (e) { /* en-tête abîmé */ }
  return { largeur: null, hauteur: null };
}
function chemin(boutiqueId, sha, type) { return 'b/' + Number(boutiqueId) + '/' + sha + '.' + (TYPES[type] || 'jpg'); }

// Range une image (octets déjà vérifiés) et rend sa fiche
async function ranger(boutiqueId, buf, source) {
  const type = typeDe(buf);
  if (!type) throw new Error('ce fichier n\'est pas une image JPEG, PNG ou WebP');
  if (buf.length > MAX_OCTETS) throw new Error('image trop lourde (8 Mo au plus)');
  const sha = sha1(buf);
  const c = chemin(boutiqueId, sha, type);
  if (FORCE) await FORCE.deposer(c, buf, type); else await ST.deposer(c, buf, type, ESPACE);
  return Object.assign({ sha, chemin: c, type, taille: buf.length, source: source || null, garde: true, role: 'produit' }, dimensions(buf));
}
// Range un fichier déjà prêt (un logo SVG) à l'adresse donnée
async function deposerFichier(c, buf, type) {
  if (!/^b\/\d+\/[a-z0-9/_.-]{3,120}$/.test(String(c))) throw new Error('adresse de fichier refusée');
  if (FORCE) return FORCE.deposer(c, buf, type);
  return ST.deposer(c, buf, type, ESPACE);
}
async function lire(c) {
  if (FORCE) return FORCE.lire(c);
  const k = process.env.HQ_SUPABASE_KEY || SUPABASE_KEY;
  const h = { apikey: k };
  if (/^eyJ/.test(k)) h.Authorization = 'Bearer ' + k;
  const r = await fetch(SUPABASE_URL.replace(/\/$/, '') + '/storage/v1/object/authenticated/' + ESPACE + '/' + c, { headers: h, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('stockage : lecture ' + r.status);
  return Buffer.from(await r.arrayBuffer());
}
async function liens(chemins, secondes) {
  const uniques = Array.from(new Set((chemins || []).filter(Boolean)));
  if (!uniques.length) return {};
  if (FORCE) return Object.fromEntries(uniques.map((c) => [c, 'https://stockage.test/' + c]));
  return ST.liensLecture(uniques, secondes || 3600, ESPACE);
}
// Les premiers octets d'un fichier du stockage et sa taille, sans le télécharger (une vidéo déposée pèse des dizaines
// de mégaoctets : son en-tête suffit pour savoir ce que c'est)
async function debut(c, n) {
  if (FORCE) { const b = await FORCE.lire(c); return b ? { octets: b.slice(0, n || 4096), taille: b.length } : null; }
  const l = await liens([c], 300);
  if (!l[c]) return null;
  const r = await fetch(l[c], { headers: { Range: 'bytes=0-' + ((n || 4096) - 1) }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) return null;
  const taille = Number(String(r.headers.get('content-range') || '').split('/')[1]) || Number(r.headers.get('content-length')) || 0;
  // un stockage qui ignorerait « Range » enverrait tout : on ne lit que le premier morceau, puis on raccroche
  const lecteur = r.body.getReader();
  const { value } = await lecteur.read();
  lecteur.cancel().catch(() => null);
  return { octets: Buffer.from(value || []).slice(0, n || 4096), taille };
}
// un lien d'envoi direct (la page dépose la photo sans passer par la fonction)
async function lienEnvoi(c) { if (FORCE) return 'https://stockage.test/envoi/' + c; return ST.lienEnvoi(c, ESPACE); }
async function supprimer(chemins) { const x = (chemins || []).filter(Boolean); if (!x.length) return; if (FORCE) return FORCE.supprimer && FORCE.supprimer(x); return ST.supprimer(x, ESPACE); }

// Télécharge une image publique (page du produit, fournisseur) et la range ; null si elle ne sert pas
async function importer(boutiqueId, url, opts) {
  const r = await require('../web').telechargerImage(url, MAX_OCTETS, (opts || {}).delai).catch((e) => ({ erreur: e.message }));
  if (!r || !r.data) return { erreur: (r && r.erreur) || 'injoignable' };
  const d = dimensions(r.data);
  if (d.largeur && (d.largeur < 300 || d.hauteur < 300)) return { erreur: 'trop petite (' + d.largeur + ' x ' + d.hauteur + ')' };
  return ranger(boutiqueId, r.data, r.url || url);
}

module.exports = { ESPACE, TYPES, MAX_OCTETS, typeDe, dimensions, chemin, ranger, deposerFichier, lire, debut, liens, lienEnvoi, supprimer, importer, sha1, forcer };
