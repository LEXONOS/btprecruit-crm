// Stripe pour les boutiques du Comptoir : chaque compte vend avec SA clé Stripe (chiffrée comme sa clé Claude) ; le
// compte de Louis vend par défaut avec la clé Stripe de la tour (HQ_STRIPE_KEY). Paiement par Stripe Checkout (page
// hébergée par Stripe, aux couleurs et au nom de la boutique : branding_settings), sans webhook à régler : la page
// merci confirme la commande, et le passage régulier relève les paiements dont la page merci n'a pas été vue.
'use strict';
const SEC = require('../createurs/secret');
const C = require('../createurs');
const { court } = require('../util');

const API = 'https://api.stripe.com/v1';
const VERSION = '2025-09-30.clover';          // branding_settings existe depuis cette version
let FORCE = null;
function forcer(f) { FORCE = f; }

class ErreurStripe extends Error { constructor(m, statut, code, param) { super(m); this.statut = statut; this.code = code; this.param = param; } }

// La clé d'un compte : la sienne, sinon (compte de Louis) celle de la tour
function cleDe(c) {
  const b = ((c && c.secrets) || {}).stripe;
  if (b) {
    const k = SEC.dechiffrer(b, 'stripe:' + c.id);
    if (k) return { cle: k, mode: /_test_/.test(k) ? 'test' : 'live', source: 'compte', fin: b.fin };
  }
  const t = String(process.env.HQ_STRIPE_KEY || '').trim();
  if (C.estLouis(c) && /^(sk|rk)_(live|test)_/.test(t)) return { cle: t, mode: /_test_/.test(t) ? 'test' : 'live', source: 'tour', fin: t.slice(-4) };
  return null;
}
function etat(c) {
  const k = cleDe(c);
  return k ? { branchee: true, mode: k.mode, source: k.source, fin: k.fin } : { branchee: false };
}

// Les paramètres de Stripe en formulaire (crochets imbriqués)
function formulaire(obj, prefixe, out) {
  out = out || [];
  Object.keys(obj || {}).forEach((k) => {
    const v = obj[k];
    const nom = prefixe ? prefixe + '[' + k + ']' : k;
    if (v === undefined || v === null) return;
    if (Array.isArray(v)) v.forEach((x, i) => { if (x !== null && typeof x === 'object') formulaire(x, nom + '[' + i + ']', out); else out.push(encodeURIComponent(nom + '[' + i + ']') + '=' + encodeURIComponent(String(x))); });
    else if (typeof v === 'object') formulaire(v, nom, out);
    else out.push(encodeURIComponent(nom) + '=' + encodeURIComponent(String(v)));
  });
  return out.join('&');
}
async function requete(cle, methode, chemin, params, cleIdem) {
  const h = { Authorization: 'Bearer ' + cle, 'Stripe-Version': VERSION };
  let url = API + chemin, body;
  if (methode === 'GET') { const q = formulaire(params || {}); if (q) url += (url.indexOf('?') >= 0 ? '&' : '?') + q; }
  else { body = formulaire(params || {}); h['Content-Type'] = 'application/x-www-form-urlencoded'; if (cleIdem) h['Idempotency-Key'] = cleIdem; }
  const r = await (FORCE || fetch)(url, { method: methode, headers: h, body, signal: AbortSignal.timeout(20000) });
  const t = await r.text();
  let d = {}; try { d = t ? JSON.parse(t) : {}; } catch (e) { d = {}; }
  if (!r.ok) { const e = d.error || {}; throw new ErreurStripe('Stripe : ' + (e.message || ('HTTP ' + r.status)), r.status, e.code || e.type || null, e.param || null); }
  return d;
}

// Une clé collée : essayée (lecture des sessions de paiement, sans rien créer)
async function essayer(brut) {
  const k = SEC.cleCollee(brut);
  if (!/^(sk|rk)_(live|test)_[A-Za-z0-9]{10,}$/.test(k)) return { ok: false, erreur: /^pk_/.test(k) ? 'c\'est la clé publique (pk_...) : il faut la clé secrète (sk_...) ou une clé limitée (rk_...)' : 'ce n\'est pas une clé secrète Stripe (elle commence par sk_live_, sk_test_, rk_live_ ou rk_test_)' };
  try {
    await requete(k, 'GET', '/checkout/sessions', { limit: 1 });
    return { ok: true, cle: k, mode: /_test_/.test(k) ? 'test' : 'live' };
  } catch (e) {
    if (e.statut === 401) return { ok: false, erreur: 'Stripe refuse cette clé (expirée, supprimée ou mal copiée)' };
    if (e.statut === 403) return { ok: false, erreur: 'cette clé limitée n\'a pas le droit de lire et créer les sessions Checkout (Checkout Sessions : écriture)' };
    return { ok: false, erreur: court(e.message, 200) };
  }
}

// Crée la session de paiement. Si Stripe refuse un habillage facultatif (couleurs de la boutique, texte libre, nom sur
// le relevé), on recommence sans : un paiement qui s'ouvre vaut mieux qu'une page aux couleurs de la boutique.
function sansOptionnel(p, e) {
  const champ = String(e.param || '') + ' ' + String(e.message || '');
  const q = JSON.parse(JSON.stringify(p));
  let retire = false;
  if (/branding_settings/.test(champ) && q.branding_settings) { delete q.branding_settings; retire = true; }
  if (/custom_text/.test(champ) && q.custom_text) { delete q.custom_text; retire = true; }
  if (/statement_descriptor/.test(champ) && q.payment_intent_data && q.payment_intent_data.statement_descriptor_suffix) { delete q.payment_intent_data.statement_descriptor_suffix; retire = true; }
  return retire ? q : null;
}
async function creerSession(cle, params, cleIdem) {
  let p = params;
  for (let essai = 0; essai < 4; essai++) {
    try { return await requete(cle, 'POST', '/checkout/sessions', p, cleIdem ? cleIdem + (essai ? ':' + essai : '') : undefined); }
    catch (e) {
      const q = e.statut === 400 ? sansOptionnel(p, e) : null;
      if (!q) throw e;
      p = q;
    }
  }
  throw new ErreurStripe('Stripe : session impossible', 400, null, null);
}
// Le nom sur le relevé bancaire du client (ajouté au préfixe du compte : « NOVALEM* LUMO ») : lettres et chiffres
function suffixeReleve(nom) {
  const s = String(require('../util').sansAccents(nom || '')).toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  let out = '';
  for (const m of s.split(' ')) { const t = (out ? out + ' ' : '') + m; if (t.length > 12) break; out = t; }
  if (!out) out = s.slice(0, 12).trim();
  return /[A-Z]/.test(out) ? out : null;
}
async function lireSession(cle, id) { return requete(cle, 'GET', '/checkout/sessions/' + encodeURIComponent(id), { expand: ['line_items'] }); }
async function sessionsPayees(cle, depuisS) { return requete(cle, 'GET', '/checkout/sessions', { status: 'complete', limit: 100, created: { gte: depuisS } }); }

// Les remboursements d'un paiement (les plus récents d'abord), et un remboursement de plus : toujours demandé par le
// client, jamais « fraudulent » (ce motif inscrirait sa carte et son email sur les listes de blocage de Stripe)
async function remboursements(cle, pi) { const d = await requete(cle, 'GET', '/refunds', { payment_intent: pi, limit: 100 }); return Array.isArray(d.data) ? d.data : []; }
async function rembourser(cle, pi, centimes, meta, cleIdem) { return requete(cle, 'POST', '/refunds', { payment_intent: pi, amount: centimes, reason: 'requested_by_customer', metadata: meta || {} }, cleIdem); }

module.exports = { cleDe, etat, essayer, creerSession, suffixeReleve, sansOptionnel, lireSession, sessionsPayees, remboursements, rembourser, requete, formulaire, ErreurStripe, VERSION, forcer };
