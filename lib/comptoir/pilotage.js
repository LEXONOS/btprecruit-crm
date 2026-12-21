// Le pilotage : les vrais chiffres des boutiques, calculés par le code à partir de ce qui s'est réellement passé.
//
// - La marge de chaque commande : ce que le client a payé, moins la TVA (si le vendeur y est assujetti), les frais de
//   paiement, et ce que le fournisseur a coûté. Le coût fournisseur est le coût RÉEL quand il est connu (le montant payé
//   chez CJ, ou celui que Louis a noté à la main) ; sinon c'est le coût prévu par le comparatif de Sami, et c'est dit
//   (« estimé »). Une commande remboursée ne rapporte rien et garde ses coûts : elle compte comme une perte.
// - Le bilan d'une période (7, 30 ou 90 jours), par boutique et au total : ventes, marge, publicité saisie par Louis,
//   résultat après pub, entonnoir (visites, paniers, paiements ouverts, commandes), délais réels d'expédition et de
//   livraison, taux de remboursement, part des commandes qui ont écrit au service client.
// - Ce qui demande Louis aujourd'hui : des commandes payées pas encore passées au fournisseur, des colis en retard sur
//   la promesse de la boutique, des clients qui attendent une réponse, une rétractation à rembourser, une marge
//   réelle sous la marge prévue, une boutique qui vend à perte après pub.
//
// Rien n'est estimé en silence : chaque chiffre dit s'il est réel ou estimé, et sur combien de commandes il repose.
'use strict';
const K = require('./index');
const E = require('./economie');

const r2 = (x) => Math.round((Number(x) || 0) * 100) / 100;
const PERIODES = [7, 30, 90];
const PARIS = 'Europe/Paris';
const jourDe = (d, fuseau) => { try { return new Date(d).toLocaleDateString('sv-SE', { timeZone: fuseau || PARIS }); } catch (e) { return new Date(d).toISOString().slice(0, 10); } };
const compte = (cmd) => cmd.test !== true && cmd.statut !== 'annulee';
const unitesDe = (cmd) => (Array.isArray(cmd.lignes) ? cmd.lignes : []).reduce((s, l) => s + Math.max(1, Math.round(Number(l.lot) || 1)) * Math.max(1, Math.round(Number(l.quantite) || 1)), 0);
// le moment d'une étape, lu dans le journal de la commande (« Expédiée… », « Livrée… »)
// le délai (en jours) entre une commande et un moment de son journal ; un moment daté avant la commande, ou une date
// illisible, ne fait pas un délai (« −0,5 j réels » n'a pas de sens)
function delaiDepuis(cmd, moment) {
  const d = (Date.parse(moment) - Date.parse(cmd && cmd.created_at)) / 86400000;
  return Number.isFinite(d) && d >= 0 && d < 365 ? d : null;
}
function momentDe(cmd, motif) { const j = (Array.isArray(cmd.journal) ? cmd.journal : []).filter((x) => x && motif.test(String(x.quoi || ''))); return j.length ? j[j.length - 1].le : null; }

// La marge d'une commande
function margeCommande(cmd, b, vendeur) {
  const assujetti = (vendeur || {}).tva === 'assujetti';
  const remboursee = cmd.statut === 'remboursee';
  const paye = r2(cmd.montant);
  // un remboursement partiel (un geste, un article rendu sur deux) sort du chiffre ; un remboursement total l'annule
  const rendu = remboursee ? paye : Math.min(paye, r2(require('./remboursement').renduEur(cmd)));
  const ca = r2(paye - rendu);
  const tva = assujetti ? r2(ca - ca / (1 + E.TVA)) : 0;
  // (Stripe garde ses frais quand une commande est remboursée) : les frais réels lus chez Stripe, sinon l'estimation
  const RL = require('./releve'), fraisReels = RL.fraisEur(cmd);
  const paiement = fraisReels != null ? r2(fraisReels) : paye > 0 ? r2(paye * E.STRIPE.pct + E.STRIPE.fixe) : 0;
  // un litige perdu (ou en cours) : ce que la banque a repris sur le compte, frais de litige compris
  const litige = r2(RL.perteLitige(cmd));
  const ap = cmd.appro || {}, unites = unitesDe(cmd);
  const prevuUnite = Number((((b || {}).produit || {}).fournisseur || {}).cout_rendu) || Number(((b || {}).produit || {}).cout_estime_eur) || 0;
  const prevu = r2(prevuUnite * unites);
  const reel = ap.cout && Number.isFinite(Number(ap.cout.eur)) ? r2(ap.cout.eur) : null;
  // une commande d'essai chez le fournisseur (bac à sable) ou pas encore commandée : le coût prévu
  const fournisseur = reel != null ? reel : prevu;
  const net = r2(ca - tva);
  const marge = r2(net - paiement - fournisseur - litige);
  return { ca, tva, net, paiement, paiement_reel: fraisReels != null, litige, fournisseur, fournisseur_reel: reel != null, fournisseur_prevu: prevu, unites, marge, taux: net > 0 ? Math.round((marge / net) * 1000) / 10 : null, remboursee, rendu: remboursee ? 0 : rendu, ecart_cout: reel != null && prevu > 0 ? r2(reel - prevu) : null };
}

/* ── la publicité, saisie par Louis (par boutique et par jour, en euros) ── */
function pubDe(b) { const p = ((b || {}).pilotage || {}).pub; return p && typeof p === 'object' ? p : {}; }
async function noterPub(db, b, jour, montant) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(jour || ''))) throw new Error('jour illisible');
  const j = new Date(jour + 'T12:00:00Z');
  if (!Number.isFinite(j.getTime()) || j.getTime() > Date.now() + 86400000 || j.getTime() < Date.now() - 400 * 86400000) throw new Error('Ce jour est hors de la période suivie.');
  const n = Number(String(montant == null ? '' : montant).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 100000) throw new Error('Montant illisible.');
  const frais = await db.one('hq_boutiques', { eq: { id: b.id } });
  const pub = Object.assign({}, pubDe(frais));
  if (n === 0) delete pub[jour]; else pub[jour] = r2(n);
  // on garde 400 jours
  const limite = jourDe(Date.now() - 400 * 86400000);
  Object.keys(pub).forEach((k) => { if (k < limite) delete pub[k]; });
  const pilotage = Object.assign({}, frais.pilotage || {}, { pub, maj_le: new Date().toISOString() });
  await db.update('hq_boutiques', { pilotage }, { eq: { id: b.id } });
  return Object.assign({}, frais, { pilotage });
}

/* ── le bilan d'une période ── */
function vide() { return { commandes: 0, ca: 0, tva: 0, paiement: 0, fournisseur: 0, litiges: 0, marge: 0, pub: 0, resultat: 0, unites: 0, remboursees: 0, couts_reels: 0, frais_reels: 0, vues: 0, paniers: 0, paiements: 0 }; }
function finir(t) {
  const net = t.ca - t.tva;
  ['ca', 'tva', 'paiement', 'fournisseur', 'litiges', 'marge', 'pub'].forEach((k) => { t[k] = r2(t[k]); });
  t.resultat = r2(t.marge - t.pub);
  t.taux_marge = net > 0 ? Math.round((t.marge / net) * 1000) / 10 : null;
  t.panier_moyen = t.commandes > t.remboursees ? r2(t.ca / (t.commandes - t.remboursees)) : null;
  // (plus de commandes que de visites comptées : des visites ont échappé au compteur, un bloqueur ou une commande passée
  // d'ailleurs ; un taux au-dessus de 100 % ne veut rien dire, il n'est pas donné)
  t.conversion = t.vues > 0 && t.vues >= t.commandes ? Math.round((t.commandes / t.vues) * 10000) / 100 : null;
  t.roas = t.pub > 0 ? Math.round((t.ca / t.pub) * 100) / 100 : null;
  t.cout_par_commande = t.pub > 0 && t.commandes > 0 ? r2(t.pub / t.commandes) : null;
  t.taux_remboursement = t.commandes > 0 ? Math.round((t.remboursees / t.commandes) * 1000) / 10 : null;
  return t;
}
const mediane = (xs) => { const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b); return s.length ? Math.round((s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) * 10) / 10 : null; };

async function bilan(db, c, opts) {
  opts = opts || {};
  const jours = PERIODES.indexOf(Number(opts.jours)) >= 0 ? Number(opts.jours) : 30;
  const fuseau = opts.fuseau || PARIS;
  const debutJour = jourDe(Date.now() - (jours - 1) * 86400000, fuseau);
  const depuis = new Date(Date.now() - (jours + 1) * 86400000).toISOString();
  const bs = (await db.select('hq_boutiques', { eq: { createur_id: c.id }, not_in: { statut: ['archivee'] }, select: 'id,nom,slug,statut,marque,produit,offre,reglages,pilotage,cout_usd,publie_le', limit: 200 }).catch(() => []));
  const parId = new Map(bs.map((b) => [b.id, b]));
  const cmds = (await db.select('hq_commandes', { eq: { createur_id: c.id }, gte: { created_at: depuis }, order: ['created_at.desc'], limit: 2000 }).catch(() => [])).filter((x) => compte(x) && jourDe(x.created_at, fuseau) >= debutJour);
  const total = vide(), parBoutique = new Map(), parJour = new Map();
  for (let k = jours - 1; k >= 0; k--) parJour.set(jourDe(Date.now() - k * 86400000, fuseau), { jour: jourDe(Date.now() - k * 86400000, fuseau), commandes: 0, ca: 0, marge: 0, couts: 0, pub: 0 });
  const lignes = [], delaisExp = new Map(), delaisLiv = new Map();
  const de = (id) => { if (!parBoutique.has(id)) parBoutique.set(id, vide()); return parBoutique.get(id); };
  for (const cmd of cmds) {
    const b = parId.get(cmd.boutique_id);
    if (!b) continue;
    const m = margeCommande(cmd, b, opts.vendeur);
    for (const t of [total, de(b.id)]) {
      t.commandes++; t.ca += m.ca; t.tva += m.tva; t.paiement += m.paiement; t.fournisseur += m.fournisseur; t.litiges += m.litige; t.marge += m.marge; t.unites += m.unites;
      if (m.remboursee) t.remboursees++;
      if (m.fournisseur_reel) t.couts_reels++;
      if (m.paiement_reel) t.frais_reels++;
    }
    const j = parJour.get(jourDe(cmd.created_at, fuseau));
    if (j) { j.commandes++; j.ca += m.ca; j.marge += m.marge; j.couts += m.ca - m.marge; }
    // les délais réels : du paiement à l'expédition, du paiement à la livraison (en jours)
    const exp = momentDe(cmd, /^Expédiée/), liv = momentDe(cmd, /^Livrée/);
    const dExp = exp ? delaiDepuis(cmd, exp) : null, dLiv = liv ? delaiDepuis(cmd, liv) : null;
    if (dExp != null) { if (!delaisExp.has(b.id)) delaisExp.set(b.id, []); delaisExp.get(b.id).push(dExp); }
    if (dLiv != null) { if (!delaisLiv.has(b.id)) delaisLiv.set(b.id, []); delaisLiv.get(b.id).push(dLiv); }
    if (lignes.length < 80) lignes.push({ id: cmd.id, numero: cmd.numero, boutique_id: b.id, boutique: (b.marque || {}).nom || b.nom, le: cmd.created_at, statut: cmd.statut, ca: m.ca, paiement: m.paiement, paiement_reel: m.paiement_reel, litige: m.litige, fournisseur: m.fournisseur, reel: m.fournisseur_reel, marge: m.marge, taux: m.taux, ecart_cout: m.ecart_cout });
  }
  // la pub saisie et l'audience, jour par jour
  const stats = bs.length ? await db.select('hq_comptoir_stats', { in: { boutique_id: bs.map((b) => b.id) }, gte: { jour: debutJour }, limit: 5000 }).catch(() => []) : [];
  for (const s of stats) {
    const cpt = s.compteurs || {}, t = de(s.boutique_id);
    for (const x of [total, t]) { x.vues += Number(cpt.vues) || 0; x.paniers += Number(cpt.paniers) || 0; x.paiements += Number(cpt.paiements) || 0; }
  }
  for (const b of bs) {
    const pub = pubDe(b);
    for (const jour of Object.keys(pub)) {
      if (jour < debutJour || !parJour.has(jour)) continue;
      const n = Number(pub[jour]) || 0;
      total.pub += n; de(b.id).pub += n; parJour.get(jour).pub += n;
    }
  }
  const boutiques = bs.filter((b) => parBoutique.has(b.id) || b.statut === 'en_ligne').map((b) => {
    const t = finir(parBoutique.get(b.id) || vide());
    const u = E.uniteDeVente({ prix: Number((b.offre || {}).prix) || 0, achat: Number(((b.produit || {}).fournisseur || {}).prix) || Number((b.produit || {}).cout_estime_eur) || 0, port: Number(((b.produit || {}).fournisseur || {}).port) || 0, hors_ue: ['ue', 'france'].indexOf((((b.produit || {}).fournisseur || {}).entrepot)) < 0, assujetti: (opts.vendeur || {}).tva === 'assujetti', emballage: 0 });
    const promis = K.datesLivraison(b.offre || {}, K.reglagesDe(b));
    return Object.assign({ id: b.id, nom: (b.marque || {}).nom || b.nom, statut: b.statut, ventes: !!K.reglagesDe(b).ventes, prevu: { marge: u.marge, taux_marge: u.taux_marge, cpa_max: u.cpa_max, roas_seuil: u.roas_seuil }, promis: { jours_min: promis.jours_min, jours_max: promis.jours_max },
      delai_expedition: mediane(delaisExp.get(b.id) || []), delai_livraison: mediane(delaisLiv.get(b.id) || []), livrees: (delaisLiv.get(b.id) || []).length, pub_jours: Object.keys(pubDe(b)).filter((j) => j >= debutJour).length }, t);
  }).sort((x, y) => y.ca - x.ca || y.vues - x.vues);
  const serie = Array.from(parJour.values()).map((j) => ({ jour: j.jour, commandes: j.commandes, ca: r2(j.ca), marge: r2(j.marge), couts: r2(j.couts), pub: r2(j.pub) }));
  return { jours, debut: debutJour, total: finir(total), boutiques, serie, commandes: lignes, assujetti: (opts.vendeur || {}).tva === 'assujetti', hypotheses: { paiement: (E.STRIPE.pct * 100).toFixed(1).replace('.', ',') + ' % + ' + E.STRIPE.fixe.toFixed(2).replace('.', ',') + ' € par commande (tarif Stripe des cartes européennes, estimé)' } };
}

// La date promise au client pour une commande encore en route (null si elle est livrée, remboursée ou annulée), et si
// elle est dépassée d'un jour
function promesse(x, b) {
  if (!b || ['payee', 'preparation', 'expediee'].indexOf(x.statut) < 0) return null;
  const max = K.datesLivraison(b.offre || {}, K.reglagesDe(b), new Date(x.created_at)).max;
  return { le: max.toISOString(), retard: x.test !== true && Date.now() > max.getTime() + 86400000 };
}
// Les commandes qui ont dépassé d'un jour la date promise par leur boutique, ni livrées ni remboursées
function enRetard(cmds, parId) { return cmds.filter((x) => { const p = promesse(x, parId.get(x.boutique_id)); return !!p && p.retard; }); }
// L'email qui partirait pour une commande en retard, sans rien envoyer (ce que Louis lit avant de cliquer)
async function apercuRetard(db, c, id) {
  const CMD = require('./commandes');
  const x = await db.one('hq_commandes', { eq: { id, createur_id: c.id } });
  const b = x && await db.one('hq_boutiques', { eq: { id: x.boutique_id, createur_id: c.id } });
  const p = x && b && promesse(x, b);
  if (!p || !p.retard) return null;
  const PUB = require('./publication');
  return Object.assign({ a: (x.client || {}).email || null, deja: CMD.retardPrevenu(x) }, CMD.texteRetard(b, x, PUB.url(await PUB.lireEtat(db).catch(() => ({})), b)));
}
// Prévenir les clients en retard : ceux que Louis a choisis (son clic), ou tous quand il a allumé le réglage
async function prevenirRetards(db, c, ids) {
  const CMD = require('./commandes');
  const bs = await db.select('hq_boutiques', { eq: { createur_id: c.id }, not_in: { statut: ['archivee'] }, limit: 200 }).catch(() => []);
  const parId = new Map(bs.map((b) => [b.id, b]));
  const cmds = (await db.select('hq_commandes', { eq: { createur_id: c.id }, gte: { created_at: new Date(Date.now() - 90 * 86400000).toISOString() }, limit: 2000 }).catch(() => [])).filter(compte);
  const choisies = ids ? new Set(ids.map(Number)) : null;
  let n = 0;
  for (const x of enRetard(cmds, parId)) {
    if (choisies && !choisies.has(x.id)) continue;
    if (n >= 40) break;
    if (await CMD.prevenirRetard(db, parId.get(x.boutique_id), x)) n++;
  }
  return n;
}

/* ── ce qui demande Louis aujourd'hui ── */
async function alertes(db, c, opts) {
  opts = opts || {};
  const out = [];
  const bs = await db.select('hq_boutiques', { eq: { createur_id: c.id }, not_in: { statut: ['archivee'] }, select: 'id,nom,marque,statut,offre,produit,reglages,pilotage,appro,visite', limit: 200 }).catch(() => []);
  const noms = new Map(bs.map((b) => [b.id, (b.marque || {}).nom || b.nom]));
  // 0. ce que la veille du fournisseur a vu : une variante en rupture, une fiche retirée, un prix qui a monté cette semaine
  const AP = require('./equipe/appro');
  for (const b of bs) {
    if (b.statut !== 'en_ligne') continue;
    const r = AP.reglageDe(b), combis = AP.combinaisons(b);
    if (!r.pid || !r.veille.le) continue;
    const vides = new Set((r.veille.ruptures || []));
    const touchees = combis.filter((x) => vides.has(r.correspondance[x.cle])).map((x) => x.texte);
    const attendent = touchees.length ? await require('./retour-stock').attenteDe(db, b) : 0;
    if (r.veille.disparue) out.push({ niveau: 'urgent', cle: 'fiche:' + b.id, titre: noms.get(b.id) + ' : la fiche du fournisseur ne répond plus', detail: 'elle a peut-être été retirée du catalogue de CJ : les commandes ne pourront plus partir', lien: '#/b/' + b.id });
    else if (touchees.length) out.push({ niveau: 'urgent', cle: 'rupture:' + b.id, titre: noms.get(b.id) + ' : ' + (touchees.length > 1 ? touchees.length + ' variantes en rupture' : 'une variante en rupture') + ' chez le fournisseur', detail: touchees.slice(0, 5).join(', ') + (r.bloquer_ruptures ? ' · ne peut plus être payée sur la boutique tant que le stock n\'est pas revenu' : ' · elle se vend toujours : tu l\'as choisi') + (attendent ? ' · ' + attendent + ' client' + (attendent > 1 ? 's attendent' : ' attend') + ' son retour' : ''), lien: '#/b/' + b.id });
    const hausses = (r.veille.faits || []).filter((f) => f.quoi === 'hausse' && Date.now() - Date.parse(f.le) < 7 * 86400000);
    if (hausses.length) out.push({ niveau: 'attention', cle: 'prix:' + b.id, titre: noms.get(b.id) + ' : le prix du fournisseur a monté', detail: hausses.slice(0, 3).map((f) => f.nom + ' : ' + Number(f.avant).toFixed(2).replace('.', ',') + ' $ puis ' + Number(f.apres).toFixed(2).replace('.', ',') + ' $').join(' · '), lien: '#/b/' + b.id });
  }
  const parId = new Map(bs.map((b) => [b.id, b]));
  const depuis = new Date(Date.now() - 90 * 86400000).toISOString();
  const cmds = (await db.select('hq_commandes', { eq: { createur_id: c.id }, gte: { created_at: depuis }, limit: 2000 }).catch(() => [])).filter(compte);
  const age = (d) => (Date.now() - Date.parse(d)) / 86400000;
  const n = (k, un, plusieurs) => k + ' ' + (k > 1 ? plusieurs : un);
  // 1. payées, pas encore passées au fournisseur
  const aCommander = cmds.filter((x) => x.statut === 'payee' && ['paiement', 'payee', 'expediee', 'livree', 'commandee'].indexOf((x.appro || {}).etat) < 0);
  if (aCommander.length) {
    const vieux = Math.max(...aCommander.map((x) => age(x.created_at)));
    out.push({ niveau: vieux > 1 ? 'urgent' : 'attention', cle: 'a_commander', titre: n(aCommander.length, 'commande payée à passer au fournisseur', 'commandes payées à passer au fournisseur'), detail: aCommander.slice(0, 6).map((x) => x.numero).join(', ') + (aCommander.length > 6 ? '…' : '') + (vieux > 1 ? ' · la plus ancienne attend depuis ' + Math.floor(vieux) + ' jour' + (vieux >= 2 ? 's' : '') : ''), lien: '#/commandes' });
  }
  // 2. en retard sur la promesse de la boutique (ni livrées ni remboursées)
  const retard = enRetard(cmds, parId);
  if (retard.length) {
    const CMD = require('./commandes');
    const aPrevenir = retard.filter((x) => !CMD.retardPrevenu(x) && (x.client || {}).email);
    out.push({ niveau: 'urgent', cle: 'retard', titre: n(retard.length, 'commande en retard sur ta promesse de livraison', 'commandes en retard sur ta promesse de livraison'), detail: retard.slice(0, 6).map((x) => x.numero + ' (' + Math.floor(age(x.created_at)) + ' j)').join(', ') + (retard.length > 6 ? '…' : '') + (aPrevenir.length ? ' · préviens le client avant qu\'il n\'écrive' : ' · clients prévenus'), lien: '#/commandes',
      action: aPrevenir.length ? { op: 'retard_prevenir', commandes: aPrevenir.map((x) => x.id), texte: aPrevenir.length > 1 ? 'Prévenir ces ' + aPrevenir.length + ' clients' : 'Prévenir ce client' } : null });
  }
  // 3. sans numéro de colis longtemps après avoir été commandées
  const sansSuivi = cmds.filter((x) => x.statut === 'preparation' && !((x.suivi || {}).numero) && age(x.updated_at || x.created_at) > 5 && age(x.created_at) > 6);
  if (sansSuivi.length) out.push({ niveau: 'attention', cle: 'sans_suivi', titre: n(sansSuivi.length, 'commande en préparation depuis plus de 5 jours, sans numéro de colis', 'commandes en préparation depuis plus de 5 jours, sans numéro de colis'), detail: sansSuivi.slice(0, 6).map((x) => x.numero).join(', '), lien: '#/commandes' });
  // 4. le fournisseur a annulé
  const annulees = cmds.filter((x) => (x.appro || {}).etat === 'annulee_fournisseur' && ['payee', 'preparation'].indexOf(x.statut) >= 0);
  if (annulees.length) out.push({ niveau: 'urgent', cle: 'annulee_fournisseur', titre: n(annulees.length, 'commande annulée par le fournisseur', 'commandes annulées par le fournisseur'), detail: annulees.map((x) => x.numero).join(', ') + ' · recommande ou rembourse', lien: '#/commandes' });
  // 4 bis. les remboursements : un échec (le client n'a rien reçu), un doute à lever, une attente chez Stripe
  const RB = require('./remboursement');
  const rbEchec = cmds.filter((x) => x.statut !== 'remboursee' && RB.etatDe(x).liste.some((y) => y.statut === 'failed' && age(y.le) < 30));
  if (rbEchec.length) out.push({ niveau: 'urgent', cle: 'remboursement_echec', titre: n(rbEchec.length, 'remboursement a échoué', 'remboursements ont échoué'), detail: rbEchec.slice(0, 6).map((x) => x.numero).join(', ') + ' · le client n\'a rien reçu, l\'argent est revenu sur ton solde Stripe : rembourse-le autrement', lien: '#/commandes' });
  const rbDoute = cmds.filter((x) => RB.etatDe(x).en_cours);
  if (rbDoute.length) out.push({ niveau: 'urgent', cle: 'remboursement_doute', titre: n(rbDoute.length, 'remboursement à vérifier chez Stripe', 'remboursements à vérifier chez Stripe'), detail: rbDoute.slice(0, 6).map((x) => x.numero).join(', ') + ' · Stripe n\'a pas répondu : ouvre la commande et clique « Vérifier chez Stripe »', lien: '#/commandes' });
  const rbAttente = cmds.filter((x) => RB.etatDe(x).liste.some((y) => y.statut === 'pending' && y.attente === 'insufficient_funds'));
  if (rbAttente.length) out.push({ niveau: 'attention', cle: 'remboursement_attente', titre: n(rbAttente.length, 'remboursement attend que ton solde Stripe le couvre', 'remboursements attendent que ton solde Stripe les couvre'), detail: rbAttente.slice(0, 6).map((x) => x.numero).join(', ') + ' · le client n\'est pas encore remboursé : il le sera dès que ton solde Stripe le permet', lien: '#/commandes' });
  // 4 ter. les avis que le contrôle automatique a retenus : à lire avant publication
  const avisALire = await db.select('hq_comptoir_avis', { eq: { createur_id: c.id, statut: 'a_verifier' }, select: 'id,boutique_id', limit: 100 }).catch(() => []);
  if (avisALire.length) out.push({ niveau: 'attention', cle: 'avis', titre: n(avisALire.length, 'avis client à lire avant publication', 'avis clients à lire avant publication'), detail: 'le contrôle automatique les a retenus (un lien, des coordonnées, un mot grossier) : publie-les, ou refuse-les avec un motif', lien: '#/b/' + avisALire[0].boutique_id });
  // 5. les clients qui attendent une réponse
  const fils = await db.select('hq_comptoir_messages', { eq: { createur_id: c.id, statut: 'nouveau' }, is: { fil: null }, select: 'id,boutique_id,updated_at,created_at,sav', limit: 300 }).catch(() => []);
  const attente = fils.filter((f) => ((f.sav || {}).categorie) !== 'spam');
  if (attente.length) {
    const vieux = Math.max(...attente.map((f) => age(f.updated_at || f.created_at)));
    const urgents = attente.filter((f) => (f.sav || {}).urgence === 'haute').length;
    out.push({ niveau: urgents || vieux > 1 ? 'urgent' : 'attention', cle: 'messages', titre: n(attente.length, 'client attend ta réponse', 'clients attendent ta réponse'), detail: (urgents ? n(urgents, 'urgent', 'urgents') + ' · ' : '') + (vieux > 1 ? 'le plus ancien depuis ' + Math.floor(vieux) + ' jour' + (vieux >= 2 ? 's' : '') : 'arrivé' + (attente.length > 1 ? 's' : '') + ' aujourd\'hui'), lien: '#/messages' });
  }
  // 6. les rétractations à rembourser (14 jours)
  const rets = await db.select('hq_comptoir_retractations', { eq: { createur_id: c.id, statut: 'recue' }, select: 'id,numero,recue_le', limit: 100 }).catch(() => []);
  if (rets.length) {
    const reste = Math.min(...rets.map((x) => 14 - age(x.recue_le)));
    out.push({ niveau: reste < 5 ? 'urgent' : 'attention', cle: 'retractations', titre: n(rets.length, 'rétractation à traiter', 'rétractations à traiter'), detail: reste > 0 ? 'remboursement dû dans ' + Math.max(1, Math.ceil(reste)) + ' jour' + (reste > 1 ? 's' : '') + ' au plus tard' : 'le délai légal de 14 jours est dépassé', lien: '#/commandes' });
  }
  // 7. par boutique, sur 30 jours : la marge réelle sous la marge prévue, la vente à perte après pub
  const b30 = opts.bilan && opts.bilan.jours === 30 ? opts.bilan : await bilan(db, c, { jours: 30, vendeur: opts.vendeur, fuseau: opts.fuseau });
  for (const x of b30.boutiques) {
    if (x.commandes - x.remboursees >= 3 && x.couts_reels >= 3 && x.prevu.taux_marge > 0 && x.taux_marge != null && x.taux_marge < x.prevu.taux_marge - 8) out.push({ niveau: 'attention', cle: 'marge:' + x.id, titre: noms.get(x.id) + ' : la marge réelle est sous la marge prévue', detail: String(x.taux_marge).replace('.', ',') + ' % réels contre ' + String(x.prevu.taux_marge).replace('.', ',') + ' % prévus, sur ' + x.commandes + ' commandes : le fournisseur ou le port coûtent plus que le comparatif', lien: '#/pilotage' });
    if (x.pub > 0 && x.commandes >= 3 && x.resultat < 0) out.push({ niveau: 'urgent', cle: 'perte:' + x.id, titre: noms.get(x.id) + ' vend à perte après pub', detail: 'sur 30 jours : ' + String(r2(x.marge)).replace('.', ',') + ' € de marge pour ' + String(r2(x.pub)).replace('.', ',') + ' € de pub' + (x.prevu.cpa_max ? ' · au-dessus de ' + String(x.prevu.cpa_max).replace('.', ',') + ' € par commande, la pub coûte plus qu\'elle ne rapporte' : ''), lien: '#/pilotage' });
    if (x.taux_remboursement != null && x.commandes >= 8 && x.taux_remboursement > 12) out.push({ niveau: 'attention', cle: 'remboursements:' + x.id, titre: noms.get(x.id) + ' : ' + String(x.taux_remboursement).replace('.', ',') + ' % de commandes remboursées', detail: x.remboursees + ' sur ' + x.commandes + ' en 30 jours : regarde les raisons dans les messages et les rétractations', lien: '#/messages' });
  }
  // ce que Rose, le client mystère, a trouvé à sa dernière visite de la boutique en ligne : une panne (urgent), des points à regarder
  for (const b of bs) {
    const vs = b.statut === 'en_ligne' ? (b.visite || {}) : {};
    const soucis = (vs.points || []).filter((p) => p.etat === 'panne' || p.etat === 'attention');
    if (!vs.le || !soucis.length) continue;
    const pannes = soucis.filter((p) => p.etat === 'panne');
    out.push({ niveau: pannes.length ? 'urgent' : 'attention', cle: 'visite:' + b.id, titre: noms.get(b.id) + ' : ' + (pannes.length ? (pannes.length > 1 ? pannes.length + ' pannes vues' : 'une panne vue') + ' par le client mystère' : (soucis.length > 1 ? soucis.length + ' points à regarder' : 'un point à regarder') + ' sur la boutique en ligne'), detail: (pannes.length ? pannes : soucis).slice(0, 3).map((p) => p.nom + ' : ' + p.detail).join(' · '), lien: '#/b/' + b.id });
  }
  // la confirmation de commande n'est pas partie : elle porte le contrat du client, et le Comptoir la reprend tout seul
  const CMDx = require('./commandes'), sansConf = CMDx.sansConfirmation(cmds);
  if (sansConf.length) {
    const epuises = sansConf.filter((x) => ((x.confirmation || {}).essais || 0) >= CMDx.CONF_ESSAIS), erreur = sansConf.every((x) => (x.confirmation || {}).erreur) ? sansConf[0].confirmation.erreur : null;
    out.push({ niveau: 'urgent', cle: 'confirmations', titre: n(sansConf.length, 'client n\'a pas reçu sa confirmation de commande', 'clients n\'ont pas reçu leur confirmation de commande'),
      detail: sansConf.slice(0, 6).map((x) => x.numero).join(', ') + (erreur ? ' : l\'email ne part pas (' + require('./battement').propre(erreur) + ')' : ' : l\'email n\'est pas parti') + '. ' + (epuises.length === sansConf.length ? 'Les six essais sont faits : écris à ' + (sansConf.length > 1 ? 'ces clients' : 'ce client') + ' toi-même, et regarde la boîte mail.' : 'Le Comptoir réessaie tout seul, de plus en plus espacé.'), lien: '#/commandes' });
  }
  // l'email « votre commande est partie » a épuisé ses essais : le client n'a pas son numéro de suivi
  const sansExp = CMDx.sansEmailExpedition(cmds);
  if (sansExp.length) out.push({ niveau: 'attention', cle: 'expeditions', titre: n(sansExp.length, 'client n\'a pas reçu l\'email d\'expédition', 'clients n\'ont pas reçu l\'email d\'expédition'), detail: sansExp.slice(0, 6).map((x) => x.numero).join(', ') + ' : six essais sans succès. Envoie-leur le numéro de suivi toi-même, et regarde la boîte mail.', lien: '#/commandes' });
  // la chaîne elle-même : elle ne passe plus, ou un de ses services échoue à chaque passage
  const bt = opts.battement || await require('./battement').etat(db).catch(() => null);
  if (bt && bt.connu) {
    const BT = require('./battement');
    if (bt.arretee) out.push({ niveau: 'urgent', cle: 'chaine', titre: 'La chaîne ne tourne plus depuis ' + BT.dureeFr(bt.age_min * 60000), detail: 'elle passe toutes les cinq minutes : tant qu\'elle est arrêtée, les commandes ne partent pas chez le fournisseur et les emails automatiques ne partent pas ; les boutiques restent en ligne et les paiements passent', lien: '#/pilotage' });
    for (const s of bt.services.filter((x) => !x.ok && x.suite >= BT.SEUIL_ECHECS).slice(0, 4)) out.push({ niveau: 'urgent', cle: 'chaine:' + s.id, titre: s.nom.charAt(0).toUpperCase() + s.nom.slice(1) + ' : en panne depuis ' + BT.dureeFr(Date.now() - Date.parse(s.depuis || s.le)), detail: 'ce service échoue à chaque passage (' + s.suite + ' de suite) : ' + (s.erreur || 'erreur inconnue'), lien: '#/pilotage' });
  }
  // les factures : une vente à distance en demande une, et elle ne s'émet pas sans le nom, l'adresse et le SIRET du vendeur
  const FA = require('./factures'), manqueF = FA.manques(await require('./publication').vendeurDe(db, c).catch(() => null));
  if (manqueF.length) {
    const faites = new Set((await db.select(FA.TABLE, { eq: { createur_id: c.id, type: 'facture' }, select: 'commande_id', limit: 20000 }).catch(() => [])).map((x) => x.commande_id));
    const sans = cmds.filter((x) => x.test !== true && !faites.has(x.id)).length;
    if (sans > 0) out.push({ niveau: 'urgent', cle: 'factures', titre: n(sans, 'commande sans facture', 'commandes sans facture'), detail: 'une vente en ligne demande une facture, et il manque ' + manqueF.join(', ') + ' : complète ton identité de vendeur dans Réglages, les factures s\'émettent ensuite toutes seules', lien: '#/reglages' });
  }
  // le relevé Stripe : un litige bancaire à traiter (urgent, avec son échéance) ; un paiement que Stripe juge risqué
  // et qui n'est pas encore parti chez le fournisseur
  const RL = require('./releve');
  const longues = await db.select('hq_commandes', { eq: { createur_id: c.id }, gte: { created_at: new Date(Date.now() - 130 * 86400000).toISOString() }, limit: 3000 }).catch(() => []);
  for (const x of longues) {
    if (x.test === true) continue;
    const l = RL.litigeDe(x), rq = RL.RISQUES[RL.etatDe(x).risque];
    if (l && RL.aRepondre(l)) out.push({ niveau: 'urgent', cle: 'litige:' + x.id, titre: x.numero + ' : un litige bancaire à traiter' + (l.echeance ? ' avant le ' + new Date(l.echeance).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: PARIS }) : ''), detail: (RL.MOTIFS[l.motif] || l.motif) + ' · ' + String(r2(l.centimes / 100)).replace('.', ',') + ' € · réponds dans Stripe, les preuves sont sur la fiche de la commande', lien: '#/commandes' });
    else if (!l && rq && x.statut === 'payee' && ['paiement', 'payee', 'expediee', 'livree', 'commandee'].indexOf((x.appro || {}).etat) < 0) out.push({ niveau: 'attention', cle: 'risque:' + x.id, titre: x.numero + ' : paiement à risque ' + rq + ' selon Stripe', detail: 'vérifie la commande avant de la passer au fournisseur (adresse, email, montant) ; en cas de doute, rembourse le client', lien: '#/commandes' });
  }
  const ordre = { urgent: 0, attention: 1, info: 2 };
  return out.sort((x, y) => ordre[x.niveau] - ordre[y.niveau]);
}

/* ── le point du matin : un email par jour, quand il y a quelque chose à dire ── */
const eur = (x) => r2(x).toFixed(2).replace('.', ',') + ' €';
const pct = (x) => (x == null ? null : String(x).replace('.', ',') + ' %');
const cmdN = (k) => k + ' commande' + (k > 1 ? 's' : '');
function textePoint(c, b7, al, fuseau, base) {
  const hier = jourDe(Date.now() - 86400000, fuseau);
  const h = b7.serie.find((j) => j.jour === hier) || { commandes: 0, ca: 0, marge: 0 };
  const t = b7.total;
  const jourLong = new Date(hier + 'T12:00:00Z').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const lignes = ['Bonjour ' + (c.prenom || '') + ',',
    'Hier (' + jourLong + ') : ' + (h.commandes ? cmdN(h.commandes) + ', ' + eur(h.ca) + ' de ventes, ' + eur(h.marge) + ' de marge avant pub.' : 'aucune commande.') +
    '\nSur 7 jours : ' + (t.commandes ? cmdN(t.commandes) + ', ' + eur(t.ca) + ' de ventes, ' + eur(t.marge) + ' de marge' + (t.taux_marge != null ? ' (' + pct(t.taux_marge) + ')' : '') + (t.pub > 0 ? ', ' + eur(t.pub) + ' de pub, résultat ' + eur(t.resultat) : '') + '.' : 'aucune commande.') +
    (t.commandes && t.couts_reels < t.commandes ? '\n(Le coût fournisseur est réel sur ' + t.couts_reels + ' commande' + (t.couts_reels > 1 ? 's' : '') + ' sur ' + t.commandes + ', prévu sur les autres.)' : '')];
  if (al.length) lignes.push('À faire aujourd\'hui :\n' + al.slice(0, 8).map((a) => '- ' + (a.niveau === 'urgent' ? 'Urgent : ' : '') + a.titre + (a.detail ? ' (' + a.detail + ')' : '')).join('\n'));
  const actives = b7.boutiques.filter((x) => x.commandes || x.vues);
  if (actives.length > 1 || (actives.length === 1 && actives[0].vues)) lignes.push('Par boutique, sur 7 jours :\n' + actives.slice(0, 8).map((x) => '- ' + x.nom + ' : ' + (x.vues ? x.vues + ' visite' + (x.vues > 1 ? 's' : '') + ', ' : '') + cmdN(x.commandes) + (x.commandes ? ', ' + eur(x.ca) + (x.taux_marge != null ? ', marge ' + pct(x.taux_marge) : '') : '')).join('\n'));
  lignes.push('Le détail : ' + base + '/comptoir#/pilotage');
  lignes.push('Margaux, le Comptoir');
  const urgents = al.filter((a) => a.niveau === 'urgent').length;
  const sujet = 'Le point du matin : ' + (h.commandes ? cmdN(h.commandes) + ' hier' : 'pas de commande hier') + (al.length ? ', ' + al.length + ' chose' + (al.length > 1 ? 's' : '') + ' à faire' + (urgents ? ' (' + urgents + ' urgente' + (urgents > 1 ? 's' : '') + ')' : '') : '');
  return { sujet, texte: lignes.join('\n\n'), utile: !!(t.commandes || al.length) };
}
// Une fois par jour et par compte, entre 7 h et 11 h à l'heure du compte, si le réglage est allumé (il l'est au départ)
async function tick(db, fin, opts) {
  const C = require('../createurs');
  const M = require('../mail');
  const out = { points: 0 };
  opts = opts || {};
  if (!M.branchee()) return out;
  const comptes = await db.select('hq_createurs', { eq: { statut: 'active' }, limit: 100 }).catch(() => []);
  for (const c of comptes) {
    if (Date.now() > fin - 20000) break;
    if (!K.ouvert(c)) continue;
    const heure = opts.heure != null ? opts.heure : C.heureDe(c), jour = C.jourDe(c);
    // les clients en retard sont prévenus seuls si Louis l'a allumé (entre 9 h et 19 h à son heure, jamais la nuit)
    // (un regard toutes les 30 minutes suffit : la date promise se compte en jours)
    if ((c.reglages || {}).comptoir_retard_auto === true && heure >= 9 && heure < 19) {
      const cleR = 'comptoir:retards:' + c.id, vu = await db.one('hq_config', { eq: { key: cleR } }).catch(() => null);
      if (!(vu && vu.value && Date.now() - Date.parse(vu.value.le) < 30 * 60000)) {
        await db.upsert('hq_config', { key: cleR, value: { le: new Date().toISOString() }, updated_at: new Date().toISOString() }, { onConflict: 'key' }).catch(() => {});
        const k = await prevenirRetards(db, c, null).catch(() => 0);
        if (k) out.retards = (out.retards || 0) + k;
      }
    }
    if ((c.reglages || {}).comptoir_point_matin === false) continue;
    if (heure < 7 || heure >= 11) continue;
    const cle = 'comptoir:point:' + c.id;
    const deja = await db.one('hq_config', { eq: { key: cle } }).catch(() => null);
    if (deja && deja.value && deja.value.jour === jour) continue;
    await db.upsert('hq_config', { key: cle, value: { jour }, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    try {
      const b0 = await db.one('hq_boutiques', { eq: { createur_id: c.id }, not_in: { statut: ['archivee'] } }).catch(() => null);
      if (!b0) continue;
      const PUB = require('./publication');
      const vendeur = await PUB.vendeurDe(db, c).catch(() => ({}));
      const fuseau = C.reglagesDe(c).fuseau;
      const b7 = await bilan(db, c, { jours: 7, vendeur, fuseau });
      const al = await alertes(db, c, { vendeur, fuseau });
      const p = textePoint(c, b7, al, fuseau, PUB.tourApi().replace(/\/api\/comptoir$/, ''));
      if (!p.utile) continue;
      const to = await require('./commandes').adresseVendeur(db, b0, c);
      if (!to) continue;
      await M.envoyer({ to, subject: p.sujet.slice(0, 150), text: p.texte, nom: 'Le Comptoir', transactionnel: true });
      out.points++;
    } catch (e) { console.warn('[comptoir] point du matin (compte ' + c.id + ') : ' + String(e.message).slice(0, 200)); }
  }
  return out;
}

module.exports = { PERIODES, finir, vide, margeCommande, pubDe, noterPub, bilan, alertes, promesse, enRetard, apercuRetard, prevenirRetards, textePoint, tick, jourDe, unitesDe, momentDe, delaiDepuis };
