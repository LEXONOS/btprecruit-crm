// Le passage de la Bourse. Le cron tourne chaque minute ; chaque salle passe à son rythme (toutes les 5 minutes, chaque
// minute, ou toutes les 20 secondes en rafale), et la page en demande un de plus quand elle regarde. Pour chaque salle :
// 1. Ulysse relève le marché (règles de Binance une fois par jour, le carnet à chaque passage, les bougies d'une heure
//    quand une nouvelle est terminée, les minutes pour les positions ouvertes et pour le sprint) ; la veille (titres,
//    annonces, dérivés, peur, calendrier) est relevée une fois par minute au plus pour toutes les salles ;
// 2. Eliott gère les positions : en simulation, les minutes rejouent ce qui s'est passé (stop touché, objectif atteint) ;
//    en réel, le stop vit chez Binance : on relit son état, on le remonte quand la position gagne ;
// 3. Garance valorise le capital et surveille les disjoncteurs ;
// 4. le sprint de Zélie guette une poussée de 5 minutes à chaque passage ;
// 5. à chaque bougie d'une heure terminée, les bureaux, la Mémoire et la Gérante décident ;
// 6. quand le stratège IA est branché, il fait le point de l'heure et juge chaque achat proposé (lib/bourse/stratege.js) ;
// 7. l'ombre : une copie de la salle, en simulation, qui suit exactement les mêmes règles SANS l'IA. L'écart entre les
//    deux capitaux mesure ce que l'IA a rapporté (ou coûté), à comparer à sa facture ;
// 8. Apolline, la pilote (lib/bourse/pilote.js) : au début du passage elle règle les paires, le rythme, le sprint, et
//    relance la simulation après un disjoncteur ; pendant, ses filtres (voie en observation, leçons) et sa mise passent
//    dans chaque décision ; à la fin, son témoin (toutes les voies, sans filtre ni IA) joue sur papier, et chaque heure
//    elle revoit tout. Au premier passage du cron, elle rejoue 90 jours d'histoire.
// Un verrou par salle : le cron et la page ne passent jamais en même temps. Une erreur n'arrête pas la salle : elle
// est notée dans le battement et le journal, et le passage suivant réessaie.
'use strict';
const BN = require('./binance');
const I = require('./indicateurs');
const C = require('./cerveau');
const MO = require('./moteur');
const M = require('./memoire');
const R = require('./risque');
const SP = require('./sprint');
const CH = require('./chasse');
const V = require('./veille');
const ST = require('./stratege');
const PI = require('./pilote');
const K = require('./index');
const SEC = require('../createurs/secret');
const { court } = require('../util');

const H = 3600000;
const iso = (t) => new Date(t).toISOString();
const r6 = (x) => Math.round(x * 1e6) / 1e6;
const masquer = (s) => String(s || '').replace(/[A-Za-z0-9]{24,}/g, '…');

/* ── la clé Binance du compte (mode réel) ── */
function cleDe(c) {
  const b = ((c && c.secrets) || {}).binance;
  if (!b) return null;
  const cle = SEC.dechiffrer(b.cle, 'binance:' + c.id);
  if (!cle) return null;
  if (b.prive) { const prive = SEC.dechiffrer(b.prive, 'binance-prive:' + c.id); return prive ? { cle, prive } : null; }
  const secret = SEC.dechiffrer(b.secret, 'binance-secret:' + c.id);
  return secret ? { cle, secret } : null;
}

/* ── les verrous ── */
async function prendre(db, id, jeton, s) {
  try { return (await db.rpc('hq_lock', { p_name: 'bourse:' + id, p_seconds: s || 110, p_owner: jeton })) !== false; } catch (e) { return true; }
}
async function rendre(db, id, jeton) { try { await db.rpc('hq_unlock', { p_name: 'bourse:' + id, p_owner: jeton }); } catch (e) { /* le verrou expirera */ } }

/* ── exécuter : simulation ── */
function achatSimule(etat, o, carnet, t, atr, regles) {
  const c = carnet[o.paire], rg = (regles || etat.regles || {})[o.paire] || {};
  if (!c || !(c.ask > 0)) return { erreur: 'pas de prix vendeur pour ' + o.paire };
  const px = c.ask * (1 + R.glissement(o.paire));
  let q = R.arrondiBas(o.montant / px, rg.pas_qte);
  if (q * px * (1 + R.FRAIS) > etat.caisse) q = R.arrondiBas(etat.caisse / (px * (1 + R.FRAIS)), rg.pas_qte);
  if (!(q > 0) || q * px < (rg.notional_min || 5)) return { erreur: 'montant sous le minimum de la bourse' };
  return { position: MO.ouvrir(etat, Object.assign({}, o, { regles: rg }), { prix: px, quantite: q, cout: q * px * (1 + R.FRAIS), frais: q * px * R.FRAIS }, t, atr) };
}
function venteSimulee(etat, pos, prix, raison, t, texte) {
  const px = prix * (1 - (raison === 'cible' || /^stop/.test(raison) ? 0 : R.glissement(pos.paire)));
  return MO.fermer(etat, pos, { prix: px, quantite: pos.quantite, produit: pos.quantite * px * (1 - R.FRAIS), frais: pos.quantite * px * R.FRAIS }, raison, t, texte);
}

/* ── exécuter : réel (Eliott) ── */
async function prixBnb() { try { const c = await BN.carnet(['BNBEUR']); return (c.BNBEUR || {}).bid || 0; } catch (e) { return 0; } }
const idClient = (pos, k) => ('bsr' + String(pos || '').replace(/[^a-z0-9]/gi, '') + (k || '')).slice(0, 36);
async function poserStopReel(cle, etat, pos) {
  const rg = etat.regles[pos.paire];
  const q = R.arrondiBas(pos.quantite, rg.pas_qte);
  const prix = R.arrondiBas(pos.stop, rg.pas_prix);
  try {
    const r = await BN.poserStop(cle, pos.paire, q, prix, rg, idClient(pos.id, 's' + Math.floor(Date.now() / 1000).toString(36)));
    pos.ordre_stop = { id: r.orderId, prix, qte: q, le: iso(Date.now()) };
    return null;
  } catch (e) {
    pos.ordre_stop = null;
    return 'stop non posé chez Binance (' + e.message + ') : la tour le surveille à chaque passage';
  }
}
async function achatReel(cle, etat, o, t, atr) {
  const rg = etat.regles[o.paire];
  const cpt = await BN.compte(cle);
  const libre = ((cpt.soldes[rg.cotation] || {}).libre) || 0;
  etat.reel = Object.assign({}, etat.reel, { solde_eur: Math.round(libre * 100) / 100 });
  const montant = Math.min(o.montant, etat.caisse * 0.995, libre * 0.995);
  if (montant < (rg.notional_min || 5) * 1.02) return { erreur: 'pas assez d\'euros libres sur Binance (' + libre.toFixed(2).replace('.', ',') + ' €)' };
  const client = idClient('a' + t.toString(36) + o.paire.slice(0, 3));
  const r = await BN.acheter(cle, o.paire, montant.toFixed(2), client);
  const ex = BN.lireExecution(r, rg, await prixBnb());
  if (!(ex.quantite_brute > 0)) return { erreur: 'ordre d\'achat non exécuté (' + ex.statut + ')' };
  const quantite = r6(ex.quantite_brute - ex.frais_base);
  const pos = MO.ouvrir(etat, Object.assign({}, o, { regles: rg }), { prix: ex.prix, quantite, cout: ex.quote + ex.frais_quote, frais: ex.frais, ordre: { id: ex.id, client: ex.client } }, t, atr);
  const souci = await poserStopReel(cle, etat, pos);
  if (souci) MO.noter(etat, t, 'erreur', MO.nomPaire(pos.paire) + ' : ' + souci + '.', { paire: pos.paire });
  return { position: pos };
}
// un stop exécuté chez Binance : ses vraies exécutions (prix moyen, frais)
async function fermerSurStop(cle, etat, pos, t) {
  const rg = etat.regles[pos.paire];
  const f = await BN.executions(cle, pos.paire, pos.ordre_stop.id);
  let q = 0, quote = 0, fraisQ = 0, fraisEur = 0;
  const bnb = (f || []).some((x) => x.commissionAsset === 'BNB') ? await prixBnb() : 0;
  (f || []).forEach((x) => {
    q += +x.qty; quote += +x.quoteQty;
    const c = +x.commission;
    if (x.commissionAsset === rg.cotation) { fraisQ += c; fraisEur += c; } else if (x.commissionAsset === rg.base) fraisEur += c * +x.price; else if (x.commissionAsset === 'BNB') fraisEur += c * bnb;
  });
  if (!(q > 0)) return null;
  pos.ordre_stop = null;
  return MO.fermer(etat, pos, { prix: quote / q, quantite: q, produit: quote - fraisQ, frais: fraisEur }, pos.phase === 'suiveuse' ? 'stop_suiveur' : pos.phase === 'securisee' ? 'stop_securise' : 'stop', t, 'exécuté chez Binance');
}
async function venteReel(cle, etat, pos, raison, t, texte) {
  const rg = etat.regles[pos.paire];
  if (pos.ordre_stop && pos.ordre_stop.id) {
    try { await BN.annuler(cle, pos.paire, pos.ordre_stop.id); pos.ordre_stop = null; } catch (e) {
      // l'annulation échoue : le stop vient peut-être de s'exécuter
      const st = await BN.ordre(cle, pos.paire, pos.ordre_stop.id).catch(() => null);
      if (st && st.status === 'FILLED') return fermerSurStop(cle, etat, pos, t);
      if (!st || ['NEW', 'PARTIALLY_FILLED'].indexOf(st.status) >= 0) throw e;
      pos.ordre_stop = null;
    }
  }
  const cpt = await BN.compte(cle);
  const libre = ((cpt.soldes[rg.base] || {}).libre) || 0;
  const q = R.arrondiBas(Math.min(pos.quantite, libre), rg.pas_qte);
  if (!(q > 0)) {
    // rien à vendre chez Binance : la position a été vendue ailleurs (à la main) ; on la ferme au prix du moment
    const px = pos.dernier || pos.entree;
    return MO.fermer(etat, pos, { prix: px, quantite: pos.quantite, produit: pos.quantite * px * (1 - R.FRAIS), frais: 0 }, 'manuel', t, 'plus rien à vendre sur le compte Binance');
  }
  const r = await BN.vendre(cle, pos.paire, q, idClient('v' + t.toString(36) + pos.paire.slice(0, 3)));
  const ex = BN.lireExecution(r, rg, await prixBnb());
  return MO.fermer(etat, pos, { prix: ex.prix, quantite: q, produit: ex.quote - ex.frais_quote, frais: ex.frais }, raison, t, texte);
}
// le stop chez Binance : exécuté (on ferme), disparu (on le repose), ou à remonter (la position gagne)
async function surveillerReel(cle, etat, pos, carnet, t) {
  if (!pos.ordre_stop || !pos.ordre_stop.id) {
    const bid = (carnet[pos.paire] || {}).bid;
    if (bid > 0 && bid <= pos.stop) return venteReel(cle, etat, pos, pos.phase === 'initiale' ? 'stop' : pos.phase === 'securisee' ? 'stop_securise' : 'stop_suiveur', t, 'vu par la tour');
    const souci = await poserStopReel(cle, etat, pos);
    if (souci && !pos.souci_note) { MO.noter(etat, t, 'erreur', MO.nomPaire(pos.paire) + ' : ' + souci + '.', { paire: pos.paire }); pos.souci_note = true; }
    return null;
  }
  const st = await BN.ordre(cle, pos.paire, pos.ordre_stop.id);
  if (st.status === 'FILLED') return fermerSurStop(cle, etat, pos, t);
  if (['CANCELED', 'EXPIRED', 'REJECTED', 'EXPIRED_IN_MATCH'].indexOf(st.status) >= 0) { pos.ordre_stop = null; await poserStopReel(cle, etat, pos); return null; }
  // le stop a monté de plus de 0,25 % : on remplace celui de Binance
  if (pos.stop > pos.ordre_stop.prix * 1.0025) {
    try { await BN.annuler(cle, pos.paire, pos.ordre_stop.id); } catch (e) {
      const st2 = await BN.ordre(cle, pos.paire, pos.ordre_stop.id).catch(() => null);
      if (st2 && st2.status === 'FILLED') return fermerSurStop(cle, etat, pos, t);
      return null;
    }
    pos.ordre_stop = null;
    const souci = await poserStopReel(cle, etat, pos);
    if (souci) MO.noter(etat, t, 'erreur', MO.nomPaire(pos.paire) + ' : ' + souci + '.', { paire: pos.paire });
  }
  return null;
}

/* ── l'ombre : la même salle, sans l'IA ── */
function nouvelleOmbre(etat, t) { return PI.nouvelleCopie(etat, t); }
// une copie légère de la Mémoire : l'ombre décide avec ce que la salle sait, mais ses trades n'apprennent rien à personne
function memoireLegere(mem) {
  const m = mem || M.neuve();
  return { poids: Object.assign({}, m.poids), calibration: JSON.parse(JSON.stringify(m.calibration || [])), recents: (m.recents || []).slice(), seuil_plus: m.seuil_plus || 0, ic: {}, instantanes: [], jugees: m.jugees || 0 };
}

/* ── une copie de la salle passe, toujours en simulation : l'ombre (la salle sans l'IA, avec les mêmes filtres et la
   même mise que la salle) ou le témoin d'Apolline (toutes les voies, sans filtre ni disjoncteur : il mesure) ── */
// c : ce que le passage a relevé { t, carnet, minutes, terminees, atrDe, sprint, heure, regles, atr4 }
// o : { filtre, facteur(voie), etiquettes, sansProtection } ; rend les trades fermés
async function jouerCopie(copie, c, o) {
  o = o || {};
  const ots = [];
  const bidDe = (pos) => (c.carnet[pos.paire] || {}).bid || pos.dernier;
  for (const pos of copie.positions.slice()) {
    const mins = c.terminees(await c.minutes(pos.paire, pos.vu_jusqu || 1).catch(() => []));
    const s = MO.gerer(copie, pos, mins, c.atrDe(copie, pos), c.t, true);
    if (s) { ots.push(venteSimulee(copie, pos, s.prix, s.raison, c.t)); continue; }
    const bid = (c.carnet[pos.paire] || {}).bid;
    if (bid > 0 && pos.cible && bid >= pos.cible) ots.push(venteSimulee(copie, pos, bid, 'cible', c.t));
  }
  MO.valoriser(copie, c.carnet, c.t);
  if (o.sansProtection) {
    const pr = copie.protections || (copie.protections = R.nouvelles());
    pr.arret = null; pr.pause_jusqu = null; pr.raison = null;
    copie.pic = copie.capital_actuel; if (copie.jour) copie.jour.debut = copie.capital_actuel;
    copie.actif = true;
  } else if (R.disjoncteurs(copie, c.t) === 'arret') {
    copie.positions.slice().forEach((pos) => ots.push(venteSimulee(copie, pos, bidDe(pos), 'disjoncteur', c.t)));
    copie.actif = false;
  }
  const fac = (v) => (o.facteur ? o.facteur(v) : 1);
  if (c.sprint) {
    MO.sortiesSprint(copie, c.carnet, c.t).forEach((od) => { const pos = copie.positions.find((x) => x.id === od.position); if (pos) ots.push(venteSimulee(copie, pos, bidDe(pos), od.raison, c.t, od.texte)); });
    if (copie.sprint) {
      const ds = MO.deciderSprint(copie, c.sprint.cands, c.sprint.marche, c.t, Object.assign({}, c.sprint.opts, { filtre: o.filtre || null, facteur: fac('sprint'), etiquettes: o.etiquettes || null }));
      ds.ordres.forEach((od) => achatSimule(copie, od, c.carnet, c.t, ds.choix && ds.choix.atr, c.regles));
    }
  }
  if (c.heure) {
    MO.decider(copie, c.heure.analyse, c.heure.marche, c.t, { filtre: o.filtre || null, facteur: fac('fond'), etiquettes: o.etiquettes || null }).forEach((od) => {
      if (od.type === 'vente') { const pos = copie.positions.find((x) => x.id === od.position); if (pos) ots.push(venteSimulee(copie, pos, bidDe(pos), od.raison, c.t, od.texte)); }
      else achatSimule(copie, od, c.carnet, c.t, c.atr4[od.paire], c.regles);
    });
  }
  MO.valoriser(copie, c.carnet, c.t);
  copie.journal = (copie.journal || []).slice(0, 40);
  return ots;
}

/* ── le passage d'une salle ── */
// o : { createur, decision (forcer la décision), maintenant, veille (le contexte déjà lu par le cron), rafale }
async function passer(db, ligne, o) {
  o = o || {};
  const t0 = Date.now();
  const t = o.maintenant || t0;
  const etat = ligne.etat;
  // Apolline règle d'abord ce qui doit l'être (paires, rythme, sprint, relance après un disjoncteur en simulation)
  const pilote = PI.regler(etat, t, { paires: K.PAIRES, audace: K.VOLATILES_AUDACE });
  const piloteOn = !!(pilote && pilote.actif);
  const bat = { le: iso(t), releves: {}, erreurs: [], decision: false, rythme: etat.rythme || 'heure' };
  const trades = [];
  const notes = (e, ou) => { const m = court(masquer(e && e.message ? e.message : e), 220); bat.erreurs.push((ou ? ou + ' : ' : '') + m); };
  const reel = etat.mode === 'reel';
  let cle = null;
  if (reel) {
    const c = o.createur || await db.one('hq_createurs', { eq: { id: ligne.createur_id } });
    cle = cleDe(c);
    if (!cle) notes('la clé Binance est absente ou illisible : rien n\'est passé en réel', 'clé');
  }
  const veille = o.veille || await V.contexte(db).catch(() => null);
  const iaOn = !!(etat.ia && etat.ia.actif);
  const ombre = etat.ombre && etat.ombre.etat ? etat.ombre.etat : null;
  if (ombre) { ombre.profil = etat.profil; ombre.paires = etat.paires; ombre.sprint = etat.sprint; ombre.actif = etat.actif; ombre.regles = etat.regles; ombre.memoire = memoireLegere(etat.memoire); }
  const temoin = piloteOn && pilote.temoin && pilote.temoin.etat ? pilote.temoin.etat : null;
  if (temoin) { temoin.profil = etat.profil; temoin.paires = etat.paires; temoin.sprint = true; temoin.actif = true; temoin.regles = etat.regles; temoin.memoire = memoireLegere(etat.memoire); }
  // ce que la pilote met dans chaque décision de la salle (et de l'ombre, qui la suit) : ses filtres, sa mise, les conditions
  const filtre = PI.filtre(etat);
  const facteurDe = (v) => PI.facteur(etat, v);
  const etiquettes = PI.etiquettes(veille);

  // 1. Ulysse : les règles (une fois par jour), le carnet (et le taux euro-dollar pour compter l'IA en euros)
  if (!etat.regles || t - (etat.regles_le || 0) > 24 * H || etat.paires.some((p) => !etat.regles[p])) {
    try { const d0 = Date.now(); etat.regles = await BN.regles(etat.paires); etat.regles_le = t; bat.releves.regles_ms = Date.now() - d0; if (ombre) ombre.regles = etat.regles; } catch (e) { notes(e, 'règles'); }
  }
  const actives = (etat.paires || []).filter((p) => etat.regles && etat.regles[p] && etat.regles[p].statut === 'TRADING');
  const tenues = Array.from(new Set(etat.positions.map((p) => p.paire).concat(ombre ? ombre.positions.map((p) => p.paire) : []).concat(temoin ? temoin.positions.map((p) => p.paire) : [])));
  const eurusd = etat.ia && t - (etat.ia.eurusd_le || 0) > 6 * H;
  let carnet = {};
  try { const d0 = Date.now(); carnet = await BN.carnet(actives.concat(tenues.filter((p) => actives.indexOf(p) < 0)).concat(eurusd ? ['EURUSDT'] : [])); bat.releves.carnet_ms = Date.now() - d0; } catch (e) { notes(e, 'carnet'); }
  if (eurusd && carnet.EURUSDT && carnet.EURUSDT.bid > 0) { etat.ia.eurusd = Math.round((carnet.EURUSDT.bid + carnet.EURUSDT.ask) / 2 * 10000) / 10000; etat.ia.eurusd_le = t; }

  // les minutes : une fois par paire et par passage (positions de la salle et de l'ombre, et le sprint)
  const minutesCache = {};
  const minutes = async (p, depuis) => {
    const k = p;
    const lot = minutesCache[k];
    if (lot && (!depuis || !lot.length || lot[0].t <= Math.max(depuis, t - 16 * H))) return lot;
    const d = depuis ? Math.max(depuis, t - 16 * H) : 0;
    const l = await BN.bougies(p, '1m', d ? { depuis: d, limite: 1000, fermees: !o.rafale } : { limite: 300, fermees: false });
    // la minute en cours (non terminée) ne sert qu'au sprint en rafale
    minutesCache[k] = l;
    return l;
  };
  const terminees = (l) => (l || []).filter((b) => b.t + 60000 <= t);
  // les poussées se regardent si le sprint joue, ou si la pilote est là (son témoin joue toujours le sprint)
  const sprintOn = !!etat.sprint || piloteOn;
  if (sprintOn && actives.length) {
    const d0 = Date.now();
    await Promise.all(actives.map(async (p) => { try { minutesCache[p] = await BN.bougies(p, '1m', { limite: 300, fermees: false }); } catch (e) { notes(e, 'minutes ' + MO.nomPaire(p)); } }));
    bat.releves.minutes_ms = Date.now() - d0;
  }

  // 2. gérer les positions ouvertes
  const atrDe = (e, pos) => (pos.voie === 'sprint' ? pos.atr : ((e.atr4 || etat.atr4 || {})[pos.paire] || pos.atr)) || 0;
  for (const pos of etat.positions.slice()) {
    try {
      const mins = terminees(await minutes(pos.paire, pos.vu_jusqu || 1));
      if (!reel) {
        const s = MO.gerer(etat, pos, mins, atrDe(etat, pos), t, true);
        if (s) { trades.push(venteSimulee(etat, pos, s.prix, s.raison, t)); continue; }
        const bid = (carnet[pos.paire] || {}).bid;
        if (bid > 0 && pos.cible && bid >= pos.cible) trades.push(venteSimulee(etat, pos, bid, 'cible', t));
      } else if (cle) {
        MO.gerer(etat, pos, mins, atrDe(etat, pos), t, false);
        const fini = await surveillerReel(cle, etat, pos, carnet, t);
        if (fini) { trades.push(fini); continue; }
        const bid = (carnet[pos.paire] || {}).bid;
        if (bid > 0 && pos.cible && bid >= pos.cible) trades.push(await venteReel(cle, etat, pos, 'cible', t));
      }
    } catch (e) { notes(e, MO.nomPaire(pos.paire)); }
  }
  const vendre = async (pos, raison, texte) => {
    const bid = (carnet[pos.paire] || {}).bid || pos.dernier;
    trades.push(reel ? await venteReel(cle, etat, pos, raison, t, texte) : venteSimulee(etat, pos, bid, raison, t, texte));
  };
  const acheter = async (od, atr) => {
    if (reel && !cle) return;
    if (reel && !(etat.reel && etat.reel.verifie)) { MO.noter(etat, t, 'erreur', 'Achat retenu : les droits de la clé Binance ne sont pas vérifiés. Ouvre Réglages, « Vérifier la clé ».'); return; }
    const r = reel ? await achatReel(cle, etat, od, t, atr) : achatSimule(etat, od, carnet, t, atr);
    if (r.erreur) MO.noter(etat, t, 'erreur', 'Achat de ' + MO.nomPaire(od.paire) + ' non passé : ' + r.erreur + '.', { paire: od.paire });
  };

  // 3. Garance : le capital, le plus haut, les disjoncteurs
  MO.valoriser(etat, carnet, t);
  const dj = R.disjoncteurs(etat, t);
  if (dj === 'arret') {
    MO.noter(etat, t, 'protection', 'Disjoncteur : ' + etat.protections.arret.raison + '. Tout est vendu, la machine s\'arrête. Rien ne repart sans toi.');
    for (const pos of etat.positions.slice()) { try { await vendre(pos, 'disjoncteur'); } catch (e) { notes(e, 'disjoncteur'); } }
    etat.actif = false;
  } else if (dj === 'pause') MO.noter(etat, t, 'protection', 'Garance met la salle en pause 24 heures : ' + etat.protections.raison + '. Les positions restent gérées.');

  // le jugement de l'IA sur les achats proposés : refus, demi-taille, ou (Audacieux) une fois et demie
  const juger = async (ordres, analyse) => {
    for (let k = ordres.length - 1; k >= 0; k--) {
      const od = ordres[k];
      if (od.type !== 'achat' || ST.empechement(etat, t)) continue;
      const v = await ST.juger(etat, od, analyse || etat.analyse, veille, t);
      bat.ia = (bat.ia || 0) + 1;
      if (!v) continue;
      od.ia = { decision: v.decision, taille: v.taille, confiance: v.confiance, raison: v.raison, principes: v.principes };
      if (v.decision === 'passer') {
        MO.noter(etat, t, 'ia', 'Céleste (IA) refuse ' + (od.voie === 'sprint' ? 'le sprint sur ' : 'l\'achat de ') + MO.nomPaire(od.paire) + ' : ' + v.raison + (v.principes.length ? ' (' + v.principes.join(', ') + ')' : ''), { paire: od.paire });
        ordres.splice(k, 1);
      } else if (v.taille !== 1) {
        const m = carnet[od.paire] || {};
        const tl = R.taille({ profil: etat.profil, capital: etat.capital_actuel, caisse: etat.caisse, prix: (m.ask || 0) * (1 + R.glissement(od.paire)), distance: od.distance, regles: etat.regles[od.paire] || {}, reduction: v.taille * (od.regime === 'baissier' && od.voie !== 'sprint' ? 0.5 : 1), stop_min: od.voie === 'sprint' ? SP.REGLES.stop_min : undefined, stop_max: od.voie === 'sprint' ? SP.REGLES.stop_max : undefined });
        if (!tl.refus && m.ask > 0) { od.montant = tl.montant; od.quantite = tl.quantite; }
        MO.noter(etat, t, 'ia', 'Céleste (IA) ' + (v.taille < 1 ? 'réduit de moitié' : 'grossit de moitié') + ' ' + (od.voie === 'sprint' ? 'le sprint sur ' : 'l\'achat de ') + MO.nomPaire(od.paire) + ' : ' + v.raison, { paire: od.paire });
      } else MO.noter(etat, t, 'ia', 'Céleste (IA) valide ' + (od.voie === 'sprint' ? 'le sprint sur ' : 'l\'achat de ') + MO.nomPaire(od.paire) + ' (confiance ' + v.confiance + ' %) : ' + v.raison, { paire: od.paire });
    }
    return ordres;
  };

  // 4. le sprint de Zélie : à chaque passage
  let sprint = null;
  if (sprintOn && actives.length) {
    try {
      // les sorties au temps d'abord
      for (const od of MO.sortiesSprint(etat, carnet, t)) { const pos = etat.positions.find((x) => x.id === od.position); if (pos) await vendre(pos, od.raison, od.texte); }
      const series = {};
      actives.forEach((p) => { if (minutesCache[p]) series[p] = minutesCache[p]; });
      const cands = SP.candidats(series, { t, rafale: etat.rythme === 'rafale' || !!o.rafale });
      const convictions = etat.analyse && etat.analyse.paires ? Object.fromEntries(Object.keys(etat.analyse.paires).map((p) => [p, etat.analyse.paires[p].conviction])) : {};
      const marche = {};
      actives.forEach((p) => { if (carnet[p]) marche[p] = { ask: carnet[p].ask, bid: carnet[p].bid, regles: etat.regles[p] }; });
      const opts = { regime: etat.analyse && etat.analyse.regime ? etat.analyse.regime.etat : null, convictions, alerte: (p) => (veille ? V.alerte(veille, p, t) : null), macro: veille ? V.macroProche(veille, t, 20) : null };
      sprint = { cands, marche, opts };
      const ds = MO.deciderSprint(etat, cands, marche, t, Object.assign({}, opts, { filtre, facteur: facteurDe('sprint'), etiquettes }));
      let ordres = ds.ordres;
      if (ordres.length && iaOn) ordres = await juger(ordres, etat.analyse);
      for (const od of ordres) { try { await acheter(od, ds.choix && ds.choix.atr); } catch (e) { notes(e, 'sprint ' + MO.nomPaire(od.paire)); } }
      const meilleurs = cands.slice(0, 3).map((c) => ({ paire: c.paire, ok: !!c.ok, score: c.score || 0, volx: c.volx || 0, acheteurs: c.acheteurs || 0, raisons: c.ok ? c.raisons : (c.manque || []).slice(0, 2) }));
      etat.sprint_etat = { t: iso(t), vus: cands.length, meilleurs, refus: ds.refus || null, achat: ordres[0] ? { paire: ordres[0].paire, montant: ordres[0].montant, raison: ordres[0].raison } : null };
      bat.sprint = { candidats: cands.filter((c) => c.ok).length, achat: !!ordres.length };
    } catch (e) { notes(e, 'sprint'); }
  }

  // 5. décider, à chaque bougie d'une heure terminée
  let heure = null;
  const derniere = Math.floor(t / H) * H - H;
  if (actives.length && (derniere > (etat.derniere_decision || 0) || o.decision)) {
    try {
      const d0 = Date.now();
      const series = {};
      await Promise.all(actives.map(async (p) => { series[p] = await BN.bougies(p, '1h', { limite: 1000, fermees: true }); }));
      bat.releves.bougies_ms = Date.now() - d0;
      const inds = {}, closes = {}, atrs = {};
      etat.atr4 = etat.atr4 || {};
      Object.keys(series).forEach((p) => {
        if (series[p].length < 300) return;
        const ind = I.preparer(series[p]);
        inds[p] = ind;
        const i = ind.n - 1, k = ind.h4.fin[i];
        closes[p] = ind.c[i]; atrs[p] = ind.atr[i] / ind.c[i];
        etat.atr4[p] = k >= 14 && ind.h4.atr[k] > 0 ? ind.h4.atr[k] : ind.atr[i] * 2;
      });
      const meneur = inds[etat.meneur] ? etat.meneur : Object.keys(inds)[0];
      if (meneur) {
        const tDec = series[meneur][series[meneur].length - 1].t + H;
        const analyse = C.analyser(inds, (ind) => ind.n - 1, etat.memoire.poids, meneur);
        M.noter(etat.memoire, tDec, analyse, closes, atrs);
        const marche = {};
        Object.keys(inds).forEach((p) => { if (carnet[p]) marche[p] = { ask: carnet[p].ask, bid: carnet[p].bid, atr: etat.atr4[p], regles: etat.regles[p] }; });
        heure = { analyse, marche };
        // 6. le point de l'heure du stratège IA : l'humeur, ce qu'il faut surveiller, et les positions à sortir
        if (iaOn && etat.actif && !ST.empechement(etat, t)) {
          const humeurAvant = etat.ia.point ? etat.ia.point.humeur : null;
          const pt = await ST.faireLePoint(etat, analyse, veille, t);
          bat.ia = (bat.ia || 0) + 1;
          if (pt) {
            // le journal ne garde que les changements d'humeur (le point de chaque heure se lit dans le panneau du stratège)
            if (pt.humeur !== humeurAvant) MO.noter(etat, t, 'ia', 'Céleste (IA) passe en humeur ' + pt.humeur + ' : ' + pt.lecture);
            for (const a of pt.positions.filter((x) => x.action === 'sortir')) {
              const pos = etat.positions.find((x) => x.paire === a.paire);
              if (pos && t - pos.t_ouverture >= 15 * 60000) { try { await vendre(pos, 'ia', 'demandé par le stratège : ' + a.raison); } catch (e) { notes(e, 'sortie IA ' + MO.nomPaire(pos.paire)); } }
            }
          }
        }
        let ordres = MO.decider(etat, analyse, marche, t, { ajustSeuil: ST.ajustement(etat, t), filtre, facteur: facteurDe('fond'), etiquettes });
        if (reel && !cle) ordres.length = 0;
        if (iaOn && ordres.some((x) => x.type === 'achat')) ordres = await juger(ordres, analyse);
        for (const od of ordres) {
          try {
            if (od.type === 'vente') {
              const pos = etat.positions.find((x) => x.id === od.position);
              if (pos) await vendre(pos, od.raison, od.texte);
            } else await acheter(od, etat.atr4[od.paire]);
          } catch (e) { notes(e, (od.type === 'vente' ? 'vente ' : 'achat ') + MO.nomPaire(od.paire)); MO.noter(etat, t, 'erreur', (od.type === 'vente' ? 'Vente' : 'Achat') + ' de ' + MO.nomPaire(od.paire) + ' non passé : ' + court(masquer(e.message), 160) + '.', { paire: od.paire }); }
        }
        etat.derniere_decision = derniere;
        bat.decision = true;
      }
    } catch (e) { notes(e, 'décision'); }
  }
  MO.valoriser(etat, carnet, t);

  // 7. l'ombre : les mêmes règles, les mêmes prix, les mêmes filtres de la pilote, sans l'IA (toujours en simulation)
  const copie = { t, carnet, minutes, terminees, atrDe, sprint, heure, regles: etat.regles, atr4: etat.atr4 || {} };
  if (ombre) {
    try {
      const ots = await jouerCopie(ombre, copie, { filtre, facteur: facteurDe, etiquettes });
      bat.ombre = { capital: Math.round(ombre.capital_actuel * 100) / 100, trades: ots.length };
    } catch (e) { notes(e, 'ombre'); }
    delete ombre.regles; delete ombre.memoire; delete ombre.analyse;
  }

  // 8. le témoin d'Apolline : toutes les voies, sans filtre, sans IA, sans disjoncteur. Ses trades fermés lui apprennent
  // ce que vaut chaque voie et où elle perd ; Héloïse apprend de ses trades de fond
  if (temoin) {
    try {
      const tts = await jouerCopie(temoin, copie, { etiquettes, sansProtection: true });
      // recalé à 1 000 € quand il a trop dérivé (rien d'ouvert) : la taille de ses positions reste comparable
      if (!temoin.positions.length && (temoin.capital_actuel < 600 || temoin.capital_actuel > 1600)) { temoin.caisse = temoin.capital_actuel = temoin.pic = PI.PL.temoin_capital; }
      PI.apprendre(etat, tts, 't');
      bat.temoin = { capital: Math.round(temoin.capital_actuel * 100) / 100, trades: tts.length };
    } catch (e) { notes(e, 'témoin'); }
    delete temoin.regles; delete temoin.memoire; delete temoin.analyse;
  }

  // 7. la chasse de Diane : toutes les 5 minutes, elle relève les bougies de 5 minutes (sur les paires en dollars, plus
  // profondes que les paires en euros) et note les cascades. Elle observe sans acheter : un an de mesure n'a pas montré
  // de gain après frais (lib/bourse/chasse.js). Un relevé manqué n'empêche jamais le passage.
  if (t - (Date.parse((etat.chasse || {}).le) || 0) >= 270000) {
    const d0 = Date.now();
    const series = {};
    let ratees = 0;
    const lesPaires = actives.length ? actives : (etat.paires || []);
    await Promise.all(lesPaires.map(async (p) => {
      try { const b = await BN.historique(p.replace(/EUR$/, 'USDT'), 330, '5m'); if (b.length >= CH.REGLES.base_n + 20) series[p] = b; else ratees++; } catch (e) { ratees++; }
    }));
    if (Object.keys(series).length) {
      try {
        CH.observer(etat, series, t, { cout: MO.coutAllerRetour, nouvelles: (p) => V.nouvellesDe(veille, p, t, 6) });
        bat.chasse = { relevees: Object.keys(series).length, ratees, notees: (etat.chasse.scan || []).filter((x) => x.ok).length, en_cours: (etat.chasse.obs || []).filter((x) => x.etat === 'en_cours').length };
      } catch (e) { bat.chasse = { erreur: court(masquer(e.message), 160) }; }
    } else bat.chasse = { erreur: 'bougies de 5 minutes indisponibles' };
    bat.releves.chasse_ms = Date.now() - d0;
  }

  // 9. Apolline : les trades de la salle, l'histoire au premier passage du cron, et la revue de l'heure
  if (piloteOn) {
    try {
      PI.vivre(etat, trades);
      let rejouee = false;
      if ((o.auto || o.histoire) && PI.histoireDue(etat.pilote, t)) {
        const d0 = Date.now();
        const h = await PI.rejouer(etat, t, { paires: actives.length ? actives : etat.paires });
        bat.releves.histoire_ms = Date.now() - d0;
        bat.histoire = h && h.erreur ? { erreur: court(masquer(h.erreur), 160) } : { fond: h.fond.n, sprint: h.sprint.n };
        rejouee = !!(h && !h.erreur);
      }
      if (!rejouee && (!etat.pilote.revue_le || t - Date.parse(etat.pilote.revue_le) >= PI.PL.revue_ms)) PI.revue(etat, t);
      const pv = etat.pilote;
      bat.pilote = { fond: pv.voies.fond.etat, sprint: pv.voies.sprint.etat, lecons: pv.lecons.filter((x) => x.etat === 'active').length, ia: pv.ia.etat || null, mise: pv.mise.facteur };
    } catch (e) { notes(e, 'pilote'); }
  }

  bat.duree_ms = Date.now() - t0;
  bat.ok = !bat.erreurs.length;
  bat.carnet = Object.fromEntries(Object.keys(carnet).filter((p) => p !== 'EURUSDT').map((p) => [p, carnet[p]]));
  bat.veille_le = veille && veille.le;
  return { etat, trades, battement: bat };
}

/* ── enregistrer ── */
async function enregistrer(db, ligne, r) {
  const t = Date.parse(r.battement.le) || Date.now();
  const e = r.etat;
  const avant = ligne.battement || {};
  const bat = Object.assign({}, r.battement, { echecs: r.battement.ok ? 0 : (avant.echecs || 0) + 1, point_le: avant.point_le || null });
  // un point de courbe par quart d'heure au plus (et à chaque position fermée)
  const point = t - (avant.point_le ? Date.parse(avant.point_le) : 0) >= 14 * 60000 || r.trades.length > 0;
  if (point) bat.point_le = iso(t);
  await db.update('hq_bourse', { etat: e, mode: e.mode, actif: !!e.actif, battement: bat, updated_at: iso(t) }, { eq: { id: ligne.id } });
  for (const x of r.trades.filter(Boolean)) {
    await db.insert('hq_bourse_positions', { id: x.id + ':' + ligne.createur_id, createur_id: ligne.createur_id, mode: x.mode, paire: x.paire, ouverte_le: x.ouverte_le, fermee_le: x.fermee_le, entree: x.entree, sortie: x.sortie, quantite: x.quantite, cout: x.cout, produit: x.produit, pnl: x.pnl, r: x.r, frais: x.frais, raison: x.raison, details: { conviction: x.conviction, votes: x.votes, regime: x.regime, phase: x.phase, duree_h: x.duree_h, stop0: x.stop0, plus_haut: x.plus_haut, voie: x.voie, ia: x.ia } }, { ignoreDuplicates: true }).catch(() => null);
  }
  const ombre = e.ombre && e.ombre.etat ? Math.round(e.ombre.etat.capital_actuel * 1e6) / 1e6 : null;
  if (point) await db.insert('hq_bourse_courbe', Object.assign({ createur_id: ligne.createur_id, le: iso(Math.floor(t / 60000) * 60000), mode: e.mode, capital: Math.round(e.capital_actuel * 1e6) / 1e6, caisse: Math.round(e.caisse * 1e6) / 1e6 }, ombre != null ? { ombre } : {}), { onConflict: 'createur_id,le', ignoreDuplicates: true, returning: false }).catch(() => null);
  return bat;
}

// Une salle : verrou, passage, enregistrement
// o : { createur, decision, siPlusVieuxQue, auto (le cron : chaque salle à son rythme), veille, rafale }
async function salle(db, ligne, o) {
  o = o || {};
  const jeton = Math.random().toString(36).slice(2);
  if (!(await prendre(db, ligne.createur_id, jeton))) return { verrou: true };
  try {
    const frais = await db.one('hq_bourse', { eq: { id: ligne.id } });
    if (!frais || !frais.etat || !frais.etat.v) return { vide: true };
    const rythme = K.RYTHMES[frais.etat.rythme] ? frais.etat.rythme : 'heure';
    const ecart = o.auto ? K.RYTHMES[rythme].ecart : o.siPlusVieuxQue;
    const vivante = !!frais.etat.actif || (frais.etat.positions || []).length > 0;
    if (ecart && (frais.battement || {}).le && Date.now() - Date.parse(frais.battement.le) < ecart) return { recent: true, ligne: frais, rythme, vivante };
    const r = await passer(db, frais, o);
    const bat = await enregistrer(db, frais, r);
    return { ok: true, trades: r.trades.length, decision: r.battement.decision, battement: bat, rythme, vivante, ligne: Object.assign({}, frais, { etat: r.etat, battement: bat }) };
  } finally { await rendre(db, ligne.createur_id, jeton); }
}

// Le cron, chaque minute : la veille (si une source est due), puis chaque salle à son rythme ; les salles en rafale
// repassent à +20 et +40 secondes
async function tick(db, o) {
  o = o || {};
  const debut = Date.now();
  const fin = debut + (o.secondes || 50) * 1000;
  const pause = o.pause || ((ms) => new Promise((ok) => setTimeout(ok, Math.max(0, ms))));
  const lignes = await db.select('hq_bourse', { select: 'id,createur_id,actif,mode', limit: 50 });
  const out = { passages: [] };
  // la veille tourne même avant l'ouverture d'une salle : la page l'a déjà le jour où Louis ouvre la Bourse
  try { out.veille = await V.rafraichir(db, { bases: K.basesSuivies() }); } catch (e) { out.veille = { erreur: court(masquer(e.message), 200) }; }
  if (!lignes.length) return out;
  const veille = await V.contexte(db).catch(() => null);
  const rafales = [];
  for (const l of lignes) {
    if (Date.now() > fin) break;
    try {
      const r = await salle(db, l, { auto: true, veille });
      out.passages.push({ salle: l.id, ok: !!r.ok, recent: !!r.recent, trades: r.trades || 0, decision: !!r.decision, verrou: !!r.verrou });
      if (r.rythme === 'rafale' && r.vivante) rafales.push(l);
    } catch (e) { out.passages.push({ salle: l.id, erreur: court(masquer(e.message), 200) }); }
  }
  for (const k of [1, 2]) {
    if (!rafales.length) break;
    const cible = debut + k * 20000;
    if (cible + 10000 > fin) break;
    await pause(cible - Date.now());
    for (const l of rafales) {
      try { const r = await salle(db, l, { auto: true, veille, rafale: k }); out.passages.push({ salle: l.id, rafale: k, ok: !!r.ok, recent: !!r.recent, trades: r.trades || 0 }); } catch (e) { out.passages.push({ salle: l.id, rafale: k, erreur: court(masquer(e.message), 200) }); }
    }
  }
  return out;
}

module.exports = { passer, enregistrer, salle, tick, cleDe, achatSimule, venteSimulee, venteReel, nouvelleOmbre };
