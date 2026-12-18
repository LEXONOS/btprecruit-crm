'use strict';
// Le relevé Stripe de chaque commande. Trois choses que seul Stripe sait :
// 1. ce qu'il a vraiment gardé sur le paiement (ses frais réels, pas une estimation) ;
// 2. ce qu'il pense du paiement (risque normal, élevé, très élevé) : une commande à risque ne part pas toute seule
//    chez le fournisseur ;
// 3. les litiges bancaires : un client conteste le paiement auprès de sa banque. Il y a une date limite pour répondre,
//    et la manquer, c'est perdre la vente, le produit et des frais.
// La tour lit, elle ne répond jamais à un litige à la place de Louis : elle le prévient tout de suite, lui rappelle
// l'échéance trois jours avant, et rassemble les preuves à coller dans Stripe (suivi du colis, adresse, échanges).
const K = require('./index');
const PAI = require('./paiement');
const X = require('./equipe/commun');

const FENETRE_FRAIS = 45;        // jours : les commandes dont on lit encore les frais
const FENETRE_LITIGES = 130;     // jours : une banque accepte une contestation jusqu'à 120 jours après le paiement
const FENETRE_REMB = 60;          // jours : un remboursement fait depuis Stripe est cherché sur cette période
const PAR_PASSAGE = 8;           // lectures de paiement par compte et par passage
const ESSAIS_MAX = 12;           // Stripe calcule ses frais après coup : on relit, puis on garde l'estimation
const RELIRE_MIN = 30;           // minutes entre deux lectures d'un paiement dont les frais ne sont pas encore connus
const LITIGES_H = 6;             // heures entre deux lectures des litiges d'un compte
const RAPPEL_JOURS = 3;          // rappel avant l'échéance d'un litige
const A_REPONDRE = ['needs_response', 'warning_needs_response', 'appeal_needs_response'];
const CLOS = ['won', 'lost', 'warning_closed', 'prevented'];
const STATUTS = {
  warning_needs_response: 'demande d\'information de la banque, à traiter', warning_under_review: 'demande d\'information, réponse envoyée', warning_closed: 'demande d\'information close',
  needs_response: 'litige ouvert, à traiter', under_review: 'réponse envoyée, la banque décide', appeal_needs_response: 'appel, à traiter', appeal_under_review: 'appel en cours d\'examen',
  won: 'litige gagné', lost: 'litige perdu', prevented: 'litige évité'
};
const MOTIFS = {
  fraudulent: 'le titulaire de la carte dit ne pas avoir fait ce paiement', product_not_received: 'le client dit ne pas avoir reçu le produit', product_unacceptable: 'le client dit que le produit n\'est pas conforme',
  duplicate: 'le client dit avoir été débité deux fois', credit_not_processed: 'le client attend un remboursement qu\'il dit ne pas avoir reçu', unrecognized: 'le client ne reconnaît pas ce paiement',
  subscription_canceled: 'le client dit avoir annulé', general: 'motif général', customer_initiated: 'contestation ouverte par le client', bank_cannot_process: 'la banque n\'a pas pu traiter le paiement',
  debit_not_authorized: 'prélèvement non autorisé', incorrect_account_details: 'coordonnées bancaires incorrectes', insufficient_funds: 'provision insuffisante', check_returned: 'chèque rejeté', noncompliant: 'paiement non conforme aux règles du réseau'
};
const RISQUES = { elevated: 'élevé', highest: 'très élevé' };
const iso = () => new Date().toISOString();
const court = (s, n) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const eurC = (c) => (Math.round(Number(c) || 0) / 100).toFixed(2).replace('.', ',') + ' €';
const dateFr = (d) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' });
const etatDe = (cmd) => X.obj((cmd || {}).paiement);
const piDe = (cmd) => etatDe(cmd).pi || X.obj((cmd || {}).remboursement).pi || null;

/* ── ce que la commande sait de son paiement ── */
// Les frais réels en euros (null tant que Stripe ne les a pas donnés, ou si le compte est tenu dans une autre monnaie)
function fraisEur(cmd) {
  const f = etatDe(cmd).frais;
  return f && f.devise === 'eur' && Number.isFinite(Number(f.centimes)) ? Math.round(Number(f.centimes)) / 100 : null;
}
function litigeDe(cmd) { const l = etatDe(cmd).litige; return l && l.id ? l : null; }
// Ce qu'un litige a repris sur le compte (le montant contesté et les frais de litige), en euros : zéro s'il est gagné
function perteLitige(cmd) {
  const l = litigeDe(cmd);
  if (!l || l.devise !== 'eur' || !Number.isFinite(Number(l.net_centimes))) return 0;
  return Math.max(0, Math.round(-Number(l.net_centimes)) / 100);
}
const aRepondre = (l) => !!l && A_REPONDRE.indexOf(l.statut) >= 0;
// Un paiement que Sami ne doit pas servir seul : risque élevé selon Stripe, ou litige en cours
function aRisque(cmd) {
  const e = etatDe(cmd), l = litigeDe(cmd);
  if (l && CLOS.indexOf(l.statut) < 0) return 'un litige bancaire est en cours sur ce paiement';
  if (l && l.statut === 'lost') return 'le paiement a été repris par la banque (litige perdu)';
  if (RISQUES[e.risque]) return 'Stripe juge ce paiement à risque ' + RISQUES[e.risque];
  return null;
}

/* ── lire le paiement d'une commande : frais réels, niveau de risque ── */
async function lirePaiement(db, k, cmd) {
  const avant = etatDe(cmd);
  let pi = piDe(cmd);
  if (!pi) {
    const s = await PAI.lireSession(k.cle, cmd.session);
    const id = s && s.payment_intent && (typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent.id);
    if (!s || s.payment_status !== 'paid' || !id) return ecrire(db, cmd, Object.assign({}, avant, { lu_le: iso(), essais: (avant.essais || 0) + 1 }));
    pi = String(id);
  }
  const p = await PAI.requete(k.cle, 'GET', '/payment_intents/' + encodeURIComponent(pi), { expand: ['latest_charge.balance_transaction'] });
  const ch = p && p.latest_charge && typeof p.latest_charge === 'object' ? p.latest_charge : null;
  const bt = ch && ch.balance_transaction && typeof ch.balance_transaction === 'object' ? ch.balance_transaction : null;
  const frais = bt && Number.isFinite(Number(bt.fee)) ? { centimes: Math.round(Number(bt.fee)), net: Number.isFinite(Number(bt.net)) ? Math.round(Number(bt.net)) : null, devise: String(bt.currency || '').toLowerCase(), le: iso() } : (avant.frais || null);
  const risque = ch && ch.outcome && ch.outcome.risk_level ? String(ch.outcome.risk_level) : (avant.risque || null);
  return ecrire(db, cmd, Object.assign({}, avant, { pi, lu_le: iso(), essais: (avant.essais || 0) + 1, frais, risque, conteste: !!(ch && ch.disputed) }));
}
async function ecrire(db, cmd, etat) {
  await db.update('hq_commandes', { paiement: etat }, { eq: { id: cmd.id } });
  return Object.assign({}, cmd, { paiement: etat });
}
// Une commande dont le paiement reste à lire : payée pour de bon, récente, sans frais connus, pas relue trop vite
function aLire(cmd, maintenant) {
  const e = etatDe(cmd), t = maintenant || Date.now();
  if (cmd.test === true || cmd.statut === 'annulee' || !/^cs_(live|test)_/.test(String(cmd.session || ''))) return false;
  if (t - Date.parse(cmd.created_at) > FENETRE_FRAIS * 86400000) return false;
  if (e.frais || (e.essais || 0) >= ESSAIS_MAX) return false;
  return !e.lu_le || t - Date.parse(e.lu_le) > RELIRE_MIN * 60000;
}

/* ── les litiges d'un compte ── */
function litigeDepuis(d, ancien) {
  const det = X.obj(d.evidence_details), bts = X.tableau(d.balance_transactions);
  return { id: String(d.id), statut: String(d.status || ''), motif: String(d.reason || 'general'), centimes: Math.round(Number(d.amount) || 0), devise: String(d.currency || 'eur').toLowerCase(),
    cree_le: d.created ? new Date(Number(d.created) * 1000).toISOString() : iso(), echeance: det.due_by ? new Date(Number(det.due_by) * 1000).toISOString() : null, preuve: det.has_evidence === true, en_retard: det.past_due === true,
    net_centimes: bts.length ? bts.reduce((s, x) => s + (Number(x && x.net) || 0), 0) : (ancien ? ancien.net_centimes : null), vu_le: iso(), dit: (ancien && ancien.dit) || {} };
}
// Un litige lu chez Stripe, noté sur sa commande (journal à chaque changement d'état), puis dit à Louis s'il le faut
async function noterLitige(db, c, cmd, d, pi) {
  const e = etatDe(cmd), ancien = e.litige && e.litige.id === d.id ? e.litige : null;
  // (une commande n'a qu'un litige suivi : le plus récent ; un ancien litige clos n'efface pas un litige ouvert)
  if (e.litige && e.litige.id !== d.id && Date.parse(e.litige.cree_le) > Number(d.created) * 1000) return null;
  const l = litigeDepuis(d, ancien);
  const change = !ancien || ancien.statut !== l.statut || ancien.echeance !== l.echeance || ancien.net_centimes !== l.net_centimes;
  const journal = !ancien || ancien.statut !== l.statut ? [{ le: iso(), quoi: 'Litige bancaire : ' + (STATUTS[l.statut] || l.statut) + ' (' + eurC(l.centimes) + ', ' + (MOTIFS[l.motif] || l.motif) + ')' }].concat(cmd.journal || []).slice(0, 30) : (cmd.journal || []);
  const neuf = Object.assign({}, e, { pi: pi || e.pi, litige: l, conteste: true });
  await db.update('hq_commandes', { paiement: neuf, journal, updated_at: change ? iso() : cmd.updated_at }, { eq: { id: cmd.id } });
  const frais = Object.assign({}, cmd, { paiement: neuf, journal });
  await prevenirLitige(db, c, frais).catch(() => null);
  return { cmd: frais, nouveau: !ancien, change };
}
// Louis demande à relire une commande chez Stripe : son paiement (frais, risque) et son litige s'il y en a un
async function relire(db, c, id) {
  let cmd = await db.one('hq_commandes', { eq: { id, createur_id: c.id } });
  if (!cmd) { const e = new Error('commande introuvable'); e.code = 'introuvable'; throw e; }
  const k = PAI.cleDe(c);
  if (!k) throw new Error('Stripe n\'est pas branché sur ce compte.');
  cmd = await lirePaiement(db, k, cmd);
  const pi = piDe(cmd);
  if (pi) {
    const r = await PAI.requete(k.cle, 'GET', '/disputes', { payment_intent: pi, limit: 10 }).catch(() => null);
    const liste = X.tableau(r && r.data).sort((x, y) => Number(y.created) - Number(x.created));
    if (liste[0]) { const n = await noterLitige(db, c, cmd, liste[0], pi); if (n) cmd = n.cmd; }
  }
  return db.one('hq_commandes', { eq: { id: cmd.id } });
}
// Les remboursements faits depuis Stripe (le tableau de bord, l'application) : la commande les apprend ici, sans attendre
// que sa fiche soit ouverte. Sa ligne passe alors dans le livre des recettes, et son avoir est émis. Le client n'est
// pas prévenu par le Comptoir (c'est Stripe qui lui écrit, si le compte est réglé ainsi).
async function lireRemboursements(db, c, k) {
  const out = { lus: 0, appris: 0 };
  const depuis = Math.floor((Date.now() - FENETRE_REMB * 86400000) / 1000);
  const tous = [];
  let apres = null;
  for (let page = 0; page < 3; page++) {
    const r = await PAI.requete(k.cle, 'GET', '/refunds', Object.assign({ limit: 100, created: { gte: depuis } }, apres ? { starting_after: apres } : {}));
    const liste = X.tableau(r && r.data);
    tous.push(...liste);
    if (!r || !r.has_more || !liste.length) break;
    apres = liste[liste.length - 1].id;
  }
  out.lus = tous.length;
  if (!tous.length) return out;
  const RB = require('./remboursement');
  const cmds = await db.select('hq_commandes', { eq: { createur_id: c.id }, gte: { created_at: new Date(Date.now() - (FENETRE_LITIGES + 10) * 86400000).toISOString() }, limit: 3000 }).catch(() => []);
  const parPi = new Map(), parSession = new Map(cmds.map((x) => [x.session, x])), inconnus = new Map();
  for (const x of cmds) { const pi = piDe(x) || RB.etatDe(x).pi; if (pi) parPi.set(pi, x); }
  const aRelire = new Map();
  for (const r of tous) {
    const pi = r && r.payment_intent ? (typeof r.payment_intent === 'string' ? r.payment_intent : r.payment_intent.id) : null;
    if (!r || !r.id || !pi) continue;
    let cmd = parPi.get(pi);
    if (!cmd) {
      // un paiement pas encore lu : on retrouve sa commande par sa session (dix recherches par passage, pas plus :
      // le compte Stripe peut servir à autre chose qu'aux boutiques)
      if (!inconnus.has(pi)) {
        if (inconnus.size >= 10) continue;
        const s = await PAI.requete(k.cle, 'GET', '/checkout/sessions', { payment_intent: pi, limit: 1 }).catch(() => null);
        const sid = s && X.tableau(s.data)[0] && s.data[0].id;
        inconnus.set(pi, sid ? parSession.get(sid) || null : null);
      }
      cmd = inconnus.get(pi);
      if (!cmd) continue;
    }
    const connu = RB.etatDe(cmd).liste.find((x) => String(x.id) === String(r.id));
    if (!connu || connu.statut !== r.status) aRelire.set(cmd.id, cmd);
  }
  for (const cmd of Array.from(aRelire.values()).slice(0, 12)) {
    try { await RB.verifier(db, c, cmd.id); out.appris++; } catch (e) { /* une commande que la clé ne peut pas relire, Stripe muet : au passage suivant */ }
  }
  return out;
}

async function lireLitiges(db, c, k) {
  const out = { lus: 0, nouveaux: 0, changes: 0 };
  const depuis = Math.floor((Date.now() - FENETRE_LITIGES * 86400000) / 1000);
  const tous = [];
  let apres = null;
  for (let page = 0; page < 3; page++) {
    const r = await PAI.requete(k.cle, 'GET', '/disputes', Object.assign({ limit: 100, created: { gte: depuis } }, apres ? { starting_after: apres } : {}));
    const liste = X.tableau(r && r.data);
    tous.push(...liste);
    if (!r || !r.has_more || !liste.length) break;
    apres = liste[liste.length - 1].id;
  }
  out.lus = tous.length;
  if (!tous.length) return out;
  const cmds = await db.select('hq_commandes', { eq: { createur_id: c.id }, gte: { created_at: new Date(Date.now() - (FENETRE_LITIGES + 10) * 86400000).toISOString() }, limit: 3000 }).catch(() => []);
  const parPi = new Map(), parSession = new Map(cmds.map((x) => [x.session, x]));
  for (const x of cmds) { const pi = piDe(x); if (pi) parPi.set(pi, x); }
  for (const d of tous) {
    const pi = d && d.payment_intent ? (typeof d.payment_intent === 'string' ? d.payment_intent : d.payment_intent.id) : null;
    if (!d || !d.id || !pi) continue;
    let cmd = parPi.get(pi);
    if (!cmd) {
      // une commande dont le paiement n'a pas encore été lu : on la retrouve par sa session de paiement
      const s = await PAI.requete(k.cle, 'GET', '/checkout/sessions', { payment_intent: pi, limit: 1 }).catch(() => null);
      const sid = s && X.tableau(s.data)[0] && s.data[0].id;
      cmd = sid ? parSession.get(sid) : null;
      if (!cmd) continue;
    }
    const r1 = await noterLitige(db, c, cmd, d, pi);
    if (!r1) continue;
    if (r1.nouveau) out.nouveaux++; else if (r1.change) out.changes++;
    parPi.set(pi, r1.cmd); parSession.set(cmd.session, r1.cmd);
  }
  return out;
}

/* ── Louis est prévenu : à l'ouverture, trois jours avant l'échéance, à l'issue ── */
async function prevenirLitige(db, c, cmd) {
  const l = litigeDe(cmd);
  if (!l) return false;
  const M = require('../mail');
  if (!M.branchee()) return false;
  const jours = l.echeance ? Math.ceil((Date.parse(l.echeance) - Date.now()) / 86400000) : null;
  const quoi = aRepondre(l) ? (l.dit.ouvert ? (jours != null && jours <= RAPPEL_JOURS && jours >= 0 && !l.dit.rappel ? 'rappel' : null) : 'ouvert') : (l.statut === 'won' || l.statut === 'lost') && !l.dit.issue ? 'issue' : null;
  if (!quoi) return false;
  const b = await db.one('hq_boutiques', { eq: { id: cmd.boutique_id } }).catch(() => null);
  if (!b) return false;
  const to = await require('./commandes').adresseVendeur(db, b, c);
  if (!to) return false;
  const nom = (b.marque || {}).nom || b.nom, tour = require('./publication').tourApi().replace(/\/api\/comptoir$/, '');
  const avant = l.echeance ? 'avant le ' + dateFr(l.echeance) : 'sans tarder', essai = cmd.test === true ? ' d\'essai' : '';
  let sujet, texte;
  if (quoi === 'issue') {
    sujet = 'Litige ' + (l.statut === 'won' ? 'gagné' : 'perdu') + ' : commande ' + cmd.numero + essai + ' (' + nom + ')';
    texte = l.statut === 'won' ? 'La banque t\'a donné raison sur la commande ' + cmd.numero + ' : les ' + eurC(l.centimes) + ' restent sur ton compte Stripe.'
      : 'La banque a donné raison au client sur la commande ' + cmd.numero + ' : les ' + eurC(l.centimes) + ' sont repris sur ton compte Stripe' + (perteLitige(cmd) > l.centimes / 100 ? ', avec ' + eurC(perteLitige(cmd) * 100 - l.centimes) + ' de frais de litige' : '') + '. Le pilotage en tient compte dans la marge.';
  } else {
    sujet = (quoi === 'rappel' ? 'Rappel, plus que ' + (jours <= 0 ? 'quelques heures' : jours + ' jour' + (jours > 1 ? 's' : '')) + ' : ' : 'Urgent : ') + 'un litige bancaire à traiter ' + avant + ' (commande ' + cmd.numero + essai + ', ' + nom + ')';
    texte = 'Un client conteste auprès de sa banque le paiement de la commande ' + cmd.numero + ' (' + eurC(l.centimes) + ').\n\nCe que dit la banque : ' + (MOTIFS[l.motif] || l.motif) + '.\nOù ça en est : ' + (STATUTS[l.statut] || l.statut) + '.\nÀ traiter ' + avant + ' : passé cette date, la banque tranche pour le client sans t\'entendre.\n\n' +
      'Ce que tu peux faire, dans ton tableau de bord Stripe (paiement ' + (etatDe(cmd).pi || '') + ') : répondre avec les preuves, ou accepter le litige.\nLa fiche de la commande, dans le Comptoir, rassemble les preuves à coller : le suivi du colis, l\'adresse de livraison, tes échanges avec le client.\n\nJe ne réponds jamais à un litige à ta place.';
  }
  const neuf = Object.assign({}, etatDe(cmd), { litige: Object.assign({}, l, { dit: Object.assign({}, l.dit, { [quoi]: iso() }) }) });
  await db.update('hq_commandes', { paiement: neuf }, { eq: { id: cmd.id } });      // noté avant l'envoi : jamais deux fois le même email
  try { await M.envoyer({ to, subject: court(sujet, 150), text: texte + '\n\nOuvrir la commande : ' + tour + '/comptoir#/commandes', nom: 'Le Comptoir', transactionnel: true }); }
  catch (e) { await db.update('hq_commandes', { paiement: etatDe(cmd) }, { eq: { id: cmd.id } }).catch(() => null); throw e; }
  cmd.paiement = neuf;
  return true;
}

/* ── les preuves d'une commande, à coller dans la réponse au litige (Stripe) ── */
function preuves(b, cmd, base) {
  const cl = X.obj(cmd.client), ad = X.obj(cl.adresse), sv = X.obj(cmd.suivi);
  const lignes = X.tableau(cmd.lignes).map((l) => court(l.produit, 90) + (l.detail ? ' (' + court(l.detail, 80) + ')' : '') + ' x ' + (Number(l.quantite) || 1));
  const j = X.tableau(cmd.journal), moment = (re) => { const x = j.filter((y) => y && re.test(String(y.quoi || ''))); return x.length ? x[x.length - 1].le : null; };
  const expediee = moment(/^Expédiée/), livree = moment(/^Livrée/) || (cmd.statut === 'livree' ? cmd.updated_at : null);
  const out = [
    ['Commande', cmd.numero + ' du ' + dateFr(cmd.created_at) + ', ' + eurC(Math.round(Number(cmd.montant) * 100)) + ' payés par carte'],
    ['Nom du client', cl.nom || null], ['Email du client', cl.email || null],
    ['Adresse de livraison', [ad.ligne1, ad.ligne2, [ad.cp, ad.ville].filter(Boolean).join(' '), ad.pays].filter(Boolean).join(', ') || null],
    ['Description du produit', lignes.join(' ; ') || null],
    ['Transporteur', sv.transporteur || null], ['Numéro de suivi', sv.numero || null], ['Lien de suivi', /^https:\/\//.test(String(sv.url || '')) ? sv.url : null], ['Date d\'expédition', expediee ? dateFr(expediee) : null], ['Livraison', livree ? 'livrée le ' + dateFr(livree) + ' selon le transporteur' : null],
    ['Conditions de vente', base ? base + 'cgv/' : null], ['Politique de retour et de remboursement', base ? base + 'livraison-retours/' : null]
  ].filter((x) => x[1]);
  return out.map((x) => x[0] + ' : ' + x[1]).join('\n');
}

/* ── ce que voit Louis sur la fiche d'une commande ── */
function publique(cmd, b, base, mode) {
  const e = etatDe(cmd), l = litigeDe(cmd), f = fraisEur(cmd);
  const tableau = e.pi ? 'https://dashboard.stripe.com/' + (mode === 'test' ? 'test/' : '') + 'payments/' + encodeURIComponent(e.pi) : null;
  return { lu_le: e.lu_le || null, frais: f, frais_reels: f != null, risque: RISQUES[e.risque] ? e.risque : null, risque_nom: RISQUES[e.risque] || null, alerte: aRisque(cmd), tableau,
    litige: l ? { id: l.id, statut: l.statut, statut_nom: STATUTS[l.statut] || l.statut, motif: MOTIFS[l.motif] || l.motif, montant: l.centimes / 100, echeance: l.echeance, a_repondre: aRepondre(l), clos: CLOS.indexOf(l.statut) >= 0, perte: perteLitige(cmd), preuve: l.preuve, preuves: aRepondre(l) || l.statut === 'under_review' ? preuves(b, cmd, base) : null } : null };
}

/* ── le passage régulier ── */
// Par compte : les paiements à lire (huit par passage), puis les litiges (toutes les six heures), puis les rappels
async function tick(db, fin) {
  const out = { lus: 0, litiges: 0 };
  const depuis = new Date(Date.now() - FENETRE_LITIGES * 86400000).toISOString();
  const recentes = await db.select('hq_commandes', { not_in: { statut: ['annulee'] }, gte: { created_at: depuis }, order: ['id.desc'], limit: 1500 }).catch(() => []);
  const parCompte = new Map();
  for (const x of recentes) { if (x.test === true) continue; if (!parCompte.has(x.createur_id)) parCompte.set(x.createur_id, []); parCompte.get(x.createur_id).push(x); }
  for (const [cid, cmds] of parCompte) {
    if (fin && Date.now() > fin - 40000) break;
    const c = await db.one('hq_createurs', { eq: { id: cid } }).catch(() => null);
    if (!c || c.statut !== 'active') continue;
    const k = PAI.cleDe(c);
    if (!k) continue;
    const mode = k.mode === 'test' ? 'cs_test_' : 'cs_live_';
    // une clé limitée qui n'a pas le droit de lire les paiements : on ne redemande pas avant demain
    const cleRefus = 'comptoir:releve:refus:' + cid, refus = await db.one('hq_config', { eq: { key: cleRefus } }).catch(() => null);
    const sansLecture = !!(refus && refus.value && Date.now() - Date.parse(refus.value.le || 0) < 24 * 3600000);
    let n = 0;
    for (const cmd of cmds) {
      if (sansLecture || n >= PAR_PASSAGE || (fin && Date.now() > fin - 30000)) break;
      if (!aLire(cmd) || String(cmd.session || '').indexOf(mode) !== 0) continue;
      n++;
      try { await lirePaiement(db, k, cmd); out.lus++; }
      catch (e) {
        // une clé limitée qui ne lit pas les paiements, ou une clé refusée : inutile d'insister sur ce compte
        await ecrire(db, cmd, Object.assign({}, etatDe(cmd), { lu_le: iso(), essais: (etatDe(cmd).essais || 0) + (e && (e.statut === 401 || e.statut === 403) ? ESSAIS_MAX : 1) })).catch(() => null);
        if (e && (e.statut === 401 || e.statut === 403)) { await db.upsert('hq_config', { key: cleRefus, value: { le: iso(), statut: e.statut }, updated_at: iso() }, { onConflict: 'key' }).catch(() => null); break; }
      }
    }
    const cle = 'comptoir:litiges:' + cid;
    const vu = await db.one('hq_config', { eq: { key: cle } }).catch(() => null);
    if (!vu || !vu.value || Date.now() - Date.parse(vu.value.le || 0) > LITIGES_H * 3600000) {
      await db.upsert('hq_config', { key: cle, value: { le: iso() }, updated_at: iso() }, { onConflict: 'key' });
      try { const r = await lireLitiges(db, c, k); out.litiges += r.nouveaux + r.changes; } catch (e) { /* clé sans droit sur les litiges, Stripe muet : au prochain passage */ }
      // et les remboursements faits depuis Stripe : la commande les apprend, son avoir suit
      try { const r = await lireRemboursements(db, c, k); out.remboursements = (out.remboursements || 0) + r.appris; if (r.appris) await require('./factures').numeroter(db, c, { max: 20 }).catch(() => null); } catch (e) { /* clé sans droit sur les remboursements, Stripe muet : au prochain passage */ }
    } else {
      // entre deux lectures : le rappel des litiges dont l'échéance approche
      for (const cmd of cmds) { const l = litigeDe(cmd); if (aRepondre(l) && l.dit && l.dit.ouvert && !l.dit.rappel) await prevenirLitige(db, c, cmd).catch(() => null); }
    }
  }
  return out;
}

module.exports = { STATUTS, MOTIFS, RISQUES, A_REPONDRE, CLOS, etatDe, piDe, fraisEur, litigeDe, perteLitige, aRepondre, aRisque, aLire, lirePaiement, lireLitiges, lireRemboursements, noterLitige, relire, prevenirLitige, preuves, publique, tick };
