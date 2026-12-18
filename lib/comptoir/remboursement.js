// Le remboursement d'une commande par Stripe. Toujours le clic de Louis, au montant qu'il a sous les yeux : la tour ne
// rembourse jamais seule. Et jamais deux fois : l'intention est écrite avant l'appel à Stripe, sous un verrou ; si la
// réponse de Stripe se perd, rien n'est rejoué, on relit chez Stripe ce qui est vraiment parti.
//
// Ce que Stripe dit (docs « Refund and cancel payments », relues le 18 décembre 2026) : un remboursement met 5 à
// 10 jours ouvrés à paraître sur le compte du client ; il ne s'annule pas une fois lancé ; les frais Stripe du
// paiement d'origine ne sont pas rendus ; il est tiré sur le solde Stripe disponible (s'il ne suffit pas, le
// remboursement d'une carte reste « en attente » jusqu'à ce que le solde le couvre) ; il peut échouer (carte fermée),
// l'argent revient alors sur le solde Stripe.
'use strict';
const crypto = require('crypto');
const P = require('./paiement');
const { court } = require('../util');

const iso = () => new Date().toISOString();
const texte = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
function argent(centimes, devise) {
  const d = String(devise || 'eur').toUpperCase();
  try { return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: /^[A-Z]{3}$/.test(d) ? d : 'EUR' }).format((Number(centimes) || 0) / 100).replace(/[\u202f\u00a0]/g, ' '); }
  catch (e) { return ((Number(centimes) || 0) / 100).toFixed(2).replace('.', ',') + ' ' + d; }
}
class Refus extends Error { constructor(m, code) { super(m); this.code = code || 'refus'; } }

// Ce qui compte comme rendu, ou en route vers le client
const COMPTE = ['succeeded', 'pending', 'requires_action'];
const ATTENTE = { processing: 'en cours de traitement chez Stripe', insufficient_funds: 'ton solde Stripe ne le couvre pas encore', charge_pending: 'le paiement d\'origine n\'est pas encore arrivé chez Stripe' };
const ECHEC = { lost_or_stolen_card: 'carte perdue ou volée', expired_or_canceled_card: 'carte expirée ou annulée', charge_for_pending_refund_disputed: 'le client a contesté le paiement auprès de sa banque', insufficient_funds: 'solde Stripe insuffisant pendant plus de 45 jours', declined: 'refusé par la banque du client', merchant_request: 'annulé à ta demande', unknown: 'raison non précisée par Stripe' };
const DOUTE_MS = 120000;      // un remboursement lancé sans réponse : au bout de deux minutes, absent chez Stripe, il n'est pas parti
// Un remboursement « parti » peut encore échouer : la banque du client le renvoie à Stripe, jusqu'à 30 jours après. On
// le relit donc une fois par jour pendant 35 jours ; une attente chez Stripe toutes les six heures ; un doute, vite.
const SUIVI_JOURS = 35;
const enAttente = (x) => x.statut === 'pending' || x.statut === 'requires_action';
const aSuivre = (liste, enCours) => !!enCours || liste.some((x) => enAttente(x) || (x.statut === 'succeeded' && Date.now() - Date.parse(x.le) < SUIVI_JOURS * 86400000));
const delaiRelecture = (e) => (e.en_cours ? DOUTE_MS : e.liste.some(enAttente) ? 6 * 3600000 : 24 * 3600000);

// Deux sommes : ce qui est engagé (parti ou en attente chez Stripe : on ne le rend pas une seconde fois), et ce qui est
// vraiment parti vers le client (seul ce total fait d'une commande une commande « remboursée »)
const somme = (liste) => liste.filter((x) => COMPTE.indexOf(x.statut) >= 0).reduce((a, x) => a + (Number(x.centimes) || 0), 0);
const sommePartis = (liste) => liste.filter((x) => x.statut === 'succeeded').reduce((a, x) => a + (Number(x.centimes) || 0), 0);
function etatDe(cmd) {
  const r = cmd && cmd.remboursement && typeof cmd.remboursement === 'object' ? cmd.remboursement : {};
  const liste = (Array.isArray(r.liste) ? r.liste : []).filter((x) => x && x.id);
  return { pi: r.pi || null, paye: Number.isFinite(r.paye) ? r.paye : null, devise: r.devise || 'eur', liste, rendu: sommePartis(liste), engage: somme(liste), en_cours: r.en_cours && r.en_cours.cle ? r.en_cours : null, vu_le: r.vu_le || null, statut_avant: r.statut_avant || null, suivre: !!r.suivre };
}
// Ce qui sort du chiffre de la commande, en euros (pour la marge) : ce qui est parti, et ce qui attend chez Stripe
function renduEur(cmd) { return Math.round(etatDe(cmd).engage) / 100; }
const modeDe = (cmd) => (/^cs_test_/.test(String((cmd || {}).session || '')) ? 'test' : /^cs_live_/.test(String((cmd || {}).session || '')) ? 'live' : null);

// Peut-on rembourser cette commande d'ici ? (payée par Stripe depuis le Comptoir, avec une clé du même mode)
function possible(cmd, k) {
  const mode = modeDe(cmd);
  if (!mode) return { ok: false, raison: 'Cette commande n\'a pas de paiement Stripe passé par le Comptoir : rembourse-la depuis ton tableau de bord Stripe.' };
  if (!k) return { ok: false, raison: 'Stripe n\'est pas branché sur ce compte (Réglages).' };
  if (k.mode !== mode) return { ok: false, raison: 'Cette commande a été payée en mode ' + (mode === 'test' ? 'test' : 'réel') + ', et ta clé Stripe est en mode ' + (k.mode === 'test' ? 'test' : 'réel') + ' : rembourse-la depuis ton tableau de bord Stripe.' };
  return { ok: true, mode };
}

// Ce que Stripe répond quand il refuse, en clair
function messageStripe(x) {
  const code = String(x.code || ''), m = String(x.message || '').replace(/^Stripe : /, '');
  if (x.statut === 401) return 'Stripe refuse ta clé (expirée ou supprimée) : rebranche Stripe dans les Réglages.';
  if (x.statut === 403) return 'Ta clé Stripe limitée n\'a pas le droit de rembourser. Ajoute-lui l\'écriture des remboursements, ou rembourse depuis Stripe. (' + court(m, 160) + ')';
  if (code === 'charge_already_refunded') return 'Stripe dit que ce paiement est déjà remboursé en totalité.';
  if (code === 'refund_disputed_payment' || code === 'charge_disputed') return 'Le client a contesté ce paiement auprès de sa banque : il ne se rembourse plus d\'ici. Réponds au litige dans Stripe.';
  if (x.statut === 429) return 'Stripe est très sollicité : rien n\'est parti, réessaie dans une minute.';
  return 'Stripe refuse ce remboursement : ' + court(m, 220);
}
// Stripe a-t-il dit non pour de bon (rien n'est parti) ? Sinon, le résultat est inconnu : on ne rejoue pas, on relira.
const refusNet = (x) => x instanceof P.ErreurStripe && x.statut >= 400 && x.statut < 500 && x.statut !== 409;

/* ── la lecture chez Stripe ── */
function entree(r, ancien) {
  const meta = r.metadata || {};
  return {
    id: String(r.id), centimes: Number(r.amount) || 0, statut: String(r.status || 'pending'),
    attente: r.status === 'pending' ? String(r.pending_reason || 'processing') : null,
    echec: r.status === 'failed' ? String(r.failure_reason || 'unknown') : null,
    le: new Date((Number(r.created) || Date.now() / 1000) * 1000).toISOString(),
    par: (ancien && ancien.par) || (meta.comptoir ? 'tour' : 'stripe'), cle: meta.cle || (ancien && ancien.cle) || null,
    motif: (ancien && ancien.motif) || null, email: (ancien && ancien.email) || null
  };
}
async function lireStripe(k, cmd, e) {
  let pi = e.pi, paye = e.paye, devise = e.devise;
  if (!pi || paye == null) {
    const s = await P.lireSession(k.cle, cmd.session);
    const id = s && s.payment_intent && (typeof s.payment_intent === 'string' ? s.payment_intent : s.payment_intent.id);
    if (!s || s.payment_status !== 'paid' || !id) throw new Refus('Stripe ne trouve pas de paiement encaissé pour cette commande.', 'impaye');
    pi = String(id); paye = Number(s.amount_total) || 0; devise = String(s.currency || 'eur');
  }
  const rs = await P.remboursements(k.cle, pi);
  const anciens = new Map(e.liste.map((x) => [x.id, x]));
  return { pi, paye, devise, n: rs.length, liste: rs.map((r) => entree(r, anciens.get(String(r.id)))) };
}

/* ── l'écriture : l'état, et le statut de la commande qui en découle ── */
async function ecrire(db, cmd, e, lignes) {
  const rendu = sommePartis(e.liste);
  const etat = { pi: e.pi, paye: e.paye, devise: e.devise, liste: e.liste.slice(0, 40), en_cours: e.en_cours || null, vu_le: iso(), statut_avant: e.statut_avant || null };
  etat.suivre = aSuivre(etat.liste, etat.en_cours);
  const patch = { remboursement: etat, updated_at: iso() };
  const journal = (lignes || []).slice();
  let devenue = false;
  if (e.paye != null && e.paye > 0 && rendu >= e.paye && cmd.statut !== 'remboursee') { etat.statut_avant = cmd.statut; patch.statut = 'remboursee'; devenue = true; }
  // un remboursement échoué : la commande n'est plus « remboursée », elle reprend le statut qu'elle avait
  else if (e.paye != null && rendu < e.paye && cmd.statut === 'remboursee' && e.statut_avant) { patch.statut = e.statut_avant; etat.statut_avant = null; journal.push('N\'est plus remboursée en totalité : il reste ' + argent(e.paye - rendu, e.devise) + ' à rendre'); }
  if (journal.length) patch.journal = journal.map((q) => ({ le: iso(), quoi: court(q, 200) })).concat(cmd.journal || []).slice(0, 30);
  await db.update('hq_commandes', patch, { eq: { id: cmd.id } });
  e.statut_avant = etat.statut_avant;      // (l'état en mémoire suit ce qui vient d'être écrit)
  // remboursée : sa rétractation ouverte est traitée du même coup
  if (devenue) {
    const ret = await db.one('hq_comptoir_retractations', { eq: { commande_id: cmd.id, statut: 'recue' } }).catch(() => null);
    if (ret) await db.update('hq_comptoir_retractations', { statut: 'traitee', updated_at: iso(), journal: [{ le: iso(), quoi: 'Traitée : commande remboursée' }].concat(ret.journal || []).slice(0, 30) }, { eq: { id: ret.id } }).catch(() => {});
  }
  return Object.assign({}, cmd, patch);
}
async function sousVerrou(db, id, f) {
  const R = require('../runtime');
  const jeton = crypto.randomBytes(8).toString('hex'), nom = 'comptoir:remboursement:' + id;
  for (let k = 0; k < 20; k++) { if (await R.verrouiller(db, nom, 90, jeton)) break; if (k === 19) throw new Refus('Un remboursement de cette commande est déjà en cours : réessaie dans un instant.', 'occupe'); await new Promise((ok) => setTimeout(ok, 250)); }
  try { return await f(); } finally { await R.deverrouiller(db, nom, jeton); }
}

/* ── l'email au client ── */
function texteClient(b, cmd, x, e) {
  const nom = (b.marque || {}).nom || b.nom, prenom = (cmd.client || {}).nom ? ' ' + String(cmd.client.nom).trim().split(/\s+/)[0] : '';
  const tout = e.paye != null && x.centimes >= e.paye;
  return {
    sujet: 'Votre remboursement de ' + argent(x.centimes, e.devise) + ' (commande ' + cmd.numero + ')',
    texte: 'Bonjour' + prenom + ',\n\nNous venons de vous rembourser ' + argent(x.centimes, e.devise) + ' pour votre commande ' + cmd.numero + (tout ? ' : la totalité de votre paiement.' : e.paye != null ? ', sur les ' + argent(e.paye, e.devise) + ' payés.' : '.') +
      '\n\nL\'argent revient sur le moyen de paiement utilisé à la commande. Il apparaît sur votre compte sous 5 à 10 jours ouvrés, selon votre banque.\n\nUne question ? Répondez simplement à cet email.\n\n' + nom
  };
}
async function prevenirClient(db, b, cmd, x, e) {
  const M = require('../mail');
  const email = (cmd.client || {}).email;
  if (!M.branchee()) throw new Error('la boîte mail de la tour n\'est pas branchée');
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,24}$/i.test(email || '')) throw new Error('la commande n\'a pas d\'adresse email');
  const t = texteClient(b, cmd, x, e);
  await M.envoyer({ to: email, subject: t.sujet, text: t.texte, html: require('./courriel').html(b, { sujet: t.sujet, titre: 'Votre remboursement est parti', texte: t.texte }), nom: (b.marque || {}).nom || b.nom, transactionnel: true, messageId: require('./equipe/sav').idMessage(M, b.id, 'c' + cmd.id) });
}
// Les emails dus : un remboursement parti dont le client devait être prévenu
async function envoyerDus(db, cmd, e) {
  const dus = e.liste.filter((x) => x.email === 'a_envoyer' && x.statut === 'succeeded');
  if (!dus.length) return { cmd, emails: [] };
  const b = await db.one('hq_boutiques', { eq: { id: cmd.boutique_id } });
  const emails = [];
  for (const x of dus) {
    try { await prevenirClient(db, b, cmd, x, e); x.email = 'envoye'; emails.push('envoyé'); }
    catch (err) { x.email = 'non_parti'; emails.push('non parti : ' + court(err.message, 120)); }
  }
  return { cmd: await ecrire(db, cmd, e, emails.filter((m) => m !== 'envoyé').map((m) => 'Email de remboursement ' + m)), emails };
}

/* ── rembourser : le clic de Louis ── */
// o = { centimes, reste_vu (ce que Louis avait sous les yeux), prevenir, motif }
async function rembourser(db, c, id, o) {
  o = o || {};
  return sousVerrou(db, id, async () => {
    let cmd = await db.one('hq_commandes', { eq: { id, createur_id: c.id } });
    if (!cmd) throw new Refus('commande introuvable', 'introuvable');
    const k = P.cleDe(c), p = possible(cmd, k);
    if (!p.ok) throw new Refus(p.raison, 'impossible');
    let e = etatDe(cmd);
    if (e.en_cours) throw new Refus('Un remboursement de cette commande attend la réponse de Stripe : clique « Vérifier chez Stripe » avant d\'en lancer un autre.', 'doute');
    const centimes = Number(o.centimes);
    if (!Number.isInteger(centimes) || !(centimes >= 1)) throw new Refus('Montant illisible.', 'montant');
    let s;
    try { s = await lireStripe(k, cmd, e); }
    catch (x) { if (x instanceof Refus) throw x; throw new Refus(x instanceof P.ErreurStripe ? messageStripe(x) : 'Stripe ne répond pas : rien n\'est parti, réessaie dans un instant.', 'stripe'); }
    e = Object.assign(e, { pi: s.pi, paye: s.paye, devise: s.devise, liste: s.liste });
    const reste = s.paye - somme(e.liste);
    if (reste <= 0) { cmd = await ecrire(db, cmd, e); throw Object.assign(new Refus('Cette commande est déjà remboursée en totalité.', 'deja'), { commande: cmd }); }
    // ce que Louis a confirmé doit être ce qui reste vraiment (un remboursement a pu partir depuis Stripe entre-temps)
    if (Number(o.reste_vu) !== reste) { cmd = await ecrire(db, cmd, e); throw Object.assign(new Refus('Le reste à rendre a changé : ' + argent(reste, s.devise) + '. Relis, puis confirme de nouveau.', 'change'), { commande: cmd }); }
    if (centimes > reste) throw new Refus('Il ne reste que ' + argent(reste, s.devise) + ' à rendre sur cette commande.', 'trop');
    // l'intention, écrite avant l'appel : la clé sert aussi de clé d'idempotence chez Stripe
    const cle = 'cpt-rb-' + cmd.id + '-' + s.n + '-' + centimes;
    e.en_cours = { cle, centimes, le: iso(), prevenir: o.prevenir !== false, motif: texte(o.motif, 200) || null };
    cmd = await ecrire(db, cmd, e);
    let r;
    try { r = await P.rembourser(k.cle, s.pi, centimes, { comptoir: '1', commande: cmd.numero, cle }, cle); }
    catch (x) {
      if (refusNet(x)) {
        e.en_cours = null;
        cmd = await ecrire(db, cmd, e);
        throw Object.assign(new Refus(messageStripe(x), 'stripe'), { commande: cmd });
      }
      // pas de réponse (réseau, délai, erreur 5xx) : le remboursement est peut-être parti. On ne rejoue rien.
      e.en_cours = Object.assign({}, e.en_cours, { doute: true, erreur: court(x && x.message, 160) });
      cmd = await ecrire(db, cmd, e, ['Remboursement de ' + argent(centimes, s.devise) + ' lancé, sans réponse de Stripe : à vérifier']);
      throw Object.assign(new Refus('Stripe n\'a pas répondu : le remboursement est peut-être parti. Clique « Vérifier chez Stripe » dans une minute, sans en relancer un.', 'doute'), { commande: cmd });
    }
    const x = entree(r, { par: 'tour', cle, motif: e.en_cours.motif });
    x.par = 'tour';
    x.email = e.en_cours.prevenir ? 'a_envoyer' : null;
    e.liste = [x].concat(e.liste.filter((y) => y.id !== x.id));
    e.en_cours = null;
    const total = somme(e.liste) >= e.paye, parti = x.statut === 'succeeded';
    const ligne = parti ? (sommePartis(e.liste) >= e.paye ? 'Remboursée : ' : 'Remboursement partiel : ') + argent(centimes, s.devise) + ' rendus par Stripe'
      : 'Remboursement de ' + argent(centimes, s.devise) + ' lancé, en attente chez Stripe (' + (ATTENTE[x.attente] || x.attente || x.statut) + ')';
    cmd = await ecrire(db, cmd, e, [ligne + (x.motif ? ' · ' + x.motif : '')]);
    const env = await envoyerDus(db, cmd, e);
    return { commande: env.cmd, remboursement: x, total, attente: parti ? null : (ATTENTE[x.attente] || x.attente || 'en attente chez Stripe'), email: env.emails[0] || (x.email === 'a_envoyer' ? 'partira quand Stripe aura lancé le remboursement' : null) };
  });
}

/* ── vérifier chez Stripe : le doute levé, ce qui a changé, les emails dus ── */
async function verifier(db, c, id) {
  return sousVerrou(db, id, async () => {
    let cmd = await db.one('hq_commandes', { eq: { id, createur_id: c.id } });
    if (!cmd) throw new Refus('commande introuvable', 'introuvable');
    const k = P.cleDe(c), p = possible(cmd, k);
    if (!p.ok) throw new Refus(p.raison, 'impossible');
    let e = etatDe(cmd);
    const avant = new Map(e.liste.map((x) => [x.id, x]));
    let s;
    try { s = await lireStripe(k, cmd, e); }
    catch (x) { if (x instanceof Refus) throw x; throw new Refus(x instanceof P.ErreurStripe ? messageStripe(x) : 'Stripe ne répond pas : réessaie dans un instant.', 'stripe'); }
    e = Object.assign(e, { pi: s.pi, paye: s.paye, devise: s.devise, liste: s.liste });
    const lignes = [], echecs = [];
    if (e.en_cours) {
      const trouve = e.liste.find((x) => x.cle === e.en_cours.cle);
      if (trouve) {
        trouve.par = 'tour'; trouve.motif = trouve.motif || e.en_cours.motif || null;
        if (e.en_cours.prevenir && !trouve.email) trouve.email = 'a_envoyer';
        lignes.push('Remboursement confirmé par Stripe : ' + argent(trouve.centimes, e.devise));
        e.en_cours = null;
      } else if (Date.now() - Date.parse(e.en_cours.le) > DOUTE_MS) {
        lignes.push('Le remboursement de ' + argent(e.en_cours.centimes, e.devise) + ' n\'est pas parti : Stripe ne l\'a pas reçu');
        e.en_cours = null;
      }
    }
    for (const x of e.liste) {
      const a = avant.get(x.id);
      if (!a) { if (x.par === 'stripe') lignes.push('Remboursement fait depuis Stripe : ' + argent(x.centimes, e.devise)); continue; }
      if (a.statut === x.statut) continue;
      if (x.statut === 'failed') { lignes.push('Remboursement échoué (' + (ECHEC[x.echec] || x.echec) + ') : ' + argent(x.centimes, e.devise)); echecs.push(x); }
      else if (x.statut === 'succeeded') lignes.push((sommePartis(e.liste) >= e.paye ? 'Remboursée : ' : 'Remboursement parti de chez Stripe : ') + argent(x.centimes, e.devise) + (sommePartis(e.liste) >= e.paye ? ' rendus par Stripe' : ''));
      else if (x.statut === 'canceled') lignes.push('Remboursement annulé chez Stripe : ' + argent(x.centimes, e.devise));
    }
    cmd = await ecrire(db, cmd, e, lignes);
    const env = await envoyerDus(db, cmd, e);
    return { commande: env.cmd, echecs, doute: !!e.en_cours, emails: env.emails };
  });
}

/* ── ce que la page de Louis reçoit ── */
function publique(cmd, k) {
  const e = etatDe(cmd), p = possible(cmd, k);
  return {
    possible: p.ok, raison: p.ok ? null : p.raison, mode: modeDe(cmd), lu: e.paye != null, paye: e.paye, rendu: e.rendu, attente: e.engage - e.rendu, reste: e.paye != null ? Math.max(0, e.paye - e.engage) : null, devise: e.devise,
    liste: e.liste.map((x) => ({ id: x.id, centimes: x.centimes, statut: x.statut, attente: x.attente ? ATTENTE[x.attente] || x.attente : null, echec: x.echec ? ECHEC[x.echec] || x.echec : null, le: x.le, par: x.par, motif: x.motif || null, email: x.email || null })),
    en_cours: e.en_cours ? { centimes: e.en_cours.centimes, le: e.en_cours.le, doute: !!e.en_cours.doute } : null, vu_le: e.vu_le
  };
}

/* ── le passage régulier : les remboursements en attente ou en doute sont relus, un échec est dit à Louis ── */
async function tick(db, fin) {
  const K = require('./index');
  const out = { relus: 0, echecs: 0 };
  const comptes = await db.select('hq_createurs', { eq: { statut: 'active' }, limit: 100 }).catch(() => []);
  for (const c of comptes) {
    if (Date.now() > fin - 25000) break;
    if (!K.ouvert(c) || !P.cleDe(c)) continue;
    // un regard toutes les dix minutes par compte
    const cleV = 'comptoir:remboursements:' + c.id, vu = await db.one('hq_config', { eq: { key: cleV } }).catch(() => null);
    if (vu && vu.value && Date.now() - Date.parse(vu.value.le) < 10 * 60000) continue;
    await db.upsert('hq_config', { key: cleV, value: { le: iso() }, updated_at: iso() }, { onConflict: 'key' }).catch(() => {});
    const cmds = (await db.select('hq_commandes', { eq: { createur_id: c.id }, gte: { updated_at: new Date(Date.now() - 50 * 86400000).toISOString() }, select: 'id,numero,boutique_id,remboursement', limit: 1000 }).catch(() => []))
      .filter((x) => x.remboursement && x.remboursement.suivre);
    for (const x of cmds.slice(0, 12)) {
      if (Date.now() > fin - 25000) break;
      const e = etatDe(x), age = e.vu_le ? Date.now() - Date.parse(e.vu_le) : Infinity;
      if (age <= delaiRelecture(e)) continue;
      try {
        const r = await verifier(db, c, x.id);
        out.relus++;
        for (const y of r.echecs) {
          out.echecs++;
          const b = await db.one('hq_boutiques', { eq: { id: x.boutique_id } });
          await require('./equipe/appro').alerter(db, c, b, 'remboursement:' + y.id, 'Un remboursement a échoué : ' + x.numero + ' (' + argent(y.centimes, e.devise) + ')',
            'Stripe n\'a pas pu rendre ' + argent(y.centimes, e.devise) + ' au client de la commande ' + x.numero + ' : ' + (ECHEC[y.echec] || y.echec) + '.\n\nL\'argent est revenu sur ton solde Stripe. Le client n\'a rien reçu : rembourse-le autrement (un virement, par exemple) et préviens-le.').catch(() => {});
        }
      } catch (err) { /* Stripe ne répond pas : au passage suivant */ }
    }
  }
  return out;
}

module.exports = { Refus, COMPTE, ATTENTE, ECHEC, DOUTE_MS, SUIVI_JOURS, aSuivre, delaiRelecture, argent, etatDe, renduEur, modeDe, possible, messageStripe, lireStripe, ecrire, texteClient, rembourser, verifier, publique, tick };
