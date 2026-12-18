'use strict';
// Les deux registres du micro-entrepreneur, tirés des faits du Comptoir.
// - Le livre des recettes : chaque encaissement (une commande payée), dans l'ordre, avec sa date, sa référence, le
//   client, la nature de la vente, le montant et le mode d'encaissement. Un remboursement, ou un paiement repris par
//   une banque après un litige perdu, y figure en négatif, à sa date.
// - Le registre des achats : chaque commande payée au fournisseur, avec sa date, sa référence, le fournisseur, la
//   nature de l'achat, le montant et le mode de règlement.
// Les montants des recettes sont ceux que le client a payés (les frais de Stripe n'en sont pas retirés : un
// micro-entrepreneur déclare ce qu'il encaisse). Le code n'invente aucune ligne et n'en corrige aucune : ce que le
// Comptoir ne sait pas (la publicité, un abonnement, un achat fait ailleurs) reste à ajouter par Louis.
// Ce n'est pas un conseil comptable : à faire relire par un comptable.
const crypto = require('crypto');
const X = require('./equipe/commun');
const RL = require('./releve');

const PARIS = 'Europe/Paris';
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const court = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const jourDe = (d, fuseau) => { try { return new Date(d).toLocaleDateString('sv-SE', { timeZone: fuseau || PARIS }); } catch (e) { return new Date(d).toISOString().slice(0, 10); } };
const frDate = (j) => j.slice(8, 10) + '/' + j.slice(5, 7) + '/' + j.slice(0, 4);
const frNombre = (n) => r2(n).toFixed(2).replace('.', ',');

// La période demandée : une année, ou un mois de cette année
function periode(annee, mois) {
  const a = Math.round(Number(annee)), m = mois == null || mois === '' ? null : Math.round(Number(mois));
  if (!Number.isInteger(a) || a < 2020 || a > 2100) throw new Error('Année illisible.');
  if (m != null && (!Number.isInteger(m) || m < 1 || m > 12)) throw new Error('Mois illisible.');
  const prefixe = a + (m ? '-' + String(m).padStart(2, '0') : '');
  return { annee: a, mois: m, prefixe, nom: m ? MOIS[m - 1] + ' ' + a : 'année ' + a,
    // (large d'un jour de chaque côté : le tri fin se fait sur le jour, à l'heure du compte)
    depuis: new Date(Date.UTC(a, m ? m - 1 : 0, 1) - 2 * 86400000).toISOString(), jusqua: new Date(Date.UTC(m ? a : a + 1, m ? m : 0, 1) + 2 * 86400000).toISOString() };
}
async function commandesDe(db, c, p, large) {
  // un remboursement ou un achat peut tomber dans la période pour une commande payée bien avant : on remonte de 200 jours
  const depuis = large ? new Date(Date.parse(p.depuis) - 200 * 86400000).toISOString() : p.depuis;
  // (au-delà de mille lignes, la base lit page après page)
  const out = await db.select('hq_commandes', { eq: { createur_id: c.id }, gte: { created_at: depuis }, lte: { created_at: p.jusqua }, order: ['id.asc'], limit: 20000 });
  return out.filter((x) => x.test !== true);
}

/* ── le livre des recettes ── */
function natureDe(cmd) {
  const ls = X.tableau(cmd.lignes);
  const quoi = ls.map((l) => court(l.produit, 60) + (Number(l.quantite) > 1 || Number(l.lot) > 1 ? ' x ' + Math.max(1, Number(l.lot) || 1) * Math.max(1, Number(l.quantite) || 1) : '')).join(', ');
  return 'Vente de marchandises' + (quoi ? ' : ' + quoi : '');
}
async function recettes(db, c, opts) {
  const p = periode(opts.annee, opts.mois), fuseau = opts.fuseau || PARIS;
  const dans = (d) => jourDe(d, fuseau).indexOf(p.prefixe) === 0;
  const lignes = [];
  // la référence d'une recette est le numéro de sa facture, celle d'un remboursement le numéro de son avoir
  const pieces = await db.select(require('./factures').TABLE, { eq: { createur_id: c.id }, select: 'commande_id,type,numero,source', limit: 20000 }).catch(() => []);
  const factureDe = new Map(pieces.filter((x) => x.type === 'facture').map((x) => [x.commande_id, x.numero])), avoirDe = new Map(pieces.filter((x) => x.type === 'avoir').map((x) => [x.source, x.numero]));
  for (const cmd of await commandesDe(db, c, p, true)) {
    const client = court((cmd.client || {}).nom, 80) || 'Client', note = cmd.statut === 'annulee' ? 'Commande annulée : vérifie que le client a été remboursé' : '';
    if (dans(cmd.created_at)) lignes.push({ le: cmd.created_at, jour: jourDe(cmd.created_at, fuseau), ref: factureDe.get(cmd.id) || cmd.numero, commande: cmd.numero, client, nature: natureDe(cmd) + ' (commande ' + cmd.numero + ')', montant: r2(cmd.montant), mode: 'Carte bancaire (Stripe)', note: note || (factureDe.has(cmd.id) ? '' : 'Pas encore de facture pour cette commande') });
    // les remboursements partis chez Stripe, chacun à sa date
    const rb = X.obj(cmd.remboursement), partis = X.tableau(rb.liste).filter((x) => x && x.statut === 'succeeded' && Number(x.centimes) > 0);
    for (const x of partis) if (x.le && dans(x.le)) lignes.push({ le: x.le, jour: jourDe(x.le, fuseau), ref: avoirDe.get('r:' + x.id) || cmd.numero, commande: cmd.numero, client, nature: 'Remboursement de la commande ' + cmd.numero, montant: -r2(Number(x.centimes) / 100), mode: 'Carte bancaire (Stripe)', note: '' });
    // une commande marquée remboursée sans remboursement connu chez Stripe : la ligne est écrite, et signalée
    if (cmd.statut === 'remboursee' && !partis.length && dans(cmd.updated_at)) lignes.push({ le: cmd.updated_at, jour: jourDe(cmd.updated_at, fuseau), ref: cmd.numero, commande: cmd.numero, client, nature: 'Remboursement de la commande ' + cmd.numero, montant: -r2(cmd.montant), mode: 'À préciser', note: 'Remboursement noté à la main : vérifie sa date et son mode, et fais un avoir' });
    // un paiement repris par la banque (litige en cours ou perdu) : le montant contesté, à la date du litige
    const l = RL.litigeDe(cmd);
    if (l && RL.perteLitige(cmd) > 0 && l.cree_le && dans(l.cree_le)) lignes.push({ le: l.cree_le, jour: jourDe(l.cree_le, fuseau), ref: cmd.numero, commande: cmd.numero, client, nature: 'Paiement repris par la banque (litige ' + (l.statut === 'lost' ? 'perdu' : 'en cours') + ') : commande ' + cmd.numero, montant: -r2(l.centimes / 100), mode: 'Carte bancaire (Stripe)', note: l.statut === 'lost' ? '' : 'Litige en cours : la ligne disparaît s\'il est gagné' });
  }
  lignes.sort((x, y) => (x.le < y.le ? -1 : x.le > y.le ? 1 : 0));
  const encaisse = r2(lignes.filter((x) => x.montant > 0).reduce((s, x) => s + x.montant, 0)), rendu = r2(-lignes.filter((x) => x.montant < 0).reduce((s, x) => s + x.montant, 0));
  return { periode: p, lignes, encaisse, rendu, net: r2(encaisse - rendu), a_verifier: lignes.filter((x) => x.note).length };
}
// Mois par mois sur l'année : ce qui a été encaissé, rendu, et le net (le chiffre que Louis rapproche de sa déclaration)
async function resume(db, c, opts) {
  const an = await recettes(db, c, { annee: opts.annee, fuseau: opts.fuseau });
  const ach = await achats(db, c, { annee: opts.annee, fuseau: opts.fuseau });
  const mois = MOIS.map((nom, k) => {
    const pre = an.periode.annee + '-' + String(k + 1).padStart(2, '0');
    const ls = an.lignes.filter((x) => x.jour.indexOf(pre) === 0), as = ach.lignes.filter((x) => x.jour.indexOf(pre) === 0);
    const enc = r2(ls.filter((x) => x.montant > 0).reduce((s, x) => s + x.montant, 0)), ren = r2(-ls.filter((x) => x.montant < 0).reduce((s, x) => s + x.montant, 0));
    return { mois: k + 1, nom, ventes: ls.filter((x) => x.montant > 0).length, encaisse: enc, rendu: ren, net: r2(enc - ren), achats: r2(as.reduce((s, x) => s + x.montant, 0)), achats_n: as.length };
  });
  return { annee: an.periode.annee, mois, encaisse: an.encaisse, rendu: an.rendu, net: an.net, achats: ach.total, a_verifier: an.a_verifier + ach.a_verifier };
}

/* ── le registre des achats ── */
async function achats(db, c, opts) {
  const p = periode(opts.annee, opts.mois), fuseau = opts.fuseau || PARIS;
  const dans = (d) => jourDe(d, fuseau).indexOf(p.prefixe) === 0;
  const lignes = [];
  for (const cmd of await commandesDe(db, c, p, true)) {
    const ap = X.obj(cmd.appro), cout = X.obj(ap.cout), cj = X.obj(ap.cj);
    if (!cout.le || !Number.isFinite(Number(cout.eur)) || Number(cout.eur) <= 0 || !dans(cout.le)) continue;
    if (cj.bac_a_sable === true) continue;                       // un essai chez le fournisseur : rien n'a été payé
    const estCj = ap.fournisseur === 'cj';
    const produit = court(((X.tableau(cmd.lignes)[0]) || {}).produit, 60);
    lignes.push({ le: cout.le, jour: jourDe(cout.le, fuseau), ref: estCj ? court(cj.numero || cj.orderId || cmd.numero, 60) : court(ap.reference || cmd.numero, 60), fournisseur: estCj ? 'CJ Dropshipping' : 'Fournisseur (commande passée à la main)',
      nature: 'Achat de marchandises' + (produit ? ' : ' + produit : '') + ' (commande client ' + cmd.numero + ')', montant: r2(cout.eur), devise: estCj && Number(cout.usd) > 0 ? frNombre(cout.usd) + ' USD au taux ' + String(cout.taux || '').replace('.', ',') : '',
      mode: estCj ? 'Solde du compte CJ' : 'À préciser', note: estCj ? '' : 'Commande passée à la main : précise le mode de règlement' + (ap.reference ? '' : ' et la référence de la facture') });
  }
  lignes.sort((x, y) => (x.le < y.le ? -1 : x.le > y.le ? 1 : 0));
  return { periode: p, lignes, total: r2(lignes.reduce((s, x) => s + x.montant, 0)), a_verifier: lignes.filter((x) => x.note).length };
}

/* ── le fichier : un CSV que les tableurs français ouvrent directement (point-virgule, virgule décimale) ── */
// Une cellule qui commence par = + - @ serait lue comme une formule par le tableur : elle est neutralisée
const cellule = (v) => { let s = String(v == null ? '' : v).replace(/[\r\n]+/g, ' '); if (/^[=+\-@\t]/.test(s) && !/^-?\d+(,\d+)?$/.test(s)) s = '\'' + s; return /[";]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
function csv(titre, vendeur, r, colonnes, ligneDe, pied) {
  const v = require('./vitrine/legal').vendeur(vendeur || {}), corps = r.lignes.map((x) => ligneDe(x).map(cellule).join(';'));
  const empreinte = crypto.createHash('sha256').update(corps.join('\n')).digest('hex');
  const tete = [
    [titre, r.periode.nom].map(cellule).join(';'),
    ['Entreprise', court(v.nomLegal || '', 120), 'SIRET', court(v.siret || '', 20)].map(cellule).join(';'),
    ['Établi le', new Date().toLocaleString('fr-FR', { timeZone: PARIS }), 'Lignes', String(r.lignes.length), 'Empreinte des lignes (SHA-256)', empreinte].map(cellule).join(';'),
    '',
    colonnes.map(cellule).join(';')
  ];
  return '\ufeff' + tete.concat(corps, [''], pied.map((l) => l.map(cellule).join(';'))).join('\r\n') + '\r\n';
}
function csvRecettes(vendeur, r) {
  return csv('Livre des recettes', vendeur, r, ['Date d\'encaissement', 'Référence', 'Client', 'Nature', 'Montant (EUR)', 'Mode d\'encaissement', 'À vérifier'],
    (x) => [frDate(x.jour), x.ref, x.client, x.nature, frNombre(x.montant), x.mode, x.note],
    [['', '', '', 'Encaissé', frNombre(r.encaisse)], ['', '', '', 'Remboursé ou repris', frNombre(-r.rendu)], ['', '', '', 'Net de la période', frNombre(r.net)],
      ['Les montants sont ceux payés par les clients, frais de Stripe non déduits. Ce que le Comptoir ne connaît pas (une vente faite ailleurs) est à ajouter. À conserver 10 ans avec les pièces. À faire relire par un comptable.']]);
}
function csvAchats(vendeur, r) {
  return csv('Registre des achats', vendeur, r, ['Date de règlement', 'Référence', 'Fournisseur', 'Nature', 'Montant (EUR)', 'Montant d\'origine', 'Mode de règlement', 'À vérifier'],
    (x) => [frDate(x.jour), x.ref, x.fournisseur, x.nature, frNombre(x.montant), x.devise, x.mode, x.note],
    [['', '', '', 'Total de la période', frNombre(r.total)],
      ['Seules les commandes payées aux fournisseurs depuis le Comptoir sont ici. La publicité, les abonnements et tout achat fait ailleurs sont à ajouter. À conserver 10 ans avec les pièces. À faire relire par un comptable.']]);
}

module.exports = { MOIS, periode, recettes, achats, resume, csvRecettes, csvAchats, cellule };
