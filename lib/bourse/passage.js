// Le passage de la Bourse : toutes les 5 minutes (cron) et toutes les minutes quand la page regarde. Pour chaque salle :
// 1. Ulysse relève le marché (règles de Binance une fois par jour, le carnet à chaque passage, les bougies d'une heure
//    quand une nouvelle est terminée, les minutes écoulées pour les positions ouvertes) ;
// 2. Eliott gère les positions : en simulation, les minutes rejouent ce qui s'est passé (stop touché, objectif atteint) ;
//    en réel, le stop vit chez Binance : on relit son état, on le remonte quand la position gagne ;
// 3. Garance valorise le capital et surveille les disjoncteurs ;
// 4. à chaque bougie d'une heure terminée, les bureaux, la Mémoire et la Gérante décident ; Eliott exécute.
// Un verrou par salle : le cron et la page ne passent jamais en même temps. Une erreur n'arrête pas la salle : elle
// est notée dans le battement et le journal, et le passage suivant réessaie.
'use strict';
const BN = require('./binance');
const I = require('./indicateurs');
const C = require('./cerveau');
const MO = require('./moteur');
const M = require('./memoire');
const R = require('./risque');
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
function achatSimule(etat, o, carnet, t, atr) {
  const c = carnet[o.paire], rg = etat.regles[o.paire] || {};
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

/* ── le passage d'une salle ── */
// o : { createur, decision (forcer la décision), maintenant }
async function passer(db, ligne, o) {
  o = o || {};
  const t0 = Date.now();
  const t = o.maintenant || t0;
  const etat = ligne.etat;
  const bat = { le: iso(t), releves: {}, erreurs: [], decision: false };
  const trades = [];
  const notes = (e, ou) => { const m = court(masquer(e && e.message ? e.message : e), 220); bat.erreurs.push((ou ? ou + ' : ' : '') + m); };
  const reel = etat.mode === 'reel';
  let cle = null;
  if (reel) {
    const c = o.createur || await db.one('hq_createurs', { eq: { id: ligne.createur_id } });
    cle = cleDe(c);
    if (!cle) notes('la clé Binance est absente ou illisible : rien n\'est passé en réel', 'clé');
  }
  // 1. Ulysse : les règles (une fois par jour), le carnet
  if (!etat.regles || t - (etat.regles_le || 0) > 24 * H || etat.paires.some((p) => !etat.regles[p])) {
    try { const d0 = Date.now(); etat.regles = await BN.regles(etat.paires); etat.regles_le = t; bat.releves.regles_ms = Date.now() - d0; } catch (e) { notes(e, 'règles'); }
  }
  const actives = (etat.paires || []).filter((p) => etat.regles && etat.regles[p] && etat.regles[p].statut === 'TRADING');
  let carnet = {};
  try { const d0 = Date.now(); carnet = await BN.carnet(actives.concat(etat.positions.map((p) => p.paire).filter((p) => actives.indexOf(p) < 0))); bat.releves.carnet_ms = Date.now() - d0; } catch (e) { notes(e, 'carnet'); }
  // 2. gérer les positions ouvertes
  for (const pos of etat.positions.slice()) {
    try {
      const minutes = await BN.bougies(pos.paire, '1m', { depuis: Math.max(pos.vu_jusqu || 0, t - 16 * H), limite: 1000, fermees: true });
      const atr = (etat.atr4 || {})[pos.paire] || pos.atr || 0;
      if (!reel) {
        const s = MO.gerer(etat, pos, minutes, atr, t, true);
        if (s) { trades.push(venteSimulee(etat, pos, s.prix, s.raison, t)); continue; }
        const bid = (carnet[pos.paire] || {}).bid;
        if (bid > 0 && pos.cible && bid >= pos.cible) trades.push(venteSimulee(etat, pos, bid, 'cible', t));
      } else if (cle) {
        MO.gerer(etat, pos, minutes, atr, t, false);
        const fini = await surveillerReel(cle, etat, pos, carnet, t);
        if (fini) { trades.push(fini); continue; }
        const bid = (carnet[pos.paire] || {}).bid;
        if (bid > 0 && pos.cible && bid >= pos.cible) trades.push(await venteReel(cle, etat, pos, 'cible', t));
      }
    } catch (e) { notes(e, MO.nomPaire(pos.paire)); }
  }
  // 3. Garance : le capital, le plus haut, les disjoncteurs
  MO.valoriser(etat, carnet, t);
  const dj = R.disjoncteurs(etat, t);
  if (dj === 'arret') {
    MO.noter(etat, t, 'protection', 'Disjoncteur : ' + etat.protections.arret.raison + '. Tout est vendu, la machine s\'arrête. Rien ne repart sans toi.');
    for (const pos of etat.positions.slice()) {
      try { const bid = (carnet[pos.paire] || {}).bid || pos.dernier; trades.push(reel ? await venteReel(cle, etat, pos, 'disjoncteur', t) : venteSimulee(etat, pos, bid, 'disjoncteur', t)); } catch (e) { notes(e, 'disjoncteur'); }
    }
    etat.actif = false;
  } else if (dj === 'pause') MO.noter(etat, t, 'protection', 'Garance met la salle en pause 24 heures : ' + etat.protections.raison + '. Les positions restent gérées.');
  // 4. décider, à chaque bougie d'une heure terminée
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
        const ordres = MO.decider(etat, analyse, marche, t);
        if (reel && !cle) ordres.length = 0;
        if (reel && cle && !(etat.reel && etat.reel.verifie)) { if (ordres.some((x) => x.type === 'achat')) MO.noter(etat, t, 'erreur', 'Achat retenu : les droits de la clé Binance ne sont pas vérifiés. Ouvre Réglages, « Vérifier la clé ».'); for (let k = ordres.length - 1; k >= 0; k--) if (ordres[k].type === 'achat') ordres.splice(k, 1); }
        for (const od of ordres) {
          try {
            if (od.type === 'vente') {
              const pos = etat.positions.find((x) => x.id === od.position);
              if (!pos) continue;
              const bid = (carnet[pos.paire] || {}).bid || pos.dernier;
              trades.push(reel ? await venteReel(cle, etat, pos, od.raison, t, od.texte) : venteSimulee(etat, pos, bid, od.raison, t, od.texte));
            } else {
              const r = reel ? await achatReel(cle, etat, od, t, etat.atr4[od.paire]) : achatSimule(etat, od, carnet, t, etat.atr4[od.paire]);
              if (r.erreur) MO.noter(etat, t, 'erreur', 'Achat de ' + MO.nomPaire(od.paire) + ' non passé : ' + r.erreur + '.', { paire: od.paire });
            }
          } catch (e) { notes(e, (od.type === 'vente' ? 'vente ' : 'achat ') + MO.nomPaire(od.paire)); MO.noter(etat, t, 'erreur', (od.type === 'vente' ? 'Vente' : 'Achat') + ' de ' + MO.nomPaire(od.paire) + ' non passé : ' + court(masquer(e.message), 160) + '.', { paire: od.paire }); }
        }
        etat.derniere_decision = derniere;
        bat.decision = true;
      }
    } catch (e) { notes(e, 'décision'); }
  }
  MO.valoriser(etat, carnet, t);
  bat.duree_ms = Date.now() - t0;
  bat.ok = !bat.erreurs.length;
  bat.carnet = Object.fromEntries(Object.keys(carnet).map((p) => [p, carnet[p]]));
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
    await db.insert('hq_bourse_positions', { id: x.id + ':' + ligne.createur_id, createur_id: ligne.createur_id, mode: x.mode, paire: x.paire, ouverte_le: x.ouverte_le, fermee_le: x.fermee_le, entree: x.entree, sortie: x.sortie, quantite: x.quantite, cout: x.cout, produit: x.produit, pnl: x.pnl, r: x.r, frais: x.frais, raison: x.raison, details: { conviction: x.conviction, votes: x.votes, regime: x.regime, phase: x.phase, duree_h: x.duree_h, stop0: x.stop0, plus_haut: x.plus_haut } }, { ignoreDuplicates: true }).catch(() => null);
  }
  if (point) await db.insert('hq_bourse_courbe', { createur_id: ligne.createur_id, le: iso(Math.floor(t / 60000) * 60000), mode: e.mode, capital: Math.round(e.capital_actuel * 1e6) / 1e6, caisse: Math.round(e.caisse * 1e6) / 1e6 }, { onConflict: 'createur_id,le', ignoreDuplicates: true, returning: false }).catch(() => null);
  return bat;
}

// Une salle : verrou, passage, enregistrement
async function salle(db, ligne, o) {
  o = o || {};
  const jeton = Math.random().toString(36).slice(2);
  if (!(await prendre(db, ligne.createur_id, jeton))) return { verrou: true };
  try {
    const frais = await db.one('hq_bourse', { eq: { id: ligne.id } });
    if (!frais || !frais.etat || !frais.etat.v) return { vide: true };
    if (o.siPlusVieuxQue && (frais.battement || {}).le && Date.now() - Date.parse(frais.battement.le) < o.siPlusVieuxQue) return { recent: true, ligne: frais };
    const r = await passer(db, frais, o);
    const bat = await enregistrer(db, frais, r);
    return { ok: true, trades: r.trades.length, decision: r.battement.decision, battement: bat, ligne: Object.assign({}, frais, { etat: r.etat, battement: bat }) };
  } finally { await rendre(db, ligne.createur_id, jeton); }
}

// Le cron : toutes les salles qui tournent (ou qui ont encore des positions)
async function tick(db, o) {
  o = o || {};
  const fin = Date.now() + (o.secondes || 50) * 1000;
  const lignes = await db.select('hq_bourse', { select: 'id,createur_id,actif,mode', limit: 50 });
  const out = [];
  for (const l of lignes) {
    if (Date.now() > fin) break;
    try { const r = await salle(db, l, {}); out.push({ salle: l.id, ok: !!r.ok, trades: r.trades || 0, decision: !!r.decision, verrou: !!r.verrou }); } catch (e) { out.push({ salle: l.id, erreur: court(masquer(e.message), 200) }); }
  }
  return { passages: out };
}

module.exports = { passer, enregistrer, salle, tick, cleDe, achatSimule, venteSimulee, venteReel };
