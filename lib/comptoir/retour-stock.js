'use strict';
// Le retour en stock. Devant une option en rupture, le client laisse son adresse : il reçoit UN email le jour où elle
// revient. L'adresse ne sert qu'à ça : elle est effacée dès que l'email est parti, ou au bout de 90 jours si l'option
// n'est pas revenue. Avant d'écrire aux clients, le stock est relu chez le fournisseur (pas d'email sur un stock
// reparti dans la journée), et il faut assez de pièces pour que l'email ne soit pas une fausse joie.
// Pour Louis, c'est aussi un chiffre : combien de clients attendent chaque option.
const crypto = require('crypto');
const X = require('./equipe/commun');
const K = require('./index');

const TABLE = 'hq_comptoir_retour_stock';
const ATTENTE_JOURS = 90;           // au-delà, la demande est effacée (et l'adresse avec)
const MAX_PAR_BOUTIQUE = 2000;      // demandes en attente par boutique
const PAR_PASSAGE = 40;             // emails par passage et par boutique
const STOCK_MIN = 3;                // en dessous, on n'écrit à personne (le stock repartirait avant la lecture de l'email)
const FRAIS_H = 2;                  // le stock doit avoir été relu chez le fournisseur depuis moins de 2 heures
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i;
const iso = () => new Date().toISOString();
const court = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const erreur = (code, texte) => ({ code, corps: { erreur: texte } });
const AP = () => require('./equipe/appro');

// Le service est proposé sur la boutique : Louis ne l'a pas éteint, le produit est relié au fournisseur, et la boîte de
// la tour peut envoyer l'email promis
function proposee(b) {
  const r = AP().reglageDe(b);
  return !!r.pid && X.obj((b || {}).appro).alerte_retour !== false && require('../mail').branchee();
}
// La marque de la demande : une seule par boutique, par option et par adresse (l'adresse n'y est pas lisible)
function marque(b, cle, email) {
  return b.id + ':' + crypto.createHash('sha256').update(String(email).trim().toLowerCase() + '|' + cle).digest('hex').slice(0, 40);
}

/* ── le client : « prévenez-moi » ── */
async function inscrire(db, corps) {
  const slug = String((corps || {}).boutique || '');
  const b = /^[a-z0-9-]{3,48}$/.test(slug) ? await db.one('hq_boutiques', { eq: { slug } }) : null;
  if (!b || b.statut !== 'en_ligne') return erreur(404, 'Boutique introuvable.');
  if (corps.site) return { code: 200, corps: { ok: true } };          // le piège à robots
  if (!proposee(b)) return erreur(409, 'Ce service n\'est pas proposé sur cette boutique.');
  const email = String(corps.email || '').trim();
  if (!EMAIL.test(email)) return erreur(400, 'Cette adresse email n\'a pas l\'air complète.');
  const cle = AP().cleVariante(corps.variante), combi = AP().combinaisons(b).find((x) => x.cle === cle);
  if (!combi) return erreur(400, 'Cette option n\'existe pas sur cette boutique.');
  if (AP().ruptures(b).indexOf(cle) < 0) return erreur(409, 'Bonne nouvelle : cette option est de nouveau disponible. Rechargez la page pour la commander.');
  const n = await db.count(TABLE, { eq: { boutique_id: b.id, statut: 'attente' } }).catch(() => 0);
  if (n >= MAX_PAR_BOUTIQUE) return erreur(429, 'Nous avons déjà beaucoup de demandes en attente : revenez voir cette page dans quelques jours.');
  // la même demande faite deux fois ne fait qu'une ligne, et la réponse est la même (on ne dit pas si l'adresse est connue)
  await db.insert(TABLE, { boutique_id: b.id, createur_id: b.createur_id, email: email.toLowerCase(), cle, detail: court(combi.texte, 200), marque: marque(b, cle, email), statut: 'attente' }, { ignoreDuplicates: true, onConflict: 'marque' });
  return { code: 200, corps: { ok: true } };
}

/* ── l'email du retour ── */
function texteRetour(b, a, base) {
  const nom = (b.marque || {}).nom || b.nom, produit = court((b.contenu || {}).titre_produit || (b.produit || {}).nom_generique || b.nom, 90);   // le nom que portent ses commandes
  const quoi = a.cle ? produit + ' (' + a.detail + ')' : produit;
  return { sujet: court('De retour en stock : ' + quoi, 150),
    texte: 'Bonjour,\n\nVous nous aviez demandé de vous prévenir : ' + quoi + ' est de nouveau en stock.\n\n' + (base ? 'Voir le produit : ' + base + '\n\n' : '') +
      'Nous n\'avons rien mis de côté à votre nom : le stock est le même pour tout le monde.\n\n' +
      'C\'est le seul email que vous recevrez pour cette demande : votre adresse vient d\'être effacée de notre liste d\'attente.\n\n' + nom };
}
// Les options revenues, avec assez de pièces pour l'écrire (un stock que le fournisseur ne dit pas compte comme revenu)
function revenues(b) {
  const r = AP().reglageDe(b), vides = new Set(AP().ruptures(b)), stocks = X.obj(r.veille.stocks);
  return new Set(AP().combinaisons(b).filter((x) => {
    if (vides.has(x.cle)) return false;
    const st = stocks[r.correspondance[x.cle]];
    return st == null || Number(st) >= STOCK_MIN;
  }).map((x) => x.cle));
}
// Écrire aux clients qui attendaient une option revenue. La demande est marquée « prévenue » AVANT l'envoi (une seule
// main la prend, deux passages au même instant n'écrivent qu'une fois) ; si l'envoi échoue, elle retourne en attente.
async function prevenir(db, c, b, opts) {
  opts = opts || {};
  const M = require('../mail'), out = { prevenus: 0, restent: 0 };
  if (!M.branchee() || !b || b.statut !== 'en_ligne' || !K.ouvert(c) || !K.reglagesDe(b).ventes) return out;
  let attente = await db.select(TABLE, { eq: { boutique_id: b.id, statut: 'attente' }, order: 'created_at.asc', limit: 400 }).catch(() => []);
  if (!attente.length) return out;
  let ok = revenues(b);
  if (!attente.some((a) => ok.has(a.cle))) { out.restent = attente.length; return out; }
  // le stock est relu chez le fournisseur avant d'écrire, s'il date de plus de deux heures
  if (Date.now() - Date.parse(AP().reglageDe(b).veille.le || 0) > FRAIS_H * 3600000) {
    const v = await AP().veiller(db, c, b);
    b = v.b; ok = revenues(b);
  }
  const PUB = require('./publication'), COURRIEL = require('./courriel');
  const base = PUB.url(await PUB.lireEtat(db).catch(() => ({})), b);
  for (const a of attente) {
    if (!ok.has(a.cle)) { out.restent++; continue; }
    if (out.prevenus >= (opts.max || PAR_PASSAGE) || (opts.fin && Date.now() > opts.fin)) { out.restent++; continue; }
    if (!EMAIL.test(a.email || '')) { await db.remove(TABLE, { eq: { id: a.id } }).catch(() => null); continue; }
    const le = iso();
    const pris = await db.update(TABLE, { statut: 'prevenu', prevenu_le: le, updated_at: le }, { eq: { id: a.id, statut: 'attente' } }).catch(() => []);
    if (!pris || !pris.length) continue;
    try {
      const t = texteRetour(b, a, base);
      await M.envoyer({ to: a.email, subject: t.sujet, text: t.texte, html: COURRIEL.html(b, { sujet: t.sujet, texte: t.texte, titre: 'De retour en stock', bouton: base ? { texte: 'Voir le produit', url: base } : null, adresse: base }),
        nom: (b.marque || {}).nom || b.nom, transactionnel: true, messageId: require('./equipe/sav').idMessage(M, b.id, 'r' + a.id) });
    } catch (e) {
      await db.update(TABLE, { statut: 'attente', prevenu_le: null, updated_at: iso() }, { eq: { id: a.id } }).catch(() => null);
      out.erreur = court(e.message, 160); out.restent++;
      break;
    }
    // l'email est parti : l'adresse est effacée, il ne reste qu'un compte
    await db.update(TABLE, { email: null, marque: null, updated_at: iso() }, { eq: { id: a.id } }).catch(() => null);
    out.prevenus++;
  }
  return out;
}

/* ── ce que voit Louis ── */
async function vueBoutique(db, b) {
  const lignes = await db.select(TABLE, { eq: { boutique_id: b.id }, select: 'cle,detail,statut,prevenu_le', limit: 4000 }).catch(() => []);
  const par = new Map();
  let prevenus = 0;
  for (const a of lignes) {
    if (a.statut === 'prevenu') { prevenus++; continue; }
    const x = par.get(a.cle) || { cle: a.cle, detail: a.detail || 'Le produit', n: 0 };
    x.n++; par.set(a.cle, x);
  }
  const attente = Array.from(par.values()).sort((x, y) => y.n - x.n);
  return { proposee: proposee(b), active: X.obj((b || {}).appro).alerte_retour !== false, attente, total: attente.reduce((s, x) => s + x.n, 0), prevenus, stock_min: STOCK_MIN, jours: ATTENTE_JOURS };
}
async function attenteDe(db, b) { return db.count(TABLE, { eq: { boutique_id: b.id, statut: 'attente' } }).catch(() => 0); }

/* ── le passage régulier ── */
// Les demandes de plus de 90 jours sont effacées (l'adresse avec) ; puis, boutique par boutique, les clients dont
// l'option est revenue reçoivent leur email.
async function tick(db, fin) {
  const out = { prevenus: 0, effacees: 0 };
  const vieilles = await db.select(TABLE, { eq: { statut: 'attente' }, lt: { created_at: new Date(Date.now() - ATTENTE_JOURS * 86400000).toISOString() }, select: 'id', limit: 500 }).catch(() => []);
  if (vieilles.length) { await db.remove(TABLE, { in: { id: vieilles.map((x) => x.id) } }).catch(() => null); out.effacees = vieilles.length; }
  const lignes = await db.select(TABLE, { eq: { statut: 'attente' }, select: 'boutique_id', order: 'created_at.asc', limit: 2000 }).catch(() => []);
  const ids = Array.from(new Set(lignes.map((x) => x.boutique_id))).slice(0, 30);
  for (const id of ids) {
    if (fin && Date.now() > fin - 20000) break;
    const b = await db.one('hq_boutiques', { eq: { id } });
    if (!b || b.statut !== 'en_ligne') continue;
    const c = await db.one('hq_createurs', { eq: { id: b.createur_id } });
    if (!c || c.statut !== 'active') continue;
    try {
      const r = await prevenir(db, c, b, { fin: fin ? fin - 10000 : null });
      out.prevenus += r.prevenus;
      if (r.prevenus) await AP().alerter(db, c, b, 'retour:' + b.id, 'Sami : ' + r.prevenus + ' client' + (r.prevenus > 1 ? 's prévenus' : ' prévenu') + ' du retour en stock (' + ((b.marque || {}).nom || b.nom) + ')',
        r.prevenus + ' client' + (r.prevenus > 1 ? 's avaient' : ' avait') + ' demandé à être prévenu' + (r.prevenus > 1 ? 's' : '') + ' du retour d\'une option en rupture. L\'option est revenue chez le fournisseur : l\'email est parti, et ' + (r.prevenus > 1 ? 'leurs adresses sont effacées' : 'son adresse est effacée') + '.' + (r.restent ? '\n\n' + r.restent + ' autre' + (r.restent > 1 ? 's attendent' : ' attend') + ' encore.' : '')).catch(() => null);
    } catch (e) { if (e && (e.code === 'cle' || e.code === 'jeton' || e.code === 'limite')) break; }
  }
  return out;
}

module.exports = { TABLE, ATTENTE_JOURS, STOCK_MIN, MAX_PAR_BOUTIQUE, proposee, inscrire, texteRetour, revenues, prevenir, vueBoutique, attenteDe, tick };
