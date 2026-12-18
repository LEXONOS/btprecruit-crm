// WoopSocial (api.woopsocial.com/v1), l'autre service de publication de Yann : il relie les comptes TikTok, Instagram,
// YouTube et Facebook de Louis et publie pour lui. La clé du compte (page « API access » de WoopSocial) est rangée
// chiffrée, comme les autres. Un « projet » WoopSocial porte les comptes d'une marque : une boutique publie sur un
// projet. Leur offre gratuite relie deux comptes, sans plafond de publications par mois (leur page de prix, relue le
// 18 décembre 2026).
//
// Écrit d'après leur documentation (docs.woopsocial.com, relue le 18 décembre 2026) :
//   GET  /projects                                 les projets du compte ; POST /projects en crée un
//   GET  /social-accounts                          les comptes reliés (plateforme, nom, état)
//   GET  /social-accounts/{id}/platform-inputs     ce qu'un compte TikTok autorise à cet instant (qui peut voir,
//                                                  commentaires, duos, collages)
//   POST /social-accounts/authorization-url        la page où Louis relie lui-même un compte ; le retour ne porte
//                                                  jamais de jeton
//   POST /media/imports                            WoopSocial va chercher la vidéo (lien signé, sans identifiants)
//   DELETE /media/{id}                             ranger une vidéo qui ne servira plus (jamais celle d'une
//                                                  publication qui attend encore de sortir)
//   POST /posts                                    la publication : un texte par réseau, ce que chaque réseau demande
//   GET  /posts/{id}                               où elle en est sur chaque réseau, son lien, ses chiffres
//   GET  /social-account-posts                     retrouver une publication dont la réponse s'est perdue
// Cinq appels à la fois au plus par clé : au-delà, WoopSocial répond 429 avec « Retry-After » ; l'appel attend puis
// recommence (un 429 veut dire que rien n'a été fait).
//
// WoopSocial n'a pas de clé d'idempotence : une publication créée ne se recrée jamais à l'aveugle. Quand la réponse
// de POST /posts se perd, la tour cherche la publication chez WoopSocial (à son média, ou au texte parti dans la même
// fenêtre de temps) avant de conclure. Voir equipe/reseaux.js.
'use strict';
const crypto = require('crypto');
const SEC = require('../createurs/secret');
const { court } = require('../util');

const API = 'https://api.woopsocial.com/v1';
const PLATEFORMES = { tiktok: 'TIKTOK', instagram: 'INSTAGRAM', youtube: 'YOUTUBE', facebook: 'FACEBOOK' };
const RESEAU = Object.fromEntries(Object.entries(PLATEFORMES).map(([k, v]) => [v, k]));
// un identifiant rendu par WoopSocial (projet, compte, média, publication) : jamais d'espace ni de barre
const ID = /^[A-Za-z0-9_.:~-]{1,120}$/;
let FORCE = null, PAUSE = 1000;
// (les tests remplacent le réseau, et raccourcissent l'attente d'un 429)
function forcer(f, pause) { FORCE = f; if (pause != null) PAUSE = pause; }

const tableau = (x) => (Array.isArray(x) ? x : []);
const objet = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function appel(k, methode, chemin, corps, delai) {
  const h = { Authorization: 'Bearer ' + k, Accept: 'application/json' };
  let body;
  if (corps) { h['Content-Type'] = 'application/json'; body = JSON.stringify(corps); }
  for (let essai = 0; ; essai++) {
    const r = await (FORCE || fetch)(API + chemin, { method: methode, headers: h, body, signal: AbortSignal.timeout(delai || 45000) });
    const txt = await r.text();
    let d = null; try { d = txt ? JSON.parse(txt) : null; } catch (e) { d = { message: txt }; }
    if (r.status === 429 && essai < 3) {
      const s = Number(r.headers && typeof r.headers.get === 'function' ? r.headers.get('Retry-After') : 0);
      await dormir(Math.min(8, s >= 1 ? s : 1) * PAUSE * (essai + 1));
      continue;
    }
    if (!r.ok) {
      const e = new Error(court((d && (d.message || d.error)) || ('HTTP ' + r.status), 300));
      e.statut = r.status; e.code = d && d.code ? String(d.code) : null; e.woop = true;
      // les défauts champ par champ (« path », « message ») : c'est eux qui disent quoi corriger
      e.validations = tableau(d && d.validationErrors).map((v) => ({ chemin: court(objet(v).path || '', 80), message: court(objet(v).message || '', 200) })).filter((v) => v.message).slice(0, 6);
      throw e;
    }
    return d == null ? {} : d;
  }
}

function branche(createur) { return !!((createur && createur.secrets) || {}).woopsocial; }
function cle(createur) {
  const b = ((createur && createur.secrets) || {}).woopsocial;
  if (!b) { const e = new Error('WoopSocial n\'est pas branché (Réglages du Comptoir)'); e.cle = true; throw e; }
  const k = SEC.dechiffrer(b, 'woopsocial:' + createur.id);
  if (!k) { const e = new Error('Ta clé WoopSocial doit être recollée (Réglages du Comptoir)'); e.cle = true; throw e; }
  return k;
}

/* ── les projets et leurs comptes reliés ── */
function lireProjets(d) {
  return tableau(d).map((p) => ({ id: String(objet(p).id || ''), nom: court(objet(p).name || 'Profil', 60) })).filter((p) => ID.test(p.id)).slice(0, 50);
}
// chaque projet avec ses comptes des quatre réseaux du Comptoir (les autres plateformes sont juste comptées)
function ranger(projets, comptes) {
  const out = projets.map((p) => ({ id: p.id, nom: p.nom, comptes: { tiktok: [], instagram: [], youtube: [], facebook: [] }, autres: 0 }));
  tableau(comptes).forEach((a) => {
    a = objet(a);
    const p = out.find((x) => x.id === String(a.projectId || ''));
    if (!p || !ID.test(String(a.id || ''))) return;
    const rs = RESEAU[String(a.platform || '')];
    if (!rs) { p.autres++; return; }
    if (p.comptes[rs].length < 10) p.comptes[rs].push({ id: String(a.id), pseudo: court(a.username || '', 60) || null, relie: String(a.status || '') === 'CONNECTED' });
  });
  return out;
}
async function projets(k) { return lireProjets(await appel(k, 'GET', '/projects')); }
async function tout(k) {
  const ps = await projets(k);
  const cs = ps.length ? await appel(k, 'GET', '/social-accounts') : [];
  return ranger(ps, cs);
}
async function creerProjet(k, nom) {
  const d = await appel(k, 'POST', '/projects', { name: court(String(nom || '').trim(), 60) });
  if (!ID.test(String(d.id || ''))) throw new Error('WoopSocial n\'a pas rendu le profil créé');
  return { id: String(d.id), nom: court(d.name || nom, 60) };
}
// ce qu'un compte TikTok autorise à cet instant (TikTok l'exige avant chaque publication)
async function entreesTikTok(k, compte) {
  const d = await appel(k, 'GET', '/social-accounts/' + encodeURIComponent(compte) + '/platform-inputs');
  const x = objet(d.platformSpecificInputs);
  if (String(x.platform || '') !== 'TIKTOK') throw new Error('WoopSocial ne rend pas les réglages de ce compte TikTok');
  return { confidentialites: tableau(x.privacyLevelOptions).map(String), commentaires: x.commentAvailable === true, duos: x.duetAvailable === true, collages: x.stitchAvailable === true, duree_max: Number.isFinite(Number(x.maxVideoPostDurationSec)) ? Number(x.maxVideoPostDurationSec) : null };
}
// la page où Louis relie lui-même un compte (la tour ne voit jamais ses mots de passe) ; WoopSocial le renvoie
// ensuite à « retour » avec status, projectId, platform et socialAccountIds, jamais de jeton
async function lienConnexion(k, projet, reseau, retour) {
  if (!PLATEFORMES[reseau] || !ID.test(String(projet || ''))) throw new Error('profil ou réseau inconnu');
  const d = await appel(k, 'POST', '/social-accounts/authorization-url', { projectId: String(projet), platform: PLATEFORMES[reseau], redirectUrl: retour });
  if (!d.url || !/^https:\/\//.test(String(d.url))) throw new Error('WoopSocial n\'a pas rendu de lien');
  return String(d.url);
}

async function essayerCle(brut) {
  // les espaces, retours à la ligne et caractères invisibles d'un copier-coller partent ; reste la clé
  const k = SEC.cleCollee(String(brut || '').trim().replace(/^Bearer\s+/i, ''));
  if (/^sk-ant-/.test(k)) return { erreur: 'C\'est ta clé Claude : il faut ici ta clé WoopSocial.' };
  if (/^CJ[A-Za-z0-9]*@api@/.test(k)) return { erreur: 'C\'est ta clé CJ : il faut ici ta clé WoopSocial.' };
  if (!/^[\x21-\x7e]{16,400}$/.test(k)) return { erreur: 'Ce n\'est pas une clé WoopSocial : copie-la en entier depuis la page « API access » de ton compte WoopSocial.' };
  try { return { ok: true, cle: k, projets: await tout(k) }; }
  catch (e) {
    if (e.statut === 401 || e.statut === 403) return { erreur: 'WoopSocial ne reconnaît pas cette clé.' };
    return { erreur: 'WoopSocial répond : ' + court(e.message, 120) };
  }
}

/* ── publier ── */
// WoopSocial télécharge la vidéo lui-même : l'appel ne rend la main qu'une fois le fichier rangé chez lui
async function importer(k, projet, url) {
  const d = await appel(k, 'POST', '/media/imports', { projectId: String(projet), url: String(url) }, 120000);
  if (!ID.test(String(d.mediaId || ''))) throw new Error('WoopSocial n\'a pas rendu le média importé');
  return String(d.mediaId);
}
// ranger une vidéo importée qui ne servira plus (une vidéo déjà partie de la bibliothèque n'est pas une erreur)
async function rangerMedia(k, media) {
  try { await appel(k, 'DELETE', '/media/' + encodeURIComponent(media)); return true; }
  catch (e) { if (e && e.statut === 404) return true; throw e; }
}
async function publier(k, corps) {
  const d = await appel(k, 'POST', '/posts', corps, 60000);
  if (!ID.test(String(d.id || ''))) throw new Error('WoopSocial n\'a pas rendu la publication créée');
  return d;
}
async function lire(k, id) { return appel(k, 'GET', '/posts/' + encodeURIComponent(id)); }

const empreinte = (texte) => crypto.createHash('sha256').update(String(texte == null ? '' : texte).trim()).digest('hex').slice(0, 16);
// Une publication dont la réponse s'est perdue existe-t-elle ? On la reconnaît à son média (chaque envoi importe le
// sien). Si WoopSocial a déjà rangé le média après la sortie, on la reconnaît au texte parti sur ce compte dans la
// fenêtre de l'envoi, parmi les publications que la tour ne connaît pas déjà (o.sauf : celles qu'elle suit). Rend
// { id } quand elle existe, { id: null } quand toute la liste a été lue sans la trouver, et { inconnu: true } quand
// la liste est trop longue pour conclure (on ne renvoie alors rien à l'aveugle).
async function retrouver(k, o) {
  const depuis = Date.parse(o.depuis) - 120000, jusque = Date.parse(o.depuis) + 20 * 60000, sauf = new Set(tableau(o.sauf).map(String));
  let curseur = null, parTexte = null;
  for (let page = 0; page < 6; page++) {
    const d = await appel(k, 'GET', '/social-account-posts?projectId=' + encodeURIComponent(o.projet) + '&socialAccountId=' + encodeURIComponent(o.compte) + '&limit=100' + (curseur ? '&cursor=' + encodeURIComponent(curseur) : ''));
    for (const brut of tableau(d.socialAccountPosts)) {
      const x = objet(brut), c0 = objet(tableau(x.content)[0]), id = String(x.postId || '');
      if (!ID.test(id) || sauf.has(id)) continue;
      if (o.media && tableau(c0.media).some((m) => String(objet(m).mediaId || '') === o.media)) return { id };
      const t = Date.parse(x.createdAt);
      if (!parTexte && o.empreinte && t >= depuis && t <= jusque && empreinte(c0.text) === o.empreinte) parTexte = id;
    }
    curseur = d.nextCursor ? String(d.nextCursor) : null;
    if (!curseur) return { id: parTexte };
  }
  return parTexte ? { id: parTexte } : { inconnu: true };
}

// Où en est une publication, réseau par réseau. comptes : { tiktok: 'identifiant du compte', … }
function etats(d, comptes) {
  const out = {};
  Object.keys(objet(comptes)).forEach((rs) => {
    const x = tableau(objet(d).socialAccountPosts).find((s) => s && String(s.socialAccountId) === String(comptes[rs]));
    if (!x) { out[rs] = { etat: 'absent', lien: null, message: null, mesures: null }; return; }
    const st = String(x.deliveryStatus || '');
    out[rs] = {
      etat: st === 'PUBLISHED' ? 'publie' : st === 'FAILED' ? 'echec' : 'attente',
      lien: x.externalPostUrl ? String(x.externalPostUrl) : null,
      message: x.errorMessage ? court(String(x.errorMessage), 200) : null,
      mesures: x.metrics && typeof x.metrics === 'object' && Object.keys(x.metrics).length ? x.metrics : null
    };
  });
  return out;
}

module.exports = { API, PLATEFORMES, RESEAU, ID, forcer, appel, branche, cle, essayerCle, projets, tout, ranger, lireProjets, creerProjet, entreesTikTok, lienConnexion, importer, publier, lire, retrouver, etats, empreinte, rangerMedia: rangerMedia };
